/* DOUBT2QUEST — AI Quiz Arena (js/quiz.js) */
(function () {
  "use strict";

  let activeQuiz = null;
  let questions = [];
  let answers = {};
  let current = 0;
  let timerId = null;
  let secsLeft = 300;
  let submitConfirmedBlank = false;
  let isSubmitting = false;
  let isGenerating = false;

  function formatTime(s) {
    const m = String(Math.floor(s / 60)).padStart(2, "0");
    const r = String(s % 60).padStart(2, "0");
    return `${m}:${r}`;
  }

  const TYPE_LABELS = {
    mcq: "MCQ",
    tf: "True / False",
    multi_select: "Select All That Apply",
    fill_blank: "Fill in the Blank",
    conceptual: "Conceptual",
    application: "Application",
    code_trace: "Code Trace",
    numerical: "Numerical",
  };

  const PROVENANCE_LABELS = {
    gemini: "Gemini",
    syllabus_bank: "Syllabus Bank",
    topic_template: "Practice Template",
    content_based_practice: "Notes Practice",
  };

  function isQuestionAnswered(idx) {
    const val = answers[idx];
    if (Array.isArray(val)) return val.length > 0;
    return val !== undefined;
  }

  function renderQuestion() {
    const q = questions[current];
    if (!q) return;
    const esc = window.D2Q.escapeHtml;
    const typeLabel = TYPE_LABELS[q.type] || "MCQ";
    document.getElementById("quiz-progress-label").textContent = `Question ${current + 1} of ${questions.length} · ${typeLabel}`;
    document.getElementById("quiz-question-text").textContent = q.question;

    const dots = document.getElementById("quiz-dots");
    dots.innerHTML = questions
      .map(
        (_, i) =>
          `<button type="button" class="quiz-q-dot${i === current ? " is-current" : isQuestionAnswered(i) ? " is-answered" : ""}" data-qdot="${i}">${i + 1}</button>`
      )
      .join("");
    dots.querySelectorAll("[data-qdot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        current = Number(btn.getAttribute("data-qdot"));
        renderQuestion();
      });
    });

    const area = document.getElementById("quiz-options-area");
    if (q.type === "multi_select") {
      const selected = Array.isArray(answers[current]) ? answers[current] : [];
      area.innerHTML = (q.options || [])
        .map(
          (opt, idx) =>
            `<button type="button" class="quiz-option${selected.includes(idx) ? " is-selected" : ""}" data-msopt="${idx}"><strong>${selected.includes(idx) ? "☑" : "☐"}</strong><span>${esc(opt)}</span></button>`
        )
        .join("");
      area.querySelectorAll("[data-msopt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = Number(btn.getAttribute("data-msopt"));
          const curArr = Array.isArray(answers[current]) ? [...answers[current]] : [];
          const pos = curArr.indexOf(picked);
          if (pos >= 0) curArr.splice(pos, 1);
          else curArr.push(picked);
          answers[current] = curArr.sort((a, b) => a - b);
          submitConfirmedBlank = false;
          const note = document.getElementById("quiz-submit-note");
          if (note) note.hidden = true;
          renderQuestion();
        });
      });
    } else {
      area.innerHTML = (q.options || [])
        .map(
          (opt, idx) =>
            `<button type="button" class="quiz-option${answers[current] === idx ? " is-selected" : ""}" data-opt="${idx}"><strong>${String.fromCharCode(65 + idx)}.</strong><span>${esc(opt)}</span></button>`
        )
        .join("");
      area.querySelectorAll("[data-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          answers[current] = Number(btn.getAttribute("data-opt"));
          submitConfirmedBlank = false;
          const note = document.getElementById("quiz-submit-note");
          if (note) note.hidden = true;
          renderQuestion();
        });
      });
    }

    document.getElementById("quiz-prev-btn").disabled = current === 0;
    document.getElementById("quiz-next-btn").disabled = current === questions.length - 1;
  }

  function startQuizSession(quizPayload) {
    activeQuiz = quizPayload;
    questions = quizPayload.questions || [];
    answers = {};
    current = 0;
    submitConfirmedBlank = false;
    secsLeft = Math.max(180, questions.length * 60);

    const provLabel =
      PROVENANCE_LABELS[quizPayload.provenance] ||
      (quizPayload.is_fallback ? "Practice" : "Gemini");
    document.getElementById("quiz-meta-label").textContent = `${quizPayload.subject} · ${quizPayload.difficulty} · ${provLabel}`;
    document.getElementById("quiz-runner-title").textContent = quizPayload.title || "Active Assessment";
    const fallbackNotice = document.getElementById("quiz-fallback-notice");
    if (fallbackNotice) {
      if (quizPayload.is_fallback || quizPayload.ai_recovered) {
        fallbackNotice.textContent =
          quizPayload.notice ||
          "AI is temporarily unavailable. Your syllabus-based practice is ready.";
        fallbackNotice.hidden = false;
      } else {
        fallbackNotice.textContent = "";
        fallbackNotice.hidden = true;
      }
    }
    document.getElementById("quiz-setup-panel").hidden = true;
    document.getElementById("quiz-results-panel").hidden = true;
    document.getElementById("quiz-runner-panel").hidden = false;
    document.getElementById("quiz-submit-note").hidden = true;
    document.getElementById("quiz-timer").textContent = formatTime(secsLeft);

    window.clearInterval(timerId);
    timerId = window.setInterval(() => {
      secsLeft -= 1;
      document.getElementById("quiz-timer").textContent = formatTime(Math.max(0, secsLeft));
      if (secsLeft <= 0) submitQuiz();
    }, 1000);
    renderQuestion();
  }

  async function submitQuiz() {
    if (!activeQuiz || isSubmitting) return;
    isSubmitting = true;
    window.clearInterval(timerId);
    const submitBtn = document.getElementById("quiz-submit-btn");
    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await window.D2Q.apiFetch(`/api/quizzes/${activeQuiz.id}/submit`, {
        method: "POST",
        body: JSON.stringify({
          answers,
          submission_key: activeQuiz.submission_key,
        }),
      });

      const esc = window.D2Q.escapeHtml;
      document.getElementById("quiz-runner-panel").hidden = true;
      document.getElementById("quiz-results-panel").hidden = false;
      document.getElementById("quiz-score-heading").textContent = `You scored ${res.score} / ${res.total_questions} (${res.accuracy_pct}%)`;
      const baseSub = res.duplicate
        ? "This attempt was already recorded (duplicate submission blocked)."
        : res.xp_awarded > 0
          ? `Earned +${res.xp_awarded} XP. Review each explanation below.`
          : "Attempt saved to your history. (XP is awarded once per quiz.)";
      const subEl = document.getElementById("quiz-score-sub");
      if (subEl) {
        const memStatus = res.memory_update?.mistake_status || "";
        const statusNotes = {
          isolated_mistake: "Memory note: recorded as an isolated mistake — one miss doesn't mean weakness.",
          recurring_difficulty: "Memory note: recurring difficulty detected — prioritized in your Revision Coach.",
          improving: "Memory note: your understanding is improving.",
          resolved: "Memory note: concept marked resolved in your learning history.",
          mastered: "Memory note: concept mastered!",
        };
        const memLine = statusNotes[memStatus]
          ? `<br /><span style="font-size:0.84rem;">${esc(statusNotes[memStatus])} <a href="memory.html" class="card-link">View AI Memory</a></span>`
          : "";
        const revLine = res.revision_recommended
          ? ` <span style="font-size:0.84rem;">· <a href="revision.html" class="card-link">Open Revision Coach</a></span>`
          : "";
        subEl.innerHTML = `${esc(baseSub)}${memLine}${revLine}`;
      }

      document.getElementById("quiz-review-list").innerHTML = (res.results || [])
        .map((r, i) => {
          const correctText =
            Array.isArray(r.correct_indices) && r.correct_indices.length > 0
              ? r.correct_indices.map((idx) => r.options?.[idx]).filter(Boolean).join(", ")
              : r.options?.[r.correct_index] || "";
          return `<div class="list-item" style="align-items:flex-start;">
            <div class="list-item__main">
              <div class="list-item__title">${i + 1}. ${esc(r.question)}</div>
              <div class="list-item__meta" style="margin-top:0.25rem;">Correct answer: <strong>${esc(correctText)}</strong> · ${esc(r.explanation || "")}</div>
            </div>
            <span class="status-text ${r.is_correct ? "status-text--ok" : "status-text--high"}">${r.is_correct ? "Correct" : "Review"}</span>
          </div>`;
        })
        .join("");

      if (res.xp_awarded > 0) {
        window.D2Q.showToast(`Quiz graded (+${res.xp_awarded} XP)!`, "success");
        window.D2Q.refreshLiveStats();
      } else {
        window.D2Q.showToast("Quiz graded and saved.", "info");
      }
      await loadLists();
    } catch (err) {
      window.D2Q.showToast(err.message, "error");
    } finally {
      isSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  async function loadLists() {
    const savedList = document.getElementById("quiz-saved-list");
    const historyList = document.getElementById("quiz-history-list");
    const savedCount = document.getElementById("quiz-saved-count");
    const avgLabel = document.getElementById("quiz-avg-label");
    const esc = window.D2Q.escapeHtml;

    if (!window.D2Q.getToken()) {
      if (savedList) savedList.innerHTML = `<div class="list-item"><div class="list-item__meta"><a href="../login.html" class="card-link">Log in</a> to generate and save quizzes.</div></div>`;
      if (historyList) historyList.innerHTML = `<div class="list-item"><div class="list-item__meta">Sign in to track attempt history.</div></div>`;
      return;
    }

    try {
      const [savedRes, histRes] = await Promise.all([
        window.D2Q.apiFetch("/api/quizzes"),
        window.D2Q.apiFetch("/api/quizzes/history"),
      ]);

      const quizzes = savedRes.items || [];
      const history = histRes.items || [];
      if (savedCount) savedCount.textContent = `${quizzes.length} quiz${quizzes.length === 1 ? "" : "zes"}`;
      if (avgLabel) avgLabel.textContent = history.length ? `Avg: ${histRes.average_accuracy_pct}%` : "Avg: —";

      if (savedList) {
        savedList.innerHTML = quizzes.length
          ? quizzes
              .map(
                (q) => `<div class="list-item">
                  <div class="list-item__main">
                    <div class="list-item__title">${esc(q.title)}</div>
                    <div class="list-item__meta">${esc(q.subject)} · ${esc(q.difficulty)}${q.is_fallback ? " · Practice" : ""} · ${q.question_count} Qs · ${q.attempts_count} attempt${q.attempts_count === 1 ? "" : "s"}${q.best_accuracy_pct !== null ? ` · Best ${q.best_accuracy_pct}%` : ""}</div>
                  </div>
                  <div style="display:flex;gap:0.4rem;">
                    <button type="button" class="btn btn--outline btn--sm" data-open-quiz="${q.id}">Take</button>
                    <button type="button" class="btn btn--ghost btn--sm" data-del-quiz="${q.id}" aria-label="Delete quiz" style="padding:0.25rem 0.45rem;display:inline-flex;align-items:center;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
                  </div>
                </div>`
              )
              .join("")
          : `<div class="list-item"><div class="list-item__meta">No quizzes yet. Generate one above to start practicing.</div></div>`;

        savedList.querySelectorAll("[data-open-quiz]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              const payload = await window.D2Q.apiFetch(`/api/quizzes/${Number(btn.getAttribute("data-open-quiz"))}`);
              startQuizSession(payload);
            } catch (err) {
              window.D2Q.showToast(err.message, "error");
            }
          });
        });

        savedList.querySelectorAll("[data-del-quiz]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              await window.D2Q.apiFetch(`/api/quizzes/${Number(btn.getAttribute("data-del-quiz"))}`, { method: "DELETE" });
              window.D2Q.showToast("Quiz deleted.", "success");
              loadLists();
            } catch (err) {
              window.D2Q.showToast(err.message, "error");
            }
          });
        });
      }

      if (historyList) {
        historyList.innerHTML = history.length
          ? history
              .map(
                (h) => `<div class="list-item">
                  <div class="list-item__main">
                    <div class="list-item__title">${esc(h.title)}</div>
                    <div class="list-item__meta">${esc(h.subject)} · ${h.score}/${h.total_questions} · +${h.xp_awarded} XP</div>
                  </div>
                  <span class="status-text ${h.accuracy_pct >= 80 ? "status-text--ok" : h.accuracy_pct >= 60 ? "status-text--med" : "status-text--high"} tabular-nums">${h.accuracy_pct}%</span>
                </div>`
              )
              .join("")
          : `<div class="list-item"><div class="list-item__meta">No completed attempts yet.</div></div>`;
      }
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(window.location.search);
    const qSub = (params.get("subject") || "").trim();
    const qTopic = (params.get("topic") || "").trim();
    const qChapter = (params.get("chapter") || "").trim();
    const qRevision = params.get("revision") === "1" || params.get("revision") === "true";
    if (qSub) window.D2Q.ensureSelectOption(document.getElementById("quiz-subject"), qSub);
    if (qTopic) {
      const topicEl = document.getElementById("quiz-topic");
      if (topicEl) topicEl.value = qTopic;
    }
    loadLists();

    async function generateQuiz(mode) {
      if (isGenerating) return;
      const alertBox = document.getElementById("quiz-setup-alert");
      const recBox = document.getElementById("quiz-recovery-notice");
      alertBox.hidden = true;
      if (recBox) recBox.hidden = true;

      if (!window.D2Q.getToken()) {
        alertBox.textContent = "Please log in to generate quizzes.";
        alertBox.hidden = false;
        return;
      }

      const topicVal = document.getElementById("quiz-topic").value.trim();
      if (topicVal.length < 2) {
        alertBox.textContent = "Please enter a valid topic (at least 2 characters).";
        alertBox.hidden = false;
        return;
      }

      const genBtn = document.getElementById("quiz-gen-btn");
      const practiceBtn = document.getElementById("quiz-practice-btn");
      const prevGen = genBtn ? genBtn.textContent : "";
      const prevPrac = practiceBtn ? practiceBtn.textContent : "";
      isGenerating = true;
      if (genBtn) genBtn.disabled = true;
      if (practiceBtn) practiceBtn.disabled = true;
      if (mode === "practice" && practiceBtn) {
        practiceBtn.textContent = "Building Practice Quiz...";
      } else if (genBtn) {
        genBtn.textContent = "Generating Quiz...";
      }

      try {
        const payload = await window.D2Q.apiFetch("/api/quizzes/generate", {
          method: "POST",
          timeoutMs: 35000,
          body: JSON.stringify({
            subject: document.getElementById("quiz-subject").value,
            topic: topicVal,
            chapter: qChapter,
            difficulty: document.getElementById("quiz-difficulty").value,
            count: Number(document.getElementById("quiz-count").value) || 5,
            mode,
            revision_mode: qRevision,
          }),
        });
        if (payload.is_fallback) {
          window.D2Q.showToast(
            payload.notice || "AI is temporarily unavailable. Your syllabus-based practice is ready.",
            "info",
            5000
          );
        } else if (payload.ai_recovered && payload.notice) {
          if (recBox) {
            recBox.textContent = payload.notice;
            recBox.hidden = false;
          }
          window.D2Q.showToast(payload.notice, "success", 4000);
        }
        startQuizSession(payload);
        loadLists();
      } catch (err) {
        alertBox.textContent = `${err.message} You can retry or click "Practice Mode (Instant)".`;
        alertBox.hidden = false;
      } finally {
        isGenerating = false;
        if (genBtn) {
          genBtn.disabled = false;
          genBtn.textContent = prevGen;
        }
        if (practiceBtn) {
          practiceBtn.disabled = false;
          practiceBtn.textContent = prevPrac;
        }
      }
    }

    const form = document.getElementById("quiz-create-form");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        generateQuiz("auto");
      });
    }
    const practiceBtn = document.getElementById("quiz-practice-btn");
    if (practiceBtn) {
      practiceBtn.addEventListener("click", () => generateQuiz("practice"));
    }

    document.getElementById("quiz-prev-btn").addEventListener("click", () => {
      if (current > 0) { current -= 1; renderQuestion(); }
    });
    document.getElementById("quiz-next-btn").addEventListener("click", () => {
      if (current < questions.length - 1) { current += 1; renderQuestion(); }
    });
    document.getElementById("quiz-submit-btn").addEventListener("click", () => {
      const blank = questions.filter((_, i) => !isQuestionAnswered(i)).length;
      if (blank > 0 && !submitConfirmedBlank) {
        submitConfirmedBlank = true;
        const note = document.getElementById("quiz-submit-note");
        if (note) {
          note.textContent = `${blank} question(s) are unanswered. Click "Submit Quiz" again to submit anyway.`;
          note.hidden = false;
        }
        return;
      }
      submitQuiz();
    });
    document.getElementById("quiz-retake-btn").addEventListener("click", () => {
      document.getElementById("quiz-results-panel").hidden = true;
      document.getElementById("quiz-setup-panel").hidden = false;
    });
  });
})();
