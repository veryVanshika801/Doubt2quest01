import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { AIServiceError, generateQuestPlan, getAiStatus } from "./ai.js";
import { db, withTransaction } from "./db.js";
import { awardXpOnce, logActivity } from "./store.js";
import {
  AI_RECOVERED_NOTICE,
  FALLBACK_NOTICE,
  PRACTICE_MODE_NOTICE,
  PRACTICE_QUEST_SUFFIX,
  PROVENANCE,
  buildSyllabusQuest,
  classifyFallbackReason,
} from "./syllabus-engine.js";
import {
  getMistakePatterns,
  isMemoryEnabled,
  recordQuestMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";

const DIFFICULTIES = new Set(["beginner", "intermediate", "advanced"]);
const QUEST_COMPLETION_BONUS_XP = 30;

function emptyMemoryResult() {
  return {
    used: false,
    memory_enabled: false,
    items: [],
    mistake_alerts: [],
    contextBlock: "",
  };
}

async function serializeQuest(questRow) {
  const rawTasks = await db
    .prepare(
      `SELECT id, step_order, title, description, xp_reward, estimated_minutes, is_completed, completed_at
       FROM quest_tasks WHERE quest_id = ? AND user_id = ? ORDER BY step_order ASC`
    )
    .all(questRow.id, questRow.user_id);
  const tasks = rawTasks.map((t) => ({
    ...t,
    is_completed: Boolean(t.is_completed),
  }));

  const doneCount = tasks.filter((t) => t.is_completed).length;
  const isFallback = String(questRow.title || "").endsWith(PRACTICE_QUEST_SUFFIX);
  return {
    id: questRow.id,
    title: questRow.title,
    subject: questRow.subject,
    topic: questRow.topic,
    difficulty: questRow.difficulty,
    learning_goal: questRow.learning_goal || "",
    study_time_minutes: questRow.study_time_minutes,
    objective: questRow.objective,
    xp_reward: questRow.xp_reward,
    status: questRow.status,
    source_doubt_id: questRow.source_doubt_id || null,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    is_fallback: isFallback,
    notice: isFallback ? FALLBACK_NOTICE : null,
    tasks_completed: doneCount,
    tasks_total: tasks.length,
    progress_pct: tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0,
    tasks,
    created_at: questRow.created_at,
    completed_at: questRow.completed_at,
  };
}

export const questsRouter = createAsyncRouter();
questsRouter.use(requireAuth);

questsRouter.get("/", async (req, res) => {
  const subject = typeof req.query.subject === "string" ? req.query.subject.trim() : "";
  const difficulty = typeof req.query.difficulty === "string" ? req.query.difficulty.trim().toLowerCase() : "";

  const conds = ["user_id = ?"];
  const params = [req.user.id];
  if (subject && subject !== "All") {
    conds.push("LOWER(subject) = LOWER(?)");
    params.push(subject);
  }
  if (difficulty && difficulty !== "all") {
    conds.push("LOWER(difficulty) = LOWER(?)");
    params.push(difficulty);
  }

  const rows = await db
    .prepare(`SELECT * FROM quests WHERE ${conds.join(" AND ")} ORDER BY created_at DESC, id DESC`)
    .all(...params);
  const items = await Promise.all(rows.map(serializeQuest));
  return res.json({ items, total: items.length });
});

questsRouter.post("/generate", async (req, res) => {
  const startedAt = Date.now();
  const body = req.body || {};
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const chapter = typeof body.chapter === "string" ? body.chapter.trim().slice(0, 120) : "";
  const difficulty = typeof body.difficulty === "string" ? body.difficulty.trim().toLowerCase() : "intermediate";
  const rawMode = typeof body.mode === "string" ? body.mode.trim().toLowerCase() : "auto";
  const mode = ["auto", "practice", "ai"].includes(rawMode) ? rawMode : "auto";
  const learningGoal = typeof body.learning_goal === "string" ? body.learning_goal.trim().slice(0, 300) : "";
  const studyTime = Math.min(240, Math.max(10, Math.round(Number(body.study_time_minutes) || 40)));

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
      query: `${subject} ${topic} ${learningGoal}`,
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
    console.warn("[gen:quest] memory_read_failed:", err?.name || "Error");
  }

  const wasInCooldown = getAiStatus().cooldown_active;
  let plan;
  let isFallback = false;
  let fallbackReason = null;
  let notice = null;
  let aiRecovered = false;
  let provenance = PROVENANCE.GEMINI;

  if (mode === "practice") {
    isFallback = true;
    fallbackReason = "practice_mode_selected";
    notice = PRACTICE_MODE_NOTICE;
    plan = buildSyllabusQuest({
      subject,
      topic,
      chapter,
      difficulty,
      learningGoal,
      studyTimeMinutes: studyTime,
      trackCode: req.user.active_track || "",
      memoryProfile: { mistakes },
      isFallback: true,
      modeLabel: "practice_fallback",
      notice,
    });
    provenance = plan.provenance;
  } else {
    try {
      plan = await generateQuestPlan({
        subject,
        topic,
        difficulty,
        learningGoal,
        studyTimeMinutes: studyTime,
        learningLevel: req.user.learning_level,
        memoryContext: mem.contextBlock,
      });
      if (wasInCooldown || getAiStatus().recovered_recently) {
        aiRecovered = true;
        notice = AI_RECOVERED_NOTICE;
      }
    } catch (err) {
      if (!(err instanceof AIServiceError)) {
        console.warn("[gen:quest] unexpected_error_fallback:", err?.name || "Error");
      }
      isFallback = true;
      fallbackReason = classifyFallbackReason(err);
      notice = FALLBACK_NOTICE;
      plan = buildSyllabusQuest({
        subject,
        topic,
        chapter,
        difficulty,
        learningGoal,
        studyTimeMinutes: studyTime,
        trackCode: req.user.active_track || "",
        memoryProfile: { mistakes },
        isFallback: true,
        modeLabel: "practice_fallback",
        notice,
      });
      provenance = plan.provenance;
    }
  }

  const nowIso = new Date().toISOString();
  const totalXp = plan.tasks.reduce((sum, t) => sum + t.xp_reward, 0) + QUEST_COMPLETION_BONUS_XP;

  const questRow = await withTransaction(async () => {
    const info = await db
      .prepare(
        `INSERT INTO quests (user_id, title, subject, topic, difficulty, learning_goal, study_time_minutes, objective, xp_reward, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        req.user.id,
        plan.title,
        subject,
        topic,
        difficulty,
        learningGoal || null,
        studyTime,
        plan.objective,
        totalXp,
        nowIso
      );

    const questId = Number(info.lastInsertRowid);
    const stmt = db.prepare(
      `INSERT INTO quest_tasks (quest_id, user_id, step_order, title, description, xp_reward, estimated_minutes, is_completed)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (let idx = 0; idx < plan.tasks.length; idx += 1) {
      const t = plan.tasks[idx];
      await stmt.run(questId, req.user.id, idx + 1, t.title, t.description, t.xp_reward, t.estimated_minutes);
    }
    return db.prepare("SELECT * FROM quests WHERE id = ?").get(questId);
  });

  let memorySaved = false;
  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordQuestMemory(req.user.id, questRow, "created");
      memorySaved = true;
    }
  } catch (err) {
    memorySaved = false;
    console.warn("[gen:quest] memory_write_failed:", err?.name || "Error");
  }

  console.info(
    `[gen:quest] source=${isFallback ? provenance : "gemini"} reason=${fallbackReason || "none"} memory_ok=${memoryOk} elapsed_ms=${Date.now() - startedAt}`
  );

  return res.status(201).json({
    ...(await serializeQuest(questRow)),
    chapter: plan.chapter || chapter,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    ai_recovered: aiRecovered,
    targeting_mistakes: Boolean(plan.targeting_mistakes),
    memory_saved: memorySaved,
    notice,
    personalization: {
      used: mem.used || Boolean(plan.targeting_mistakes),
      memory_enabled: mem.memory_enabled,
      memory_count: mem.items.length,
      targeting_mistakes: Boolean(plan.targeting_mistakes),
    },
  });
});

questsRouter.get("/:questId", async (req, res) => {
  const questId = Number(req.params.questId);
  if (!Number.isInteger(questId) || questId <= 0) {
    return res.status(404).json({ detail: "Quest not found." });
  }
  const row = await db
    .prepare("SELECT * FROM quests WHERE id = ? AND user_id = ?")
    .get(questId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Quest not found." });
  return res.json(await serializeQuest(row));
});

questsRouter.patch("/:questId/tasks/:taskId", async (req, res) => {
  const questId = Number(req.params.questId);
  const taskId = Number(req.params.taskId);
  if (!Number.isInteger(questId) || !Number.isInteger(taskId)) {
    return res.status(404).json({ detail: "Task not found." });
  }

  const quest = await db
    .prepare("SELECT * FROM quests WHERE id = ? AND user_id = ?")
    .get(questId, req.user.id);
  if (!quest) return res.status(404).json({ detail: "Quest not found." });

  const task = await db
    .prepare("SELECT * FROM quest_tasks WHERE id = ? AND quest_id = ? AND user_id = ?")
    .get(taskId, questId, req.user.id);
  if (!task) return res.status(404).json({ detail: "Task not found." });

  const nextDone = req.body?.is_completed !== undefined ? Boolean(req.body.is_completed) : !task.is_completed;
  const nowIso = new Date().toISOString();

  await db.prepare("UPDATE quest_tasks SET is_completed = ?, completed_at = ? WHERE id = ? AND user_id = ?").run(
    nextDone ? 1 : 0,
    nextDone ? nowIso : null,
    taskId,
    req.user.id
  );

  let xpAwarded = 0;
  let newlyUnlocked = [];

  if (nextDone) {
    const taskXp = await awardXpOnce(req.user.id, "quest_task", taskId, task.xp_reward);
    xpAwarded += taskXp.xp_awarded;
    newlyUnlocked = newlyUnlocked.concat(taskXp.newly_unlocked);
    if (taskXp.awarded) {
      await logActivity(req.user.id, {
        activity_type: "quest_task",
        subject: quest.subject,
        topic: quest.topic,
        minutes: task.estimated_minutes || 10,
      });
    }
  }

  const remaining = (
    await db
      .prepare("SELECT COUNT(*) AS c FROM quest_tasks WHERE quest_id = ? AND is_completed = 0")
      .get(questId)
  )?.c;

  if (Number(remaining) === 0 && quest.status !== "completed") {
    await db.prepare("UPDATE quests SET status = 'completed', completed_at = ? WHERE id = ? AND user_id = ?").run(
      nowIso,
      questId,
      req.user.id
    );
    const bonusXp = await awardXpOnce(
      req.user.id,
      "quest_complete",
      questId,
      QUEST_COMPLETION_BONUS_XP,
      { incrementQuest: true }
    );
    xpAwarded += bonusXp.xp_awarded;
    newlyUnlocked = newlyUnlocked.concat(bonusXp.newly_unlocked);
    try {
      if (await isMemoryEnabled(req.user.id)) {
        await recordQuestMemory(req.user.id, quest, "completed");
      }
    } catch {
      // PS08 memory failure must not block quest completion
    }
  } else if (Number(remaining) > 0 && quest.status === "completed") {
    await db.prepare("UPDATE quests SET status = 'active', completed_at = NULL WHERE id = ? AND user_id = ?").run(
      questId,
      req.user.id
    );
  }

  const updated = await db.prepare("SELECT * FROM quests WHERE id = ?").get(questId);
  return res.json({
    ...(await serializeQuest(updated)),
    xp_awarded: xpAwarded,
    newly_unlocked: newlyUnlocked,
  });
});

questsRouter.post("/:questId/complete", async (req, res) => {
  const questId = Number(req.params.questId);
  const quest = await db
    .prepare("SELECT * FROM quests WHERE id = ? AND user_id = ?")
    .get(questId, req.user.id);
  if (!quest) return res.status(404).json({ detail: "Quest not found." });

  const nowIso = new Date().toISOString();
  const tasks = await db
    .prepare("SELECT * FROM quest_tasks WHERE quest_id = ? AND user_id = ?")
    .all(questId, req.user.id);

  let xpAwarded = 0;
  let newlyUnlocked = [];

  for (const t of tasks) {
    if (!t.is_completed) {
      await db.prepare("UPDATE quest_tasks SET is_completed = 1, completed_at = ? WHERE id = ?").run(nowIso, t.id);
      const r = await awardXpOnce(req.user.id, "quest_task", t.id, t.xp_reward);
      xpAwarded += r.xp_awarded;
      newlyUnlocked = newlyUnlocked.concat(r.newly_unlocked);
    }
  }

  await db.prepare("UPDATE quests SET status = 'completed', completed_at = ? WHERE id = ? AND user_id = ?").run(
    quest.completed_at || nowIso,
    questId,
    req.user.id
  );
  const bonus = await awardXpOnce(req.user.id, "quest_complete", questId, QUEST_COMPLETION_BONUS_XP, {
    incrementQuest: true,
  });
  xpAwarded += bonus.xp_awarded;
  newlyUnlocked = newlyUnlocked.concat(bonus.newly_unlocked);

  if (xpAwarded > 0) {
    await logActivity(req.user.id, {
      activity_type: "quest_complete",
      subject: quest.subject,
      topic: quest.topic,
      minutes: quest.study_time_minutes || 25,
    });
  }
  try {
    if (quest.status !== "completed" && (await isMemoryEnabled(req.user.id))) {
      await recordQuestMemory(req.user.id, quest, "completed");
    }
  } catch {
    // PS08 memory failure must not block quest completion
  }

  const updated = await db.prepare("SELECT * FROM quests WHERE id = ?").get(questId);
  return res.json({
    ...(await serializeQuest(updated)),
    xp_awarded: xpAwarded,
    newly_unlocked: newlyUnlocked,
  });
});

questsRouter.delete("/:questId", async (req, res) => {
  const questId = Number(req.params.questId);
  const resDel = await db
    .prepare("DELETE FROM quests WHERE id = ? AND user_id = ?")
    .run(questId, req.user.id);
  if (resDel.changes === 0) return res.status(404).json({ detail: "Quest not found." });
  return res.status(204).send();
});
