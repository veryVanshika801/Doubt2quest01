/* DOUBT2QUEST — Mocked AI Quiz & Quest Fallback Test Suite
 * Uses an isolated temp SQLite database and mocked Gemini responses.
 * Never touches data/doubt2quest.db and never consumes real Gemini quota.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "d2q-fallback-test-"));
process.env.SQLITE_DB_PATH = path.join(tmpDir, "test.db");
process.env.TURSO_DATABASE_URL = "";
process.env.TURSO_AUTH_TOKEN = "";
process.env.NODE_ENV = "production";
process.env.APP_ENV = "production";
process.env.JWT_SECRET_KEY = "test-secret-0123456789abcdef-long-random-value-for-fallback";
process.env.GEMINI_API_KEY = "test-mock-key-never-sent-to-network";

const express = (await import("express")).default;
const { db, initDatabase } = await import("../server/db.js");
const { authRouter } = await import("../server/auth.js");
const { quizzesRouter } = await import("../server/quizzes.js");
const { questsRouter } = await import("../server/quests.js");
const { progressRouter } = await import("../server/progress.js");
const {
  getAiStatus,
  resetAiGuardStateForTest,
  setAiClientFactoryForTest,
  generateQuizQuestions,
} = await import("../server/ai.js");
const { FALLBACK_NOTICE } = await import("../server/practice-fallback.js");

await initDatabase();

const app = express();
app.use(express.json());
app.use("/api/auth", authRouter);
app.use("/api/quizzes", quizzesRouter);
app.use("/api/quests", questsRouter);
app.use("/api/progress", progressRouter);
app.use((err, _req, res, _next) => {
  res.status(err.statusCode || 500).json({ detail: err.message || "Server error" });
});

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`[PASS] ${name}${detail ? " — " + detail : ""}`);
  } catch (err) {
    failed += 1;
    console.error(`[FAIL] ${name} — ${err?.message || err}`);
  }
}

async function req(urlPath, { method = "GET", token = "", body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, text, json };
}

function makeMockQuizResponse(topic) {
  return {
    output_text: JSON.stringify({
      title: `${topic} AI Quiz`,
      questions: [
        { type: "mcq", question: `AI Q1 on ${topic}?`, options: ["Opt A", "Opt B", "Opt C", "Opt D"], correct_index: 1, explanation: "AI explanation 1" },
        { type: "mcq", question: `AI Q2 on ${topic}?`, options: ["Opt A", "Opt B", "Opt C", "Opt D"], correct_index: 2, explanation: "AI explanation 2" },
        { type: "mcq", question: `AI Q3 on ${topic}?`, options: ["Opt A", "Opt B", "Opt C", "Opt D"], correct_index: 0, explanation: "AI explanation 3" },
      ],
    }),
  };
}

function makeMockQuestResponse(topic) {
  return {
    output_text: JSON.stringify({
      title: `${topic} Mastery Quest`,
      objective: `Master ${topic} using guided AI steps.`,
      tasks: [
        { title: "Warmup Concept", description: "Review core ideas.", estimated_minutes: 10, xp_reward: 20 },
        { title: "Practice Drill", description: "Solve 3 problems.", estimated_minutes: 15, xp_reward: 25 },
        { title: "Final Challenge", description: "Explain it aloud.", estimated_minutes: 15, xp_reward: 30 },
      ],
    }),
  };
}

function assertValidFallbackQuiz(quiz, expectedCount) {
  assert.equal(quiz.is_fallback, true);
  assert.equal(quiz.generation_source, "practice_fallback");
  assert.equal(quiz.notice, FALLBACK_NOTICE);
  assert.equal(quiz.questions.length, expectedCount);
  const seen = new Set();
  for (const q of quiz.questions) {
    assert.ok(q.question && q.question.length > 10);
    const expectedOpts = q.type === "tf" ? 2 : 4;
    assert.equal(q.options.length, expectedOpts, `expected ${expectedOpts} options for (${q.type}): ${q.question}`);
    const optSet = new Set(q.options.map((o) => o.toLowerCase()));
    assert.equal(optSet.size, expectedOpts, `options must be distinct for: ${q.question}`);
    const key = q.question.toLowerCase();
    assert.ok(!seen.has(key), `duplicate question found: ${q.question}`);
    seen.add(key);
  }
}

function assertValidFallbackQuest(quest) {
  assert.equal(quest.is_fallback, true);
  assert.equal(quest.generation_source, "practice_fallback");
  assert.equal(quest.notice, FALLBACK_NOTICE);
  assert.ok(quest.title && quest.title.includes("Practice Quest"));
  assert.ok(quest.objective && quest.objective.length > 15);
  assert.ok(Array.isArray(quest.tasks) && quest.tasks.length >= 4);
  for (const t of quest.tasks) {
    assert.ok(t.title && t.description);
    assert.ok(t.estimated_minutes >= 5);
    assert.ok(t.xp_reward >= 15 && t.xp_reward <= 40);
  }
}

try {
  // Sign up two isolated users
  const sA = await req("/api/auth/signup", {
    method: "POST",
    body: {
      full_name: "Fallback Alice",
      email: "alice.fb@example.com",
      password: "StrongPassword123!",
      confirm_password: "StrongPassword123!",
      class_level: "12th",
      target_exam: "JEE",
      preferred_subjects: ["Computer Science", "Physics"],
    },
  });
  assert.equal(sA.status, 201);
  const tokenA = sA.json.access_token;

  const sB = await req("/api/auth/signup", {
    method: "POST",
    body: {
      full_name: "Fallback Bob",
      email: "bob.fb@example.com",
      password: "StrongPassword456!",
      confirm_password: "StrongPassword456!",
      class_level: "12th",
      target_exam: "NEET",
      preferred_subjects: ["Biology"],
    },
  });
  assert.equal(sB.status, 201);
  const tokenB = sB.json.access_token;

  let aiQuizId = null;
  let fbQuiz429Id = null;
  let fbQuest429Id = null;

  // 1. Gemini succeeds -> normal AI quiz
  await test("01. Gemini succeeds: normal AI quiz generation", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          return makeMockQuizResponse("Recursion");
        },
      },
    }));
    const r = await req("/api/quizzes/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Computer Science", topic: "Recursion", difficulty: "intermediate", count: 3 },
    });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.is_fallback, false);
    assert.equal(r.json.generation_source, "gemini");
    assert.equal(r.json.notice, null);
    assert.equal(r.json.questions.length, 3);
    assert.equal(calls, 1);
    aiQuizId = r.json.id;
    return `quizId=${aiQuizId}, calls=${calls}`;
  });

  // 2. Gemini returns 429 (daily quota + retry-after) -> fallback quiz & cooldown blocks repeat calls
  await test("02. Gemini 429 (daily quota): fallback quiz & cooldown skips repeat calls", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          const err = new Error("RESOURCE_EXHAUSTED: Quota exceeded for requests per day. Please retry in 120s.");
          err.status = 429;
          err.headers = { "retry-after": "120" };
          throw err;
        },
      },
    }));
    const r1 = await req("/api/quizzes/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Computer Science", topic: "Recursion & Call Stack", difficulty: "intermediate", count: 5 },
    });
    assert.equal(r1.status, 201, r1.text);
    assertValidFallbackQuiz(r1.json, 5);
    assert.equal(r1.json.fallback_reason, "quota_exhausted");
    assert.equal(calls, 1, "429 must not retry");

    // Second call during cooldown must NOT call Gemini again!
    const r2 = await req("/api/quizzes/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Physics", topic: "Thermodynamics", difficulty: "beginner", count: 4 },
    });
    assert.equal(r2.status, 201, r2.text);
    assertValidFallbackQuiz(r2.json, 4);
    assert.equal(calls, 1, "cooldown must prevent repeated Gemini calls");
    assert.equal(getAiStatus().cooldown_active, true);
    assert.equal(getAiStatus().cooldown_reason, "quota_exhausted");
    assert.ok(!r1.text.includes("test-mock-key-never-sent-to-network"), "must never leak API key");
    fbQuiz429Id = r1.json.id;
    return `quizId=${fbQuiz429Id}, calls_across_2_reqs=${calls}, cooldown=${getAiStatus().cooldown_reason}`;
  });

  // 3. Gemini returns 503 -> max 1 retry, cooldown, fallback quiz
  await test("03. Gemini 503: bounded retry (max 1) + fallback quiz", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          const err = new Error("Service temporarily unavailable");
          err.status = 503;
          throw err;
        },
      },
    }));
    const r = await req("/api/quizzes/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Mathematics", topic: "Derivatives & Limits", difficulty: "advanced", count: 6 },
    });
    assert.equal(r.status, 201, r.text);
    assertValidFallbackQuiz(r.json, 6);
    assert.equal(r.json.fallback_reason, "service_unavailable");
    assert.equal(calls, 2, `expected 1 initial + 1 retry = 2 calls, got ${calls}`);
    return `quizId=${r.json.id}, calls=${calls}`;
  });

  // 4. Gemini succeeds again -> normal AI quest
  await test("04. Gemini succeeds: normal AI quest generation", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          return makeMockQuestResponse("Binary Trees");
        },
      },
    }));
    const r = await req("/api/quests/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Computer Science", topic: "Binary Trees", difficulty: "intermediate", study_time_minutes: 40, learning_goal: "Ace tree traversals" },
    });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.is_fallback, false);
    assert.equal(r.json.generation_source, "gemini");
    assert.equal(r.json.notice, null);
    assert.equal(r.json.tasks.length, 3);
    assert.equal(calls, 1);
    return `questId=${r.json.id}, calls=${calls}`;
  });

  // 5. Gemini returns 429 -> fallback quest
  await test("05. Gemini 429: fallback quest generation", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          const err = new Error("429 Too Many Requests: retry in 45s");
          err.status = 429;
          throw err;
        },
      },
    }));
    const r = await req("/api/quests/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Physics", topic: "Entropy & Second Law", difficulty: "advanced", study_time_minutes: 60, learning_goal: "Master Carnot cycles" },
    });
    assert.equal(r.status, 201, r.text);
    assertValidFallbackQuest(r.json);
    assert.equal(r.json.fallback_reason, "rate_limit");
    assert.equal(r.json.tasks.length, 5);
    assert.equal(calls, 1);
    fbQuest429Id = r.json.id;
    return `questId=${fbQuest429Id}, tasks=${r.json.tasks.length}, calls=${calls}`;
  });

  // 6. Gemini returns 503 -> fallback quest
  await test("06. Gemini 503: fallback quest generation", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          const err = new Error("503 Service Unavailable");
          err.status = 503;
          err.headers = { "retry-after": "30" };
          throw err;
        },
      },
    }));
    const r = await req("/api/quests/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Chemistry", topic: "Chemical Equilibrium", difficulty: "beginner", study_time_minutes: 30 },
    });
    assert.equal(r.status, 201, r.text);
    assertValidFallbackQuest(r.json);
    assert.equal(r.json.fallback_reason, "service_unavailable");
    assert.equal(calls, 1, "long retry-after on 503 skips retry immediately");
    return `questId=${r.json.id}, calls=${calls}`;
  });

  // 7. Quiz submission, scoring, duplicate protection, and XP updates work on fallback quiz
  await test("07. Fallback quiz submission, scoring & XP updates", async () => {
    const before = await req("/api/progress/summary", { token: tokenA });
    const xpBefore = before.json.total_xp;
    const detail = await req(`/api/quizzes/${fbQuiz429Id}`, { token: tokenA });
    assert.equal(detail.status, 200);
    assert.equal(detail.json.is_fallback, true);
    const answers = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 0 };
    const sub1 = await req(`/api/quizzes/${fbQuiz429Id}/submit`, {
      method: "POST",
      token: tokenA,
      body: { answers, submission_key: detail.json.submission_key },
    });
    assert.equal(sub1.status, 201, sub1.text);
    assert.equal(sub1.json.total_questions, 5);
    assert.ok(sub1.json.xp_awarded > 0);
    const sub2 = await req(`/api/quizzes/${fbQuiz429Id}/submit`, {
      method: "POST",
      token: tokenA,
      body: { answers, submission_key: detail.json.submission_key },
    });
    assert.equal(sub2.json.duplicate, true);
    assert.equal(sub2.json.xp_awarded, 0);
    const after = await req("/api/progress/summary", { token: tokenA });
    assert.equal(after.json.total_xp, xpBefore + sub1.json.xp_awarded);
    return `score=${sub1.json.score}/5, xp_awarded=${sub1.json.xp_awarded}`;
  });

  // 8. Quest task toggling, completion bonus XP & progress persistence
  await test("08. Fallback quest completion & XP persistence", async () => {
    const qDetail = await req(`/api/quests/${fbQuest429Id}`, { token: tokenA });
    assert.equal(qDetail.status, 200);
    assert.equal(qDetail.json.is_fallback, true);
    const firstTask = qDetail.json.tasks[0];
    const tPatch = await req(`/api/quests/${fbQuest429Id}/tasks/${firstTask.id}`, {
      method: "PATCH",
      token: tokenA,
      body: { is_completed: true },
    });
    assert.equal(tPatch.status, 200);
    assert.equal(tPatch.json.tasks_completed, 1);
    assert.ok(tPatch.json.xp_awarded > 0);

    const complete = await req(`/api/quests/${fbQuest429Id}/complete`, {
      method: "POST",
      token: tokenA,
    });
    assert.equal(complete.status, 200);
    assert.equal(complete.json.status, "completed");
    assert.equal(complete.json.progress_pct, 100);
    assert.ok(complete.json.xp_awarded > 0);
    return `completed=${complete.json.tasks_completed}/${complete.json.tasks_total}, final_xp_delta=${complete.json.xp_awarded}`;
  });

  // 9. Refresh persistence & cross-user isolation
  await test("09. Refresh persistence & cross-user isolation", async () => {
    const qList = await req("/api/quizzes", { token: tokenA });
    const savedFbQuiz = qList.json.items.find((x) => x.id === fbQuiz429Id);
    assert.ok(savedFbQuiz);
    assert.equal(savedFbQuiz.is_fallback, true);
    assert.equal(savedFbQuiz.attempts_count, 1);

    const questList = await req("/api/quests", { token: tokenA });
    const savedFbQuest = questList.json.items.find((x) => x.id === fbQuest429Id);
    assert.ok(savedFbQuest);
    assert.equal(savedFbQuest.is_fallback, true);
    assert.equal(savedFbQuest.status, "completed");

    // Cross-user isolation: User B cannot read User A's fallback quiz or quest
    const bQuiz = await req(`/api/quizzes/${fbQuiz429Id}`, { token: tokenB });
    const bQuest = await req(`/api/quests/${fbQuest429Id}`, { token: tokenB });
    assert.equal(bQuiz.status, 404);
    assert.equal(bQuest.status, 404);
    return `quizAttempts=1, questStatus=completed, userB=404/404`;
  });

  // 10. Simultaneous duplicate requests deduplicate into 1 Gemini call
  await test("10. Simultaneous duplicate AI requests deduplicate into 1 Gemini call", async () => {
    resetAiGuardStateForTest();
    let calls = 0;
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          calls += 1;
          await new Promise((r) => setTimeout(r, 80));
          return makeMockQuizResponse("Graphs");
        },
      },
    }));
    const params = { subject: "Computer Science", topic: "Graphs", difficulty: "intermediate", count: 3 };
    const [res1, res2, res3] = await Promise.all([
      generateQuizQuestions(params),
      generateQuizQuestions(params),
      generateQuizQuestions(params),
    ]);
    assert.equal(calls, 1, `expected 1 deduplicated Gemini call, got ${calls}`);
    assert.equal(res1.title, "Graphs AI Quiz");
    assert.equal(res2.title, "Graphs AI Quiz");
    assert.equal(res3.title, "Graphs AI Quiz");
    return `concurrent_reqs=3, actual_gemini_calls=${calls}`;
  });

  // Extra check: arbitrary unseen topic generates non-duplicate 4-option MCQs
  await test("11. Arbitrary custom topic fallback (10 unique 4-option MCQs)", async () => {
    resetAiGuardStateForTest();
    setAiClientFactoryForTest(() => ({
      interactions: {
        create: async () => {
          const err = new Error("quota exceeded");
          err.status = 429;
          throw err;
        },
      },
    }));
    const r = await req("/api/quizzes/generate", {
      method: "POST",
      token: tokenA,
      body: { subject: "Architecture", topic: "Gothic Vault Buttresses", difficulty: "intermediate", count: 10 },
    });
    assert.equal(r.status, 201, r.text);
    assertValidFallbackQuiz(r.json, 10);
    return `questions=${r.json.questions.length}, all unique & 4 options`;
  });

  console.log(`\nAI Fallback Evaluation Summary: ${passed} passed, ${failed} failed (of ${passed + failed} scenarios)`);
  if (failed > 0) process.exitCode = 1;
} finally {
  setAiClientFactoryForTest(null);
  resetAiGuardStateForTest();
  await new Promise((resolve) => server.close(resolve));
  db.close();
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
