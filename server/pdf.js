import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import { PDFParse } from "pdf-parse";
import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import {
  AIServiceError,
  answerDocumentQuestion,
  generateFlashcards,
  generateQuizQuestions,
  summarizeDocument,
} from "./ai.js";
import { db, UPLOADS_DIR, USE_DISK_PDF_STORAGE, withTransaction } from "./db.js";
import { config, logActivity } from "./store.js";
import {
  FALLBACK_NOTICE,
  buildFallbackQuiz,
  classifyFallbackReason,
} from "./practice-fallback.js";
import {
  isMemoryEnabled,
  recordPdfMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";
import { buildSyllabusFlashcards } from "./syllabus-engine.js";

const PDF_MAGIC = Buffer.from("%PDF-");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 1,
  },
  fileFilter(_req, file, cb) {
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfExt = path.extname(file.originalname || "").toLowerCase() === ".pdf";
    if (!isPdfMime && !isPdfExt) {
      return cb(new Error("Only PDF files are allowed."));
    }
    return cb(null, true);
  },
});

function safeUploadPath(storedName) {
  const base = path.resolve(UPLOADS_DIR);
  const resolved = path.resolve(base, path.basename(storedName));
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error("Invalid file path.");
  }
  return resolved;
}

function sanitizeOriginalName(rawName) {
  const base = path.basename(String(rawName || "document.pdf")).replace(/[^a-zA-Z0-9._ -]/g, "_");
  return base.slice(0, 140) || "document.pdf";
}

function serializeDoc(row, { includeText = false } = {}) {
  const doc = {
    id: row.id,
    original_name: row.original_name,
    file_size_bytes: row.file_size_bytes,
    file_size_label: `${(row.file_size_bytes / (1024 * 1024)).toFixed(2)} MB`,
    page_count: row.page_count,
    text_length: row.text_length,
    is_scanned: Boolean(row.is_scanned),
    summary_text: row.summary_text || null,
    status: row.status,
    subject: row.subject || "",
    topic: row.topic || "",
    doc_type: row.doc_type || "study_notes",
    storage_mode: row.stored_name === "db_text_only" ? "database_text_only" : "local_disk",
    created_at: row.created_at,
  };
  if (includeText) {
    doc.text_preview = String(row.extracted_text || "").slice(0, 800);
  }
  return doc;
}

function handleAiError(res, err) {
  if (err instanceof AIServiceError) {
    return res.status(err.statusCode).json({ detail: err.message });
  }
  return res.status(502).json({ detail: "AI processing failed. Please try again." });
}

export const pdfRouter = createAsyncRouter();
pdfRouter.use(requireAuth);

pdfRouter.get("/", async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT id, user_id, original_name, stored_name, file_size_bytes, page_count, text_length, is_scanned, summary_text, status, subject, topic, doc_type, created_at
       FROM pdf_documents WHERE user_id = ? ORDER BY created_at DESC, id DESC`
    )
    .all(req.user.id);
  return res.json({ items: rows.map((r) => serializeDoc(r)), total: rows.length });
});

pdfRouter.post(
  "/upload",
  (req, res, next) => {
    upload.single("file")(req, res, (err) => {
      if (err) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            detail: `File exceeds the ${Math.round(config.maxUploadBytes / (1024 * 1024))} MB upload limit.`,
          });
        }
        return res.status(400).json({ detail: err.message || "Invalid file upload." });
      }
      return next();
    });
  },
  async (req, res) => {
    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      return res.status(400).json({ detail: "Please attach a non-empty PDF file." });
    }

    // Verify PDF magic header bytes so disguised non-PDF files are rejected.
    if (file.buffer.length < 5 || !file.buffer.subarray(0, 5).equals(PDF_MAGIC)) {
      return res.status(400).json({ detail: "Uploaded file is not a valid PDF document." });
    }

    const originalName = sanitizeOriginalName(file.originalname);
    const storedName = USE_DISK_PDF_STORAGE
      ? `${req.user.id}-${crypto.randomUUID()}.pdf`
      : "db_text_only";
    const filePath = USE_DISK_PDF_STORAGE ? safeUploadPath(storedName) : null;

    let extractedText = "";
    let pageCount = 0;
    let parser = null;

    try {
      parser = new PDFParse({ data: file.buffer });
      const result = await parser.getText();
      extractedText = String(result?.text || "").replace(/\u0000/g, "").trim();
      pageCount = Number(result?.total || result?.pages?.length || 0);
    } catch {
      return res.status(422).json({
        detail: "Could not parse this PDF file. It may be corrupted or password-protected.",
      });
    } finally {
      if (parser && typeof parser.destroy === "function") {
        try {
          await parser.destroy();
        } catch {
          // ignore destroy cleanup error
        }
      }
    }

    const textLength = extractedText.length;
    const isScanned = textLength < 40;
    const status = isScanned ? "scanned_empty" : "ready";

    if (USE_DISK_PDF_STORAGE && filePath) {
      try {
        fs.writeFileSync(filePath, file.buffer, { mode: 0o600 });
      } catch {
        return res.status(500).json({ detail: "Could not save uploaded document safely." });
      }
    }

    const nowIso = new Date().toISOString();
    const storedText = extractedText.slice(0, 120000);
    const pdfSubject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 80) : "";
    const pdfTopic = typeof req.body?.topic === "string" ? req.body.topic.trim().slice(0, 120) : "";
    const pdfDocType = req.body?.doc_type === "official_syllabus" ? "official_syllabus" : "study_notes";
    let docId;
    try {
      const info = await db
        .prepare(
          `INSERT INTO pdf_documents (user_id, original_name, stored_name, file_size_bytes, page_count, extracted_text, text_length, is_scanned, status, subject, topic, doc_type, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          req.user.id,
          originalName,
          storedName,
          file.buffer.length,
          pageCount,
          storedText,
          textLength,
          isScanned ? 1 : 0,
          status,
          pdfSubject,
          pdfTopic,
          pdfDocType,
          nowIso
        );
      docId = Number(info.lastInsertRowid);
    } catch {
      if (USE_DISK_PDF_STORAGE && filePath) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore cleanup error
        }
      }
      return res.status(500).json({ detail: "Could not record uploaded document." });
    }

    await logActivity(req.user.id, {
      activity_type: "pdf_upload",
      subject: pdfSubject || "Document",
      topic: originalName,
      minutes: 5,
    });
    try {
      if (await isMemoryEnabled(req.user.id)) {
        await recordPdfMemory(req.user.id, {
          docId,
          title: originalName,
          subject: pdfSubject || "Document Study",
          topic: pdfTopic || originalName.replace(/\.pdf$/i, ""),
          eventType: "upload",
          detail: `Uploaded ${originalName} (${pageCount} page(s), ${textLength} chars extracted).`,
        });
      }
    } catch {
      // PS08 memory failure must not block PDF upload
    }

    const row = await db.prepare("SELECT * FROM pdf_documents WHERE id = ?").get(docId);
    return res.status(201).json({
      ...serializeDoc(row, { includeText: true }),
      warning: isScanned
        ? "This PDF appears to be scanned or contains little selectable text. OCR is not available in this environment, so AI Q&A may not be able to read it."
        : null,
    });
  }
);

pdfRouter.get("/:docId", async (req, res) => {
  const docId = Number(req.params.docId);
  const row = await db
    .prepare("SELECT * FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Document not found." });

  const questions = await db
    .prepare(
      "SELECT id, question, answer, created_at FROM pdf_questions WHERE document_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 20"
    )
    .all(docId, req.user.id);

  return res.json({
    ...serializeDoc(row, { includeText: true }),
    questions,
  });
});

pdfRouter.patch("/:docId", async (req, res) => {
  const docId = Number(req.params.docId);
  const existing = await db
    .prepare("SELECT * FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Document not found." });

  const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 80) : existing.subject || "";
  const topic = typeof req.body?.topic === "string" ? req.body.topic.trim().slice(0, 120) : existing.topic || "";
  const docType =
    req.body?.doc_type === "official_syllabus"
      ? "official_syllabus"
      : req.body?.doc_type === "study_notes"
        ? "study_notes"
        : existing.doc_type || "study_notes";

  await db.prepare("UPDATE pdf_documents SET subject = ?, topic = ?, doc_type = ? WHERE id = ? AND user_id = ?").run(
    subject,
    topic,
    docType,
    docId,
    req.user.id
  );
  const updated = await db.prepare("SELECT * FROM pdf_documents WHERE id = ?").get(docId);
  return res.json(serializeDoc(updated, { includeText: true }));
});

pdfRouter.post("/:docId/summary", async (req, res) => {
  const docId = Number(req.params.docId);
  const row = await db
    .prepare("SELECT * FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Document not found." });

  if (row.is_scanned || !row.extracted_text || row.extracted_text.trim().length < 40) {
    return res.status(422).json({
      detail: "This PDF has insufficient selectable text to summarize (it may be scanned or image-only).",
    });
  }

  let result;
  try {
    result = await summarizeDocument({ title: row.original_name, text: row.extracted_text });
  } catch (err) {
    return handleAiError(res, err);
  }

  const formatted =
    result.key_points.length > 0
      ? `${result.summary}\n\nKey Points:\n${result.key_points.map((p) => `- ${p}`).join("\n")}`
      : result.summary;

  await db.prepare("UPDATE pdf_documents SET summary_text = ? WHERE id = ? AND user_id = ?").run(
    formatted,
    docId,
    req.user.id
  );
  await logActivity(req.user.id, {
    activity_type: "pdf_summary",
    subject: row.subject || "Document",
    topic: row.original_name,
    minutes: 5,
  });
  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordPdfMemory(req.user.id, {
        docId,
        title: row.original_name,
        subject: row.subject || "Document Study",
        topic: row.topic || row.original_name.replace(/\.pdf$/i, ""),
        eventType: "summary",
        detail: result.summary.slice(0, 300),
      });
    }
  } catch {
    // PS08 memory failure must not block PDF summary
  }

  return res.json({
    id: docId,
    summary: result.summary,
    key_points: result.key_points,
    summary_text: formatted,
  });
});

pdfRouter.post("/:docId/ask", async (req, res) => {
  const docId = Number(req.params.docId);
  const row = await db
    .prepare("SELECT * FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Document not found." });

  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (question.length < 3 || question.length > 1000) {
    return res.status(422).json({ detail: "Please enter a question (3–1000 characters)." });
  }
  if (row.is_scanned || !row.extracted_text || row.extracted_text.trim().length < 40) {
    return res.status(422).json({
      detail: "This PDF has insufficient selectable text to answer questions.",
    });
  }

  let result;
  try {
    result = await answerDocumentQuestion({
      title: row.original_name,
      text: row.extracted_text,
      question,
    });
  } catch (err) {
    return handleAiError(res, err);
  }

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO pdf_questions (document_id, user_id, question, answer, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(docId, req.user.id, question, result.answer, nowIso);

  await logActivity(req.user.id, {
    activity_type: "pdf_qa",
    subject: row.subject || "Document",
    topic: row.original_name,
    minutes: 4,
  });
  try {
    if (await isMemoryEnabled(req.user.id)) {
      await recordPdfMemory(req.user.id, {
        docId,
        title: row.original_name,
        subject: row.subject || "Document Study",
        topic: row.topic || row.original_name.replace(/\.pdf$/i, ""),
        eventType: "qa",
        detail: `Asked: "${question.slice(0, 140)}"`,
      });
    }
  } catch {
    // PS08 memory failure must not block PDF Q&A
  }

  return res.status(201).json({
    id: Number(info.lastInsertRowid),
    question,
    answer: result.answer,
    grounded_in_document: result.grounded_in_document,
    created_at: nowIso,
  });
});

pdfRouter.post("/:docId/quiz", async (req, res) => {
  const docId = Number(req.params.docId);
  const row = await db
    .prepare("SELECT * FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Document not found." });
  if (row.is_scanned || !row.extracted_text || row.extracted_text.trim().length < 40) {
    return res.status(422).json({ detail: "Insufficient selectable text to generate a quiz." });
  }

  const count = Math.min(10, Math.max(3, Math.round(Number(req.body?.count) || 5)));
  const pdfTopicLabel = row.topic || row.original_name.replace(/\.pdf$/i, "");
  let mem = { contextBlock: "" };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: pdfTopicLabel,
      subject: row.subject || "Document Study",
      topic: pdfTopicLabel,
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
      subject: row.subject || "Document Study",
      topic: pdfTopicLabel,
      difficulty: "intermediate",
      count,
      contextText: row.extracted_text,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    if (!(err instanceof AIServiceError)) {
      console.warn("[pdf] Unexpected quiz generation error, using practice fallback:", err?.name || "Error");
    }
    isFallback = true;
    fallbackReason = classifyFallbackReason(err);
    notice = FALLBACK_NOTICE;
    generated = buildFallbackQuiz({
      subject: row.subject || "Document Study",
      topic: pdfTopicLabel,
      difficulty: "intermediate",
      count,
      contextText: row.extracted_text,
      trackCode: req.user.active_track || "",
    });
    provenance = generated.provenance || "content_based_practice";
  }

  const pdfQuizSubject = row.subject || "Document Study";
  const sourceType = isFallback ? "pdf_fallback" : "pdf";
  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO quizzes (user_id, title, subject, topic, difficulty, source_type, source_id, question_count, questions_json, created_at)
       VALUES (?, ?, ?, ?, 'intermediate', ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      generated.title,
      pdfQuizSubject,
      pdfTopicLabel,
      sourceType,
      docId,
      generated.questions.length,
      JSON.stringify(generated.questions),
      nowIso
    );

  return res.status(201).json({
    id: Number(info.lastInsertRowid),
    title: generated.title,
    subject: pdfQuizSubject,
    topic: pdfTopicLabel,
    question_count: generated.questions.length,
    source_type: sourceType,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    notice,
  });
});

pdfRouter.post("/:docId/flashcards", async (req, res) => {
  const docId = Number(req.params.docId);
  const row = await db
    .prepare("SELECT * FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Document not found." });
  if (row.is_scanned || !row.extracted_text || row.extracted_text.trim().length < 40) {
    return res.status(422).json({ detail: "Insufficient selectable text to generate flashcards." });
  }

  const count = Math.min(12, Math.max(3, Math.round(Number(req.body?.count) || 6)));
  const pdfCardSubject = row.subject || "Document Study";
  const pdfCardTopic = row.topic || row.original_name.replace(/\.pdf$/i, "");
  let mem = { contextBlock: "" };
  try {
    mem = await retrieveRelevantMemories(req.user.id, {
      query: pdfCardTopic,
      subject: pdfCardSubject,
      topic: pdfCardTopic,
      limit: 4,
      trackRetrieval: true,
    });
  } catch {
    mem = { contextBlock: "" };
  }
  let cards;
  let isFallback = false;
  let fallbackReason = null;
  let notice = null;
  let provenance = "gemini";
  try {
    cards = await generateFlashcards({
      subject: pdfCardSubject,
      topic: pdfCardTopic,
      count,
      contextText: row.extracted_text,
      learningLevel: req.user.learning_level,
      memoryContext: mem.contextBlock,
    });
  } catch (err) {
    isFallback = true;
    fallbackReason = classifyFallbackReason(err);
    notice = FALLBACK_NOTICE;
    const fb = buildSyllabusFlashcards({
      subject: pdfCardSubject,
      topic: pdfCardTopic,
      count,
      contextText: row.extracted_text,
      trackCode: req.user.active_track || "",
    });
    cards = fb.cards;
    provenance = fb.provenance || "content_based_practice";
  }

  const sourceType = isFallback ? "pdf_fallback" : "pdf";
  const nowIso = new Date().toISOString();
  const created = await withTransaction(async () => {
    const stmt = db.prepare(
      `INSERT INTO flashcards (user_id, subject, topic, front, back, status, is_saved, source_type, source_id, review_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'new', 1, ?, ?, 0, ?, ?)`
    );
    const ids = [];
    for (const c of cards) {
      const info = await stmt.run(
        req.user.id,
        pdfCardSubject,
        pdfCardTopic,
        c.front,
        c.back,
        sourceType,
        docId,
        nowIso,
        nowIso
      );
      ids.push(Number(info.lastInsertRowid));
    }
    return ids;
  });

  return res.status(201).json({
    count: created.length,
    ids: created,
    subject: pdfCardSubject,
    topic: pdfCardTopic,
    source_type: sourceType,
    generation_source: isFallback ? "practice_fallback" : "gemini",
    provenance,
    is_fallback: isFallback,
    fallback_reason: fallbackReason,
    notice,
  });
});

pdfRouter.delete("/:docId", async (req, res) => {
  const docId = Number(req.params.docId);
  const row = await db
    .prepare("SELECT id, stored_name FROM pdf_documents WHERE id = ? AND user_id = ?")
    .get(docId, req.user.id);
  if (!row) return res.status(404).json({ detail: "Document not found." });

  await db.prepare("DELETE FROM pdf_documents WHERE id = ? AND user_id = ?").run(docId, req.user.id);

  if (row.stored_name && row.stored_name !== "db_text_only") {
    try {
      const filePath = safeUploadPath(row.stored_name);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Do not fail delete if file was already removed.
    }
  }

  return res.status(204).send();
});
