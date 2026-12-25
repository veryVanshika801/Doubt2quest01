/* DOUBT2QUEST — Flashcards (js/flashcards.js) */
(function () {
  "use strict";

  let cards = [];
  let subject = "All";
  let deck = [];
  let idx = 0;
  let editingId = null;

  function rebuildDeck() {
    deck = subject === "All" ? cards.slice() : cards.filter((c) => c.subject.toLowerCase() === subject.toLowerCase());
    if (idx >= deck.length) idx = Math.max(0, deck.length - 1);
  }

  function renderSubjectFilters() {
    const bar = document.getElementById("fc-subject-filters");
    if (!bar) return;
    const esc = window.D2Q.escapeHtml;
    const subjects = ["All", ...Array.from(new Set(cards.map((c) => c.subject))).sort()];
    bar.innerHTML = subjects
      .map((s) => `<button type="button" class="filter-btn${s === subject ? " is-active" : ""}" data-fc-sub="${esc(s)}">${s === "All" ? "All Subjects" : esc(s)}</button>`)
      .join("");
    bar.querySelectorAll("[data-fc-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        subject = btn.getAttribute("data-fc-sub");
        idx = 0;
        rebuildDeck();
        renderSubjectFilters();
        render();
      });
    });
  }

  function render({ resetFlip = true } = {}) {
    const esc = window.D2Q.escapeHtml;
    const cardEl = document.getElementById("flashcard-card");
    if (resetFlip && cardEl) cardEl.classList.remove("is-flipped");

    const knownCount = cards.filter((c) => c.status === "known").length;
    const diffCount = cards.filter((c) => c.status === "difficult").length;
    document.getElementById("fc-stats").textContent = `${knownCount} Known · ${diffCount} Difficult`;

    const hasCard = deck.length > 0;
    ["fc-prev", "fc-next", "fc-revise-btn", "fc-know-btn", "fc-save-btn", "fc-edit-btn", "fc-delete-btn"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !hasCard;
    });

    if (!hasCard) {
      document.getElementById("fc-front-subject").textContent = window.D2Q.getToken() ? "Empty Deck" : "Sign In";
      document.getElementById("fc-back-subject").textContent = "—";
      document.getElementById("fc-front-text").textContent = window.D2Q.getToken()
        ? "No flashcards yet. Create one above or generate a deck with Gemini!"
        : "Log in to create, review, and save flashcards permanently.";
      document.getElementById("fc-back-text").textContent = "";
      document.getElementById("fc-counter").textContent = "0 / 0";
    } else {
      const c = deck[idx];
      document.getElementById("fc-front-subject").textContent = `${c.subject}${c.status !== "new" ? ` · ${c.status}` : ""}`;
      document.getElementById("fc-back-subject").textContent = c.subject;
      document.getElementById("fc-front-text").textContent = c.front;
      document.getElementById("fc-back-text").textContent = c.back;
      document.getElementById("fc-counter").textContent = `${idx + 1} / ${deck.length}`;
      const saveBtn = document.getElementById("fc-save-btn");
      if (saveBtn) saveBtn.textContent = c.is_saved ? "Saved" : "Save Card";
    }

    const savedGrid = document.getElementById("fc-saved-grid");
    document.getElementById("fc-saved-count").textContent = `${cards.length} card${cards.length === 1 ? "" : "s"}`;
    if (savedGrid) {
      savedGrid.innerHTML = cards.length
        ? cards
            .map(
              (sc) => `<div class="list-item" style="flex-direction:column;align-items:flex-start;gap:0.3rem;">
                <div class="meta-line" style="width:100%;justify-content:space-between;">
                  <span>${esc(sc.subject)}${sc.topic ? ` · ${esc(sc.topic)}` : ""}</span>
                  <span class="status-text ${sc.status === "known" ? "status-text--ok" : sc.status === "difficult" ? "status-text--high" : "status-text--info"}">${esc(sc.status)}</span>
                </div>
                <div class="list-item__title">${esc(sc.front)}</div>
                <div class="list-item__meta">${esc(sc.back)}</div>
              </div>`
            )
            .join("")
        : `<div class="list-item" style="grid-column:1/-1;"><div class="list-item__meta">Your deck is empty.</div></div>`;
    }
  }

  async function loadCards() {
    if (!window.D2Q.getToken()) {
      cards = [];
      rebuildDeck();
      renderSubjectFilters();
      render();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/flashcards");
      cards = data.items || [];
      rebuildDeck();
      renderSubjectFilters();
      render();
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      window.D2Q.showToast(err.message, "error");
    }
  }

  function resetCreateForm() {
    editingId = null;
    document.getElementById("fc-create-form").reset();
    document.getElementById("fc-save-form-btn").textContent = "Add Card";
    document.getElementById("fc-cancel-edit-btn").hidden = true;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const card = document.getElementById("flashcard-card");
    if (!card) return;
    const flip = () => { if (deck.length) card.classList.toggle("is-flipped"); };
    card.addEventListener("click", flip);
    card.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); flip(); } });

    document.getElementById("fc-prev").addEventListener("click", () => { if (!deck.length) return; idx = (idx - 1 + deck.length) % deck.length; render(); });
    document.getElementById("fc-next").addEventListener("click", () => { if (!deck.length) return; idx = (idx + 1) % deck.length; render(); });

    const review = async (status) => {
      if (!deck.length) return;
      const cur = deck[idx];
      try {
        const updated = await window.D2Q.apiFetch(`/api/flashcards/${cur.id}/review`, {
          method: "POST",
          body: JSON.stringify({ status }),
        });
        const i = cards.findIndex((c) => c.id === cur.id);
        if (i >= 0) cards[i] = updated;
        rebuildDeck();
        const xpMsg = updated.xp_awarded > 0 ? ` (+${updated.xp_awarded} XP)` : "";
        window.D2Q.showToast(`Marked as ${status === "known" ? "Known" : "Difficult"}${xpMsg}.`, status === "known" ? "success" : "info");
        if (updated.xp_awarded > 0) window.D2Q.refreshLiveStats();
        idx = (idx + 1) % Math.max(1, deck.length);
        render();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    };

    document.getElementById("fc-know-btn").addEventListener("click", () => review("known"));
    document.getElementById("fc-revise-btn").addEventListener("click", () => review("difficult"));

    document.getElementById("fc-save-btn").addEventListener("click", async () => {
      if (!deck.length) return;
      const cur = deck[idx];
      try {
        const updated = await window.D2Q.apiFetch(`/api/flashcards/${cur.id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_saved: !cur.is_saved }),
        });
        const i = cards.findIndex((c) => c.id === cur.id);
        if (i >= 0) cards[i] = updated;
        rebuildDeck();
        render({ resetFlip: false });
        window.D2Q.showToast(updated.is_saved ? "Saved to Library." : "Removed from saved.", "info");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("fc-edit-btn").addEventListener("click", () => {
      if (!deck.length) return;
      const cur = deck[idx];
      editingId = cur.id;
      document.getElementById("fc-new-subject").value = cur.subject;
      document.getElementById("fc-new-topic").value = cur.topic || "";
      document.getElementById("fc-new-front").value = cur.front;
      document.getElementById("fc-new-back").value = cur.back;
      document.getElementById("fc-save-form-btn").textContent = "Update Card";
      document.getElementById("fc-cancel-edit-btn").hidden = false;
      document.getElementById("fc-new-front").focus();
    });

    document.getElementById("fc-cancel-edit-btn").addEventListener("click", resetCreateForm);

    document.getElementById("fc-delete-btn").addEventListener("click", async () => {
      if (!deck.length) return;
      const cur = deck[idx];
      try {
        await window.D2Q.apiFetch(`/api/flashcards/${cur.id}`, { method: "DELETE" });
        cards = cards.filter((c) => c.id !== cur.id);
        rebuildDeck();
        renderSubjectFilters();
        render();
        window.D2Q.showToast("Flashcard deleted.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("fc-create-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in to save flashcards.", "error");
        return;
      }
      const payload = {
        subject: document.getElementById("fc-new-subject").value,
        topic: document.getElementById("fc-new-topic").value.trim(),
        front: document.getElementById("fc-new-front").value.trim(),
        back: document.getElementById("fc-new-back").value.trim(),
      };
      try {
        if (editingId) {
          const updated = await window.D2Q.apiFetch(`/api/flashcards/${editingId}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          });
          const i = cards.findIndex((c) => c.id === editingId);
          if (i >= 0) cards[i] = updated;
          window.D2Q.showToast("Flashcard updated.", "success");
        } else {
          const created = await window.D2Q.apiFetch("/api/flashcards", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          cards.unshift(created);
          idx = 0;
          window.D2Q.showToast("Flashcard created.", "success");
        }
        resetCreateForm();
        rebuildDeck();
        renderSubjectFilters();
        render();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("fc-gen-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const alertBox = document.getElementById("fc-gen-alert");
      alertBox.hidden = true;
      if (!window.D2Q.getToken()) {
        alertBox.textContent = "Please log in to generate flashcards with Gemini.";
        alertBox.hidden = false;
        return;
      }
      const btn = document.getElementById("fc-gen-btn");
      const prev = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Generating...";
      try {
        const genChapter = (new URLSearchParams(window.location.search).get("chapter") || "").trim();
        const res = await window.D2Q.apiFetch("/api/flashcards/generate", {
          method: "POST",
          timeoutMs: 45000,
          body: JSON.stringify({
            subject: document.getElementById("fc-gen-subject").value,
            topic: document.getElementById("fc-gen-topic").value.trim(),
            chapter: genChapter,
            count: Number(document.getElementById("fc-gen-count").value) || 6,
            material: document.getElementById("fc-gen-notes").value.trim(),
          }),
        });
        cards = (res.items || []).concat(cards);
        idx = 0;
        rebuildDeck();
        renderSubjectFilters();
        render();
        e.target.reset();
        if (res.is_fallback && res.notice) {
          alertBox.textContent = res.notice;
          alertBox.hidden = false;
          window.D2Q.showToast(`Created ${res.count} syllabus practice flashcards.`, "info");
        } else {
          window.D2Q.showToast(`Generated ${res.count} flashcards!`, "success");
        }
      } catch (err) {
        alertBox.textContent = err.message;
        alertBox.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = prev;
      }
    });

    const params = new URLSearchParams(window.location.search);
    const qSub = (params.get("subject") || "").trim();
    const qTopic = (params.get("topic") || "").trim();
    if (qSub) {
      window.D2Q.ensureSelectOption(document.getElementById("fc-new-subject"), qSub);
      window.D2Q.ensureSelectOption(document.getElementById("fc-gen-subject"), qSub);
    }
    if (qTopic) {
      const t1 = document.getElementById("fc-new-topic");
      const t2 = document.getElementById("fc-gen-topic");
      if (t1) t1.value = qTopic;
      if (t2) t2.value = qTopic;
    }

    loadCards();
  });
})();
