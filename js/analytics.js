/* DOUBT2QUEST — Learning Analytics (js/analytics.js) */
(function () {
  "use strict";

  async function loadAnalytics(range) {
    const esc = window.D2Q.escapeHtml;
    const banner = document.getElementById("analytics-banner-text");
    const kpiEl = document.getElementById("analytics-kpis");
    const barEl = document.getElementById("analytics-bar-chart");
    const topicEl = document.getElementById("analytics-topic-list");
    const subEl = document.getElementById("analytics-chart-sub");

    const sylEl = document.getElementById("analytics-syllabus-list");
    if (!window.D2Q.getToken()) {
      if (banner) banner.innerHTML = `<strong>Sign In Required:</strong> <a href="../login.html" class="card-link">Log in</a> to view your personal learning analytics.`;
      kpiEl.innerHTML = "";
      barEl.innerHTML = `<div class="list-item"><div class="list-item__meta">No analytics to display while signed out.</div></div>`;
      topicEl.innerHTML = `<div class="list-item"><div class="list-item__meta">Log in and take a quiz to see topic scores.</div></div>`;
      if (sylEl) sylEl.innerHTML = `<div class="list-item"><div class="list-item__meta">Log in to track syllabus completion by subject.</div></div>`;
      return;
    }

    try {
      const d = await window.D2Q.apiFetch(`/api/progress/analytics?range=${encodeURIComponent(range)}`);
      if (banner) banner.innerHTML = `<strong>Live Learning Analytics:</strong> Showing real activity from your account (${esc(d.study_time_label)} logged this ${range === "month" ? "month" : "week"}).`;
      subEl.textContent = range === "month" ? "Minutes studied per week (last 4 weeks)" : "Minutes studied per day (last 7 days)";

      const kpis = [
        { label: "Total Study Time", value: d.study_time_label, sub: `${d.activity_events} logged activit${d.activity_events === 1 ? "y" : "ies"}` },
        { label: "Average Quiz Score", value: d.avg_quiz_score === null ? "—" : `${d.avg_quiz_score}%`, sub: `${d.quizzes_taken} attempt${d.quizzes_taken === 1 ? "" : "s"}` },
        { label: "Doubts Solved", value: String(d.doubts_solved), sub: `${d.quests_completed} quest${d.quests_completed === 1 ? "" : "s"} completed` },
        { label: "Syllabus Progress", value: `${d.syllabus_summary?.completion_pct ?? 0}%`, sub: `${d.syllabus_summary?.completed_topics ?? 0}/${d.syllabus_summary?.total_topics ?? 0} done · ${d.syllabus_summary?.mastered_topics ?? 0} mastered · ${d.syllabus_summary?.needs_revision_topics ?? 0} need revision` },
      ];
      kpiEl.innerHTML = kpis
        .map((k) => `<div class="kpi-card"><div class="kpi-card__label">${esc(k.label)}</div><div class="kpi-card__value tabular-nums">${esc(k.value)}</div><div class="kpi-card__sub">${esc(k.sub)}</div></div>`)
        .join("");

      const maxVal = Math.max(10, Number(d.max || 10));
      barEl.innerHTML = (d.bars || [])
        .map((b) => `<div class="bar-col${b.peak ? " is-peak" : ""}"><span class="bar-col__value">${b.value}m</span><div class="bar-col__track"><div class="bar-col__fill" style="height:${Math.round((Number(b.value || 0) / maxVal) * 100)}%;"></div></div><span class="bar-col__label">${esc(b.label)}</span></div>`)
        .join("");

      const topics = d.topic_scores || [];
      topicEl.innerHTML = topics.length
        ? topics
            .map((t) => {
              const score = Math.round(Number(t.score || 0));
              const cls = score >= 80 ? "progress-fill--success" : score >= 60 ? "progress-fill--orange" : "progress-fill--danger";
              return `<div class="list-item" style="flex-direction:column;align-items:stretch;gap:0.4rem;"><div style="display:flex;justify-content:space-between;"><strong style="font-size:0.9rem;">${esc(t.topic)} <span class="text-muted" style="font-weight:400;">(${esc(t.subject)})</span></strong><span class="tabular-nums" style="font-weight:700;">${score}%</span></div><div class="progress-track"><div class="progress-fill ${cls}" style="width:${score}%;"></div></div></div>`;
            })
            .join("")
        : `<div class="list-item"><div class="list-item__meta">No quiz attempts recorded yet. Complete a quiz to see topic-wise accuracy.</div></div>`;

      if (sylEl) {
        const subs = d.syllabus_by_subject || [];
        const qSub = (new URLSearchParams(window.location.search).get("subject") || "").trim().toLowerCase();
        sylEl.innerHTML = subs.length
          ? subs
              .map(
                (s) => {
                  const hi = qSub && (s.name || "").toLowerCase() === qSub;
                  return `<div class="list-item" style="flex-direction:column;align-items:stretch;gap:0.4rem;${hi ? "border-left:4px solid var(--color-yellow);padding-left:0.65rem;" : ""}"><div style="display:flex;justify-content:space-between;"><strong style="font-size:0.9rem;">${esc(s.name)} <span class="text-muted" style="font-weight:400;">(${s.completed_topics}/${s.total_topics} completed · ${s.mastered_topics ?? 0} mastered · ${s.needs_revision_topics ?? 0} need revision · ${s.in_progress_topics} in progress)</span></strong><span class="tabular-nums" style="font-weight:700;">${s.completion_pct}%</span></div><div class="progress-track"><div class="progress-fill progress-fill--yellow" style="width:${s.completion_pct}%;"></div></div></div>`;
                }
              )
              .join("")
          : `<div class="list-item"><div class="list-item__meta">No syllabus subjects added yet. <a href="syllabus.html" class="card-link">Set up your syllabus →</a></div></div>`;
      }
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        if (banner) banner.innerHTML = `<strong>Session Expired:</strong> <a href="../login.html" class="card-link">Log in</a> to view your personal learning analytics.`;
        kpiEl.innerHTML = "";
        barEl.innerHTML = `<div class="list-item"><div class="list-item__meta">Sign in again to load activity.</div></div>`;
        topicEl.innerHTML = `<div class="list-item"><div class="list-item__meta">Sign in again to load quiz scores.</div></div>`;
        if (sylEl) sylEl.innerHTML = `<div class="list-item"><div class="list-item__meta">Sign in again to load syllabus progress.</div></div>`;
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadAnalytics("week");
    document.querySelectorAll("[data-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-range]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        loadAnalytics(btn.getAttribute("data-range"));
      });
    });
  });
})();
