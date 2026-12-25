import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db, DB_PATH, withTransaction } from "./db.js";

export const XP_PER_LEVEL = 375;
export const DOUBT_XP_REWARD = 20;
export const FOLLOWUP_XP_REWARD = 5;
export const EXPLAIN_DIFF_XP_REWARD = 5;
export const FLASHCARD_REVIEW_XP = 3;
export const TASK_COMPLETE_XP = 10;
export const DAILY_QUEST_XP = 60;

const rawEnv = (process.env.APP_ENV || "development").trim().toLowerCase();
const envSecret = (process.env.JWT_SECRET_KEY || "").trim();
const placeholderSecret = /^(replace|dev-only|change|your|secret)/i.test(envSecret);
const JWT_SECRET_FILE = path.join(path.dirname(DB_PATH), ".jwt_secret");

function loadOrCreateDevJwtSecret() {
  try {
    if (fs.existsSync(JWT_SECRET_FILE)) {
      const existing = fs.readFileSync(JWT_SECRET_FILE, "utf8").trim();
      if (existing.length >= 64) {
        return { key: existing, source: "persisted_file" };
      }
    }
    const generated = crypto.randomBytes(32).toString("hex");
    fs.mkdirSync(path.dirname(JWT_SECRET_FILE), { recursive: true });
    fs.writeFileSync(JWT_SECRET_FILE, generated, { encoding: "utf8", mode: 0o600 });
    return { key: generated, source: "persisted_file" };
  } catch {
    return { key: crypto.randomBytes(32).toString("hex"), source: "ephemeral" };
  }
}

let jwtSecretKey = envSecret;
let jwtSecretSource = "env";
if (rawEnv === "production") {
  const lowerSecret = jwtSecretKey.toLowerCase();
  const isPlaceholder =
    placeholderSecret ||
    lowerSecret.includes("jwt_secret") ||
    lowerSecret.includes("example") ||
    lowerSecret.includes("placeholder");
  if (!jwtSecretKey) {
    throw new Error(
      "[DOUBT2QUEST] Startup aborted: JWT_SECRET_KEY is required when APP_ENV=production. Generate a strong secret with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
    );
  }
  if (jwtSecretKey.length < 32 || isPlaceholder) {
    throw new Error(
      "[DOUBT2QUEST] Startup aborted: JWT_SECRET_KEY is too weak or uses a placeholder value when APP_ENV=production. Provide at least 32 random characters."
    );
  }
} else if (!jwtSecretKey) {
  const devSecret = loadOrCreateDevJwtSecret();
  jwtSecretKey = devSecret.key;
  jwtSecretSource = devSecret.source;
}

export const config = {
  appName: "DOUBT2QUEST API",
  appVersion: "0.7.0",
  appEnv: rawEnv,
  isProduction: rawEnv === "production",
  port: Number(process.env.PORT) || 3000,
  geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
  geminiModel: (process.env.GEMINI_MODEL || "gemini-helium").trim(),
  aiRequestTimeoutSeconds: Math.max(5, Number(process.env.AI_REQUEST_TIMEOUT_SECONDS) || 60),
  jwtSecretKey,
  jwtSecretSource,
  jwtAlgorithm: "HS256",
  accessTokenExpireMinutes: Math.max(1, Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES) || 60),
  maxUploadBytes: Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 10) * 1024 * 1024,
  corsOrigins: Array.from(
    new Set(
      [
        ...(process.env.CORS_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000")
          .split(",")
          .map((origin) => origin.trim().replace(/\/+$/, "")),
        (process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, ""),
        (process.env.APP_URL || "").trim().replace(/\/+$/, ""),
      ].filter(Boolean)
    )
  ),
};

export function levelForXp(totalXp) {
  return 1 + Math.floor(Math.max(0, Number(totalXp) || 0) / XP_PER_LEVEL);
}

export function xpToNextLevel(totalXp) {
  return XP_PER_LEVEL - (Math.max(0, Number(totalXp) || 0) % XP_PER_LEVEL);
}

export function todayDateKey(offsetDays = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    learning_level: row.learning_level,
    preferred_subjects: safeJsonParse(row.preferred_subjects_json, []),
    active_track: row.active_track || "custom",
    academic_meta: safeJsonParse(row.academic_meta_json, {}),
    notify_daily_quest: Boolean(row.notify_daily_quest),
    notify_weak_topics: Boolean(row.notify_weak_topics),
    notify_weekly_digest: Boolean(row.notify_weekly_digest),
    memory_enabled: row.memory_enabled === null || row.memory_enabled === undefined ? true : Boolean(row.memory_enabled),
    preferred_explanation_style: row.preferred_explanation_style || "",
    created_at: row.created_at,
  };
}

export async function getUserById(id) {
  return (await db.prepare("SELECT * FROM users WHERE id = ?").get(Number(id))) || null;
}

export async function getUserByEmail(email) {
  const normalized = String(email || "").trim().toLowerCase();
  return (await db.prepare("SELECT * FROM users WHERE email = ?").get(normalized)) || null;
}

export async function createUser({
  full_name,
  email,
  password_hash,
  learning_level = "undergraduate",
  preferred_subjects = [],
  active_track = "custom",
  academic_meta = {},
  initialProgress = null,
}) {
  const normalizedEmail = email.trim().toLowerCase();
  const nowIso = new Date().toISOString();

  try {
    return await withTransaction(async () => {
      const info = await db
        .prepare(
          `INSERT INTO users (full_name, email, password_hash, learning_level, preferred_subjects_json, active_track, academic_meta_json, notify_daily_quest, notify_weak_topics, notify_weekly_digest, is_active, token_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 0, 1, 0, ?)`
        )
        .run(
          full_name,
          normalizedEmail,
          password_hash,
          learning_level,
          JSON.stringify(preferred_subjects),
          active_track || "custom",
          JSON.stringify(academic_meta || {}),
          nowIso
        );

      const userId = Number(info.lastInsertRowid);
      const totalXp = initialProgress?.total_xp ?? 0;
      await db.prepare(
        `INSERT INTO user_progress (user_id, total_xp, level, current_streak, best_streak, doubts_solved, quests_completed, quizzes_completed, last_activity_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(
        userId,
        totalXp,
        levelForXp(totalXp),
        initialProgress?.current_streak ?? 0,
        initialProgress?.best_streak ?? 0,
        initialProgress?.doubts_solved ?? 0,
        initialProgress?.quests_completed ?? 0,
        initialProgress?.quizzes_completed ?? 0
      );

      return await db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    });
  } catch (err) {
    if (String(err?.message || "").includes("UNIQUE")) {
      return null;
    }
    throw err;
  }
}

export async function updateUserProfile(userId, fields) {
  const sets = [];
  const params = [];

  if (fields.full_name !== undefined) {
    sets.push("full_name = ?");
    params.push(fields.full_name);
  }
  if (fields.learning_level !== undefined) {
    sets.push("learning_level = ?");
    params.push(fields.learning_level);
  }
  if (fields.preferred_subjects !== undefined) {
    sets.push("preferred_subjects_json = ?");
    params.push(JSON.stringify(fields.preferred_subjects));
  }
  if (fields.active_track !== undefined) {
    sets.push("active_track = ?");
    params.push(String(fields.active_track || "custom"));
  }
  if (fields.academic_meta !== undefined) {
    sets.push("academic_meta_json = ?");
    params.push(JSON.stringify(fields.academic_meta || {}));
  }
  if (fields.notify_daily_quest !== undefined) {
    sets.push("notify_daily_quest = ?");
    params.push(fields.notify_daily_quest ? 1 : 0);
  }
  if (fields.notify_weak_topics !== undefined) {
    sets.push("notify_weak_topics = ?");
    params.push(fields.notify_weak_topics ? 1 : 0);
  }
  if (fields.notify_weekly_digest !== undefined) {
    sets.push("notify_weekly_digest = ?");
    params.push(fields.notify_weekly_digest ? 1 : 0);
  }
  if (fields.memory_enabled !== undefined) {
    sets.push("memory_enabled = ?");
    params.push(fields.memory_enabled ? 1 : 0);
  }
  if (fields.preferred_explanation_style !== undefined) {
    sets.push("preferred_explanation_style = ?");
    params.push(String(fields.preferred_explanation_style || "").trim().toLowerCase());
  }

  if (sets.length > 0) {
    params.push(Number(userId));
    await db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...params);
  }
  return getUserById(userId);
}

export async function rotateUserPassword(userId, newHash) {
  await db.prepare("UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?").run(
    newHash,
    Number(userId)
  );
  return getUserById(userId);
}

export async function incrementTokenVersion(userId) {
  await db.prepare("UPDATE users SET token_version = token_version + 1 WHERE id = ?").run(Number(userId));
}

export async function ensureProgressRow(userId) {
  let row = await db.prepare("SELECT * FROM user_progress WHERE user_id = ?").get(Number(userId));
  if (!row) {
    await db.prepare(
      `INSERT OR IGNORE INTO user_progress (user_id, total_xp, level, current_streak, best_streak, doubts_solved, quests_completed, quizzes_completed, last_activity_date)
       VALUES (?, 0, 1, 0, 0, 0, 0, 0, NULL)`
    ).run(Number(userId));
    row = await db.prepare("SELECT * FROM user_progress WHERE user_id = ?").get(Number(userId));
  }
  return row;
}

export async function logActivity(userId, { activity_type, subject = null, topic = null, minutes = 0, score = null }) {
  await db.prepare(
    `INSERT INTO activity_logs (user_id, activity_type, subject, topic, minutes, score, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    Number(userId),
    String(activity_type),
    subject || null,
    topic || null,
    Math.max(0, Math.round(Number(minutes) || 0)),
    score === null || score === undefined ? null : Number(score),
    new Date().toISOString()
  );
}

// Badge definitions evaluated strictly against real persisted user activity.
export const ACHIEVEMENT_DEFS = [
  {
    code: "first_doubt",
    title: "First Doubt Solved",
    desc: "Submit your first question to the AI Doubt Solver.",
    xp: 50,
    target: 1,
    metric: (stats) => stats.doubts_solved,
  },
  {
    code: "curious_mind",
    title: "Curious Mind",
    desc: "Ask 5 questions and explore deeper explanations.",
    xp: 100,
    target: 5,
    metric: (stats) => stats.doubts_solved,
  },
  {
    code: "quiz_starter",
    title: "Quiz Explorer",
    desc: "Complete 3 practice quizzes across any subjects.",
    xp: 100,
    target: 3,
    metric: (stats) => stats.quizzes_completed,
  },
  {
    code: "knowledge_seeker",
    title: "Knowledge Seeker",
    desc: "Save 5 helpful explanations or PDFs in your library.",
    xp: 120,
    target: 5,
    metric: (stats) => stats.library_count,
  },
  {
    code: "streak_7",
    title: "Seven-Day Streak",
    desc: "Study at least once a day for 7 consecutive days.",
    xp: 150,
    target: 7,
    metric: (stats) => stats.best_streak,
  },
  {
    code: "flashcard_master",
    title: "Flashcard Master",
    desc: "Mark 15 flashcards as Known during revision.",
    xp: 140,
    target: 15,
    metric: (stats) => stats.known_flashcards,
  },
  {
    code: "quest_champion",
    title: "Quest Champion",
    desc: "Complete 3 full topic-based learning quests.",
    xp: 200,
    target: 3,
    metric: (stats) => stats.quests_completed,
  },
  {
    code: "syllabus_finisher",
    title: "Steady Planner",
    desc: "Complete 5 planned study tasks or syllabus topics.",
    xp: 110,
    target: 5,
    metric: (stats) => stats.completed_tasks + stats.completed_syllabus,
  },
];

export async function getAchievementStats(userId) {
  const uid = Number(userId);
  const progress = await ensureProgressRow(uid);
  const savedCount =
    (await db.prepare("SELECT COUNT(*) AS c FROM saved_explanations WHERE user_id = ?").get(uid))?.c || 0;
  const pdfCount =
    (await db.prepare("SELECT COUNT(*) AS c FROM pdf_documents WHERE user_id = ?").get(uid))?.c || 0;
  const knownCards =
    (await db.prepare("SELECT COUNT(*) AS c FROM flashcards WHERE user_id = ? AND status = 'known'").get(uid))?.c || 0;
  const completedTasks =
    (await db.prepare("SELECT COUNT(*) AS c FROM study_tasks WHERE user_id = ? AND is_completed = 1").get(uid))?.c || 0;
  const completedSyllabus =
    (await db.prepare("SELECT COUNT(*) AS c FROM syllabus_topics WHERE user_id = ? AND status = 'completed'").get(uid))?.c || 0;

  return {
    doubts_solved: progress.doubts_solved,
    quizzes_completed: progress.quizzes_completed,
    quests_completed: progress.quests_completed,
    best_streak: progress.best_streak,
    current_streak: progress.current_streak,
    library_count: Number(savedCount) + Number(pdfCount),
    known_flashcards: Number(knownCards),
    completed_tasks: Number(completedTasks),
    completed_syllabus: Number(completedSyllabus),
  };
}

async function applyXpMutation(uid, xpDelta, { incrementDoubt = false, incrementQuest = false, incrementQuiz = false } = {}) {
  const progress = await ensureProgressRow(uid);
  const today = todayDateKey(0);
  const yesterday = todayDateKey(-1);

  let nextStreak = progress.current_streak;
  if (!progress.last_activity_date) {
    nextStreak = 1;
  } else if (progress.last_activity_date === today) {
    nextStreak = Math.max(1, progress.current_streak);
  } else if (progress.last_activity_date === yesterday) {
    nextStreak = progress.current_streak + 1;
  } else {
    nextStreak = 1;
  }

  const nextBest = Math.max(progress.best_streak, nextStreak);
  const nextXp = Math.max(0, progress.total_xp + Math.max(0, Number(xpDelta) || 0));
  const nextLevel = levelForXp(nextXp);
  const nextDoubts = progress.doubts_solved + (incrementDoubt ? 1 : 0);
  const nextQuests = progress.quests_completed + (incrementQuest ? 1 : 0);
  const nextQuizzes = progress.quizzes_completed + (incrementQuiz ? 1 : 0);

  await db.prepare(
    `UPDATE user_progress
     SET total_xp = ?, level = ?, current_streak = ?, best_streak = ?, doubts_solved = ?, quests_completed = ?, quizzes_completed = ?, last_activity_date = ?
     WHERE user_id = ?`
  ).run(nextXp, nextLevel, nextStreak, nextBest, nextDoubts, nextQuests, nextQuizzes, today, uid);

  return db.prepare("SELECT * FROM user_progress WHERE user_id = ?").get(uid);
}

/**
 * Atomically awards XP strictly once per (user_id, source_type, source_id) key.
 * Returns { awarded: boolean, xp_awarded: number, progress, newly_unlocked: [] }.
 */
export async function awardXpOnce(
  userId,
  sourceType,
  sourceId,
  xpDelta,
  { incrementDoubt = false, incrementQuest = false, incrementQuiz = false } = {}
) {
  const uid = Number(userId);
  const key = String(sourceId);
  const nowIso = new Date().toISOString();

  return withTransaction(async () => {
    const insertRes = await db
      .prepare(
        `INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, xp_delta, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(uid, String(sourceType), key, Math.max(0, Number(xpDelta) || 0), nowIso);

    if (insertRes.changes === 0) {
      return {
        awarded: false,
        xp_awarded: 0,
        progress: await ensureProgressRow(uid),
        newly_unlocked: [],
      };
    }

    let progress = await applyXpMutation(uid, xpDelta, { incrementDoubt, incrementQuest, incrementQuiz });
    const newlyUnlocked = [];

    if (sourceType !== "achievement") {
      const stats = await getAchievementStats(uid);
      const earnedRows = await db
        .prepare("SELECT badge_code FROM achievements_earned WHERE user_id = ?")
        .all(uid);
      const earnedSet = new Set(earnedRows.map((r) => r.badge_code));

      for (const def of ACHIEVEMENT_DEFS) {
        if (earnedSet.has(def.code)) continue;
        const val = def.metric(stats);
        if (val >= def.target) {
          const badgeInsert = await db
            .prepare(
              `INSERT OR IGNORE INTO achievements_earned (user_id, badge_code, xp_reward, earned_at)
               VALUES (?, ?, ?, ?)`
            )
            .run(uid, def.code, def.xp, nowIso);
          if (badgeInsert.changes > 0) {
            await db.prepare(
              `INSERT OR IGNORE INTO xp_events (user_id, source_type, source_id, xp_delta, created_at)
               VALUES (?, 'achievement', ?, ?, ?)`
            ).run(uid, def.code, def.xp, nowIso);
            progress = await applyXpMutation(uid, def.xp);
            newlyUnlocked.push({ code: def.code, title: def.title, xp: def.xp });
          }
        }
      }
    }

    return {
      awarded: true,
      xp_awarded: Math.max(0, Number(xpDelta) || 0),
      progress,
      newly_unlocked: newlyUnlocked,
    };
  });
}

// Backwards-compatible helper used by doubts.
export async function awardLearningXp(userId, xpDelta, opts = {}) {
  const sourceId = `${Date.now()}-${crypto.randomUUID()}`;
  return awardXpOnce(userId, opts.sourceType || "learning", sourceId, xpDelta, opts);
}

// Doubt CRUD helpers
export async function createDoubtRecord({
  user_id,
  parent_doubt_id = null,
  subject,
  topic = null,
  difficulty,
  question,
  explanation_json,
  mode = "standard",
}) {
  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO doubts (user_id, parent_doubt_id, subject, topic, difficulty, question, explanation_json, mode, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      Number(user_id),
      parent_doubt_id ? Number(parent_doubt_id) : null,
      subject,
      topic || null,
      difficulty,
      question,
      JSON.stringify(explanation_json),
      mode,
      nowIso
    );
  return db.prepare("SELECT * FROM doubts WHERE id = ?").get(Number(info.lastInsertRowid));
}

export async function getOwnedDoubt(userId, doubtId) {
  const row = await db
    .prepare("SELECT * FROM doubts WHERE id = ? AND user_id = ?")
    .get(Number(doubtId), Number(userId));
  if (!row) return null;
  return {
    ...row,
    explanation_json: safeJsonParse(row.explanation_json, {}),
  };
}

export async function listTopLevelDoubts(userId, { subject, search, limit = 30, offset = 0 } = {}) {
  const uid = Number(userId);
  const conditions = ["user_id = ?", "parent_doubt_id IS NULL"];
  const params = [uid];

  if (subject && subject.trim()) {
    conditions.push("LOWER(subject) = LOWER(?)");
    params.push(subject.trim());
  }
  if (search && search.trim()) {
    const escaped = search.trim().replace(/[\\%_]/g, "\\$&");
    conditions.push("LOWER(question) LIKE LOWER(?) ESCAPE '\\'");
    params.push(`%${escaped}%`);
  }

  const where = conditions.join(" AND ");
  const total = (await db.prepare(`SELECT COUNT(*) AS c FROM doubts WHERE ${where}`).get(...params))?.c || 0;
  const rows = (
    await db
      .prepare(
        `SELECT * FROM doubts WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset)
  ).map((r) => ({ ...r, explanation_json: safeJsonParse(r.explanation_json, {}) }));

  return { total: Number(total), items: rows };
}

export async function listFollowupsForDoubt(userId, rootDoubtId) {
  const rows = await db
    .prepare(
      `SELECT * FROM doubts WHERE user_id = ? AND parent_doubt_id = ? ORDER BY created_at ASC, id ASC`
    )
    .all(Number(userId), Number(rootDoubtId));
  return rows.map((r) => ({ ...r, explanation_json: safeJsonParse(r.explanation_json, {}) }));
}

export async function isDoubtSaved(userId, doubtId) {
  const row = await db
    .prepare("SELECT id FROM saved_explanations WHERE user_id = ? AND doubt_id = ?")
    .get(Number(userId), Number(doubtId));
  return Boolean(row);
}

export async function saveDoubtBookmark(userId, doubt, title = null) {
  const uid = Number(userId);
  const existing = await db
    .prepare("SELECT * FROM saved_explanations WHERE user_id = ? AND doubt_id = ?")
    .get(uid, doubt.id);

  if (existing) {
    if (title && title.trim()) {
      const clean = title.trim().slice(0, 180);
      await db.prepare("UPDATE saved_explanations SET title = ? WHERE id = ? AND user_id = ?").run(
        clean,
        existing.id,
        uid
      );
      return {
        saved: await db.prepare("SELECT * FROM saved_explanations WHERE id = ?").get(existing.id),
        created: false,
      };
    }
    return { saved: existing, created: false };
  }

  const rawSummary =
    (doubt.explanation_json && (doubt.explanation_json.summary || doubt.explanation_json.simple)) || "";
  const cleanTitle = (title && title.trim() ? title.trim() : doubt.question).slice(0, 180);
  const summaryText = (String(rawSummary) || doubt.question).trim();
  const info = await db
    .prepare(
      `INSERT INTO saved_explanations (user_id, doubt_id, title, subject, summary_text, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(uid, doubt.id, cleanTitle, doubt.subject, summaryText, new Date().toISOString());

  return {
    saved: await db.prepare("SELECT * FROM saved_explanations WHERE id = ?").get(Number(info.lastInsertRowid)),
    created: true,
  };
}

export async function listSavedBookmarks(userId, { subject } = {}) {
  const uid = Number(userId);
  if (subject && subject.trim()) {
    return db
      .prepare(
        `SELECT * FROM saved_explanations WHERE user_id = ? AND LOWER(subject) = LOWER(?) ORDER BY created_at DESC, id DESC`
      )
      .all(uid, subject.trim());
  }
  return db
    .prepare("SELECT * FROM saved_explanations WHERE user_id = ? ORDER BY created_at DESC, id DESC")
    .all(uid);
}

export async function deleteOwnedDoubt(userId, doubtId) {
  const res = await db
    .prepare("DELETE FROM doubts WHERE id = ? AND user_id = ?")
    .run(Number(doubtId), Number(userId));
  return res.changes > 0;
}
