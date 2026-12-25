import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { db } from "./db.js";
import { isMemoryEnabled, recordConfidenceMemory } from "./memory-engine.js";

function computeGap(confidenceLevel, quizAvg) {
  if (quizAvg === null || quizAvg === undefined) {
    return {
      status: "no_quiz",
      label: "Take a quiz to compare",
      cls: "status-text--info",
      recommendation: "Complete a short quiz on this topic to check whether your confidence matches your performance.",
    };
  }
  const confPct = confidenceLevel * 20;
  const diff = confPct - quizAvg;
  if (diff >= 20) {
    return {
      status: "overconfident",
      label: "Overconfidence gap — revise soon",
      cls: "status-text--high",
      recommendation: "Your self-rating is noticeably higher than your quiz average. Review missed quiz explanations and try flashcards.",
    };
  }
  if (diff <= -20) {
    return {
      status: "underconfident",
      label: "Stronger than you think",
      cls: "status-text--ok",
      recommendation: "Your quiz results show solid understanding. Move on to an advanced problem or next syllabus topic.",
    };
  }
  return {
    status: "aligned",
    label: "Aligned with quiz score",
    cls: "status-text--info",
    recommendation: "Your confidence matches your quiz accuracy well.",
  };
}

export const confidenceRouter = createAsyncRouter();
confidenceRouter.use(requireAuth);

confidenceRouter.get("/", async (req, res) => {
  const uid = req.user.id;

  const latestRows = await db
    .prepare(
      `SELECT c1.*
       FROM confidence_records c1
       INNER JOIN (
         SELECT subject, topic, MAX(id) AS max_id
         FROM confidence_records WHERE user_id = ?
         GROUP BY LOWER(subject), LOWER(topic)
       ) c2 ON c1.id = c2.max_id
       ORDER BY c1.recorded_at DESC`
    )
    .all(uid);

  const quizAvgs = await db
    .prepare(
      `SELECT LOWER(q.subject) AS sub_k, LOWER(q.topic) AS top_k, ROUND(AVG(qa.accuracy_pct)) AS avg_score, COUNT(*) AS attempts
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       GROUP BY LOWER(q.subject), LOWER(q.topic)`
    )
    .all(uid);
  const quizMap = new Map(quizAvgs.map((r) => [`${r.sub_k}::${r.top_k}`, r]));

  const items = [];
  for (const row of latestRows) {
    const qInfo = quizMap.get(`${row.subject.toLowerCase()}::${row.topic.toLowerCase()}`);
    const quizAvg = qInfo ? Number(qInfo.avg_score) : null;
    const gap = computeGap(row.confidence_level, quizAvg);
    const countRow = await db
      .prepare(
        "SELECT COUNT(*) AS c FROM confidence_records WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND LOWER(topic) = LOWER(?)"
      )
      .get(uid, row.subject, row.topic);
    const historyCount = countRow?.c || 1;

    items.push({
      id: row.id,
      subject: row.subject,
      topic: row.topic,
      confidence_level: row.confidence_level,
      notes: row.notes || "",
      quiz_avg: quizAvg,
      quiz_attempts: qInfo ? Number(qInfo.attempts) : 0,
      history_count: Number(historyCount),
      recorded_at: row.recorded_at,
      gap,
    });
  }

  return res.json({ items, total: items.length });
});

confidenceRouter.get("/history", async (req, res) => {
  const topic = typeof req.query.topic === "string" ? req.query.topic.trim() : "";
  const subject = typeof req.query.subject === "string" ? req.query.subject.trim() : "";

  const conds = ["user_id = ?"];
  const params = [req.user.id];
  if (topic) {
    conds.push("LOWER(topic) = LOWER(?)");
    params.push(topic);
  }
  if (subject) {
    conds.push("LOWER(subject) = LOWER(?)");
    params.push(subject);
  }

  const rows = await db
    .prepare(
      `SELECT id, subject, topic, confidence_level, notes, recorded_at
       FROM confidence_records WHERE ${conds.join(" AND ")} ORDER BY recorded_at DESC LIMIT 50`
    )
    .all(...params);

  return res.json({ items: rows });
});

confidenceRouter.post("/", async (req, res) => {
  const body = req.body || {};
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 80) : "";
  const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 120) : "";
  const level = Math.round(Number(body.confidence_level));
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 300) : "";

  if (subject.length < 2 || topic.length < 2) {
    return res.status(422).json({ detail: "Subject and topic are required." });
  }
  if (!Number.isInteger(level) || level < 1 || level > 5) {
    return res.status(422).json({ detail: "Confidence level must be an integer between 1 and 5." });
  }

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO confidence_records (user_id, subject, topic, confidence_level, notes, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, subject, topic, level, notes, nowIso);

  const qInfo = await db
    .prepare(
      `SELECT ROUND(AVG(qa.accuracy_pct)) AS avg_score
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ? AND LOWER(q.subject) = LOWER(?) AND LOWER(q.topic) = LOWER(?)`
    )
    .get(req.user.id, subject, topic);

  const quizAvg = qInfo && qInfo.avg_score !== null ? Number(qInfo.avg_score) : null;
  const gap = computeGap(level, quizAvg);
  const recordId = Number(info.lastInsertRowid);

  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordConfidenceMemory(req.user.id, {
        id: recordId,
        subject,
        topic,
        level,
        notes,
        gapStatus: gap.status,
      });
    }
  } catch (err) {
    console.warn("[confidence] memory_write_failed:", err?.name || "Error");
  }

  return res.status(201).json({
    id: recordId,
    subject,
    topic,
    confidence_level: level,
    notes,
    quiz_avg: quizAvg,
    recorded_at: nowIso,
    gap,
  });
});

confidenceRouter.delete("/:id", async (req, res) => {
  const id = Number(req.params.id);
  const existing = await db
    .prepare("SELECT subject, topic FROM confidence_records WHERE id = ? AND user_id = ?")
    .get(id, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Confidence record not found." });

  await db.prepare(
    "DELETE FROM confidence_records WHERE user_id = ? AND LOWER(subject) = LOWER(?) AND LOWER(topic) = LOWER(?)"
  ).run(req.user.id, existing.subject, existing.topic);
  return res.status(204).send();
});
