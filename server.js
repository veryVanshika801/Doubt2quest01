import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import {
  checkDbConnection,
  db,
  DB_BACKEND,
  DB_LABEL,
  initDatabase,
  USE_DISK_PDF_STORAGE,
} from "./server/db.js";
import { getAiStatus, isAiConfigured } from "./server/ai.js";
import { config } from "./server/store.js";
import { authRouter } from "./server/auth.js";
import { doubtsRouter } from "./server/doubts.js";
import { questsRouter } from "./server/quests.js";
import { quizzesRouter } from "./server/quizzes.js";
import { flashcardsRouter } from "./server/flashcards.js";
import { progressRouter } from "./server/progress.js";
import { pdfRouter } from "./server/pdf.js";
import { plannerRouter } from "./server/planner.js";
import { syllabusRouter } from "./server/syllabus.js";
import { dailyQuestRouter } from "./server/daily-quest.js";
import { confidenceRouter } from "./server/confidence.js";
import { searchRouter } from "./server/search.js";
import { notificationsRouter } from "./server/notifications.js";
import { helpRouter } from "./server/help.js";
import { memoryRouter } from "./server/memory.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type"],
  })
);

app.use(express.json({ limit: "1mb" }));

// Rate limiting on sensitive authentication & AI/upload routes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { detail: "Too many authentication attempts. Please try again shortly." },
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 25,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { detail: "Too many AI requests. Please wait a minute and try again." },
});

// System & health endpoints
app.get("/api", (_req, res) => {
  res.json({
    name: config.appName,
    version: config.appVersion,
    health: "/api/health",
    ai_configured: isAiConfigured(),
  });
});

app.get("/api/health", async (_req, res) => {
  const dbOk = await checkDbConnection();
  const aiStatus = getAiStatus();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? "ok" : "degraded",
    service: config.appName,
    version: config.appVersion,
    environment: config.appEnv,
    database: dbOk
      ? DB_BACKEND === "turso"
        ? "turso_connected"
        : "sqlite_connected"
      : "unreachable",
    database_backend: DB_BACKEND,
    database_file: DB_LABEL,
    pdf_storage: USE_DISK_PDF_STORAGE ? "local_disk" : "database_text_only",
    ai_configured: aiStatus.configured,
    ai_model: aiStatus.model,
    ai_available: aiStatus.available,
    ai_cooldown_active: aiStatus.cooldown_active,
    ai_retry_after_seconds: aiStatus.retry_after_seconds,
    demo_login_enabled: !config.isProduction,
  });
});

// Safe Coding Playground metadata endpoint (zero server-side code execution)
const PLAYGROUND_PROBLEMS = [
  {
    id: 1,
    title: "Find Maximum Element in an Array",
    subject: "Data Structures and Algorithms",
    topic: "Arrays",
    difficulty: "Beginner",
    desc: "Given an integer array nums, return the largest value without using built-in max helpers.",
    io: "Input: [4, 1, 9, 2, 7]  |  Expected Output: 9",
    test_cases: [
      { input: "[4, 1, 9, 2, 7]", expected: "9" },
      { input: "[-5, -2, -10]", expected: "-2" },
      { input: "[42]", expected: "42" },
    ],
    hint: "Initialize maxVal = nums[0] (not 0, so negative arrays work!), then update whenever nums[i] > maxVal.",
    templates: {
      java: "public class Main {\n  public static int findMax(int[] nums) {\n    int maxVal = nums[0];\n    for (int i = 1; i < nums.length; i++) {\n      if (nums[i] > maxVal) maxVal = nums[i];\n    }\n    return maxVal;\n  }\n  public static void main(String[] args) {\n    System.out.println(findMax(new int[]{4, 1, 9, 2, 7}));\n  }\n}",
      python: "def find_max(nums):\n    max_val = nums[0]\n    for x in nums[1:]:\n        if x > max_val:\n            max_val = x\n    return max_val\n\nprint(find_max([4, 1, 9, 2, 7]))",
      javascript: "function findMax(nums) {\n  let maxVal = nums[0];\n  for (let i = 1; i < nums.length; i++) {\n    if (nums[i] > maxVal) maxVal = nums[i];\n  }\n  return maxVal;\n}\nconsole.log(findMax([4, 1, 9, 2, 7]));",
      cpp: "int findMax(const std::vector<int>& nums) {\n  int maxVal = nums[0];\n  for (int x : nums) if (x > maxVal) maxVal = x;\n  return maxVal;\n}",
    },
  },
  {
    id: 2,
    title: "Binary Search in a Sorted Array",
    subject: "Data Structures and Algorithms",
    topic: "Searching",
    difficulty: "Beginner",
    desc: "Return the index of target in a sorted ascending array, or -1 if it is not present. Target O(log n) time.",
    io: "Input: [2, 5, 8, 12, 16, 23], target = 12  |  Expected Output: 3",
    test_cases: [
      { input: "[2, 5, 8, 12, 16, 23], 12", expected: "3" },
      { input: "[2, 5, 8, 12, 16, 23], 7", expected: "-1" },
      { input: "[10], 10", expected: "0" },
    ],
    hint: "Compute mid = low + (high - low) / 2 to avoid integer overflow in Java/C++.",
    templates: {
      java: "public class Main {\n  public static int binarySearch(int[] arr, int target) {\n    int low = 0, high = arr.length - 1;\n    while (low <= high) {\n      int mid = low + (high - low) / 2;\n      if (arr[mid] == target) return mid;\n      if (arr[mid] < target) low = mid + 1;\n      else high = mid - 1;\n    }\n    return -1;\n  }\n  public static void main(String[] args) {\n    System.out.println(binarySearch(new int[]{2, 5, 8, 12, 16, 23}, 12));\n  }\n}",
      python: "def binary_search(arr, target):\n    low, high = 0, len(arr) - 1\n    while low <= high:\n        mid = low + (high - low) // 2\n        if arr[mid] == target: return mid\n        if arr[mid] < target: low = mid + 1\n        else: high = mid - 1\n    return -1",
      javascript: "function binarySearch(arr, target) {\n  let low = 0, high = arr.length - 1;\n  while (low <= high) {\n    const mid = low + Math.floor((high - low) / 2);\n    if (arr[mid] === target) return mid;\n    if (arr[mid] < target) low = mid + 1;\n    else high = mid - 1;\n  }\n  return -1;\n}",
      cpp: "int binarySearch(const std::vector<int>& arr, int target) {\n  int low = 0, high = (int)arr.size() - 1;\n  while (low <= high) {\n    int mid = low + (high - low) / 2;\n    if (arr[mid] == target) return mid;\n    if (arr[mid] < target) low = mid + 1;\n    else high = mid - 1;\n  }\n  return -1;\n}",
    },
  },
  {
    id: 3,
    title: "Insertion Sort (In-Place)",
    subject: "Data Structures and Algorithms",
    topic: "Sorting",
    difficulty: "Beginner",
    desc: "Sort an array in ascending order using Insertion Sort. Notice how it reaches O(n) on already-sorted input.",
    io: "Input: [9, 3, 5, 1, 4]  |  Expected Output: [1, 3, 4, 5, 9]",
    test_cases: [
      { input: "[9, 3, 5, 1, 4]", expected: "[1, 3, 4, 5, 9]" },
      { input: "[1, 2, 3]", expected: "[1, 2, 3]" },
      { input: "[5, 4, 3, 2, 1]", expected: "[1, 2, 3, 4, 5]" },
    ],
    hint: "Treat index 0..i-1 as sorted; shift larger elements right until finding the slot for key = arr[i].",
    templates: {
      java: "import java.util.Arrays;\npublic class Main {\n  public static void insertionSort(int[] arr) {\n    for (int i = 1; i < arr.length; i++) {\n      int key = arr[i], j = i - 1;\n      while (j >= 0 && arr[j] > key) {\n        arr[j + 1] = arr[j];\n        j--;\n      }\n      arr[j + 1] = key;\n    }\n  }\n  public static void main(String[] args) {\n    int[] a = {9, 3, 5, 1, 4};\n    insertionSort(a);\n    System.out.println(Arrays.toString(a));\n  }\n}",
      python: "def insertion_sort(arr):\n    for i in range(1, len(arr)):\n        key = arr[i]\n        j = i - 1\n        while j >= 0 and arr[j] > key:\n            arr[j + 1] = arr[j]\n            j -= 1\n        arr[j + 1] = key\n    return arr",
      javascript: "function insertionSort(arr) {\n  for (let i = 1; i < arr.length; i++) {\n    const key = arr[i];\n    let j = i - 1;\n    while (j >= 0 && arr[j] > key) { arr[j + 1] = arr[j]; j--; }\n    arr[j + 1] = key;\n  }\n  return arr;\n}",
      cpp: "void insertionSort(std::vector<int>& arr) {\n  for (size_t i = 1; i < arr.size(); i++) {\n    int key = arr[i], j = (int)i - 1;\n    while (j >= 0 && arr[j] > key) { arr[j + 1] = arr[j]; j--; }\n    arr[j + 1] = key;\n  }\n}",
    },
  },
  {
    id: 4,
    title: "Reverse a Singly Linked List",
    subject: "Data Structures and Algorithms",
    topic: "Linked Lists",
    difficulty: "Intermediate",
    desc: "Reverse the direction of next pointers in a singly linked list iteratively in O(n) time and O(1) extra space.",
    io: "Input: 1 -> 2 -> 3 -> null  |  Expected Output: 3 -> 2 -> 1 -> null",
    test_cases: [
      { input: "1 -> 2 -> 3", expected: "3 -> 2 -> 1" },
      { input: "5", expected: "5" },
      { input: "null", expected: "null" },
    ],
    hint: "Keep three pointers: prev (null), curr (head), and next. Save next before redirecting curr.next = prev.",
    templates: {
      java: "class ListNode {\n  int val; ListNode next;\n  ListNode(int v) { val = v; }\n}\npublic class Main {\n  public static ListNode reverse(ListNode head) {\n    ListNode prev = null, curr = head;\n    while (curr != null) {\n      ListNode next = curr.next;\n      curr.next = prev;\n      prev = curr;\n      curr = next;\n    }\n    return prev;\n  }\n}",
      python: "def reverse_list(head):\n    prev, curr = None, head\n    while curr:\n        nxt = curr.next\n        curr.next = prev\n        prev = curr\n        curr = nxt\n    return prev",
      javascript: "function reverseList(head) {\n  let prev = null, curr = head;\n  while (curr) {\n    const next = curr.next;\n    curr.next = prev;\n    prev = curr;\n    curr = next;\n  }\n  return prev;\n}",
      cpp: "ListNode* reverseList(ListNode* head) {\n  ListNode* prev = nullptr; ListNode* curr = head;\n  while (curr) {\n    ListNode* next = curr->next;\n    curr->next = prev;\n    prev = curr;\n    curr = next;\n  }\n  return prev;\n}",
    },
  },
  {
    id: 5,
    title: "Sum of Natural Numbers (Recursion)",
    subject: "Data Structures and Algorithms",
    topic: "Recursion",
    difficulty: "Beginner",
    desc: "Write a recursive function that returns 1 + 2 + ... + n for a positive integer n.",
    io: "Input: n = 5  |  Expected Output: 15",
    test_cases: [
      { input: "n = 1", expected: "1" },
      { input: "n = 5", expected: "15" },
      { input: "n = 10", expected: "55" },
    ],
    hint: "Base case: when n <= 1 return n. Recursive case: return n + sumN(n - 1). Trace the call stack unwinding!",
    templates: {
      java: "public class Main {\n  public static int sumN(int n) {\n    if (n <= 1) return n;\n    return n + sumN(n - 1);\n  }\n  public static void main(String[] args) {\n    System.out.println(sumN(5));\n  }\n}",
      python: "def sum_n(n):\n    if n <= 1:\n        return n\n    return n + sum_n(n - 1)\n\nprint(sum_n(5))",
      javascript: "function sumN(n) {\n  if (n <= 1) return n;\n  return n + sumN(n - 1);\n}\nconsole.log(sumN(5));",
      cpp: "int sumN(int n) {\n  if (n <= 1) return n;\n  return n + sumN(n - 1);\n}",
    },
  },
];

app.get("/api/playground/problems", (_req, res) => {
  res.json({
    execution_enabled: false,
    mode: "safe_practice_no_execution",
    note: "Arbitrary user code is never executed on this server. Use the structured checklist, Java/Python/JS/C++ templates, and sample test cases to trace your solution.",
    problems: PLAYGROUND_PROBLEMS,
  });
});

// Phase 6 & Phase 7 API Routers (zero 501 stubs remaining)
app.use("/api/auth", authLimiter, authRouter);
app.use("/api/doubts", aiLimiter, doubtsRouter);
app.use("/api/quests/generate", aiLimiter);
app.use("/api/quests", questsRouter);
app.use("/api/quizzes/generate", aiLimiter);
app.use("/api/quizzes", quizzesRouter);
app.use("/api/flashcards/generate", aiLimiter);
app.use("/api/flashcards", flashcardsRouter);
app.use("/api/progress", progressRouter);
app.use("/api/pdf", aiLimiter, pdfRouter);
app.use("/api/planner", plannerRouter);
app.use("/api/syllabus/recommendations", aiLimiter);
app.use("/api/syllabus", syllabusRouter);
app.use("/api/daily-quest/today", aiLimiter);
app.use("/api/daily-quest", dailyQuestRouter);
app.use("/api/confidence", confidenceRouter);
app.use("/api/search", searchRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/help", helpRouter);
app.use("/api/memory", memoryRouter);

// Explicit static asset directories (never expose server/, data/, uploads/, dotfiles, or package.json)
app.use("/assets", express.static(path.join(__dirname, "assets")));
app.use("/css", express.static(path.join(__dirname, "css")));
app.use("/js", express.static(path.join(__dirname, "js")));
app.use("/pages", express.static(path.join(__dirname, "pages")));

// Root HTML pages
app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});
app.get("/index.html", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});
app.get("/login.html", (_req, res) => {
  res.sendFile(path.join(__dirname, "login.html"));
});
app.get("/signup.html", (_req, res) => {
  res.sendFile(path.join(__dirname, "signup.html"));
});

// 404 handler for unknown API routes
app.use("/api", (_req, res) => {
  res.status(404).json({ detail: "API route not found." });
});

// Safe error handler middleware (prevents leaking stack traces or DB internals)
app.use((err, _req, res, _next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ detail: "Invalid JSON request body." });
  }
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ detail: "Request payload exceeds the 1 MB limit." });
  }
  console.error("[DOUBT2QUEST] Unhandled error:", err?.name || "Error");
  return res.status(500).json({ detail: "An unexpected server error occurred. Please try again." });
});

await initDatabase();

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(
    `DOUBT2QUEST v${config.appVersion} running at http://0.0.0.0:${config.port} (${config.appEnv}, DB: ${DB_BACKEND}/${DB_LABEL}, PDF: ${USE_DISK_PDF_STORAGE ? "local_disk" : "database_text_only"}, AI: ${isAiConfigured() ? "configured" : "key_missing"})`
  );
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    console.error(
      `[DOUBT2QUEST] Port ${config.port} is already in use. Set PORT=3000 (or another free port) and restart.`
    );
  } else {
    console.error("[DOUBT2QUEST] Server failed to start:", err?.message || err);
  }
  try {
    db.close();
  } catch {
    // ignore close error
  }
  process.exit(1);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[DOUBT2QUEST] Received ${signal}, shutting down cleanly...`);
  const forceTimer = setTimeout(() => process.exit(0), 3000);
  forceTimer.unref();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close error
    }
    clearTimeout(forceTimer);
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
