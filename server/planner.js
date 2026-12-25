import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { db, withTransaction } from "./db.js";
import { awardXpOnce, logActivity, TASK_COMPLETE_XP, todayDateKey } from "./store.js";
import { getMistakePatterns, isMemoryEnabled, recordPlannerMemory } from "./memory-engine.js";
import { buildEnrichedSyllabus } from "./syllabus.js";

const PRIORITIES = new Set(["High", "Medium", "Low"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function serializeTask(row, todayKey) {
  return {
    id: row.id,
    goal_id: row.goal_id || null,
    title: row.title,
    subject: row.subject,
    topic: row.topic || "",
    date: row.scheduled_date,
    scheduled_date: row.scheduled_date,
    priority: row.priority,
    duration: row.duration_minutes,
    duration_minutes: row.duration_minutes,
    done: Boolean(row.is_completed),
    is_completed: Boolean(row.is_completed),
    overdue: !row.is_completed && row.scheduled_date < todayKey,
    notes: row.notes || "",
    completed_at: row.completed_at,
    created_at: row.created_at,
  };
}

export const plannerRouter = createAsyncRouter();
plannerRouter.use(requireAuth);

plannerRouter.get("/", async (req, res) => {
  const todayKey = todayDateKey(0);
  const goals = await db
    .prepare("SELECT * FROM study_goals WHERE user_id = ? ORDER BY target_date ASC, id DESC")
    .all(req.user.id);
  const taskRows = await db
    .prepare("SELECT * FROM study_tasks WHERE user_id = ? ORDER BY is_completed ASC, scheduled_date ASC, id DESC")
    .all(req.user.id);
  const tasks = taskRows.map((t) => serializeTask(t, todayKey));

  const overdueCount = tasks.filter((t) => t.overdue).length;
  const completedCount = tasks.filter((t) => t.done).length;

  let memoryRecommendations = [];
  try {
    if (await isMemoryEnabled(req.user.id)) {
      const mistakes = await getMistakePatterns(req.user.id);
      memoryRecommendations = mistakes
        .filter((m) => m.status === "recurring_difficulty" || m.status === "isolated_mistake")
        .slice(0, 4)
        .map((m) => ({
          subject: m.subject,
          topic: m.topic,
          status: m.status,
          reason:
            m.status === "recurring_difficulty"
              ? `Recurring difficulty (${m.incorrect_count}x missed, last ${m.last_accuracy_pct ?? "n/a"}%)`
              : `Recent isolated mistake (last ${m.last_accuracy_pct ?? "n/a"}%) — quick 20-min review`,
          suggested_minutes: m.status === "recurring_difficulty" ? 40 : 20,
        }));
    }
  } catch (err) {
    console.warn("[planner] memory_read_failed:", err?.name || "Error");
    memoryRecommendations = [];
  }

  let syllabusRecommendations = [];
  try {
    const syl = await buildEnrichedSyllabus(req.user.id);
    const activeTrack = syl.active_track || "custom";
    const trackFilter = activeTrack !== "custom";
    const existingKeys = new Set(
      tasks.filter((t) => !t.done).map((t) => `${String(t.subject).toLowerCase()}::${String(t.topic).toLowerCase()}`)
    );
    syllabusRecommendations = (syl.attention_queue || [])
      .filter((item) => {
        if (existingKeys.has(`${String(item.subject).toLowerCase()}::${String(item.topic).toLowerCase()}`)) {
          return false;
        }
        if (!trackFilter) return true;
        return (syl.subjects || []).some(
          (s) => s.track_code === activeTrack && s.name.toLowerCase() === String(item.subject).toLowerCase()
        );
      })
      .slice(0, 5)
      .map((item) => ({
        subject: item.subject,
        chapter: item.chapter || "",
        topic: item.topic,
        priority: item.priority,
        reason: (item.reasons || [])[0] || "Upcoming syllabus topic",
        suggested_minutes: item.needs_attention ? 40 : 30,
      }));
  } catch {
    syllabusRecommendations = [];
  }

  return res.json({
    goals,
    tasks,
    memory_recommendations: memoryRecommendations,
    syllabus_recommendations: syllabusRecommendations,
    summary: {
      total_tasks: tasks.length,
      completed_tasks: completedCount,
      pending_tasks: tasks.length - completedCount,
      overdue_tasks: overdueCount,
    },
  });
});

plannerRouter.post("/goals", async (req, res) => {
  const body = req.body || {};
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 140) : "";
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 80) : "General";
  const targetDate = typeof body.target_date === "string" ? body.target_date.trim() : "";
  const dailyMins = Math.min(480, Math.max(15, Math.round(Number(body.available_minutes_per_day) || 60)));

  if (title.length < 2) {
    return res.status(422).json({ detail: "Goal title is required." });
  }
  if (!DATE_RE.test(targetDate)) {
    return res.status(422).json({ detail: "Valid target_date (YYYY-MM-DD) is required." });
  }

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO study_goals (user_id, title, subject, target_date, available_minutes_per_day, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, title, subject, targetDate, dailyMins, nowIso);

  return res.status(201).json(await db.prepare("SELECT * FROM study_goals WHERE id = ?").get(Number(info.lastInsertRowid)));
});

plannerRouter.delete("/goals/:goalId", async (req, res) => {
  const info = await db
    .prepare("DELETE FROM study_goals WHERE id = ? AND user_id = ?")
    .run(Number(req.params.goalId), req.user.id);
  if (info.changes === 0) return res.status(404).json({ detail: "Goal not found." });
  return res.status(204).send();
});

plannerRouter.post("/tasks", async (req, res) => {
  const body = req.body || {};
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 80) : "General";
  const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 120) : "";
  const date = typeof (body.scheduled_date || body.date) === "string" ? String(body.scheduled_date || body.date).trim() : todayDateKey(0);
  const priority = PRIORITIES.has(body.priority) ? body.priority : "Medium";
  const duration = Math.min(240, Math.max(10, Math.round(Number(body.duration_minutes || body.duration) || 45)));
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : "";
  const goalId = body.goal_id ? Number(body.goal_id) : null;

  if (title.length < 2) {
    return res.status(422).json({ detail: "Task title must be at least 2 characters." });
  }
  if (!DATE_RE.test(date)) {
    return res.status(422).json({ detail: "Scheduled date must use YYYY-MM-DD format." });
  }

  let validGoalId = null;
  if (goalId) {
    const goal = await db.prepare("SELECT id FROM study_goals WHERE id = ? AND user_id = ?").get(goalId, req.user.id);
    if (goal) validGoalId = goal.id;
  }

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO study_tasks (user_id, goal_id, title, subject, topic, scheduled_date, priority, duration_minutes, is_completed, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    )
    .run(req.user.id, validGoalId, title, subject, topic, date, priority, duration, notes, nowIso, nowIso);

  const row = await db.prepare("SELECT * FROM study_tasks WHERE id = ?").get(Number(info.lastInsertRowid));
  return res.status(201).json(serializeTask(row, todayDateKey(0)));
});

// Realistic schedule generator distributing pending topics before target deadline
plannerRouter.post("/schedule/generate", async (req, res) => {
  const body = req.body || {};
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 80) : "";
  const deadline = typeof body.target_date === "string" ? body.target_date.trim() : "";
  const dailyMinutes = Math.min(360, Math.max(20, Math.round(Number(body.available_minutes_per_day) || 60)));
  const rawTopics = Array.isArray(body.topics)
    ? body.topics.map((t) => String(t).trim()).filter(Boolean)
    : typeof body.topics === "string"
      ? body.topics.split(/[\n,]+/).map((t) => t.trim()).filter(Boolean)
      : [];

  if (!subject || rawTopics.length === 0) {
    return res.status(422).json({ detail: "Provide a subject and at least one topic." });
  }
  if (!DATE_RE.test(deadline)) {
    return res.status(422).json({ detail: "Provide a valid deadline date (YYYY-MM-DD)." });
  }

  const today = new Date(`${todayDateKey(0)}T00:00:00Z`);
  const end = new Date(`${deadline}T00:00:00Z`);
  const daysSpan = Math.max(1, Math.min(60, Math.ceil((end - today) / (1000 * 60 * 60 * 24)) + 1));

  // Track existing load per day so new schedule stays realistic.
  const loadRows = await db
    .prepare(
      `SELECT scheduled_date, SUM(duration_minutes) AS used
       FROM study_tasks WHERE user_id = ? AND is_completed = 0
       GROUP BY scheduled_date`
    )
    .all(req.user.id);
  const usedByDay = new Map(loadRows.map((r) => [r.scheduled_date, Number(r.used || 0)]));

  const nowIso = new Date().toISOString();
  const created = await withTransaction(async () => {
    const goalInfo = await db
      .prepare(
        `INSERT INTO study_goals (user_id, title, subject, target_date, available_minutes_per_day, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(req.user.id, `${subject} Study Plan`, subject, deadline, dailyMinutes, nowIso);
    const goalId = Number(goalInfo.lastInsertRowid);

    const taskStmt = db.prepare(
      `INSERT INTO study_tasks (user_id, goal_id, title, subject, topic, scheduled_date, priority, duration_minutes, is_completed, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    );

    const items = [];
    let dayCursor = 0;

    for (let i = 0; i < rawTopics.length; i++) {
      const topic = rawTopics[i].slice(0, 120);
      const taskDuration = Math.min(dailyMinutes, 45);
      let placedDate = todayDateKey(Math.min(dayCursor, daysSpan - 1));

      for (let attempt = 0; attempt < daysSpan; attempt++) {
        const candidateIdx = (dayCursor + attempt) % daysSpan;
        const candidateDate = todayDateKey(candidateIdx);
        const used = usedByDay.get(candidateDate) || 0;
        if (used + taskDuration <= dailyMinutes || attempt === daysSpan - 1) {
          placedDate = candidateDate;
          usedByDay.set(candidateDate, used + taskDuration);
          dayCursor = candidateIdx + 1;
          break;
        }
      }

      const priority = i < Math.ceil(rawTopics.length / 3) ? "High" : i < Math.ceil((rawTopics.length * 2) / 3) ? "Medium" : "Low";
      const info = await taskStmt.run(
        req.user.id,
        goalId,
        `Study ${topic}`,
        subject,
        topic,
        placedDate,
        priority,
        taskDuration,
        `Auto-scheduled for ${subject} goal (deadline ${deadline})`,
        nowIso,
        nowIso
      );
      const inserted = await db.prepare("SELECT * FROM study_tasks WHERE id = ?").get(Number(info.lastInsertRowid));
      items.push(serializeTask(inserted, todayDateKey(0)));
    }
    return items;
  });

  return res.status(201).json({ count: created.length, tasks: created });
});

plannerRouter.patch("/tasks/:taskId", async (req, res) => {
  const taskId = Number(req.params.taskId);
  const existing = await db
    .prepare("SELECT * FROM study_tasks WHERE id = ? AND user_id = ?")
    .get(taskId, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Task not found." });

  const body = req.body || {};
  const sets = [];
  const params = [];

  if (typeof body.title === "string" && body.title.trim().length >= 2) {
    sets.push("title = ?");
    params.push(body.title.trim().slice(0, 160));
  }
  if (typeof body.subject === "string" && body.subject.trim()) {
    sets.push("subject = ?");
    params.push(body.subject.trim().slice(0, 80));
  }
  if (typeof body.topic === "string") {
    sets.push("topic = ?");
    params.push(body.topic.trim().slice(0, 120));
  }
  const newDate = body.scheduled_date || body.date;
  if (typeof newDate === "string" && DATE_RE.test(newDate.trim())) {
    sets.push("scheduled_date = ?");
    params.push(newDate.trim());
  }
  if (PRIORITIES.has(body.priority)) {
    sets.push("priority = ?");
    params.push(body.priority);
  }
  if (body.duration_minutes !== undefined || body.duration !== undefined) {
    const dur = Math.min(240, Math.max(10, Math.round(Number(body.duration_minutes ?? body.duration) || 45)));
    sets.push("duration_minutes = ?");
    params.push(dur);
  }
  if (typeof body.notes === "string") {
    sets.push("notes = ?");
    params.push(body.notes.trim().slice(0, 500));
  }

  let xpAwarded = 0;
  let newlyUnlocked = [];
  const nowIso = new Date().toISOString();

  const toggleProvided = body.is_completed !== undefined || body.done !== undefined;
  if (toggleProvided) {
    const nextDone = Boolean(body.is_completed ?? body.done);
    sets.push("is_completed = ?", "completed_at = ?");
    params.push(nextDone ? 1 : 0, nextDone ? nowIso : null);

    if (nextDone && !existing.is_completed) {
      const r = await awardXpOnce(req.user.id, "study_task", taskId, TASK_COMPLETE_XP);
      xpAwarded = r.xp_awarded;
      newlyUnlocked = r.newly_unlocked;
      if (r.awarded) {
        await logActivity(req.user.id, {
          activity_type: "study_task",
          subject: existing.subject,
          topic: existing.topic || existing.title,
          minutes: existing.duration_minutes || 30,
        });
        try {
          if (await isMemoryEnabled(req.user.id)) {
            await recordPlannerMemory(req.user.id, existing);
          }
        } catch (err) {
          console.warn("[planner] memory_write_failed:", err?.name || "Error");
        }
      }
    }
  }

  sets.push("updated_at = ?");
  params.push(nowIso, taskId, req.user.id);

  await db.prepare(`UPDATE study_tasks SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).run(...params);
  const updated = await db.prepare("SELECT * FROM study_tasks WHERE id = ?").get(taskId);
  return res.json({
    ...serializeTask(updated, todayDateKey(0)),
    xp_awarded: xpAwarded,
    newly_unlocked: newlyUnlocked,
  });
});

plannerRouter.delete("/tasks/:taskId", async (req, res) => {
  const info = await db
    .prepare("DELETE FROM study_tasks WHERE id = ? AND user_id = ?")
    .run(Number(req.params.taskId), req.user.id);
  if (info.changes === 0) return res.status(404).json({ detail: "Task not found." });
  return res.status(204).send();
});
