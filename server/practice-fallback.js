/* DOUBT2QUEST — Local Practice Quiz & Quest Fallback Adapter
 * Thin backward-compatible wrapper delegating to the independent syllabus-engine.js.
 * Zero network calls, zero API keys, full provenance & PS08 memory support.
 */

export {
  AI_RECOVERED_NOTICE,
  FALLBACK_NOTICE,
  PRACTICE_MODE_NOTICE,
  PRACTICE_QUEST_SUFFIX,
  PROVENANCE,
  classifyFallbackReason,
} from "./syllabus-engine.js";

import {
  FALLBACK_NOTICE,
  buildSyllabusQuest,
  buildSyllabusQuiz,
} from "./syllabus-engine.js";

export function buildFallbackQuiz({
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
  return buildSyllabusQuiz({
    subject,
    topic,
    chapter,
    difficulty,
    count,
    contextText,
    trackCode,
    memoryProfile,
    revisionMode,
    isFallback,
    modeLabel,
    notice,
    seedSalt,
  });
}

export function buildFallbackQuest({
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
  return buildSyllabusQuest({
    subject,
    topic,
    chapter,
    difficulty,
    learningGoal,
    studyTimeMinutes,
    contextText,
    trackCode,
    memoryProfile,
    isFallback,
    modeLabel,
    notice,
  });
}
