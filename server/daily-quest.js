import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { AIServiceError, generateDailyChallenge, getAiStatus } from "./ai.js";
import { db } from "./db.js";
import {
  awardXpOnce,
  DAILY_QUEST_XP,
  logActivity,
  safeJsonParse,
  todayDateKey,
  toPublicUser,
} from "./store.js";
import {
  buildSyllabusDailyChallenge,
  getTopicIntel,
  selectNextDailyQuestTopic,
} from "./syllabus-engine.js";
import { buildEnrichedSyllabus } from "./syllabus.js";
import {
  getMistakePatterns,
  isMemoryEnabled,
  recordDailyQuestMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";

async function serializeDailyQuest(row, activeTrack = "custom") {
  const tasks = safeJsonParse(row.tasks_json, []);
  const doneCount = tasks.filter((t) => t.done).length;
  const metaTask = tasks.find((t) => t && t._meta);
  const cleanTasks = tasks
    .filter((t) => t && !t._meta)
    .map((t, idx) => ({
      id: Number(t.id || idx + 1),
      title: String(t.title || ""),
      meta: String(t.meta || t.description || ""),
      done: Boolean(t.done),
    }));

  let chapter = metaTask?._meta?.chapter || "";
  if (!chapter && row.user_id) {
    try {
      const topicRow = await db
        .prepare(
          `SELECT st.chapter
           FROM syllabus_topics st
           JOIN syllabus_subjects ss ON ss.id = st.subject_id
           WHERE st.user_id = ? AND LOWER(ss.name) = LOWER(?) AND LOWER(st.title) = LOWER(?)
           LIMIT 1`
        )
        .get(row.user_id, row.subject, row.topic);
      chapter = topicRow?.chapter || "";
    } catch {
      chapter = "";
    }
  }

  const intel = getTopicIntel({
    subject: row.subject,
    topic: row.topic,
    chapter,
    trackCode: activeTrack,
  });

  const isAi = Boolean(row.is_ai_generated);
  return {
    id: row.id,
    quest_date: row.quest_date,
    setup_required: false,
    subject: row.subject,
    chapter: chapter || intel.chapter || "General",
    topic: row.topic,
    title: row.title,
    learning_objective: intel.objective,
    challenge_question: row.challenge_question,
    tasks: cleanTasks,
    steps_done: cleanTasks.filter((t) => t.done).length,
    steps_total: cleanTasks.length,
    progress_pct: cleanTasks.length
      ? Math.round((cleanTasks.filter((t) => t.done).length / cleanTasks.length) * 100)
      : 0,
    xp_reward: row.xp_reward,
    is_ai_generated: isAi,
    is_fallback: !isAi,
    provenance: isAi ? "gemini" : intel.provenance,
    claimed: Boolean(row.claimed_at),
    claimed_at: row.claimed_at,
    _raw_done_count: doneCount,
  };
}

export const dailyQuestRouter = createAsyncRouter();
dailyQuestRouter.use(requireAuth);

dailyQuestRouter.get("/today", async (req, res) => {
  const dateKey = todayDateKey(0);
  const publicUser = toPublicUser(req.user);
  const activeTrack = publicUser.active_track || "custom";

  let row = await db
    .prepare("SELECT * FROM daily_quests WHERE user_id = ? AND quest_date = ?")
    .get(req.user.id, dateKey);

  if (!row) {
    // Pull strictly from the student's own enriched syllabus (single source of truth).
    const enrichedSyllabus = await buildEnrichedSyllabus(req.user.id);
    const enrichedTopics = (enrichedSyllabus.subjects || []).flatMap((s) => s.topics || []);

    let recentDailyTopics = [];
    try {
      recentDailyTopics = await db
        .prepare(
          `SELECT subject, topic, quest_date
           FROM daily_quests
           WHERE user_id = ?
           ORDER BY quest_date DESC
           LIMIT 7`
        )
        .all(req.user.id);
    } catch {
      recentDailyTopics = [];
    }

    let mem = { contextBlock: "" };
    let mistakes = [];
    try {
      const memEnabled = await isMemoryEnabled(req.user.id);
      if (memEnabled) {
        mistakes = await getMistakePatterns(req.user.id);
      }
    } catch {
      mistakes = [];
    }

    const selection = selectNextDailyQuestTopic({
      user: publicUser,
      enrichedTopics,
      recentDailyTopics,
      mistakes,
    });

    // Never invent an unrelated global subject (like Physics) when the student has no syllabus yet.
    if (!selection) {
      return res.json({
        id: null,
        quest_date: dateKey,
        setup_required: true,
        subject: "",
        chapter: "",
        topic: "",
        title: "Set up your syllabus to unlock today's Daily Quest",
        learning_objective: "",
        challenge_question:
          "Choose your academic track or add your own subjects and topics so every Daily Quest matches what you are actually studying.",
        message:
          "No syllabus topics found for your account yet. Complete Academic Setup or add a subject and topic in Syllabus Tracker to receive personalized Daily Quests.",
        tasks: [],
        steps_done: 0,
        steps_total: 0,
        progress_pct: 0,
        xp_reward: DAILY_QUEST_XP,
        is_ai_generated: false,
        is_fallback: false,
        provenance: "none",
        claimed: false,
        claimed_at: null,
      });
    }

    try {
      mem = await retrieveRelevantMemories(req.user.id, {
        query: `${selection.subject} ${selection.chapter} ${selection.topic}`,
        subject: selection.subject,
        topic: selection.topic,
        limit: 4,
        trackRetrieval: true,
      });
    } catch {
      mem = { contextBlock: "" };
    }

    let aiChallenge = null;
    let isAi = false;
    if (getAiStatus().available) {
      try {
        aiChallenge = await generateDailyChallenge({
          subject: selection.subject,
          topic: selection.topic,
          dateKey,
          memoryContext: mem.contextBlock,
        });
        isAi = Boolean(aiChallenge && Array.isArray(aiChallenge.tasks) && aiChallenge.tasks.length > 0);
      } catch (err) {
        if (!(err instanceof AIServiceError)) {
          console.warn("[daily-quest] unexpected_error_fallback:", err?.name || "Error");
        }
        aiChallenge = null;
        isAi = false;
      }
    }

    const syllabusFallback = buildSyllabusDailyChallenge({
      selection,
      mistakes,
      dateKey,
    });

    const finalSubject = selection.subject;
    const finalTopic = selection.topic;
    const finalChapter = selection.chapter || syllabusFallback.chapter || "General";
    const finalTitle = isAi ? aiChallenge.title : syllabusFallback.title;
    const finalQuestion = isAi
      ? aiChallenge.challenge_question
      : `Explain the core intuition behind "${finalTopic}" (${finalChapter}) in ${finalSubject}, and name one common mistake to avoid.`;
    const finalTasks = isAi
      ? aiChallenge.tasks.map((t, idx) => ({
          id: Number(t.id || idx + 1),
          title: String(t.title || ""),
          meta: String(t.meta || ""),
          done: false,
        }))
      : syllabusFallback.tasks.map((t, idx) => ({
          id: idx + 1,
          title: t.title,
          meta: t.description,
          done: false,
        }));

    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `INSERT OR IGNORE INTO daily_quests (user_id, quest_date, subject, topic, title, challenge_question, tasks_json, xp_reward, is_ai_generated, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user.id,
        dateKey,
        finalSubject,
        finalTopic,
        finalTitle,
        finalQuestion,
        JSON.stringify(finalTasks),
        DAILY_QUEST_XP,
        isAi ? 1 : 0,
        nowIso
      );

    row = await db
      .prepare("SELECT * FROM daily_quests WHERE user_id = ? AND quest_date = ?")
      .get(req.user.id, dateKey);

    const payload = await serializeDailyQuest(row, activeTrack);
    delete payload._raw_done_count;
    return res.json({
      ...payload,
      chapter: finalChapter,
      selection_reason: selection.selection_reason,
      selection_label: syllabusFallback.selection_label,
      notice: isAi
        ? null
        : "Generated from your selected syllabus and learning progress (AI currently unavailable or skipped).",
    });
  }

  const payload = await serializeDailyQuest(row, activeTrack);
  delete payload._raw_done_count;
  return res.json(payload);
});

dailyQuestRouter.post("/today/steps/:stepId", async (req, res) => {
  const dateKey = todayDateKey(0);
  const stepId = Number(req.params.stepId);
  const row = await db
    .prepare("SELECT * FROM daily_quests WHERE user_id = ? AND quest_date = ?")
    .get(req.user.id, dateKey);
  if (!row) return res.status(404).json({ detail: "Today's daily quest has not been initialized yet." });
  if (row.claimed_at) {
    return res.status(409).json({ detail: "Today's daily quest reward has already been claimed." });
  }

  const tasks = safeJsonParse(row.tasks_json, []);
  const target = tasks.find((t) => Number(t.id) === stepId);
  if (!target) return res.status(404).json({ detail: "Step not found." });

  target.done = req.body?.done !== undefined ? Boolean(req.body.done) : !target.done;
  const allDone = tasks.length > 0 && tasks.every((t) => t.done);

  await db
    .prepare("UPDATE daily_quests SET tasks_json = ?, completed_at = ? WHERE id = ? AND user_id = ?")
    .run(JSON.stringify(tasks), allDone ? new Date().toISOString() : null, row.id, req.user.id);

  const updated = await db.prepare("SELECT * FROM daily_quests WHERE id = ?").get(row.id);
  const payload = await serializeDailyQuest(updated, req.user.active_track || "custom");
  delete payload._raw_done_count;
  return res.json(payload);
});

dailyQuestRouter.post("/today/claim", async (req, res) => {
  const dateKey = todayDateKey(0);
  const row = await db
    .prepare("SELECT * FROM daily_quests WHERE user_id = ? AND quest_date = ?")
    .get(req.user.id, dateKey);
  if (!row) return res.status(404).json({ detail: "Today's daily quest has not been initialized yet." });

  if (row.claimed_at) {
    const existingPayload = await serializeDailyQuest(row, req.user.active_track || "custom");
    delete existingPayload._raw_done_count;
    return res.status(409).json({
      detail: "Daily quest reward was already claimed today.",
      quest: existingPayload,
    });
  }

  const tasks = safeJsonParse(row.tasks_json, []);
  if (tasks.length === 0 || tasks.some((t) => !t.done)) {
    return res.status(400).json({ detail: "Complete all daily quest steps before claiming your reward." });
  }

  const nowIso = new Date().toISOString();
  await db
    .prepare(
      "UPDATE daily_quests SET claimed_at = ?, completed_at = COALESCE(completed_at, ?) WHERE id = ? AND user_id = ?"
    )
    .run(nowIso, nowIso, row.id, req.user.id);

  const xpResult = await awardXpOnce(req.user.id, "daily_quest", dateKey, row.xp_reward);
  if (xpResult.awarded) {
    await logActivity(req.user.id, {
      activity_type: "daily_quest",
      subject: row.subject,
      topic: row.topic,
      minutes: 10,
    });
    try {
      if (await isMemoryEnabled(req.user.id)) {
        await recordDailyQuestMemory(req.user.id, row);
      }
    } catch (err) {
      console.warn("[daily-quest] memory_write_failed:", err?.name || "Error");
    }
  }

  const updated = await db.prepare("SELECT * FROM daily_quests WHERE id = ?").get(row.id);
  const payload = await serializeDailyQuest(updated, req.user.active_track || "custom");
  delete payload._raw_done_count;
  return res.json({
    ...payload,
    xp_awarded: xpResult.xp_awarded,
    newly_unlocked: xpResult.newly_unlocked,
  });
});
