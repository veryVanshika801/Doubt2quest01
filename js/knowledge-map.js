/* DOUBT2QUEST — Interactive Knowledge Map (js/knowledge-map.js) */
(function () {
  "use strict";

  function labelFor(st) {
    return (
      {
        mastered: "Mastered",
        completed: "Completed (Quiz Pending)",
        in_progress: "In Progress",
        learning: "Learning",
        needs_revision: "Needs Revision",
        weak: "Needs Revision",
        not_started: "Not Started",
      }[st] || st
    );
  }

  function statusClass(st) {
    if (st === "not_started") return "locked";
    if (st === "needs_revision" || st === "weak") return "weak";
    if (st === "completed" || st === "in_progress" || st === "learning") return "learning";
    if (st === "mastered") return "mastered";
    return "locked";
  }

  async function loadMap(subject = "") {
    const esc = window.D2Q.escapeHtml;
    const filters = document.getElementById("kmap-filters");
    const grid = document.getElementById("kmap-grid");
    const detail = document.getElementById("kmap-detail");

    if (!window.D2Q.getToken()) {
      filters.innerHTML = "";
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to view your live topic mastery map.</p></div>`;
      detail.innerHTML = `<h2 class="card-title">Sign In Required</h2><p class="text-muted" style="margin-top:0.5rem;font-size:0.9rem;">Your knowledge map builds automatically from your syllabus topics, doubts, and quiz results.</p>`;
      return;
    }

    try {
      const qs = subject ? `?subject=${encodeURIComponent(subject)}` : "";
      const data = await window.D2Q.apiFetch(`/api/progress/knowledge-map${qs}`);
      const subjects = data.subjects || [];
      const activeSub = data.active_subject || "";
      const nodes = data.nodes || [];

      filters.innerHTML = subjects
        .map(
          (sub) => `<button type="button" class="filter-btn${sub === activeSub ? " is-active" : ""}" data-km-sub="${esc(sub)}">${esc(sub)}</button>`
        )
        .join("");

      filters.querySelectorAll("[data-km-sub]").forEach((btn) => {
        btn.addEventListener("click", () => loadMap(btn.getAttribute("data-km-sub")));
      });

      if (nodes.length === 0) {
        grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;"><p class="text-muted">No topic nodes yet. Add topics in your <a href="syllabus.html" class="card-link">Syllabus Tracker</a>, take a quiz, or ask a doubt to populate your Knowledge Map.</p></div>`;
        detail.innerHTML = `<h2 class="card-title">Empty Map</h2><p class="text-muted" style="margin-top:0.5rem;font-size:0.9rem;">Topics appear here automatically as you study.</p>`;
        return;
      }

      grid.innerHTML = nodes
        .map(
          (n, i) => `<button type="button" class="kmap-node kmap-node--${statusClass(n.status)}" data-node="${i}">
            <div class="meta-line"><span>${esc(labelFor(n.status))}</span><span>·</span><span class="tabular-nums">${n.quiz_score !== null ? `${n.quiz_score}%` : n.syllabus_status || "—"}</span></div>
            <div class="kmap-node__title">${esc(n.title)}</div>
          </button>`
        )
        .join("");

      const showNode = (n) => {
        const chParam = n.chapter ? `&chapter=${encodeURIComponent(n.chapter)}` : "";
        detail.innerHTML = `
          <div class="meta-line"><span>${esc(n.subject)}</span>${n.chapter ? `<span>·</span><span>${esc(n.chapter)}</span>` : ""}<span>·</span><span>${esc(labelFor(n.status))}</span></div>
          <h2 class="display-md" style="margin-top:0.35rem;">${esc(n.title)}</h2>
          <div class="stack-list" style="margin-top:1.1rem;">
            <div class="list-item"><div class="list-item__main"><div class="list-item__title">Quiz Accuracy</div><div class="list-item__meta">${n.quiz_attempts} attempt${n.quiz_attempts === 1 ? "" : "s"}</div></div><strong class="tabular-nums">${n.quiz_score !== null ? `${n.quiz_score}%` : "—"}</strong></div>
            <div class="list-item"><div class="list-item__main"><div class="list-item__title">Doubts Asked</div><div class="list-item__meta">Related questions</div></div><strong class="tabular-nums">${n.doubt_count || 0}</strong></div>
            <div class="list-item"><div class="list-item__main"><div class="list-item__title">Prerequisite</div><div class="list-item__meta">${esc(n.prereq || "None")}</div></div></div>
            <div class="list-item"><div class="list-item__main"><div class="list-item__title">Recommended Next Step</div><div class="list-item__meta">${esc(n.action)}</div></div></div>
          </div>
          <div style="margin-top:1.1rem;display:flex;gap:0.6rem;flex-wrap:wrap;">
            <a href="${esc(`doubt.html?subject=${encodeURIComponent(n.subject)}&topic=${encodeURIComponent(n.title)}${chParam}`)}" class="btn btn--dark btn--sm">Ask a Doubt</a>
            <a href="${esc(`quiz.html?subject=${encodeURIComponent(n.subject)}&topic=${encodeURIComponent(n.title)}${chParam}`)}" class="btn btn--outline btn--sm">Practise Quiz</a>
            <a href="${esc(`flashcards.html?subject=${encodeURIComponent(n.subject)}&topic=${encodeURIComponent(n.title)}${chParam}`)}" class="btn btn--ghost btn--sm">Flashcards</a>
            <a href="${esc(`syllabus.html?subject=${encodeURIComponent(n.subject)}`)}" class="btn btn--ghost btn--sm">Open Syllabus</a>
          </div>`;
      };

      const qTopic = (new URLSearchParams(window.location.search).get("topic") || "").trim().toLowerCase();
      const matched = qTopic ? nodes.find((n) => (n.title || "").toLowerCase() === qTopic) : null;
      showNode(matched || nodes[0]);
      grid.querySelectorAll("[data-node]").forEach((btn) => {
        btn.addEventListener("click", () => showNode(nodes[Number(btn.getAttribute("data-node"))]));
      });
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        filters.innerHTML = "";
        grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to view your live topic mastery map.</p></div>`;
        detail.innerHTML = `<h2 class="card-title">Session Expired</h2><p class="text-muted" style="margin-top:0.5rem;font-size:0.9rem;">Please sign in again to load your map.</p>`;
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const qSub = (new URLSearchParams(window.location.search).get("subject") || "").trim();
    loadMap(qSub);
  });
})();
