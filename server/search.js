import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { db } from "./db.js";

function escapeLike(q) {
  return String(q || "").replace(/[\\%_]/g, (m) => `\\${m}`);
}

export const searchRouter = createAsyncRouter();
searchRouter.use(requireAuth);

searchRouter.get("/", async (req, res) => {
  const uid = req.user.id;
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
  if (q.length < 1) {
    return res.json({
      query: "",
      total: 0,
      results: {
        subjects: [],
        topics: [],
        doubts: [],
        flashcards: [],
        pdfs: [],
        quests: [],
        quizzes: [],
        memories: [],
      },
    });
  }

  const pattern = `%${escapeLike(q)}%`;

  const subjects = (await db
    .prepare(
      `SELECT id, name, track_code FROM syllabus_subjects
       WHERE user_id = ? AND name LIKE ? ESCAPE '\\'
       ORDER BY name ASC LIMIT 8`
    )
    .all(uid, pattern))
    .map((r) => ({
      id: r.id,
      type: "subject",
      title: r.name,
      meta: `Syllabus Subject · ${r.track_code || "custom"}`,
      href: `syllabus.html?subject_id=${r.id}`,
    }));

  const topics = (await db
    .prepare(
      `SELECT st.id, st.title, st.chapter, st.status, st.subject_id, st.track_code, ss.name AS subject_name
       FROM syllabus_topics st
       JOIN syllabus_subjects ss ON ss.id = st.subject_id
       WHERE st.user_id = ? AND (
         st.title LIKE ? ESCAPE '\\' OR
         st.chapter LIKE ? ESCAPE '\\' OR
         st.subtopics LIKE ? ESCAPE '\\'
       )
       ORDER BY st.updated_at DESC LIMIT 12`
    )
    .all(uid, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "topic",
      title: r.title,
      meta: `${r.subject_name} · ${r.chapter} (${r.status})`,
      href: `syllabus.html?subject_id=${r.subject_id}&q=${encodeURIComponent(r.title)}`,
    }));

  const doubts = (await db
    .prepare(
      `SELECT id, question, subject, topic, created_at FROM doubts
       WHERE user_id = ? AND parent_doubt_id IS NULL AND (
         question LIKE ? ESCAPE '\\' OR
         subject LIKE ? ESCAPE '\\' OR
         COALESCE(topic, '') LIKE ? ESCAPE '\\'
       )
       ORDER BY created_at DESC LIMIT 8`
    )
    .all(uid, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "doubt",
      title: r.question,
      meta: `Doubt · ${r.subject}${r.topic ? " · " + r.topic : ""}`,
      href: `doubt.html?id=${r.id}`,
    }));

  const flashcards = (await db
    .prepare(
      `SELECT id, front, subject, topic, status FROM flashcards
       WHERE user_id = ? AND (
         front LIKE ? ESCAPE '\\' OR
         back LIKE ? ESCAPE '\\' OR
         subject LIKE ? ESCAPE '\\' OR
         COALESCE(topic, '') LIKE ? ESCAPE '\\'
       )
       ORDER BY updated_at DESC LIMIT 8`
    )
    .all(uid, pattern, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "flashcard",
      title: r.front,
      meta: `Flashcard · ${r.subject}${r.topic ? " · " + r.topic : ""}`,
      href: `flashcards.html?subject=${encodeURIComponent(r.subject)}`,
    }));

  const pdfs = (await db
    .prepare(
      `SELECT id, original_name, subject, doc_type FROM pdf_documents
       WHERE user_id = ? AND (
         original_name LIKE ? ESCAPE '\\' OR
         COALESCE(subject, '') LIKE ? ESCAPE '\\' OR
         COALESCE(topic, '') LIKE ? ESCAPE '\\'
       )
       ORDER BY created_at DESC LIMIT 8`
    )
    .all(uid, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "pdf",
      title: r.original_name,
      meta: `${r.doc_type === "official_syllabus" ? "Syllabus PDF" : "Study PDF"}${r.subject ? " · " + r.subject : ""}`,
      href: `pdf-learning.html?doc=${r.id}`,
    }));

  const quests = (await db
    .prepare(
      `SELECT id, title, subject, topic, status FROM quests
       WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR topic LIKE ? ESCAPE '\\' OR subject LIKE ? ESCAPE '\\')
       ORDER BY created_at DESC LIMIT 6`
    )
    .all(uid, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "quest",
      title: r.title,
      meta: `Quest · ${r.subject} · ${r.status}`,
      href: `quest.html?subject=${encodeURIComponent(r.subject)}&topic=${encodeURIComponent(r.topic)}`,
    }));

  const quizzes = (await db
    .prepare(
      `SELECT id, title, subject, topic FROM quizzes
       WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR topic LIKE ? ESCAPE '\\' OR subject LIKE ? ESCAPE '\\')
       ORDER BY created_at DESC LIMIT 6`
    )
    .all(uid, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "quiz",
      title: r.title,
      meta: `Quiz · ${r.subject} · ${r.topic}`,
      href: `quiz.html?subject=${encodeURIComponent(r.subject)}&topic=${encodeURIComponent(r.topic)}`,
    }));

  const memories = (await db
    .prepare(
      `SELECT id, category, title, subject, topic, status FROM student_memories
       WHERE user_id = ? AND (title LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR topic LIKE ? ESCAPE '\\' OR subject LIKE ? ESCAPE '\\')
       ORDER BY updated_at DESC LIMIT 6`
    )
    .all(uid, pattern, pattern, pattern, pattern))
    .map((r) => ({
      id: r.id,
      type: "memory",
      title: r.title,
      meta: `AI Memory · ${r.category}${r.subject ? " · " + r.subject : ""}`,
      href: `memory.html?q=${encodeURIComponent(r.topic || r.title)}`,
    }));

  const total =
    subjects.length +
    topics.length +
    doubts.length +
    flashcards.length +
    pdfs.length +
    quests.length +
    quizzes.length +
    memories.length;

  return res.json({
    query: q,
    total,
    results: { subjects, topics, doubts, flashcards, pdfs, quests, quizzes, memories },
  });
});
