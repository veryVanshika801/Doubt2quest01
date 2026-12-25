import { createAsyncRouter } from "./async-router.js";
import { requireAuth } from "./auth.js";
import { db } from "./db.js";

const VALID_CATEGORIES = new Set(["feedback", "bug", "syllabus", "ai_issue", "feature"]);

const FAQS = [
  {
    q: "How do I choose or switch my academic syllabus track?",
    a: "Open Syllabus Tracker and choose CBSE Class 11, CBSE Class 12, BTech CSE / CSE–AIML, JEE Main, JEE Advanced, or NEET (UG). Switching tracks never deletes your progress in other tracks.",
  },
  {
    q: "Are the syllabus tracks official university or board PDFs?",
    a: "CBSE Class 11 & 12, JEE Main (NTA), JEE Advanced (IIT JAB), and NEET (UG) (NMC) follow the published 2025–26 unit structures and cite their official portals. The BTech CSE / CSE–AIML track is a starter template because university syllabi vary by regulation and semester — upload your official syllabus PDF in PDF Learning to align it.",
  },
  {
    q: "Why do AI features say GEMINI_API_KEY is not configured?",
    a: "DOUBT2QUEST never fakes AI responses. Live generation for Doubt Solver, Explain Differently, Quests, Quizzes, Flashcards, PDF Q&A, and AI syllabus advice requires a server-side GEMINI_API_KEY environment secret.",
  },
  {
    q: "Does the Code Practice Playground execute my code?",
    a: "No. For security, arbitrary user code is never executed on this server. Use the Java, Python, JavaScript, and C++ templates, hints, and sample test cases to trace your logic.",
  },
  {
    q: "How are XP and Achievements protected from duplicates?",
    a: "Every XP reward (syllabus completion, planner tasks, daily quests, quiz submissions, and badges) uses unique database keys so repeating or toggling the same item never awards duplicate XP.",
  },
  {
    q: "Can another student see my PDFs, doubts, or syllabus progress?",
    a: "No. Every protected API route scopes queries to the authenticated student's ID and returns 404 for records belonging to other accounts.",
  },
];

const QUICK_GUIDE = [
  { step: "1. Pick your track", detail: "Select CBSE 11/12, BTech CSE/AIML, JEE Main/Advanced, or NEET UG during signup or inside Syllabus Tracker." },
  { step: "2. Ask & clarify doubts", detail: "Select a syllabus subject & topic in Ask a Doubt, then use Explain Differently or save key answers to your Library." },
  { step: "3. Practise actively", detail: "Convert syllabus topics into Learning Quests, Quizzes, Flashcards, and Java DSA Playground drills." },
  { step: "4. Review & track", detail: "Record topic confidence, review weak areas in Revision Coach, import pending topics into Study Planner, and monitor Analytics." },
];

export const helpRouter = createAsyncRouter();

helpRouter.get("/faqs", (_req, res) => {
  return res.json({ faqs: FAQS, guide: QUICK_GUIDE });
});

helpRouter.get("/feedback", requireAuth, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT id, category, subject, message, page_ref, status, created_at
       FROM feedback_reports WHERE user_id = ?
       ORDER BY created_at DESC, id DESC LIMIT 30`
    )
    .all(req.user.id);
  return res.json({ items: rows, total: rows.length });
});

helpRouter.post("/feedback", requireAuth, async (req, res) => {
  const body = req.body || {};
  const categoryRaw = typeof body.category === "string" ? body.category.trim().toLowerCase() : "feedback";
  const category = VALID_CATEGORIES.has(categoryRaw) ? categoryRaw : "feedback";
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 120) : "";
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
  const pageRef = typeof body.page_ref === "string" ? body.page_ref.trim().slice(0, 120) : "";

  if (subject.length < 3) {
    return res.status(422).json({ detail: "Subject must be at least 3 characters." });
  }
  if (message.length < 10) {
    return res.status(422).json({ detail: "Please describe your issue or feedback (at least 10 characters)." });
  }

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO feedback_reports (user_id, category, subject, message, page_ref, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`
    )
    .run(req.user.id, category, subject, message, pageRef, nowIso);

  const created = await db
    .prepare("SELECT id, category, subject, message, page_ref, status, created_at FROM feedback_reports WHERE id = ?")
    .get(Number(info.lastInsertRowid));
  return res.status(201).json(created);
});
