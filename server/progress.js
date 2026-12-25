import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { db } from "./db.js";
import {
  ACHIEVEMENT_DEFS,
  ensureProgressRow,
  getAchievementStats,
  levelForXp,
  todayDateKey,
  xpToNextLevel,
} from "./store.js";
import {
  CONCEPT_RELATIONSHIPS,
  getMemorySummaryStats,
  getMistakePatterns,
  isMemoryEnabled,
  recordRevisionMemory,
} from "./memory-engine.js";
import { computeMasteryStatus } from "./syllabus-engine.js";
import { buildEnrichedSyllabus } from "./syllabus.js";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

async function computeRevisionQueue(userId) {
  const uid = Number(userId);
  const completedRows = await db
    .prepare("SELECT topic_key, subject, topic, completed_at FROM revision_completions WHERE user_id = ?")
    .all(uid);
  const completedMap = new Map(completedRows.map((r) => [r.topic_key, r]));

  const topicMap = new Map();

  // Pull weak/low quiz averages
  const quizTopics = await db
    .prepare(
      `SELECT q.subject, q.topic, AVG(qa.accuracy_pct) AS avg_score, COUNT(*) AS attempts, MAX(qa.created_at) AS last_at
       FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       GROUP BY q.subject, q.topic`
    )
    .all(uid);

  for (const row of quizTopics) {
    const key = `${row.subject}::${row.topic}`.toLowerCase();
    const avg = Math.round(Number(row.avg_score) || 0);
    const priority = avg < 60 ? "High" : avg < 80 ? "Medium" : "Low";
    topicMap.set(key, {
      topic_key: key,
      subject: row.subject,
      topic: row.topic,
      priority,
      priority_score: avg < 60 ? 95 - avg : avg < 80 ? 70 - avg / 2 : 20,
      reason: `Quiz avg ${avg}% across ${row.attempts} attempt${row.attempts === 1 ? "" : "s"}`,
      quiz_avg: avg,
    });
  }

  // Pull difficult flashcards
  const diffCards = await db
    .prepare(
      `SELECT subject, COALESCE(NULLIF(topic, ''), subject) AS topic, COUNT(*) AS c
       FROM flashcards WHERE user_id = ? AND status = 'difficult'
       GROUP BY subject, COALESCE(NULLIF(topic, ''), subject)`
    )
    .all(uid);

  for (const row of diffCards) {
    const key = `${row.subject}::${row.topic}`.toLowerCase();
    const existing = topicMap.get(key);
    const extra = `${row.c} difficult flashcard${row.c === 1 ? "" : "s"}`;
    if (existing) {
      existing.reason = `${existing.reason} · ${extra}`;
      existing.priority_score += Number(row.c) * 5;
      if (existing.priority !== "High" && row.c >= 2) existing.priority = "High";
    } else {
      topicMap.set(key, {
        topic_key: key,
        subject: row.subject,
        topic: row.topic,
        priority: row.c >= 2 ? "High" : "Medium",
        priority_score: row.c >= 2 ? 75 : 50,
        reason: extra,
        quiz_avg: null,
      });
    }
  }

  // Pull latest confidence ratings and flag overconfidence gaps
  const confRows = await db
    .prepare(
      `SELECT c1.subject, c1.topic, c1.confidence_level
       FROM confidence_records c1
       INNER JOIN (
         SELECT subject, topic, MAX(id) AS max_id
         FROM confidence_records WHERE user_id = ?
         GROUP BY subject, topic
       ) c2 ON c1.id = c2.max_id`
    )
    .all(uid);

  for (const row of confRows) {
    const key = `${row.subject}::${row.topic}`.toLowerCase();
    const existing = topicMap.get(key);
    const confPct = row.confidence_level * 20;
    if (existing && existing.quiz_avg !== null && confPct - existing.quiz_avg >= 20) {
      existing.priority = "High";
      existing.priority_score += 25;
      existing.reason += ` · Confidence gap (${row.confidence_level}/5 vs ${existing.quiz_avg}%)`;
    } else if (!existing && row.confidence_level <= 2) {
      topicMap.set(key, {
        topic_key: key,
        subject: row.subject,
        topic: row.topic,
        priority: row.confidence_level === 1 ? "High" : "Medium",
        priority_score: row.confidence_level === 1 ? 70 : 45,
        reason: `Low confidence (${row.confidence_level}/5)`,
        quiz_avg: null,
      });
    }
  }

  // Pull pending and in-progress syllabus topics scoped to active track when set
  const userTrackRow = await db.prepare("SELECT active_track FROM users WHERE id = ?").get(uid);
  const activeTrack = String(userTrackRow?.active_track || "custom").toLowerCase();
  const sylPending = await db
    .prepare(
      `SELECT st.title AS topic, ss.name AS subject, st.status, st.chapter, ss.track_code
       FROM syllabus_topics st
       JOIN syllabus_subjects ss ON ss.id = st.subject_id
       WHERE st.user_id = ? AND st.status != 'completed'
         AND (? = 'custom' OR ss.track_code = ?)
       ORDER BY CASE WHEN st.status = 'in_progress' THEN 0 ELSE 1 END, st.order_index ASC, st.id ASC
       LIMIT 10`
    )
    .all(uid, activeTrack, activeTrack);

  for (const row of sylPending) {
    const key = `${row.subject}::${row.topic}`.toLowerCase();
    const existing = topicMap.get(key);
    const sylNote =
      row.status === "in_progress"
        ? `Syllabus In Progress (${row.chapter})`
        : `Syllabus Not Started (${row.chapter})`;
    if (existing) {
      existing.chapter = existing.chapter || row.chapter || "";
      if (!existing.reason.includes("Syllabus")) {
        existing.reason += ` · ${sylNote}`;
      }
      if (row.status === "in_progress") existing.priority_score += 8;
    } else {
      topicMap.set(key, {
        topic_key: key,
        subject: row.subject,
        chapter: row.chapter || "",
        topic: row.topic,
        priority: row.status === "in_progress" ? "Medium" : "Low",
        priority_score: row.status === "in_progress" ? 42 : 18,
        reason: sylNote,
        quiz_avg: null,
        source: "syllabus",
      });
    }
  }

  // Incorporate persistent mistake-pattern memory (recurring difficulty vs isolated vs resolved)
  let mistakePatterns = [];
  try {
    mistakePatterns = await getMistakePatterns(uid);
  } catch {
    mistakePatterns = [];
  }
  for (const mp of mistakePatterns) {
    const key = `${mp.subject}::${mp.topic}`.toLowerCase();
    const existing = topicMap.get(key);
    if (mp.status === "recurring_difficulty") {
      const note = `Recurring difficulty (${mp.incorrect_count}x missed)`;
      if (existing) {
        existing.priority = "High";
        existing.priority_score += 28;
        existing.mistake_status = mp.status;
        if (!existing.reason.includes("Recurring")) existing.reason += ` · ${note}`;
      } else {
        topicMap.set(key, {
          topic_key: key,
          subject: mp.subject,
          topic: mp.topic,
          priority: "High",
          priority_score: 92,
          reason: note,
          quiz_avg: mp.last_accuracy_pct ?? null,
          mistake_status: mp.status,
        });
      }
    } else if (mp.status === "isolated_mistake" && existing) {
      existing.mistake_status = mp.status;
      if (!existing.reason.includes("isolated")) existing.reason += " · 1 isolated miss (gentle review)";
    } else if (mp.status === "improving" && existing) {
      existing.mistake_status = mp.status;
      existing.priority_score = Math.max(15, existing.priority_score - 10);
      if (!existing.reason.includes("Improving")) existing.reason += " · Improving trend";
    } else if ((mp.status === "resolved" || mp.status === "mastered") && existing) {
      existing.mistake_status = mp.status;
      existing.priority = "Low";
      existing.priority_score = Math.max(5, existing.priority_score - 35);
    }
  }

  const nowMs = Date.now();
  const items = Array.from(topicMap.values())
    .map((item) => {
      const comp = completedMap.get(item.topic_key);
      const daysSince = comp?.completed_at
        ? Math.floor(Math.max(0, (nowMs - new Date(comp.completed_at).getTime()) / (1000 * 60 * 60 * 24)))
        : null;
      return {
        ...item,
        done: Boolean(comp),
        completed_at: comp?.completed_at || null,
        days_since_revision: daysSince,
        needs_revisit:
          Boolean(comp) &&
          daysSince !== null &&
          ((item.mistake_status === "recurring_difficulty" && daysSince >= 3) || daysSince >= 10),
      };
    })
    .sort((a, b) => b.priority_score - a.priority_score);

  return items;
}

async function computeSyllabusOverview(userId) {
  const enriched = await buildEnrichedSyllabus(userId);
  const bySubject = (enriched.subjects || []).map((s) => ({
    name: s.name,
    track_code: s.track_code,
    chapter_count: s.chapter_count || 0,
    total_topics: s.total_topics || 0,
    completed_topics: s.completed_topics || 0,
    in_progress_topics: s.in_progress_topics || 0,
    pending_topics: s.pending_topics || 0,
    mastered_topics: s.mastered_topics || 0,
    needs_revision_topics: s.needs_revision_topics || 0,
    completion_pct: s.completion_pct || 0,
  }));

  return {
    summary: {
      total_subjects: enriched.overall.total_subjects || 0,
      total_chapters: enriched.overall.total_chapters || 0,
      total_topics: enriched.overall.total_topics || 0,
      completed_topics: enriched.overall.completed_topics || 0,
      in_progress_topics: enriched.overall.in_progress_topics || 0,
      pending_topics: enriched.overall.pending_topics || 0,
      mastered_topics: enriched.overall.mastered_topics || 0,
      needs_revision_topics: enriched.overall.needs_revision_topics || 0,
      completion_pct: enriched.overall.completion_pct || 0,
    },
    by_subject: bySubject,
  };
}

export const progressRouter = createAsyncRouter();
progressRouter.use(requireAuth);

progressRouter.get("/summary", async (req, res) => {
  const uid = req.user.id;
  const progress = await ensureProgressRow(uid);
  const stats = await getAchievementStats(uid);

  const quizStats = await db
    .prepare(
      `SELECT COUNT(*) AS attempts, AVG(accuracy_pct) AS avg_score
       FROM quiz_attempts WHERE user_id = ?`
    )
    .get(uid);

  const weekStart = todayDateKey(-6);
  const weeklyDoubtsRow = await db
    .prepare(
      "SELECT COUNT(*) AS c FROM doubts WHERE user_id = ? AND parent_doubt_id IS NULL AND substr(created_at, 1, 10) >= ?"
    )
    .get(uid, weekStart);
  const weeklyDoubts = weeklyDoubtsRow?.c || 0;

  const recentDoubts = await db
    .prepare(
      `SELECT id, subject, topic, question, created_at
       FROM doubts WHERE user_id = ? AND parent_doubt_id IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 4`
    )
    .all(uid);

  const activeQuestRows = await db
    .prepare(
      `SELECT id, title, subject, topic, status, xp_reward
       FROM quests WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 3`
    )
    .all(uid);
  const activeQuests = [];
  for (const q of activeQuestRows) {
    const t = await db
      .prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) AS done FROM quest_tasks WHERE quest_id = ?"
      )
      .get(q.id);
    const total = Number(t?.total || 0);
    const done = Number(t?.done || 0);
    activeQuests.push({
      ...q,
      tasks_total: total,
      tasks_completed: done,
      progress_pct: total ? Math.round((done / total) * 100) : 0,
    });
  }

  const upcomingTasks = await db
    .prepare(
      `SELECT id, title, subject, scheduled_date, priority, duration_minutes, is_completed
       FROM study_tasks WHERE user_id = ? AND is_completed = 0
       ORDER BY scheduled_date ASC, id DESC LIMIT 4`
    )
    .all(uid);

  // Weekly bars for dashboard chart (last 7 days)
  const dailyMap = new Map();
  for (let i = 6; i >= 0; i--) {
    const key = todayDateKey(-i);
    const d = new Date(`${key}T00:00:00Z`);
    dailyMap.set(key, { key, label: DAY_LABELS[d.getUTCDay()], minutes: 0 });
  }
  const actRows = await db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day_key, SUM(minutes) AS mins
       FROM activity_logs WHERE user_id = ? AND substr(created_at, 1, 10) >= ?
       GROUP BY day_key`
    )
    .all(uid, weekStart);
  for (const r of actRows) {
    if (dailyMap.has(r.day_key)) {
      dailyMap.get(r.day_key).minutes = Number(r.mins || 0);
    }
  }
  const weeklyBars = Array.from(dailyMap.values());

  const earnedBadges = await db
    .prepare("SELECT badge_code, earned_at FROM achievements_earned WHERE user_id = ? ORDER BY earned_at DESC")
    .all(uid);
  const earnedSet = new Set(earnedBadges.map((b) => b.badge_code));

  const revisionQueueAll = await computeRevisionQueue(uid);
  const revisionQueue = revisionQueueAll.filter((i) => !i.done).slice(0, 3);
  const todayQuest = await db
    .prepare("SELECT id, title, subject, xp_reward, tasks_json, claimed_at FROM daily_quests WHERE user_id = ? AND quest_date = ?")
    .get(uid, todayDateKey(0));

  const syllabusData = await computeSyllabusOverview(uid);
  let dailyQuestSummary = null;
  if (todayQuest) {
    let tasks = [];
    try {
      tasks = JSON.parse(todayQuest.tasks_json) || [];
    } catch {
      tasks = [];
    }
    dailyQuestSummary = {
      setup_required: false,
      title: todayQuest.title,
      subject: todayQuest.subject,
      xp_reward: todayQuest.xp_reward,
      steps_total: tasks.length,
      steps_done: tasks.filter((t) => t.done).length,
      claimed: Boolean(todayQuest.claimed_at),
    };
  } else if ((syllabusData.summary.total_topics || 0) === 0) {
    dailyQuestSummary = {
      setup_required: true,
      title: "Set up your syllabus",
      subject: "",
      xp_reward: 60,
      steps_total: 0,
      steps_done: 0,
      claimed: false,
    };
  }
  const unreadRow = await db
    .prepare("SELECT active_track, academic_meta_json FROM users WHERE id = ?")
    .get(uid);
  let academicMeta = {};
  try {
    academicMeta = JSON.parse(unreadRow?.academic_meta_json || "{}") || {};
  } catch {
    academicMeta = {};
  }

  return res.json({
    total_xp: progress.total_xp,
    level: levelForXp(progress.total_xp),
    xp_to_next_level: xpToNextLevel(progress.total_xp),
    current_streak: progress.current_streak,
    best_streak: progress.best_streak,
    doubts_solved: progress.doubts_solved,
    weekly_doubts: Number(weeklyDoubts),
    quests_completed: progress.quests_completed,
    quizzes_completed: Number(quizStats?.attempts || 0),
    avg_quiz_score:
      quizStats?.avg_score === null || quizStats?.avg_score === undefined
        ? null
        : Math.round(Number(quizStats.avg_score)),
    flashcards_known: stats.known_flashcards,
    library_count: stats.library_count,
    active_track: unreadRow?.active_track || "custom",
    academic_meta: academicMeta,
    syllabus_summary: syllabusData.summary,
    active_quests: activeQuests,
    recent_doubts: recentDoubts,
    upcoming_tasks: upcomingTasks,
    revision_queue: revisionQueue,
    weekly_activity: weeklyBars,
    daily_quest: dailyQuestSummary,
    badges_preview: ACHIEVEMENT_DEFS.slice(0, 3).map((d) => ({
      code: d.code,
      title: d.title,
      desc: d.desc,
      earned: earnedSet.has(d.code),
      pct: Math.min(100, Math.round((d.metric(stats) / d.target) * 100)),
    })),
  });
});

progressRouter.get("/analytics", async (req, res) => {
  const uid = req.user.id;
  const range = req.query.range === "month" ? "month" : "week";
  const progress = await ensureProgressRow(uid);

  const daysBack = range === "month" ? 27 : 6;
  const startDate = todayDateKey(-daysBack);

  const actSummary = await db
    .prepare(
      `SELECT SUM(minutes) AS mins, COUNT(*) AS events
       FROM activity_logs WHERE user_id = ? AND substr(created_at, 1, 10) >= ?`
    )
    .get(uid, startDate);

  const doubtCountRow = await db
    .prepare(
      `SELECT COUNT(*) AS c FROM doubts WHERE user_id = ? AND parent_doubt_id IS NULL AND substr(created_at, 1, 10) >= ?`
    )
    .get(uid, startDate);
  const doubtCount = doubtCountRow?.c || 0;

  const quizSummary = await db
    .prepare(
      `SELECT COUNT(*) AS c, AVG(accuracy_pct) AS avg_score
       FROM quiz_attempts WHERE user_id = ? AND substr(created_at, 1, 10) >= ?`
    )
    .get(uid, startDate);

  const questCountRow = await db
    .prepare(
      `SELECT COUNT(*) AS c FROM quests WHERE user_id = ? AND status = 'completed' AND substr(completed_at, 1, 10) >= ?`
    )
    .get(uid, startDate);
  const questCount = questCountRow?.c || 0;

  let bars = [];
  if (range === "week") {
    const map = new Map();
    for (let i = 6; i >= 0; i--) {
      const key = todayDateKey(-i);
      const d = new Date(`${key}T00:00:00Z`);
      map.set(key, { label: DAY_LABELS[d.getUTCDay()], value: 0 });
    }
    const rows = await db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day_key, SUM(minutes) AS mins
         FROM activity_logs WHERE user_id = ? AND substr(created_at, 1, 10) >= ?
         GROUP BY day_key`
      )
      .all(uid, startDate);
    for (const r of rows) {
      if (map.has(r.day_key)) map.get(r.day_key).value = Number(r.mins || 0);
    }
    bars = Array.from(map.values());
  } else {
    // 4 rolling weeks
    for (const wkIdx of [3, 2, 1, 0]) {
      const end = todayDateKey(-wkIdx * 7);
      const start = todayDateKey(-(wkIdx * 7 + 6));
      const row = await db
        .prepare(
          `SELECT SUM(minutes) AS mins FROM activity_logs
           WHERE user_id = ? AND substr(created_at, 1, 10) BETWEEN ? AND ?`
        )
        .get(uid, start, end);
      bars.push({ label: `Wk ${4 - wkIdx}`, value: Number(row?.mins || 0) });
    }
  }

  const maxVal = Math.max(10, ...bars.map((b) => b.value));
  const peakVal = Math.max(...bars.map((b) => b.value));
  bars = bars.map((b) => ({ ...b, peak: peakVal > 0 && b.value === peakVal }));

  const topicScores = await db
    .prepare(
      `SELECT q.topic, q.subject, ROUND(AVG(qa.accuracy_pct)) AS score, COUNT(*) AS attempts
       FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       GROUP BY q.subject, q.topic
       ORDER BY score ASC`
    )
    .all(uid);

  const totalMins = Number(actSummary?.mins || 0);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;

  const syllabusData = await computeSyllabusOverview(uid);
  const memorySummary = await getMemorySummaryStats(uid);

  return res.json({
    range,
    unit: "m",
    max: maxVal,
    total_minutes: totalMins,
    study_time_label: hours > 0 ? `${hours}h ${mins}m` : `${mins}m`,
    activity_events: Number(actSummary?.events || 0),
    doubts_solved: Number(doubtCount),
    quizzes_taken: Number(quizSummary?.c || 0),
    avg_quiz_score:
      quizSummary?.avg_score === null || quizSummary?.avg_score === undefined
        ? null
        : Math.round(Number(quizSummary.avg_score)),
    quests_completed: Number(questCount),
    current_streak: progress.current_streak,
    total_xp: progress.total_xp,
    bars,
    topic_scores: topicScores,
    syllabus_summary: syllabusData.summary,
    syllabus_by_subject: syllabusData.by_subject,
    memory_summary: memorySummary,
    mistake_summary: memorySummary.mistakes,
  });
});

progressRouter.get("/achievements", async (req, res) => {
  const uid = req.user.id;
  const progress = await ensureProgressRow(uid);
  const stats = await getAchievementStats(uid);
  const earnedRows = await db
    .prepare("SELECT badge_code, earned_at FROM achievements_earned WHERE user_id = ?")
    .all(uid);
  const earnedMap = new Map(earnedRows.map((r) => [r.badge_code, r.earned_at]));

  const badges = ACHIEVEMENT_DEFS.map((def) => {
    const current = def.metric(stats);
    const earned = earnedMap.has(def.code);
    return {
      code: def.code,
      title: def.title,
      desc: def.desc,
      xp: def.xp,
      current,
      target: def.target,
      pct: earned ? 100 : Math.min(100, Math.round((current / def.target) * 100)),
      earned,
      earned_at: earnedMap.get(def.code) || null,
    };
  });

  return res.json({
    total_xp: progress.total_xp,
    level: levelForXp(progress.total_xp),
    xp_to_next_level: xpToNextLevel(progress.total_xp),
    current_streak: progress.current_streak,
    best_streak: progress.best_streak,
    badges,
  });
});

progressRouter.get("/revision", async (req, res) => {
  const items = await computeRevisionQueue(req.user.id);
  const active = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  return res.json({
    items,
    summary: {
      high: active.filter((i) => i.priority === "High").length,
      medium: active.filter((i) => i.priority === "Medium").length,
      done: done.length,
      progress_pct: items.length ? Math.round((done.length / items.length) * 100) : 0,
    },
  });
});

progressRouter.post("/revision/complete", async (req, res) => {
  const topicKey = typeof req.body?.topic_key === "string" ? req.body.topic_key.trim().slice(0, 200) : "";
  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 80) : "General";
  const topic = typeof req.body?.topic === "string" ? req.body.topic.trim().slice(0, 120) : topicKey;
  if (!topicKey) return res.status(422).json({ detail: "topic_key is required." });

  await db.prepare(
    `INSERT OR REPLACE INTO revision_completions (user_id, topic_key, subject, topic, completed_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(req.user.id, topicKey, subject, topic, new Date().toISOString());

  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordRevisionMemory(req.user.id, { subject, topic, topicKey });
    }
  } catch (err) {
    console.warn("[progress:revision] memory_write_failed:", err?.name || "Error");
  }

  return res.json({ ok: true, topic_key: topicKey });
});

progressRouter.delete("/revision/complete", async (req, res) => {
  const topicKey = typeof req.query.topic_key === "string" ? req.query.topic_key.trim() : "";
  if (!topicKey) return res.status(422).json({ detail: "topic_key is required." });
  await db.prepare("DELETE FROM revision_completions WHERE user_id = ? AND topic_key = ?").run(
    req.user.id,
    topicKey
  );
  return res.status(204).send();
});

// Phase 7F: Real Knowledge Map computed from syllabus topics, quiz scores, and doubts
progressRouter.get("/knowledge-map", async (req, res) => {
  const uid = req.user.id;
  const subject = typeof req.query.subject === "string" ? req.query.subject.trim() : "";

  const subjectRows = await db
    .prepare("SELECT id, name FROM syllabus_subjects WHERE user_id = ? ORDER BY name ASC")
    .all(uid);

  const selectedSubject =
    subject && subjectRows.some((s) => s.name.toLowerCase() === subject.toLowerCase())
      ? subjectRows.find((s) => s.name.toLowerCase() === subject.toLowerCase()).name
      : subject || (subjectRows[0]?.name || "");

  const quizAgg = await db
    .prepare(
      `SELECT q.subject, q.topic, ROUND(AVG(qa.accuracy_pct)) AS avg_score, COUNT(*) AS attempts
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       GROUP BY q.subject, q.topic`
    )
    .all(uid);

  const doubtAgg = await db
    .prepare(
      `SELECT subject, COALESCE(NULLIF(topic, ''), question) AS topic, COUNT(*) AS count
       FROM doubts WHERE user_id = ? AND parent_doubt_id IS NULL
       GROUP BY subject, COALESCE(NULLIF(topic, ''), question)`
    )
    .all(uid);

  const sylTopics = await db
    .prepare(
      `SELECT st.title, st.chapter, st.status, st.order_index, ss.name AS subject
       FROM syllabus_topics st JOIN syllabus_subjects ss ON ss.id = st.subject_id
       WHERE st.user_id = ?
       ORDER BY ss.name ASC, st.order_index ASC, st.id ASC`
    )
    .all(uid);

  const nodesMap = new Map();
  const upsert = (sub, title, patch) => {
    if (selectedSubject && sub.toLowerCase() !== selectedSubject.toLowerCase()) return;
    const key = `${sub}::${title}`.toLowerCase();
    const cur = nodesMap.get(key) || {
      subject: sub,
      title,
      chapter: "",
      quiz_score: null,
      quiz_attempts: 0,
      syllabus_status: null,
      doubt_count: 0,
      prereq: "None",
      status: "not_started",
      action: "Ask a Doubt or take a quiz",
    };
    Object.assign(cur, patch);
    nodesMap.set(key, cur);
  };

  const cardDiffRows = await db
    .prepare(
      `SELECT LOWER(subject) AS s, LOWER(COALESCE(NULLIF(TRIM(topic), ''), '')) AS t, COUNT(*) AS difficult
       FROM flashcards WHERE user_id = ? AND status = 'difficult'
       GROUP BY LOWER(subject), LOWER(COALESCE(NULLIF(TRIM(topic), ''), ''))`
    )
    .all(uid);
  const diffCardMap = new Map(cardDiffRows.map((r) => [`${r.s}::${r.t}`, Number(r.difficult || 0)]));

  const confRows = await db
    .prepare(
      `SELECT LOWER(c1.subject) AS s, LOWER(c1.topic) AS t, c1.confidence_level
       FROM confidence_records c1
       INNER JOIN (
         SELECT LOWER(subject) AS s, LOWER(topic) AS t, MAX(id) AS max_id
         FROM confidence_records WHERE user_id = ?
         GROUP BY LOWER(subject), LOWER(topic)
       ) c2 ON c1.id = c2.max_id`
    )
    .all(uid);
  const confMap = new Map(confRows.map((r) => [`${r.s}::${r.t}`, Number(r.confidence_level)]));

  let prevChapterKey = "";
  let prevTopic = null;
  for (const st of sylTopics) {
    if (selectedSubject && st.subject.toLowerCase() !== selectedSubject.toLowerCase()) continue;
    const chKey = `${st.subject}::${st.chapter || "General"}`.toLowerCase();
    if (chKey !== prevChapterKey) {
      prevTopic = null;
      prevChapterKey = chKey;
    }
    upsert(st.subject, st.title, {
      chapter: st.chapter,
      syllabus_status: st.status,
      prereq: prevTopic || "None",
    });
    prevTopic = st.title;
  }

  for (const q of quizAgg) {
    upsert(q.subject, q.topic, {
      quiz_score: Number(q.avg_score),
      quiz_attempts: Number(q.attempts),
    });
  }

  for (const d of doubtAgg) {
    const label = String(d.topic).slice(0, 60);
    if (selectedSubject && d.subject.toLowerCase() !== selectedSubject.toLowerCase()) continue;
    const key = `${d.subject}::${label}`.toLowerCase();
    if (!nodesMap.has(key)) {
      upsert(d.subject, label, { doubt_count: Number(d.count) });
    } else {
      nodesMap.get(key).doubt_count += Number(d.count);
    }
  }

  let mistakeRows = [];
  try {
    mistakeRows = await getMistakePatterns(uid);
  } catch {
    mistakeRows = [];
  }
  const mistakeByKey = new Map(
    mistakeRows.map((m) => [`${m.subject}::${m.topic}`.toLowerCase(), m])
  );

  let memCountMap = new Map();
  try {
    const memCountRows = await db
      .prepare(
        `SELECT LOWER(subject) AS s, LOWER(topic) AS t, COUNT(*) AS c
         FROM student_memories WHERE user_id = ? GROUP BY LOWER(subject), LOWER(topic)`
      )
      .all(uid);
    memCountMap = new Map(memCountRows.map((r) => [`${r.s}::${r.t}`, Number(r.c || 0)]));
  } catch {
    memCountMap = new Map();
  }

  const nodes = Array.from(nodesMap.values()).map((n) => {
    const key = `${n.subject}::${n.title}`.toLowerCase();
    const mp = mistakeByKey.get(key);
    const difficultCards = diffCardMap.get(key) || 0;
    const confLevel = confMap.has(key) ? confMap.get(key) : null;
    n.mistake_status = mp?.status || null;
    n.incorrect_count = mp?.incorrect_count || 0;
    n.difficult_flashcards = difficultCards;
    n.confidence_level = confLevel;
    n.memory_count = memCountMap.get(key) || 0;
    n.prereq_links = CONCEPT_RELATIONSHIPS[String(n.title || "").toLowerCase()] || [];
    if (n.prereq === "None" && n.prereq_links.length > 0) {
      n.prereq = n.prereq_links[0];
    }

    const mastery = computeMasteryStatus({
      status: n.syllabus_status || "pending",
      quizAvg: n.quiz_score,
      quizAttempts: n.quiz_attempts,
      confidenceLevel: confLevel,
      difficultFlashcards: difficultCards,
      hasRevision: false,
      mistakeStatus: mp?.status || null,
    });
    n.mastery_status = mastery;
    // Align Knowledge Map status with unified mastery semantics (never mark unassessed completed topics as mastered!)
    n.status =
      mastery === "mastered"
        ? "mastered"
        : mastery === "needs_revision"
          ? "needs_revision"
          : mastery === "completed"
            ? "completed"
            : mastery === "in_progress" || n.doubt_count > 0
              ? "in_progress"
              : "not_started";

    if (n.status === "mastered") {
      n.action = "Review flashcards occasionally to retain mastery";
    } else if (n.status === "needs_revision") {
      n.action = "High-priority revision recommended";
    } else if (n.status === "completed") {
      n.action = "Take a quick quiz to verify mastery";
    } else if (n.status === "in_progress") {
      n.action = "Finish practice quiz or create flashcards";
    } else {
      n.action = "Start with Ask a Doubt or a Learning Quest";
    }
    return n;
  });

  const allSubjects = Array.from(
    new Set([
      ...subjectRows.map((s) => s.name),
      ...quizAgg.map((q) => q.subject),
      ...doubtAgg.map((d) => d.subject),
    ])
  ).sort();

  return res.json({
    subjects: allSubjects,
    active_subject: selectedSubject,
    nodes,
  });
});

// Unified Personal Learning Library (real persisted items)
progressRouter.get("/library", async (req, res) => {
  const uid = req.user.id;
  const items = [];

  const savedDoubts = await db
    .prepare("SELECT id, doubt_id, title, subject, summary_text, created_at FROM saved_explanations WHERE user_id = ? ORDER BY created_at DESC")
    .all(uid);
  for (const s of savedDoubts) {
    items.push({
      id: `doubt-${s.id}`,
      type: "Doubt",
      title: s.title,
      subject: s.subject,
      meta: s.summary_text.slice(0, 120),
      date: s.created_at,
      href: `doubt.html?id=${s.doubt_id}`,
    });
  }

  const savedCards = await db
    .prepare("SELECT id, subject, topic, front, back, updated_at FROM flashcards WHERE user_id = ? AND is_saved = 1 ORDER BY updated_at DESC")
    .all(uid);
  for (const c of savedCards) {
    items.push({
      id: `card-${c.id}`,
      type: "Flashcard",
      title: c.front,
      subject: c.subject,
      meta: c.back.slice(0, 120),
      date: c.updated_at,
      href: "flashcards.html",
    });
  }

  const pdfs = await db
    .prepare("SELECT id, original_name, page_count, text_length, created_at FROM pdf_documents WHERE user_id = ? ORDER BY created_at DESC")
    .all(uid);
  for (const p of pdfs) {
    items.push({
      id: `pdf-${p.id}`,
      type: "PDF",
      title: p.original_name,
      subject: "Document",
      meta: `${p.page_count} page(s) · ${p.text_length} chars extracted`,
      date: p.created_at,
      href: "pdf-learning.html",
    });
  }

  const quests = await db
    .prepare("SELECT id, title, subject, status, xp_reward, created_at FROM quests WHERE user_id = ? ORDER BY created_at DESC")
    .all(uid);
  for (const q of quests) {
    items.push({
      id: `quest-${q.id}`,
      type: "Bookmark",
      title: q.title,
      subject: q.subject,
      meta: `${q.status} · ${q.xp_reward} XP`,
      date: q.created_at,
      href: "quest.html",
    });
  }

  items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return res.json({ items, total: items.length });
});
