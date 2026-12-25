/* DOUBT2QUEST — Independent Syllabus-Driven Learning Engine
 * Pure zero-network academic engine providing:
 *  - Dynamic academic route construction from student profile + syllabus catalog
 *  - Structured topic intelligence (objectives, prerequisites, concepts, misconceptions)
 *  - Verified offline question banks (CS, Physics, Math, Chemistry, Biology, Economics)
 *  - Independently computed numerical & code-tracing questions
 *  - Memory-aware quiz & quest generation with honest provenance labels
 *  - Honest mastery-status computation from real assessments and progress
 */

import crypto from "node:crypto";
import { getTrackDefinition } from "./syllabus-catalog.js";

export const FALLBACK_NOTICE =
  "AI is temporarily unavailable. Your syllabus-based practice is ready.";

export const PRACTICE_MODE_NOTICE =
  "Practice Mode — Generated from your selected syllabus and learning objectives.";

export const AI_RECOVERED_NOTICE = "AI generation is available again.";

export const PRACTICE_QUEST_SUFFIX = "— Practice Quest";

export const PROVENANCE = {
  GEMINI: "gemini",
  SYLLABUS_BANK: "syllabus_bank",
  TOPIC_TEMPLATE: "topic_template",
  CONTENT_PRACTICE: "content_based_practice",
};

export function classifyFallbackReason(err) {
  if (!err) return "upstream_error";
  if (err.name === "AIRateLimitError" || err.statusCode === 429) {
    return err.quotaExhausted ? "quota_exhausted" : "rate_limit";
  }
  if (err.name === "AIServiceUnavailableError") return "service_unavailable";
  if (err.name === "AIConfigurationError") return "not_configured";
  if (err.name === "AITimeoutError" || err.statusCode === 504) return "timeout";
  if (err.statusCode === 503) return "service_unavailable";
  return "upstream_error";
}

function normalizeStr(value, fallback = "") {
  return String(value || "").trim() || fallback;
}

function hashSeed(input) {
  let h = 2166136261;
  const s = String(input || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeQuestionId(prefix, text) {
  const digest = crypto.createHash("sha1").update(`${prefix}:${text}`).digest("hex").slice(0, 10);
  return `q_${digest}`;
}

function uniqueCleanOptions(options, desiredCount = 4) {
  const unique = [];
  const seen = new Set();
  for (const raw of options) {
    const clean = String(raw ?? "").trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(clean);
    }
  }
  if (desiredCount === 2) {
    return unique.length >= 2 ? unique.slice(0, 2) : ["True", "False"];
  }
  const fillers = [
    "None of the listed relationships apply here",
    "It remains completely independent of the inputs",
    "It only holds when all parameters equal zero",
    "It reverses direction without changing magnitude",
  ];
  for (const filler of fillers) {
    if (unique.length >= desiredCount) break;
    if (!seen.has(filler.toLowerCase())) {
      seen.add(filler.toLowerCase());
      unique.push(filler);
    }
  }
  return unique.slice(0, desiredCount);
}

function rotateOptions(options, answerIndex, shift, desiredCount = 4) {
  const trimmed = uniqueCleanOptions(options, desiredCount);
  const len = trimmed.length;
  const safeAnswer = Math.max(0, Math.min(len - 1, answerIndex));
  if (desiredCount === 2) {
    return { options: trimmed, correct_index: safeAnswer };
  }
  const offset = Math.abs(shift) % len;
  const rotated = trimmed.map((_, i) => trimmed[(i + offset) % len]);
  const newAnswer = (safeAnswer - offset + len) % len;
  return { options: rotated, correct_index: newAnswer };
}

function formatQuestion(raw, { shift, subject, topic, chapter, difficulty, defaultProvenance }) {
  const qType = raw.type || "mcq";
  const provenance = raw.provenance || defaultProvenance || PROVENANCE.SYLLABUS_BANK;
  const qText = String(raw.q || raw.question || "").trim();

  if (qType === "tf") {
    const opts = ["True", "False"];
    const ansIdx = Number(raw.answer ?? raw.correct_index) === 1 ? 1 : 0;
    return {
      id: makeQuestionId(`${subject}|${topic}|tf`, qText),
      type: "tf",
      question: qText,
      options: opts,
      correct_index: ansIdx,
      explanation: String(raw.exp || raw.explanation || "").trim(),
      difficulty: raw.difficulty || difficulty,
      topic,
      chapter: chapter || "",
      provenance,
    };
  }

  if (qType === "multi_select" && Array.isArray(raw.answerIndices) && raw.answerIndices.length > 0) {
    const cleanedOpts = uniqueCleanOptions(raw.options, 4);
    const len = cleanedOpts.length;
    const offset = Math.abs(shift) % len;
    const rotated = cleanedOpts.map((_, i) => cleanedOpts[(i + offset) % len]);
    const validOrig = new Set(
      raw.answerIndices.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < len)
    );
    const mapped = [];
    for (let i = 0; i < len; i += 1) {
      const origIdx = (i + offset) % len;
      if (validOrig.has(origIdx)) mapped.push(i);
    }
    const correctIndices = mapped.length ? mapped.sort((a, b) => a - b) : [0];
    return {
      id: makeQuestionId(`${subject}|${topic}|ms`, qText),
      type: "multi_select",
      question: qText,
      options: rotated,
      correct_index: correctIndices[0],
      correct_indices: correctIndices,
      explanation: String(raw.exp || raw.explanation || "").trim(),
      difficulty: raw.difficulty || difficulty,
      topic,
      chapter: chapter || "",
      provenance,
    };
  }

  const { options, correct_index } = rotateOptions(
    raw.options || [],
    Number(raw.answer ?? raw.correct_index ?? 0),
    shift,
    4
  );

  return {
    id: makeQuestionId(`${subject}|${topic}|${qType}`, qText),
    type: qType,
    question: qText,
    options,
    correct_index,
    explanation: String(raw.exp || raw.explanation || "").trim(),
    difficulty: raw.difficulty || difficulty,
    topic,
    chapter: chapter || "",
    provenance,
  };
}

// ============================================================
// 1. Dynamic Academic Route Builder
// ============================================================

export function buildLearningRoute({ user = {}, subjects = [] } = {}) {
  const meta = user.academic_meta && typeof user.academic_meta === "object" ? user.academic_meta : {};
  const activeTrack = String(user.active_track || "custom").toLowerCase();
  const trackDef = getTrackDefinition(activeTrack);

  let category = meta.category || trackDef?.category || "custom";
  if (!["school", "college", "exam", "custom"].includes(category)) {
    category = "custom";
  }

  const levelLabel =
    category === "school"
      ? [meta.class_level, meta.stream].filter(Boolean).join(" · ") || trackDef?.short_name || "School Track"
      : category === "college"
        ? [meta.course_branch, meta.year || meta.class_or_semester].filter(Boolean).join(" · ") ||
          trackDef?.short_name ||
          "College Track"
        : category === "exam"
          ? meta.exam || meta.exam_goal || trackDef?.short_name || "Exam Prep"
          : trackDef?.short_name || "Custom Syllabus";

  const scopedSubjects =
    activeTrack !== "custom"
      ? subjects.filter((s) => (s.track_code || "custom") === activeTrack)
      : subjects;
  const activeSubjects = scopedSubjects.length > 0 ? scopedSubjects : subjects;

  const subjectRoutes = activeSubjects.map((s) => {
    const topics = Array.isArray(s.topics) ? s.topics : [];
    const nextTopic =
      topics.find((t) => t.mastery_status === "needs_revision") ||
      topics.find((t) => t.status === "in_progress") ||
      topics.find((t) => t.status !== "completed") ||
      topics[0] ||
      null;
    const masteredCount = topics.filter((t) => t.mastery_status === "mastered").length;
    const revisionCount = topics.filter((t) => t.mastery_status === "needs_revision").length;
    return {
      subject_id: s.id,
      subject: s.name,
      chapter_count: new Set(topics.map((t) => t.chapter || "General")).size,
      total_topics: topics.length,
      completed_topics: s.completed_topics || topics.filter((t) => t.status === "completed").length,
      mastered_topics: masteredCount,
      needs_revision_topics: revisionCount,
      next_topic: nextTopic
        ? {
            title: nextTopic.title,
            chapter: nextTopic.chapter || "General",
            status: nextTopic.status,
            mastery_status: nextTopic.mastery_status || nextTopic.status,
            recommended_action:
              nextTopic.mastery_status === "needs_revision"
                ? "revision_quiz"
                : nextTopic.status === "in_progress"
                  ? "practice_quiz"
                  : "learn_quest",
          }
        : null,
    };
  });

  return {
    category,
    track_code: activeTrack,
    track_name: trackDef?.name || "Custom Syllabus Track",
    level_label: levelLabel,
    exam_goal: meta.exam_goal || "",
    study_minutes_per_day: Number(meta.study_minutes_per_day || 40),
    stages: [
      { key: "profile", label: "Profile & Track", value: `${category} · ${levelLabel}` },
      { key: "subjects", label: "Subjects", value: `${activeSubjects.length} active` },
      {
        key: "topics",
        label: "Topics Tracked",
        value: `${activeSubjects.reduce((sum, s) => sum + (s.total_topics || (s.topics || []).length), 0)} topics`,
      },
      { key: "practice", label: "Practice & Assessment", value: "Quizzes, Quests & Flashcards" },
      { key: "revision", label: "Revision & Mastery", value: "Verified by scores & memory" },
    ],
    subjects: subjectRoutes,
  };
}

// ============================================================
// 2. Honest Mastery Status Calculator
// ============================================================

export function computeMasteryStatus({
  status = "pending",
  quizAvg = null,
  quizAttempts = 0,
  confidenceLevel = null,
  difficultFlashcards = 0,
  hasRevision = false,
  mistakeStatus = null,
} = {}) {
  const attempts = Number(quizAttempts || 0);
  const avg = quizAvg === null || quizAvg === undefined ? null : Number(quizAvg);
  const conf = confidenceLevel === null || confidenceLevel === undefined ? null : Number(confidenceLevel);
  const hardCards = Number(difficultFlashcards || 0);

  const overconfident = conf !== null && avg !== null && conf * 20 - avg >= 20;
  const needsRevision =
    mistakeStatus === "recurring_difficulty" ||
    (attempts >= 1 && avg !== null && avg < 60) ||
    hardCards > 0 ||
    (conf !== null && conf <= 2) ||
    overconfident;

  if (needsRevision) {
    return "needs_revision";
  }

  // Verified mastery requires actual assessment evidence (>= 80% avg) with no unresolved difficulty flags.
  if (
    attempts >= 1 &&
    avg !== null &&
    avg >= 80 &&
    mistakeStatus !== "recurring_difficulty" &&
    hardCards === 0 &&
    (conf === null || conf >= 3)
  ) {
    return "mastered";
  }

  if (status === "completed") {
    return "completed";
  }

  if (status === "in_progress" || attempts >= 1 || hasRevision || conf !== null) {
    return "in_progress";
  }

  return "not_started";
}

// ============================================================
// 3. Structured Topic Intelligence Registry
// ============================================================

const TOPIC_INTEL_LIST = [
  {
    id: "cs_binary_search",
    match: /binary\s*search|searching/i,
    subject: "Computer Science",
    chapter: "Searching & Sorting",
    topic: "Binary Search",
    objective: "Locate a target in a sorted collection in O(log n) time by halving the search interval each iteration.",
    prerequisites: ["Arrays & Indexing", "Basic Loop Invariants", "Logarithms"],
    key_concepts: [
      "Sorted precondition",
      "Safe midpoint formula: low + floor((high - low) / 2)",
      "Shrinking search bounds (low = mid + 1 / high = mid - 1)",
      "O(log n) worst-case time, O(1) iterative space",
    ],
    definitions: [
      "Binary Search repeatedly compares the target to the middle element of a sorted interval and discards the half that cannot contain it.",
    ],
    examples: [
      "Searching for 12 in [2, 5, 8, 12, 16, 23]: check mid=2 (8 < 12) → search [3..5] → check mid=4 (16 > 12) → check mid=3 (12 == 12).",
    ],
    common_misconceptions: [
      "Running binary search on an unsorted array (breaks the discard invariant).",
      "Using while (low < high) when checking single-element intervals carelessly, missing the target.",
      "Writing (low + high) / 2 in fixed-width integer languages where overflow can occur.",
    ],
    related_topics: ["Arrays", "Divide and Conquer", "Binary Search Trees", "Lower/Upper Bound"],
    revision_prompts: [
      "Trace low, high, and mid on an array of length 1 when the target is missing.",
      "Explain why sorting once before many queries pays off.",
    ],
  },
  {
    id: "cs_arrays",
    match: /\barrays?\b|sliding window|two pointer/i,
    subject: "Computer Science",
    chapter: "Linear Data Structures",
    topic: "Arrays",
    objective: "Store and manipulate contiguous indexed elements with O(1) random access and analyze shift costs.",
    prerequisites: ["Variables & Loops", "Memory Basics"],
    key_concepts: [
      "Contiguous memory layout",
      "0-based index addressing: base + i * elementSize",
      "O(1) read/update by index vs O(n) middle insert/delete",
      "Two-pointer & prefix-sum patterns",
    ],
    definitions: [
      "An array is a fixed- or dynamically-resized sequence of elements stored in adjacent memory locations.",
    ],
    examples: [
      "Finding the maximum in [-5, -2, -10]: initialize maxVal = arr[0] (not 0) so negative values work properly.",
    ],
    common_misconceptions: [
      "Initializing maximum/minimum trackers to 0 instead of the first element.",
      "Forgetting off-by-one bounds (valid indices are 0 to length - 1).",
      "Assuming inserting at index 0 in a dynamic array is O(1).",
    ],
    related_topics: ["Strings", "Linked Lists", "Searching", "Sorting"],
    revision_prompts: [
      "Compute the byte address of arr[7] when base=1000 and each integer takes 4 bytes.",
      "Compare array vs linked list insertion at the head.",
    ],
  },
  {
    id: "cs_sorting",
    match: /\bsort(ing)?\b|merge sort|quick sort|insertion sort|bubble sort/i,
    subject: "Computer Science",
    chapter: "Searching & Sorting",
    topic: "Sorting",
    objective: "Compare quadratic and O(n log n) sorting algorithms on time, space, stability, and best-case behavior.",
    prerequisites: ["Arrays", "Big-O Complexity", "Recursion"],
    key_concepts: [
      "Stability (equal keys retain original relative order)",
      "In-place vs auxiliary memory",
      "Merge Sort: guaranteed O(n log n), O(n) space, stable",
      "Insertion Sort: O(n) best case on nearly sorted data",
    ],
    definitions: [
      "Sorting rearranges a collection into a defined order (typically non-decreasing) to speed up search and deduplication.",
    ],
    examples: [
      "Insertion sort on [1, 2, 3, 4] checks each element once with zero shifts → O(n) time.",
    ],
    common_misconceptions: [
      "Assuming Quick Sort is always O(n log n) even in the worst case with poor pivot choice.",
      "Confusing Merge Sort's O(n) extra array space with O(1) in-place sorting.",
    ],
    related_topics: ["Binary Search", "Divide and Conquer", "Heaps"],
    revision_prompts: [
      "Name one stable O(n log n) sort and one unstable in-place sort.",
      "Why does Insertion Sort shine on nearly sorted arrays?",
    ],
  },
  {
    id: "cs_linked_list",
    match: /linked\s*list|pointer/i,
    subject: "Computer Science",
    chapter: "Linear Data Structures",
    topic: "Linked Lists",
    objective: "Manipulate node pointers safely for traversal, insertion, deletion, and in-place reversal.",
    prerequisites: ["Arrays", "Object/Reference Semantics"],
    key_concepts: [
      "Nodes holding value + next pointer",
      "O(1) head insert/delete vs O(n) random access",
      "Dummy sentinel node technique",
      "Fast/slow pointer cycle detection (Floyd's algorithm)",
    ],
    definitions: [
      "A singly linked list stores elements in non-contiguous nodes chained together by next references.",
    ],
    examples: [
      "Reversing 1→2→3: track prev, curr, next; save next before setting curr.next = prev.",
    ],
    common_misconceptions: [
      "Overwriting curr.next before saving the reference to the rest of the list.",
      "Dereferencing null when handling empty or single-node lists.",
    ],
    related_topics: ["Stacks & Queues", "Recursion", "Trees"],
    revision_prompts: [
      "Trace pointer updates for reversing a 2-node list.",
      "Why is cache locality worse than arrays?",
    ],
  },
  {
    id: "cs_stacks_queues",
    match: /\bstack\b|\bqueue\b|lifo|fifo|deque/i,
    subject: "Computer Science",
    chapter: "Linear Data Structures",
    topic: "Stacks & Queues",
    objective: "Apply LIFO stacks and FIFO queues to parsing, undo history, call frames, and breadth-first traversal.",
    prerequisites: ["Arrays", "Linked Lists"],
    key_concepts: [
      "Stack: Last-In, First-Out (push/pop/peek in O(1))",
      "Queue: First-In, First-Out (enqueue/dequeue in O(1))",
      "Circular buffer / deque optimizations",
      "Monotonic stack applications",
    ],
    definitions: [
      "A stack restricts insertions and removals to one end (top); a queue inserts at the rear and removes from the front.",
    ],
    examples: [
      "Balanced parentheses check uses a stack: push '(' and pop on ')'; valid iff stack ends empty without underflow.",
    ],
    common_misconceptions: [
      "Using array.shift() repeatedly in a tight queue loop (O(n) per dequeue).",
      "Mixing up DFS (stack) and BFS (queue).",
    ],
    related_topics: ["Recursion", "Graphs", "Trees"],
    revision_prompts: [
      "Show how two stacks can simulate a FIFO queue.",
      "List two real-world systems powered by queues.",
    ],
  },
  {
    id: "cs_recursion",
    match: /recurs|call stack|backtrack|base case/i,
    subject: "Computer Science",
    chapter: "Recursion & Backtracking",
    topic: "Recursion",
    objective: "Design terminating recursive solutions with clear base cases, state transitions, and stack complexity analysis.",
    prerequisites: ["Functions", "Stacks & Queues"],
    key_concepts: [
      "Base case guarantees termination",
      "Recursive step shrinks problem toward base case",
      "Call stack frames consume O(depth) space",
      "Memoization removes redundant overlapping calls",
    ],
    definitions: [
      "Recursion defines a solution in terms of smaller instances of the same problem.",
    ],
    examples: [
      "sumN(4) = 4 + sumN(3) = 4 + 3 + 2 + 1 = 10, unwinding 4 stack frames.",
    ],
    common_misconceptions: [
      "Omitting or making a base case unreachable (causes Stack Overflow).",
      "Confusing recursion depth space with total number of recursive calls.",
    ],
    related_topics: ["Dynamic Programming", "Trees", "Divide and Conquer"],
    revision_prompts: [
      "Trace every push and pop on the call stack for factorial(4).",
      "When does naive recursion blow up to O(2^n)?",
    ],
  },
  {
    id: "cs_trees",
    match: /\btree\b|\bbst\b|heap|trie|traversal/i,
    subject: "Computer Science",
    chapter: "Hierarchical Data Structures",
    topic: "Trees & BST",
    objective: "Traverse binary trees and analyze Binary Search Tree and heap invariants.",
    prerequisites: ["Recursion", "Stacks & Queues"],
    key_concepts: [
      "Connected acyclic graph with V vertices and V - 1 edges",
      "Inorder BST traversal produces sorted ascending order",
      "Preorder/Postorder/Level-order use cases",
      "Balanced BST O(log n) vs skewed BST O(n)",
    ],
    definitions: [
      "A binary tree assigns each node at most two children (left and right). A BST keeps left < node < right.",
    ],
    examples: [
      "Deleting nodes safely uses postorder traversal so children are freed before their parent.",
    ],
    common_misconceptions: [
      "Checking only immediate children when validating a BST (must pass min/max range bounds).",
      "Assuming every BST stays balanced automatically without rotations.",
    ],
    related_topics: ["Recursion", "Graphs", "Priority Queues"],
    revision_prompts: [
      "Compute the left and right child indices of node i=3 in a 0-indexed binary heap.",
      "Explain why sorted insertion skews a plain BST.",
    ],
  },
  {
    id: "cs_graphs",
    match: /\bgraph\b|bfs|dfs|dijkstra|topological|shortest path/i,
    subject: "Computer Science",
    chapter: "Graphs & Algorithms",
    topic: "Graphs",
    objective: "Model networks as vertices and edges and select BFS, DFS, or shortest-path algorithms appropriately.",
    prerequisites: ["Stacks & Queues", "Recursion", "Trees"],
    key_concepts: [
      "Adjacency list O(V + E) vs matrix O(V²)",
      "BFS finds shortest path in unweighted graphs",
      "DFS detects cycles & computes topological order",
      "Visited set prevents infinite loops on cycles",
    ],
    definitions: [
      "A graph G = (V, E) connects vertices V via directed or undirected edges E.",
    ],
    examples: [
      "In an unweighted social network, BFS guarantees minimum hops from source to target.",
    ],
    common_misconceptions: [
      "Using DFS to find shortest path in an unweighted graph.",
      "Forgetting a visited set when traversing cyclic graphs.",
      "Using Dijkstra's algorithm when negative edge weights exist.",
    ],
    related_topics: ["Stacks & Queues", "Trees", "Dynamic Programming"],
    revision_prompts: [
      "Contrast adjacency list vs adjacency matrix memory for sparse graphs.",
      "Why must visited be marked when enqueuing in BFS?",
    ],
  },
  {
    id: "cs_dp",
    match: /dynamic\s*program|\bdp\b|memoiz|tabulat|knapsack/i,
    subject: "Computer Science",
    chapter: "Algorithm Design",
    topic: "Dynamic Programming",
    objective: "Convert exponential recursive solutions into polynomial time using memoization or bottom-up tabulation.",
    prerequisites: ["Recursion", "Arrays"],
    key_concepts: [
      "Optimal substructure",
      "Overlapping subproblems",
      "Top-down memoization vs bottom-up tabulation",
      "State definition & recurrence relation",
    ],
    definitions: [
      "Dynamic Programming stores answers to overlapping subproblems so each unique state is solved only once.",
    ],
    examples: [
      "Fibonacci(n) drops from O(2^n) recursive calls to O(n) time with a memo array.",
    ],
    common_misconceptions: [
      "Confusing greedy algorithms with DP when local choices aren't globally optimal.",
      "Leaving base states uninitialized in a bottom-up DP table.",
    ],
    related_topics: ["Recursion", "Graphs"],
    revision_prompts: [
      "State the two properties that signal a problem fits DP.",
      "How does tabulation avoid call-stack overflow?",
    ],
  },
  {
    id: "cs_dbms",
    match: /sql|database|dbms|normaliz|acid|transaction|index/i,
    subject: "Computer Science",
    chapter: "Database Systems",
    topic: "DBMS & SQL",
    objective: "Design normalized relational schemas, write accurate SQL joins/aggregations, and protect transactional integrity.",
    prerequisites: ["Data Modeling", "Logic"],
    key_concepts: [
      "ACID transaction guarantees (Atomicity, Consistency, Isolation, Durability)",
      "WHERE (row filter) vs HAVING (group filter)",
      "Normalization (1NF/2NF/3NF) reduces redundancy",
      "Parameterized queries prevent SQL injection",
    ],
    definitions: [
      "A relational DBMS manages structured tables linked by primary and foreign keys with transactional guarantees.",
    ],
    examples: [
      "Use LEFT JOIN when retaining unmatched rows from the primary table with NULLs for missing matches.",
    ],
    common_misconceptions: [
      "Filtering aggregated counts inside WHERE instead of HAVING.",
      "Assuming indexes speed up writes (they actually add write overhead).",
    ],
    related_topics: ["Operating Systems", "Computer Networks"],
    revision_prompts: [
      "Explain each letter of ACID with a banking transfer example.",
      "When can adding an index slow down an application?",
    ],
  },
  {
    id: "cs_os",
    match: /operating\s*system|\bos\b|process|thread|deadlock|paging|cpu schedul/i,
    subject: "Computer Science",
    chapter: "Systems",
    topic: "Operating Systems",
    objective: "Understand process/thread scheduling, synchronization, deadlocks, and virtual memory paging.",
    prerequisites: ["Computer Architecture", "Queues"],
    key_concepts: [
      "Processes have isolated address spaces; threads share process memory",
      "Four Coffman conditions for deadlock",
      "Virtual memory paging & TLB hits",
      "CPU scheduling (FCFS, SJF, Round Robin)",
    ],
    definitions: [
      "An operating system arbitrates CPU, memory, and I/O resources across concurrent programs safely.",
    ],
    examples: [
      "Round Robin prevents starvation by giving every ready process a fixed time quantum.",
    ],
    common_misconceptions: [
      "Assuming threads do not need synchronization because they belong to one process.",
      "Confusing paging (fixed-size frames) with segmentation (variable logical blocks).",
    ],
    related_topics: ["DBMS & SQL", "Computer Networks"],
    revision_prompts: [
      "List the 4 conditions required for deadlock to occur.",
      "Why is a context switch faster between threads of the same process?",
    ],
  },
  {
    id: "cs_networks",
    match: /network|tcp|udp|http|dns|osi|ip address|routing/i,
    subject: "Computer Science",
    chapter: "Networking",
    topic: "Computer Networks",
    objective: "Distinguish transport protocols, HTTP request lifecycles, DNS lookup, and OSI/TCP-IP layering.",
    prerequisites: ["Operating Systems Basics"],
    key_concepts: [
      "TCP (reliable, ordered, connection-oriented) vs UDP (fast, connectionless)",
      "DNS resolves domain names to IP addresses",
      "HTTP stateless request/response + status codes",
      "TLS encrypts transport traffic",
    ],
    definitions: [
      "Computer networks exchange structured packets across layered protocols to connect distributed applications.",
    ],
    examples: [
      "Live video calls often favor UDP to avoid retransmission stalls; file downloads require TCP.",
    ],
    common_misconceptions: [
      "Thinking HTTP status 401 and 403 mean the same thing (unauthenticated vs forbidden).",
      "Assuming IP itself guarantees ordered, lossless packet delivery.",
    ],
    related_topics: ["Operating Systems", "Security"],
    revision_prompts: [
      "Trace what happens from typing a URL to receiving the first HTML byte.",
      "When is UDP preferable to TCP?",
    ],
  },
  {
    id: "phy_thermo",
    match: /thermo|entropy|heat|carnot|enthalpy|ideal gas/i,
    subject: "Physics",
    chapter: "Thermodynamics",
    topic: "Thermodynamics",
    objective: "Apply energy conservation (First Law), entropy (Second Law), and ideal gas process laws accurately.",
    prerequisites: ["Work, Energy & Power", "Algebra"],
    key_concepts: [
      "First Law: ΔU = Q - W",
      "Isothermal (ΔT=0), Adiabatic (Q=0), Isochoric (W=0)",
      "Carnot efficiency: 1 - Tc / Th (Kelvin!)",
      "Entropy increases in isolated irreversible processes",
    ],
    definitions: [
      "Thermodynamics governs energy transfer between heat, work, and internal energy in macroscopic systems.",
    ],
    examples: [
      "A Carnot engine between 600 K and 300 K has max efficiency 1 - 300/600 = 50%.",
    ],
    common_misconceptions: [
      "Plugging Celsius instead of Kelvin into the Carnot efficiency formula.",
      "Assuming adiabatic means constant temperature.",
    ],
    related_topics: ["Kinetic Theory", "Chemistry Thermodynamics"],
    revision_prompts: [
      "Compute efficiency when Th = 500 K and Tc = 350 K.",
      "Contrast isothermal and adiabatic expansion curves.",
    ],
  },
  {
    id: "phy_mechanics",
    match: /kinematic|motion|force|newton|energy|momentum|gravity|mechanic/i,
    subject: "Physics",
    chapter: "Mechanics",
    topic: "Mechanics & Motion",
    objective: "Relate force, acceleration, velocity graphs, momentum conservation, and kinetic energy quantitatively.",
    prerequisites: ["Vectors", "Basic Calculus"],
    key_concepts: [
      "Slope of v-t graph = acceleration; area = displacement",
      "Newton's Second Law: F_net = m × a",
      "Kinetic energy scales with v² (KE = ½mv²)",
      "Conservation of linear momentum when F_ext = 0",
    ],
    definitions: [
      "Classical mechanics describes how net forces change an object's motion and energy over time.",
    ],
    examples: [
      "Doubling speed at constant mass quadruples kinetic energy.",
    ],
    common_misconceptions: [
      "Confusing speed with velocity when direction changes.",
      "Believing a net force is required to maintain constant velocity.",
    ],
    related_topics: ["Thermodynamics", "Waves"],
    revision_prompts: [
      "Calculate KE for a 4 kg object moving at 5 m/s.",
      "Why does horizontal velocity remain constant in ideal projectile motion?",
    ],
  },
  {
    id: "phy_circuits",
    match: /electric|ohm|circuit|current|voltage|resistor|magnet|wave|optic/i,
    subject: "Physics",
    chapter: "Electricity & Waves",
    topic: "Electricity & Circuits",
    objective: "Solve series/parallel resistor networks and relate voltage, current, resistance, and wave equations.",
    prerequisites: ["Algebra", "Basic Energy Concepts"],
    key_concepts: [
      "Ohm's Law: V = I × R",
      "Series: identical current; Parallel: identical voltage",
      "Parallel identical resistors: R_eq = R / n",
      "Wave equation: v = f × λ",
    ],
    definitions: [
      "Electric circuits drive charge flow (current) via potential difference (voltage) across resistive elements.",
    ],
    examples: [
      "Two 10 Ω resistors in parallel yield R_eq = 5 Ω, drawing twice the current for the same voltage.",
    ],
    common_misconceptions: [
      "Adding parallel resistances directly instead of reciprocals.",
      "Assuming current gets 'used up' as it passes through a resistor.",
    ],
    related_topics: ["Magnetism", "Optics"],
    revision_prompts: [
      "Calculate current when V = 12 V and R = 4 Ω.",
      "What stays constant across parallel branches?",
    ],
  },
  {
    id: "math_calculus",
    match: /calculus|derivative|integral|limit|differentiat/i,
    subject: "Mathematics",
    chapter: "Calculus",
    topic: "Derivatives & Integrals",
    objective: "Interpret derivatives as instantaneous rates/tangent slopes and integrals as accumulated area.",
    prerequisites: ["Functions", "Algebra", "Slope"],
    key_concepts: [
      "Power rule: d/dx(x^n) = n x^(n-1)",
      "Critical points occur where f'(x) = 0 or undefined",
      "Fundamental Theorem of Calculus links derivatives and integrals",
    ],
    definitions: [
      "The derivative measures instantaneous rate of change; the definite integral accumulates quantity over an interval.",
    ],
    examples: [
      "For f(x) = 3x², f'(x) = 6x, so at x = 2 the tangent slope is 12.",
    ],
    common_misconceptions: [
      "Assuming f'(x) = 0 always guarantees a maximum or minimum (saddle/inflection points exist).",
      "Forgetting the constant of integration + C in indefinite integrals.",
    ],
    related_topics: ["Vectors & Matrices", "Physics Kinematics"],
    revision_prompts: [
      "Differentiate 4x³ at x = 2.",
      "Why is the derivative of a constant 0?",
    ],
  },
  {
    id: "math_linear_prob",
    match: /matrix|matrices|vector|determinant|probab|stat|algebra/i,
    subject: "Mathematics",
    chapter: "Linear Algebra & Probability",
    topic: "Matrices & Probability",
    objective: "Compute determinants, dot products, and independent event probabilities reliably.",
    prerequisites: ["Arithmetic", "Functions"],
    key_concepts: [
      "2×2 determinant: ad - bc (invertible iff ≠ 0)",
      "Orthogonal vectors have dot product 0",
      "Independent events: P(A ∩ B) = P(A) × P(B)",
    ],
    definitions: [
      "Linear algebra studies vector spaces and matrix transforms; probability quantifies uncertainty across sample spaces.",
    ],
    examples: [
      "det([[3, 2], [1, 4]]) = 3×4 - 2×1 = 10, so the matrix is invertible.",
    ],
    common_misconceptions: [
      "Adding probabilities of independent events for 'both occurring' instead of multiplying.",
      "Assuming matrix multiplication is commutative (AB ≠ BA in general).",
    ],
    related_topics: ["Calculus", "Machine Learning"],
    revision_prompts: [
      "Check if [[2, 4], [1, 2]] is invertible.",
      "Compute P(two heads in a row) for a fair coin.",
    ],
  },
  {
    id: "chem_core",
    match: /chem|atom|bond|acid|base|redox|equilib|ph|mole|organic/i,
    subject: "Chemistry",
    chapter: "Core Chemistry",
    topic: "Chemical Concepts & Equilibrium",
    objective: "Apply bonding rules, redox electron tracking, pH scale, and Le Chatelier's principle.",
    prerequisites: ["Atomic Structure", "Logarithms (for pH)"],
    key_concepts: [
      "Atomic number Z = proton count",
      "pH = -log10[H+]",
      "OIL RIG: Oxidation Is Loss, Reduction Is Gain",
      "Catalysts lower activation energy without shifting K",
    ],
    definitions: [
      "Chemical equilibrium occurs when forward and reverse reaction rates become equal at constant macroscopic concentrations.",
    ],
    examples: [
      "An aqueous solution with [H+] = 10^-3 M has pH = 3 (acidic).",
    ],
    common_misconceptions: [
      "Thinking a catalyst increases product yield at equilibrium.",
      "Assuming equilibrium means reaction rates drop to zero.",
    ],
    related_topics: ["Thermodynamics", "Biomolecules"],
    revision_prompts: [
      "Find the pH when [H+] = 10^-5 M.",
      "Predict equilibrium shift when reactant is added.",
    ],
  },
  {
    id: "bio_core",
    match: /bio|cell|dna|gene|mitos|meios|photosynth|enzyme|ecolog|evol/i,
    subject: "Biology",
    chapter: "Core Biology",
    topic: "Cell Biology & Genetics",
    objective: "Connect cellular structures, enzyme catalysis, DNA transcription, and mitosis vs meiosis.",
    prerequisites: ["Basic Chemistry"],
    key_concepts: [
      "Mitochondria produce ATP via cellular respiration",
      "DNA pairing: A–T, C–G",
      "Mitosis → 2 identical diploid cells; Meiosis → 4 haploid gametes",
      "Transcription: DNA → mRNA",
    ],
    definitions: [
      "The cell is the structural and functional unit of life regulated by membranes, enzymes, and genetic information.",
    ],
    examples: [
      "Enzymes accelerate reactions by lowering activation energy without being consumed.",
    ],
    common_misconceptions: [
      "Confusing transcription (DNA → mRNA) with translation (mRNA → protein).",
      "Assuming plants only photosynthesize and never respire.",
    ],
    related_topics: ["Chemistry Biomolecules", "Evolution"],
    revision_prompts: [
      "Compare chromosome count after mitosis vs meiosis.",
      "State the complementary DNA strand for ATCG.",
    ],
  },
  {
    id: "econ_core",
    match: /econ|gdp|inflat|demand|supply|market|elastic|fiscal|monetary/i,
    subject: "Economics",
    chapter: "Micro & Macroeconomics",
    topic: "Market Equilibrium & Policy",
    objective: "Analyze demand/supply shifts, elasticity effects on revenue, opportunity cost, and macro indicators.",
    prerequisites: ["Linear Graphs", "Percentages"],
    key_concepts: [
      "Equilibrium: Qd = Qs",
      "Inelastic demand (|E| < 1): higher price raises total revenue",
      "Opportunity cost = value of next best forgone alternative",
      "GDP measures final domestic market value",
    ],
    definitions: [
      "Market equilibrium is the price-quantity pair where buyer demand matches seller supply with no shortage or surplus.",
    ],
    examples: [
      "If Qd = 100 - 2P and Qs = 20 + 2P, equilibrium satisfies 100 - 2P = 20 + 2P → P = 20, Q = 60.",
    ],
    common_misconceptions: [
      "Confusing a movement along the demand curve (price change) with a shift of the curve.",
      "Counting intermediate goods separately inside GDP.",
    ],
    related_topics: ["Statistics", "Public Policy"],
    revision_prompts: [
      "Find equilibrium price if Qd = 60 - P and Qs = 2P.",
      "Explain why inelastic goods gain revenue on price hikes.",
    ],
  },
];

export function getTopicIntel({ subject = "General", topic = "Core Concepts", chapter = "", trackCode = "" } = {}) {
  const cleanSubject = normalizeStr(subject, "General");
  const cleanTopic = normalizeStr(topic, "Core Concepts");
  const tLower = cleanTopic.toLowerCase();
  const sLower = cleanSubject.toLowerCase();

  const matched =
    TOPIC_INTEL_LIST.find((entry) => entry.match.test(tLower)) ||
    TOPIC_INTEL_LIST.find((entry) => entry.subject.toLowerCase() === sLower && entry.match.test(sLower));

  if (matched) {
    return {
      id: matched.id,
      subject: cleanSubject,
      chapter: chapter || matched.chapter,
      topic: cleanTopic,
      track_code: trackCode || "custom",
      objective: matched.objective,
      prerequisites: matched.prerequisites,
      key_concepts: matched.key_concepts,
      definitions: matched.definitions,
      examples: matched.examples,
      common_misconceptions: matched.common_misconceptions,
      related_topics: matched.related_topics,
      revision_prompts: matched.revision_prompts,
      provenance: PROVENANCE.SYLLABUS_BANK,
    };
  }

  return {
    id: `tpl_${hashSeed(`${cleanSubject}|${cleanTopic}`)}`,
    subject: cleanSubject,
    chapter: chapter || "Core Unit",
    topic: cleanTopic,
    track_code: trackCode || "custom",
    objective: `Build clear conceptual understanding of ${cleanTopic} in ${cleanSubject}, verify core rules, and avoid common reasoning mistakes.`,
    prerequisites: [`Core ${cleanSubject} foundations`],
    key_concepts: [
      `Core definition and scope of ${cleanTopic}`,
      `Key rules, invariants, or formulas governing ${cleanTopic}`,
      `Boundary and edge cases where assumptions break`,
    ],
    definitions: [
      `Review your syllabus textbook definition of ${cleanTopic} and summarize it in one plain sentence.`,
    ],
    examples: [
      `Work through one concrete ${cleanSubject} example applying ${cleanTopic} step by step.`,
    ],
    common_misconceptions: [
      `Applying a rule from ${cleanTopic} without checking its preconditions first.`,
      `Confusing surface formula memorization with understanding why the step holds.`,
    ],
    related_topics: [`Foundational ${cleanSubject} concepts`, `Applied ${cleanTopic} problems`],
    revision_prompts: [
      `Explain ${cleanTopic} in 2 sentences without looking at notes.`,
      `Write down one common mistake in ${cleanTopic} and how to catch it early.`,
    ],
    provenance: PROVENANCE.TOPIC_TEMPLATE,
  };
}

// ============================================================
// 4. Verified Curated + Code-Trace + Procedural Numerical Banks
// ============================================================

const CURATED_BANKS = [
  {
    match: /binary\s*search|searching/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "Why must the input array be sorted before running Binary Search?",
        options: [
          "So comparing the midpoint reliably eliminates half the search space",
          "Because unsorted arrays cannot be indexed in memory",
          "To reduce auxiliary space usage to zero",
          "So duplicate values are automatically removed first",
        ],
        answer: 0,
        exp: "Ordering guarantees which half could possibly contain the target value.",
      },
      {
        type: "code_trace",
        q: "Code trace: arr = [2, 5, 8, 12, 16, 23], target = 16. Using low=0, high=5, mid=Math.floor((low+high)/2), what is the FIRST midpoint index checked and its value?",
        options: ["mid = 2, arr[2] = 8", "mid = 3, arr[3] = 12", "mid = 2, arr[2] = 5", "mid = 4, arr[4] = 16"],
        answer: 0,
        exp: "floor((0 + 5) / 2) = 2, and arr[2] is 8 (which is < 16, so low moves to 3).",
      },
      {
        type: "tf",
        q: "True or False: Iterative Binary Search requires O(1) extra space.",
        answer: 0,
        exp: "True — it only maintains index pointers (low, high, mid) without recursion frames.",
      },
      {
        type: "application",
        q: "Why is mid = low + Math.floor((high - low) / 2) preferred over Math.floor((low + high) / 2) in fixed-width integer languages?",
        options: [
          "It avoids signed integer overflow when low and high are very large",
          "It makes Binary Search run in O(1) time",
          "It works even when the array is unsorted",
          "It eliminates the need to update low or high",
        ],
        answer: 0,
        exp: "Computing the difference first prevents low + high from overflowing 32-bit integers.",
      },
      {
        type: "mcq",
        q: "If arr[mid] < target in an ascending sorted array, how should the search bounds update?",
        options: ["low = mid + 1", "high = mid - 1", "low = mid - 1", "high = mid + 1"],
        answer: 0,
        exp: "All indices <= mid are strictly smaller than target, so the target can only lie in [mid+1..high].",
      },
      {
        type: "conceptual",
        q: "What is the worst-case time complexity of searching a sorted array of n elements with Binary Search?",
        options: ["O(log n)", "O(n)", "O(n log n)", "O(1)"],
        answer: 0,
        exp: "Halving the remaining range each iteration finishes in at most ceil(log2(n)) comparisons.",
      },
    ],
  },
  {
    match: /recurs|call stack|backtrack|base case/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "What prevents a recursive function from causing infinite recursion?",
        options: [
          "A reachable base case that returns without recursing",
          "Declaring every local variable globally",
          "Increasing the call stack limit inside the loop",
          "Returning only floating-point values",
        ],
        answer: 0,
        exp: "Every recursive branch must make progress toward a terminating base case.",
      },
      {
        type: "code_trace",
        q: "Code trace: function f(n) { if (n <= 1) return 1; return n + f(n - 1); } What does f(4) return?",
        options: ["10", "9", "24", "4"],
        answer: 0,
        exp: "f(4) = 4 + f(3) = 4 + 3 + f(2) = 4 + 3 + 2 + f(1) = 4 + 3 + 2 + 1 = 10.",
      },
      {
        type: "mcq",
        q: "Which data structure does the runtime use to track active recursive function calls?",
        options: ["Call stack (LIFO)", "Circular queue (FIFO)", "Min-heap", "Hash table"],
        answer: 0,
        exp: "Each call pushes a stack frame and pops it on return (Last-In, First-Out).",
      },
      {
        type: "tf",
        q: "True or False: Naive recursive Fibonacci(n) without memoization runs in O(n) time.",
        answer: 1,
        exp: "False — it recomputes overlapping subproblems exponentially in O(2^n) time.",
      },
      {
        type: "application",
        q: "Which error occurs when unreturned recursive calls exceed maximum stack depth?",
        options: ["Stack overflow", "Null pointer dereference", "Arithmetic underflow", "Deadlock"],
        answer: 0,
        exp: "Each active frame occupies stack memory until the base case unwinds.",
      },
      {
        type: "conceptual",
        q: "Which optimization caches solutions of repeated recursive subproblems?",
        options: ["Memoization", "Bubble swapping", "Linear probing", "Loop unrolling"],
        answer: 0,
        exp: "Memoization stores subproblem outputs so repeated states return in O(1).",
      },
    ],
  },
  {
    match: /\btree\b|\bbst\b|heap|trie|traversal/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "Which traversal of a Binary Search Tree (BST) visits node values in sorted ascending order?",
        options: ["Inorder (Left, Root, Right)", "Preorder (Root, Left, Right)", "Postorder (Left, Right, Root)", "Level-order (BFS)"],
        answer: 0,
        exp: "Inorder visits smaller left subtrees first, then the root, then larger right subtrees.",
      },
      {
        type: "tf",
        q: "True or False: Inserting keys in strictly sorted order into an unbalanced BST produces O(n) search time.",
        answer: 0,
        exp: "True — sorted insertions create a skewed tree behaving like a linked list.",
      },
      {
        type: "application",
        q: "Which traversal order is safest for deleting/freeing every node in a tree?",
        options: ["Postorder", "Preorder", "Inorder", "Reverse preorder"],
        answer: 0,
        exp: "Postorder frees child nodes before their parent so no dangling child references remain.",
      },
      {
        type: "mcq",
        q: "In a min-heap, where is the smallest element always located?",
        options: ["At the root", "At the rightmost leaf", "At the middle index", "At the deepest left leaf"],
        answer: 0,
        exp: "Every parent in a min-heap is less than or equal to its children.",
      },
      {
        type: "conceptual",
        q: "Which traversal visits a binary tree level by level?",
        options: ["Breadth-First Search using a queue", "Depth-First Search using recursion", "Postorder using two stacks", "Inorder traversal"],
        answer: 0,
        exp: "A FIFO queue processes every node at depth d before moving to depth d + 1.",
      },
    ],
  },
  {
    match: /array|linked list|stack|queue|hash|graph|sort|algorithm|big.?o|complexity|dynamic program/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "Which data structure provides O(1) average-time lookup by key?",
        options: ["Hash table", "Singly linked list", "Binary search tree", "Unsorted array"],
        answer: 0,
        exp: "A hash function maps keys directly to buckets for constant average lookup.",
      },
      {
        type: "code_trace",
        q: "Code trace: stack = []; stack.push(2); stack.push(5); stack.pop(); stack.push(9); What is on top of the stack?",
        options: ["9", "5", "2", "Empty"],
        answer: 0,
        exp: "After pushing 2 and 5, pop() removes 5 leaving [2]. Pushing 9 places 9 on top.",
      },
      {
        type: "mcq",
        q: "Which graph traversal finds the shortest path (fewest edges) in an unweighted graph?",
        options: ["Breadth-First Search (BFS)", "Depth-First Search (DFS)", "Kruskal's algorithm", "Topological sort"],
        answer: 0,
        exp: "BFS explores vertices in non-decreasing edge distance from the source.",
      },
      {
        type: "tf",
        q: "True or False: Merge Sort guarantees O(n log n) worst-case time complexity.",
        answer: 0,
        exp: "True — it splits the array in half and merges linearly at every level regardless of input order.",
      },
      {
        type: "conceptual",
        q: "What are the two defining properties for Dynamic Programming to apply?",
        options: [
          "Optimal substructure and overlapping subproblems",
          "Sorted input and constant space",
          "Greedy choice and disjoint subproblems",
          "Fixed array size and hash collisions",
        ],
        answer: 0,
        exp: "DP caches answers to repeated subproblems whose optimal solutions compose the global answer.",
      },
      {
        type: "application",
        q: "Compared to a contiguous array, what is a key advantage of a singly linked list?",
        options: [
          "O(1) insertion or deletion at the head without shifting elements",
          "Faster random index access",
          "Better CPU cache locality",
          "Zero extra pointer memory per element",
        ],
        answer: 0,
        exp: "Updating the head pointer avoids shifting subsequent elements in memory.",
      },
    ],
  },
  {
    match: /sql|database|dbms|normaliz|index|acid|transaction/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "What does the 'A' in ACID database transactions stand for?",
        options: ["Atomicity", "Availability", "Aggregation", "Authorization"],
        answer: 0,
        exp: "Atomicity guarantees all transaction steps succeed together or roll back completely.",
      },
      {
        type: "mcq",
        q: "Which SQL clause filters grouped aggregate results after GROUP BY?",
        options: ["HAVING", "WHERE", "ORDER BY", "DISTINCT"],
        answer: 0,
        exp: "WHERE filters rows before grouping; HAVING filters aggregated groups afterward.",
      },
      {
        type: "tf",
        q: "True or False: Parameterized SQL queries protect against SQL injection by treating user input strictly as data.",
        answer: 0,
        exp: "True — bound parameters prevent untrusted strings from altering SQL syntax.",
      },
      {
        type: "application",
        q: "Which JOIN preserves every row from the left table even when no matching row exists on the right?",
        options: ["LEFT JOIN", "INNER JOIN", "CROSS JOIN", "SELF JOIN"],
        answer: 0,
        exp: "Unmatched left rows appear with NULLs for right-table columns.",
      },
      {
        type: "conceptual",
        q: "What primary issue does database normalization reduce?",
        options: [
          "Data redundancy and update anomalies",
          "Network TLS encryption cost",
          "CPU clock throttling",
          "Frontend rendering flicker",
        ],
        answer: 0,
        exp: "Normalization separates repeated attributes into related tables linked by keys.",
      },
    ],
  },
  {
    match: /operating\s*system|\bos\b|process|thread|deadlock|paging|schedul/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "Which resource difference best separates threads within the same process from separate processes?",
        options: [
          "Threads share the process's address space; separate processes are isolated",
          "Processes share local stack frames; threads never share memory",
          "Threads cannot execute on multiple CPU cores",
          "Processes never require context switching",
        ],
        answer: 0,
        exp: "Threads within a process share heap/code memory while keeping separate stacks and registers.",
      },
      {
        type: "tf",
        q: "True or False: Breaking even one of the four Coffman conditions prevents deadlock.",
        answer: 0,
        exp: "True — mutual exclusion, hold-and-wait, no preemption, and circular wait must ALL hold for deadlock.",
      },
      {
        type: "mcq",
        q: "Which CPU scheduling policy gives every ready process a fixed time quantum to prevent starvation?",
        options: ["Round Robin", "First-Come First-Served", "Shortest Job First (non-preemptive)", "LIFO Stack"],
        answer: 0,
        exp: "Time-slicing ensures responsiveness and fairness across competing runnable processes.",
      },
      {
        type: "conceptual",
        q: "What hardware cache speeds up virtual-to-physical page address translation?",
        options: ["TLB (Translation Lookaside Buffer)", "ALU", "DMA Controller", "BIOS ROM"],
        answer: 0,
        exp: "The TLB caches recent page-table mappings to avoid extra memory lookups.",
      },
    ],
  },
  {
    match: /network|tcp|udp|http|dns|osi|ip address/i,
    subject: "computer science",
    questions: [
      {
        type: "mcq",
        q: "Which transport protocol provides reliable, ordered byte-stream delivery?",
        options: ["TCP", "UDP", "ICMP", "ARP"],
        answer: 0,
        exp: "TCP uses sequence numbers, acknowledgments, and retransmissions for reliability.",
      },
      {
        type: "tf",
        q: "True or False: HTTP status 401 means forbidden after authentication, while 403 means not signed in.",
        answer: 1,
        exp: "False — 401 indicates missing/invalid authentication; 403 means authenticated but lacking permission.",
      },
      {
        type: "application",
        q: "Which protocol translates human-readable domain names like example.com into IP addresses?",
        options: ["DNS", "DHCP", "SMTP", "FTP"],
        answer: 0,
        exp: "The Domain Name System resolves hostnames to numeric IP records.",
      },
    ],
  },
  {
    match: /thermo|entropy|heat|carnot|enthalpy|ideal gas/i,
    subject: "physics",
    questions: [
      {
        type: "mcq",
        q: "What does the First Law of Thermodynamics state?",
        options: [
          "Conservation of energy: ΔU = Q - W",
          "Entropy of an isolated system always decreases",
          "Pressure is independent of temperature",
          "Absolute zero is reachable in finite steps",
        ],
        answer: 0,
        exp: "Internal energy change equals heat supplied minus work done by the system.",
      },
      {
        type: "tf",
        q: "True or False: In an adiabatic process, zero heat is exchanged with the surroundings (Q = 0).",
        answer: 0,
        exp: "True — adiabatic implies thermal isolation from heat transfer.",
      },
      {
        type: "mcq",
        q: "What is the work done by a gas during an isochoric (constant-volume) process?",
        options: ["Zero", "P × V", "nRT", "ΔU + Q"],
        answer: 0,
        exp: "Because ΔV = 0, boundary work W = ∫P dV equals 0.",
      },
      {
        type: "application",
        q: "In an isolated system undergoing an irreversible process, how does total entropy change?",
        options: ["It increases (ΔS > 0)", "It decreases (ΔS < 0)", "It equals zero", "It turns negative"],
        answer: 0,
        exp: "The Second Law requires positive entropy generation for irreversible processes.",
      },
    ],
  },
  {
    match: /kinematic|motion|force|newton|energy|momentum|gravity|mechanic/i,
    subject: "physics",
    questions: [
      {
        type: "mcq",
        q: "Which physical quantity equals the slope of a velocity–time graph?",
        options: ["Acceleration", "Displacement", "Momentum", "Kinetic energy"],
        answer: 0,
        exp: "Acceleration is dv/dt, the instantaneous slope of velocity vs time.",
      },
      {
        type: "tf",
        q: "True or False: Ignoring air resistance, the horizontal velocity component of a projectile stays constant.",
        answer: 0,
        exp: "True — gravity acts purely vertically so horizontal acceleration is zero.",
      },
      {
        type: "conceptual",
        q: "If an object's speed doubles while mass stays constant, how does its kinetic energy change?",
        options: ["It becomes 4× larger", "It doubles", "It stays the same", "It halves"],
        answer: 0,
        exp: "KE = ½mv² depends on speed squared.",
      },
      {
        type: "mcq",
        q: "When net external force on an isolated system is zero, which quantity is conserved?",
        options: ["Total linear momentum", "Acceleration", "Instantaneous power", "Frictional heat"],
        answer: 0,
        exp: "Zero external impulse means total momentum remains constant.",
      },
    ],
  },
  {
    match: /electric|ohm|circuit|current|voltage|resistor|magnet|wave|optic/i,
    subject: "physics",
    questions: [
      {
        type: "mcq",
        q: "What stays identical for every component connected in a single series loop?",
        options: ["Electric current", "Voltage drop", "Resistance", "Power dissipated"],
        answer: 0,
        exp: "A single loop gives charge only one path, so current is identical throughout.",
      },
      {
        type: "tf",
        q: "True or False: Adding a second resistor in parallel decreases total equivalent resistance.",
        answer: 0,
        exp: "True — parallel branches add alternative paths for current flow (1/Req = 1/R1 + 1/R2).",
      },
      {
        type: "mcq",
        q: "Which relation connects wave speed (v), frequency (f), and wavelength (λ)?",
        options: ["v = f × λ", "v = f / λ", "λ = v × f", "f = v × λ"],
        answer: 0,
        exp: "Speed equals wave cycles per second times length per cycle.",
      },
    ],
  },
  {
    match: /calculus|derivative|integral|limit|differentiat/i,
    subject: "mathematics",
    questions: [
      {
        type: "mcq",
        q: "Geometrically, what does the first derivative f'(x) represent at a point on a smooth curve?",
        options: ["Slope of the tangent line", "Area under the curve", "Length of the curve", "y-intercept"],
        answer: 0,
        exp: "f'(x) measures the instantaneous rate of change (tangent slope).",
      },
      {
        type: "tf",
        q: "True or False: f'(c) = 0 guarantees that x = c is always a local maximum or minimum.",
        answer: 1,
        exp: "False — stationary inflection points such as f(x) = x³ at x = 0 have f'(0) = 0 with no extremum.",
      },
      {
        type: "mcq",
        q: "Which theorem links differentiation and definite integration as inverse operations?",
        options: [
          "Fundamental Theorem of Calculus",
          "Pythagorean Theorem",
          "Central Limit Theorem",
          "Bayes' Theorem",
        ],
        answer: 0,
        exp: "It evaluates ∫_a^b f(x) dx = F(b) - F(a) where F' = f.",
      },
    ],
  },
  {
    match: /matrix|matrices|vector|determinant|probab|stat|algebra/i,
    subject: "mathematics",
    questions: [
      {
        type: "mcq",
        q: "When is a square matrix A invertible?",
        options: [
          "When its determinant is non-zero (det(A) ≠ 0)",
          "When every entry is positive",
          "When its trace equals 1",
          "Only when it is symmetric",
        ],
        answer: 0,
        exp: "A non-zero determinant guarantees full rank and a unique inverse.",
      },
      {
        type: "mcq",
        q: "What is the dot product of two perpendicular non-zero vectors?",
        options: ["0", "1", "-1", "Product of their magnitudes"],
        answer: 0,
        exp: "a · b = |a||b|cos(90°) = 0.",
      },
      {
        type: "tf",
        q: "True or False: For independent events A and B, P(A and B) = P(A) × P(B).",
        answer: 0,
        exp: "True — independence means A does not alter B's probability.",
      },
    ],
  },
  {
    match: /chem|atom|bond|acid|base|redox|equilib|ph|mole|organic/i,
    subject: "chemistry",
    questions: [
      {
        type: "mcq",
        q: "What uniquely determines the element identity of an atom?",
        options: ["Number of protons (atomic number Z)", "Number of neutrons", "Rounded atomic mass", "Valence bond count"],
        answer: 0,
        exp: "Every element is defined by its proton count.",
      },
      {
        type: "tf",
        q: "True or False: A catalyst shifts the final equilibrium constant K toward products.",
        answer: 1,
        exp: "False — catalysts speed both forward and reverse rates equally without altering K.",
      },
      {
        type: "mcq",
        q: "In a redox reaction, oxidation means:",
        options: ["Loss of electrons", "Gain of electrons", "Gain of neutrons", "Cooling of reactants"],
        answer: 0,
        exp: "OIL RIG: Oxidation Is Loss, Reduction Is Gain (of electrons).",
      },
      {
        type: "application",
        q: "According to Le Chatelier's Principle, adding more reactant to a system at equilibrium causes it to:",
        options: [
          "Shift toward products",
          "Shift toward reactants immediately",
          "Halt the reaction completely",
          "Drop pressure to zero",
        ],
        answer: 0,
        exp: "The system partially offsets added reactant by forming more product.",
      },
    ],
  },
  {
    match: /bio|cell|dna|gene|mitos|meios|photosynth|enzyme|ecolog|evol/i,
    subject: "biology",
    questions: [
      {
        type: "mcq",
        q: "Which organelle produces most cellular ATP through aerobic respiration?",
        options: ["Mitochondrion", "Ribosome", "Golgi apparatus", "Lysosome"],
        answer: 0,
        exp: "Mitochondria drive oxidative phosphorylation to synthesize ATP.",
      },
      {
        type: "mcq",
        q: "What is the main outcome of mitosis in a diploid somatic cell?",
        options: [
          "Two genetically identical diploid daughter cells",
          "Four haploid gametes",
          "One triploid cell",
          "Complete loss of chromosomes",
        ],
        answer: 0,
        exp: "Mitosis preserves chromosome count for growth and repair.",
      },
      {
        type: "tf",
        q: "True or False: Enzymes accelerate reactions by lowering the activation energy.",
        answer: 0,
        exp: "True — enzymes stabilize transition states without being consumed.",
      },
      {
        type: "mcq",
        q: "Which process synthesizes mRNA from a DNA template?",
        options: ["Transcription", "Translation", "Osmosis", "Replication"],
        answer: 0,
        exp: "RNA polymerase reads DNA to transcribe messenger RNA.",
      },
    ],
  },
  {
    match: /econ|gdp|inflat|demand|supply|market|elastic|fiscal|monetary/i,
    subject: "economics",
    questions: [
      {
        type: "mcq",
        q: "What defines market equilibrium?",
        options: [
          "Quantity demanded equals quantity supplied",
          "Price is set strictly to zero",
          "Supply permanently exceeds demand",
          "Only one buyer exists",
        ],
        answer: 0,
        exp: "At equilibrium price, there is neither surplus nor shortage.",
      },
      {
        type: "mcq",
        q: "When demand is price inelastic (|E| < 1), a small price increase typically causes total revenue to:",
        options: ["Increase", "Drop to zero", "Decrease sharply", "Eliminate all substitutes"],
        answer: 0,
        exp: "Quantity falls proportionally less than the price rises.",
      },
      {
        type: "tf",
        q: "True or False: GDP counts intermediate goods separately in addition to final goods.",
        answer: 1,
        exp: "False — GDP counts only final domestic goods and services to avoid double-counting.",
      },
      {
        type: "conceptual",
        q: "What is opportunity cost?",
        options: [
          "Value of the next best alternative forgone",
          "Total historical spending",
          "Fixed rent multiplied by tax",
          "Price printed on a receipt only",
        ],
        answer: 0,
        exp: "Opportunity cost measures what you sacrifice by selecting an option.",
      },
    ],
  },
];

// Programmatically verified numerical question builders (guaranteed mathematically exact answers).
function buildVerifiedNumericalQuestions({ subject, topic, seed }) {
  const s = String(subject || "").toLowerCase();
  const t = String(topic || "").toLowerCase();
  const pick = (arr, offset = 0) => arr[(seed + offset) % arr.length];
  const out = [];

  if (/binary\s*search|searching/i.test(t) || (s.includes("computer") && /search|array|tree|heap/.test(t))) {
    const sizes = [16, 32, 64, 128, 256];
    const n = pick(sizes);
    const steps = Math.ceil(Math.log2(n));
    out.push({
      type: "numerical",
      q: `Numerical check: What is the maximum number of halving steps (ceil(log₂(n))) needed by Binary Search on a sorted array of n = ${n} elements?`,
      options: [`${steps}`, `${steps + 2}`, `${n / 2}`, `${steps - 1}`],
      answer: 0,
      exp: `Since 2^${steps} = ${2 ** steps} >= ${n}, halving the interval takes at most ${steps} comparisons.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });

    const base = pick([1000, 2000, 4000], 1);
    const idx = pick([5, 6, 7, 9], 2);
    const elemBytes = pick([4, 8], 3);
    const addr = base + idx * elemBytes;
    out.push({
      type: "numerical",
      q: `Numerical check: A 0-indexed array of ${elemBytes}-byte elements starts at base address ${base}. What is the byte address of arr[${idx}]?`,
      options: [`${addr}`, `${base + (idx + 1) * elemBytes}`, `${base + idx + elemBytes}`, `${addr - elemBytes}`],
      answer: 0,
      exp: `address = base + index × element_size = ${base} + ${idx} × ${elemBytes} = ${addr}.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  }

  if (/\btree\b|\bbst\b|heap/i.test(t)) {
    const v = pick([7, 9, 12, 15], 1);
    const edges = v - 1;
    out.push({
      type: "numerical",
      q: `Numerical check: How many edges exist in any valid connected tree with V = ${v} vertices?`,
      options: [`${edges}`, `${v}`, `${v + 1}`, `${v * 2}`],
      answer: 0,
      exp: `Every tree on V vertices has strictly V - 1 = ${v} - 1 = ${edges} edges.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });

    const i = pick([2, 3, 4], 2);
    const left = 2 * i + 1;
    out.push({
      type: "numerical",
      q: `Numerical check: In a 0-indexed complete binary tree stored in an array, what is the LEFT child index of node i = ${i}?`,
      options: [`${left}`, `${2 * i}`, `${left + 1}`, `${i + 2}`],
      answer: 0,
      exp: `For 0-based indexing, left(i) = 2i + 1 = 2(${i}) + 1 = ${left}.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  }

  if (/thermo|carnot|heat/i.test(t)) {
    const th = pick([500, 600, 800], 1);
    const tc = th / 2 + pick([0, -50], 2);
    const effPct = Math.round((1 - tc / th) * 100);
    out.push({
      type: "numerical",
      q: `Numerical check: What is the maximum theoretical (Carnot) efficiency of a heat engine operating between Th = ${th} K and Tc = ${tc} K?`,
      options: [`${effPct}%`, `${100 - effPct}%`, `${Math.min(99, effPct + 15)}%`, `${Math.max(5, effPct - 15)}%`],
      answer: 0,
      exp: `η = 1 - (Tc / Th) = 1 - (${tc} / ${th}) = ${effPct}%.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  } else if (/electric|ohm|circuit|resistor/i.test(t)) {
    const r = pick([4, 6, 8], 1);
    const iVal = pick([2, 3, 5], 2);
    const v = iVal * r;
    out.push({
      type: "numerical",
      q: `Numerical check: According to Ohm's Law (V = I × R), what voltage appears across a ${r} Ω resistor carrying ${iVal} A of current?`,
      options: [`${v} V`, `${v + r} V`, `${Math.max(1, v - r)} V`, `${(r / iVal).toFixed(1)} V`],
      answer: 0,
      exp: `V = I × R = ${iVal} × ${r} = ${v} V.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  } else if (s.includes("physics") || /kinematic|energy|force|motion/i.test(t)) {
    const m = pick([2, 4, 6], 1);
    const v = pick([3, 4, 5], 2);
    const ke = 0.5 * m * v * v;
    out.push({
      type: "numerical",
      q: `Numerical check: What is the kinetic energy (½mv²) of a ${m} kg body moving at ${v} m/s?`,
      options: [`${ke} J`, `${m * v} J`, `${m * v * v} J`, `${ke / 2} J`],
      answer: 0,
      exp: `KE = 0.5 × ${m} × ${v}² = 0.5 × ${m} × ${v * v} = ${ke} J.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  }

  if (/calculus|derivative|differentiat/i.test(t)) {
    const a = pick([2, 3, 4], 1);
    const x = pick([2, 3], 2);
    const deriv = 2 * a * x;
    out.push({
      type: "numerical",
      q: `Numerical check: If f(x) = ${a}x², what is the exact value of f'(${x})?`,
      options: [`${deriv}`, `${a * x * x}`, `${a * x}`, `${deriv + a}`],
      answer: 0,
      exp: `By the power rule, f'(x) = ${2 * a}x, so f'(${x}) = ${2 * a} × ${x} = ${deriv}.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  } else if (/matrix|determinant|algebra/i.test(t) || s.includes("math")) {
    const a = pick([3, 4, 5], 1);
    const b = pick([1, 2], 2);
    const c = pick([1, 2], 3);
    const d = pick([3, 4], 4);
    const det = a * d - b * c;
    out.push({
      type: "numerical",
      q: `Numerical check: Compute the determinant ad − bc of the 2×2 matrix [[${a}, ${b}], [${c}, ${d}]].`,
      options: [`${det}`, `${a * d + b * c}`, `${a + d - b - c}`, `${det + 2}`],
      answer: 0,
      exp: `det = (${a} × ${d}) − (${b} × ${c}) = ${a * d} − ${b * c} = ${det}.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  }

  if (s.includes("chem") || /acid|base|\bph\b/i.test(t)) {
    const k = pick([2, 3, 4, 5], 1);
    out.push({
      type: "numerical",
      q: `Numerical check: What is the pH of a dilute strong acid solution with [H⁺] = 10⁻${k} M at 25°C?`,
      options: [`${k}`, `${14 - k}`, `${k * 2}`, `${Math.max(0, k - 1)}`],
      answer: 0,
      exp: `pH = −log₁₀(10⁻${k}) = ${k}.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  }

  if (s.includes("econ") || /demand|supply|equilib/i.test(t)) {
    const qBase = pick([60, 80, 100], 1);
    const pEq = qBase / 4; // Qd = qBase - 2P, Qs = 2P -> qBase = 4P
    out.push({
      type: "numerical",
      q: `Numerical check: Find the equilibrium price P where Qd = ${qBase} − 2P equals Qs = 2P.`,
      options: [`${pEq}`, `${pEq * 2}`, `${pEq / 2}`, `${pEq + 5}`],
      answer: 0,
      exp: `Set ${qBase} − 2P = 2P → ${qBase} = 4P → P = ${pEq}.`,
      provenance: PROVENANCE.SYLLABUS_BANK,
    });
  }

  return out;
}

function extractContextSnippets(contextText, topic) {
  const raw = String(contextText || "")
    .replace(/[{}\[\]"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (raw.length < 40) return [];
  const sentences = raw
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 180);
  const topicWords = String(topic || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 4);
  const scored = sentences.map((s) => ({
    s,
    score: topicWords.reduce((acc, w) => acc + (s.toLowerCase().includes(w) ? 1 : 0), 0),
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((x) => x.s);
}

function buildContentQuestions({ subject, topic, contextText }) {
  const snippets = extractContextSnippets(contextText, topic);
  return snippets.slice(0, 3).map((snip, idx) => ({
    type: "mcq",
    q: `From your study material on ${topic}, which statement matches this key takeaway (#${idx + 1})?`,
    options: [
      snip.length > 120 ? `${snip.slice(0, 117)}...` : snip,
      `${topic} never depends on underlying definitions or assumptions from ${subject}.`,
      `Worked examples in ${topic} always contradict the core rule regardless of conditions.`,
      `Memorizing unrelated formulas is sufficient to solve every problem in ${topic}.`,
    ],
    answer: 0,
    exp: `This aligns directly with your provided material on ${topic}.`,
    provenance: PROVENANCE.CONTENT_PRACTICE,
  }));
}

function buildTopicTemplateQuestions({ subject, topic, difficulty, intel, revisionMode }) {
  const mis = intel?.common_misconceptions?.[0] || `applying a rule of ${topic} without checking preconditions`;
  const obj = intel?.objective || `understand the core principles of ${topic}`;
  const out = [
    {
      type: "conceptual",
      q: revisionMode
        ? `Revision check: Which pitfall should you watch out for first when reviewing ${topic}?`
        : `When studying ${topic} in ${subject} (${difficulty}), what is the best first step before solving problems?`,
      options: revisionMode
        ? [
            `Avoid ${mis.toLowerCase()}`,
            `Skip checking preconditions whenever numbers look familiar`,
            `Assume edge cases never appear in assessments`,
            `Ignore the core objective: ${obj.slice(0, 70)}`,
          ]
        : [
            `Identify the core definitions, assumptions, and governing rules of ${topic}`,
            `Memorize final numerical answers without derivation`,
            `Ignore units, edge cases, and constraints`,
            `Assume ${topic} behaves identically to every unrelated chapter`,
          ],
      answer: 0,
      exp: revisionMode
        ? `Catching "${mis}" early prevents recurring mistakes in ${topic}.`
        : `Strong mastery of ${topic} starts from understanding its definitions and boundary conditions.`,
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "application",
      q: `If an answer involving ${topic} looks unexpected, which verification check is most reliable?`,
      options: [
        `Check boundary/limiting cases, units, and step-by-step logic for ${topic}`,
        `Flip the sign arbitrarily until it looks smaller`,
        `Skip checking the intermediate derivation steps`,
        `Ignore constraints stated in the prompt`,
      ],
      answer: 0,
      exp: "Limiting-case and consistency checks catch most reasoning and sign errors rapidly.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "tf",
      q: `True or False: Re-deriving missed solutions in ${topic} and explaining why distractors fail builds stronger retention than re-reading headings.`,
      answer: 0,
      exp: "True — active retrieval and error analysis produce durable conceptual mastery.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "mcq",
      q: `Which approach best tests genuine ${difficulty}-level mastery of ${topic} in ${subject}?`,
      options: [
        `Explaining ${topic} in your own words and solving an unseen variation`,
        `Re-reading the title once without attempting recall`,
        `Copying solved notes verbatim without verifying logic`,
        `Practicing only the single easiest example repeatedly`,
      ],
      answer: 0,
      exp: "Active recall and transfer to novel variations confirm true comprehension.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "fill_blank",
      q: `Complete the rule: Before choosing a method for a ${topic} problem, always verify that the method's ________ match the given constraints.`,
      options: ["preconditions / assumptions", "font size", "page number", "guesswork"],
      answer: 0,
      exp: "Matching method preconditions to the problem prevents subtle logical mistakes.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "mcq",
      q: `What distinguishes deep understanding of ${topic} from rote memorization?`,
      options: [
        `Predicting how the outcome changes when key inputs or assumptions change`,
        `Reciting one textbook line without being able to apply it`,
        `Memorizing letter positions (A/B/C/D) of past quiz answers`,
        `Solving only identical template numbers`,
      ],
      answer: 0,
      exp: "Sensitivity to changed conditions demonstrates true grasp of " + topic + ".",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "conceptual",
      q: `Why are edge cases especially valuable when practicing ${topic}?`,
      options: [
        `They expose exactly where a general rule or formula for ${topic} stops applying`,
        `They never appear on quizzes or exams`,
        `They remove the need to know the core definition`,
        `They always give the same answer as typical cases`,
      ],
      answer: 0,
      exp: `Testing extreme inputs reveals the exact validity boundaries of ${topic}.`,
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "application",
      q: `When comparing two methods for solving a ${topic} problem in ${subject}, what should guide your choice?`,
      options: [
        `Which method's preconditions match the given problem and reduces error risk`,
        `Always choosing the longest derivation possible`,
        `Picking whichever symbol looks shortest`,
        `Avoiding verification that both methods agree`,
      ],
      answer: 0,
      exp: "Matching method assumptions to problem conditions prevents subtle logical errors.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "mcq",
      q: `Which study habit reduces recurring mistakes in ${topic} over time?`,
      options: [
        `Logging the exact misconception behind each miss and re-testing after a short gap`,
        `Only practicing questions you already answer correctly`,
        `Cramming without reading explanations`,
        `Never attempting timed recall`,
      ],
      answer: 0,
      exp: "Spaced retrieval aimed at specific misconceptions builds durable mastery.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
    {
      type: "conceptual",
      q: `In a ${difficulty} problem combining ${topic} with another ${subject} concept, what connects them reliably?`,
      options: [
        `Shared variables, invariants, or logical/conservation constraints`,
        `Giving the same symbol different meanings in each step`,
        `Dropping prerequisite assumptions halfway through`,
        `Treating coupled steps as unrelated guesses`,
      ],
      answer: 0,
      exp: "Clearly defined invariants keep multi-step reasoning coherent.",
      provenance: PROVENANCE.TOPIC_TEMPLATE,
    },
  ];
  return out;
}

function findCuratedBank(subject, topic) {
  const s = String(subject || "").toLowerCase();
  const t = String(topic || "").toLowerCase();
  const exact = CURATED_BANKS.find((b) => b.match.test(t));
  if (exact) return exact;
  return CURATED_BANKS.find((b) => b.subject === s) || null;
}

// ============================================================
// 5. Public Quiz Builder (Syllabus-Driven & Memory-Aware)
// ============================================================

export function buildSyllabusQuiz({
  subject = "General",
  topic = "Core Concepts",
  chapter = "",
  difficulty = "intermediate",
  count = 5,
  contextText = "",
  trackCode = "",
  memoryProfile = null,
  revisionMode = false,
  isFallback = true,
  modeLabel = "practice_fallback",
  notice = FALLBACK_NOTICE,
  seedSalt = "",
} = {}) {
  const cleanSubject = normalizeStr(subject, "General");
  const cleanTopic = normalizeStr(topic, "Core Concepts");
  const cleanDiff = ["beginner", "intermediate", "advanced"].includes(difficulty)
    ? difficulty
    : "intermediate";
  const targetCount = Math.min(10, Math.max(3, Math.round(Number(count) || 5)));

  const mistakes = Array.isArray(memoryProfile?.mistakes) ? memoryProfile.mistakes : [];
  const matchingMistake = mistakes.find(
    (m) =>
      m.status === "recurring_difficulty" &&
      (String(m.topic || "").toLowerCase() === cleanTopic.toLowerCase() ||
        cleanTopic.toLowerCase().includes(String(m.topic || "").toLowerCase()))
  );

  const intel = getTopicIntel({
    subject: cleanSubject,
    topic: cleanTopic,
    chapter,
    trackCode,
  });

  const seed = hashSeed(`${cleanSubject}|${cleanTopic}|${cleanDiff}|${revisionMode ? "rev" : "std"}|${seedSalt}`);
  const bank = findCuratedBank(cleanSubject, cleanTopic);
  const contentQs = buildContentQuestions({ subject: cleanSubject, topic: cleanTopic, contextText });
  const numericalQs = buildVerifiedNumericalQuestions({ subject: cleanSubject, topic: cleanTopic, seed });
  const templateQs = buildTopicTemplateQuestions({
    subject: cleanSubject,
    topic: cleanTopic,
    difficulty: cleanDiff,
    intel,
    revisionMode: revisionMode || Boolean(matchingMistake),
  });

  const combined = [];

  // 1. Content-grounded questions (doubts/PDFs)
  for (const q of contentQs) combined.push(q);

  // 2. If targeting a recurring mistake / revision mode, put a misconception check first!
  if (matchingMistake || revisionMode) {
    combined.push({
      type: "conceptual",
      q: `Targeted Review (${cleanTopic}): Which common mistake most often causes errors on this topic?`,
      options: [
        intel.common_misconceptions[0] || `Ignoring boundary conditions in ${cleanTopic}`,
        `Verifying preconditions before writing the solution`,
        `Tracing small concrete examples by hand`,
        `Checking units and edge cases after solving`,
      ],
      answer: 0,
      exp: `Memory-guided focus: "${intel.common_misconceptions[0]}" — mastering this fixes recurring slips.`,
      provenance: intel.provenance,
    });
  }

  // 3. Verified procedural numerical checks (adds high-value variety!)
  for (const q of numericalQs) combined.push(q);

  // 4. Curated syllabus bank rotated deterministically
  if (bank) {
    const offset = seed % bank.questions.length;
    for (let i = 0; i < bank.questions.length; i += 1) {
      combined.push({
        ...bank.questions[(i + offset) % bank.questions.length],
        provenance: PROVENANCE.SYLLABUS_BANK,
      });
    }
  }

  // 5. Structured topic templates to guarantee enough unique questions
  for (const q of templateQs) combined.push(q);

  const deduped = [];
  const seen = new Set();
  for (let i = 0; i < combined.length && deduped.length < targetCount; i += 1) {
    const raw = combined[i];
    const key = String(raw.q || "").trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(
      formatQuestion(raw, {
        shift: seed + i * 3 + 1,
        subject: cleanSubject,
        topic: cleanTopic,
        chapter: intel.chapter,
        difficulty: cleanDiff,
        defaultProvenance: bank ? PROVENANCE.SYLLABUS_BANK : PROVENANCE.TOPIC_TEMPLATE,
      })
    );
  }

  const dominantProvenance = contentQs.length > 0 && deduped.some((q) => q.provenance === PROVENANCE.CONTENT_PRACTICE)
    ? PROVENANCE.CONTENT_PRACTICE
    : bank
      ? PROVENANCE.SYLLABUS_BANK
      : PROVENANCE.TOPIC_TEMPLATE;

  return {
    title: matchingMistake
      ? `${cleanTopic} Targeted Review Quiz`
      : revisionMode
        ? `${cleanTopic} Revision Quiz`
        : `${cleanTopic} Practice Quiz`,
    chapter: intel.chapter,
    objective: intel.objective,
    questions: deduped,
    provenance: dominantProvenance,
    is_fallback: Boolean(isFallback),
    generation_source: modeLabel,
    targeting_mistakes: Boolean(matchingMistake),
    notice,
  };
}

// ============================================================
// 6. Public Quest Builder (Syllabus-Driven & Memory-Aware)
// ============================================================

export function buildSyllabusQuest({
  subject = "General",
  topic = "Core Concepts",
  chapter = "",
  difficulty = "intermediate",
  learningGoal = "",
  studyTimeMinutes = 40,
  contextText = "",
  trackCode = "",
  memoryProfile = null,
  isFallback = true,
  modeLabel = "practice_fallback",
  notice = FALLBACK_NOTICE,
} = {}) {
  const cleanSubject = normalizeStr(subject, "General");
  const cleanTopic = normalizeStr(topic, "Core Concepts");
  const cleanDiff = ["beginner", "intermediate", "advanced"].includes(difficulty)
    ? difficulty
    : "intermediate";
  const totalMinutes = Math.min(240, Math.max(10, Math.round(Number(studyTimeMinutes) || 40)));
  const goalText = String(learningGoal || "").trim();

  const intel = getTopicIntel({ subject: cleanSubject, topic: cleanTopic, chapter, trackCode });
  const snippets = extractContextSnippets(contextText, cleanTopic);
  const mistakes = Array.isArray(memoryProfile?.mistakes) ? memoryProfile.mistakes : [];
  const recurringMistake = mistakes.find(
    (m) =>
      m.status === "recurring_difficulty" &&
      (String(m.topic || "").toLowerCase() === cleanTopic.toLowerCase() ||
        cleanTopic.toLowerCase().includes(String(m.topic || "").toLowerCase()))
  );

  const taskCount = totalMinutes >= 55 || recurringMistake ? 5 : 4;
  const baseMin = Math.max(5, Math.floor(totalMinutes / taskCount));
  let remainder = Math.max(0, totalMinutes - baseMin * taskCount);

  const alloc = () => {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    return Math.min(90, baseMin + extra);
  };

  const diffXpBoost = cleanDiff === "advanced" ? 5 : cleanDiff === "beginner" ? 0 : 2;
  const coreConcept = intel.key_concepts[0] || `core definitions of ${cleanTopic}`;
  const workedExample = intel.examples[0] || `one step-by-step ${cleanSubject} example on ${cleanTopic}`;
  const misconception = intel.common_misconceptions[0] || `missing edge cases in ${cleanTopic}`;

  const tasks = [
    {
      title: `Core Intuition: ${cleanTopic}`,
      description: snippets[0]
        ? `Review note: "${snippets[0].slice(0, 120)}". Summarize ${coreConcept} in 3 bullet points.`
        : `Prerequisite check (${intel.prerequisites.slice(0, 2).join(", ")}). Map ${coreConcept} in 3 concise bullet points.`,
      activity_type: "concept_review",
      checkpoint: `Can explain ${cleanTopic} in 2 sentences without notes.`,
      estimated_minutes: alloc(),
      xp_reward: 15 + diffXpBoost,
    },
    {
      title: `Worked Example & Invariants`,
      description: `Trace carefully: ${workedExample}`,
      activity_type: "worked_example",
      checkpoint: `Verify every intermediate step matches the governing rule.`,
      estimated_minutes: alloc(),
      xp_reward: 20 + diffXpBoost,
    },
    {
      title: `Misconception Guard`,
      description: recurringMistake
        ? `Memory focus (${recurringMistake.incorrect_count}x missed earlier): Watch out for "${misconception}". Write one counter-example that avoids this trap.`
        : `Spot the trap: "${misconception}". Explain in 1–2 sentences why it fails and how to prevent it.`,
      activity_type: "misconception_check",
      checkpoint: `Identify when the rule applies and when it breaks.`,
      estimated_minutes: alloc(),
      xp_reward: 25 + diffXpBoost,
    },
    {
      title: `Active Practice & Mastery Quiz`,
      description: goalText
        ? `Apply ${cleanTopic} toward your goal ("${goalText.slice(0, 95)}") and take a short practice quiz (aim for 80%+).`
        : `Prompt: ${intel.revision_prompts[0]} Then take a short ${cleanTopic} practice quiz aiming for 80%+.`,
      activity_type: "mastery_quiz",
      checkpoint: `Score 80%+ on a quiz to advance mastery status.`,
      estimated_minutes: alloc(),
      xp_reward: 25 + diffXpBoost,
    },
  ];

  if (taskCount >= 5) {
    tasks.push({
      title: `Reflect & Schedule Revision`,
      description: `Related link: ${intel.related_topics.slice(0, 2).join(" & ")}. Rate your confidence (1–5) and note one concept to revisit.`,
      activity_type: "reflection",
      checkpoint: `Save confidence check and pick next syllabus topic.`,
      estimated_minutes: alloc(),
      xp_reward: 20 + diffXpBoost,
    });
  }

  return {
    title: `${cleanTopic} ${PRACTICE_QUEST_SUFFIX}`,
    subject: cleanSubject,
    chapter: intel.chapter,
    topic: cleanTopic,
    objective: intel.objective,
    provenance: snippets.length > 0 ? PROVENANCE.CONTENT_PRACTICE : intel.provenance,
    tasks,
    is_fallback: Boolean(isFallback),
    generation_source: modeLabel,
    targeting_mistakes: Boolean(recurringMistake),
    notice,
  };
}

// ============================================================
// 6. Shared Hierarchy, Profile, Daily Quest & Flashcard Helpers
// ============================================================

export function makeStableTopicId({ trackCode = "custom", subject = "", chapter = "", title = "" } = {}) {
  const norm = (val) =>
    String(val || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48);
  const tCode = norm(trackCode || "custom") || "custom";
  const sPart = norm(subject) || "general";
  const cPart = norm(chapter) || "general";
  const nPart = norm(title) || "topic";
  return `${tCode}__${sPart}__${cPart}__${nPart}`;
}

export function buildAcademicProfileSummary({ user = {}, subjects = [] } = {}) {
  const meta =
    user.academic_meta && typeof user.academic_meta === "object"
      ? user.academic_meta
      : {};
  const activeTrack = String(user.active_track || "custom").toLowerCase();
  const trackDef = getTrackDefinition(activeTrack);
  const category = meta.category || trackDef?.category || "custom";
  const subjectNames = Array.isArray(subjects)
    ? subjects.map((s) => s?.name).filter(Boolean)
    : [];
  const selectedSubjects = Array.isArray(meta.selected_subjects) && meta.selected_subjects.length
    ? meta.selected_subjects
    : Array.isArray(user.preferred_subjects)
      ? user.preferred_subjects
      : [];

  return {
    category,
    active_track: activeTrack,
    track_name: trackDef?.name || "Custom / Personal Syllabus",
    track_short_name: trackDef?.short_name || "Custom Syllabus",
    verification_status: trackDef?.verification_status || "custom",
    board: meta.board || "",
    class_level: meta.class_level || "",
    stream: meta.stream || "",
    course_branch: meta.course_branch || "",
    year: meta.year || "",
    academic_year: meta.academic_year || "",
    semester: meta.semester || "",
    class_or_semester: meta.class_or_semester || "",
    university: meta.university || "",
    regulation: meta.regulation || "",
    exam: meta.exam || "",
    exam_goal: meta.exam_goal || "",
    electives: Array.isArray(meta.electives) ? meta.electives : [],
    selected_subjects: selectedSubjects,
    active_syllabus_subjects: subjectNames,
    study_minutes_per_day: Number(meta.study_minutes_per_day || 0),
    onboarding_completed: Boolean(meta.onboarding_completed),
    has_syllabus: subjectNames.length > 0,
    setup_incomplete: !meta.onboarding_completed && subjectNames.length === 0,
  };
}

export function buildChapterStructure({ subject = "", topics = [], trackCode = "custom" } = {}) {
  const chapterMap = new Map();
  for (const t of Array.isArray(topics) ? topics : []) {
    const chTitle = String(t.chapter || "General").trim() || "General";
    if (!chapterMap.has(chTitle)) {
      chapterMap.set(chTitle, {
        title: chTitle,
        subject,
        topics: [],
      });
    }
    chapterMap.get(chTitle).topics.push(t);
  }

  return Array.from(chapterMap.values()).map((ch, idx) => {
    const chTopics = ch.topics;
    const total = chTopics.length;
    const completed = chTopics.filter((t) => t.status === "completed").length;
    const inProgress = chTopics.filter((t) => t.status === "in_progress").length;
    const mastered = chTopics.filter((t) => t.mastery_status === "mastered").length;
    const needsRevision = chTopics.filter((t) => t.mastery_status === "needs_revision").length;
    const pct = total ? Math.round((completed / total) * 100) : 0;

    const lead = chTopics[0];
    const leadIntel = lead
      ? getTopicIntel({ subject, topic: lead.title, chapter: ch.title, trackCode })
      : null;

    const prereqs = Array.from(
      new Set(
        chTopics
          .flatMap((t) => {
            const info = getTopicIntel({ subject, topic: t.title, chapter: ch.title, trackCode });
            return info.prerequisites || [];
          })
          .filter(Boolean)
      )
    ).slice(0, 4);

    const keyConcepts = Array.from(
      new Set(
        chTopics
          .flatMap((t) => {
            const info = getTopicIntel({ subject, topic: t.title, chapter: ch.title, trackCode });
            return info.key_concepts || [];
          })
          .filter(Boolean)
      )
    ).slice(0, 6);

    const commonMisconceptions = Array.from(
      new Set(
        chTopics
          .flatMap((t) => {
            const info = getTopicIntel({ subject, topic: t.title, chapter: ch.title, trackCode });
            return info.common_misconceptions || [];
          })
          .filter(Boolean)
      )
    ).slice(0, 4);

    const relatedTopics = Array.from(
      new Set(
        chTopics
          .flatMap((t) => {
            const info = getTopicIntel({ subject, topic: t.title, chapter: ch.title, trackCode });
            return info.related_topics || [];
          })
          .filter(Boolean)
      )
    ).slice(0, 5);

    return {
      chapter_id: makeStableTopicId({ trackCode, subject, chapter: ch.title, title: "chapter" }),
      order: idx + 1,
      title: ch.title,
      subject,
      objective: leadIntel?.objective || `Build core understanding and practice problems in ${ch.title}.`,
      prerequisites: prereqs,
      key_concepts: keyConcepts,
      common_misconceptions: commonMisconceptions,
      related_topics: relatedTopics,
      total_topics: total,
      completed_topics: completed,
      in_progress_topics: inProgress,
      pending_topics: Math.max(0, total - completed - inProgress),
      mastered_topics: mastered,
      needs_revision_topics: needsRevision,
      completion_pct: pct,
      topics: chTopics,
    };
  });
}

export function selectNextDailyQuestTopic({
  user = {},
  enrichedTopics = [],
  recentDailyTopics = [],
  mistakes = [],
} = {}) {
  const candidates = Array.isArray(enrichedTopics) ? enrichedTopics.filter((t) => t && t.subject_name && t.title) : [];
  if (candidates.length === 0) return null;

  const activeTrack = String(user.active_track || "custom").toLowerCase();
  const trackScoped =
    activeTrack !== "custom"
      ? candidates.filter((t) => String(t.track_code || "custom").toLowerCase() === activeTrack)
      : candidates;
  const pool = trackScoped.length > 0 ? trackScoped : candidates;

  const recentSet = new Set(
    (Array.isArray(recentDailyTopics) ? recentDailyTopics : []).map((r) =>
      `${String(r.subject || "").trim().toLowerCase()}::${String(r.topic || "").trim().toLowerCase()}`
    )
  );
  const mistakeList = Array.isArray(mistakes) ? mistakes : [];
  const recurringKeySet = new Set(
    mistakeList
      .filter((m) => m.status === "recurring_difficulty")
      .map((m) => `${String(m.subject || "").trim().toLowerCase()}::${String(m.topic || "").trim().toLowerCase()}`)
  );

  const keyOf = (t) => `${String(t.subject_name).trim().toLowerCase()}::${String(t.title).trim().toLowerCase()}`;
  const isMistake = (t) => {
    const k = keyOf(t);
    if (recurringKeySet.has(k)) return true;
    const tLow = String(t.title).trim().toLowerCase();
    const sLow = String(t.subject_name).trim().toLowerCase();
    return mistakeList.some(
      (m) =>
        m.status === "recurring_difficulty" &&
        String(m.subject || "").trim().toLowerCase() === sLow &&
        (tLow.includes(String(m.topic || "").trim().toLowerCase()) ||
          String(m.topic || "").trim().toLowerCase().includes(tLow))
    );
  };

  const pickFrom = (arr, reason) => {
    if (!arr.length) return null;
    const fresh = arr.filter((t) => !recentSet.has(keyOf(t)));
    const chosen = fresh.length > 0 ? fresh[0] : arr[0];
    return {
      topic_id: chosen.id || null,
      stable_id:
        chosen.stable_id ||
        makeStableTopicId({
          trackCode: chosen.track_code || activeTrack,
          subject: chosen.subject_name,
          chapter: chosen.chapter,
          title: chosen.title,
        }),
      subject: chosen.subject_name,
      chapter: chosen.chapter || "General",
      topic: chosen.title,
      track_code: chosen.track_code || activeTrack,
      status: chosen.status || "pending",
      mastery_status: chosen.mastery_status || chosen.status || "not_started",
      selection_reason: reason,
    };
  };

  // Strict personalization priority:
  // 1. Recurring difficulty in the student's OWN syllabus
  // 2. Topics needing revision (low quiz score, hard flashcards, low confidence)
  // 3. In-progress topics
  // 4. Next pending / not-started topics
  // 5. Review a completed topic (still strictly inside student's syllabus!)
  return (
    pickFrom(pool.filter(isMistake), "recurring_mistake") ||
    pickFrom(pool.filter((t) => t.mastery_status === "needs_revision"), "needs_revision") ||
    pickFrom(pool.filter((t) => t.status === "in_progress"), "in_progress") ||
    pickFrom(pool.filter((t) => t.status !== "completed"), "next_syllabus_topic") ||
    pickFrom(pool, "syllabus_revision")
  );
}

export function buildSyllabusDailyChallenge({
  selection,
  mistakes = [],
  dateKey = "",
} = {}) {
  if (!selection || !selection.subject || !selection.topic) return null;
  const { subject, topic, chapter, track_code: trackCode, selection_reason: reason } = selection;
  const intel = getTopicIntel({ subject, topic, chapter, trackCode });
  const matchedMistake = (Array.isArray(mistakes) ? mistakes : []).find(
    (m) =>
      m.status === "recurring_difficulty" &&
      String(m.subject || "").toLowerCase() === subject.toLowerCase() &&
      String(m.topic || "").toLowerCase() === topic.toLowerCase()
  );

  const reasonLabel =
    reason === "recurring_mistake"
      ? "Targeting a recurring difficulty from your learning memory"
      : reason === "needs_revision"
        ? "Selected because this topic needs revision"
        : reason === "in_progress"
          ? "Continuing your in-progress syllabus topic"
          : reason === "syllabus_revision"
            ? "Quick retention review from your completed syllabus"
            : "Next upcoming topic from your selected syllabus";

  const concept0 = intel.key_concepts[0] || `core principles of ${topic}`;
  const example0 = intel.examples[0] || `one worked example applying ${topic}`;
  const mistake0 = intel.common_misconceptions[0] || `common edge cases in ${topic}`;
  const checkQ = intel.revision_prompts[0] || `Write a short summary explaining ${topic} and one application.`;

  return {
    title:
      reason === "recurring_mistake" || reason === "needs_revision"
        ? `Revision Challenge: ${topic}`
        : `Daily Quest: ${topic}`,
    subject,
    chapter: intel.chapter || chapter || "General",
    topic,
    objective: intel.objective,
    selection_reason: reason,
    selection_label: reasonLabel,
    date_key: dateKey,
    provenance: intel.provenance,
    tasks: [
      {
        title: `Recall ${topic}`,
        description: `${reasonLabel}. Without notes, list 2 key points about ${concept0}.`,
        done: false,
      },
      {
        title: `Practice one worked example`,
        description: `Work through this step-by-step: ${example0}`,
        done: false,
      },
      {
        title: `Avoid the common mistake`,
        description: matchedMistake
          ? `Memory alert (${matchedMistake.incorrect_count}x missed before): Watch out for "${mistake0}". Note why it happens.`
          : `Check this trap: "${mistake0}". Write one way to spot and prevent it.`,
        done: false,
      },
      {
        title: `Quick knowledge check`,
        description: `${checkQ} Then take a short ${topic} practice quiz to verify mastery.`,
        done: false,
      },
    ],
  };
}

export function buildSyllabusFlashcards({
  subject = "",
  topic = "",
  chapter = "",
  count = 6,
  contextText = "",
  trackCode = "",
} = {}) {
  const cleanSubject = String(subject || "General Studies").trim();
  const cleanTopic = String(topic || cleanSubject).trim();
  const targetCount = Math.min(12, Math.max(3, Math.round(Number(count) || 6)));
  const intel = getTopicIntel({ subject: cleanSubject, topic: cleanTopic, chapter, trackCode });
  const snippets = extractContextSnippets(contextText, cleanTopic);
  const cards = [];

  cards.push({
    front: `What is the main learning objective of ${cleanTopic}?`,
    back: intel.objective,
  });

  for (const concept of intel.key_concepts || []) {
    if (cards.length >= targetCount) break;
    cards.push({
      front: `Explain this core concept in ${cleanTopic}: ${concept}`,
      back: snippets[0]
        ? `${concept} — linked to your notes: "${snippets[0].slice(0, 180)}".`
        : `${concept} is a foundational idea in ${intel.chapter || cleanSubject} (${cleanTopic}). Practice stating it in your own words and giving a brief example.`,
    });
  }

  for (const mistake of intel.common_misconceptions || []) {
    if (cards.length >= targetCount) break;
    cards.push({
      front: `Common mistake to avoid in ${cleanTopic}?`,
      back: mistake,
    });
  }

  for (const ex of intel.examples || []) {
    if (cards.length >= targetCount) break;
    cards.push({
      front: `Walk through an example of ${cleanTopic}.`,
      back: ex,
    });
  }

  if (cards.length < targetCount && intel.prerequisites?.length) {
    cards.push({
      front: `What prerequisites should you know before studying ${cleanTopic}?`,
      back: intel.prerequisites.join(", "),
    });
  }

  for (const prompt of intel.revision_prompts || []) {
    if (cards.length >= targetCount) break;
    cards.push({
      front: `Revision Check (${cleanTopic}): ${prompt}`,
      back: `Connect your answer back to: ${intel.objective}`,
    });
  }

  return {
    cards: cards.slice(0, targetCount),
    provenance: snippets.length > 0 ? PROVENANCE.CONTENT_PRACTICE : intel.provenance,
    chapter: intel.chapter || chapter || "General",
  };
}
