import crypto from "node:crypto";
import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import {
  AIServiceError,
  generateQuizQuestions,
  getAiStatus,
} from "./ai.js";
import { db } from "./db.js";
import { awardXpOnce, logActivity, safeJsonParse } from "./store.js";
import {
  AI_RECOVERED_NOTICE,
  FALLBACK_NOTICE,
  PRACTICE_MODE_NOTICE,
  PROVENANCE,
  buildSyllabusQuiz,
  classifyFallbackReason,
} from "./syllabus-engine.js";
import {
  getMistakePatterns,
  isMemoryEnabled,
  recordQuizAttemptMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";

const DIFFICULTIES = new Set(["beginner", "intermediate", "advanced"]);

function stripAnswers(questions) {
  return questions.map((q, index) => ({
    id: q.id || `q_${index + 1}`,
    index,
    type: q.type || "mcq",
    question: q.question,
    options: q.options || [],
    difficulty: q.difficulty || "",
    chapter: q.chapter || "",
    provenance: q.provenance || "",
  }));
}

function emptyMemoryResult() {
  return {
    used: false,
    memory_enabled: false,
    items: [],
    mistake_alerts: [],
    contextBlock: "",
  };
}

async function serializeQuizSummary(row) {
  const attemptsCount =
    (await db.prepare("SELECT COUNT(*) AS c FROM quiz_attempts WHERE quiz_id = ? AND user_id = ?").get(row.id, row.user_id))?.c || 0;
  const best =
    (await db.prepare("SELECT MAX(accuracy_pct) AS best FROM quiz_attempts WHERE quiz_id = ? AND user_id = ?").get(row.id, row.user_id))?.best;

  const sourceType = String(row.source_type || "");
  const isFallback =
    sourceType.includes("fallback") ||
    sourceType === PROVENANCE.SYLLABUS_BANK ||
    sourceType === PROVENANCE.TOPIC_TEMPLATE ||
    sourceType === PROVENANCE.CONTENT_PRACTICE;
  const isPracticeMode = sourceType.includes("practice_mode");
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    topic: row.topic,
    difficulty: row.difficulty,
    source_type: row.source_type,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance: isFallback ? (sourceType.includes("pdf") || sourceType.includes("doubt") ? PROVENANCE.CONTENT_PRACTICE : PROVENANCE.SYLLABUS_BANK) : PROVENANCE.GEMINI,
    is_fallback: isFallback,
    notice: isPracticeMode ? PRACTICE_MODE_NOTICE : isFallback ? FALLBACK_NOTICE : null,
    question_count: row.question_count,
    attempts_count: Number(attemptsCount),
    best_accuracy_pct: best === null || best === undefined ? null : Number(best),
    created_at: row.created_at,
  };
}

export const quizzesRouter = createAsyncRouter();
quizzesRouter.use(requireAuth);

quizzesRouter.get("/", async (req, res) => {
  const rows = await db
    .prepare("SELECT * FROM quizzes WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50")
    .all(req.user.id);
  const items = await Promise.all(rows.map(serializeQuizSummary));
  return res.json({ items, total: items.length });
});

quizzesRouter.get("/history", async (req, res) => {
  const rawRows = await db
    .prepare(
      `SELECT qa.*, q.title, q.subject, q.topic, q.difficulty
       FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       ORDER BY qa.created_at DESC, qa.id DESC
       LIMIT 50`
    )
    .all(req.user.id);
  const rows = rawRows.map((r) => ({
    id: r.id,
    quiz_id: r.quiz_id,
    title: r.title,
    subject: r.subject,
    topic: r.topic,
    difficulty: r.difficulty,
    score: r.score,
    total_questions: r.total_questions,
    accuracy_pct: r.accuracy_pct,
    xp_awarded: r.xp_awarded,
    created_at: r.created_at,
  }));

  const totalAttempts = rows.length;
  const avgAccuracy = totalAttempts
    ? Math.round(rows.reduce((sum, r) => sum + r.accuracy_pct, 0) / totalAttempts)
    : 0;

  return res.json({ items: rows, total: totalAttempts, average_accuracy_pct: avgAccuracy });
});

quizzesRouter.post("/generate", async (req, res) => {
  const startedAt = Date.now();
  const body = req.body || {};
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const chapter = typeof body.chapter === "string" ? body.chapter.trim().slice(0, 120) : "";
  const difficulty = typeof body.difficulty === "string" ? body.difficulty.trim().toLowerCase() : "intermediate";
  const rawMode = typeof body.mode === "string" ? body.mode.trim().toLowerCase() : "auto";
  const mode = ["auto", "practice", "ai"].includes(rawMode) ? rawMode : "auto";
  const revisionMode = Boolean(body.revision_mode);
  const count = Math.min(10, Math.max(3, Math.round(Number(body.count) || 5)));

  if (subject.length < 2 || subject.length > 80) {
    return res.status(422).json({ detail: "Please provide a valid subject." });
  }
  if (topic.length < 2 || topic.length > 140) {
    return res.status(422).json({ detail: "Please provide a topic (2–140 characters)." });
  }
  if (!DIFFICULTIES.has(difficulty)) {
    return res.status(422).json({ detail: "Difficulty must be beginner, intermediate, or advanced." });
  }

  let mem = emptyMemoryResult();
  let mistakes = [];
  let memoryOk = true;
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: `${subject} ${topic}`,
      subject,
      topic,
      limit: 5,
      trackRetrieval: true,
    });
    if (mem.memory_enabled) {
      mistakes = await getMistakePatterns(req.user.id);
    }
  } catch (err) {
    memoryOk = false;
    console.warn("[gen:quiz] memory_read_failed:", err?.name || "Error");
  }

  const wasInCooldown = getAiStatus().cooldown_active;
  let generated;
  let isFallback = false;
  let fallbackReason = null;
  let notice = null;
  let aiRecovered = false;
  let provenance = PROVENANCE.GEMINI;

  if (mode === "practice") {
    isFallback = true;
    fallbackReason = "practice_mode_selected";
    notice = PRACTICE_MODE_NOTICE;
    generated = buildSyllabusQuiz({
      subject,
      topic,
      chapter,
      difficulty,
      count,
      trackCode: req.user.active_track || "",
      memoryProfile: { mistakes },
      revisionMode,
      isFallback: true,
      modeLabel: "practice_fallback",
      notice,
    });
    provenance = generated.provenance;
  } else {
    try {
      generated = await generateQuizQuestions({
        subject,
        topic,
        difficulty,
        count,
        learningLevel: req.user.learning_level,
        memoryContext: mem.contextBlock,
      });
      generated.questions = generated.questions.map((q, idx) => ({
        ...q,
        id: q.id || `g_${Date.now().toString(36)}_${idx}`,
        difficulty,
        topic,
        chapter,
        provenance: PROVENANCE.GEMINI,
      }));
      if (wasInCooldown || getAiStatus().recovered_recently) {
        aiRecovered = true;
        notice = AI_RECOVERED_NOTICE;
      }
    } catch (err) {
      if (!(err instanceof AIServiceError)) {
        console.warn("[gen:quiz] unexpected_error_fallback:", err?.name || "Error");
      }
      isFallback = true;
      fallbackReason = classifyFallbackReason(err);
      notice = FALLBACK_NOTICE;
      generated = buildSyllabusQuiz({
        subject,
        topic,
        chapter,
        difficulty,
        count,
        trackCode: req.user.active_track || "",
        memoryProfile: { mistakes },
        revisionMode,
        isFallback: true,
        modeLabel: "practice_fallback",
        notice,
      });
      provenance = generated.provenance;
    }
  }

  const sourceType =
    mode === "practice"
      ? "practice_mode_fallback"
      : isFallback
        ? "practice_fallback"
        : "topic";
  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO quizzes (user_id, title, subject, topic, difficulty, source_type, question_count, questions_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      generated.title,
      subject,
      topic,
      difficulty,
      sourceType,
      generated.questions.length,
      JSON.stringify(generated.questions),
      nowIso
    );

  const quizId = Number(info.lastInsertRowid);
  console.info(
    `[gen:quiz] source=${isFallback ? provenance : "gemini"} reason=${fallbackReason || "none"} memory_ok=${memoryOk} elapsed_ms=${Date.now() - startedAt}`
  );

  return res.status(201).json({
    id: quizId,
    title: generated.title,
    subject,
    topic,
    chapter: generated.chapter || chapter,
    difficulty,
    source_type: sourceType,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    ai_recovered: aiRecovered,
    targeting_mistakes: Boolean(generated.targeting_mistakes),
    notice,
    question_count: generated.questions.length,
    questions: stripAnswers(generated.questions),
    submission_key: crypto.randomUUID(),
    personalization: {
      used: mem.used || Boolean(generated.targeting_mistakes),
      memory_enabled: mem.memory_enabled,
      memory_count: mem.items.length,
      mistake_alerts: mem.mistake_alerts,
      targeting_mistakes: Boolean(generated.targeting_mistakes),
    },
    created_at: nowIso,
  });
});

quizzesRouter.get("/:quizId", async (req, res) => {
  const quizId = Number(req.params.quizId);
  const row = await db
    .prepare("SELECT * FROM quizzes WHERE id = ? AND user_id = ?")
    .get(quizId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Quiz not found." });

  const questions = safeJsonParse(row.questions_json, []);
  const sourceType = String(row.source_type || "");
  const isFallback = sourceType.includes("fallback");
  const isPracticeMode = sourceType.includes("practice_mode");
  return res.json({
    id: row.id,
    title: row.title,
    subject: row.subject,
    topic: row.topic,
    difficulty: row.difficulty,
    source_type: row.source_type,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance: isFallback ? PROVENANCE.SYLLABUS_BANK : PROVENANCE.GEMINI,
    is_fallback: isFallback,
    notice: isPracticeMode ? PRACTICE_MODE_NOTICE : isFallback ? FALLBACK_NOTICE : null,
    question_count: questions.length,
    questions: stripAnswers(questions),
    submission_key: crypto.randomUUID(),
    created_at: row.created_at,
  });
});

quizzesRouter.post("/:quizId/submit", async (req, res) => {
  const quizId = Number(req.params.quizId);
  const row = await db
    .prepare("SELECT * FROM quizzes WHERE id = ? AND user_id = ?")
    .get(quizId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Quiz not found." });

  const body = req.body || {};
  const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
  const submissionKey =
    typeof body.submission_key === "string" && body.submission_key.trim().length >= 8
      ? body.submission_key.trim().slice(0, 120)
      : crypto.randomUUID();

  // Prevent duplicate submission replay from awarding duplicate XP or double-counting attempts.
  const existingAttempt = await db
    .prepare("SELECT * FROM quiz_attempts WHERE submission_key = ? AND user_id = ?")
    .get(submissionKey, req.user.id);
  if (existingAttempt) {
    return res.status(200).json({
      attempt_id: existingAttempt.id,
      quiz_id: quizId,
      duplicate: true,
      score: existingAttempt.score,
      total_questions: existingAttempt.total_questions,
      accuracy_pct: existingAttempt.accuracy_pct,
      xp_awarded: 0,
      results: safeJsonParse(existingAttempt.results_json, []),
      created_at: existingAttempt.created_at,
    });
  }

  const questions = safeJsonParse(row.questions_json, []);
  let score = 0;
  const results = questions.map((q, idx) => {
    const rawAns = answers[String(idx)] !== undefined ? answers[String(idx)] : answers[idx];
    if (q.type === "multi_select" && Array.isArray(q.correct_indices)) {
      const selectedArr = Array.isArray(rawAns)
        ? Array.from(new Set(rawAns.map(Number).filter((n) => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
        : [];
      const expectedArr = Array.from(new Set(q.correct_indices.map(Number))).sort((a, b) => a - b);
      const isCorrect =
        selectedArr.length === expectedArr.length &&
        selectedArr.every((v, i) => v === expectedArr[i]);
      if (isCorrect) score += 1;
      return {
        index: idx,
        type: q.type,
        question: q.question,
        options: q.options,
        selected_indices: selectedArr,
        selected_index: selectedArr.length ? selectedArr[0] : -1,
        correct_indices: expectedArr,
        correct_index: expectedArr[0] ?? 0,
        is_correct: isCorrect,
        explanation: q.explanation,
      };
    }

    const selectedIndex =
      rawAns !== null && rawAns !== "" && typeof rawAns !== "boolean" && Number.isInteger(Number(rawAns))
        ? Number(rawAns)
        : -1;
    const isCorrect = selectedIndex === q.correct_index;
    if (isCorrect) score += 1;
    return {
      index: idx,
      type: q.type || "mcq",
      question: q.question,
      options: q.options,
      selected_index: selectedIndex,
      correct_index: q.correct_index,
      is_correct: isCorrect,
      explanation: q.explanation,
    };
  });

  const total = questions.length;
  const accuracy = total > 0 ? Math.round((score / total) * 100) : 0;

  // Award XP once per quiz (or first completed attempt) to block XP farming.
  const xpCalc = Math.max(10, score * 10 + (accuracy >= 80 ? 15 : 0));
  const xpResult = await awardXpOnce(req.user.id, "quiz_first_pass", quizId, xpCalc, {
    incrementQuiz: true,
  });

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO quiz_attempts (quiz_id, user_id, submission_key, answers_json, results_json, score, total_questions, accuracy_pct, xp_awarded, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      quizId,
      req.user.id,
      submissionKey,
      JSON.stringify(answers),
      JSON.stringify(results),
      score,
      total,
      accuracy,
      xpResult.xp_awarded,
      nowIso
    );

  const attemptId = Number(info.lastInsertRowid);
  await logActivity(req.user.id, {
    activity_type: "quiz",
    subject: row.subject,
    topic: row.topic,
    minutes: Math.max(5, total * 2),
    score: accuracy,
  });

  let memoryUpdate = null;
  let memorySaved = false;
  try {
    if (await isMemoryEnabled(req.user.id)) {
      const m = await recordQuizAttemptMemory(req.user.id, {
        quiz: row,
        attemptId,
        score,
        total,
        accuracy,
        results,
      });
      memorySaved = true;
      memoryUpdate = {
        mistake_status: m.mistake_status,
        action: m.action,
        memory_title: m.memory?.title || "",
      };
    }
  } catch (err) {
    memorySaved = false;
    console.warn("[gen:quiz] memory_write_failed:", err?.name || "Error");
  }

  return res.status(201).json({
    attempt_id: attemptId,
    quiz_id: quizId,
    duplicate: false,
    score,
    total_questions: total,
    accuracy_pct: accuracy,
    xp_awarded: xpResult.xp_awarded,
    newly_unlocked: xpResult.newly_unlocked,
    memory_saved: memorySaved,
    revision_recommended: accuracy < 60 || memoryUpdate?.mistake_status === "recurring_difficulty",
    memory_update: memoryUpdate,
    results,
    created_at: nowIso,
  });
});

quizzesRouter.delete("/:quizId", async (req, res) => {
  const quizId = Number(req.params.quizId);
  const resDel = await db
    .prepare("DELETE FROM quizzes WHERE id = ? AND user_id = ?")
    .run(quizId, req.user.id);
  if (resDel.changes === 0) return res.status(404).json({ detail: "Quiz not found." });
  return res.status(204).send();
});
