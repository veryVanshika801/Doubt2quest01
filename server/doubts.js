import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import {
  AIServiceError,
  generateDoubtExplanation,
  generateExplainDifferently,
  generateFlashcards,
  generateFollowupExplanation,
  generateQuestPlan,
  generateQuizQuestions,
} from "./ai.js";
import { db, withTransaction } from "./db.js";
import {
  FALLBACK_NOTICE,
  buildFallbackQuest,
  buildFallbackQuiz,
  classifyFallbackReason,
} from "./practice-fallback.js";
import {
  awardXpOnce,
  createDoubtRecord,
  deleteOwnedDoubt,
  DOUBT_XP_REWARD,
  EXPLAIN_DIFF_XP_REWARD,
  FOLLOWUP_XP_REWARD,
  getOwnedDoubt,
  isDoubtSaved,
  listFollowupsForDoubt,
  listSavedBookmarks,
  listTopLevelDoubts,
  logActivity,
  safeJsonParse,
  saveDoubtBookmark,
} from "./store.js";
import {
  isMemoryEnabled,
  recordDoubtMemory,
  recordFollowupOrStyleMemory,
  recordQuestMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";
import { buildSyllabusFlashcards } from "./syllabus-engine.js";

const DIFFICULTIES = new Set(["beginner", "intermediate", "advanced"]);
const EXPLAIN_MODES = new Set(["simpler", "example", "analogy", "step_by_step"]);
const QUEST_COMPLETION_BONUS_XP = 30;

function serializeDoubt(doubt, xpAwarded = 0) {
  return {
    id: doubt.id,
    subject: doubt.subject,
    topic: doubt.topic ?? null,
    difficulty: doubt.difficulty,
    question: doubt.question,
    parent_doubt_id: doubt.parent_doubt_id ?? null,
    mode: doubt.mode || "standard",
    explanation:
      typeof doubt.explanation_json === "string"
        ? safeJsonParse(doubt.explanation_json, null)
        : doubt.explanation_json || null,
    xp_awarded: xpAwarded,
    created_at: doubt.created_at,
  };
}

function serializeSaved(saved) {
  return {
    id: saved.id,
    doubt_id: saved.doubt_id,
    title: saved.title,
    subject: saved.subject,
    summary_text: saved.summary_text,
    created_at: saved.created_at,
  };
}

function handleAiError(res, err) {
  if (err instanceof AIServiceError) {
    return res.status(err.statusCode).json({ detail: err.message });
  }
  return res.status(502).json({
    detail: "AI service encountered an unexpected error. Please try again.",
  });
}

function parseDoubtId(raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export const doubtsRouter = createAsyncRouter();

doubtsRouter.use(requireAuth);

doubtsRouter.post("/", async (req, res) => {
  const body = req.body || {};
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const topic = typeof body.topic === "string" && body.topic.trim() ? body.topic.trim().slice(0, 120) : null;
  const difficulty = typeof body.difficulty === "string" ? body.difficulty.trim().toLowerCase() : "intermediate";

  if (question.length < 5 || question.length > 2000) {
    return res.status(422).json({ detail: "Question must be between 5 and 2000 characters." });
  }
  if (subject.length < 2 || subject.length > 80) {
    return res.status(422).json({ detail: "Subject must be between 2 and 80 characters." });
  }
  if (!DIFFICULTIES.has(difficulty)) {
    return res.status(422).json({ detail: "Difficulty must be beginner, intermediate, or advanced." });
  }

  let mem = { used: false, memory_enabled: false, items: [], contextBlock: "", mistake_alerts: [], preferred_style: null };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: question,
      subject,
      topic: topic || "",
      limit: 6,
      trackRetrieval: true,
    });
  } catch {
    // PS08 memory failure must not block doubt explanations
  }

  let explanation;
  try {
    explanation = await generateDoubtExplanation({
      question,
      subject,
      difficulty,
      learningLevel: req.user.learning_level,
      topic,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    return handleAiError(res, err);
  }

  const doubt = await createDoubtRecord({
    user_id: req.user.id,
    subject,
    topic,
    difficulty,
    question,
    explanation_json: explanation,
    mode: "standard",
  });

  const xpResult = await awardXpOnce(req.user.id, "doubt", doubt.id, DOUBT_XP_REWARD, {
    incrementDoubt: true,
  });
  await logActivity(req.user.id, {
    activity_type: "doubt",
    subject,
    topic: topic || subject,
    minutes: 8,
  });

  let savedMemoryAction = "disabled";
  try {
    if (await isMemoryEnabled(req.user.id)) {
      const savedMem = await recordDoubtMemory(req.user.id, { ...doubt, explanation });
      savedMemoryAction = savedMem?.action || "saved";
    }
  } catch {
    savedMemoryAction = "unavailable";
  }

  return res.status(201).json({
    ...serializeDoubt(doubt, xpResult.xp_awarded),
    newly_unlocked: xpResult.newly_unlocked,
    personalization: {
      used: mem.used,
      memory_enabled: mem.memory_enabled,
      memory_count: mem.items.length,
      retrieved_memories: mem.items.map((m) => ({
        id: m.id,
        category: m.category,
        subject: m.subject,
        topic: m.topic,
        title: m.title,
        status: m.status,
        reasons: m.reasons,
      })),
      mistake_alerts: mem.mistake_alerts,
      preferred_style: mem.preferred_style,
      saved_memory_action: savedMemoryAction,
    },
  });
});

doubtsRouter.get("/", async (req, res) => {
  const subject = typeof req.query.subject === "string" ? req.query.subject.slice(0, 80) : undefined;
  const search = typeof req.query.q === "string" ? req.query.q.slice(0, 120) : undefined;
  const rawLimit = Number(req.query.limit);
  const rawOffset = Number(req.query.offset);
  const limit = Number.isInteger(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 30;
  const offset = Number.isInteger(rawOffset) ? Math.max(0, rawOffset) : 0;

  const { items, total } = await listTopLevelDoubts(req.user.id, { subject, search, limit, offset });
  return res.json({
    items: items.map((item) => serializeDoubt(item)),
    total,
  });
});

doubtsRouter.get("/saved", async (req, res) => {
  const subject = typeof req.query.subject === "string" ? req.query.subject.slice(0, 80) : undefined;
  const rows = await listSavedBookmarks(req.user.id, { subject });
  return res.json(rows.map(serializeSaved));
});

doubtsRouter.get("/:doubtId", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  if (!doubtId) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const doubt = await getOwnedDoubt(req.user.id, doubtId);
  if (!doubt) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const followups = await listFollowupsForDoubt(req.user.id, doubt.id);
  const isSaved = await isDoubtSaved(req.user.id, doubt.id);

  return res.json({
    ...serializeDoubt(doubt),
    is_saved: isSaved,
    followups: followups.map((item) => serializeDoubt(item)),
  });
});

doubtsRouter.post("/:doubtId/followup", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  if (!doubtId) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (question.length < 3 || question.length > 1500) {
    return res.status(422).json({ detail: "Follow-up question must be between 3 and 1500 characters." });
  }

  const parent = await getOwnedDoubt(req.user.id, doubtId);
  if (!parent) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const rootId = parent.parent_doubt_id || parent.id;
  const rootDoubt = (await getOwnedDoubt(req.user.id, rootId)) || parent;
  const existingFollowups = await listFollowupsForDoubt(req.user.id, rootDoubt.id);
  const priorContext = existingFollowups.map((f) => ({
    question: f.question,
    simple: String(f.explanation_json?.simple || ""),
  }));

  let mem = { used: false, memory_enabled: false, items: [], contextBlock: "", mistake_alerts: [], preferred_style: null };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: `${rootDoubt.question} ${question}`,
      subject: rootDoubt.subject,
      topic: rootDoubt.topic || "",
      limit: 5,
      trackRetrieval: true,
    });
  } catch {
    // PS08 memory failure must not block follow-up explanations
  }

  let explanation;
  try {
    explanation = await generateFollowupExplanation({
      originalQuestion: rootDoubt.question,
      originalExplanation: rootDoubt.explanation_json,
      priorFollowups: priorContext,
      followupQuestion: question,
      subject: rootDoubt.subject,
      difficulty: rootDoubt.difficulty,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    return handleAiError(res, err);
  }

  const followup = await createDoubtRecord({
    user_id: req.user.id,
    parent_doubt_id: rootDoubt.id,
    subject: rootDoubt.subject,
    topic: rootDoubt.topic,
    difficulty: rootDoubt.difficulty,
    question,
    explanation_json: explanation,
    mode: "followup",
  });
  const xpResult = await awardXpOnce(req.user.id, "followup", followup.id, FOLLOWUP_XP_REWARD);
  await logActivity(req.user.id, {
    activity_type: "followup",
    subject: rootDoubt.subject,
    topic: rootDoubt.topic || rootDoubt.subject,
    minutes: 4,
  });

  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordFollowupOrStyleMemory(req.user.id, rootDoubt, followup);
    }
  } catch {
    // PS08 memory failure must not block follow-up responses
  }

  return res.status(201).json({
    ...serializeDoubt(followup, xpResult.xp_awarded),
    newly_unlocked: xpResult.newly_unlocked,
    personalization: {
      used: mem.used,
      memory_enabled: mem.memory_enabled,
      memory_count: mem.items.length,
      retrieved_memories: mem.items.map((m) => ({
        id: m.id,
        category: m.category,
        subject: m.subject,
        topic: m.topic,
        title: m.title,
        status: m.status,
        reasons: m.reasons,
      })),
      mistake_alerts: mem.mistake_alerts,
      preferred_style: mem.preferred_style,
    },
  });
});

// Phase 6D: Explain Differently (simpler | example | analogy | step_by_step)
doubtsRouter.post("/:doubtId/explain-differently", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  if (!doubtId) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const mode = typeof req.body?.mode === "string" ? req.body.mode.trim().toLowerCase() : "simpler";
  if (!EXPLAIN_MODES.has(mode)) {
    return res.status(422).json({ detail: "Mode must be simpler, example, analogy, or step_by_step." });
  }

  const parent = await getOwnedDoubt(req.user.id, doubtId);
  if (!parent) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const rootId = parent.parent_doubt_id || parent.id;
  const rootDoubt = (await getOwnedDoubt(req.user.id, rootId)) || parent;
  const existingFollowups = await listFollowupsForDoubt(req.user.id, rootDoubt.id);
  const priorContext = existingFollowups.map((f) => ({
    question: f.question,
    simple: String(f.explanation_json?.simple || ""),
  }));

  let mem = { used: false, memory_enabled: false, items: [], contextBlock: "", mistake_alerts: [], preferred_style: null };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: rootDoubt.question,
      subject: rootDoubt.subject,
      topic: rootDoubt.topic || "",
      limit: 5,
      trackRetrieval: true,
    });
  } catch {
    // PS08 memory failure must not block explain-differently
  }

  let explanation;
  try {
    explanation = await generateExplainDifferently({
      originalQuestion: rootDoubt.question,
      originalExplanation: rootDoubt.explanation_json,
      priorFollowups: priorContext,
      mode,
      subject: rootDoubt.subject,
      difficulty: rootDoubt.difficulty,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    return handleAiError(res, err);
  }

  const labelMap = {
    simpler: "Explain more simply",
    example: "Explain with a worked example",
    analogy: "Explain with an analogy",
    step_by_step: "Explain step-by-step",
  };

  const entry = await createDoubtRecord({
    user_id: req.user.id,
    parent_doubt_id: rootDoubt.id,
    subject: rootDoubt.subject,
    topic: rootDoubt.topic,
    difficulty: rootDoubt.difficulty,
    question: labelMap[mode],
    explanation_json: explanation,
    mode,
  });

  const xpResult = await awardXpOnce(
    req.user.id,
    "explain_diff",
    `${rootDoubt.id}:${mode}`,
    EXPLAIN_DIFF_XP_REWARD
  );
  await logActivity(req.user.id, {
    activity_type: "explain_differently",
    subject: rootDoubt.subject,
    topic: rootDoubt.topic || rootDoubt.subject,
    minutes: 4,
  });

  let memEnabled = false;
  try {
    memEnabled = await isMemoryEnabled(req.user.id);
    if (memEnabled) {
      await recordFollowupOrStyleMemory(req.user.id, rootDoubt, entry);
    }
  } catch {
    memEnabled = false;
  }

  return res.status(201).json({
    ...serializeDoubt(entry, xpResult.xp_awarded),
    newly_unlocked: xpResult.newly_unlocked,
    personalization: {
      used: mem.used,
      memory_enabled: mem.memory_enabled,
      memory_count: mem.items.length,
      retrieved_memories: mem.items.map((m) => ({
        id: m.id,
        category: m.category,
        subject: m.subject,
        topic: m.topic,
        title: m.title,
        status: m.status,
        reasons: m.reasons,
      })),
      mistake_alerts: mem.mistake_alerts,
      preferred_style: memEnabled ? mode : mem.preferred_style,
    },
  });
});

// Convert doubt directly to Quiz, Flashcards, or Quest
doubtsRouter.post("/:doubtId/to-quiz", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  const doubt = doubtId ? await getOwnedDoubt(req.user.id, doubtId) : null;
  if (!doubt) return res.status(404).json({ detail: "Doubt not found." });

  const count = Math.min(10, Math.max(3, Number(req.body?.count) || 5));
  const contextText = `${doubt.question}\n${JSON.stringify(doubt.explanation_json || {})}`;

  let mem = { contextBlock: "" };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: doubt.question,
      subject: doubt.subject,
      topic: doubt.topic || "",
      limit: 4,
      trackRetrieval: true,
    });
  } catch {
    mem = { contextBlock: "" };
  }

  let generated;
  let isFallback = false;
  let fallbackReason = null;
  let notice = null;
  let provenance = "gemini";
  try {
    generated = await generateQuizQuestions({
      subject: doubt.subject,
      topic: doubt.topic || doubt.question.slice(0, 80),
      difficulty: doubt.difficulty,
      count,
      contextText,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    if (!(err instanceof AIServiceError)) {
      console.warn("[doubts] Unexpected quiz generation error, using practice fallback:", err?.name || "Error");
    }
    isFallback = true;
    fallbackReason = classifyFallbackReason(err);
    notice = FALLBACK_NOTICE;
    generated = buildFallbackQuiz({
      subject: doubt.subject,
      topic: doubt.topic || doubt.question.slice(0, 80),
      difficulty: doubt.difficulty,
      count,
      contextText,
      trackCode: req.user.active_track || "",
    });
    provenance = generated.provenance || "content_based_practice";
  }

  const sourceType = isFallback ? "doubt_fallback" : "doubt";
  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO quizzes (user_id, title, subject, topic, difficulty, source_type, source_id, question_count, questions_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      generated.title,
      doubt.subject,
      doubt.topic || doubt.question.slice(0, 80),
      doubt.difficulty,
      sourceType,
      doubt.id,
      generated.questions.length,
      JSON.stringify(generated.questions),
      nowIso
    );

  return res.status(201).json({
    id: Number(info.lastInsertRowid),
    title: generated.title,
    subject: doubt.subject,
    topic: doubt.topic || doubt.question.slice(0, 80),
    question_count: generated.questions.length,
    source_type: sourceType,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    notice,
  });
});

doubtsRouter.post("/:doubtId/to-flashcards", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  const doubt = doubtId ? await getOwnedDoubt(req.user.id, doubtId) : null;
  if (!doubt) return res.status(404).json({ detail: "Doubt not found." });

  const count = Math.min(10, Math.max(3, Number(req.body?.count) || 5));
  const contextText = `${doubt.question}\n${JSON.stringify(doubt.explanation_json || {})}`;

  let mem = { contextBlock: "" };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: doubt.question,
      subject: doubt.subject,
      topic: doubt.topic || "",
      limit: 4,
      trackRetrieval: true,
    });
  } catch {
    mem = { contextBlock: "" };
  }

  const cardTopic = doubt.topic || doubt.question.slice(0, 80);
  let cards;
  let isFallback = false;
  let fallbackReason = null;
  let notice = null;
  let provenance = "gemini";
  try {
    cards = await generateFlashcards({
      subject: doubt.subject,
      topic: cardTopic,
      count,
      contextText,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    isFallback = true;
    fallbackReason = classifyFallbackReason(err);
    notice = FALLBACK_NOTICE;
    const fb = buildSyllabusFlashcards({
      subject: doubt.subject,
      topic: cardTopic,
      count,
      contextText,
      trackCode: req.user.active_track || "",
    });
    cards = fb.cards;
    provenance = fb.provenance || "content_based_practice";
  }

  const sourceType = isFallback ? "doubt_fallback" : "doubt";
  const nowIso = new Date().toISOString();
  const created = await withTransaction(async () => {
    const stmt = db.prepare(
      `INSERT INTO flashcards (user_id, subject, topic, front, back, status, is_saved, source_type, source_id, review_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'new', 1, ?, ?, 0, ?, ?)`
    );
    const inserted = [];
    for (const c of cards) {
      const info = await stmt.run(
        req.user.id,
        doubt.subject,
        cardTopic,
        c.front,
        c.back,
        sourceType,
        doubt.id,
        nowIso,
        nowIso
      );
      inserted.push({ id: Number(info.lastInsertRowid), subject: doubt.subject, front: c.front, back: c.back });
    }
    return inserted;
  });

  return res.status(201).json({
    count: created.length,
    cards: created,
    source_type: sourceType,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    notice,
  });
});

doubtsRouter.post("/:doubtId/to-quest", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  const doubt = doubtId ? await getOwnedDoubt(req.user.id, doubtId) : null;
  if (!doubt) return res.status(404).json({ detail: "Doubt not found." });

  let mem = { contextBlock: "" };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: doubt.question,
      subject: doubt.subject,
      topic: doubt.topic || "",
      limit: 5,
      trackRetrieval: true,
    });
  } catch {
    mem = { contextBlock: "" };
  }

  let plan;
  let isFallback = false;
  let fallbackReason = null;
  let notice = null;
  let provenance = "gemini";
  try {
    plan = await generateQuestPlan({
      subject: doubt.subject,
      topic: doubt.topic || doubt.question.slice(0, 80),
      difficulty: doubt.difficulty,
      learningGoal: `Master: ${doubt.question.slice(0, 140)}`,
      studyTimeMinutes: 35,
      contextText: JSON.stringify(doubt.explanation_json || {}),
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    if (!(err instanceof AIServiceError)) {
      console.warn("[doubts] Unexpected quest generation error, using practice fallback:", err?.name || "Error");
    }
    isFallback = true;
    fallbackReason = classifyFallbackReason(err);
    notice = FALLBACK_NOTICE;
    plan = buildFallbackQuest({
      subject: doubt.subject,
      topic: doubt.topic || doubt.question.slice(0, 80),
      difficulty: doubt.difficulty,
      learningGoal: `Master: ${doubt.question.slice(0, 140)}`,
      studyTimeMinutes: 35,
      contextText: JSON.stringify(doubt.explanation_json || {}),
      trackCode: req.user.active_track || "",
    });
    provenance = plan.provenance || "content_based_practice";
  }

  const nowIso = new Date().toISOString();
  const totalXp = plan.tasks.reduce((sum, t) => sum + t.xp_reward, 0) + QUEST_COMPLETION_BONUS_XP;
  const questId = await withTransaction(async () => {
    const qInfo = await db
      .prepare(
        `INSERT INTO quests (user_id, title, subject, topic, difficulty, learning_goal, study_time_minutes, objective, xp_reward, source_doubt_id, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 35, ?, ?, ?, 'active', ?)`
      )
      .run(
        req.user.id,
        plan.title,
        doubt.subject,
        doubt.topic || doubt.question.slice(0, 80),
        doubt.difficulty,
        `Master: ${doubt.question.slice(0, 140)}`,
        plan.objective,
        totalXp,
        doubt.id,
        nowIso
      );
    const qId = Number(qInfo.lastInsertRowid);
    const taskStmt = db.prepare(
      `INSERT INTO quest_tasks (quest_id, user_id, step_order, title, description, xp_reward, estimated_minutes, is_completed)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (let idx = 0; idx < plan.tasks.length; idx += 1) {
      const t = plan.tasks[idx];
      await taskStmt.run(qId, req.user.id, idx + 1, t.title, t.description, t.xp_reward, t.estimated_minutes);
    }
    return qId;
  });

  let memorySaved = false;
  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordQuestMemory(
        req.user.id,
        {
          id: questId,
          subject: doubt.subject,
          topic: doubt.topic || doubt.question.slice(0, 80),
          title: plan.title,
          objective: plan.objective,
        },
        "created"
      );
      memorySaved = true;
    }
  } catch {
    memorySaved = false;
  }

  return res.status(201).json({
    id: questId,
    title: plan.title,
    xp_reward: totalXp,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    memory_saved: memorySaved,
    notice,
  });
});

doubtsRouter.post("/:doubtId/save", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  if (!doubtId) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const doubt = await getOwnedDoubt(req.user.id, doubtId);
  if (!doubt) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 180) : null;
  const { saved, created } = await saveDoubtBookmark(req.user.id, doubt, title);

  return res.status(created ? 201 : 200).json(serializeSaved(saved));
});

doubtsRouter.delete("/:doubtId", async (req, res) => {
  const doubtId = parseDoubtId(req.params.doubtId);
  if (!doubtId) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  const deleted = await deleteOwnedDoubt(req.user.id, doubtId);
  if (!deleted) {
    return res.status(404).json({ detail: "Doubt not found." });
  }

  return res.status(204).send();
});
