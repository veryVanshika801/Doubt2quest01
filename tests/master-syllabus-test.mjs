/* DOUBT2QUEST — Master Syllabus Architecture, Personalization & Resilience Test Suite
 * Runs strictly against an isolated temp SQLite DB with mocked Gemini quota exhaustion.
 * Never touches data/doubt2quest.db and never consumes real Gemini quota.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "d2q-master-syllabus-test-"));
process.env.SQLITE_DB_PATH = path.join(tmpDir, "test.db");
process.env.TURSO_DATABASE_URL = "";
process.env.TURSO_AUTH_TOKEN = "";
process.env.NODE_ENV = "production";
process.env.APP_ENV = "production";
process.env.JWT_SECRET_KEY = "test-secret-master-syllabus-0123456789abcdef-secure";
process.env.GEMINI_API_KEY = "mock-gemini-key-never-called-live";

const express = (await import("express")).default;
const { db, initDatabase } = await import("../server/db.js");
const { authRouter } = await import("../server/auth.js");
const { syllabusRouter } = await import("../server/syllabus.js");
const { dailyQuestRouter } = await import("../server/daily-quest.js");
const { quizzesRouter } = await import("../server/quizzes.js");
const { questsRouter } = await import("../server/quests.js");
const { flashcardsRouter } = await import("../server/flashcards.js");
const { plannerRouter } = await import("../server/planner.js");
const { confidenceRouter } = await import("../server/confidence.js");
const { progressRouter } = await import("../server/progress.js");
const { doubtsRouter } = await import("../server/doubts.js");
const { pdfRouter } = await import("../server/pdf.js");
const { resetAiGuardStateForTest, setAiClientFactoryForTest } = await import("../server/ai.js");

await initDatabase();

// Simulate Gemini quota exhausted (429) so all AI-dependent routes exercise zero-network fallbacks.
setAiClientFactoryForTest(() => ({
  interactions: {
    create: async () => {
      const err = new Error("429 Quota exceeded for free tier");
      err.status = 429;
      throw err;
    },
  },
}));

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use("/api/auth", authRouter);
app.use("/api/syllabus", syllabusRouter);
app.use("/api/daily-quest", dailyQuestRouter);
app.use("/api/quizzes", quizzesRouter);
app.use("/api/quests", questsRouter);
app.use("/api/flashcards", flashcardsRouter);
app.use("/api/planner", plannerRouter);
app.use("/api/confidence", confidenceRouter);
app.use("/api/progress", progressRouter);
app.use("/api/doubts", doubtsRouter);
app.use("/api/pdf", pdfRouter);
app.use((err, _req, res, _next) => {
  res.status(err.statusCode || 500).json({ detail: err.message || "Server error" });
});

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

async function req(method, urlPath, { token, body } = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, data: json };
}

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n      ${err.stack || err.message}`);
  }
}

async function signupUser(email, full_name = "Test Student") {
  const password = "StrongPassword!123";
  const res = await req("POST", "/api/auth/signup", {
    body: {
      email,
      password,
      confirm_password: password,
      full_name,
      preferred_subjects: ["Computer Science"],
    },
  });
  assert.equal(res.status, 201, `signup failed for ${email}: ${JSON.stringify(res.data)}`);
  return { token: res.data.access_token, user: res.data.user };
}

async function loadTrack(token, trackCode, extra = {}) {
  const sel = await req("POST", "/api/syllabus/tracks/select", {
    token,
    body: { track_code: trackCode, ...extra },
  });
  assert.equal(sel.status, 200, `select track failed (${trackCode}): ${JSON.stringify(sel.data)}`);
  const loaded = await req("POST", `/api/syllabus/tracks/${trackCode}/load`, {
    token,
    body: { set_active: true },
  });
  assert.ok([200, 201].includes(loaded.status), `load track failed (${trackCode}): ${JSON.stringify(loaded.data)}`);
  return loaded.data.syllabus;
}

let cse1, cse2, ece, school, exam, customUser, emptyUser;

try {
  // === SECTION A: ACADEMIC PROFILES ===
  await test("A1. 1st-year B.Tech CSE profile & syllabus track selection", async () => {
    cse1 = await signupUser("cse1@test.local", "CSE Year 1");
    const put = await req("PUT", "/api/auth/me", {
      token: cse1.token,
      body: {
        active_track: "btech_cse",
        academic_meta: {
          category: "college",
          course_branch: "Computer Science",
          academic_year: "1st Year",
          semester: "Semester 1",
          electives: ["Python Lab"],
          selected_subjects: ["Programming in C"],
        },
      },
    });
    assert.equal(put.status, 200);
    assert.equal(put.data.academic_meta.category, "college");
    assert.equal(put.data.academic_meta.academic_year, "1st Year");
    assert.equal(put.data.academic_meta.semester, "Semester 1");
    assert.deepEqual(put.data.academic_meta.electives, ["Python Lab"]);

    // Partial PUT must NOT wipe existing academic_meta keys
    const partial = await req("PUT", "/api/auth/me", {
      token: cse1.token,
      body: { academic_meta: { semester: "Semester 2" } },
    });
    assert.equal(partial.status, 200);
    assert.equal(partial.data.academic_meta.semester, "Semester 2");
    assert.equal(partial.data.academic_meta.academic_year, "1st Year");
    assert.equal(partial.data.academic_meta.course_branch, "Computer Science");

    const loaded = await loadTrack(cse1.token, "btech_cse", {
      academic_meta: {
        category: "college",
        course_branch: "Computer Science",
        academic_year: "1st Year",
        semester: "Semester 1",
      },
    });
    assert.ok(loaded.subjects.length > 0, "btech_cse should load subjects");
  });

  await test("A2. Different branch (ECE) & 2nd-year CSE profiles remain isolated", async () => {
    ece = await signupUser("ece@test.local", "ECE Student");
    await loadTrack(ece.token, "btech_ece", {
      academic_meta: { category: "college", course_branch: "Electronics", academic_year: "2nd Year" },
    });
    cse2 = await signupUser("cse2@test.local", "CSE Year 2");
    await loadTrack(cse2.token, "btech_cse", {
      academic_meta: { category: "college", course_branch: "Computer Science", academic_year: "2nd Year" },
    });

    const eceSyl = await req("GET", "/api/syllabus", { token: ece.token });
    const cse1Syl = await req("GET", "/api/syllabus", { token: cse1.token });
    assert.equal(eceSyl.status, 200);
    assert.equal(cse1Syl.status, 200);
    assert.equal(eceSyl.data.active_track, "btech_ece");
    assert.equal(cse1Syl.data.active_track, "btech_cse");
    assert.equal(eceSyl.data.academic_profile.course_branch, "Electronics");
    assert.equal(cse1Syl.data.academic_profile.course_branch, "Computer Science");
  });

  await test("A3. School (board + academic_year), Exam, and Custom self-study profiles", async () => {
    school = await signupUser("school@test.local", "School Student");
    await loadTrack(school.token, "cbse_12", {
      academic_meta: { category: "school", board: "CBSE", academic_year: "Class 12" },
    });
    const schoolSyl = await req("GET", "/api/syllabus", { token: school.token });
    assert.equal(schoolSyl.status, 200);
    assert.equal(schoolSyl.data.academic_profile.category, "school");
    assert.equal(schoolSyl.data.academic_profile.board, "CBSE");
    assert.ok(schoolSyl.data.subjects.length > 0);

    exam = await signupUser("exam@test.local", "Exam Student");
    await loadTrack(exam.token, "jee_main", {
      academic_meta: { category: "exam", exam_name: "JEE Main", target_year: "2027" },
    });
    const examSyl = await req("GET", "/api/syllabus", { token: exam.token });
    assert.equal(examSyl.status, 200);
    assert.equal(examSyl.data.academic_profile.category, "exam");
    assert.ok(examSyl.data.subjects.length > 0);

    customUser = await signupUser("custom@test.local", "Custom Learner");
    const cMeta = await req("PUT", "/api/auth/me", {
      token: customUser.token,
      body: {
        active_track: "custom",
        academic_meta: { category: "custom", custom_goal: "Learn Music Theory" },
      },
    });
    assert.equal(cMeta.status, 200);
    assert.equal(cMeta.data.academic_meta.category, "custom");

    const addCustom = await req("POST", "/api/syllabus/subjects", {
      token: customUser.token,
      body: { name: "Music Theory" },
    });
    assert.equal(addCustom.status, 201);
    const addTopic = await req("POST", `/api/syllabus/subjects/${addCustom.data.id}/topics`, {
      token: customUser.token,
      body: { chapter: "Unit 1: Scales", title: "Major Scale Intervals" },
    });
    assert.equal(addTopic.status, 201);
    const cSyl = await req("GET", "/api/syllabus", { token: customUser.token });
    assert.equal(cSyl.data.subjects.length, 1);
    assert.equal(cSyl.data.subjects[0].name, "Music Theory");
    assert.equal(cSyl.data.subjects[0].topics[0].title, "Major Scale Intervals");
  });

  // === SECTION B: SYLLABUS ORGANIZATION ===
  await test("B1. Syllabus hierarchy includes chapters, stable_id, objectives, prereqs & insights", async () => {
    const syl = await req("GET", "/api/syllabus", { token: cse1.token });
    assert.equal(syl.status, 200);
    assert.ok(syl.data.overall.total_chapters > 0);
    assert.ok(syl.data.academic_profile);
    assert.ok(Array.isArray(syl.data.recently_studied_topics));
    assert.ok(Array.isArray(syl.data.due_for_revision));
    assert.ok(syl.data.next_learning_activity);

    const firstSub = syl.data.subjects[0];
    assert.ok(Array.isArray(firstSub.chapters) && firstSub.chapters.length > 0);
    assert.ok(firstSub.chapter_count >= 1);
    const ch = firstSub.chapters[0];
    assert.ok(ch.chapter_id && ch.title && ch.objective);
    assert.ok(Array.isArray(ch.prerequisites));
    assert.ok(ch.topics[0].stable_id, "Topic must have stable_id");

    const intel = await req(
      "GET",
      `/api/syllabus/topic-intel?subject=${encodeURIComponent(firstSub.name)}&chapter=${encodeURIComponent(ch.title)}&topic=${encodeURIComponent(ch.topics[0].title)}`,
      { token: cse1.token }
    );
    assert.equal(intel.status, 200);
    assert.ok(intel.data.stable_id);
    assert.ok(intel.data.why_learn_it);
    assert.ok(intel.data.beginner_explanation);
    assert.ok(Array.isArray(intel.data.key_definitions));
    assert.ok(intel.data.knowledge_check && typeof intel.data.knowledge_check.question === "string");
    assert.ok(Array.isArray(intel.data.recommended_next_steps));
  });

  await test("B2. Subject, search, and mastery status filters (mastered / needs_revision) work", async () => {
    const full = await req("GET", "/api/syllabus", { token: customUser.token });
    const sub = full.data.subjects[0];
    const topic = sub.topics[0];

    const bySub = await req("GET", `/api/syllabus?subject=${encodeURIComponent(sub.name)}`, {
      token: customUser.token,
    });
    assert.equal(bySub.status, 200);
    assert.equal(bySub.data.subjects.length, 1);

    const bySearch = await req("GET", `/api/syllabus?q=Major`, { token: customUser.token });
    assert.equal(bySearch.status, 200);
    assert.equal(bySearch.data.subjects[0].topics.length, 1);

    // Rate confidence low vs completed to trigger needs_revision
    await req("PATCH", `/api/syllabus/topics/${topic.id}`, {
      token: customUser.token,
      body: { status: "completed" },
    });
    const conf = await req("POST", "/api/confidence", {
      token: customUser.token,
      body: { subject: sub.name, topic: topic.title, confidence_level: 1 },
    });
    assert.equal(conf.status, 201);

    const needRev = await req("GET", "/api/syllabus?status=needs_revision", { token: customUser.token });
    assert.equal(needRev.status, 200);
    assert.equal(
      needRev.data.subjects.flatMap((s) => s.topics).some((t) => t.id === topic.id),
      true,
      "Completed topic with low confidence should appear in needs_revision filter"
    );

    const masteredNone = await req("GET", "/api/syllabus?status=mastered", { token: customUser.token });
    assert.equal(masteredNone.status, 200);
    assert.equal(masteredNone.data.subjects.flatMap((s) => s.topics).length, 0);
  });

  await test("B3. Empty syllabus user sees 0 subjects with NO silent global insertion", async () => {
    emptyUser = await signupUser("empty@test.local", "Empty User");
    const syl = await req("GET", "/api/syllabus", { token: emptyUser.token });
    assert.equal(syl.status, 200);
    assert.equal(syl.data.subjects.length, 0);
    assert.equal(syl.data.overall.total_topics, 0);
  });

  // === SECTION C: DAILY QUEST ===
  await test("C1. Empty syllabus user gets setup_required: true and ZERO fake DB rows", async () => {
    const dq = await req("GET", "/api/daily-quest/today", { token: emptyUser.token });
    assert.equal(dq.status, 200);
    assert.equal(dq.data.setup_required, true);
    assert.equal(dq.data.id, null);
    assert.deepEqual(dq.data.tasks, []);

    const row = await db.prepare("SELECT COUNT(*) AS c FROM daily_quests WHERE user_id = ?").get(emptyUser.user.id);
    assert.equal(Number(row.c), 0, "No fake daily quest row should be inserted for empty syllabus user");

    const sum = await req("GET", "/api/progress/summary", { token: emptyUser.token });
    assert.equal(sum.status, 200);
    assert.equal(sum.data.daily_quest.setup_required, true);
  });

  await test("C2. Non-Physics custom learner NEVER receives Physics Daily Quest when Gemini is down", async () => {
    resetAiGuardStateForTest();
    const dq = await req("GET", "/api/daily-quest/today", { token: customUser.token });
    assert.equal(dq.status, 200);
    assert.equal(dq.data.setup_required, false);
    assert.equal(dq.data.subject, "Music Theory");
    assert.equal(dq.data.topic, "Major Scale Intervals");
    assert.notEqual(dq.data.subject.toLowerCase(), "physics");
    assert.equal(dq.data.chapter, "Unit 1: Scales");
    assert.ok(dq.data.learning_objective);
    assert.equal(dq.data.selection_reason, "needs_revision");
    assert.equal(dq.data.is_fallback, true);
    assert.ok(dq.data.provenance);
    assert.ok(dq.data.notice);

    // Repeat call must NOT duplicate daily quest rows
    const dq2 = await req("GET", "/api/daily-quest/today", { token: customUser.token });
    assert.equal(dq2.data.id, dq.data.id);
    const cnt = await db
      .prepare("SELECT COUNT(*) AS c FROM daily_quests WHERE user_id = ?")
      .get(customUser.user.id);
    assert.equal(Number(cnt.c), 1);
  });

  await test("C3. Daily Quest toggles, XP claimed once, duplicate claim blocked (409), and rotates next day", async () => {
    const dq = await req("GET", "/api/daily-quest/today", { token: customUser.token });
    for (const task of dq.data.tasks) {
      const t = await req("POST", `/api/daily-quest/today/steps/${task.id}`, {
        token: customUser.token,
        body: { done: true },
      });
      assert.equal(t.status, 200);
      assert.equal(t.data.tasks.find((x) => x.id === task.id).done, true);
    }

    const claim1 = await req("POST", "/api/daily-quest/today/claim", { token: customUser.token });
    assert.equal(claim1.status, 200);
    assert.ok(claim1.data.xp_awarded > 0);

    const claim2 = await req("POST", "/api/daily-quest/today/claim", { token: customUser.token });
    assert.equal(claim2.status, 409, "Duplicate Daily Quest XP claim must be rejected");

    // Add a second topic to customUser
    const cSyl = await req("GET", "/api/syllabus", { token: customUser.token });
    const subId = cSyl.data.subjects[0].id;
    await req("POST", `/api/syllabus/subjects/${subId}/topics`, {
      token: customUser.token,
      body: { chapter: "Unit 2: Chords", title: "Triad Construction" },
    });

    const cseDq = await req("GET", "/api/daily-quest/today", { token: cse1.token });
    assert.equal(cseDq.status, 200);
    const cseSubs = (await req("GET", "/api/syllabus", { token: cse1.token })).data.subjects.map((s) => s.name);
    assert.ok(cseSubs.includes(cseDq.data.subject), `CSE Daily Quest subject ${cseDq.data.subject} must be in CSE syllabus`);

    // Simulate a prior-day row for a fresh user to verify rotation
    const rotUser = await signupUser("rotate@test.local", "Rotate User");
    const rSub = await req("POST", "/api/syllabus/subjects", { token: rotUser.token, body: { name: "History" } });
    await req("POST", `/api/syllabus/subjects/${rSub.data.id}/topics`, {
      token: rotUser.token,
      body: { chapter: "Ch 1", title: "Ancient Civilizations" },
    });
    await req("POST", `/api/syllabus/subjects/${rSub.data.id}/topics`, {
      token: rotUser.token,
      body: { chapter: "Ch 2", title: "Medieval Trade" },
    });
    await db
      .prepare(
        `INSERT INTO daily_quests (user_id, quest_date, subject, topic, title, challenge_question, tasks_json, xp_reward, is_ai_generated, created_at)
         VALUES (?, '2020-01-01', 'History', 'Ancient Civilizations', 'Old Quest', 'Old question?', '[]', 40, 0, '2020-01-01T00:00:00.000Z')`
      )
      .run(rotUser.user.id);

    const rotDq = await req("GET", "/api/daily-quest/today", { token: rotUser.token });
    assert.equal(rotDq.status, 200);
    assert.equal(rotDq.data.subject, "History");
    assert.equal(rotDq.data.topic, "Medieval Trade", "Daily Quest should rotate away from recent topic");
  });

  // === SECTION D: QUIZ, QUEST, FLASHCARDS & PDF ===
  await test("D1. Quiz blank/null/boolean answers do NOT coerce to Option A (index 0)", async () => {
    const qRow = await db
      .prepare(
        `INSERT INTO quizzes (user_id, title, subject, topic, difficulty, source_type, question_count, questions_json, created_at)
         VALUES (?, 'Blank Coercion Quiz', 'History', 'Test Topic', 'beginner', 'practice', 4, ?, ?)`
      )
      .run(
        customUser.user.id,
        JSON.stringify([
          { type: "mcq", question: "Q1", options: ["A", "B", "C", "D"], correct_index: 0, explanation: "A" },
          { type: "true_false", question: "Q2", options: ["True", "False"], correct_index: 0, explanation: "True" },
          {
            type: "multi_select",
            question: "Q3",
            options: ["X", "Y", "Z", "W"],
            correct_indices: [0, 2],
            explanation: "X and Z",
          },
          { type: "mcq", question: "Q4", options: ["A", "B", "C", "D"], correct_index: 0, explanation: "A" },
        ]),
        new Date().toISOString()
      );
    const quizId = Number(qRow.lastInsertRowid);

    const submit = await req("POST", `/api/quizzes/${quizId}/submit`, {
      token: customUser.token,
      body: {
        answers: { 0: "", 1: null, 2: [0, 2], 3: false },
        submission_key: "blank-coercion-check-1",
      },
    });
    assert.equal(submit.status, 201);
    assert.equal(submit.data.score, 1, "Only the valid multi_select answer should score");
    assert.equal(submit.data.results[0].selected_index, -1);
    assert.equal(submit.data.results[1].selected_index, -1);
    assert.equal(submit.data.results[2].is_correct, true);
    assert.equal(submit.data.results[3].selected_index, -1);

    // Duplicate submission with same key gives 0 extra XP
    const dup = await req("POST", `/api/quizzes/${quizId}/submit`, {
      token: customUser.token,
      body: {
        answers: { 0: 0, 1: 0, 2: [0, 2], 3: 0 },
        submission_key: "blank-coercion-check-1",
      },
    });
    assert.ok([200, 201].includes(dup.status));
    assert.equal(dup.data.xp_awarded, 0);
  });

  await test("D2. Flashcards generate zero-network syllabus fallback when Gemini is down", async () => {
    const fc = await req("POST", "/api/flashcards/generate", {
      token: customUser.token,
      body: { subject: "Music Theory", topic: "Major Scale Intervals", chapter: "Unit 1: Scales", count: 4 },
    });
    assert.equal(fc.status, 201);
    assert.equal(fc.data.is_fallback, true);
    assert.equal(fc.data.count, 4);
    assert.ok(fc.data.notice);
    assert.ok(fc.data.provenance);
    assert.equal(fc.data.items[0].subject, "Music Theory");
  });

  await test("D3. PDF quiz and flashcard generation preserve PDF subject & topic (not hardcoded Document Study)", async () => {
    const docInsert = await db
      .prepare(
        `INSERT INTO pdf_documents (user_id, original_name, stored_name, file_size_bytes, page_count, extracted_text, text_length, is_scanned, status, subject, topic, doc_type, created_at)
         VALUES (?, 'thermo_notes.pdf', 'db_text_only', 1200, 2, ?, ?, 0, 'ready', 'Thermodynamics', 'First Law of Thermodynamics', 'study_notes', ?)`
      )
      .run(
        cse1.user.id,
        "The First Law of Thermodynamics states energy cannot be created or destroyed. Internal energy changes equal heat added minus work done by the system in closed cycles.",
        171,
        new Date().toISOString()
      );
    const docId = Number(docInsert.lastInsertRowid);

    const pdfQuiz = await req("POST", `/api/pdf/${docId}/quiz`, { token: cse1.token, body: { count: 3 } });
    assert.equal(pdfQuiz.status, 201);
    assert.equal(pdfQuiz.data.subject, "Thermodynamics");
    assert.equal(pdfQuiz.data.topic, "First Law of Thermodynamics");
    assert.equal(pdfQuiz.data.is_fallback, true);

    const pdfCards = await req("POST", `/api/pdf/${docId}/flashcards`, { token: cse1.token, body: { count: 3 } });
    assert.equal(pdfCards.status, 201);
    assert.equal(pdfCards.data.subject, "Thermodynamics");
    assert.equal(pdfCards.data.topic, "First Law of Thermodynamics");
    assert.equal(pdfCards.data.is_fallback, true);

    // Confirm cross-user isolation
    const foreignQuiz = await req("POST", `/api/pdf/${docId}/quiz`, { token: ece.token, body: { count: 3 } });
    assert.equal(foreignQuiz.status, 404);
  });

  // === SECTION E: UNIFIED MASTERY & PS08 RESILIENCE ===
  await test("E1. Mastery status stays consistent across Syllabus, Knowledge Map, Analytics & Revision", async () => {
    const mUser = await signupUser("mastery@test.local", "Mastery User");
    const sub = await req("POST", "/api/syllabus/subjects", { token: mUser.token, body: { name: "Algorithms" } });
    const t1 = await req("POST", `/api/syllabus/subjects/${sub.data.id}/topics`, {
      token: mUser.token,
      body: { chapter: "Unit 1", title: "Merge Sort" },
    });
    const t2 = await req("POST", `/api/syllabus/subjects/${sub.data.id}/topics`, {
      token: mUser.token,
      body: { chapter: "Unit 1", title: "Quick Sort" },
    });

    // Completed WITHOUT quiz must NOT be mastered
    await req("PATCH", `/api/syllabus/topics/${t1.data.id}`, { token: mUser.token, body: { status: "completed" } });
    let kmap = await req("GET", "/api/progress/knowledge-map?subject=Algorithms", { token: mUser.token });
    let n1 = kmap.data.nodes.find((n) => n.title === "Merge Sort");
    assert.equal(n1.status, "completed", "Completed topic without quiz must NOT be marked mastered");

    // Quiz >= 80% upgrades Merge Sort to mastered
    const mq = await db
      .prepare(
        `INSERT INTO quizzes (user_id, title, subject, topic, difficulty, source_type, question_count, questions_json, created_at)
         VALUES (?, 'Merge Sort Quiz', 'Algorithms', 'Merge Sort', 'intermediate', 'practice', 2, ?, ?)`
      )
      .run(
        mUser.user.id,
        JSON.stringify([
          { type: "mcq", question: "Q1", options: ["A", "B"], correct_index: 0, explanation: "A" },
          { type: "mcq", question: "Q2", options: ["A", "B"], correct_index: 1, explanation: "B" },
        ]),
        new Date().toISOString()
      );
    await req("POST", `/api/quizzes/${Number(mq.lastInsertRowid)}/submit`, {
      token: mUser.token,
      body: { answers: { 0: 0, 1: 1 }, submission_key: "merge-master-1" },
    });

    // Mark Quick Sort completed + difficult flashcard -> needs_revision
    await req("PATCH", `/api/syllabus/topics/${t2.data.id}`, { token: mUser.token, body: { status: "completed" } });
    const card = await req("POST", "/api/flashcards", {
      token: mUser.token,
      body: { subject: "Algorithms", topic: "Quick Sort", front: "Worst case?", back: "O(n^2)" },
    });
    await req("POST", `/api/flashcards/${card.data.id}/review`, {
      token: mUser.token,
      body: { status: "difficult" },
    });

    const syl = await req("GET", "/api/syllabus", { token: mUser.token });
    kmap = await req("GET", "/api/progress/knowledge-map?subject=Algorithms", { token: mUser.token });
    const analytics = await req("GET", "/api/progress/analytics?range=week", { token: mUser.token });
    const planner = await req("GET", "/api/planner", { token: mUser.token });

    assert.equal(syl.data.overall.mastered_topics, 1);
    assert.equal(syl.data.overall.needs_revision_topics, 1);
    assert.equal(analytics.data.syllabus_summary.mastered_topics, 1);
    assert.equal(analytics.data.syllabus_summary.needs_revision_topics, 1);
    assert.equal(kmap.data.nodes.find((n) => n.title === "Merge Sort").status, "mastered");
    assert.equal(kmap.data.nodes.find((n) => n.title === "Quick Sort").status, "needs_revision");
    assert.ok(Array.isArray(planner.data.syllabus_recommendations) && planner.data.syllabus_recommendations.length > 0);
  });

  await test("E2. Dropping PS08 memory tables does NOT crash learning routes", async () => {
    await db.prepare("DROP TABLE IF EXISTS student_memories").run();
    await db.prepare("DROP TABLE IF EXISTS memory_timeline").run();

    const syl = await req("GET", "/api/syllabus", { token: cse1.token });
    assert.equal(syl.status, 200);

    const dq = await req("GET", "/api/daily-quest/today", { token: cse1.token });
    assert.equal(dq.status, 200);

    const quiz = await req("POST", "/api/quizzes/generate", {
      token: cse1.token,
      body: { subject: "Programming in C", topic: "Variables and Data Types", count: 3, mode: "practice" },
    });
    assert.equal(quiz.status, 201);

    const quest = await req("POST", "/api/quests/generate", {
      token: cse1.token,
      body: { subject: "Programming in C", topic: "Variables and Data Types", mode: "practice" },
    });
    assert.equal(quest.status, 201);

    const qComplete = await req("POST", `/api/quests/${quest.data.id}/complete`, { token: cse1.token });
    assert.equal(qComplete.status, 200);

    const fc = await req("POST", "/api/flashcards/generate", {
      token: cse1.token,
      body: { subject: "Programming in C", topic: "Pointers", count: 3 },
    });
    assert.equal(fc.status, 201);

    const conf = await req("POST", "/api/confidence", {
      token: cse1.token,
      body: { subject: "Programming in C", topic: "Pointers", confidence_level: 3 },
    });
    assert.equal(conf.status, 201);

    const rev = await req("POST", "/api/progress/revision/complete", {
      token: cse1.token,
      body: { topic_key: "programming in c::pointers", subject: "Programming in C", topic: "Pointers" },
    });
    assert.equal(rev.status, 200);

    const kmap = await req("GET", "/api/progress/knowledge-map", { token: cse1.token });
    assert.equal(kmap.status, 200);

    const planner = await req("GET", "/api/planner", { token: cse1.token });
    assert.equal(planner.status, 200);

    const doubts = await req("GET", "/api/doubts", { token: cse1.token });
    assert.equal(doubts.status, 200);
  });
} finally {
  server.close();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore temp cleanup failure
  }
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
