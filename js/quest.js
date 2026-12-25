/* DOUBT2QUEST — Learning Quests (js/quest.js) */
(function () {
  "use strict";

  let quests = [];
  let activeCat = "All";
  let activeDiff = "All";
  let activeQuest = null;
  let deleteArmed = false;
  let isGenerating = false;

  function render() {
    const grid = document.getElementById("quests-grid");
    if (!grid) return;
    const esc = window.D2Q.escapeHtml;

    if (!window.D2Q.getToken()) {
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to generate and save personalised learning quests.</p></div>`;
      return;
    }

    const filtered = quests.filter(
      (q) =>
        (activeCat === "All" || q.subject.toLowerCase() === activeCat.toLowerCase()) &&
        (activeDiff === "All" || q.difficulty.toLowerCase() === activeDiff.toLowerCase())
    );

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;"><p class="text-muted">${quests.length === 0 ? "No quests yet. Use the generator above to build your first personalised quest." : "No quests match these filters."}</p></div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((q) => {
        const pct = q.progress_pct || 0;
        const label = q.status === "completed" || pct === 100 ? "Review Quest" : pct > 0 ? "Continue Quest" : "Start Quest";
        const diffCap = q.difficulty ? q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1) : "Intermediate";
        return `<article class="surface-card" style="display:flex;flex-direction:column;gap:0.75rem;">
          <div class="meta-line"><span>${esc(q.subject)}</span><span>·</span><span>${esc(diffCap)}</span>${q.is_fallback ? `<span>·</span><span>Practice</span>` : ""}<span>·</span><strong class="tabular-nums">${q.xp_reward} XP</strong></div>
          <h2 class="card-title" style="font-size:1.12rem;">${esc(q.title)}</h2>
          <p class="text-muted" style="font-size:0.88rem;flex:1;">${esc(q.objective || "")}</p>
          <div>
            <div class="meta-line" style="justify-content:space-between;margin-bottom:0.3rem;"><span>${q.tasks_completed}/${q.tasks_total} tasks · ${q.study_time_minutes || 30} min</span><span class="tabular-nums">${pct}%</span></div>
            <div class="progress-track"><div class="progress-fill ${pct === 100 ? "progress-fill--success" : "progress-fill--yellow"}" style="width:${pct}%;"></div></div>
          </div>
          <button type="button" class="btn ${pct === 100 ? "btn--outline" : "btn--dark"} btn--sm" data-open-quest="${q.id}">${label}</button>
        </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-open-quest]").forEach((btn) => {
      btn.addEventListener("click", () => openModal(Number(btn.getAttribute("data-open-quest"))));
    });
  }

  function renderModalContent(q) {
    const esc = window.D2Q.escapeHtml;
    const diffCap = q.difficulty ? q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1) : "Intermediate";
    document.getElementById("quest-modal-title").textContent = q.title;
    document.getElementById("quest-modal-meta").textContent = `${q.subject} · ${diffCap}${q.is_fallback ? " · Practice" : ""} · ${q.study_time_minutes || 30} min · +${q.xp_reward} XP`;
    const modalNotice = document.getElementById("quest-modal-fallback-notice");
    if (modalNotice) {
      if (q.is_fallback) {
        modalNotice.textContent = q.notice || "AI is temporarily unavailable. We've generated a practice version for you.";
        modalNotice.hidden = false;
      } else {
        modalNotice.textContent = "";
        modalNotice.hidden = true;
      }
    }
    document.getElementById("quest-modal-obj").textContent = q.objective || "";
    document.getElementById("quest-modal-steps").innerHTML = (q.tasks || [])
      .map(
        (task) => `<div class="list-item">
          <div class="list-item__main">
            <div class="list-item__title">${task.step_order}. ${esc(task.title)}</div>
            <div class="list-item__meta">${esc(task.description || "")} · +${task.xp_reward} XP · ${task.estimated_minutes || 10} min</div>
          </div>
          <button type="button" class="btn ${task.is_completed ? "btn--ghost" : "btn--outline"} btn--sm" data-toggle-task="${task.id}">${task.is_completed ? "Done" : "Complete"}</button>
        </div>`
      )
      .join("");

    const delBtn = document.getElementById("quest-modal-delete-btn");
    if (delBtn) delBtn.textContent = deleteArmed ? "Confirm Delete" : "Delete Quest";

    const doneBtn = document.getElementById("quest-modal-done-btn");
    if (doneBtn) {
      doneBtn.disabled = q.status === "completed";
      doneBtn.textContent = q.status === "completed" ? "Quest Completed" : "Mark Quest Complete";
    }

    document.querySelectorAll("[data-toggle-task]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const taskId = Number(btn.getAttribute("data-toggle-task"));
        const task = (q.tasks || []).find((t) => t.id === taskId);
        if (!task) return;
        btn.disabled = true;
        try {
          const updated = await window.D2Q.apiFetch(`/api/quests/${q.id}/tasks/${taskId}`, {
            method: "PATCH",
            body: JSON.stringify({ is_completed: !task.is_completed }),
          });
          syncQuest(updated);
          activeQuest = updated;
          renderModalContent(updated);
          render();
          if (updated.xp_awarded > 0) {
            window.D2Q.showToast(`Task completed (+${updated.xp_awarded} XP)!`, "success");
            window.D2Q.refreshLiveStats();
          }
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  function syncQuest(updated) {
    const idx = quests.findIndex((item) => item.id === updated.id);
    if (idx >= 0) quests[idx] = updated;
    else quests.unshift(updated);
  }

  function openModal(id) {
    const q = quests.find((item) => item.id === id);
    if (!q) return;
    activeQuest = q;
    deleteArmed = false;
    renderModalContent(q);
    const modal = document.getElementById("quest-modal");
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
  }

  async function loadQuests() {
    if (!window.D2Q.getToken()) {
      quests = [];
      render();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/quests");
      quests = data.items || [];
      const statusText = document.getElementById("quest-status-text");
      if (statusText) {
        statusText.innerHTML = `<strong>Connected:</strong> ${quests.length} saved quest${quests.length === 1 ? "" : "s"} in your account. XP is awarded once per task and quest completion.`;
      }
      render();
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      quests = [];
      render();
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(window.location.search);
    const qSub = (params.get("subject") || "").trim();
    const qTopic = (params.get("topic") || "").trim();
    const qChapter = (params.get("chapter") || "").trim();
    if (qSub) window.D2Q.ensureSelectOption(document.getElementById("qg-subject"), qSub);
    if (qTopic) {
      const topicEl = document.getElementById("qg-topic");
      if (topicEl) topicEl.value = qTopic;
    }
    loadQuests();

    async function generateQuest(mode) {
      if (isGenerating) return;
      const alertBox = document.getElementById("qg-alert");
      const fallbackBox = document.getElementById("qg-fallback-notice");
      alertBox.hidden = true;
      if (fallbackBox) fallbackBox.hidden = true;

      if (!window.D2Q.getToken()) {
        alertBox.textContent = "Please log in to generate personalised learning quests.";
        alertBox.hidden = false;
        return;
      }

      const topicVal = document.getElementById("qg-topic").value.trim();
      if (topicVal.length < 2) {
        alertBox.textContent = "Please enter a valid topic (at least 2 characters).";
        alertBox.hidden = false;
        return;
      }

      const btn = document.getElementById("qg-submit-btn");
      const practiceBtn = document.getElementById("qg-practice-btn");
      const prev = btn ? btn.textContent : "";
      const prevPrac = practiceBtn ? practiceBtn.textContent : "";
      isGenerating = true;
      if (btn) btn.disabled = true;
      if (practiceBtn) practiceBtn.disabled = true;
      if (mode === "practice" && practiceBtn) {
        practiceBtn.textContent = "Building Practice Quest...";
      } else if (btn) {
        btn.textContent = "Generating Quest...";
      }

      try {
        const created = await window.D2Q.apiFetch("/api/quests/generate", {
          method: "POST",
          timeoutMs: 35000,
          body: JSON.stringify({
            subject: document.getElementById("qg-subject").value,
            topic: topicVal,
            chapter: qChapter,
            difficulty: document.getElementById("qg-difficulty").value,
            study_time_minutes: Number(document.getElementById("qg-time").value) || 40,
            learning_goal: document.getElementById("qg-goal").value.trim(),
            mode,
          }),
        });
        syncQuest(created);
        render();
        const genForm = document.getElementById("quest-generate-form");
        if (genForm) genForm.reset();
        document.getElementById("qg-time").value = "40";
        if (created.is_fallback) {
          const msg = created.notice || "AI is temporarily unavailable. Your syllabus-based practice is ready.";
          if (fallbackBox) {
            fallbackBox.textContent = msg;
            fallbackBox.hidden = false;
          }
          window.D2Q.showToast(msg, "info", 5000);
        } else if (created.ai_recovered && created.notice) {
          if (fallbackBox) {
            fallbackBox.textContent = created.notice;
            fallbackBox.hidden = false;
          }
          window.D2Q.showToast(created.notice, "success", 4000);
        } else {
          window.D2Q.showToast(`Created quest "${created.title}"!`, "success");
        }
        openModal(created.id);
      } catch (err) {
        alertBox.textContent = `${err.message} You can retry or click "Practice Mode (Instant)".`;
        alertBox.hidden = false;
      } finally {
        isGenerating = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = prev;
        }
        if (practiceBtn) {
          practiceBtn.disabled = false;
          practiceBtn.textContent = prevPrac;
        }
      }
    }

    const genForm = document.getElementById("quest-generate-form");
    if (genForm) {
      genForm.addEventListener("submit", (e) => {
        e.preventDefault();
        generateQuest("auto");
      });
    }
    const practiceBtn = document.getElementById("qg-practice-btn");
    if (practiceBtn) {
      practiceBtn.addEventListener("click", () => generateQuest("practice"));
    }

    document.querySelectorAll("[data-qcat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-qcat]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        activeCat = btn.getAttribute("data-qcat");
        render();
      });
    });
    const diffSel = document.getElementById("quest-diff-filter");
    if (diffSel) diffSel.addEventListener("change", () => { activeDiff = diffSel.value; render(); });

    const modal = document.getElementById("quest-modal");
    const close = () => { modal.classList.remove("is-open"); modal.setAttribute("aria-hidden", "true"); deleteArmed = false; };
    document.getElementById("quest-modal-close").addEventListener("click", close);
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });

    document.getElementById("quest-modal-done-btn").addEventListener("click", async () => {
      if (!activeQuest) return;
      try {
        const updated = await window.D2Q.apiFetch(`/api/quests/${activeQuest.id}/complete`, { method: "POST" });
        syncQuest(updated);
        activeQuest = updated;
        window.D2Q.showToast(
          updated.xp_awarded > 0 ? `Quest completed (+${updated.xp_awarded} XP)!` : "Quest already completed (no duplicate XP).",
          "success"
        );
        close();
        render();
        window.D2Q.refreshLiveStats();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("quest-modal-delete-btn").addEventListener("click", async () => {
      if (!activeQuest) return;
      if (!deleteArmed) {
        deleteArmed = true;
        renderModalContent(activeQuest);
        window.D2Q.showToast("Click \"Confirm Delete\" to remove this quest.", "info");
        return;
      }
      try {
        await window.D2Q.apiFetch(`/api/quests/${activeQuest.id}`, { method: "DELETE" });
        quests = quests.filter((q) => q.id !== activeQuest.id);
        close();
        render();
        window.D2Q.showToast("Quest deleted.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });
  });
})();
