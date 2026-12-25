import crypto from "node:crypto";
import { createAsyncRouter } from "./async-router.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  config,
  createUser,
  getUserByEmail,
  getUserById,
  incrementTokenVersion,
  rotateUserPassword,
  toPublicUser,
  updateUserProfile,
} from "./store.js";
import { syncProfileMemory } from "./memory-engine.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LEARNING_LEVELS = new Set(["high_school", "undergraduate", "postgraduate", "self_paced"]);
const VALID_TRACKS = new Set([
  "custom",
  "cbse_11",
  "cbse_12",
  "btech_cse",
  "btech_aiml",
  "btech_ece",
  "btech_mech",
  "bca",
  "bsc",
  "jee_main",
  "jee_advanced",
  "neet_ug",
]);
const PASSWORD_MAX_BYTES = 72;
const REMEMBER_ME_MINUTES = 60 * 24 * 7;

export function sanitizeAcademicMeta(raw, existing = {}) {
  const base = existing && typeof existing === "object" && !Array.isArray(existing) ? existing : {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      category: typeof base.category === "string" ? base.category : "",
      board: typeof base.board === "string" ? base.board : "",
      class_level: typeof base.class_level === "string" ? base.class_level : "",
      stream: typeof base.stream === "string" ? base.stream : "",
      year: typeof base.year === "string" ? base.year : "",
      academic_year: typeof base.academic_year === "string" ? base.academic_year : "",
      semester: typeof base.semester === "string" ? base.semester : "",
      course_branch: typeof base.course_branch === "string" ? base.course_branch : "",
      exam: typeof base.exam === "string" ? base.exam : "",
      class_or_semester: typeof base.class_or_semester === "string" ? base.class_or_semester : "",
      university: typeof base.university === "string" ? base.university : "",
      regulation: typeof base.regulation === "string" ? base.regulation : "",
      exam_goal: typeof base.exam_goal === "string" ? base.exam_goal : "",
      electives: Array.isArray(base.electives) ? base.electives : [],
      selected_subjects: Array.isArray(base.selected_subjects) ? base.selected_subjects : [],
      onboarding_completed: Boolean(base.onboarding_completed),
      study_minutes_per_day: Math.min(480, Math.max(0, Math.round(Number(base.study_minutes_per_day) || 0))),
    };
  }
  const pick = (key, max = 120) => {
    if (typeof raw[key] === "string") return raw[key].trim().slice(0, max);
    if (raw[key] === undefined && typeof base[key] === "string") return base[key].trim().slice(0, max);
    return "";
  };
  const pickList = (key, maxItems = 12, maxLen = 60) => {
    const src = raw[key] !== undefined ? raw[key] : base[key];
    const items = Array.isArray(src)
      ? src
      : typeof src === "string"
        ? src.split(",")
        : [];
    const seen = new Set();
    const out = [];
    for (const item of items) {
      if (typeof item !== "string") continue;
      const clean = item.trim().slice(0, maxLen);
      const lower = clean.toLowerCase();
      if (clean && !seen.has(lower)) {
        seen.add(lower);
        out.push(clean);
        if (out.length >= maxItems) break;
      }
    }
    return out;
  };
  const allowedCats = new Set(["", "school", "college", "exam", "custom"]);
  const cat = pick("category", 20).toLowerCase();
  const studyMinRaw =
    raw.study_minutes_per_day !== undefined ? raw.study_minutes_per_day : base.study_minutes_per_day;
  const parsedMin = Number(studyMinRaw);
  return {
    category: allowedCats.has(cat) ? cat : "",
    board: pick("board", 60),
    class_level: pick("class_level", 30),
    stream: pick("stream", 40),
    year: pick("year", 30),
    academic_year: pick("academic_year", 30),
    semester: pick("semester", 30),
    course_branch: pick("course_branch", 60),
    exam: pick("exam", 40),
    class_or_semester: pick("class_or_semester", 60),
    university: pick("university", 120),
    regulation: pick("regulation", 60),
    exam_goal: pick("exam_goal", 80),
    electives: pickList("electives", 10, 60),
    selected_subjects: pickList("selected_subjects", 12, 80),
    onboarding_completed:
      typeof raw.onboarding_completed === "boolean"
        ? raw.onboarding_completed
        : Boolean(base.onboarding_completed),
    study_minutes_per_day: Number.isFinite(parsedMin)
      ? Math.min(480, Math.max(0, Math.round(parsedMin)))
      : 0,
  };
}

const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-real-password", 10);

function validateStrongPassword(value) {
  if (typeof value !== "string" || value.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (Buffer.byteLength(value, "utf8") > PASSWORD_MAX_BYTES) {
    return "Password must be 72 bytes or fewer.";
  }
  if (!/[A-Z]/.test(value)) {
    return "Password must contain at least one uppercase letter.";
  }
  if (!/[a-z]/.test(value)) {
    return "Password must contain at least one lowercase letter.";
  }
  if (!/\d/.test(value)) {
    return "Password must contain at least one digit.";
  }
  return null;
}

function cleanSubjects(subjects) {
  if (!Array.isArray(subjects)) return null;
  const seen = new Set();
  const cleaned = [];
  for (const raw of subjects) {
    if (typeof raw !== "string") continue;
    const item = raw.trim().slice(0, 60);
    if (item && !seen.has(item)) {
      seen.add(item);
      cleaned.push(item);
    }
  }
  return cleaned;
}

function createAccessToken(userId, tokenVersion, expiresDeltaMinutes = null) {
  const ttlMinutes = expiresDeltaMinutes || config.accessTokenExpireMinutes;
  const token = jwt.sign(
    {
      sub: String(userId),
      ver: tokenVersion,
    },
    config.jwtSecretKey,
    {
      algorithm: config.jwtAlgorithm,
      expiresIn: `${ttlMinutes}m`,
    }
  );
  return { token, expiresInMinutes: ttlMinutes };
}

function buildTokenResponse(user, rememberMe = false) {
  const ttl = rememberMe ? REMEMBER_ME_MINUTES : null;
  const { token, expiresInMinutes } = createAccessToken(user.id, user.token_version, ttl);
  return {
    access_token: token,
    token_type: "bearer",
    expires_in_minutes: expiresInMinutes,
    user: toPublicUser(user),
  };
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== "string") return null;
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer" || !parts[1]) {
    return null;
  }
  return parts[1];
}

export async function requireAuth(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ detail: "Authentication token required." });
    }

    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecretKey, {
        algorithms: [config.jwtAlgorithm],
      });
    } catch {
      return res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ detail: "Invalid or expired authentication token." });
    }

    const userId = Number(payload?.sub);
    const tokenVer = payload?.ver;
    if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(tokenVer)) {
      return res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ detail: "Invalid authentication token payload." });
    }

    const user = await getUserById(userId);
    if (!user) {
      return res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ detail: "Account not found." });
    }
    if (!user.is_active) {
      return res.status(403).json({ detail: "This student account has been disabled." });
    }
    if (user.token_version !== tokenVer) {
      return res
        .status(401)
        .set("WWW-Authenticate", "Bearer")
        .json({ detail: "Session is no longer valid. Please log in again." });
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export const authRouter = createAsyncRouter();

authRouter.post("/signup", async (req, res) => {
  const body = req.body || {};
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body.password;
  const confirmPassword = body.confirm_password;
  const learningLevel = body.learning_level || "undergraduate";
  const preferredSubjects = cleanSubjects(body.preferred_subjects);
  const rawTrack = typeof body.active_track === "string" ? body.active_track.trim().toLowerCase() : "custom";
  const activeTrack = VALID_TRACKS.has(rawTrack) ? rawTrack : "custom";
  const academicMeta = sanitizeAcademicMeta(body.academic_meta);

  if (fullName.length < 2 || fullName.length > 120) {
    return res.status(422).json({ detail: "Full name must contain between 2 and 120 characters." });
  }
  if (!EMAIL_REGEX.test(email)) {
    return res.status(422).json({ detail: "Please enter a valid email address." });
  }
  const pwdError = validateStrongPassword(password);
  if (pwdError) {
    return res.status(422).json({ detail: pwdError });
  }
  if (password !== confirmPassword) {
    return res.status(422).json({ detail: "Passwords do not match." });
  }
  if (!LEARNING_LEVELS.has(learningLevel)) {
    return res.status(422).json({ detail: "Invalid learning level." });
  }
  if (!preferredSubjects || preferredSubjects.length < 1 || preferredSubjects.length > 10) {
    return res.status(422).json({ detail: "Select between 1 and 10 preferred subjects." });
  }

  if (await getUserByEmail(email)) {
    return res.status(409).json({ detail: "An account with this email address already exists." });
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await createUser({
    full_name: fullName,
    email,
    password_hash: passwordHash,
    learning_level: learningLevel,
    preferred_subjects: preferredSubjects,
    active_track: activeTrack,
    academic_meta: academicMeta,
  });

  if (!user) {
    return res.status(409).json({ detail: "An account with this email address already exists." });
  }

  await syncProfileMemory(user.id);
  return res.status(201).json(buildTokenResponse(user, false));
});

authRouter.post("/login", async (req, res) => {
  const body = req.body || {};
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const rememberMe = Boolean(body.remember_me);

  if (!EMAIL_REGEX.test(email) || !password || Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) {
    return res
      .status(401)
      .set("WWW-Authenticate", "Bearer")
      .json({ detail: "Invalid email or password." });
  }

  const user = await getUserByEmail(email);
  const passwordOk = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !passwordOk) {
    return res
      .status(401)
      .set("WWW-Authenticate", "Bearer")
      .json({ detail: "Invalid email or password." });
  }
  if (!user.is_active) {
    return res.status(403).json({ detail: "This student account has been disabled." });
  }

  return res.json(buildTokenResponse(user, rememberMe));
});

authRouter.post("/demo-login", async (_req, res) => {
  if (config.isProduction) {
    return res.status(404).json({ detail: "Demo access is not available." });
  }

  const demoEmail = "demo@doubt2quest.com";
  let user = await getUserByEmail(demoEmail);

  if (!user) {
    const randomPassword = crypto.randomBytes(24).toString("base64url");
    const passwordHash = await bcrypt.hash(randomPassword, 10);
    user = await createUser({
      full_name: "Demo Student",
      email: demoEmail,
      password_hash: passwordHash,
      learning_level: "undergraduate",
      preferred_subjects: ["Mathematics", "Computer Science", "Physics"],
      initialProgress: {
        total_xp: 0,
        current_streak: 0,
        best_streak: 0,
        doubts_solved: 0,
        quests_completed: 0,
        quizzes_completed: 0,
      },
    });
  }

  if (!user || !user.is_active) {
    return res.status(403).json({ detail: "The demo account is currently unavailable." });
  }

  await syncProfileMemory(user.id);
  return res.json(buildTokenResponse(user, false));
});

authRouter.get("/me", requireAuth, (req, res) => {
  return res.json(toPublicUser(req.user));
});

authRouter.put("/me", requireAuth, async (req, res) => {
  const body = req.body || {};
  const updates = {};

  if (body.full_name !== undefined && body.full_name !== null) {
    if (typeof body.full_name !== "string") {
      return res.status(422).json({ detail: "Full name must be a string." });
    }
    const cleaned = body.full_name.trim();
    if (cleaned.length < 2 || cleaned.length > 120) {
      return res.status(422).json({ detail: "Full name must contain at least 2 characters." });
    }
    updates.full_name = cleaned;
  }

  if (body.learning_level !== undefined && body.learning_level !== null) {
    if (!LEARNING_LEVELS.has(body.learning_level)) {
      return res.status(422).json({ detail: "Invalid learning level." });
    }
    updates.learning_level = body.learning_level;
  }

  if (body.preferred_subjects !== undefined && body.preferred_subjects !== null) {
    const cleaned = cleanSubjects(body.preferred_subjects);
    if (!cleaned || cleaned.length < 1 || cleaned.length > 10) {
      return res.status(422).json({ detail: "Provide between 1 and 10 preferred subjects." });
    }
    updates.preferred_subjects = cleaned;
  }

  if (body.active_track !== undefined && body.active_track !== null) {
    const rawTrack = String(body.active_track).trim().toLowerCase();
    if (!VALID_TRACKS.has(rawTrack)) {
      return res.status(422).json({ detail: "Invalid learning track." });
    }
    updates.active_track = rawTrack;
  }

  if (body.academic_meta !== undefined && body.academic_meta !== null) {
    updates.academic_meta = sanitizeAcademicMeta(
      body.academic_meta,
      toPublicUser(req.user).academic_meta || {}
    );
  }

  if (typeof body.notify_daily_quest === "boolean") {
    updates.notify_daily_quest = body.notify_daily_quest;
  }
  if (typeof body.notify_weak_topics === "boolean") {
    updates.notify_weak_topics = body.notify_weak_topics;
  }
  if (typeof body.notify_weekly_digest === "boolean") {
    updates.notify_weekly_digest = body.notify_weekly_digest;
  }
  if (typeof body.memory_enabled === "boolean") {
    updates.memory_enabled = body.memory_enabled;
  }
  if (typeof body.preferred_explanation_style === "string") {
    updates.preferred_explanation_style = body.preferred_explanation_style;
  }

  const updated = await updateUserProfile(req.user.id, updates);
  await syncProfileMemory(req.user.id);
  return res.json(toPublicUser(updated));
});

authRouter.patch("/password", requireAuth, async (req, res) => {
  const body = req.body || {};
  const currentPassword = typeof body.current_password === "string" ? body.current_password : "";
  const newPassword = body.new_password;
  const confirmNewPassword = body.confirm_new_password;

  if (!currentPassword) {
    return res.status(422).json({ detail: "Current password is required." });
  }
  const pwdError = validateStrongPassword(newPassword);
  if (pwdError) {
    return res.status(422).json({ detail: pwdError });
  }
  if (newPassword !== confirmNewPassword) {
    return res.status(422).json({ detail: "New passwords do not match." });
  }
  if (newPassword === currentPassword) {
    return res.status(422).json({ detail: "New password must differ from the current password." });
  }

  const ok = await bcrypt.compare(currentPassword, req.user.password_hash);
  if (!ok) {
    return res.status(400).json({ detail: "Current password is incorrect." });
  }

  const newHash = await bcrypt.hash(newPassword, 10);
  const rotated = await rotateUserPassword(req.user.id, newHash);
  return res.json(buildTokenResponse(rotated, false));
});

authRouter.post("/logout", async (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    try {
      const payload = jwt.verify(token, config.jwtSecretKey, {
        algorithms: [config.jwtAlgorithm],
      });
      const userId = Number(payload?.sub);
      const tokenVer = payload?.ver;
      const user = await getUserById(userId);
      if (user && Number.isInteger(tokenVer) && user.token_version === tokenVer) {
        await incrementTokenVersion(user.id);
        return res.json({
          message: "Logged out successfully.",
          detail_note: "Token version rotated server-side and client must discard the stored JWT.",
        });
      }
    } catch {
      // Ignore invalid or expired tokens on logout.
    }
  }

  return res.json({
    message: "Logged out. Remove the stored access token on the client.",
    detail_note:
      "No active Bearer token was rotated server-side (stateless token already cleared or expired).",
  });
});

authRouter.post("/forgot-password", (req, res) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!EMAIL_REGEX.test(email)) {
    return res.status(422).json({ detail: "Please enter a valid email address." });
  }

  return res.json({
    message:
      "If an account exists for that email address, reset instructions would be sent. Email delivery is not configured in this local development environment.",
    detail_note:
      "Remaining setup required: configure an SMTP/email provider and signed one-time reset tokens before enabling self-service password resets in production.",
  });
});
