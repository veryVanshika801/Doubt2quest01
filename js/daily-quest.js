/* DOUBT2QUEST — Daily Brain Quest (js/daily-quest.js) */
(function () {
  "use strict";

  let quest = null;

  function render() {
    const esc = window.D2Q.escapeHtml;
    const stepsEl = document.getElementById("dq-steps-list");
    const claimBtn = document.getElementById("dq-claim-btn");

    if (!window.D2Q.getToken() || !quest) {
      const subEl = document.getElementById("dq-subject-label");
      const xpEl = document.getElementById("dq-xp-label");
      const srcEl = document.getElementById("dq-source-label");
      if (subEl) subEl.textContent = "Daily Challenge";
      if (xpEl) xpEl.textContent = "+60 XP Reward";
      if (srcEl) srcEl.textContent = "";
      document.getElementById("dq-status-label").textContent = "Sign in required";
      document.getElementById("dq-title").textContent = "Daily Brain Quest";
      document.getElementById("dq-question").textContent = "Log in to receive today's challenge and earn +60 XP once per day.";
      document.getElementById("dq-progress-text").textContent = "0 / 3 completed";
      document.getElementById("dq-progress-bar").style.width = "0%";
      stepsEl.innerHTML = `<div class="list-item"><div class="list-item__meta"><a href="../login.html" class="card-link">Log in</a> to unlock today's quest.</div></div>`;
      claimBtn.disabled = true;
      claimBtn.textContent = "Claim +60 XP Reward";
      return;
    }

    if (quest.setup_required) {
      document.getElementById("dq-subject-label").textContent = `Syllabus Setup Required · ${quest.quest_date}`;
      document.getElementById("dq-xp-label").textContent = `+${quest.xp_reward || 60} XP Reward`;
      document.getElementById("dq-title").textContent = quest.title || "Set up your syllabus first";
      document.getElementById("dq-question").textContent =
        quest.message || quest.challenge_question || "Add a subject or complete Academic Setup to unlock personalized Daily Quests.";
      document.getElementById("dq-source-label").textContent = "No unrelated fallback topics assigned";
      document.getElementById("dq-progress-text").textContent = "Setup needed";
      document.getElementById("dq-progress-bar").style.width = "0%";
      document.getElementById("dq-status-label").textContent = "Syllabus Needed";
      stepsEl.innerHTML = `<div class="list-item" style="flex-wrap:wrap;gap:0.6rem;">
        <div class="list-item__main">
          <div class="list-item__title">Personalize your Daily Quests</div>
          <div class="list-item__meta">Pick your academic track or add your own subjects and topics so every challenge matches your real syllabus.</div>
        </div>
        <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
          <a href="onboarding.html" class="btn btn--yellow btn--sm">Academic Setup</a>
          <a href="syllabus.html" class="btn btn--outline btn--sm">Open Syllabus</a>
        </div>
      </div>`;
      claimBtn.disabled = true;
      claimBtn.textContent = "Set up syllabus to unlock";
      return;
    }

    const qParams = new URLSearchParams(window.location.search);
    const linkedTopic = (qParams.get("topic") || "").trim();
    const linkedSub = (qParams.get("subject") || "").trim();
    const tasks = quest.tasks || [];
    const chLabel = quest.chapter ? ` · ${quest.chapter}` : "";
    document.getElementById("dq-subject-label").textContent = `${quest.subject}${chLabel} · ${quest.quest_date}`;
    document.getElementById("dq-xp-label").textContent = `+${quest.xp_reward} XP Reward`;
    document.getElementById("dq-title").textContent = quest.title;
    document.getElementById("dq-question").textContent = quest.challenge_question;
    const srcText = quest.is_ai_generated
      ? "Generated with Gemini AI from your syllabus"
      : quest.provenance === "syllabus_bank"
        ? "Built from your selected syllabus (curated bank)"
        : "Built from your selected syllabus";
    document.getElementById("dq-source-label").textContent =
      srcText +
      (quest.learning_objective ? ` · Goal: ${quest.learning_objective}` : "") +
      (linkedTopic ? ` · Linked: ${linkedSub ? linkedSub + " — " : ""}${linkedTopic}` : "");
    document.getElementById("dq-progress-text").textContent = `${quest.steps_done} / ${quest.steps_total} completed`;
    document.getElementById("dq-progress-bar").style.width = `${quest.progress_pct || 0}%`;
    document.getElementById("dq-status-label").textContent = quest.claimed
      ? "Completed & Claimed"
      : quest.steps_done === quest.steps_total && quest.steps_total > 0
        ? "Ready to Claim"
        : "In Progress";

    claimBtn.disabled = quest.claimed || quest.steps_total === 0 || quest.steps_done < quest.steps_total;
    claimBtn.textContent = quest.claimed ? "Reward Already Claimed Today" : `Claim +${quest.xp_reward} XP Reward`;

    stepsEl.innerHTML = tasks
      .map(
        (s) => `<div class="list-item">
          <div class="list-item__main">
            <div class="list-item__title">${s.id}. ${esc(s.title)}</div>
            <div class="list-item__meta">${esc(s.meta || "")}</div>
          </div>
          <button type="button" class="btn ${s.done ? "btn--ghost" : "btn--outline"} btn--sm" data-dq-step="${s.id}" ${quest.claimed ? "disabled" : ""}>${s.done ? "Completed" : "Mark Done"}</button>
        </div>`
      )
      .join("");

    stepsEl.querySelectorAll("[data-dq-step]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!quest || quest.claimed) return;
        const stepId = Number(btn.getAttribute("data-dq-step"));
        const target = tasks.find((t) => Number(t.id) === stepId);
        if (!target) return;
        try {
          quest = await window.D2Q.apiFetch(`/api/daily-quest/today/steps/${stepId}`, {
            method: "POST",
            body: JSON.stringify({ done: !target.done }),
          });
          render();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });
  }

  async function loadToday() {
    if (!window.D2Q.getToken()) {
      render();
      return;
    }
    try {
      quest = await window.D2Q.apiFetch("/api/daily-quest/today");
      render();
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      window.D2Q.showToast(err.message, "error");
      render();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadToday();
    document.getElementById("dq-claim-btn").addEventListener("click", async () => {
      if (!quest) return;
      try {
        const res = await window.D2Q.apiFetch("/api/daily-quest/today/claim", { method: "POST" });
        quest = res;
        render();
        window.D2Q.showToast(`Claimed +${res.xp_awarded} XP! Come back tomorrow for a new quest.`, "success");
        window.D2Q.refreshLiveStats();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
        loadToday();
      }
    });
  });
})();
