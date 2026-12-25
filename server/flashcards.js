import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { AIServiceError, generateFlashcards } from "./ai.js";
import { db, withTransaction } from "./db.js";
import { awardXpOnce, FLASHCARD_REVIEW_XP, logActivity } from "./store.js";
import {
  isMemoryEnabled,
  recordFlashcardMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";
import { FALLBACK_NOTICE, buildSyllabusFlashcards } from "./syllabus-engine.js";

const VALID_STATUSES = new Set(["new", "known", "difficult"]);

function serializeCard(row) {
  return {
    id: row.id,
    subject: row.subject,
    topic: row.topic || "",
    front: row.front,
    back: row.back,
    status: row.status,
    is_saved: Boolean(row.is_saved),
    source_type: row.source_type,
    review_count: row.review_count,
    last_reviewed_at: row.last_reviewed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export const flashcardsRouter = createAsyncRouter();
flashcardsRouter.use(requireAuth);

flashcardsRouter.get("/", async (req, res) => {
  const subject = typeof req.query.subject === "string" ? req.query.subject.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : "";

  const conds = ["user_id = ?"];
  const params = [req.user.id];
  if (subject && subject !== "All") {
    conds.push("LOWER(subject) = LOWER(?)");
    params.push(subject);
  }
  if (status && VALID_STATUSES.has(status)) {
    conds.push("status = ?");
    params.push(status);
  }

  const rows = await db
    .prepare(`SELECT * FROM flashcards WHERE ${conds.join(" AND ")} ORDER BY updated_at DESC, id DESC`)
    .all(...params);

  const counts = await db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'known' THEN 1 ELSE 0 END) AS known_count,
         SUM(CASE WHEN status = 'difficult' THEN 1 ELSE 0 END) AS difficult_count,
         SUM(CASE WHEN is_saved = 1 THEN 1 ELSE 0 END) AS saved_count
       FROM flashcards WHERE user_id = ?`
    )
    .get(req.user.id);

  return res.json({
    items: rows.map(serializeCard),
    stats: {
      total: Number(counts?.total || 0),
      known: Number(counts?.known_count || 0),
      difficult: Number(counts?.difficult_count || 0),
      saved: Number(counts?.saved_count || 0),
    },
  });
});

flashcardsRouter.post("/", async (req, res) => {
  const body = req.body || {};
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 80) : "";
  const topic = typeof body.topic === "string" ? body.topic.trim().slice(0, 120) : "";
  const front = typeof body.front === "string" ? body.front.trim().slice(0, 500) : "";
  const back = typeof body.back === "string" ? body.back.trim().slice(0, 1200) : "";

  if (!subject || front.length < 2 || back.length < 2) {
    return res.status(422).json({ detail: "Subject, question (front), and answer (back) are required." });
  }

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO flashcards (user_id, subject, topic, front, back, status, is_saved, source_type, review_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'new', 1, 'manual', 0, ?, ?)`
    )
    .run(req.user.id, subject, topic, front, back, nowIso, nowIso);

  const created = await db.prepare("SELECT * FROM flashcards WHERE id = ?").get(Number(info.lastInsertRowid));
  return res.status(201).json(serializeCard(created));
});

flashcardsRouter.post("/generate", async (req, res) => {
  const body = req.body || {};
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const topic = typeof body.topic === "string" ? body.topic.trim() : "";
  const material = typeof body.material === "string" ? body.material.trim() : "";
  const count = Math.min(12, Math.max(2, Math.round(Number(body.count) || 6)));

  if (subject.length < 2 || topic.length < 2) {
    return res.status(422).json({ detail: "Subject and topic are required to generate flashcards." });
  }

  const chapter = typeof body.chapter === "string" ? body.chapter.trim().slice(0, 120) : "";
  let mem = { used: false, memory_enabled: false, items: [], contextBlock: "" };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: `${subject} ${topic}`,
      subject,
      topic,
      limit: 4,
      trackRetrieval: true,
    });
  } catch (err) {
    console.warn("[flashcards] memory_read_failed:", err?.name || "Error");
  }

  let generated;
  let isFallback = false;
  let provenance = "gemini";
  let notice = null;
  try {
    generated = await generateFlashcards({
      subject,
      topic,
      count,
      contextText: material,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    if (!(err instanceof AIServiceError)) {
      console.warn("[flashcards] unexpected_error_fallback:", err?.name || "Error");
    }
    const fb = buildSyllabusFlashcards({
      subject,
      topic,
      chapter,
      count,
      contextText: material,
      trackCode: req.user.active_track || "",
    });
    generated = fb.cards;
    provenance = fb.provenance;
    isFallback = true;
    notice = FALLBACK_NOTICE;
  }

  const sourceType = isFallback ? "syllabus_fallback" : "ai";
  const nowIso = new Date().toISOString();
  const rows = await withTransaction(async () => {
    const stmt = db.prepare(
      `INSERT INTO flashcards (user_id, subject, topic, front, back, status, is_saved, source_type, review_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'new', 1, ?, 0, ?, ?)`
    );
    const inserted = [];
    for (const c of generated) {
      const info = await stmt.run(req.user.id, subject, topic, c.front, c.back, sourceType, nowIso, nowIso);
      inserted.push(await db.prepare("SELECT * FROM flashcards WHERE id = ?").get(Number(info.lastInsertRowid)));
    }
    return inserted;
  });

  await logActivity(req.user.id, {
    activity_type: "flashcard_generate",
    subject,
    topic,
    minutes: 5,
  });

  return res.status(201).json({
    count: rows.length,
    is_fallback: isFallback,
    provenance,
    notice,
    items: rows.map(serializeCard),
    personalization: { used: mem.used, memory_enabled: mem.memory_enabled, memory_count: mem.items.length },
  });
});

flashcardsRouter.patch("/:cardId", async (req, res) => {
  const cardId = Number(req.params.cardId);
  const existing = await db
    .prepare("SELECT * FROM flashcards WHERE id = ? AND user_id = ?")
    .get(cardId, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Flashcard not found." });

  const body = req.body || {};
  const sets = [];
  const params = [];

  if (typeof body.subject === "string" && body.subject.trim()) {
    sets.push("subject = ?");
    params.push(body.subject.trim().slice(0, 80));
  }
  if (typeof body.topic === "string") {
    sets.push("topic = ?");
    params.push(body.topic.trim().slice(0, 120));
  }
  if (typeof body.front === "string" && body.front.trim().length >= 2) {
    sets.push("front = ?");
    params.push(body.front.trim().slice(0, 500));
  }
  if (typeof body.back === "string" && body.back.trim().length >= 2) {
    sets.push("back = ?");
    params.push(body.back.trim().slice(0, 1200));
  }
  if (typeof body.status === "string" && VALID_STATUSES.has(body.status.toLowerCase())) {
    sets.push("status = ?");
    params.push(body.status.toLowerCase());
  }
  if (typeof body.is_saved === "boolean") {
    sets.push("is_saved = ?");
    params.push(body.is_saved ? 1 : 0);
  }

  sets.push("updated_at = ?");
  params.push(new Date().toISOString(), cardId, req.user.id);

  await db.prepare(`UPDATE flashcards SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`).run(...params);
  const updated = await db.prepare("SELECT * FROM flashcards WHERE id = ?").get(cardId);
  return res.json(serializeCard(updated));
});

flashcardsRouter.post("/:cardId/review", async (req, res) => {
  const cardId = Number(req.params.cardId);
  const existing = await db
    .prepare("SELECT * FROM flashcards WHERE id = ? AND user_id = ?")
    .get(cardId, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Flashcard not found." });

  const status = typeof req.body?.status === "string" ? req.body.status.trim().toLowerCase() : "";
  if (status !== "known" && status !== "difficult") {
    return res.status(422).json({ detail: "Review status must be 'known' or 'difficult'." });
  }

  const nowIso = new Date().toISOString();
  await db.prepare(
    `UPDATE flashcards
     SET status = ?, review_count = review_count + 1, last_reviewed_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(status, nowIso, nowIso, cardId, req.user.id);

  const dayKey = nowIso.slice(0, 10);
  const xpResult = await awardXpOnce(
    req.user.id,
    "flashcard_review",
    `${cardId}:${dayKey}`,
    FLASHCARD_REVIEW_XP
  );
  if (xpResult.awarded) {
    await logActivity(req.user.id, {
      activity_type: "flashcard_review",
      subject: existing.subject,
      topic: existing.topic || existing.subject,
      minutes: 2,
    });
  }

  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordFlashcardMemory(req.user.id, existing, status);
    }
  } catch (err) {
    console.warn("[flashcards] memory_write_failed:", err?.name || "Error");
  }

  const updated = await db.prepare("SELECT * FROM flashcards WHERE id = ?").get(cardId);
  return res.json({
    ...serializeCard(updated),
    xp_awarded: xpResult.xp_awarded,
    newly_unlocked: xpResult.newly_unlocked,
  });
});

flashcardsRouter.delete("/:cardId", async (req, res) => {
  const cardId = Number(req.params.cardId);
  const resDel = await db
    .prepare("DELETE FROM flashcards WHERE id = ? AND user_id = ?")
    .run(cardId, req.user.id);
  if (resDel.changes === 0) return res.status(404).json({ detail: "Flashcard not found." });
  return res.status(204).send();
});
