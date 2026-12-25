/* DOUBT2QUEST — My AI Memory Controller (js/memory.js)
   Manages persistent long-term memory inspection, timeline filtering,
   portable JSON export/import with preview, privacy controls, and live PS08 checks. */
(function () {
  "use strict";

  const CATEGORY_LABELS = {
    profile: "Profile",
    history: "History",
    knowledge: "Knowledge",
    interaction: "Interaction",
  };

  const MISTAKE_LABELS = {
    isolated_mistake: { text: "Isolated mistake", cls: "status-text--med", desc: "One miss doesn't mean weakness — keep practicing gently." },
    recurring_difficulty: { text: "Recurring difficulty", cls: "status-text--high", desc: "Prioritized in your Revision Coach and Daily Quest." },
    improving: { text: "Improving", cls: "status-text--info", desc: "Recent attempts show stronger understanding." },
    resolved: { text: "Resolved", cls: "status-text--ok", desc: "Consistent correct answers logged." },
    mastered: { text: "Mastered", cls: "status-text--ok", desc: "Demonstrated strong mastery." },
  };

  let activeTab = "overview";
  let activeCategory = "";
  let activeSubject = "";
  let searchQuery = "";
  let pendingDeleteId = null;
  let armedClearCategory = null;
  let armedClearAll = false;
  let pendingImportPayload = null;
  let searchTimer = null;

  function esc(val) {
    return window.D2Q.escapeHtml(val);
  }

  function formatTimestamp(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return String(iso).slice(0, 16);
    }
  }

  function humanizeStyle(style) {
    if (!style) return "Default";
    const map = {
      balanced: "Balanced",
      simpler: "Simpler",
      example: "Example-first",
      analogy: "Analogy",
      step_by_step: "Step-by-step",
    };
    return map[style] || style.replace(/_/g, " ");
  }

  function humanizeEventType(type) {
    return String(type || "event")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function setStatusStats(stats, settings) {
    const totalEl = document.getElementById("mem-kpi-total");
    const breakdownEl = document.getElementById("mem-kpi-breakdown");
    const retEl = document.getElementById("mem-kpi-retrievals");
    const misEl = document.getElementById("mem-kpi-mistakes");
    const misSubEl = document.getElementById("mem-kpi-mistakes-sub");
    const statusEl = document.getElementById("mem-kpi-status");
    const styleEl = document.getElementById("mem-kpi-style");
    const bannerEl = document.getElementById("memory-status-text");

    if (stats) {
      const cat = stats.by_category || {};
      if (totalEl) totalEl.textContent = String(stats.total_memories ?? 0);
      if (breakdownEl) {
        breakdownEl.textContent = `${cat.profile || 0} profile · ${cat.history || 0} history · ${cat.knowledge || 0} knowledge`;
      }
      if (retEl) retEl.textContent = String(stats.total_retrievals ?? 0);
      if (misEl) misEl.textContent = String(stats.mistakes?.total ?? 0);
      if (misSubEl) {
        misSubEl.textContent = `${stats.mistakes?.recurring_difficulty || 0} recurring · ${stats.mistakes?.improving || 0} improving`;
      }
    }

    const enabled = settings ? Boolean(settings.memory_enabled) : Boolean(stats?.memory_enabled);
    const style = settings?.preferred_explanation_style ?? stats?.preferred_explanation_style ?? "";
    if (statusEl) {
      statusEl.textContent = enabled ? "ON" : "OFF";
      statusEl.className = `kpi-card__value ${enabled ? "status-text--ok" : "status-text--med"}`;
    }
    if (styleEl) styleEl.textContent = `Style: ${humanizeStyle(style)}`;

    const toggleEl = document.getElementById("ctrl-memory-enabled");
    if (toggleEl) toggleEl.checked = enabled;
    const styleSel = document.getElementById("ctrl-style-select");
    if (styleSel) styleSel.value = style || "";

    if (bannerEl) {
      bannerEl.innerHTML = enabled
        ? "<strong>AI Memory Active:</strong> Relevant memories are retrieved automatically for your doubts, quizzes, flashcards, quests, daily challenges, and revision queue."
        : "<strong>AI Memory Paused:</strong> Personalization is OFF. Gemini will not receive stored memories, and new activity will not be saved until you turn it back ON.";
    }
  }

  function renderProfileAndMistakes(memories, mistakes) {
    const profileEl = document.getElementById("mem-profile-list");
    const mistakeEl = document.getElementById("mem-mistakes-list");

    if (profileEl) {
      const profileRows = (memories || []).filter((m) => m.category === "profile").slice(0, 6);
      profileEl.innerHTML = profileRows.length
        ? profileRows
            .map(
              (m) => `<div class="list-item">
                <div class="list-item__main">
                  <div class="list-item__title">${esc(m.title)}</div>
                  <div class="list-item__meta">${esc(m.content)}</div>
                </div>
              </div>`
            )
            .join("")
        : `<div class="list-item"><div class="list-item__meta">No profile memories yet. Click "Sync Existing Records" or update <a href="settings.html" class="card-link">Settings</a>.</div></div>`;
    }

    if (mistakeEl) {
      const list = Array.isArray(mistakes) ? mistakes : [];
      mistakeEl.innerHTML = list.length
        ? list
            .slice(0, 8)
            .map((m) => {
              const info = MISTAKE_LABELS[m.status] || { text: humanizeEventType(m.status), cls: "status-text--info", desc: "" };
              return `<div class="list-item">
                <div class="list-item__main">
                  <div class="list-item__title">${esc(m.topic || m.subject)}</div>
                  <div class="list-item__meta">${esc(m.subject)} · ${m.correct_count || 0} correct · ${m.incorrect_count || 0} missed${info.desc ? ` · ${esc(info.desc)}` : ""}</div>
                </div>
                <span class="status-text ${info.cls}">${esc(info.text)}</span>
              </div>`;
            })
            .join("")
        : `<div class="list-item"><div class="list-item__meta">No quiz mistake or mastery patterns recorded yet. Take a <a href="quiz.html" class="card-link">Quiz</a> to start tracking understanding over time.</div></div>`;
    }
  }

  function renderMemoryList(memories) {
    const listEl = document.getElementById("mem-records-list");
    if (!listEl) return;

    if (!memories || memories.length === 0) {
      listEl.innerHTML = `<div class="list-item"><div class="list-item__meta">No matching memories found. Try clearing filters, clicking "Sync Existing Records", or adding a learning goal.</div></div>`;
      return;
    }

    listEl.innerHTML = memories
      .map((m) => {
        const isArmed = pendingDeleteId === m.id;
        const tags = Array.isArray(m.tags) && m.tags.length
          ? m.tags.slice(0, 6).map((t) => `<span class="memory-tag">${esc(t)}</span>`).join("")
          : "";
        return `<article class="memory-card">
          <div class="memory-card__head">
            <div style="min-width:0;flex:1;">
              <div class="memory-card__meta">
                <span class="status-text status-text--info">${esc(CATEGORY_LABELS[m.category] || m.category)}</span>
                ${m.subject ? `<span>· ${esc(m.subject)}</span>` : ""}
                ${m.topic ? `<span>· ${esc(m.topic)}</span>` : ""}
                ${m.status && m.status !== "active" ? `<span>· ${esc(humanizeEventType(m.status))}</span>` : ""}
              </div>
              <h3 class="memory-card__title">${esc(m.title)}</h3>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-delete-memory="${m.id}">
              ${isArmed ? "Confirm Delete" : "Delete"}
            </button>
          </div>
          <p class="memory-card__body">${esc(m.content)}</p>
          <div class="memory-card__foot">
            <div class="memory-tags">${tags}</div>
            <div class="text-muted" style="font-size:0.75rem;">
              Source: ${esc(humanizeEventType(m.source_type || "system"))}
              · Seen ${Number(m.evidence_count) || 1}x
              · Retrieved ${Number(m.retrieval_count) || 0}x
              · Updated ${esc(formatTimestamp(m.updated_at || m.created_at))}
            </div>
          </div>
        </article>`;
      })
      .join("");

    listEl.querySelectorAll("[data-delete-memory]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-delete-memory"));
        if (pendingDeleteId !== id) {
          pendingDeleteId = id;
          renderMemoryList(memories);
          window.D2Q.showToast('Click "Confirm Delete" to remove this memory item.', "info", 2400);
          return;
        }
        try {
          await window.D2Q.apiFetch(`/api/memory/${id}`, { method: "DELETE" });
          pendingDeleteId = null;
          window.D2Q.showToast("Memory item deleted.", "success");
          await loadOverview();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });
  }

  function populateSelect(selectEl, values, placeholder, selectedValue) {
    if (!selectEl) return;
    const current = selectedValue !== undefined ? selectedValue : selectEl.value;
    const opts = [`<option value="">${esc(placeholder)}</option>`];
    (values || []).forEach((v) => {
      const val = String(v);
      const label = placeholder.includes("type") ? humanizeEventType(val) : val;
      opts.push(`<option value="${esc(val)}">${esc(label)}</option>`);
    });
    selectEl.innerHTML = opts.join("");
    if (current && Array.from(selectEl.options).some((o) => o.value === current)) {
      selectEl.value = current;
    }
  }

  async function loadOverview() {
    const qs = new URLSearchParams();
    if (activeCategory) qs.set("category", activeCategory);
    if (activeSubject) qs.set("subject", activeSubject);
    if (searchQuery) qs.set("q", searchQuery);

    const [filtered, full] = await Promise.all([
      window.D2Q.apiFetch(`/api/memory?${qs.toString()}`),
      activeCategory || activeSubject || searchQuery
        ? window.D2Q.apiFetch("/api/memory?category=profile&limit=10")
        : Promise.resolve(null),
    ]);

    setStatusStats(filtered.stats, filtered.settings);
    populateSelect(document.getElementById("mem-subject-filter"), filtered.subjects, "All subjects", activeSubject);
    renderProfileAndMistakes(full ? full.memories : filtered.memories, filtered.mistake_patterns);
    renderMemoryList(filtered.memories);
  }

  async function loadTimeline() {
    const qs = new URLSearchParams();
    const subject = document.getElementById("tl-subject")?.value || "";
    const eventType = document.getElementById("tl-type")?.value || "";
    const topic = (document.getElementById("tl-topic")?.value || "").trim();
    const from = document.getElementById("tl-from")?.value || "";
    const to = document.getElementById("tl-to")?.value || "";
    const q = (document.getElementById("tl-q")?.value || "").trim();

    if (subject) qs.set("subject", subject);
    if (eventType) qs.set("event_type", eventType);
    if (topic) qs.set("topic", topic);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (q) qs.set("q", q);

    const data = await window.D2Q.apiFetch(`/api/memory/timeline?${qs.toString()}`);
    populateSelect(document.getElementById("tl-subject"), data.subjects, "All subjects", subject);
    populateSelect(document.getElementById("tl-type"), data.event_types, "All event types", eventType);

    const el = document.getElementById("tl-events-list");
    if (!el) return;
    const events = data.events || [];
    el.innerHTML = events.length
      ? events
          .map(
            (ev) => `<div class="list-item" style="align-items:flex-start;">
              <div class="list-item__main">
                <div class="list-item__title">${esc(ev.title)}</div>
                <div class="list-item__meta" style="margin-top:0.2rem;color:var(--color-ink-soft);">${esc(ev.summary || "")}</div>
                <div class="list-item__meta" style="margin-top:0.25rem;">
                  ${esc(humanizeEventType(ev.event_type))}
                  ${ev.subject ? ` · ${esc(ev.subject)}` : ""}
                  ${ev.topic ? ` · ${esc(ev.topic)}` : ""}
                </div>
              </div>
              <span class="text-muted tabular-nums" style="font-size:0.76rem;white-space:nowrap;">${esc(formatTimestamp(ev.created_at))}</span>
            </div>`
          )
          .join("")
      : `<div class="list-item"><div class="list-item__meta">No timeline events match these filters yet.</div></div>`;
  }

  async function loadDemoAndEval() {
    const [demo, evaluation] = await Promise.all([
      window.D2Q.apiFetch("/api/memory/demo-status"),
      window.D2Q.apiFetch("/api/memory/evaluation"),
    ]);

    const progEl = document.getElementById("demo-progress-label");
    if (progEl) progEl.textContent = `${demo.completed_count} / ${demo.total_steps} completed`;
    setStatusStats(demo.stats, null);

    const stepsEl = document.getElementById("demo-steps-list");
    if (stepsEl) {
      stepsEl.innerHTML = (demo.steps || [])
        .map(
          (s) => `<div class="list-item">
            <div class="list-item__main">
              <div class="list-item__title">${s.step}. ${esc(s.title)}</div>
              <div class="list-item__meta">${esc(s.evidence)}</div>
            </div>
            <div style="display:flex;align-items:center;gap:0.55rem;">
              <span class="status-text ${s.done ? "status-text--ok" : "status-text--med"}">${s.done ? "Done" : "Pending"}</span>
              <a href="${esc(s.href)}" class="card-link">Open</a>
            </div>
          </div>`
        )
        .join("");
    }

    const noteEl = document.getElementById("eval-note");
    if (noteEl) {
      noteEl.textContent = `${evaluation.passed_count} / ${evaluation.total_checks} live checks passed. ${evaluation.note || ""}`;
    }

    const checksEl = document.getElementById("eval-checks-list");
    if (checksEl) {
      checksEl.innerHTML = (evaluation.checks || [])
        .map(
          (c) => `<div class="list-item">
            <div class="list-item__main">
              <div class="list-item__title">${esc(c.name)}</div>
              <div class="list-item__meta">${esc(c.detail)}</div>
            </div>
            <span class="status-text ${c.passed ? "status-text--ok" : "status-text--high"}">${c.passed ? "Pass" : "Check"}</span>
          </div>`
        )
        .join("");
    }
  }

  function switchTab(tabName) {
    const valid = new Set(["overview", "timeline", "portability", "controls", "demo"]);
    activeTab = valid.has(tabName) ? tabName : "overview";

    document.querySelectorAll("[data-mem-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-mem-tab") === activeTab);
    });
    document.querySelectorAll(".memory-panel").forEach((panel) => {
      panel.hidden = panel.id !== `mem-panel-${activeTab}`;
    });

    if (window.location.hash !== `#${activeTab}`) {
      history.replaceState(null, "", `#${activeTab}`);
    }

    if (!window.D2Q.getToken()) return;
    if (activeTab === "overview") loadOverview().catch((err) => window.D2Q.showToast(err.message, "error"));
    if (activeTab === "timeline") loadTimeline().catch((err) => window.D2Q.showToast(err.message, "error"));
    if (activeTab === "demo") loadDemoAndEval().catch((err) => window.D2Q.showToast(err.message, "error"));
  }

  function syncSettingsIntoSession(settings) {
    const user = window.D2Q.getUser();
    if (!user || !settings) return;
    const updated = {
      ...user,
      memory_enabled: settings.memory_enabled,
      preferred_explanation_style: settings.preferred_explanation_style,
    };
    window.D2Q.setSession(window.D2Q.getToken(), updated, Boolean(localStorage.getItem("d2q_token")));
  }

  function parseImportText() {
    const raw = (document.getElementById("mem-import-textarea")?.value || "").trim();
    if (!raw) throw new Error("Choose a JSON file or paste a memory backup first.");
    try {
      return JSON.parse(raw);
    } catch {
      throw new Error("The provided text is not valid JSON.");
    }
  }

  function resetClearCategoryButtons() {
    armedClearCategory = null;
    const labels = {
      profile: "Clear Profile",
      history: "Clear History",
      knowledge: "Clear Knowledge",
      interaction: "Clear Interaction",
    };
    document.querySelectorAll("[data-clear-cat]").forEach((btn) => {
      btn.textContent = labels[btn.getAttribute("data-clear-cat")] || "Clear";
    });
  }

  function bindEvents() {
    document.querySelectorAll("[data-mem-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.getAttribute("data-mem-tab")));
    });

    // Sync button
    document.getElementById("memory-sync-btn")?.addEventListener("click", async (e) => {
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in to sync your records.", "info");
        return;
      }
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Syncing...";
      try {
        const res = await window.D2Q.apiFetch("/api/memory/sync", { method: "POST" });
        window.D2Q.showToast(res.message || "Memory synced.", "success");
        await loadOverview();
        if (activeTab === "demo") await loadDemoAndEval();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Sync Existing Records";
      }
    });

    // Add manual memory form
    const addForm = document.getElementById("mem-add-form");
    document.getElementById("mem-toggle-add-btn")?.addEventListener("click", () => {
      if (addForm) addForm.hidden = !addForm.hidden;
    });
    document.getElementById("mem-cancel-add-btn")?.addEventListener("click", () => {
      if (addForm) addForm.hidden = true;
    });
    addForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await window.D2Q.apiFetch("/api/memory", {
          method: "POST",
          body: JSON.stringify({
            category: document.getElementById("mem-add-category").value,
            subject: document.getElementById("mem-add-subject").value.trim() || "General",
            topic: document.getElementById("mem-add-topic").value.trim() || "Learning Goal",
            title: document.getElementById("mem-add-title").value.trim(),
            content: document.getElementById("mem-add-content").value.trim(),
          }),
        });
        addForm.reset();
        addForm.hidden = true;
        window.D2Q.showToast("Saved to your long-term AI memory.", "success");
        await loadOverview();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    // Overview filters
    document.querySelectorAll("[data-mem-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.getAttribute("data-mem-cat") || "";
        document.querySelectorAll("[data-mem-cat]").forEach((b) => {
          b.classList.toggle("is-active", b === btn);
        });
        pendingDeleteId = null;
        loadOverview().catch((err) => window.D2Q.showToast(err.message, "error"));
      });
    });

    document.getElementById("mem-subject-filter")?.addEventListener("change", (e) => {
      activeSubject = e.target.value || "";
      pendingDeleteId = null;
      loadOverview().catch((err) => window.D2Q.showToast(err.message, "error"));
    });

    document.getElementById("mem-search-input")?.addEventListener("input", (e) => {
      searchQuery = e.target.value.trim();
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        pendingDeleteId = null;
        loadOverview().catch((err) => window.D2Q.showToast(err.message, "error"));
      }, 220);
    });

    // Timeline filters
    document.getElementById("tl-apply-btn")?.addEventListener("click", () => {
      loadTimeline().catch((err) => window.D2Q.showToast(err.message, "error"));
    });
    document.getElementById("tl-reset-btn")?.addEventListener("click", () => {
      document.getElementById("tl-filter-form")?.reset();
      loadTimeline().catch((err) => window.D2Q.showToast(err.message, "error"));
    });

    // Export (authenticated fetch -> Blob download, no window.open)
    document.getElementById("mem-export-btn")?.addEventListener("click", async () => {
      const token = window.D2Q.getToken();
      const box = document.getElementById("mem-export-feedback");
      const text = document.getElementById("mem-export-feedback-text");
      if (!token) return;
      try {
        const resp = await fetch("/api/memory/export", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) {
          throw new Error("Could not export memory backup.");
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `doubt2quest-memory-v1-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (box && text) {
          box.className = "alert alert--info";
          text.textContent = "Portable memory backup downloaded (doubt2quest.memory.v1, zero credentials included).";
          box.hidden = false;
        }
        window.D2Q.showToast("Memory backup downloaded.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    // Import file picker -> textarea
    document.getElementById("mem-import-file")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const ta = document.getElementById("mem-import-textarea");
        if (ta) ta.value = String(reader.result || "");
      };
      reader.readAsText(file);
    });

    // Import preview
    const previewCard = document.getElementById("mem-import-preview-card");
    document.getElementById("mem-preview-import-btn")?.addEventListener("click", async () => {
      try {
        const payload = parseImportText();
        const preview = await window.D2Q.apiFetch("/api/memory/import/preview", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        pendingImportPayload = payload;
        const s = preview.summary || {};
        const summary = document.getElementById("mem-preview-summary");
        if (summary) {
          summary.textContent = `Detected ${s.memories_total || 0} memor${s.memories_total === 1 ? "y" : "ies"} (${s.memories_new || 0} new, ${s.memories_duplicate || 0} duplicate${s.memories_duplicate === 1 ? "" : "s"} skipped in merge mode) and ${s.mistake_patterns_total || 0} tracked concept pattern(s).`;
        }
        const itemsEl = document.getElementById("mem-preview-items");
        if (itemsEl) {
          const sample = preview.preview_items || [];
          itemsEl.innerHTML = sample.length
            ? sample
                .map(
                  (item) => `<div class="list-item">
                    <div class="list-item__main">
                      <div class="list-item__title">${esc(item.title)}</div>
                      <div class="list-item__meta">${esc(CATEGORY_LABELS[item.category] || item.category)} · ${esc(item.subject || "General")} · ${esc(item.topic || "")}</div>
                    </div>
                    <span class="status-text ${item.duplicate ? "status-text--med" : "status-text--ok"}">${item.duplicate ? "Duplicate" : "New"}</span>
                  </div>`
                )
                .join("")
            : `<div class="list-item"><div class="list-item__meta">Backup file is valid with 0 memory entries.</div></div>`;
        }
        if (previewCard) previewCard.hidden = false;
        window.D2Q.showToast("Backup validated. Review preview before importing.", "success");
      } catch (err) {
        pendingImportPayload = null;
        if (previewCard) previewCard.hidden = true;
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("mem-import-mode")?.addEventListener("change", (e) => {
      const wrap = document.getElementById("mem-replace-confirm-wrap");
      const chk = document.getElementById("mem-replace-confirm-chk");
      if (wrap) wrap.hidden = e.target.value !== "replace";
      if (chk) chk.checked = false;
    });

    document.getElementById("mem-cancel-import-btn")?.addEventListener("click", () => {
      pendingImportPayload = null;
      if (previewCard) previewCard.hidden = true;
    });

    document.getElementById("mem-apply-import-btn")?.addEventListener("click", async () => {
      if (!pendingImportPayload) {
        window.D2Q.showToast("Click Validate & Preview first.", "info");
        return;
      }
      const mode = document.getElementById("mem-import-mode")?.value || "merge";
      const confirmReplace = Boolean(document.getElementById("mem-replace-confirm-chk")?.checked);
      if (mode === "replace" && !confirmReplace) {
        window.D2Q.showToast("Please check the confirmation box before replacing your memory.", "error");
        return;
      }
      try {
        const res = await window.D2Q.apiFetch("/api/memory/import", {
          method: "POST",
          body: JSON.stringify({
            mode,
            confirm_replace: confirmReplace,
            payload: pendingImportPayload,
          }),
        });
        pendingImportPayload = null;
        if (previewCard) previewCard.hidden = true;
        window.D2Q.showToast(
          `Import complete: ${res.memories_added || 0} added, ${res.memories_skipped_duplicates || 0} skipped.`,
          "success"
        );
        await loadOverview();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    // Controls: toggle personalization
    document.getElementById("ctrl-memory-enabled")?.addEventListener("change", async (e) => {
      const next = Boolean(e.target.checked);
      try {
        const res = await window.D2Q.apiFetch("/api/memory/settings", {
          method: "PATCH",
          body: JSON.stringify({ memory_enabled: next }),
        });
        setStatusStats(res.stats, res.settings);
        syncSettingsIntoSession(res.settings);
        window.D2Q.showToast(`AI memory personalization ${next ? "enabled" : "disabled"}.`, "success");
      } catch (err) {
        e.target.checked = !next;
        window.D2Q.showToast(err.message, "error");
      }
    });

    // Controls: save preferred explanation style
    document.getElementById("ctrl-save-style-btn")?.addEventListener("click", async () => {
      const style = document.getElementById("ctrl-style-select")?.value || "";
      try {
        const res = await window.D2Q.apiFetch("/api/memory/settings", {
          method: "PATCH",
          body: JSON.stringify({ preferred_explanation_style: style }),
        });
        setStatusStats(res.stats, res.settings);
        syncSettingsIntoSession(res.settings);
        window.D2Q.showToast("Preferred explanation style saved.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    // Controls: clear category (inline arm & confirm)
    document.querySelectorAll("[data-clear-cat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cat = btn.getAttribute("data-clear-cat");
        if (armedClearCategory !== cat) {
          resetClearCategoryButtons();
          armedClearCategory = cat;
          btn.textContent = `Confirm Clear ${CATEGORY_LABELS[cat] || cat}`;
          window.D2Q.showToast(`Click again to clear all ${cat} memories.`, "info", 2600);
          return;
        }
        try {
          const res = await window.D2Q.apiFetch(`/api/memory/category/${encodeURIComponent(cat)}`, {
            method: "DELETE",
            body: JSON.stringify({ confirm: true }),
          });
          resetClearCategoryButtons();
          setStatusStats(res.stats, null);
          window.D2Q.showToast(`Removed ${res.deleted} ${cat} memor${res.deleted === 1 ? "y" : "ies"}.`, "success");
          await loadOverview();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    // Controls: clear all memory (inline arm & confirm)
    const clearAllBtn = document.getElementById("ctrl-clear-all-btn");
    const clearAllCancel = document.getElementById("ctrl-clear-all-cancel");
    clearAllCancel?.addEventListener("click", () => {
      armedClearAll = false;
      if (clearAllBtn) clearAllBtn.textContent = "Clear All AI Memory";
      clearAllCancel.hidden = true;
    });
    clearAllBtn?.addEventListener("click", async () => {
      if (!armedClearAll) {
        armedClearAll = true;
        clearAllBtn.textContent = "Confirm Clear ALL Personal AI Memory";
        if (clearAllCancel) clearAllCancel.hidden = false;
        window.D2Q.showToast("Account, XP, doubts, and PDFs will be kept. Click again to clear all AI memory.", "info", 3500);
        return;
      }
      try {
        const res = await window.D2Q.apiFetch("/api/memory", {
          method: "DELETE",
          body: JSON.stringify({ confirm: true }),
        });
        armedClearAll = false;
        clearAllBtn.textContent = "Clear All AI Memory";
        if (clearAllCancel) clearAllCancel.hidden = true;
        setStatusStats(res.stats, null);
        window.D2Q.showToast("All personal AI memory cleared. Your learning records remain intact.", "success");
        await loadOverview();
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    // Demo & eval refresh
    document.getElementById("eval-refresh-btn")?.addEventListener("click", () => {
      loadDemoAndEval().catch((err) => window.D2Q.showToast(err.message, "error"));
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    bindEvents();

    const authCard = document.getElementById("memory-auth-card");
    const workspace = document.getElementById("memory-workspace");
    if (!window.D2Q.getToken()) {
      if (authCard) authCard.hidden = false;
      if (workspace) workspace.hidden = true;
      return;
    }

    if (authCard) authCard.hidden = true;
    if (workspace) workspace.hidden = false;

    const params = new URLSearchParams(window.location.search);
    const paramQ = (params.get("q") || "").trim();
    if (paramQ) {
      searchQuery = paramQ;
      const input = document.getElementById("mem-search-input");
      if (input) input.value = paramQ;
    }

    const hashTab = (window.location.hash || "").replace("#", "").trim().toLowerCase();
    try {
      await loadOverview();
      if (["timeline", "portability", "controls", "demo"].includes(hashTab)) {
        switchTab(hashTab);
      }
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        if (authCard) authCard.hidden = false;
        if (workspace) workspace.hidden = true;
        return;
      }
      window.D2Q.showToast(err.message, "error");
    }
  });
})();
