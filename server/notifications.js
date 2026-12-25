import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { db } from "./db.js";
import { todayDateKey, toPublicUser } from "./store.js";

export const notificationsRouter = createAsyncRouter();
notificationsRouter.use(requireAuth);

async function buildNotificationsForUser(user) {
  const uid = user.id;
  const prefs = toPublicUser(user);
  const today = todayDateKey(0);

  const readRows = await db
    .prepare("SELECT notif_key FROM notification_reads WHERE user_id = ?")
    .all(uid);
  const readSet = new Set(readRows.map((r) => r.notif_key));

  const items = [];
  const seenKeys = new Set();

  const pushUnique = (item) => {
    if (seenKeys.has(item.key)) return;
    seenKeys.add(item.key);
    items.push({
      ...item,
      read: readSet.has(item.key),
    });
  };

  // 1. Daily quest availability
  if (prefs.notify_daily_quest) {
    const dq = await db
      .prepare("SELECT title, claimed_at FROM daily_quests WHERE user_id = ? AND quest_date = ?")
      .get(uid, today);
    if (!dq || !dq.claimed_at) {
      pushUnique({
        key: `daily_quest:${today}`,
        type: "daily_quest",
        title: "Daily Brain Quest Ready",
        body: dq ? `${dq.title} — complete remaining steps to claim XP.` : "Today's daily challenge is waiting.",
        href: "daily-quest.html",
        created_at: new Date().toISOString(),
      });
    }
  }

  // 2. Pending / overdue study planner tasks
  const tasks = await db
    .prepare(
      `SELECT id, title, scheduled_date, subject FROM study_tasks
       WHERE user_id = ? AND is_completed = 0 AND scheduled_date <= ?
       ORDER BY scheduled_date ASC LIMIT 3`
    )
    .all(uid, today);
  for (const t of tasks) {
    const overdue = t.scheduled_date < today;
    pushUnique({
      key: `task:${t.id}:${t.scheduled_date}`,
      type: "task",
      title: overdue ? "Overdue Study Task" : "Scheduled Today",
      body: `${t.title} (${t.subject}) · ${t.scheduled_date}`,
      href: "planner.html",
      created_at: `${t.scheduled_date}T08:00:00.000Z`,
    });
  }

  // 3. Weak quiz topics / revision reminders
  if (prefs.notify_weak_topics) {
    const weakQuizzes = await db
      .prepare(
        `SELECT q.subject, q.topic, ROUND(AVG(qa.accuracy_pct)) AS avg_pct
         FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
         WHERE qa.user_id = ?
         GROUP BY LOWER(q.subject), LOWER(q.topic)
         HAVING avg_pct < 60
         ORDER BY avg_pct ASC LIMIT 2`
      )
      .all(uid);
    for (const w of weakQuizzes) {
      pushUnique({
        key: `weak:${w.subject.toLowerCase()}:${w.topic.toLowerCase()}`,
        type: "revision",
        title: "Revision Recommended",
        body: `${w.topic} (${w.subject}) averages ${w.avg_pct}% in quizzes. Revisit key concepts.`,
        href: `revision.html`,
        created_at: new Date().toISOString(),
      });
    }
  }

  // 4. Recent quiz result
  const lastQuiz = await db
    .prepare(
      `SELECT qa.id, qa.accuracy_pct, qa.created_at, q.title
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       ORDER BY qa.created_at DESC, qa.id DESC LIMIT 1`
    )
    .get(uid);
  if (lastQuiz) {
    pushUnique({
      key: `quiz_result:${lastQuiz.id}`,
      type: "quiz",
      title: "Latest Quiz Result",
      body: `${lastQuiz.title}: scored ${lastQuiz.accuracy_pct}%.`,
      href: "analytics.html",
      created_at: lastQuiz.created_at,
    });
  }

  // 5. Recent achievements earned
  const badges = await db
    .prepare(
      `SELECT badge_code, xp_reward, earned_at FROM achievements_earned
       WHERE user_id = ? ORDER BY earned_at DESC LIMIT 2`
    )
    .all(uid);
  for (const b of badges) {
    pushUnique({
      key: `badge:${b.badge_code}`,
      type: "achievement",
      title: "Achievement Unlocked",
      body: `${b.badge_code.replace(/_/g, " ")} (+${b.xp_reward} XP)`,
      href: "achievements.html",
      created_at: b.earned_at,
    });
  }

  const unreadCount = items.filter((i) => !i.read).length;
  return { items, total: items.length, unread_count: unreadCount };
}

notificationsRouter.get("/", async (req, res) => {
  return res.json(await buildNotificationsForUser(req.user));
});

notificationsRouter.post("/read", async (req, res) => {
  const uid = req.user.id;
  const nowIso = new Date().toISOString();
  const markAll = Boolean(req.body?.all);
  const singleKey = typeof req.body?.key === "string" ? req.body.key.trim().slice(0, 180) : "";

  if (markAll) {
    const current = await buildNotificationsForUser(req.user);
    const stmt = db.prepare(
      "INSERT OR IGNORE INTO notification_reads (user_id, notif_key, read_at) VALUES (?, ?, ?)"
    );
    for (const item of current.items) {
      await stmt.run(uid, item.key, nowIso);
    }
  } else if (singleKey) {
    await db.prepare(
      "INSERT OR IGNORE INTO notification_reads (user_id, notif_key, read_at) VALUES (?, ?, ?)"
    ).run(uid, singleKey, nowIso);
  } else {
    return res.status(422).json({ detail: "Provide notification key or set all: true." });
  }

  return res.json(await buildNotificationsForUser(req.user));
});
