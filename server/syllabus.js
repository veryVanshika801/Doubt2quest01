import { createAsyncRouter } from "./async-router.js";
import { requireAuth, sanitizeAcademicMeta } from "./auth.js";
import {
  AIServiceError,
  generateSyllabusRecommendations,
  getAiStatus,
  isAiConfigured,
} from "./ai.js";
import { db, withTransaction } from "./db.js";
import { awardXpOnce, logActivity, safeJsonParse, toPublicUser, updateUserProfile } from "./store.js";
import { getTrackDefinition, listCatalogSummary } from "./syllabus-catalog.js";
import {
  buildAcademicProfileSummary,
  buildChapterStructure,
  buildLearningRoute,
  buildSyllabusQuiz,
  computeMasteryStatus,
  getTopicIntel,
  makeStableTopicId,
} from "./syllabus-engine.js";
import {
  getMistakePatterns,
  isMemoryEnabled,
  recordSyllabusMemory,
  retrieveRelevantMemories,
} from "./memory-engine.js";

const VALID_STATUSES = new Set(["pending", "in_progress", "completed"]);
const VALID_TRACK_CODES = new Set([
  "custom",
  "cbse_11",
  "cbse_12",
  "btech_cse",
  "btech_aiml",
  "btech_ece",
  "btech_mech",
  "bca",
  "bsc",
  "jee_main",
  "jee_advanced",
  "neet_ug",
]);

const JAVA_DSA_SUBJECT = "Java Programming (DSA)";
const JAVA_DSA_CHAPTER = "Beginner Java Progression";
const JAVA_DSA_TOPICS = [
  {
    order_index: 1,
    title: "Arrays",
    notes: "1D & 2D arrays, traversal, prefix sums, and in-place updates in Java.",
  },
  {
    order_index: 2,
    title: "Searching",
    notes: "Linear search, binary search, search space boundaries, and time complexity.",
  },
  {
    order_index: 3,
    title: "Sorting",
    notes: "Bubble, selection, insertion, merge sort, and quick sort fundamentals.",
  },
  {
    order_index: 4,
    title: "Linked Lists",
    notes: "Singly/doubly linked nodes, pointer manipulation, insertion, deletion, and reversal.",
  },
  {
    order_index: 5,
    title: "Recursion",
    notes: "Base cases, call stack trace, divide-and-conquer, and recurrence intuition.",
  },
];

function normKey(subject, topic) {
  return `${String(subject || "").trim()}::${String(topic || "").trim()}`.toLowerCase();
}

const VALID_MASTERY_FILTERS = new Set(["mastered", "completed", "needs_revision", "in_progress", "not_started"]);

export async function buildEnrichedSyllabus(userId, options = {}) {
  const uid = Number(userId);
  const userRow = await db
    .prepare("SELECT id, active_track, academic_meta_json, preferred_subjects_json, learning_level FROM users WHERE id = ?")
    .get(uid);
  const activeTrack = userRow?.active_track || "custom";
  const academicMeta = safeJsonParse(userRow?.academic_meta_json, {});
  const preferredSubjects = safeJsonParse(userRow?.preferred_subjects_json, []);
  const trackFilter =
    typeof options.track === "string" && options.track.trim()
      ? options.track.trim().toLowerCase()
      : "all";
  const rawStatusFilter =
    typeof options.status === "string" ? options.status.trim().toLowerCase() : "";
  const statusFilter = VALID_STATUSES.has(rawStatusFilter) ? rawStatusFilter : "";
  const masteryFilter = VALID_MASTERY_FILTERS.has(rawStatusFilter) ? rawStatusFilter : "";
  const queryFilter =
    typeof options.q === "string" ? options.q.trim().toLowerCase() : "";

  const allSubjects = await db
    .prepare("SELECT * FROM syllabus_subjects WHERE user_id = ? ORDER BY name ASC")
    .all(uid);

  const subjects =
    trackFilter && trackFilter !== "all"
      ? allSubjects.filter((s) => (s.track_code || "custom") === trackFilter)
      : allSubjects;

  const subjectIds = new Set(subjects.map((s) => s.id));

  const topicsAllUnfiltered = await db
    .prepare(
      `SELECT st.id, st.subject_id, st.chapter, st.title, st.status, st.order_index, st.notes,
              st.track_code, st.subtopics, st.difficulty_label, st.resource_type,
              st.created_at, st.updated_at, ss.name AS subject_name, ss.track_code AS subject_track
       FROM syllabus_topics st
       JOIN syllabus_subjects ss ON ss.id = st.subject_id
       WHERE st.user_id = ?
       ORDER BY st.subject_id ASC, st.order_index ASC, st.chapter ASC, st.id ASC`
    )
    .all(uid);

  // Per-track progress summary across ALL saved user records (switching tracks never hides/loses other tracks)
  const trackStatsMap = new Map();
  for (const s of allSubjects) {
    const code = s.track_code || "custom";
    if (!trackStatsMap.has(code)) {
      const def = getTrackDefinition(code);
      trackStatsMap.set(code, {
        track_code: code,
        name: def ? def.short_name : "Custom / Personal",
        subjects: 0,
        total_topics: 0,
        completed_topics: 0,
        in_progress_topics: 0,
      });
    }
    trackStatsMap.get(code).subjects += 1;
  }
  for (const t of topicsAllUnfiltered) {
    const code = t.subject_track || t.track_code || "custom";
    if (!trackStatsMap.has(code)) continue;
    const entry = trackStatsMap.get(code);
    entry.total_topics += 1;
    if (t.status === "completed") entry.completed_topics += 1;
    else if (t.status === "in_progress") entry.in_progress_topics += 1;
  }
  const tracksSummary = Array.from(trackStatsMap.values()).map((tr) => ({
    ...tr,
    completion_pct: tr.total_topics ? Math.round((tr.completed_topics / tr.total_topics) * 100) : 0,
  }));

  const topicsAll = topicsAllUnfiltered.filter((t) => {
    if (!subjectIds.has(t.subject_id)) return false;
    if (statusFilter && t.status !== statusFilter) return false;
    if (queryFilter) {
      const hay = `${t.subject_name} ${t.chapter} ${t.title} ${t.subtopics || ""} ${t.notes || ""}`.toLowerCase();
      if (!hay.includes(queryFilter)) return false;
    }
    return true;
  });

  // Aggregate real linked learning records for the authenticated user
  const quizRows = await db
    .prepare(
      `SELECT q.subject, q.topic, ROUND(AVG(qa.accuracy_pct)) AS avg_score, COUNT(*) AS attempts
       FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ?
       GROUP BY LOWER(q.subject), LOWER(q.topic)`
    )
    .all(uid);
  const quizMap = new Map(quizRows.map((r) => [normKey(r.subject, r.topic), r]));

  const doubtRows = await db
    .prepare(
      `SELECT subject, COALESCE(NULLIF(TRIM(topic), ''), '') AS topic, COUNT(*) AS c
       FROM doubts WHERE user_id = ? AND parent_doubt_id IS NULL
       GROUP BY LOWER(subject), LOWER(COALESCE(NULLIF(TRIM(topic), ''), ''))`
    )
    .all(uid);
  const doubtMap = new Map();
  for (const r of doubtRows) {
    if (r.topic) doubtMap.set(normKey(r.subject, r.topic), Number(r.c || 0));
  }

  const cardRows = await db
    .prepare(
      `SELECT subject, COALESCE(NULLIF(TRIM(topic), ''), '') AS topic,
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'difficult' THEN 1 ELSE 0 END) AS difficult
       FROM flashcards WHERE user_id = ?
       GROUP BY LOWER(subject), LOWER(COALESCE(NULLIF(TRIM(topic), ''), ''))`
    )
    .all(uid);
  const cardMap = new Map();
  for (const r of cardRows) {
    if (r.topic) {
      cardMap.set(normKey(r.subject, r.topic), {
        total: Number(r.total || 0),
        difficult: Number(r.difficult || 0),
      });
    }
  }

  const questRows = await db
    .prepare(
      `SELECT subject, topic, COUNT(*) AS total,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS done
       FROM quests WHERE user_id = ?
       GROUP BY LOWER(subject), LOWER(topic)`
    )
    .all(uid);
  const questMap = new Map(
    questRows.map((r) => [
      normKey(r.subject, r.topic),
      { total: Number(r.total || 0), done: Number(r.done || 0) },
    ])
  );

  const taskRows = await db
    .prepare(
      `SELECT subject, COALESCE(NULLIF(TRIM(topic), ''), title) AS topic, COUNT(*) AS total,
              SUM(CASE WHEN is_completed = 0 THEN 1 ELSE 0 END) AS open_count
       FROM study_tasks WHERE user_id = ?
       GROUP BY LOWER(subject), LOWER(COALESCE(NULLIF(TRIM(topic), ''), title))`
    )
    .all(uid);
  const taskMap = new Map(
    taskRows.map((r) => [
      normKey(r.subject, r.topic),
      { total: Number(r.total || 0), open: Number(r.open_count || 0) },
    ])
  );

  const confRows = await db
    .prepare(
      `SELECT c1.subject, c1.topic, c1.confidence_level
       FROM confidence_records c1
       INNER JOIN (
         SELECT LOWER(subject) AS s, LOWER(topic) AS t, MAX(id) AS max_id
         FROM confidence_records WHERE user_id = ?
         GROUP BY LOWER(subject), LOWER(topic)
       ) c2 ON c1.id = c2.max_id`
    )
    .all(uid);
  const confMap = new Map(confRows.map((r) => [normKey(r.subject, r.topic), Number(r.confidence_level)]));

  const revRows = await db
    .prepare("SELECT subject, topic FROM revision_completions WHERE user_id = ?")
    .all(uid);
  const revSet = new Set(revRows.map((r) => normKey(r.subject, r.topic)));

  let mistakeMap = new Map();
  try {
    const mpRows = await getMistakePatterns(uid);
    mistakeMap = new Map(mpRows.map((m) => [normKey(m.subject, m.topic), m]));
  } catch {
    mistakeMap = new Map();
  }

  const topicsBySubject = new Map();
  const attentionQueue = [];
  let overallTotal = 0;
  let overallCompleted = 0;
  let overallInProgress = 0;
  let overallAttention = 0;

  for (const t of topicsAll) {
    const key = normKey(t.subject_name, t.title);
    const quiz = quizMap.get(key) || null;
    const cards = cardMap.get(key) || { total: 0, difficult: 0 };
    const quests = questMap.get(key) || { total: 0, done: 0 };
    const tasks = taskMap.get(key) || { total: 0, open: 0 };
    const doubts = doubtMap.get(key) || 0;
    const conf = confMap.has(key) ? confMap.get(key) : null;
    const hasRevision = revSet.has(key);
    const mistake = mistakeMap.get(key) || null;
    const mistakeStatus = mistake?.status || null;
    const masteryStatus = computeMasteryStatus({
      status: t.status,
      quizAvg: quiz ? Number(quiz.avg_score) : null,
      quizAttempts: quiz ? Number(quiz.attempts) : 0,
      confidenceLevel: conf,
      difficultFlashcards: cards.difficult,
      hasRevision,
      mistakeStatus,
    });

    const attentionReasons = [];
    if (mistakeStatus === "recurring_difficulty") {
      attentionReasons.push(`Recurring difficulty (${mistake.incorrect_count}x missed)`);
    }
    if (quiz && Number(quiz.avg_score) < 60) {
      attentionReasons.push(`Low quiz avg (${Math.round(Number(quiz.avg_score))}%)`);
    }
    if (conf !== null && conf <= 2) {
      attentionReasons.push(`Low confidence (${conf}/5)`);
    }
    if (conf !== null && quiz && conf * 20 - Number(quiz.avg_score) >= 20) {
      attentionReasons.push(`Overconfidence gap (${conf}/5 vs ${Math.round(Number(quiz.avg_score))}%)`);
    }
    if (cards.difficult > 0) {
      attentionReasons.push(`${cards.difficult} difficult flashcard${cards.difficult === 1 ? "" : "s"}`);
    }
    if (t.status === "in_progress" && attentionReasons.length === 0) {
      attentionReasons.push("Currently in progress");
    }

    if (masteryFilter && masteryStatus !== masteryFilter) {
      continue;
    }

    const needsAttention = masteryStatus === "needs_revision";

    overallTotal += 1;
    if (t.status === "completed") overallCompleted += 1;
    else if (t.status === "in_progress") overallInProgress += 1;
    if (needsAttention) overallAttention += 1;

    const stableId = makeStableTopicId({
      trackCode: t.track_code || t.subject_track || "custom",
      subject: t.subject_name,
      chapter: t.chapter,
      title: t.title,
    });

    const enriched = {
      id: t.id,
      stable_id: stableId,
      subject_id: t.subject_id,
      subject_name: t.subject_name,
      chapter: t.chapter,
      title: t.title,
      status: t.status,
      mastery_status: masteryStatus,
      mistake_status: mistakeStatus,
      has_revision: hasRevision,
      order_index: Number(t.order_index || 0),
      notes: t.notes || "",
      track_code: t.track_code || t.subject_track || "custom",
      subtopics: t.subtopics || "",
      difficulty_label: t.difficulty_label || "",
      resource_type: t.resource_type || "",
      created_at: t.created_at,
      updated_at: t.updated_at,
      quiz_avg: quiz ? Math.round(Number(quiz.avg_score)) : null,
      quiz_attempts: quiz ? Number(quiz.attempts) : 0,
      doubt_count: doubts,
      flashcard_count: cards.total,
      difficult_flashcards: cards.difficult,
      quest_count: quests.total,
      quests_completed: quests.done,
      planned_tasks: tasks.total,
      open_tasks: tasks.open,
      confidence_level: conf,
      needs_attention: needsAttention,
      attention_reasons: attentionReasons,
    };

    if (!topicsBySubject.has(t.subject_id)) topicsBySubject.set(t.subject_id, []);
    topicsBySubject.get(t.subject_id).push(enriched);

    if (needsAttention || t.status !== "completed") {
      const score =
        (needsAttention ? 100 : 0) +
        (quiz && Number(quiz.avg_score) < 60 ? 50 - Number(quiz.avg_score) / 2 : 0) +
        (conf !== null && conf <= 2 ? 30 - conf * 5 : 0) +
        cards.difficult * 10 +
        (t.status === "in_progress" ? 20 : 5);
      attentionQueue.push({
        id: t.id,
        subject: t.subject_name,
        chapter: t.chapter,
        topic: t.title,
        status: t.status,
        needs_attention: needsAttention,
        priority: needsAttention ? "High" : t.status === "in_progress" ? "Medium" : "Low",
        reasons: attentionReasons.length ? attentionReasons : ["Not started yet"],
        priority_score: score,
      });
    }
  }

  attentionQueue.sort((a, b) => b.priority_score - a.priority_score);

  const enrichedSubjects = subjects.map((sub) => {
    const topics = topicsBySubject.get(sub.id) || [];
    const completed = topics.filter((t) => t.status === "completed").length;
    const inProgress = topics.filter((t) => t.status === "in_progress").length;
    const pending = topics.length - completed - inProgress;
    const attention = topics.filter((t) => t.needs_attention).length;
    const mastered = topics.filter((t) => t.mastery_status === "mastered").length;
    const pct = topics.length > 0 ? Math.round((completed / topics.length) * 100) : 0;
    const chapters = buildChapterStructure({
      subject: sub.name,
      topics,
      trackCode: sub.track_code || activeTrack || "custom",
    });

    return {
      id: sub.id,
      name: sub.name,
      track_code: sub.track_code || "custom",
      source_pdf_id: sub.source_pdf_id || null,
      source_note: sub.source_note || "",
      exam_date: sub.exam_date || "",
      chapter_count: chapters.length,
      total_topics: topics.length,
      completed_topics: completed,
      in_progress_topics: inProgress,
      pending_topics: pending,
      mastered_topics: mastered,
      needs_revision_topics: attention,
      attention_topics: attention,
      completion_pct: pct,
      chapters,
      topics,
    };
  });

  const allEnrichedTopics = enrichedSubjects.flatMap((s) => s.topics);
  const recentlyStudiedTopics = allEnrichedTopics
    .filter((t) => t.status !== "pending" || t.quiz_attempts > 0 || t.doubt_count > 0 || t.quest_count > 0)
    .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")))
    .slice(0, 5)
    .map((t) => ({
      id: t.id,
      stable_id: t.stable_id,
      subject: t.subject_name,
      chapter: t.chapter,
      topic: t.title,
      status: t.status,
      mastery_status: t.mastery_status,
      updated_at: t.updated_at,
    }));

  const dueForRevision = attentionQueue
    .filter((item) => item.needs_attention)
    .slice(0, 6);

  const nextActivityCandidate =
    dueForRevision[0] ||
    attentionQueue.find((i) => i.status === "in_progress") ||
    attentionQueue[0] ||
    null;

  const nextLearningActivity = nextActivityCandidate
    ? {
        subject: nextActivityCandidate.subject,
        chapter: nextActivityCandidate.chapter,
        topic: nextActivityCandidate.topic,
        priority: nextActivityCandidate.priority,
        reason: nextActivityCandidate.reasons[0] || "Next in your syllabus",
        recommended_action: nextActivityCandidate.needs_attention
          ? "Revision Quiz"
          : nextActivityCandidate.status === "in_progress"
            ? "Practice Quiz"
            : "Learn Topic / Quest",
      }
    : null;

  const javaSubject = enrichedSubjects.find(
    (s) => s.name.toLowerCase() === JAVA_DSA_SUBJECT.toLowerCase()
  );
  const javaHasAll =
    Boolean(javaSubject) &&
    JAVA_DSA_TOPICS.every((jt) =>
      javaSubject.topics.some((t) => t.title.toLowerCase() === jt.title.toLowerCase())
    );

  const activeTrackDef = getTrackDefinition(activeTrack);
  const academicProfile = buildAcademicProfileSummary({
    user: {
      active_track: activeTrack,
      academic_meta: academicMeta,
      preferred_subjects: preferredSubjects,
    },
    subjects: enrichedSubjects,
  });

  const learningRoute = buildLearningRoute({
    user: {
      active_track: activeTrack,
      academic_meta: academicMeta,
    },
    subjects: enrichedSubjects,
  });

  const totalChapters = enrichedSubjects.reduce((sum, s) => sum + (s.chapter_count || 0), 0);
  const totalMastered = enrichedSubjects.reduce((sum, s) => sum + (s.mastered_topics || 0), 0);

  return {
    active_track: activeTrack,
    active_track_info: activeTrackDef
      ? {
          code: activeTrackDef.code,
          name: activeTrackDef.name,
          short_name: activeTrackDef.short_name,
          session: activeTrackDef.session,
          source: activeTrackDef.source,
          verification_status: activeTrackDef.verification_status,
          disclaimer: activeTrackDef.disclaimer,
        }
      : null,
    academic_profile: academicProfile,
    track_filter: trackFilter,
    tracks_summary: tracksSummary,
    learning_route: learningRoute,
    overall: {
      total_subjects: enrichedSubjects.length,
      total_chapters: totalChapters,
      total_topics: overallTotal,
      completed_topics: overallCompleted,
      in_progress_topics: overallInProgress,
      pending_topics: overallTotal - overallCompleted - overallInProgress,
      attention_topics: overallAttention,
      needs_revision_topics: overallAttention,
      mastered_topics: totalMastered,
      completion_pct: overallTotal > 0 ? Math.round((overallCompleted / overallTotal) * 100) : 0,
    },
    subjects: enrichedSubjects,
    recently_studied_topics: recentlyStudiedTopics,
    due_for_revision: dueForRevision,
    next_learning_activity: nextLearningActivity,
    attention_queue: attentionQueue.slice(0, 12),
    java_starter_loaded: javaHasAll,
    java_starter_progression: JAVA_DSA_TOPICS.map((t) => t.title),
    ai_configured: isAiConfigured(),
    ai_status: getAiStatus(),
  };
}

function buildDeterministicRecommendations(data) {
  const sequence = data.attention_queue.slice(0, 6).map((item) => {
    let suggestedAction = "Ask a Doubt or create a Quest";
    if (item.reasons.some((r) => r.startsWith("Low quiz"))) {
      suggestedAction = "Retake a Quiz after reviewing notes";
    } else if (item.reasons.some((r) => r.includes("flashcard"))) {
      suggestedAction = "Review difficult Flashcards";
    } else if (item.reasons.some((r) => r.includes("confidence"))) {
      suggestedAction = "Practice targeted examples & re-check Confidence";
    } else if (item.status === "in_progress") {
      suggestedAction = "Finish active practice & verify with a Quiz";
    } else if (item.status === "pending") {
      suggestedAction = "Start with Ask a Doubt or add to Study Planner";
    }
    return {
      subject: item.subject,
      topic: item.topic,
      reason: item.reasons.join(" · "),
      suggested_action: suggestedAction,
      priority: item.priority,
    };
  });

  const revisionFocus = data.attention_queue
    .filter((i) => i.needs_attention)
    .slice(0, 5)
    .map((i) => `${i.subject} — ${i.topic} (${i.reasons[0]})`);

  return {
    summary: sequence.length
      ? `Prioritised ${sequence.length} topic(s) using your real syllabus statuses, quiz scores, confidence checks, and flashcard flags.`
      : data.overall.total_topics > 0
        ? "All tracked syllabus topics are completed with no flagged weak areas!"
        : "Add your syllabus subjects and topics (or load the beginner Java starter track) to generate personalised study priorities.",
    study_sequence: sequence,
    revision_focus: revisionFocus,
  };
}

export const syllabusRouter = createAsyncRouter();
syllabusRouter.use(requireAuth);

syllabusRouter.get("/catalog", (_req, res) => {
  return res.json({ tracks: listCatalogSummary() });
});

syllabusRouter.get("/route", async (req, res) => {
  const data = await buildEnrichedSyllabus(req.user.id);
  return res.json(data.learning_route);
});

syllabusRouter.get("/topic-intel", (req, res) => {
  const subject = typeof req.query.subject === "string" ? req.query.subject.trim() : "General";
  const topic = typeof req.query.topic === "string" ? req.query.topic.trim() : "Core Concepts";
  const chapter = typeof req.query.chapter === "string" ? req.query.chapter.trim() : "";
  const trackCode = req.user.active_track || "custom";
  const intel = getTopicIntel({ subject, topic, chapter, trackCode });
  const quickQuiz = buildSyllabusQuiz({
    subject,
    topic,
    chapter: intel.chapter || chapter,
    difficulty: "beginner",
    count: 1,
    trackCode,
    isFallback: true,
    modeLabel: "topic_check",
    notice: null,
  });
  const checkQ = quickQuiz?.questions?.[0] || null;

  return res.json({
    ...intel,
    stable_id: makeStableTopicId({ trackCode, subject, chapter: intel.chapter || chapter, title: topic }),
    why_learn_it: `Understanding ${topic} builds a foundation for ${intel.related_topics?.slice(0, 2).join(" and ") || `advanced topics in ${subject}`}.`,
    beginner_explanation: intel.objective,
    key_definitions: (intel.key_concepts || []).map((concept) => ({
      term: concept,
      summary: `Essential concept inside ${intel.chapter || subject} (${topic}).`,
    })),
    knowledge_check: checkQ
      ? {
          question: checkQ.question,
          options: checkQ.options || [],
          answer_hint: checkQ.explanation || "",
        }
      : {
          question: intel.revision_prompts?.[0] || `Explain ${topic} in your own words with one example.`,
          options: [],
          answer_hint: intel.objective,
        },
    recommended_next_steps: [
      `Ask Doubt if any step in ${topic} feels unclear`,
      `Run a Learning Quest to walk through worked examples`,
      `Take a Practice Quiz (aim for 80%+ to verify mastery)`,
      `Save Flashcards and track confidence for long-term retention`,
    ],
  });
});

syllabusRouter.post("/tracks/select", async (req, res) => {
  const rawTrack = typeof req.body?.track_code === "string" ? req.body.track_code.trim().toLowerCase() : "";
  if (!VALID_TRACK_CODES.has(rawTrack)) {
    return res.status(422).json({ detail: "Invalid syllabus track code." });
  }
  const updates = { active_track: rawTrack };
  if (req.body?.academic_meta && typeof req.body.academic_meta === "object") {
    const existingMeta = toPublicUser(req.user).academic_meta || {};
    updates.academic_meta = sanitizeAcademicMeta(req.body.academic_meta, existingMeta);
  }
  const updatedUser = await updateUserProfile(req.user.id, updates);
  const syllabus = await buildEnrichedSyllabus(req.user.id, { track: rawTrack === "custom" ? "all" : rawTrack });
  return res.json({
    user: toPublicUser(updatedUser),
    syllabus,
  });
});

syllabusRouter.post("/tracks/:trackCode/load", async (req, res) => {
  const track = getTrackDefinition(req.params.trackCode);
  if (!track) {
    return res.status(404).json({ detail: "Syllabus track not found." });
  }

  const requestedSubjects = Array.isArray(req.body?.subjects)
    ? new Set(req.body.subjects.map((s) => String(s || "").trim().toLowerCase()).filter(Boolean))
    : null;
  const yearFilter =
    typeof req.body?.year_filter === "string" ? req.body.year_filter.trim().toLowerCase() : "";
  const setActive = req.body?.set_active !== false;

  const subjectsToLoad =
    requestedSubjects && requestedSubjects.size > 0
      ? track.subjects.filter(
          (s) => requestedSubjects.has(s.name.toLowerCase()) || requestedSubjects.has((s.code || "").toLowerCase())
        )
      : track.subjects;

  if (subjectsToLoad.length === 0) {
    return res.status(422).json({ detail: "Select at least one valid subject from this track." });
  }

  const uid = req.user.id;
  const nowIso = new Date().toISOString();

  const summary = await withTransaction(async () => {
    let subjectsAdded = 0;
    let topicsAdded = 0;
    let topicsSkipped = 0;

    for (const subDef of subjectsToLoad) {
      const filteredTopics = yearFilter
        ? subDef.topics.filter((t) => String(t.chapter || "").toLowerCase().includes(yearFilter))
        : subDef.topics;
      if (filteredTopics.length === 0) continue;

      let subject = await db
        .prepare("SELECT * FROM syllabus_subjects WHERE user_id = ? AND LOWER(name) = LOWER(?)")
        .get(uid, subDef.name);

      if (!subject) {
        const info = await db
          .prepare(
            `INSERT INTO syllabus_subjects (user_id, name, track_code, source_note, created_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(uid, subDef.name, track.code, `${track.session} · ${track.source}`, nowIso);
        subject = await db
          .prepare("SELECT * FROM syllabus_subjects WHERE id = ?")
          .get(Number(info.lastInsertRowid));
        subjectsAdded += 1;
      }

      for (const item of filteredTopics) {
        const exists = await db
          .prepare(
            "SELECT id FROM syllabus_topics WHERE subject_id = ? AND user_id = ? AND LOWER(title) = LOWER(?)"
          )
          .get(subject.id, uid, item.title);
        if (exists) {
          topicsSkipped += 1;
          continue;
        }
        await db.prepare(
          `INSERT INTO syllabus_topics (subject_id, user_id, chapter, title, status, order_index, notes, track_code, subtopics, difficulty_label, resource_type, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          subject.id,
          uid,
          item.chapter,
          item.title,
          item.order_index,
          item.notes || "",
          track.code,
          item.subtopics || "",
          item.difficulty_label || "",
          item.resource_type || "",
          nowIso,
          nowIso
        );
        topicsAdded += 1;
      }
    }

    if (setActive) {
      await db.prepare("UPDATE users SET active_track = ? WHERE id = ?").run(track.code, uid);
    }

    return { subjects_added: subjectsAdded, topics_added: topicsAdded, topics_skipped: topicsSkipped };
  });

  const syllabus = await buildEnrichedSyllabus(uid, { track: track.code });
  return res.status(summary.topics_added > 0 || summary.subjects_added > 0 ? 201 : 200).json({
    track_code: track.code,
    track_name: track.name,
    session: track.session,
    source: track.source,
    verification_status: track.verification_status,
    disclaimer: track.disclaimer,
    ...summary,
    syllabus,
  });
});

syllabusRouter.get("/", async (req, res) => {
  return res.json(
    await buildEnrichedSyllabus(req.user.id, {
      track: typeof req.query.track === "string" ? req.query.track : "all",
      status: typeof req.query.status === "string" ? req.query.status : "",
      q: typeof req.query.q === "string" ? req.query.q : "",
    })
  );
});

syllabusRouter.post("/subjects", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
  if (name.length < 2) {
    return res.status(422).json({ detail: "Subject name must be at least 2 characters." });
  }
  const rawTrack = typeof req.body?.track_code === "string" ? req.body.track_code.trim().toLowerCase() : "";
  const trackCode = VALID_TRACK_CODES.has(rawTrack) ? rawTrack : req.user.active_track || "custom";
  const examDate = typeof req.body?.exam_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(req.body.exam_date.trim())
    ? req.body.exam_date.trim()
    : "";
  const sourceNote = typeof req.body?.source_note === "string" ? req.body.source_note.trim().slice(0, 300) : "";

  try {
    const info = await db
      .prepare(
        "INSERT INTO syllabus_subjects (user_id, name, track_code, exam_date, source_note, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(req.user.id, name, trackCode, examDate, sourceNote, new Date().toISOString());
    return res.status(201).json({
      id: Number(info.lastInsertRowid),
      name,
      track_code: trackCode,
      exam_date: examDate,
      source_note: sourceNote,
      source_pdf_id: null,
      total_topics: 0,
      completed_topics: 0,
      in_progress_topics: 0,
      pending_topics: 0,
      attention_topics: 0,
      completion_pct: 0,
      topics: [],
    });
  } catch (err) {
    if (String(err?.message || "").includes("UNIQUE")) {
      return res.status(409).json({ detail: "That subject already exists in your syllabus." });
    }
    throw err;
  }
});

syllabusRouter.patch("/subjects/:subjectId", async (req, res) => {
  const subjectId = Number(req.params.subjectId);
  const existing = await db
    .prepare("SELECT * FROM syllabus_subjects WHERE id = ? AND user_id = ?")
    .get(subjectId, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Subject not found." });

  const name =
    typeof req.body?.name === "string" && req.body.name.trim()
      ? req.body.name.trim().slice(0, 80)
      : existing.name;
  if (name.length < 2) {
    return res.status(422).json({ detail: "Subject name must be at least 2 characters." });
  }
  const examDate =
    typeof req.body?.exam_date === "string"
      ? /^\d{4}-\d{2}-\d{2}$/.test(req.body.exam_date.trim())
        ? req.body.exam_date.trim()
        : ""
      : existing.exam_date || "";
  const sourceNote =
    typeof req.body?.source_note === "string"
      ? req.body.source_note.trim().slice(0, 300)
      : existing.source_note || "";

  let sourcePdfId = existing.source_pdf_id || null;
  if (req.body?.source_pdf_id !== undefined) {
    if (req.body.source_pdf_id === null || req.body.source_pdf_id === "") {
      sourcePdfId = null;
    } else {
      const pdf = await db
        .prepare("SELECT id FROM pdf_documents WHERE id = ? AND user_id = ?")
        .get(Number(req.body.source_pdf_id), req.user.id);
      if (!pdf) return res.status(404).json({ detail: "Referenced PDF document not found." });
      sourcePdfId = pdf.id;
    }
  }

  try {
    await db.prepare(
      "UPDATE syllabus_subjects SET name = ?, exam_date = ?, source_note = ?, source_pdf_id = ? WHERE id = ? AND user_id = ?"
    ).run(name, examDate, sourceNote, sourcePdfId, subjectId, req.user.id);
    return res.json({ id: subjectId, name, exam_date: examDate, source_note: sourceNote, source_pdf_id: sourcePdfId });
  } catch (err) {
    if (String(err?.message || "").includes("UNIQUE")) {
      return res.status(409).json({ detail: "Another subject already uses that name." });
    }
    throw err;
  }
});

syllabusRouter.delete("/subjects/:subjectId", async (req, res) => {
  const info = await db
    .prepare("DELETE FROM syllabus_subjects WHERE id = ? AND user_id = ?")
    .run(Number(req.params.subjectId), req.user.id);
  if (info.changes === 0) return res.status(404).json({ detail: "Subject not found." });
  return res.status(204).send();
});

syllabusRouter.post("/subjects/:subjectId/topics", async (req, res) => {
  const subjectId = Number(req.params.subjectId);
  const subject = await db
    .prepare("SELECT * FROM syllabus_subjects WHERE id = ? AND user_id = ?")
    .get(subjectId, req.user.id);
  if (!subject) return res.status(404).json({ detail: "Subject not found." });

  const chapter =
    typeof req.body?.chapter === "string" && req.body.chapter.trim()
      ? req.body.chapter.trim().slice(0, 100)
      : "Unit 1";
  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 140) : "";
  const rawStatus =
    typeof req.body?.status === "string" ? req.body.status.trim().toLowerCase() : "pending";
  const status = VALID_STATUSES.has(rawStatus) ? rawStatus : "pending";
  const notes = typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 600) : "";
  const subtopics = typeof req.body?.subtopics === "string" ? req.body.subtopics.trim().slice(0, 400) : "";
  const difficultyLabel = typeof req.body?.difficulty_label === "string" ? req.body.difficulty_label.trim().slice(0, 40) : "";
  const resourceType = typeof req.body?.resource_type === "string" ? req.body.resource_type.trim().slice(0, 40) : "";

  if (title.length < 2) {
    return res.status(422).json({ detail: "Topic title must be at least 2 characters." });
  }

  const maxRow = await db
    .prepare("SELECT COALESCE(MAX(order_index), 0) AS mx FROM syllabus_topics WHERE subject_id = ? AND user_id = ?")
    .get(subjectId, req.user.id);
  const orderIndex = Number.isFinite(Number(req.body?.order_index))
    ? Math.max(0, Math.round(Number(req.body.order_index)))
    : Number(maxRow?.mx || 0) + 1;

  const nowIso = new Date().toISOString();
  const info = await db
    .prepare(
      `INSERT INTO syllabus_topics (subject_id, user_id, chapter, title, status, order_index, notes, track_code, subtopics, difficulty_label, resource_type, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      subjectId,
      req.user.id,
      chapter,
      title,
      status,
      orderIndex,
      notes,
      subject.track_code || "custom",
      subtopics,
      difficultyLabel,
      resourceType,
      nowIso,
      nowIso
    );

  const row = await db
    .prepare("SELECT * FROM syllabus_topics WHERE id = ?")
    .get(Number(info.lastInsertRowid));
  return res.status(201).json(row);
});

syllabusRouter.patch("/topics/:topicId", async (req, res) => {
  const topicId = Number(req.params.topicId);
  const existing = await db
    .prepare(
      `SELECT st.*, ss.name AS subject_name
       FROM syllabus_topics st JOIN syllabus_subjects ss ON ss.id = st.subject_id
       WHERE st.id = ? AND st.user_id = ?`
    )
    .get(topicId, req.user.id);
  if (!existing) return res.status(404).json({ detail: "Topic not found." });

  const nextStatus =
    typeof req.body?.status === "string"
      ? req.body.status.trim().toLowerCase()
      : existing.status;
  if (!VALID_STATUSES.has(nextStatus)) {
    return res.status(422).json({ detail: "Status must be pending, in_progress, or completed." });
  }
  const nextTitle =
    typeof req.body?.title === "string" && req.body.title.trim().length >= 2
      ? req.body.title.trim().slice(0, 140)
      : existing.title;
  const nextChapter =
    typeof req.body?.chapter === "string" && req.body.chapter.trim()
      ? req.body.chapter.trim().slice(0, 100)
      : existing.chapter;
  const nextNotes =
    typeof req.body?.notes === "string" ? req.body.notes.trim().slice(0, 600) : existing.notes || "";
  const nextSubtopics =
    typeof req.body?.subtopics === "string" ? req.body.subtopics.trim().slice(0, 400) : existing.subtopics || "";
  const nextDiff =
    typeof req.body?.difficulty_label === "string" ? req.body.difficulty_label.trim().slice(0, 40) : existing.difficulty_label || "";
  const nextOrder = Number.isFinite(Number(req.body?.order_index))
    ? Math.max(0, Math.round(Number(req.body.order_index)))
    : Number(existing.order_index || 0);

  await db.prepare(
    `UPDATE syllabus_topics
     SET status = ?, title = ?, chapter = ?, notes = ?, subtopics = ?, difficulty_label = ?, order_index = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(
    nextStatus,
    nextTitle,
    nextChapter,
    nextNotes,
    nextSubtopics,
    nextDiff,
    nextOrder,
    new Date().toISOString(),
    topicId,
    req.user.id
  );

  let xpAwarded = 0;
  if (nextStatus === "completed" && existing.status !== "completed") {
    const r = await awardXpOnce(req.user.id, "syllabus_topic", topicId, 10);
    xpAwarded = r.xp_awarded;
    if (r.awarded) {
      await logActivity(req.user.id, {
        activity_type: "syllabus_complete",
        subject: existing.subject_name,
        topic: nextTitle,
        minutes: 10,
      });
    }
  }

  try {
    if (nextStatus !== existing.status && (await isMemoryEnabled(req.user.id))) {
      await recordSyllabusMemory(req.user.id, {
        subject: existing.subject_name,
        topic: nextTitle,
        status: nextStatus,
        topicId,
      });
    }
  } catch (err) {
    console.warn("[syllabus] memory_write_failed:", err?.name || "Error");
  }

  const updated = await db.prepare("SELECT * FROM syllabus_topics WHERE id = ?").get(topicId);
  return res.json({ ...updated, xp_awarded: xpAwarded });
});

syllabusRouter.delete("/topics/:topicId", async (req, res) => {
  const info = await db
    .prepare("DELETE FROM syllabus_topics WHERE id = ? AND user_id = ?")
    .run(Number(req.params.topicId), req.user.id);
  if (info.changes === 0) return res.status(404).json({ detail: "Topic not found." });
  return res.status(204).send();
});

// Idempotent loader for the requested beginner Java DSA learning progression
syllabusRouter.post("/presets/java-dsa", async (req, res) => {
  const uid = req.user.id;
  const nowIso = new Date().toISOString();

  const result = await withTransaction(async () => {
    let subject = await db
      .prepare("SELECT * FROM syllabus_subjects WHERE user_id = ? AND LOWER(name) = LOWER(?)")
      .get(uid, JAVA_DSA_SUBJECT);

    if (!subject) {
      const info = await db
        .prepare("INSERT INTO syllabus_subjects (user_id, name, created_at) VALUES (?, ?, ?)")
        .run(uid, JAVA_DSA_SUBJECT, nowIso);
      subject = await db
        .prepare("SELECT * FROM syllabus_subjects WHERE id = ?")
        .get(Number(info.lastInsertRowid));
    }

    let added = 0;
    let skipped = 0;
    for (const item of JAVA_DSA_TOPICS) {
      const exists = await db
        .prepare(
          "SELECT id FROM syllabus_topics WHERE subject_id = ? AND user_id = ? AND LOWER(title) = LOWER(?)"
        )
        .get(subject.id, uid, item.title);
      if (exists) {
        skipped += 1;
        continue;
      }
      await db.prepare(
        `INSERT INTO syllabus_topics (subject_id, user_id, chapter, title, status, order_index, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`
      ).run(subject.id, uid, JAVA_DSA_CHAPTER, item.title, item.order_index, item.notes, nowIso, nowIso);
      added += 1;
    }
    return { subject_id: subject.id, subject_name: subject.name, added, skipped };
  });

  const syllabus = await buildEnrichedSyllabus(uid);
  return res.status(result.added > 0 ? 201 : 200).json({
    ...result,
    progression: JAVA_DSA_TOPICS.map((t) => t.title),
    note: "Beginner Java learning progression loaded without overwriting any existing progress.",
    syllabus,
  });
});

// AI-powered recommendations with honest non-AI deterministic fallback when Gemini key is absent
syllabusRouter.post("/recommendations", async (req, res) => {
  const data = await buildEnrichedSyllabus(req.user.id);
  const preferAi = req.body?.mode !== "deterministic";

  if (data.overall.total_topics === 0) {
    return res.json({
      is_ai_generated: false,
      ai_configured: data.ai_configured,
      ai_notice: null,
      ...buildDeterministicRecommendations(data),
    });
  }

  const aiStatus = getAiStatus();
  if (preferAi && aiStatus.available) {
    try {
      const trackSubjects =
        data.active_track && data.active_track !== "custom"
          ? data.subjects.filter((s) => s.track_code === data.active_track && (s.topics || []).length > 0)
          : [];
      const scopedSubjects = trackSubjects.length > 0 ? trackSubjects : data.subjects;
      const focusTopics = data.attention_queue.slice(0, 4).map((i) => `${i.subject} ${i.topic}`).join(" ");
      let mem = { used: false, memory_enabled: false, items: [], contextBlock: "" };
      try {
        mem = await retrieveRelevantMemories(req.user.id, {
          query: focusTopics,
          subject: scopedSubjects[0]?.name || "",
          topic: data.attention_queue[0]?.topic || "",
          limit: 6,
          trackRetrieval: true,
        });
      } catch (err) {
        console.warn("[syllabus:rec] memory_read_failed:", err?.name || "Error");
      }
      const aiResult = await generateSyllabusRecommendations({
        subjects: scopedSubjects,
        learningLevel: req.user.learning_level,
        memoryContext: mem.contextBlock,
      });
      return res.json({
        is_ai_generated: true,
        ai_configured: true,
        ai_notice: null,
        personalization: { used: mem.used, memory_enabled: mem.memory_enabled, memory_count: mem.items.length },
        ...aiResult,
      });
    } catch (err) {
      if (err instanceof AIServiceError) {
        return res.json({
          is_ai_generated: false,
          ai_configured: isAiConfigured(),
          ai_notice: "AI is temporarily unavailable — showing syllabus priorities computed directly from your database records.",
          ...buildDeterministicRecommendations(data),
        });
      }
      throw err;
    }
  }

  return res.json({
    is_ai_generated: false,
    ai_configured: aiStatus.configured,
    ai_notice: aiStatus.configured
      ? "AI is temporarily unavailable — showing syllabus priorities computed directly from your database records."
      : "GEMINI_API_KEY is not configured on the backend — showing progress-based priorities computed directly from your database records.",
    ...buildDeterministicRecommendations(data),
  });
});
