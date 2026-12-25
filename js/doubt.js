/* DOUBT2QUEST — AI Doubt Solver (js/doubt.js)
   Connects to /api/doubts endpoints (Gemini + SQLite) when authenticated.
   Includes Explain Differently modes and one-click conversion to Quiz/Flashcards/Quest. */
(function () {
  "use strict";

  const SAMPLE_DOUBTS = [
    {
      question: "Why do buffer solutions resist sudden changes in pH?",
      subject: "Chemistry",
      difficulty: "intermediate",
      time: "Sample preview",
      parts: {
        simple: "A buffer solution contains both a weak acid and its conjugate base, so it can neutralize small amounts of added acid or base.",
        breakdown: "Adding H+ pushes the conjugate base to absorb it; adding OH- pushes the weak acid to neutralize it.",
        steps: "1. Identify weak acid (HA) and salt (A-).\n2. When H+ is added: A- + H+ -> HA.\n3. When OH- is added: HA + OH- -> A- + H2O.",
        example: "Human blood uses the carbonic acid-bicarbonate buffer system to stay near pH 7.4.",
        points: "Works best when [A-] ~ [HA]; limited by buffer capacity; described by the Henderson-Hasselbalch equation.",
        summary: "Buffers act like chemical shock absorbers that trade strong acids or bases for weak ones.",
        practice: "Calculate the pH of a buffer where [HA] = [A-] and pKa = 4.76.",
      },
    },
    {
      question: "What is the difference between stack and heap memory?",
      subject: "Computer Science",
      difficulty: "beginner",
      time: "Sample preview",
      parts: {
        simple: "The stack stores short-lived function calls in strict LIFO order, while the heap stores dynamically allocated data.",
        breakdown: "Stack allocation is fast and automatic; heap allocation is flexible and persists until freed or garbage-collected.",
        steps: "1. Function call pushes a stack frame.\n2. Objects created dynamically live on the heap.\n3. Returning pops the stack frame automatically.",
        example: "Local integer variables sit on the stack; a resizing list created at runtime stores its items on the heap.",
        points: "Stack overflows happen on infinite recursion; heap leaks happen when unused references stay alive.",
        summary: "Use stack concepts for call order and scope, and heap concepts for flexible object lifetimes.",
        practice: "Trace what happens to the call stack during factorial(3).",
      },
    },
  ];

  let activeDoubtId = null;
  let activeDoubtSaved = false;
  let confirmDeleteArmed = false;

  function formatDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  }

  function updateSaveButtonState() {
    const badge = document.getElementById("doubt-result-badge");
    if (badge && activeDoubtId) badge.textContent = activeDoubtSaved ? "Gemini AI · Saved" : "Gemini AI";
    const saveBtn = document.querySelector('[data-convert="save"]');
    if (saveBtn) {
      if (activeDoubtId && activeDoubtSaved) {
        saveBtn.textContent = "Saved";
        saveBtn.disabled = true;
      } else {
        saveBtn.textContent = "Save Explanation";
        saveBtn.disabled = false;
      }
    }
    const delBtn = document.getElementById("doubt-delete-btn");
    if (delBtn) {
      delBtn.hidden = !activeDoubtId;
      delBtn.textContent = confirmDeleteArmed ? "Confirm Delete" : "Delete Doubt";
    }
  }

  function renderFollowupItem(followup) {
    const esc = window.D2Q.escapeHtml;
    const item = document.createElement("div");
    item.className = "list-item";
    const exp = followup.explanation || {};
    const modeTag = followup.mode && followup.mode !== "followup" ? ` · ${followup.mode.replace("_", " ")}` : "";
    item.innerHTML = `
      <div class="list-item__main" style="width:100%;">
        <div class="list-item__title">${esc(followup.question)}${esc(modeTag)}</div>
        <div class="list-item__meta" style="margin-top:0.25rem;color:var(--color-ink-soft);white-space:pre-line;">${esc(exp.simple || "")}</div>
        ${exp.steps ? `<div class="list-item__meta" style="margin-top:0.25rem;white-space:pre-line;"><strong>Steps:</strong> ${esc(exp.steps)}</div>` : ""}
        ${exp.example ? `<div class="list-item__meta" style="margin-top:0.25rem;"><strong>Example:</strong> ${esc(exp.example)}</div>` : ""}
      </div>
    `;
    return item;
  }

  function renderExplanation(item, options = {}) {
    const res = document.getElementById("doubt-result");
    const grid = document.getElementById("doubt-explain-grid");
    const title = document.getElementById("doubt-result-title");
    const badge = document.getElementById("doubt-result-badge");
    const thread = document.getElementById("followup-thread");
    if (!res || !grid) return;

    const isLive = Boolean(options.isLive);
    activeDoubtId = isLive ? options.id : null;
    activeDoubtSaved = Boolean(isLive && options.isSaved);
    confirmDeleteArmed = false;

    const diffLabel = item.difficulty
      ? item.difficulty.charAt(0).toUpperCase() + item.difficulty.slice(1)
      : "Intermediate";
    if (title) title.textContent = `${item.subject} · ${diffLabel}`;
    if (badge) {
      badge.textContent = isLive ? "Gemini AI" : "Sample preview";
      badge.className = `status-text ${isLive ? "status-text--ok" : "status-text--med"}`;
    }

    const p = item.parts || item.explanation || {};
    const esc = window.D2Q.escapeHtml;
    grid.innerHTML = `
      <div class="explain-block explain-block--full"><h4>1. Simple Explanation</h4><p>${esc(p.simple || "")}</p></div>
      <div class="explain-block"><h4>2. Concept Breakdown</h4><p>${esc(p.breakdown || "")}</p></div>
      <div class="explain-block"><h4>3. Step-by-Step Explanation</h4><p style="white-space:pre-line;">${esc(p.steps || "")}</p></div>
      <div class="explain-block"><h4>4. Real-Life Example</h4><p>${esc(p.example || "")}</p></div>
      <div class="explain-block"><h4>5. Important Points</h4><p>${esc(p.points || "")}</p></div>
      <div class="explain-block"><h4>6. Short Summary</h4><p>${esc(p.summary || "")}</p></div>
      <div class="explain-block"><h4>7. Practice Question</h4><p>${esc(p.practice || "")}</p></div>
    `;

    if (thread) {
      thread.innerHTML = "";
      if (Array.isArray(options.followups)) {
        options.followups.forEach((f) => thread.appendChild(renderFollowupItem(f)));
      }
    }

    const pBox = document.getElementById("doubt-personalization-box");
    if (pBox) {
      const pers = isLive ? options.personalization : null;
      if (pers && pers.used === true) {
        const items = Array.isArray(pers.retrieved_memories) ? pers.retrieved_memories : [];
        const alerts = Array.isArray(pers.mistake_alerts) ? pers.mistake_alerts : [];
        const listItems = items
          .map((m) => `<li><strong>${esc(m.topic || m.subject || m.category)}:</strong> ${esc(m.title || "")}</li>`)
          .join("");
        const alertLine = alerts.length
          ? `<div style="margin-top:0.35rem;font-size:0.8rem;"><strong>Focus context:</strong> ${esc(alerts.map((a) => `${a.topic || a.subject} (${a.status.replace(/_/g, " ")})`).join(", "))}</div>`
          : "";
        pBox.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:0.4rem;">
            <strong>Personalized using your previous learning history.</strong>
            <a href="memory.html" class="card-link">View AI Memory</a>
          </div>
          ${alertLine}
          ${items.length ? `<details><summary>Show ${items.length} retrieved memor${items.length === 1 ? "y" : "ies"}</summary><ul>${listItems}</ul></details>` : ""}
        `;
        pBox.hidden = false;
      } else {
        pBox.hidden = true;
        pBox.innerHTML = "";
      }
    }

    updateSaveButtonState();
    res.hidden = false;
  }

  function renderSampleHistory() {
    const prevList = document.getElementById("previous-doubts-list");
    const label = document.getElementById("doubt-history-label");
    if (label) label.textContent = "Sample previews";
    if (!prevList) return;
    prevList.innerHTML = SAMPLE_DOUBTS.map(
      (d, idx) =>
        `<button type="button" class="list-item" style="width:100%;text-align:left;" data-load-sample="${idx}"><div class="list-item__main"><div class="list-item__title">${window.D2Q.escapeHtml(d.question)}</div><div class="list-item__meta">${window.D2Q.escapeHtml(d.subject)} · ${window.D2Q.escapeHtml(d.difficulty)} · ${window.D2Q.escapeHtml(d.time)}</div></div></button>`
    ).join("");
    prevList.querySelectorAll("[data-load-sample]").forEach((btn) => {
      btn.addEventListener("click", () => {
        renderExplanation(SAMPLE_DOUBTS[Number(btn.getAttribute("data-load-sample"))], { isLive: false });
        window.D2Q.showToast("Loaded sample explanation preview.", "info");
      });
    });
  }

  async function openDoubtById(id) {
    try {
      const detail = await window.D2Q.apiFetch(`/api/doubts/${id}`);
      renderExplanation(detail, {
        isLive: true,
        id: detail.id,
        isSaved: detail.is_saved,
        followups: detail.followups || [],
      });
    } catch (err) {
      window.D2Q.showToast(err.message, "error");
    }
  }

  async function loadLiveHistory() {
    const prevList = document.getElementById("previous-doubts-list");
    const label = document.getElementById("doubt-history-label");
    const statusText = document.getElementById("doubt-status-text");
    if (!window.D2Q.getToken()) {
      renderSampleHistory();
      return;
    }

    try {
      const data = await window.D2Q.apiFetch("/api/doubts?limit=25");
      if (label) label.textContent = `${data.total || 0} doubt${data.total === 1 ? "" : "s"}`;
      if (statusText) {
        statusText.innerHTML =
          "<strong>Connected:</strong> Ask a doubt for a live 7-part Gemini explanation, alternate modes, follow-ups, and +20 XP (requires <code>GEMINI_API_KEY</code> on the server).";
      }

      if (!prevList) return;
      if (!data.items || data.items.length === 0) {
        prevList.innerHTML =
          `<div class="empty-state" style="padding:1.25rem;text-align:center;">No doubts solved yet. Ask your first question to start earning XP!</div>`;
        return;
      }

      const esc = window.D2Q.escapeHtml;
      prevList.innerHTML = data.items
        .map(
          (d) =>
            `<button type="button" class="list-item" style="width:100%;text-align:left;" data-load-doubt-id="${d.id}"><div class="list-item__main"><div class="list-item__title">${esc(d.question)}</div><div class="list-item__meta">${esc(d.subject)} · ${esc(d.difficulty)} · ${esc(formatDate(d.created_at))}</div></div></button>`
        )
        .join("");

      prevList.querySelectorAll("[data-load-doubt-id]").forEach((btn) => {
        btn.addEventListener("click", () => openDoubtById(Number(btn.getAttribute("data-load-doubt-id"))));
      });
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      renderSampleHistory();
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    await loadLiveHistory();

    const params = new URLSearchParams(window.location.search);
    const paramId = Number(params.get("id"));
    const paramSubject = (params.get("subject") || "").trim();
    const paramTopic = (params.get("topic") || "").trim();
    if (paramSubject) {
      window.D2Q.ensureSelectOption(document.getElementById("doubt-subject"), paramSubject);
    }
    if (paramTopic) {
      const qEl = document.getElementById("doubt-question");
      if (qEl && !qEl.value.trim()) {
        qEl.value = `Explain ${paramTopic} clearly with examples and common exam mistakes.`;
      }
      window.D2Q.showToast(`Linked to syllabus topic: ${paramTopic}`, "info", 2600);
    }
    if (window.D2Q.getToken() && Number.isInteger(paramId) && paramId > 0) {
      await openDoubtById(paramId);
    }

    const sampleBtn = document.getElementById("doubt-sample-btn");
    if (sampleBtn) {
      sampleBtn.addEventListener("click", () => renderExplanation(SAMPLE_DOUBTS[0], { isLive: false }));
    }

    const form = document.getElementById("doubt-form");
    const errEl = document.getElementById("doubt-error");
    const alertBox = document.getElementById("doubt-alert");
    const alertText = document.getElementById("doubt-alert-text");

    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const question = document.getElementById("doubt-question").value.trim();
        const subject = document.getElementById("doubt-subject").value;
        const difficulty = document.getElementById("doubt-difficulty").value;
        if (question.length < 5) {
          errEl.textContent = "Please enter a clear question (at least 5 characters).";
          return;
        }
        errEl.textContent = "";
        alertBox.hidden = true;

        if (!window.D2Q.getToken()) {
          alertBox.className = "alert alert--info";
          alertText.textContent = "Please log in to generate live Gemini explanations. You can click \"Load Sample Layout\" to preview the 7-part format.";
          alertBox.hidden = false;
          return;
        }

        const submitBtn = form.querySelector('[type="submit"]');
        const defaultText = submitBtn ? submitBtn.textContent : "Ask AI";
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Asking Gemini...";
        }

        try {
          const data = await window.D2Q.apiFetch("/api/doubts", {
            method: "POST",
            timeoutMs: 45000,
            body: JSON.stringify(
              paramTopic
                ? { question, subject, difficulty, topic: paramTopic }
                : { question, subject, difficulty }
            ),
          });
          if (data && data.explanation) {
            renderExplanation(data, {
              isLive: true,
              id: data.id,
              isSaved: false,
              followups: [],
              personalization: data.personalization || null,
            });
          }
          const xpMsg = data.xp_awarded ? ` (+${data.xp_awarded} XP)` : "";
          const memAction = data.personalization?.saved_memory_action;
          const memNote = memAction && memAction !== "disabled" ? " · saved to memory" : "";
          window.D2Q.showToast(`Gemini explanation ready${xpMsg}${memNote}!`, "success");
          await loadLiveHistory();
          window.D2Q.refreshLiveStats();
        } catch (err) {
          if (err.status === 401) {
            window.D2Q.clearSession();
            err.message = "Your session expired. Please log in again.";
          }
          alertBox.className = "alert alert--error";
          alertText.textContent = err.message;
          alertBox.hidden = false;
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = defaultText;
          }
        }
      });
    }

    // Explain Differently buttons
    document.querySelectorAll("[data-explain-mode]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!activeDoubtId) {
          window.D2Q.showToast("Ask or open a saved Gemini doubt first to request another explanation.", "info");
          return;
        }
        const mode = btn.getAttribute("data-explain-mode");
        const prevText = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Generating...";
        try {
          const reply = await window.D2Q.apiFetch(`/api/doubts/${activeDoubtId}/explain-differently`, {
            method: "POST",
            timeoutMs: 45000,
            body: JSON.stringify({ mode }),
          });
          const thread = document.getElementById("followup-thread");
          if (thread) thread.appendChild(renderFollowupItem(reply));
          const xpMsg = reply.xp_awarded ? ` (+${reply.xp_awarded} XP)` : "";
          window.D2Q.showToast(`Added alternate explanation${xpMsg}.`, "success");
          window.D2Q.refreshLiveStats();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        } finally {
          btn.disabled = false;
          btn.textContent = prevText;
        }
      });
    });

    // Conversions & Save
    document.querySelectorAll("[data-convert]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const type = btn.getAttribute("data-convert");
        if (!activeDoubtId) {
          window.D2Q.showToast("Ask or open a saved Gemini doubt first.", "info");
          return;
        }

        if (type === "save") {
          try {
            await window.D2Q.apiFetch(`/api/doubts/${activeDoubtId}/save`, { method: "POST" });
            activeDoubtSaved = true;
            updateSaveButtonState();
            window.D2Q.showToast("Explanation saved to your Library.", "success");
          } catch (err) {
            window.D2Q.showToast(err.message, "error");
          }
          return;
        }

        const routeMap = {
          quiz: { url: `/api/doubts/${activeDoubtId}/to-quiz`, okMsg: "Quiz created! Redirecting to Quizzes...", href: "quiz.html" },
          flashcards: { url: `/api/doubts/${activeDoubtId}/to-flashcards`, okMsg: "Flashcards created! Redirecting to Flashcards...", href: "flashcards.html" },
          quest: { url: `/api/doubts/${activeDoubtId}/to-quest`, okMsg: "Quest created! Redirecting to Quests...", href: "quest.html" },
        };
        const target = routeMap[type];
        if (!target) return;

        const prev = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Creating...";
        try {
          await window.D2Q.apiFetch(target.url, { method: "POST", timeoutMs: 45000, body: JSON.stringify({}) });
          window.D2Q.showToast(target.okMsg, "success");
          window.setTimeout(() => { window.location.href = target.href; }, 700);
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        } finally {
          btn.disabled = false;
          btn.textContent = prev;
        }
      });
    });

    // Inline delete confirmation (no window.confirm)
    const delBtn = document.getElementById("doubt-delete-btn");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!activeDoubtId) return;
        if (!confirmDeleteArmed) {
          confirmDeleteArmed = true;
          updateSaveButtonState();
          window.D2Q.showToast("Click \"Confirm Delete\" to permanently remove this doubt.", "info");
          return;
        }
        try {
          await window.D2Q.apiFetch(`/api/doubts/${activeDoubtId}`, { method: "DELETE" });
          activeDoubtId = null;
          confirmDeleteArmed = false;
          document.getElementById("doubt-result").hidden = true;
          window.D2Q.showToast("Doubt deleted.", "success");
          await loadLiveHistory();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    }

    const fForm = document.getElementById("followup-form");
    if (fForm) {
      fForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = document.getElementById("followup-input");
        const val = input.value.trim();
        if (val.length < 3) {
          window.D2Q.showToast("Enter a follow-up question (at least 3 characters).", "error");
          return;
        }
        if (!activeDoubtId) {
          window.D2Q.showToast("Follow-ups require a saved Gemini doubt. Submit a question while logged in first.", "info");
          return;
        }

        const submitBtn = fForm.querySelector('[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const reply = await window.D2Q.apiFetch(`/api/doubts/${activeDoubtId}/followup`, {
            method: "POST",
            timeoutMs: 45000,
            body: JSON.stringify({ question: val }),
          });
          const thread = document.getElementById("followup-thread");
          if (thread) thread.appendChild(renderFollowupItem(reply));
          input.value = "";
          window.D2Q.showToast(`Follow-up answered (+${reply.xp_awarded || 5} XP)!`, "success");
          window.D2Q.refreshLiveStats();
        } catch (err) {
          if (err.status === 401) {
            window.D2Q.clearSession();
            err.message = "Your session expired. Please log in again.";
          }
          window.D2Q.showToast(err.message, "error");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  });
})();
