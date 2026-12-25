/* DOUBT2QUEST — Achievements & Badges (js/achievements.js) */
(function () {
  "use strict";

  const RANK_TITLES = [
    "Curious Learner",
    "Concept Builder",
    "Quiz Challenger",
    "Knowledge Explorer",
    "Topic Strategist",
    "Quest Scholar",
    "Master Thinker",
  ];

  let badges = [];
  let activeFilter = "all";

  function render() {
    const esc = window.D2Q.escapeHtml;
    const grid = document.getElementById("achievements-grid");
    if (!grid) return;

    if (!window.D2Q.getToken()) {
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to track your XP, streaks, and earned badges.</p></div>`;
      return;
    }

    const list = badges.filter((b) => activeFilter === "all" || (activeFilter === "earned" ? b.earned : !b.earned));
    if (list.length === 0) {
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;"><p class="text-muted">No badges in this category yet.</p></div>`;
      return;
    }

    grid.innerHTML = list
      .map(
        (b) => `<article class="badge-card ${b.earned ? "is-earned" : "is-locked"}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div class="badge-icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="8" r="6"/><path d="M8.2 13.9L7 22l5-3 5 3-1.2-8.1"/></svg>
            </div>
            <span class="status-text ${b.earned ? "status-text--ok" : "status-text--med"}">${b.earned ? "Earned" : `${b.pct}%`}</span>
          </div>
          <h2 class="card-title">${esc(b.title)}</h2>
          <p class="text-muted" style="font-size:0.86rem;">${esc(b.desc)}</p>
          <div class="progress-track"><div class="progress-fill ${b.earned ? "progress-fill--success" : "progress-fill--yellow"}" style="width:${b.pct}%;"></div></div>
          <div class="meta-line tabular-nums">+${b.xp} XP · ${b.current}/${b.target}</div>
        </article>`
      )
      .join("");
  }

  async function loadAchievements() {
    if (!window.D2Q.getToken()) {
      document.getElementById("ach-sync-label").textContent = "Sign in to sync";
      render();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/progress/achievements");
      const level = data.level || 1;
      const totalXp = Number(data.total_xp || 0);
      const toNext = Number(data.xp_to_next_level ?? 375);
      const rankTitle = RANK_TITLES[Math.min(level - 1, RANK_TITLES.length - 1)];
      const pct = Math.max(0, Math.min(100, Math.round(((375 - toNext) / 375) * 100)));

      document.getElementById("ach-sync-label").textContent = "Synced to SQLite";
      document.getElementById("ach-level-heading").textContent = `Level ${level} · ${rankTitle}`;
      document.getElementById("ach-xp-sub").textContent = `${totalXp.toLocaleString()} XP earned · ${toNext} XP until Level ${level + 1}`;
      document.getElementById("ach-streak-pill").textContent = `${data.current_streak || 0}-Day Streak`;
      document.getElementById("ach-xp-bar").style.width = `${pct}%`;

      badges = data.badges || [];
      render();
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        badges = [];
        document.getElementById("ach-sync-label").textContent = "Sign in to sync";
        render();
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadAchievements();
    document.querySelectorAll("[data-ach]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-ach]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        activeFilter = btn.getAttribute("data-ach");
        render();
      });
    });
  });
})();
