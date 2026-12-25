/* DOUBT2QUEST — Personalised Revision Queue (js/revision.js) */
(function () {
  "use strict";

  let items = [];

  function render() {
    const esc = window.D2Q.escapeHtml;
    const activeList = document.getElementById("revision-active-list");
    const doneList = document.getElementById("revision-done-list");

    if (!window.D2Q.getToken()) {
      document.getElementById("rev-high-count").textContent = "0";
      document.getElementById("rev-med-count").textContent = "0";
      document.getElementById("rev-done-count").textContent = "0";
      document.getElementById("rev-pct").textContent = "0%";
      activeList.innerHTML = `<div class="list-item"><div class="list-item__meta"><a href="../login.html" class="card-link">Log in</a> to view your personalised revision queue.</div></div>`;
      doneList.innerHTML = `<div class="list-item"><div class="list-item__meta">Sign in to track completed revisions.</div></div>`;
      return;
    }

    const active = items.filter((i) => !i.done);
    const done = items.filter((i) => i.done);

    document.getElementById("rev-high-count").textContent = String(active.filter((i) => i.priority === "High").length);
    document.getElementById("rev-med-count").textContent = String(active.filter((i) => i.priority === "Medium").length);
    document.getElementById("rev-done-count").textContent = String(done.length);
    document.getElementById("rev-pct").textContent = items.length ? `${Math.round((done.length / items.length) * 100)}%` : "0%";

    const clsMap = { High: "status-text--high", Medium: "status-text--med", Low: "status-text--ok" };
    const qTopic = (new URLSearchParams(window.location.search).get("topic") || "").trim().toLowerCase();
    activeList.innerHTML = active.length
      ? active
          .map(
            (i) => {
              const isLinked = qTopic && (i.topic || "").toLowerCase() === qTopic;
              const chParam = i.chapter ? `&chapter=${encodeURIComponent(i.chapter)}` : "";
              const qBase = `subject=${encodeURIComponent(i.subject || "")}&topic=${encodeURIComponent(i.topic || "")}${chParam}`;
              return `<div class="list-item" style="flex-wrap:wrap;gap:0.65rem;${isLinked ? "border-left:4px solid var(--color-yellow);padding-left:0.65rem;" : ""}">
              <div class="list-item__main">
                <div class="list-item__title">${esc(i.topic)} <span class="status-text ${clsMap[i.priority] || "status-text--med"}">· ${esc(i.priority)}</span></div>
                <div class="list-item__meta">${esc(i.subject)}${i.chapter ? ` · ${esc(i.chapter)}` : ""} · ${esc(i.reason)}</div>
              </div>
              <div style="display:flex;gap:0.4rem;flex-wrap:wrap;align-items:center;">
                <a href="${esc(`quiz.html?${qBase}&revision=1`)}" class="btn btn--ghost btn--sm">Quiz</a>
                <a href="${esc(`flashcards.html?${qBase}`)}" class="btn btn--ghost btn--sm">Flashcards</a>
                <a href="${esc(`doubt.html?${qBase}`)}" class="btn btn--ghost btn--sm">Ask Doubt</a>
                <button type="button" class="btn btn--outline btn--sm" data-rev-complete="${esc(i.topic_key)}">Mark Done</button>
              </div>
            </div>`;
            }
          )
          .join("")
      : `<div class="list-item"><div class="list-item__meta">${items.length === 0 ? "Nothing queued yet. Complete quizzes, mark difficult flashcards, or rate confidence to populate recommendations." : "All recommended revisions completed!"}</div></div>`;

    doneList.innerHTML = done.length
      ? done
          .map(
            (i) => `<div class="list-item">
              <div class="list-item__main">
                <div class="list-item__title">${esc(i.topic)}</div>
                <div class="list-item__meta">${esc(i.subject)}</div>
              </div>
              <button type="button" class="btn btn--ghost btn--sm" data-rev-undo="${esc(i.topic_key)}">Undo</button>
            </div>`
          )
          .join("")
      : `<div class="list-item"><div class="list-item__meta">Nothing marked completed yet.</div></div>`;

    activeList.querySelectorAll("[data-rev-complete]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const key = btn.getAttribute("data-rev-complete");
        const item = items.find((x) => x.topic_key === key);
        if (!item) return;
        try {
          await window.D2Q.apiFetch("/api/progress/revision/complete", {
            method: "POST",
            body: JSON.stringify({ topic_key: key, subject: item.subject, topic: item.topic }),
          });
          await loadRevision();
          window.D2Q.showToast("Revision marked complete.", "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    doneList.querySelectorAll("[data-rev-undo]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const key = btn.getAttribute("data-rev-undo");
        try {
          await window.D2Q.apiFetch(`/api/progress/revision/complete?topic_key=${encodeURIComponent(key)}`, {
            method: "DELETE",
          });
          await loadRevision();
          window.D2Q.showToast("Moved back to revision queue.", "info");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });
  }

  async function loadRevision() {
    if (!window.D2Q.getToken()) {
      items = [];
      render();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/progress/revision");
      items = data.items || [];
      render();
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        items = [];
        render();
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", loadRevision);
})();
