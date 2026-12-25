import { db, withTransaction } from "./db.js";
import { safeJsonParse } from "./store.js";

export const MEMORY_SCHEMA_VERSION = "1.0";
export const MEMORY_EXPORT_FORMAT = "doubt2quest.memory.v1";
export const VALID_MEMORY_CATEGORIES = new Set(["profile", "history", "knowledge", "interaction"]);
export const VALID_EXPLANATION_STYLES = new Set(["", "simpler", "example", "analogy", "step_by_step", "balanced"]);

const PROMPT_TAG_RE = /<\/?\s*(student_question|followup_question|original_doubt|document_text|study_material|student_memory_context|system_instruction|system)\s*>/gi;

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "by",
  "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "do", "does", "did",
  "what", "why", "how", "when", "where", "who", "which", "this", "that", "these", "those",
  "can", "could", "should", "would", "will", "about", "from", "into", "over", "under", "explain",
  "help", "me", "my", "please", "tell", "give", "show", "understand", "difference", "between",
  "concept", "topic", "question", "doubt", "examples", "example", "clearly", "common", "exam",
  "mistakes", "more", "some", "work", "works", "using", "used",
]);

// Prerequisite & conceptual relationship map for smarter cross-topic memory retrieval
export const CONCEPT_RELATIONSHIPS = {
  "binary tree traversal": ["recursion", "trees", "binary trees", "stack", "dfs", "call stack"],
  "binary tree": ["recursion", "trees", "linked lists", "traversal", "bfs", "dfs"],
  "tree traversal": ["recursion", "stack", "queue", "dfs", "bfs"],
  "dfs": ["recursion", "stack", "graphs", "trees"],
  "depth first search": ["recursion", "stack", "graphs", "trees"],
  "bfs": ["queue", "graphs", "trees"],
  "breadth first search": ["queue", "graphs", "trees"],
  "backtracking": ["recursion", "call stack", "trees", "subsets"],
  "dynamic programming": ["recursion", "memoization", "arrays", "optimal substructure"],
  "merge sort": ["recursion", "arrays", "sorting", "divide and conquer"],
  "quick sort": ["recursion", "arrays", "sorting", "partition"],
  "linked list reversal": ["linked lists", "pointers", "recursion"],
  "linked lists": ["pointers", "arrays", "nodes"],
  "binary search": ["arrays", "sorting", "time complexity", "recursion"],
  "heap": ["trees", "arrays", "priority queue"],
  "graph": ["bfs", "dfs", "recursion", "queue", "stack"],
  "integration": ["derivatives", "limits", "calculus"],
  "differential equations": ["derivatives", "integration", "calculus"],
  "derivatives": ["limits", "functions", "slope", "calculus"],
  "chain rule": ["derivatives", "composite functions"],
  "conservation of energy": ["work", "kinetic energy", "potential energy", "force"],
  "projectile motion": ["kinematics", "vectors", "gravity", "acceleration"],
  "newton's second law": ["force", "acceleration", "mass", "momentum", "kinematics"],
  "buffer": ["ph", "acids", "bases", "equilibrium", "henderson-hasselbalch"],
  "equilibrium": ["reaction rate", "acids", "bases", "le chatelier"],
  "thermodynamics": ["enthalpy", "entropy", "energy", "heat"],
  "electromagnetic induction": ["magnetic field", "flux", "faraday", "current"],
  "recursion": ["call stack", "base case", "stack overflow", "divide and conquer"],
};

export function sanitizeMemoryText(raw, maxLen = 600) {
  return String(raw ?? "")
    .replace(PROMPT_TAG_RE, "")
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, maxLen);
}

export function normalizeKeyPart(raw) {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

export function extractKeywords(text) {
  const cleaned = String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ");
  const out = new Set();
  for (const token of cleaned.split(/\s+/)) {
    const t = token.replace(/^'+|'+$/g, "");
    if (t.length >= 3 && !STOP_WORDS.has(t)) {
      out.add(t);
    }
  }
  return Array.from(out).slice(0, 24);
}

export function findRelatedConcepts(text) {
  const lower = String(text ?? "").toLowerCase();
  const related = new Set();
  for (const [concept, prereqs] of Object.entries(CONCEPT_RELATIONSHIPS)) {
    if (lower.includes(concept)) {
      prereqs.forEach((p) => related.add(p));
    }
  }
  return Array.from(related);
}

export async function isMemoryEnabled(userId) {
  const row = await db.prepare("SELECT memory_enabled FROM users WHERE id = ?").get(Number(userId));
  if (!row) return false;
  return row.memory_enabled === null || row.memory_enabled === undefined ? true : Boolean(row.memory_enabled);
}

export async function getUserMemorySettings(userId) {
  const row = await db
    .prepare("SELECT memory_enabled, preferred_explanation_style FROM users WHERE id = ?")
    .get(Number(userId));
  return {
    memory_enabled: row ? Boolean(row.memory_enabled) : true,
    preferred_explanation_style: row?.preferred_explanation_style || "",
  };
}

export async function updateUserMemorySettings(userId, { memory_enabled, preferred_explanation_style }) {
  const sets = [];
  const params = [];
  if (typeof memory_enabled === "boolean") {
    sets.push("memory_enabled = ?");
    params.push(memory_enabled ? 1 : 0);
  }
  if (typeof preferred_explanation_style === "string") {
    const cleaned = preferred_explanation_style.trim().toLowerCase();
    if (VALID_EXPLANATION_STYLES.has(cleaned)) {
      sets.push("preferred_explanation_style = ?");
      params.push(cleaned);
    }
  }
  if (sets.length > 0) {
    params.push(Number(userId));
    await db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...params);
  }
  return getUserMemorySettings(userId);
}

export function serializeMemory(row) {
  if (!row) return null;
  return {
    id: row.id,
    category: row.category,
    memory_key: row.memory_key,
    subject: row.subject || "",
    topic: row.topic || "",
    title: row.title,
    content: row.content,
    tags: safeJsonParse(row.tags_json, []),
    source_type: row.source_type || "system",
    source_id: row.source_id || "",
    confidence_score: Number(row.confidence_score ?? 0.7),
    evidence_count: Number(row.evidence_count ?? 1),
    status: row.status || "active",
    schema_version: row.schema_version || MEMORY_SCHEMA_VERSION,
    retrieval_count: Number(row.retrieval_count ?? 0),
    last_retrieved_at: row.last_retrieved_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Deduplicated upsert into student_memories.
 * Never overwrites unrelated fields when refreshing evidence; increments evidence_count.
 */
export async function upsertMemory(userId, entry, { respectDisabled = false } = {}) {
  const uid = Number(userId);
  if (!uid) return { memory: null, action: "skipped" };
  if (respectDisabled && !(await isMemoryEnabled(uid))) {
    return { memory: null, action: "disabled" };
  }

  const category = VALID_MEMORY_CATEGORIES.has(entry.category) ? entry.category : "history";
  const subject = sanitizeMemoryText(entry.subject || "", 80);
  const topic = sanitizeMemoryText(entry.topic || "", 120);
  const title = sanitizeMemoryText(entry.title || `${topic || subject || "Learning"} memory`, 160);
  const content = sanitizeMemoryText(entry.content || "", 900);
  if (title.length < 2 || content.length < 3) {
    return { memory: null, action: "skipped" };
  }

  const memoryKey =
    sanitizeMemoryText(entry.memory_key || "", 160) ||
    `${category}:${normalizeKeyPart(subject)}:${normalizeKeyPart(topic)}:${normalizeKeyPart(title)}`;

  const rawTags = Array.isArray(entry.tags) ? entry.tags : [];
  const mergedTags = Array.from(
    new Set(
      [
        ...rawTags.map((t) => sanitizeMemoryText(t, 40).toLowerCase()),
        ...extractKeywords(`${subject} ${topic}`).slice(0, 6),
      ].filter(Boolean)
    )
  ).slice(0, 12);

  const sourceType = sanitizeMemoryText(entry.source_type || "system", 50);
  const sourceId = sanitizeMemoryText(String(entry.source_id || ""), 80);
  const confidenceScore = Math.min(1, Math.max(0.1, Number(entry.confidence_score ?? 0.75)));
  const status = sanitizeMemoryText(entry.status || "active", 40);
  const nowIso = entry.updated_at && /^\d{4}-\d{2}-\d{2}T/.test(String(entry.updated_at))
    ? String(entry.updated_at)
    : new Date().toISOString();

  const existing = await db
    .prepare("SELECT * FROM student_memories WHERE user_id = ? AND memory_key = ?")
    .get(uid, memoryKey);

  if (existing) {
    const existingTags = safeJsonParse(existing.tags_json, []);
    const allTags = Array.from(new Set([...existingTags, ...mergedTags])).slice(0, 14);
    const nextEvidence = entry.incrementEvidence === false
      ? Number(existing.evidence_count || 1)
      : Number(existing.evidence_count || 1) + 1;
    const nextContent = entry.replaceContent === false ? existing.content : content;
    const nextCreatedAt = existing.created_at;

    await db.prepare(
      `UPDATE student_memories
       SET category = ?, subject = ?, topic = ?, title = ?, content = ?, tags_json = ?,
           source_type = ?, source_id = ?, confidence_score = ?, evidence_count = ?,
           status = ?, schema_version = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      category,
      subject || existing.subject,
      topic || existing.topic,
      title,
      nextContent,
      JSON.stringify(allTags),
      sourceType,
      sourceId || existing.source_id,
      confidenceScore,
      nextEvidence,
      status,
      MEMORY_SCHEMA_VERSION,
      nowIso,
      existing.id,
      uid
    );
    const updated = await db.prepare("SELECT * FROM student_memories WHERE id = ?").get(existing.id);
    return { memory: serializeMemory(updated), action: "updated", created_at: nextCreatedAt };
  }

  const createdAt = entry.created_at && /^\d{4}-\d{2}-\d{2}T/.test(String(entry.created_at))
    ? String(entry.created_at)
    : nowIso;
  const info = await db
    .prepare(
      `INSERT INTO student_memories (
         user_id, category, memory_key, subject, topic, title, content, tags_json,
         source_type, source_id, confidence_score, evidence_count, status, schema_version,
         retrieval_count, last_retrieved_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
    )
    .run(
      uid,
      category,
      memoryKey,
      subject,
      topic,
      title,
      content,
      JSON.stringify(mergedTags),
      sourceType,
      sourceId,
      confidenceScore,
      Math.max(1, Math.round(Number(entry.evidence_count) || 1)),
      status,
      MEMORY_SCHEMA_VERSION,
      createdAt,
      nowIso
    );

  const created = await db.prepare("SELECT * FROM student_memories WHERE id = ?").get(Number(info.lastInsertRowid));
  return { memory: serializeMemory(created), action: "created" };
}

export async function logTimelineEvent(userId, event) {
  const uid = Number(userId);
  if (!uid) return null;
  const eventType = sanitizeMemoryText(event.event_type || "memory_update", 50);
  const subject = sanitizeMemoryText(event.subject || "", 80);
  const topic = sanitizeMemoryText(event.topic || "", 120);
  const title = sanitizeMemoryText(event.title || "Learning activity", 160);
  const summary = sanitizeMemoryText(event.summary || "", 450);
  const sourceType = sanitizeMemoryText(event.source_type || "", 50);
  const sourceId = sanitizeMemoryText(String(event.source_id || ""), 80);
  const memoryId = Number.isInteger(Number(event.memory_id)) && Number(event.memory_id) > 0
    ? Number(event.memory_id)
    : null;
  const metadata = event.metadata && typeof event.metadata === "object" ? event.metadata : {};
  const createdAt = event.created_at && /^\d{4}-\d{2}-\d{2}T/.test(String(event.created_at))
    ? String(event.created_at)
    : new Date().toISOString();

  const info = await db
    .prepare(
      `INSERT INTO memory_timeline (
         user_id, event_type, subject, topic, title, summary, source_type, source_id, memory_id, metadata_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      uid,
      eventType,
      subject,
      topic,
      title,
      summary,
      sourceType,
      sourceId,
      memoryId,
      JSON.stringify(metadata),
      createdAt
    );

  return Number(info.lastInsertRowid);
}

/**
 * Syncs student academic profile, subjects, goals, and explanation style into profile memory.
 */
export async function syncProfileMemory(userId) {
  const uid = Number(userId);
  const user = await db.prepare("SELECT * FROM users WHERE id = ?").get(uid);
  if (!user) return null;

  const subjects = safeJsonParse(user.preferred_subjects_json, []);
  const meta = safeJsonParse(user.academic_meta_json, {});
  const parts = [];
  if (meta.category) parts.push(`Category: ${meta.category}`);
  if (user.learning_level) parts.push(`Level: ${user.learning_level.replace(/_/g, " ")}`);
  if (user.active_track && user.active_track !== "custom") parts.push(`Track: ${user.active_track}`);
  if (meta.class_or_semester) parts.push(`Class/Semester: ${meta.class_or_semester}`);
  if (meta.course_branch) parts.push(`Branch: ${meta.course_branch}`);
  if (meta.university) parts.push(`Institution: ${meta.university}`);
  if (meta.exam_goal) parts.push(`Exam goal: ${meta.exam_goal}`);
  if (meta.study_minutes_per_day) parts.push(`Daily study target: ${meta.study_minutes_per_day} min`);
  if (subjects.length > 0) parts.push(`Selected subjects: ${subjects.join(", ")}`);
  if (user.preferred_explanation_style) {
    parts.push(`Preferred explanation style: ${user.preferred_explanation_style.replace(/_/g, " ")}`);
  }

  return upsertMemory(uid, {
    category: "profile",
    memory_key: "profile:academic_overview",
    subject: subjects[0] || "General",
    topic: "Academic Profile",
    title: "Academic Profile & Learning Goals",
    content: parts.join(". ") || "Student profile initialized; update Academic Setup or Settings to personalize further.",
    tags: ["profile", "academic", "goals", ...subjects.slice(0, 5)],
    source_type: "profile",
    source_id: String(uid),
    confidence_score: 0.95,
    status: "active",
    incrementEvidence: false,
  });
}

export async function recordDoubtMemory(userId, doubt) {
  const uid = Number(userId);
  const topicLabel = (doubt.topic || "").trim() || extractKeywords(doubt.question).slice(0, 3).join(" ") || doubt.subject;
  const summaryText = String(doubt.explanation?.summary || doubt.explanation?.simple || "").trim();
  const key = `history:doubt:${normalizeKeyPart(doubt.subject)}:${normalizeKeyPart(topicLabel)}`;

  const res = await upsertMemory(uid, {
    category: "history",
    memory_key: key,
    subject: doubt.subject,
    topic: topicLabel,
    title: `Asked about ${topicLabel} (${doubt.subject})`,
    content: `Question: "${sanitizeMemoryText(doubt.question, 180)}". Key takeaway: ${sanitizeMemoryText(summaryText, 300)}`,
    tags: ["doubt", "concept", ...extractKeywords(`${doubt.question} ${topicLabel}`).slice(0, 6)],
    source_type: "doubt",
    source_id: String(doubt.id),
    confidence_score: 0.8,
    status: "active",
  });

  // Track concept exposure in knowledge memory without falsely marking as mastered
  await upsertMemory(uid, {
    category: "knowledge",
    memory_key: `knowledge:concept:${normalizeKeyPart(doubt.subject)}:${normalizeKeyPart(topicLabel)}`,
    subject: doubt.subject,
    topic: topicLabel,
    title: `Concept explored: ${topicLabel}`,
    content: `Explored "${topicLabel}" in ${doubt.subject} (${doubt.difficulty} level). ${sanitizeMemoryText(summaryText, 240)}`,
    tags: ["explored", ...findRelatedConcepts(`${topicLabel} ${doubt.question}`).slice(0, 4)],
    source_type: "doubt",
    source_id: String(doubt.id),
    confidence_score: 0.65,
    status: "learning",
  });

  await logTimelineEvent(uid, {
    event_type: "doubt_asked",
    subject: doubt.subject,
    topic: topicLabel,
    title: `Asked doubt on ${topicLabel}`,
    summary: sanitizeMemoryText(doubt.question, 220),
    source_type: "doubt",
    source_id: String(doubt.id),
    memory_id: res.memory?.id,
    metadata: { difficulty: doubt.difficulty },
  });

  return res;
}

export async function recordFollowupOrStyleMemory(userId, rootDoubt, entry) {
  const uid = Number(userId);
  const topicLabel = (rootDoubt.topic || "").trim() || extractKeywords(rootDoubt.question).slice(0, 3).join(" ") || rootDoubt.subject;

  const isStyle = entry.mode && entry.mode !== "followup" && entry.mode !== "standard";
  if (isStyle) {
    // Remember the student's requested explanation style preference
    await db.prepare("UPDATE users SET preferred_explanation_style = ? WHERE id = ?").run(entry.mode, uid);
    await upsertMemory(uid, {
      category: "interaction",
      memory_key: `interaction:style_preference`,
      subject: rootDoubt.subject,
      topic: "Explanation Style",
      title: `Preferred style: ${entry.mode.replace(/_/g, " ")}`,
      content: `Student requested "${entry.mode.replace(/_/g, " ")}" explanation while learning ${topicLabel} (${rootDoubt.subject}). Prioritize this style in future explanations.`,
      tags: ["preference", "style", entry.mode],
      source_type: "explain_differently",
      source_id: String(entry.id),
      confidence_score: 0.85,
      status: "active",
    });
    await syncProfileMemory(uid);
  } else {
    await upsertMemory(uid, {
      category: "interaction",
      memory_key: `interaction:followup:${rootDoubt.id}`,
      subject: rootDoubt.subject,
      topic: topicLabel,
      title: `Follow-up on ${topicLabel}`,
      content: `Student asked follow-up: "${sanitizeMemoryText(entry.question, 180)}" on "${sanitizeMemoryText(rootDoubt.question, 120)}".`,
      tags: ["followup", "unresolved", ...extractKeywords(entry.question).slice(0, 5)],
      source_type: "followup",
      source_id: String(entry.id),
      confidence_score: 0.78,
      status: "active",
    });
  }

  await logTimelineEvent(uid, {
    event_type: isStyle ? "style_requested" : "followup_asked",
    subject: rootDoubt.subject,
    topic: topicLabel,
    title: isStyle ? `Requested ${entry.mode.replace(/_/g, " ")} style` : `Follow-up on ${topicLabel}`,
    summary: sanitizeMemoryText(entry.question, 220),
    source_type: isStyle ? "explain_differently" : "followup",
    source_id: String(entry.id),
  });
}

/**
 * Updates concept_mistake_tracker carefully:
 * - A SINGLE incorrect answer is marked 'isolated_mistake', NOT 'recurring_difficulty' or 'weak'.
 * - Two or more incorrect answers on the concept mark 'recurring_difficulty'.
 * - Subsequent correct answers transition to 'improving' and then 'resolved'.
 */
export async function recordQuizAttemptMemory(userId, { quiz, attemptId, score, total, accuracy, results }) {
  const uid = Number(userId);
  const subject = quiz.subject;
  const topic = quiz.topic;
  const conceptKey = `${normalizeKeyPart(subject)}::${normalizeKeyPart(topic)}`;
  const nowIso = new Date().toISOString();
  const wrongItems = (results || []).filter((r) => !r.is_correct);
  const rightCount = Number(score || 0);
  const wrongCount = wrongItems.length;

  const existing = await db
    .prepare("SELECT * FROM concept_mistake_tracker WHERE user_id = ? AND concept_key = ?")
    .get(uid, conceptKey);

  const prevTotal = Number(existing?.total_attempts || 0);
  const prevCorrect = Number(existing?.correct_count || 0);
  const prevIncorrect = Number(existing?.incorrect_count || 0);
  const prevStreak = Number(existing?.consecutive_correct || 0);

  const nextTotal = prevTotal + Math.max(1, Number(total || 0));
  const nextCorrect = prevCorrect + rightCount;
  const nextIncorrect = prevIncorrect + wrongCount;

  // Did the student answer the whole quiz strongly (no mistakes or >= 80%)?
  let nextStreak = wrongCount === 0 ? prevStreak + 1 : accuracy >= 80 ? prevStreak + 1 : 0;

  let status = "aligned";
  if (wrongCount === 0 && accuracy === 100) {
    status = prevIncorrect > 0 ? "resolved" : "mastered";
  } else if (nextStreak >= 2 && accuracy >= 80) {
    status = "resolved";
  } else if (existing && accuracy > Number(existing.last_accuracy_pct ?? 0) && prevIncorrect > 0 && accuracy >= 60) {
    status = "improving";
  } else if (existing && nextIncorrect >= 2 && accuracy < 75) {
    status = "recurring_difficulty";
  } else if (wrongCount >= 1) {
    status = existing && prevIncorrect >= 1 ? "recurring_difficulty" : "isolated_mistake";
  }

  const sampleWrong = wrongItems[0] || null;
  const lastQuestion = sampleWrong ? sanitizeMemoryText(sampleWrong.question, 240) : existing?.last_question || "";
  const lastExplanation = sampleWrong ? sanitizeMemoryText(sampleWrong.explanation, 320) : existing?.last_explanation || "";

  if (existing) {
    await db.prepare(
      `UPDATE concept_mistake_tracker
       SET total_attempts = ?, correct_count = ?, incorrect_count = ?, consecutive_correct = ?,
           last_accuracy_pct = ?, last_question = ?, last_explanation = ?, status = ?,
           last_incorrect_at = ?, last_correct_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      nextTotal,
      nextCorrect,
      nextIncorrect,
      nextStreak,
      accuracy,
      lastQuestion,
      lastExplanation,
      status,
      wrongCount > 0 ? nowIso : existing.last_incorrect_at,
      rightCount > 0 ? nowIso : existing.last_correct_at,
      nowIso,
      existing.id,
      uid
    );
  } else {
    await db.prepare(
      `INSERT INTO concept_mistake_tracker (
         user_id, subject, topic, concept_key, total_attempts, correct_count, incorrect_count,
         consecutive_correct, last_accuracy_pct, last_question, last_explanation, status,
         last_incorrect_at, last_correct_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uid,
      subject,
      topic,
      conceptKey,
      nextTotal,
      nextCorrect,
      nextIncorrect,
      nextStreak,
      accuracy,
      lastQuestion,
      lastExplanation,
      status,
      wrongCount > 0 ? nowIso : null,
      rightCount > 0 ? nowIso : null,
      nowIso,
      nowIso
    );
  }

  // Construct nuanced, honest knowledge memory
  let memoryTitle;
  let memoryContent;
  let memoryConfidence = 0.8;
  let memStatus = "active";

  if (status === "mastered" || status === "resolved") {
    memoryTitle = `Demonstrated understanding of ${topic}`;
    memoryContent = `Latest quiz on ${topic} (${subject}): ${score}/${total} (${accuracy}%). ${prevIncorrect > 0 ? `Improved past earlier mistakes (${prevIncorrect} earlier miss${prevIncorrect === 1 ? "" : "es"}).` : "Consistent accuracy demonstrated."}`;
    memoryConfidence = 0.92;
    memStatus = "mastered";
  } else if (status === "improving") {
    memoryTitle = `Improving on ${topic}`;
    memoryContent = `Quiz accuracy rose to ${accuracy}% (${score}/${total}) on ${topic} (${subject}), up from ${existing?.last_accuracy_pct ?? 0}%. Continue targeted practice to solidify mastery.`;
    memoryConfidence = 0.82;
    memStatus = "improving";
  } else if (status === "recurring_difficulty") {
    memoryTitle = `Recurring difficulty: ${topic}`;
    memoryContent = `Missed ${nextIncorrect} question(s) across attempts on ${topic} (${subject}); latest score ${score}/${total} (${accuracy}%). ${lastQuestion ? `Recent missed concept: "${lastQuestion}"` : ""} Focus on step-by-step intuition and prerequisite concepts.`;
    memoryConfidence = 0.88;
    memStatus = "needs_practice";
  } else {
    memoryTitle = `Isolated mistake on ${topic}`;
    memoryContent = `Scored ${score}/${total} (${accuracy}%) on ${topic} (${subject}) with ${wrongCount} missed question(s). Recorded as an isolated mistake — one miss does not indicate a recurring weakness. ${lastQuestion ? `Review: "${lastQuestion}"` : ""}`;
    memoryConfidence = 0.65;
    memStatus = "isolated_mistake";
  }

  const memRes = await upsertMemory(uid, {
    category: "knowledge",
    memory_key: `knowledge:quiz:${conceptKey}`,
    subject,
    topic,
    title: memoryTitle,
    content: memoryContent,
    tags: ["quiz", status, ...findRelatedConcepts(topic).slice(0, 4)],
    source_type: "quiz_attempt",
    source_id: String(attemptId),
    confidence_score: memoryConfidence,
    status: memStatus,
  });

  // Also record concise quiz attempt history
  await upsertMemory(uid, {
    category: "history",
    memory_key: `history:quiz:${normalizeKeyPart(subject)}:${normalizeKeyPart(topic)}`,
    subject,
    topic,
    title: `Quiz history: ${topic}`,
    content: `Completed quiz "${quiz.title}" — ${score}/${total} (${accuracy}%). Status: ${status.replace(/_/g, " ")}.`,
    tags: ["quiz", "attempt", status],
    source_type: "quiz_attempt",
    source_id: String(attemptId),
    confidence_score: 0.85,
    status: "active",
  });

  await logTimelineEvent(uid, {
    event_type: wrongCount > 0 ? "mistake_identified" : "quiz_completed",
    subject,
    topic,
    title: `Quiz on ${topic}: ${accuracy}%`,
    summary:
      wrongCount > 0
        ? `Scored ${score}/${total} (${status.replace(/_/g, " ")}). ${wrongCount} question(s) to review.`
        : `Scored ${score}/${total} (100% accuracy).`,
    source_type: "quiz_attempt",
    source_id: String(attemptId),
    memory_id: memRes.memory?.id,
    metadata: { score, total, accuracy_pct: accuracy, mistake_status: status },
  });

  return { mistake_status: status, memory: memRes.memory, action: memRes.action };
}

export async function recordFlashcardMemory(userId, card, reviewStatus) {
  const uid = Number(userId);
  const topicLabel = card.topic || card.subject;
  const memStatus = reviewStatus === "difficult" ? "needs_practice" : "mastered";

  const res = await upsertMemory(uid, {
    category: "knowledge",
    memory_key: `knowledge:flashcard:${normalizeKeyPart(card.subject)}:${normalizeKeyPart(topicLabel)}`,
    subject: card.subject,
    topic: topicLabel,
    title: reviewStatus === "difficult" ? `Needs flashcard review: ${topicLabel}` : `Retained flashcard: ${topicLabel}`,
    content:
      reviewStatus === "difficult"
        ? `Marked flashcard "${sanitizeMemoryText(card.front, 140)}" as difficult while reviewing ${topicLabel} (${card.subject}).`
        : `Marked flashcard "${sanitizeMemoryText(card.front, 140)}" as known for ${topicLabel} (${card.subject}).`,
    tags: ["flashcard", reviewStatus],
    source_type: "flashcard",
    source_id: String(card.id),
    confidence_score: reviewStatus === "difficult" ? 0.78 : 0.74,
    status: memStatus,
  });

  await logTimelineEvent(uid, {
    event_type: "flashcard_reviewed",
    subject: card.subject,
    topic: topicLabel,
    title: `Flashcard marked ${reviewStatus}`,
    summary: sanitizeMemoryText(card.front, 160),
    source_type: "flashcard",
    source_id: String(card.id),
    memory_id: res.memory?.id,
  });
}

export async function recordConfidenceMemory(userId, { subject, topic, level, notes, gapStatus, id }) {
  const uid = Number(userId);
  const statusMap = {
    overconfident: "needs_practice",
    underconfident: "improving",
    aligned: "active",
    no_quiz: "learning",
  };
  const res = await upsertMemory(uid, {
    category: "knowledge",
    memory_key: `knowledge:confidence:${normalizeKeyPart(subject)}:${normalizeKeyPart(topic)}`,
    subject,
    topic,
    title: `Confidence check: ${topic} (${level}/5)`,
    content: `Student rated confidence ${level}/5 on ${topic} (${subject}). Calibration status: ${String(gapStatus || "no_quiz").replace(/_/g, " ")}.${notes ? ` Note: "${sanitizeMemoryText(notes, 160)}"` : ""}`,
    tags: ["confidence", gapStatus || "check"],
    source_type: "confidence",
    source_id: String(id || ""),
    confidence_score: 0.76,
    status: statusMap[gapStatus] || "active",
  });

  await logTimelineEvent(uid, {
    event_type: "confidence_checked",
    subject,
    topic,
    title: `Confidence ${level}/5 on ${topic}`,
    summary: `Status: ${String(gapStatus || "no_quiz").replace(/_/g, " ")}${notes ? ` · ${sanitizeMemoryText(notes, 140)}` : ""}`,
    source_type: "confidence",
    source_id: String(id || ""),
    memory_id: res.memory?.id,
    metadata: { confidence_level: level, gap_status: gapStatus },
  });
}

export async function recordPdfMemory(userId, { docId, title, subject, topic, eventType, detail }) {
  const uid = Number(userId);
  const sub = subject || "Document Study";
  const top = topic || title.replace(/\.pdf$/i, "").slice(0, 80);

  const res = await upsertMemory(uid, {
    category: "history",
    memory_key: `history:pdf:${docId}`,
    subject: sub,
    topic: top,
    title: `Studied PDF: ${sanitizeMemoryText(title, 100)}`,
    content: sanitizeMemoryText(detail || `Uploaded and studied "${title}".`, 360),
    tags: ["pdf", "document", eventType || "study"],
    source_type: "pdf",
    source_id: String(docId),
    confidence_score: 0.75,
    status: "active",
  });

  await logTimelineEvent(uid, {
    event_type: eventType === "qa" ? "pdf_qa" : eventType === "summary" ? "pdf_summary" : "pdf_uploaded",
    subject: sub,
    topic: top,
    title: eventType === "qa" ? `Asked PDF question: ${title}` : eventType === "summary" ? `Summarized PDF: ${title}` : `Uploaded PDF: ${title}`,
    summary: sanitizeMemoryText(detail || "", 220),
    source_type: "pdf",
    source_id: String(docId),
    memory_id: res.memory?.id,
  });
}

export async function recordQuestMemory(userId, quest, eventType = "created") {
  const uid = Number(userId);
  const isDone = eventType === "completed";
  const res = await upsertMemory(uid, {
    category: isDone ? "knowledge" : "history",
    memory_key: `${isDone ? "knowledge" : "history"}:quest:${normalizeKeyPart(quest.subject)}:${normalizeKeyPart(quest.topic)}`,
    subject: quest.subject,
    topic: quest.topic,
    title: isDone ? `Completed quest: ${quest.topic}` : `Started quest: ${quest.topic}`,
    content: isDone
      ? `Completed learning quest "${quest.title}" for ${quest.topic} (${quest.subject}).`
      : `Started learning quest "${quest.title}" for ${quest.topic} (${quest.subject}). Objective: ${sanitizeMemoryText(quest.objective || "", 200)}`,
    tags: ["quest", eventType],
    source_type: "quest",
    source_id: String(quest.id),
    confidence_score: isDone ? 0.85 : 0.7,
    status: isDone ? "mastered" : "learning",
  });

  await logTimelineEvent(uid, {
    event_type: isDone ? "topic_completed" : "quest_started",
    subject: quest.subject,
    topic: quest.topic,
    title: isDone ? `Completed quest: ${quest.title}` : `Started quest: ${quest.title}`,
    summary: sanitizeMemoryText(quest.objective || `${quest.subject} · ${quest.topic}`, 220),
    source_type: "quest",
    source_id: String(quest.id),
    memory_id: res.memory?.id,
  });
}

export async function recordSyllabusMemory(userId, { subject, topic, status, topicId }) {
  const uid = Number(userId);
  const isDone = status === "completed";
  const res = await upsertMemory(uid, {
    category: "knowledge",
    memory_key: `knowledge:syllabus:${normalizeKeyPart(subject)}:${normalizeKeyPart(topic)}`,
    subject,
    topic,
    title: isDone ? `Completed syllabus topic: ${topic}` : `Syllabus ${status.replace(/_/g, " ")}: ${topic}`,
    content: `Topic "${topic}" in ${subject} is marked as ${status.replace(/_/g, " ")} in the Syllabus Tracker.`,
    tags: ["syllabus", status],
    source_type: "syllabus",
    source_id: String(topicId || ""),
    confidence_score: isDone ? 0.82 : 0.65,
    status: isDone ? "mastered" : "learning",
  });

  await logTimelineEvent(uid, {
    event_type: isDone ? "topic_completed" : "syllabus_updated",
    subject,
    topic,
    title: `${topic} marked ${status.replace(/_/g, " ")}`,
    summary: `Subject: ${subject}`,
    source_type: "syllabus",
    source_id: String(topicId || ""),
    memory_id: res.memory?.id,
  });
}

export async function recordRevisionMemory(userId, { subject, topic, topicKey }) {
  const uid = Number(userId);
  const res = await upsertMemory(uid, {
    category: "history",
    memory_key: `history:revision:${normalizeKeyPart(topicKey)}`,
    subject,
    topic,
    title: `Revised ${topic}`,
    content: `Student completed a targeted revision session for ${topic} (${subject}).`,
    tags: ["revision", "completed"],
    source_type: "revision",
    source_id: sanitizeMemoryText(topicKey, 80),
    confidence_score: 0.78,
    status: "active",
  });

  await logTimelineEvent(uid, {
    event_type: "revision_completed",
    subject,
    topic,
    title: `Completed revision: ${topic}`,
    summary: `Subject: ${subject}`,
    source_type: "revision",
    source_id: sanitizeMemoryText(topicKey, 80),
    memory_id: res.memory?.id,
  });
}

export async function recordDailyQuestMemory(userId, dailyQuest) {
  const uid = Number(userId);
  const res = await upsertMemory(uid, {
    category: "history",
    memory_key: `history:daily_quest:${dailyQuest.quest_date}`,
    subject: dailyQuest.subject,
    topic: dailyQuest.topic,
    title: `Daily Quest completed: ${dailyQuest.topic}`,
    content: `Finished Daily Brain Quest "${dailyQuest.title}" on ${dailyQuest.topic} (${dailyQuest.subject}).`,
    tags: ["daily_quest", "completed"],
    source_type: "daily_quest",
    source_id: String(dailyQuest.quest_date),
    confidence_score: 0.74,
    status: "active",
  });

  await logTimelineEvent(uid, {
    event_type: "daily_quest_completed",
    subject: dailyQuest.subject,
    topic: dailyQuest.topic,
    title: `Completed Daily Quest: ${dailyQuest.title}`,
    summary: `${dailyQuest.subject} · ${dailyQuest.topic}`,
    source_type: "daily_quest",
    source_id: String(dailyQuest.quest_date),
    memory_id: res.memory?.id,
  });
}

export async function recordPlannerMemory(userId, task) {
  const uid = Number(userId);
  const topicLabel = task.topic || task.title;
  await logTimelineEvent(uid, {
    event_type: "study_task_completed",
    subject: task.subject,
    topic: topicLabel,
    title: `Completed study task: ${task.title}`,
    summary: `${task.subject} · ${task.duration_minutes || 30} min`,
    source_type: "planner",
    source_id: String(task.id),
  });
}

/**
 * Safely backfills existing DOUBT2QUEST records into student_memories without deleting or altering originals.
 */
export async function syncExistingRecordsToMemory(userId) {
  const uid = Number(userId);
  let synced = 0;

  await syncProfileMemory(uid);
  synced += 1;

  const doubts = await db
    .prepare("SELECT * FROM doubts WHERE user_id = ? AND parent_doubt_id IS NULL ORDER BY created_at DESC LIMIT 30")
    .all(uid);
  for (const d of doubts) {
    const exp = safeJsonParse(d.explanation_json, {});
    const topicLabel = (d.topic || "").trim() || extractKeywords(d.question).slice(0, 3).join(" ") || d.subject;
    const summaryText = String(exp.summary || exp.simple || "").trim();
    await upsertMemory(uid, {
      category: "history",
      memory_key: `history:doubt:${normalizeKeyPart(d.subject)}:${normalizeKeyPart(topicLabel)}`,
      subject: d.subject,
      topic: topicLabel,
      title: `Asked about ${topicLabel} (${d.subject})`,
      content: `Question: "${sanitizeMemoryText(d.question, 180)}". Key takeaway: ${sanitizeMemoryText(summaryText, 300)}`,
      tags: ["doubt", "synced"],
      source_type: "doubt",
      source_id: String(d.id),
      confidence_score: 0.78,
      status: "active",
      created_at: d.created_at,
      updated_at: d.created_at,
      incrementEvidence: false,
    });
    synced += 1;
  }

  const attempts = await db
    .prepare(
      `SELECT qa.*, q.title, q.subject, q.topic
       FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ? ORDER BY qa.created_at ASC LIMIT 40`
    )
    .all(uid);
  for (const a of attempts) {
    const conceptKey = `${normalizeKeyPart(a.subject)}::${normalizeKeyPart(a.topic)}`;
    const hasMistake = a.score < a.total_questions;
    const status = a.accuracy_pct >= 80 ? "mastered" : hasMistake ? "needs_practice" : "learning";
    await upsertMemory(uid, {
      category: "knowledge",
      memory_key: `knowledge:quiz:${conceptKey}`,
      subject: a.subject,
      topic: a.topic,
      title: status === "mastered" ? `Demonstrated understanding of ${a.topic}` : `Practice needed: ${a.topic}`,
      content: `Quiz "${a.title}" (${a.subject}): ${a.score}/${a.total_questions} (${a.accuracy_pct}%).`,
      tags: ["quiz", "synced", status],
      source_type: "quiz_attempt",
      source_id: String(a.id),
      confidence_score: 0.8,
      status,
      created_at: a.created_at,
      updated_at: a.created_at,
      incrementEvidence: false,
    });
    synced += 1;
  }

  const confRows = await db
    .prepare("SELECT * FROM confidence_records WHERE user_id = ? ORDER BY recorded_at DESC LIMIT 20")
    .all(uid);
  for (const c of confRows) {
    await upsertMemory(uid, {
      category: "knowledge",
      memory_key: `knowledge:confidence:${normalizeKeyPart(c.subject)}:${normalizeKeyPart(c.topic)}`,
      subject: c.subject,
      topic: c.topic,
      title: `Confidence check: ${c.topic} (${c.confidence_level}/5)`,
      content: `Rated confidence ${c.confidence_level}/5 on ${c.topic} (${c.subject}).${c.notes ? ` Note: "${sanitizeMemoryText(c.notes, 160)}"` : ""}`,
      tags: ["confidence", "synced"],
      source_type: "confidence",
      source_id: String(c.id),
      confidence_score: 0.72,
      status: c.confidence_level <= 2 ? "needs_practice" : "active",
      created_at: c.recorded_at,
      updated_at: c.recorded_at,
      incrementEvidence: false,
    });
    synced += 1;
  }

  const sylDone = await db
    .prepare(
      `SELECT st.id, st.title, st.status, st.updated_at, ss.name AS subject
       FROM syllabus_topics st JOIN syllabus_subjects ss ON ss.id = st.subject_id
       WHERE st.user_id = ? AND st.status IN ('in_progress', 'completed') LIMIT 40`
    )
    .all(uid);
  for (const s of sylDone) {
    await upsertMemory(uid, {
      category: "knowledge",
      memory_key: `knowledge:syllabus:${normalizeKeyPart(s.subject)}:${normalizeKeyPart(s.title)}`,
      subject: s.subject,
      topic: s.title,
      title: s.status === "completed" ? `Completed syllabus topic: ${s.title}` : `Studying syllabus topic: ${s.title}`,
      content: `Topic "${s.title}" in ${s.subject} is ${s.status.replace(/_/g, " ")}.`,
      tags: ["syllabus", s.status, "synced"],
      source_type: "syllabus",
      source_id: String(s.id),
      confidence_score: s.status === "completed" ? 0.8 : 0.65,
      status: s.status === "completed" ? "mastered" : "learning",
      created_at: s.updated_at,
      updated_at: s.updated_at,
      incrementEvidence: false,
    });
    synced += 1;
  }

  const pdfs = await db
    .prepare("SELECT id, original_name, subject, topic, summary_text, created_at FROM pdf_documents WHERE user_id = ? LIMIT 20")
    .all(uid);
  for (const p of pdfs) {
    await upsertMemory(uid, {
      category: "history",
      memory_key: `history:pdf:${p.id}`,
      subject: p.subject || "Document Study",
      topic: p.topic || p.original_name.replace(/\.pdf$/i, ""),
      title: `Studied PDF: ${p.original_name}`,
      content: p.summary_text ? sanitizeMemoryText(p.summary_text, 320) : `Uploaded study PDF "${p.original_name}".`,
      tags: ["pdf", "synced"],
      source_type: "pdf",
      source_id: String(p.id),
      confidence_score: 0.72,
      status: "active",
      created_at: p.created_at,
      updated_at: p.created_at,
      incrementEvidence: false,
    });
    synced += 1;
  }

  return { synced };
}

/**
 * Core PS08 Memory Retrieval & Context Builder:
 * - Strictly isolated by user_id
 * - Respects user's memory_enabled control
 * - Uses keyword overlap, subject match, prerequisite relations (e.g. recursion -> binary tree traversal),
 *   gap/mistake priority, evidence count, and recency decay
 * - Only returns genuinely relevant memories; NEVER sends the full memory DB
 */
export async function retrieveRelevantMemories(
  userId,
  { query = "", subject = "", topic = "", limit = 6, trackRetrieval = true } = {}
) {
  const uid = Number(userId);
  if (!uid || !(await isMemoryEnabled(uid))) {
    return {
      memory_enabled: false,
      used: false,
      items: [],
      mistake_alerts: [],
      preferred_style: "",
      contextBlock: "",
    };
  }

  const settings = await getUserMemorySettings(uid);
  const candidates = await db
    .prepare("SELECT * FROM student_memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 120")
    .all(uid);

  const mistakes = await db
    .prepare(
      `SELECT * FROM concept_mistake_tracker
       WHERE user_id = ? AND status IN ('recurring_difficulty', 'isolated_mistake', 'improving')
       ORDER BY updated_at DESC LIMIT 40`
    )
    .all(uid);

  const combinedQuery = `${subject} ${topic} ${query}`.trim().toLowerCase();
  const qKeywords = new Set(extractKeywords(combinedQuery));
  const relatedConcepts = findRelatedConcepts(combinedQuery);
  const subLower = String(subject || "").trim().toLowerCase();
  const topLower = String(topic || "").trim().toLowerCase();
  const nowMs = Date.now();

  const scored = [];
  for (const row of candidates) {
    const tags = safeJsonParse(row.tags_json, []);
    const rowSub = String(row.subject || "").toLowerCase();
    const rowTop = String(row.topic || "").toLowerCase();
    const hay = `${row.title} ${row.content} ${rowSub} ${rowTop} ${tags.join(" ")}`.toLowerCase();

    let score = 0;
    const reasons = [];

    // 1. Direct topic match
    if (topLower && rowTop && (rowTop === topLower || rowTop.includes(topLower) || topLower.includes(rowTop))) {
      score += 5.0;
      reasons.push("exact topic match");
    }

    // 2. Prerequisite / related concept match (e.g., recursion <-> binary tree traversal)
    for (const rel of relatedConcepts) {
      if (rowTop.includes(rel) || hay.includes(rel)) {
        score += 4.2;
        reasons.push(`prerequisite concept (${rel})`);
        break;
      }
    }

    // 3. Keyword overlap
    let keywordHits = 0;
    for (const kw of qKeywords) {
      if (kw.length >= 3 && hay.includes(kw)) {
        keywordHits += 1;
      }
    }
    if (keywordHits > 0) {
      score += Math.min(4.5, keywordHits * 1.4);
      reasons.push(`${keywordHits} matching keyword${keywordHits === 1 ? "" : "s"}`);
    }

    // 4. Subject match
    if (subLower && rowSub && (rowSub === subLower || rowSub.includes(subLower) || subLower.includes(rowSub))) {
      score += 1.6;
      reasons.push("same subject");
    }

    // 5. Explanation style / interaction preference gets mild boost for teaching requests
    if (row.category === "interaction" && row.memory_key === "interaction:style_preference") {
      score += 2.2;
      reasons.push("preferred explanation style");
    }

    // 6. Profile memory provides baseline academic context when user has at least some context
    if (row.category === "profile") {
      score += 1.7;
      reasons.push("academic profile");
    }

    // 7. Priority boost for genuine learning gaps/recurring difficulties when topic/subject/prerequisite matches
    if (score >= 1.6 && (row.status === "needs_practice" || row.status === "recurring_difficulty")) {
      score += 2.0;
      reasons.push("flagged for extra practice");
    }

    // 8. Recency decay (up to +1.2 for memories updated within the past 7 days)
    const ageDays = Math.max(0, (nowMs - new Date(row.updated_at).getTime()) / (1000 * 60 * 60 * 24));
    const recencyBoost = Math.max(0, 1.2 * Math.exp(-ageDays / 14));
    score += recencyBoost;

    // 9. Evidence boost (capped)
    score += Math.min(0.8, (Number(row.evidence_count || 1) - 1) * 0.2);

    // Require genuine topical/contextual relevance (profile + style alone shouldn't trigger "Personalized" unless relevant topic/history exists)
    const isContentRelevant =
      reasons.some((r) =>
        r.includes("topic") ||
        r.includes("prerequisite") ||
        r.includes("keyword") ||
        r.includes("same subject") ||
        r.includes("preferred explanation style")
      );

    if (isContentRelevant && score >= 2.2) {
      scored.push({
        row,
        score: Number(score.toFixed(2)),
        reasons: Array.from(new Set(reasons)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, limit);

  // Match relevant mistake records
  const relevantMistakes = mistakes
    .filter((m) => {
      const mTop = String(m.topic || "").toLowerCase();
      const mSub = String(m.subject || "").toLowerCase();
      if (topLower && (mTop.includes(topLower) || topLower.includes(mTop))) return true;
      if (relatedConcepts.some((rel) => mTop.includes(rel))) return true;
      if (subLower && mSub === subLower) return true;
      for (const kw of qKeywords) {
        if (kw.length >= 4 && mTop.includes(kw)) return true;
      }
      return false;
    })
    .slice(0, 3);

  // Require at least one non-profile memory OR an explicit style preference OR mistake alert to claim "personalized"
  const hasMeaningfulMemory =
    selected.some((s) => s.row.category !== "profile") ||
    relevantMistakes.length > 0 ||
    Boolean(settings.preferred_explanation_style);

  if (!hasMeaningfulMemory && selected.length === 0) {
    return {
      memory_enabled: true,
      used: false,
      items: [],
      mistake_alerts: [],
      preferred_style: settings.preferred_explanation_style || "",
      contextBlock: "",
    };
  }

  if (trackRetrieval && selected.length > 0) {
    const nowIso = new Date().toISOString();
    const upd = db.prepare(
      "UPDATE student_memories SET retrieval_count = retrieval_count + 1, last_retrieved_at = ? WHERE id = ? AND user_id = ?"
    );
    for (const s of selected) {
      await upd.run(nowIso, s.row.id, uid);
    }
  }

  const lines = [];
  if (settings.preferred_explanation_style) {
    lines.push(`- Preferred explanation style: ${settings.preferred_explanation_style.replace(/_/g, " ")}`);
  }
  for (const s of selected) {
    const label = `[${s.row.category.toUpperCase()} | ${s.row.subject || "General"} | ${s.row.topic || "General"}]`;
    lines.push(`- ${label} ${sanitizeMemoryText(s.row.title, 100)}: ${sanitizeMemoryText(s.row.content, 240)}`);
  }
  for (const m of relevantMistakes) {
    lines.push(
      `- [MISTAKE_PATTERN | ${m.subject} | ${m.topic} | ${m.status}] Incorrect ${m.incorrect_count}x, last accuracy ${m.last_accuracy_pct ?? "n/a"}%.`
    );
  }

  const contextBlock = lines.join("\n").slice(0, 1400);

  return {
    memory_enabled: true,
    used: hasMeaningfulMemory && contextBlock.length > 0,
    items: selected.map((s) => ({
      id: s.row.id,
      category: s.row.category,
      subject: s.row.subject,
      topic: s.row.topic,
      title: s.row.title,
      content: s.row.content,
      status: s.row.status,
      relevance_score: s.score,
      reasons: s.reasons,
      updated_at: s.row.updated_at,
    })),
    mistake_alerts: relevantMistakes.map((m) => ({
      subject: m.subject,
      topic: m.topic,
      status: m.status,
      incorrect_count: m.incorrect_count,
      last_accuracy_pct: m.last_accuracy_pct,
    })),
    preferred_style: settings.preferred_explanation_style || "",
    contextBlock,
  };
}

export async function getMistakePatterns(userId, { subject = "" } = {}) {
  const uid = Number(userId);
  if (subject && subject.trim()) {
    return db
      .prepare(
        `SELECT * FROM concept_mistake_tracker
         WHERE user_id = ? AND LOWER(subject) = LOWER(?)
         ORDER BY CASE status
           WHEN 'recurring_difficulty' THEN 0
           WHEN 'isolated_mistake' THEN 1
           WHEN 'improving' THEN 2
           ELSE 3 END, updated_at DESC`
      )
      .all(uid, subject.trim());
  }
  return db
    .prepare(
      `SELECT * FROM concept_mistake_tracker
       WHERE user_id = ?
       ORDER BY CASE status
         WHEN 'recurring_difficulty' THEN 0
         WHEN 'isolated_mistake' THEN 1
         WHEN 'improving' THEN 2
         ELSE 3 END, updated_at DESC`
    )
    .all(uid);
}

/**
 * Portable JSON Export (NO email, NO password hash, NO internal user_id, NO tokens).
 */
export async function exportStudentMemory(userId) {
  const uid = Number(userId);
  const settings = await getUserMemorySettings(uid);
  const memoryRows = await db
    .prepare(
      `SELECT category, memory_key, subject, topic, title, content, tags_json,
              source_type, confidence_score, evidence_count, status, schema_version,
              created_at, updated_at
       FROM student_memories WHERE user_id = ? ORDER BY category ASC, updated_at DESC`
    )
    .all(uid);
  const memories = memoryRows.map((m) => ({
    category: m.category,
    memory_key: m.memory_key,
    subject: m.subject,
    topic: m.topic,
    title: m.title,
    content: m.content,
    tags: safeJsonParse(m.tags_json, []),
    source_type: m.source_type,
    confidence_score: m.confidence_score,
    evidence_count: m.evidence_count,
    status: m.status,
    schema_version: m.schema_version || MEMORY_SCHEMA_VERSION,
    created_at: m.created_at,
    updated_at: m.updated_at,
  }));

  const mistakePatterns = await db
    .prepare(
      `SELECT subject, topic, concept_key, total_attempts, correct_count, incorrect_count,
              consecutive_correct, last_accuracy_pct, last_question, last_explanation, status,
              last_incorrect_at, last_correct_at, created_at, updated_at
       FROM concept_mistake_tracker WHERE user_id = ? ORDER BY updated_at DESC`
    )
    .all(uid);

  const timelineRows = await db
    .prepare(
      `SELECT event_type, subject, topic, title, summary, source_type, metadata_json, created_at
       FROM memory_timeline WHERE user_id = ? ORDER BY created_at DESC LIMIT 250`
    )
    .all(uid);
  const timeline = timelineRows.map((t) => ({
    event_type: t.event_type,
    subject: t.subject,
    topic: t.topic,
    title: t.title,
    summary: t.summary,
    source_type: t.source_type,
    metadata: safeJsonParse(t.metadata_json, {}),
    created_at: t.created_at,
  }));

  return {
    format: MEMORY_EXPORT_FORMAT,
    schema_version: MEMORY_SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    app: "DOUBT2QUEST",
    preferences: {
      memory_enabled: settings.memory_enabled,
      preferred_explanation_style: settings.preferred_explanation_style,
    },
    counts: {
      memories: memories.length,
      mistake_patterns: mistakePatterns.length,
      timeline_events: timeline.length,
    },
    memories,
    mistake_patterns: mistakePatterns,
    timeline,
  };
}

const VALID_MISTAKE_STATUSES = new Set([
  "isolated_mistake",
  "recurring_difficulty",
  "improving",
  "resolved",
  "mastered",
  "aligned",
]);

export function validateMemoryImportPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, error: "Import file must be a JSON object." };
  }
  if (payload.format !== MEMORY_EXPORT_FORMAT) {
    return {
      valid: false,
      error: `Unsupported memory format. Expected "${MEMORY_EXPORT_FORMAT}".`,
    };
  }
  if (String(payload.schema_version || "") !== MEMORY_SCHEMA_VERSION) {
    return {
      valid: false,
      error: `Unsupported schema version "${payload.schema_version}". Expected "${MEMORY_SCHEMA_VERSION}".`,
    };
  }
  if (!Array.isArray(payload.memories)) {
    return { valid: false, error: "Import payload is missing a valid memories array." };
  }
  if (payload.memories.length > 500) {
    return { valid: false, error: "Import exceeds the safety limit of 500 memories per file." };
  }

  const sanitizedMemories = [];
  for (const raw of payload.memories) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    // Block cross-account private identifiers from being injected
    const cat = String(raw.category || "").toLowerCase();
    if (!VALID_MEMORY_CATEGORIES.has(cat)) continue;
    const title = sanitizeMemoryText(raw.title || "", 160);
    const content = sanitizeMemoryText(raw.content || "", 900);
    if (title.length < 2 || content.length < 3) continue;
    const subject = sanitizeMemoryText(raw.subject || "", 80);
    const topic = sanitizeMemoryText(raw.topic || "", 120);
    const memoryKey =
      sanitizeMemoryText(raw.memory_key || "", 160) ||
      `${cat}:${normalizeKeyPart(subject)}:${normalizeKeyPart(topic)}:${normalizeKeyPart(title)}`;
    sanitizedMemories.push({
      category: cat,
      memory_key: memoryKey,
      subject,
      topic,
      title,
      content,
      tags: Array.isArray(raw.tags)
        ? raw.tags.map((t) => sanitizeMemoryText(t, 40)).filter(Boolean).slice(0, 12)
        : [],
      source_type: "imported",
      source_id: "import",
      confidence_score: Math.min(1, Math.max(0.1, Number(raw.confidence_score) || 0.7)),
      evidence_count: Math.min(50, Math.max(1, Math.round(Number(raw.evidence_count) || 1))),
      status: sanitizeMemoryText(raw.status || "active", 40),
      created_at: typeof raw.created_at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(raw.created_at)
        ? raw.created_at
        : new Date().toISOString(),
      updated_at: typeof raw.updated_at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(raw.updated_at)
        ? raw.updated_at
        : new Date().toISOString(),
    });
  }

  const sanitizedMistakes = [];
  if (Array.isArray(payload.mistake_patterns)) {
    for (const raw of payload.mistake_patterns.slice(0, 200)) {
      if (!raw || typeof raw !== "object") continue;
      const subject = sanitizeMemoryText(raw.subject || "", 80);
      const topic = sanitizeMemoryText(raw.topic || "", 120);
      if (!subject || !topic) continue;
      const conceptKey =
        sanitizeMemoryText(raw.concept_key || "", 140) ||
        `${normalizeKeyPart(subject)}::${normalizeKeyPart(topic)}`;
      sanitizedMistakes.push({
        subject,
        topic,
        concept_key: conceptKey,
        total_attempts: Math.max(0, Math.round(Number(raw.total_attempts) || 0)),
        correct_count: Math.max(0, Math.round(Number(raw.correct_count) || 0)),
        incorrect_count: Math.max(0, Math.round(Number(raw.incorrect_count) || 0)),
        consecutive_correct: Math.max(0, Math.round(Number(raw.consecutive_correct) || 0)),
        last_accuracy_pct:
          raw.last_accuracy_pct === null || raw.last_accuracy_pct === undefined
            ? null
            : Math.min(100, Math.max(0, Math.round(Number(raw.last_accuracy_pct) || 0))),
        last_question: sanitizeMemoryText(raw.last_question || "", 240),
        last_explanation: sanitizeMemoryText(raw.last_explanation || "", 320),
        status: VALID_MISTAKE_STATUSES.has(raw.status) ? raw.status : "isolated_mistake",
        created_at: typeof raw.created_at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(raw.created_at)
          ? raw.created_at
          : new Date().toISOString(),
        updated_at: typeof raw.updated_at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(raw.updated_at)
          ? raw.updated_at
          : new Date().toISOString(),
      });
    }
  }

  const sanitizedTimeline = [];
  if (Array.isArray(payload.timeline)) {
    for (const raw of payload.timeline.slice(0, 250)) {
      if (!raw || typeof raw !== "object") continue;
      const title = sanitizeMemoryText(raw.title || "", 160);
      if (!title) continue;
      sanitizedTimeline.push({
        event_type: sanitizeMemoryText(raw.event_type || "imported_event", 50),
        subject: sanitizeMemoryText(raw.subject || "", 80),
        topic: sanitizeMemoryText(raw.topic || "", 120),
        title,
        summary: sanitizeMemoryText(raw.summary || "", 400),
        source_type: "imported",
        metadata: {},
        created_at: typeof raw.created_at === "string" && /^\d{4}-\d{2}-\d{2}T/.test(raw.created_at)
          ? raw.created_at
          : new Date().toISOString(),
      });
    }
  }

  return {
    valid: true,
    format: payload.format,
    schema_version: payload.schema_version,
    exported_at: payload.exported_at || null,
    preferences:
      payload.preferences && typeof payload.preferences === "object"
        ? {
            preferred_explanation_style: VALID_EXPLANATION_STYLES.has(
              String(payload.preferences.preferred_explanation_style || "")
            )
              ? String(payload.preferences.preferred_explanation_style || "")
              : "",
          }
        : null,
    memories: sanitizedMemories,
    mistake_patterns: sanitizedMistakes,
    timeline: sanitizedTimeline,
  };
}

export async function previewMemoryImport(userId, payload) {
  const uid = Number(userId);
  const validated = validateMemoryImportPayload(payload);
  if (!validated.valid) return validated;

  const existingKeysRows = await db.prepare("SELECT memory_key FROM student_memories WHERE user_id = ?").all(uid);
  const existingKeys = new Set(existingKeysRows.map((r) => r.memory_key));
  const existingMistakesRows = await db.prepare("SELECT concept_key FROM concept_mistake_tracker WHERE user_id = ?").all(uid);
  const existingMistakes = new Set(existingMistakesRows.map((r) => r.concept_key));

  const newMemories = validated.memories.filter((m) => !existingKeys.has(m.memory_key)).length;
  const duplicateMemories = validated.memories.length - newMemories;
  const newMistakes = validated.mistake_patterns.filter((m) => !existingMistakes.has(m.concept_key)).length;

  return {
    valid: true,
    schema_version: validated.schema_version,
    exported_at: validated.exported_at,
    summary: {
      memories_total: validated.memories.length,
      memories_new: newMemories,
      memories_duplicate: duplicateMemories,
      mistake_patterns_total: validated.mistake_patterns.length,
      mistake_patterns_new: newMistakes,
      timeline_events_total: validated.timeline.length,
      categories: {
        profile: validated.memories.filter((m) => m.category === "profile").length,
        history: validated.memories.filter((m) => m.category === "history").length,
        knowledge: validated.memories.filter((m) => m.category === "knowledge").length,
        interaction: validated.memories.filter((m) => m.category === "interaction").length,
      },
    },
    preview_items: validated.memories.slice(0, 8).map((m) => ({
      category: m.category,
      subject: m.subject,
      topic: m.topic,
      title: m.title,
      duplicate: existingKeys.has(m.memory_key),
    })),
  };
}

export async function importStudentMemory(userId, payload, { mode = "merge", confirmReplace = false } = {}) {
  const uid = Number(userId);
  const validated = validateMemoryImportPayload(payload);
  if (!validated.valid) return validated;

  if (mode === "replace" && !confirmReplace) {
    return {
      valid: false,
      error: "Explicit confirmation (confirm_replace: true) is required before replacing existing memory.",
    };
  }

  const nowIso = new Date().toISOString();
  const result = await withTransaction(async () => {
    if (mode === "replace") {
      await db.prepare("DELETE FROM student_memories WHERE user_id = ?").run(uid);
      await db.prepare("DELETE FROM concept_mistake_tracker WHERE user_id = ?").run(uid);
      await db.prepare("DELETE FROM memory_timeline WHERE user_id = ?").run(uid);
    }

    let memoriesAdded = 0;
    let memoriesSkipped = 0;
    let mistakesAdded = 0;
    let mistakesSkipped = 0;
    let timelineAdded = 0;

    for (const m of validated.memories) {
      const exists = await db
        .prepare("SELECT id FROM student_memories WHERE user_id = ? AND memory_key = ?")
        .get(uid, m.memory_key);
      if (exists) {
        memoriesSkipped += 1;
        continue;
      }
      await db.prepare(
        `INSERT INTO student_memories (
           user_id, category, memory_key, subject, topic, title, content, tags_json,
           source_type, source_id, confidence_score, evidence_count, status, schema_version,
           retrieval_count, last_retrieved_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'imported', 'import', ?, ?, ?, ?, 0, NULL, ?, ?)`
      ).run(
        uid,
        m.category,
        m.memory_key,
        m.subject,
        m.topic,
        m.title,
        m.content,
        JSON.stringify(m.tags),
        m.confidence_score,
        m.evidence_count,
        m.status,
        MEMORY_SCHEMA_VERSION,
        m.created_at,
        m.updated_at
      );
      memoriesAdded += 1;
    }

    for (const mk of validated.mistake_patterns) {
      const exists = await db
        .prepare("SELECT id FROM concept_mistake_tracker WHERE user_id = ? AND concept_key = ?")
        .get(uid, mk.concept_key);
      if (exists) {
        mistakesSkipped += 1;
        continue;
      }
      await db.prepare(
        `INSERT INTO concept_mistake_tracker (
           user_id, subject, topic, concept_key, total_attempts, correct_count, incorrect_count,
           consecutive_correct, last_accuracy_pct, last_question, last_explanation, status,
           created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uid,
        mk.subject,
        mk.topic,
        mk.concept_key,
        mk.total_attempts,
        mk.correct_count,
        mk.incorrect_count,
        mk.consecutive_correct,
        mk.last_accuracy_pct,
        mk.last_question,
        mk.last_explanation,
        mk.status,
        mk.created_at,
        mk.updated_at
      );
      mistakesAdded += 1;
    }

    // Deduplicate timeline events by (event_type, title, created_at)
    for (const t of validated.timeline) {
      const exists = await db
        .prepare("SELECT id FROM memory_timeline WHERE user_id = ? AND event_type = ? AND title = ? AND created_at = ?")
        .get(uid, t.event_type, t.title, t.created_at);
      if (exists) continue;
      await db.prepare(
        `INSERT INTO memory_timeline (
           user_id, event_type, subject, topic, title, summary, source_type, source_id, metadata_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'imported', 'import', '{}', ?)`
      ).run(uid, t.event_type, t.subject, t.topic, t.title, t.summary, t.created_at);
      timelineAdded += 1;
    }

    if (validated.preferences?.preferred_explanation_style) {
      await db.prepare("UPDATE users SET preferred_explanation_style = ? WHERE id = ?").run(
        validated.preferences.preferred_explanation_style,
        uid
      );
    }

    await db.prepare(
      `INSERT INTO memory_timeline (user_id, event_type, subject, topic, title, summary, source_type, source_id, metadata_json, created_at)
       VALUES (?, 'memory_imported', 'Memory', 'Portable Backup', 'Imported portable memory', ?, 'import', 'import', '{}', ?)`
    ).run(
      uid,
      `Mode: ${mode}. Added ${memoriesAdded} memories, skipped ${memoriesSkipped} duplicates, added ${mistakesAdded} mistake patterns.`,
      nowIso
    );

    return {
      memories_added: memoriesAdded,
      memories_skipped_duplicates: memoriesSkipped,
      mistake_patterns_added: mistakesAdded,
      mistake_patterns_skipped_duplicates: mistakesSkipped,
      timeline_events_added: timelineAdded,
    };
  });

  return { valid: true, mode, ...result };
}

export async function deleteSingleMemory(userId, memoryId) {
  const res = await db
    .prepare("DELETE FROM student_memories WHERE id = ? AND user_id = ?")
    .run(Number(memoryId), Number(userId));
  return res.changes > 0;
}

export async function clearMemoryCategory(userId, category) {
  if (!VALID_MEMORY_CATEGORIES.has(category)) return -1;
  const uid = Number(userId);
  const res = await db
    .prepare("DELETE FROM student_memories WHERE user_id = ? AND category = ?")
    .run(uid, category);
  if (category === "knowledge") {
    await db.prepare("DELETE FROM concept_mistake_tracker WHERE user_id = ?").run(uid);
  }
  return Number(res.changes || 0);
}

export async function clearAllUserMemory(userId) {
  const uid = Number(userId);
  return withTransaction(async () => {
    const m = await db.prepare("DELETE FROM student_memories WHERE user_id = ?").run(uid);
    const t = await db.prepare("DELETE FROM memory_timeline WHERE user_id = ?").run(uid);
    const k = await db.prepare("DELETE FROM concept_mistake_tracker WHERE user_id = ?").run(uid);
    return {
      memories_deleted: Number(m.changes || 0),
      timeline_deleted: Number(t.changes || 0),
      mistake_patterns_deleted: Number(k.changes || 0),
    };
  });
}

export async function getMemorySummaryStats(userId) {
  const uid = Number(userId);
  const counts = await db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN category = 'profile' THEN 1 ELSE 0 END) AS profile,
         SUM(CASE WHEN category = 'history' THEN 1 ELSE 0 END) AS history,
         SUM(CASE WHEN category = 'knowledge' THEN 1 ELSE 0 END) AS knowledge,
         SUM(CASE WHEN category = 'interaction' THEN 1 ELSE 0 END) AS interaction,
         SUM(retrieval_count) AS total_retrievals
       FROM student_memories WHERE user_id = ?`
    )
    .get(uid);
  const mistakeCounts = await db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'recurring_difficulty' THEN 1 ELSE 0 END) AS recurring,
         SUM(CASE WHEN status = 'isolated_mistake' THEN 1 ELSE 0 END) AS isolated,
         SUM(CASE WHEN status = 'improving' THEN 1 ELSE 0 END) AS improving,
         SUM(CASE WHEN status IN ('resolved', 'mastered') THEN 1 ELSE 0 END) AS resolved
       FROM concept_mistake_tracker WHERE user_id = ?`
    )
    .get(uid);
  const timelineTotal = (await db.prepare("SELECT COUNT(*) AS c FROM memory_timeline WHERE user_id = ?").get(uid))?.c || 0;
  const settings = await getUserMemorySettings(uid);

  return {
    memory_enabled: settings.memory_enabled,
    preferred_explanation_style: settings.preferred_explanation_style,
    total_memories: Number(counts?.total || 0),
    total_retrievals: Number(counts?.total_retrievals || 0),
    timeline_events: Number(timelineTotal),
    by_category: {
      profile: Number(counts?.profile || 0),
      history: Number(counts?.history || 0),
      knowledge: Number(counts?.knowledge || 0),
      interaction: Number(counts?.interaction || 0),
    },
    mistakes: {
      total: Number(mistakeCounts?.total || 0),
      recurring_difficulty: Number(mistakeCounts?.recurring || 0),
      isolated_mistake: Number(mistakeCounts?.isolated || 0),
      improving: Number(mistakeCounts?.improving || 0),
      resolved: Number(mistakeCounts?.resolved || 0),
    },
  };
}
