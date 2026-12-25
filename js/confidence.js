/* DOUBT2QUEST — Confidence Tracker (js/confidence.js) */
(function () {
  "use strict";

  const LABELS = ["", "Not confident", "Slightly confident", "Moderately confident", "Confident", "Very confident"];
  let items = [];
  let deleteArmedId = null;

  function render() {
    const esc = window.D2Q.escapeHtml;
    const list = document.getElementById("confidence-list");
    if (!list) return;

    if (!window.D2Q.getToken()) {
      list.innerHTML = `<div class="surface-card"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to track confidence over time and compare it with your quiz scores.</p></div>`;
      return;
    }

    if (items.length === 0) {
      list.innerHTML = `<div class="surface-card"><p class="text-muted">No confidence checks recorded yet. Rate your first topic above!</p></div>`;
      return;
    }

    list.innerHTML = items
      .map((t) => {
        const gap = t.gap || { label: "Take a quiz to compare", cls: "status-text--info", recommendation: "" };
        const hasQuiz = t.quiz_avg !== null && t.quiz_avg !== undefined;
        return `<section class="surface-card">
          <div class="card-head" style="margin-bottom:0.6rem;">
            <div>
              <h2 class="card-title">${esc(t.topic)}</h2>
              <div class="meta-line"><span>${esc(t.subject)}</span><span>·</span><span>Quiz avg: <strong class="tabular-nums">${hasQuiz ? `${t.quiz_avg}%` : "No quiz yet"}</strong></span><span>·</span><span>${t.history_count} check${t.history_count === 1 ? "" : "s"}</span></div>
            </div>
            <span class="status-text ${esc(gap.cls)}">${esc(gap.label)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap;margin-top:0.5rem;">
            <input type="range" min="1" max="5" value="${t.confidence_level}" class="conf-range" style="flex:1;min-width:180px;" data-conf-sub="${esc(t.subject)}" data-conf-topic="${esc(t.topic)}" aria-label="Confidence for ${esc(t.topic)}" />
            <strong style="min-width:165px;font-size:0.86rem;">${t.confidence_level}/5 · ${LABELS[t.confidence_level]}</strong>
          </div>
          <div class="grid-2" style="margin-top:0.85rem;gap:0.85rem;">
            <div><div class="meta-line" style="margin-bottom:0.25rem;">Confidence (${t.confidence_level * 20}%)</div><div class="progress-track"><div class="progress-fill progress-fill--yellow" style="width:${t.confidence_level * 20}%;"></div></div></div>
            <div><div class="meta-line" style="margin-bottom:0.25rem;">Quiz Performance (${hasQuiz ? `${t.quiz_avg}%` : "—"})</div><div class="progress-track"><div class="progress-fill" style="width:${hasQuiz ? t.quiz_avg : 0}%;"></div></div></div>
          </div>
          ${gap.recommendation ? `<p class="text-muted" style="font-size:0.84rem;margin-top:0.7rem;">${esc(gap.recommendation)}</p>` : ""}
          <div style="display:flex;gap:0.5rem;margin-top:0.8rem;">
            <button type="button" class="btn btn--outline btn--sm" data-conf-hist-sub="${esc(t.subject)}" data-conf-hist-topic="${esc(t.topic)}">View History</button>
            <button type="button" class="btn btn--ghost btn--sm" data-conf-del="${t.id}">${deleteArmedId === t.id ? "Confirm Delete" : "Delete"}</button>
          </div>
        </section>`;
      })
      .join("");

    list.querySelectorAll("[data-conf-topic]").forEach((slider) => {
      slider.addEventListener("input", () => {
        const val = Number(slider.value);
        const label = slider.nextElementSibling;
        if (label) label.textContent = `${val}/5 · ${LABELS[val] || ""}`;
      });
      slider.addEventListener("change", async () => {
        try {
          await window.D2Q.apiFetch("/api/confidence", {
            method: "POST",
            body: JSON.stringify({
              subject: slider.getAttribute("data-conf-sub"),
              topic: slider.getAttribute("data-conf-topic"),
              confidence_level: Number(slider.value),
            }),
          });
          window.D2Q.showToast("Confidence updated and logged in history.", "success");
          await loadConfidence();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    list.querySelectorAll("[data-conf-hist-topic]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const sub = btn.getAttribute("data-conf-hist-sub");
        const top = btn.getAttribute("data-conf-hist-topic");
        try {
          const hist = await window.D2Q.apiFetch(`/api/confidence/history?subject=${encodeURIComponent(sub)}&topic=${encodeURIComponent(top)}`);
          const panel = document.getElementById("conf-history-panel");
          document.getElementById("conf-history-title").textContent = `History — ${top} (${sub})`;
          document.getElementById("conf-history-list").innerHTML = (hist.items || [])
            .map(
              (h) => `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${h.confidence_level}/5 · ${LABELS[h.confidence_level]}</div><div class="list-item__meta">${esc(h.recorded_at.slice(0, 16).replace("T", " "))}${h.notes ? ` · ${esc(h.notes)}` : ""}</div></div></div>`
            )
            .join("");
          panel.hidden = false;
          panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    list.querySelectorAll("[data-conf-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-conf-del"));
        if (deleteArmedId !== id) {
          deleteArmedId = id;
          render();
          window.D2Q.showToast('Click "Confirm Delete" to remove this confidence topic.', "info");
          return;
        }
        try {
          await window.D2Q.apiFetch(`/api/confidence/${id}`, { method: "DELETE" });
          deleteArmedId = null;
          await loadConfidence();
          window.D2Q.showToast("Confidence topic removed.", "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });
  }

  async function loadConfidence() {
    if (!window.D2Q.getToken()) {
      items = [];
      render();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/confidence");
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
    const params = new URLSearchParams(window.location.search);
    const qSub = (params.get("subject") || "").trim();
    const qTopic = (params.get("topic") || "").trim();
    if (qSub) window.D2Q.ensureSelectOption(document.getElementById("conf-subject"), qSub);
    if (qTopic) {
      const topicEl = document.getElementById("conf-topic");
      if (topicEl) topicEl.value = qTopic;
    }

    loadConfidence();

    document.getElementById("conf-add-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in to save confidence checks.", "error");
        return;
      }
      try {
        await window.D2Q.apiFetch("/api/confidence", {
          method: "POST",
          body: JSON.stringify({
            subject: document.getElementById("conf-subject").value,
            topic: document.getElementById("conf-topic").value.trim(),
            confidence_level: Number(document.getElementById("conf-level").value),
            notes: document.getElementById("conf-notes").value.trim(),
          }),
        });
        document.getElementById("conf-topic").value = "";
        document.getElementById("conf-notes").value = "";
        await loadConfidence();
        window.D2Q.showToast("Confidence check saved.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("conf-history-close").addEventListener("click", () => {
      document.getElementById("conf-history-panel").hidden = true;
    });
  });
})();
