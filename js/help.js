/* DOUBT2QUEST — Help & Feedback (js/help.js) */
(function () {
  "use strict";

  async function loadFaqs() {
    const esc = window.D2Q.escapeHtml;
    const guideEl = document.getElementById("help-guide-grid");
    const faqEl = document.getElementById("help-faq-list");
    try {
      const data = await window.D2Q.apiFetch("/api/help/faqs");
      if (guideEl) {
        const steps = Array.isArray(data.guide) ? data.guide : [];
        guideEl.innerHTML = steps
          .map(
            (s) =>
              `<div class="kpi-card"><div class="kpi-card__label">${esc(s.step)}</div><div class="kpi-card__sub" style="margin-top:0.35rem;font-size:0.84rem;color:var(--color-ink-soft);">${esc(s.detail)}</div></div>`
          )
          .join("");
      }
      if (faqEl) {
        const faqs = Array.isArray(data.faqs) ? data.faqs : [];
        faqEl.innerHTML = faqs
          .map(
            (item) =>
              `<details class="list-item" style="flex-direction:column;align-items:stretch;cursor:pointer;">
                <summary style="font-weight:700;list-style:none;">${esc(item.q)}</summary>
                <p class="list-item__meta" style="margin-top:0.45rem;line-height:1.5;">${esc(item.a)}</p>
              </details>`
          )
          .join("");
      }
    } catch (err) {
      if (faqEl) faqEl.innerHTML = `<div class="list-item"><div class="list-item__meta">${esc(err.message)}</div></div>`;
    }
  }

  async function loadReports() {
    const esc = window.D2Q.escapeHtml;
    const listEl = document.getElementById("help-reports-list");
    const countEl = document.getElementById("help-reports-count");
    if (!window.D2Q.getToken()) {
      if (countEl) countEl.textContent = "Sign in required";
      if (listEl) {
        listEl.innerHTML = `<div class="list-item"><div class="list-item__meta"><a href="../login.html" class="card-link">Log in</a> to submit issues and track your reports.</div></div>`;
      }
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/help/feedback");
      const items = Array.isArray(data.items) ? data.items : [];
      if (countEl) countEl.textContent = `${items.length} report${items.length === 1 ? "" : "s"}`;
      if (listEl) {
        if (items.length === 0) {
          listEl.innerHTML = `<div class="list-item"><div class="list-item__meta">No feedback or bug reports submitted yet.</div></div>`;
        } else {
          listEl.innerHTML = items
            .map(
              (r) =>
                `<div class="list-item" style="flex-direction:column;align-items:stretch;gap:0.25rem;">
                  <div style="display:flex;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
                    <strong>${esc(r.subject)}</strong>
                    <span class="status-text status-text--med" style="text-transform:uppercase;">${esc(r.status || "open")} · ${esc(r.category || "feedback")}</span>
                  </div>
                  <div class="list-item__meta">${esc(r.message)}</div>
                  <div class="meta-line" style="font-size:0.75rem;">${r.page_ref ? `Module: ${esc(r.page_ref)} · ` : ""}${esc(String(r.created_at || "").slice(0, 10))}</div>
                </div>`
            )
            .join("");
        }
      }
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      if (listEl) listEl.innerHTML = `<div class="list-item"><div class="list-item__meta">${esc(err.message)}</div></div>`;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadFaqs();
    loadReports();

    const form = document.getElementById("help-feedback-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!window.D2Q.getToken()) {
          window.D2Q.showToast("Please log in to submit feedback or bug reports.", "error");
          return;
        }
        const btn = document.getElementById("help-submit-btn");
        const prev = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Submitting...";
        try {
          await window.D2Q.apiFetch("/api/help/feedback", {
            method: "POST",
            body: JSON.stringify({
              category: document.getElementById("help-category").value,
              page_ref: document.getElementById("help-page-ref").value.trim(),
              subject: document.getElementById("help-subject").value.trim(),
              message: document.getElementById("help-message").value.trim(),
            }),
          });
          form.reset();
          window.D2Q.showToast("Thank you! Your report has been saved.", "success");
          await loadReports();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        } finally {
          btn.disabled = false;
          btn.textContent = prev;
        }
      });
    }
  });
})();
