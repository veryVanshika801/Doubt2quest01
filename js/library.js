/* DOUBT2QUEST — Personal Learning Library (js/library.js) */
(function () {
  "use strict";

  let items = [];
  let filterType = "All";
  let query = "";

  function formatDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  }

  function render() {
    const esc = window.D2Q.escapeHtml;
    const grid = document.getElementById("library-grid");
    if (!grid) return;

    if (!window.D2Q.getToken()) {
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to view your saved doubts, flashcards, PDFs, and quests.</p></div>`;
      return;
    }

    const filtered = items.filter(
      (i) =>
        (filterType === "All" || i.type === filterType) &&
        (!query || i.title.toLowerCase().includes(query) || i.subject.toLowerCase().includes(query))
    );
    if (filtered.length === 0) {
      grid.innerHTML = `<div class="surface-card" style="grid-column:1/-1;text-align:center;"><p class="text-muted">${items.length === 0 ? "Your library is empty. Save an explanation, create a flashcard, upload a PDF, or start a quest." : "No saved items match your search."}</p></div>`;
      return;
    }
    grid.innerHTML = filtered
      .map(
        (i) => `<article class="surface-card" style="display:flex;flex-direction:column;gap:0.65rem;">
          <div class="meta-line"><span>${esc(i.type)}</span><span>·</span><span>${esc(i.subject)}</span></div>
          <h2 class="card-title">${esc(i.title)}</h2>
          ${i.meta ? `<p class="text-muted" style="font-size:0.84rem;">${esc(i.meta)}</p>` : ""}
          <div class="meta-line" style="margin-top:auto;justify-content:space-between;padding-top:0.5rem;">
            <span>${esc(formatDate(i.date))}</span>
            <a href="${esc(i.href)}" class="card-link">Open</a>
          </div>
        </article>`
      )
      .join("");
  }

  async function loadLibrary() {
    if (!window.D2Q.getToken()) {
      items = [];
      render();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/progress/library");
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

  document.addEventListener("DOMContentLoaded", () => {
    loadLibrary();
    document.querySelectorAll("[data-lib]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-lib]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        filterType = btn.getAttribute("data-lib");
        render();
      });
    });
    document.getElementById("lib-search").addEventListener("input", (e) => {
      query = e.target.value.trim().toLowerCase();
      render();
    });
  });
})();
