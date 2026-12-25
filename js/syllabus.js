/* DOUBT2QUEST — Multi-Track Syllabus Tracker (js/syllabus.js) */
(function () {
  "use strict";

  let catalogTracks = [];
  let selectedCatalogCode = "cbse_11";
  let payload = {
    active_track: "custom",
    active_track_info: null,
    track_filter: "all",
    tracks_summary: [],
    overall: {
      total_subjects: 0,
      total_topics: 0,
      completed_topics: 0,
      in_progress_topics: 0,
      pending_topics: 0,
      attention_topics: 0,
      completion_pct: 0,
    },
    subjects: [],
    attention_queue: [],
    java_starter_loaded: false,
    ai_configured: false,
  };
  let activeSubjectId = null;
  let activeTrackFilter = "all";
  let activeStatusFilter = "";
  let activeQuery = "";
  let editingTopicId = null;
  let deleteSubjectArmed = false;
  let searchTimer = null;
  const openChapterKeys = new Set();
  let lastRenderedSubjectId = null;

  const STATUS_LABEL = {
    pending: "Not Started",
    in_progress: "In Progress",
    completed: "Completed",
  };

  function encodeLink(page, subject, topic, extra = {}) {
    const qs = new URLSearchParams();
    if (subject) qs.set("subject", subject);
    if (topic) qs.set("topic", topic);
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        qs.set(k, String(v).trim());
      }
    });
    return `${page}?${qs.toString()}`;
  }

  function verificationLabel(status) {
    if (
      status === "verified_unit_structure" ||
      status === "official_structure_verified" ||
      status === "official_portal_verified"
    ) {
      return "Official 2025–26 Structure";
    }
    return "Starter Template (Not Official University Syllabus)";
  }

  function renderCatalog() {
    const esc = window.D2Q.escapeHtml;
    const sel = document.getElementById("syl-catalog-select");
    const infoEl = document.getElementById("syl-catalog-info");
    const subjEl = document.getElementById("syl-catalog-subjects");
    const loadSelBtn = document.getElementById("syl-load-selected-btn");
    const loadFullBtn = document.getElementById("syl-load-full-btn");
    const setActBtn = document.getElementById("syl-set-active-btn");
    const loggedIn = Boolean(window.D2Q.getToken());

    if (loadSelBtn) loadSelBtn.disabled = !loggedIn;
    if (loadFullBtn) loadFullBtn.disabled = !loggedIn;
    if (setActBtn) setActBtn.disabled = !loggedIn;

    if (!sel) return;
    if (!loggedIn) {
      if (infoEl) {
        infoEl.hidden = false;
        infoEl.innerHTML = `<a href="../login.html" class="card-link">Log in</a> to browse and load CBSE Class 11/12, BTech CSE/AIML, JEE Main, JEE Advanced, or NEET (UG) syllabi.`;
      }
      if (subjEl) subjEl.innerHTML = "";
      sel.innerHTML = `<option value="">Sign in to view tracks</option>`;
      sel.disabled = true;
      return;
    }

    sel.disabled = false;
    if (catalogTracks.length === 0) {
      sel.innerHTML = `<option value="">No catalog tracks available</option>`;
      return;
    }

    if (!catalogTracks.some((t) => t.code === selectedCatalogCode)) {
      selectedCatalogCode = catalogTracks[0].code;
    }

    sel.innerHTML = catalogTracks
      .map(
        (t) =>
          `<option value="${esc(t.code)}"${t.code === selectedCatalogCode ? " selected" : ""}>${esc(t.name)}</option>`
      )
      .join("");

    const track = catalogTracks.find((t) => t.code === selectedCatalogCode);
    if (!track) return;

    if (infoEl) {
      infoEl.hidden = false;
      const vBadge = verificationLabel(track.verification_status);
      infoEl.innerHTML = `<strong>${esc(vBadge)}</strong> · Source: ${esc(track.source)} (${esc(track.session)})<br/>${esc(track.disclaimer)}`;
    }

    if (subjEl) {
      const subs = Array.isArray(track.subjects) ? track.subjects : [];
      subjEl.innerHTML = subs
        .map((s) => {
          const codeLabel = s.code ? ` [${esc(s.code)}]` : "";
          return `<label class="subject-option" style="display:inline-flex;align-items:center;gap:0.4rem;cursor:pointer;font-size:0.82rem;">
            <input type="checkbox" data-catalog-subject="${esc(s.name)}" checked />
            <span>${esc(s.name)}${codeLabel} <span class="tabular-nums" style="opacity:0.7;">(${s.topic_count || 0} topics)</span></span>
          </label>`;
        })
        .join("");
    }
  }

  function renderSavedTracks() {
    const bar = document.getElementById("syl-saved-tracks");
    if (!bar) return;
    const esc = window.D2Q.escapeHtml;
    const tracks = Array.isArray(payload.tracks_summary) ? payload.tracks_summary : [];
    const btns = [
      `<button type="button" class="filter-btn${activeTrackFilter === "all" ? " is-active" : ""}" data-track-filter="all">All Saved Tracks</button>`,
      ...tracks.map(
        (tr) =>
          `<button type="button" class="filter-btn${activeTrackFilter === tr.track_code ? " is-active" : ""}" data-track-filter="${esc(tr.track_code)}">${esc(tr.name)} <span class="tabular-nums" style="opacity:0.7;">(${tr.completion_pct}%)</span></button>`
      ),
    ];
    bar.innerHTML = btns.join("");
    bar.querySelectorAll("[data-track-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeTrackFilter = btn.getAttribute("data-track-filter") || "all";
        activeSubjectId = null;
        loadSyllabus();
      });
    });
  }

  function renderOverall() {
    const esc = window.D2Q.escapeHtml;
    const ov = payload.overall || {};
    const kpiEl = document.getElementById("syl-overall-kpis");
    if (kpiEl) {
      const kpis = [
        { label: "Subjects", value: String(ov.total_subjects || 0), sub: `${ov.total_topics || 0} total topics` },
        { label: "Completed", value: String(ov.completed_topics || 0), sub: `${ov.completion_pct || 0}% overall` },
        { label: "In Progress", value: String(ov.in_progress_topics || 0), sub: `${ov.pending_topics || 0} not started` },
        { label: "Needs Attention", value: String(ov.attention_topics || 0), sub: "Quiz / confidence flags" },
      ];
      kpiEl.innerHTML = kpis
        .map(
          (k) => `<div class="kpi-card"><div class="kpi-card__label">${esc(k.label)}</div><div class="kpi-card__value tabular-nums">${esc(k.value)}</div><div class="kpi-card__sub">${esc(k.sub)}</div></div>`
        )
        .join("");
    }

    const titleEl = document.getElementById("syl-overall-title");
    const pctEl = document.getElementById("syl-overall-pct");
    const barEl = document.getElementById("syl-overall-bar");
    const noteEl = document.getElementById("syl-active-source-note");

    if (titleEl) {
      titleEl.textContent = ov.total_topics
        ? `Progress — ${ov.completed_topics} of ${ov.total_topics} completed${activeTrackFilter !== "all" ? ` (${activeTrackFilter.replace(/_/g, " ").toUpperCase()})` : ""}`
        : "Overall Syllabus Completion";
    }
    if (pctEl) pctEl.textContent = `${ov.completion_pct || 0}% complete`;
    if (barEl) barEl.style.width = `${ov.completion_pct || 0}%`;

    if (noteEl) {
      const info = payload.active_track_info;
      if (info) {
        noteEl.innerHTML = `Active Track: <strong>${esc(info.name)}</strong> (${esc(info.session)}) · ${esc(info.source)} — ${esc(info.disclaimer)}`;
      } else {
        noteEl.innerHTML = `Active Track: <strong>Custom / Personal</strong>. Pick CBSE 11/12, BTech CSE/AIML, JEE Main, JEE Advanced, or NEET UG above, or add your own subjects below.`;
      }
    }

    const javaBtn = document.getElementById("syl-load-java-btn");
    if (javaBtn) {
      javaBtn.textContent = payload.java_starter_loaded ? "Java Starter Track Loaded" : "Load Java Starter Track";
      javaBtn.disabled = !window.D2Q.getToken();
    }
    const recBtn = document.getElementById("syl-recommend-btn");
    if (recBtn) recBtn.disabled = !window.D2Q.getToken();

    const insightsBar = document.getElementById("syl-insights-bar");
    if (insightsBar) {
      const profile = payload.academic_profile || {};
      const recent = Array.isArray(payload.recently_studied_topics) ? payload.recently_studied_topics : [];
      const due = Array.isArray(payload.due_for_revision) ? payload.due_for_revision : [];
      const nextAct = payload.next_learning_activity || null;
      if (!window.D2Q.getToken() || (ov.total_topics === 0 && !profile.class_or_semester && !profile.course_branch)) {
        insightsBar.hidden = true;
      } else {
        insightsBar.hidden = false;
        const profParts = [profile.track_short_name || "Custom"];
        if (profile.board) profParts.push(profile.board);
        if (profile.class_level) profParts.push(profile.class_level);
        if (profile.academic_year || profile.year) profParts.push(profile.academic_year || profile.year);
        if (profile.semester) profParts.push(profile.semester);
        const recentHtml = recent.length
          ? recent.slice(0, 2).map((r) => `<div>• ${esc(r.topic)} <span class="text-muted">(${esc(r.subject)})</span></div>`).join("")
          : `<div class="text-muted">Start a topic or take a quiz to build history.</div>`;
        const dueHtml = due.length
          ? due.slice(0, 2).map((r) => `<div>• ${esc(r.topic)} <span class="status-text status-text--high">(${esc(r.reasons?.[0] || "Revise")})</span></div>`).join("")
          : `<div class="text-muted">No urgent revisions flagged right now.</div>`;
        const nextHtml = nextAct
          ? `<div><strong>${esc(nextAct.topic)}</strong> (${esc(nextAct.subject)})</div><div class="text-muted" style="font-size:0.78rem;">${esc(nextAct.recommended_action)} · ${esc(nextAct.reason)}</div><a class="btn btn--outline btn--sm" style="margin-top:0.35rem;" href="${esc(encodeLink(nextAct.recommended_action.includes("Quiz") ? "quiz.html" : "quest.html", nextAct.subject, nextAct.topic, { chapter: nextAct.chapter || "", revision: nextAct.recommended_action.includes("Revision") ? "1" : "" }))}">Start Next Step</a>`
          : `<div class="text-muted">Add topics to unlock your next step.</div>`;
        insightsBar.innerHTML = `
          <div style="padding:0.65rem;border:1px solid rgba(25,25,25,0.1);border-radius:10px;background:rgba(255,255,255,0.7);font-size:0.8rem;">
            <div style="font-weight:700;margin-bottom:0.2rem;">Profile &amp; Recently Studied</div>
            <div class="text-muted" style="margin-bottom:0.25rem;">${esc(profParts.join(" · "))} · ${ov.total_chapters || 0} chapters · ${ov.mastered_topics || 0} mastered</div>
            ${recentHtml}
          </div>
          <div style="padding:0.65rem;border:1px solid rgba(25,25,25,0.1);border-radius:10px;background:rgba(255,255,255,0.7);font-size:0.8rem;">
            <div style="font-weight:700;margin-bottom:0.2rem;">Due for Revision (${due.length})</div>
            ${dueHtml}
          </div>
          <div style="padding:0.65rem;border:1px solid rgba(25,25,25,0.1);border-radius:10px;background:rgba(255,255,255,0.7);font-size:0.8rem;">
            <div style="font-weight:700;margin-bottom:0.2rem;">Next Recommended Activity</div>
            ${nextHtml}
          </div>`;
      }
    }
  }

  function renderTabs() {
    const bar = document.getElementById("syllabus-subjects");
    if (!bar) return;
    const esc = window.D2Q.escapeHtml;
    const subjects = payload.subjects || [];
    if (subjects.length === 0) {
      bar.innerHTML = `<span class="text-muted" style="font-size:0.85rem;">No subjects match current filter</span>`;
      return;
    }
    bar.innerHTML = subjects
      .map(
        (s) =>
          `<button type="button" class="filter-btn${s.id === activeSubjectId ? " is-active" : ""}" data-syl-id="${s.id}">${esc(s.name)} <span class="tabular-nums" style="opacity:0.7;">(${s.completion_pct}%)</span></button>`
      )
      .join("");
    bar.querySelectorAll("[data-syl-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeSubjectId = Number(btn.getAttribute("data-syl-id"));
        deleteSubjectArmed = false;
        editingTopicId = null;
        document.getElementById("syl-rename-subject-form").hidden = true;
        render();
      });
    });
  }

  function renderLinkedChips(t) {
    const esc = window.D2Q.escapeHtml;
    const chips = [];
    if (t.difficulty_label) chips.push(`<span>${esc(t.difficulty_label)}</span>`);
    if (t.resource_type) chips.push(`<span>${esc(t.resource_type)}</span>`);
    if (t.quiz_avg !== null && t.quiz_avg !== undefined) {
      const cls = t.quiz_avg >= 80 ? "status-text--ok" : t.quiz_avg >= 60 ? "status-text--med" : "status-text--high";
      chips.push(`<span class="status-text ${cls}">Quiz ${t.quiz_avg}% (${t.quiz_attempts})</span>`);
    }
    if (t.confidence_level !== null && t.confidence_level !== undefined) {
      const cls = t.confidence_level <= 2 ? "status-text--high" : t.confidence_level === 3 ? "status-text--med" : "status-text--ok";
      chips.push(`<span class="status-text ${cls}">Confidence ${t.confidence_level}/5</span>`);
    }
    if (t.doubt_count > 0) chips.push(`<span>${t.doubt_count} doubt${t.doubt_count === 1 ? "" : "s"}</span>`);
    if (t.flashcard_count > 0) {
      chips.push(
        `<span>${t.flashcard_count} card${t.flashcard_count === 1 ? "" : "s"}${t.difficult_flashcards > 0 ? ` (${t.difficult_flashcards} difficult)` : ""}</span>`
      );
    }
    if (t.quest_count > 0) chips.push(`<span>${t.quests_completed}/${t.quest_count} quest${t.quest_count === 1 ? "" : "s"}</span>`);
    if (t.planned_tasks > 0) chips.push(`<span>${t.open_tasks} planned</span>`);
    if (t.needs_attention) {
      chips.unshift(`<span class="status-text status-text--high">● Needs Attention: ${esc((t.attention_reasons || []).join(", "))}</span>`);
    }
    return chips.length ? `<div class="meta-line" style="flex-wrap:wrap;gap:0.45rem;margin-top:0.25rem;">${chips.join("<span>·</span>")}</div>` : "";
  }

  function render() {
    renderSavedTracks();
    renderOverall();
    renderTabs();

    const esc = window.D2Q.escapeHtml;
    const wrap = document.getElementById("syllabus-chapters");
    const delSubBtn = document.getElementById("syl-del-subject-btn");
    const renameBtn = document.getElementById("syl-rename-subject-btn");
    const addTopicBtn = document.getElementById("syl-add-topic-btn");
    const subMeta = document.getElementById("syllabus-subject-meta");

    if (!window.D2Q.getToken()) {
      document.getElementById("syllabus-summary-title").textContent = "Sign in to track your syllabus";
      document.getElementById("syllabus-summary-pct").textContent = "0% complete";
      document.getElementById("syllabus-summary-bar").style.width = "0%";
      if (subMeta) subMeta.textContent = "";
      if (delSubBtn) delSubBtn.hidden = true;
      if (renameBtn) renameBtn.hidden = true;
      if (addTopicBtn) addTopicBtn.disabled = true;
      wrap.innerHTML = `<div class="surface-card"><p class="text-muted"><a href="../login.html" class="card-link">Log in</a> to manage your academic tracks, subjects, chapters, topics, and connected study progress.</p></div>`;
      return;
    }

    const subjects = payload.subjects || [];
    const active = subjects.find((s) => s.id === activeSubjectId) || subjects[0] || null;
    if (active) activeSubjectId = active.id;

    if (!active) {
      document.getElementById("syllabus-summary-title").textContent = "No subjects loaded yet";
      document.getElementById("syllabus-summary-pct").textContent = "0% complete";
      document.getElementById("syllabus-summary-bar").style.width = "0%";
      if (subMeta) subMeta.textContent = "";
      if (delSubBtn) delSubBtn.hidden = true;
      if (renameBtn) renameBtn.hidden = true;
      if (addTopicBtn) addTopicBtn.disabled = true;
      wrap.innerHTML = `<div class="surface-card"><p class="text-muted">Use the <strong>Academic Track Explorer</strong> above to load CBSE Class 11/12, BTech CSE/AIML, JEE Main, JEE Advanced, or NEET (UG) subjects, or add a custom subject.</p></div>`;
      return;
    }

    if (delSubBtn) {
      delSubBtn.hidden = false;
      delSubBtn.textContent = deleteSubjectArmed ? "Confirm Delete" : "Delete Subject";
    }
    if (renameBtn) renameBtn.hidden = false;
    if (addTopicBtn) addTopicBtn.disabled = false;

    document.getElementById("syllabus-summary-title").textContent =
      `${active.name} — ${active.completed_topics} of ${active.total_topics} completed (${active.in_progress_topics} in progress, ${active.pending_topics} not started)`;
    document.getElementById("syllabus-summary-pct").textContent = `${active.completion_pct}% complete`;
    document.getElementById("syllabus-summary-bar").style.width = `${active.completion_pct}%`;

    if (subMeta) {
      const mParts = [];
      if (active.track_code && active.track_code !== "custom") mParts.push(`Track: ${active.track_code.replace(/_/g, " ").toUpperCase()}`);
      if (active.exam_date) mParts.push(`Exam Date: ${active.exam_date}`);
      if (active.source_note) mParts.push(active.source_note);
      subMeta.textContent = mParts.join(" · ");
    }

    const topics = active.topics || [];
    if (topics.length === 0) {
      wrap.innerHTML = `<div class="surface-card"><p class="text-muted">No topics match for ${esc(active.name)}. Clear search/status filters or add a new topic above.</p></div>`;
      return;
    }

    const byChapter = new Map();
    for (const t of topics) {
      const ch = t.chapter || "Unit 1";
      if (!byChapter.has(ch)) byChapter.set(ch, []);
      byChapter.get(ch).push(t);
    }

    const crumbEl = document.getElementById("syl-breadcrumb");
    if (crumbEl) {
      const trLabel = (active.track_code || payload.active_track || "custom").replace(/_/g, " ").toUpperCase();
      crumbEl.textContent = `Track: ${trLabel}  /  Subject: ${active.name}  /  ${active.chapter_count || byChapter.size} Chapter${(active.chapter_count || byChapter.size) === 1 ? "" : "s"}`;
    }

    const chapterList = Array.isArray(active.chapters) && active.chapters.length
      ? active.chapters
      : Array.from(byChapter.entries()).map(([title, chTopics]) => ({
          title,
          topics: chTopics,
          total_topics: chTopics.length,
          completed_topics: chTopics.filter((t) => t.status === "completed").length,
          mastered_topics: chTopics.filter((t) => t.mastery_status === "mastered").length,
          needs_revision_topics: chTopics.filter((t) => t.mastery_status === "needs_revision").length,
          completion_pct: chTopics.length
            ? Math.round((chTopics.filter((t) => t.status === "completed").length / chTopics.length) * 100)
            : 0,
        }));

    // Auto-expand the first chapter (or one needing attention) on subject change so long syllabi stay clean
    if (lastRenderedSubjectId !== active.id) {
      openChapterKeys.clear();
      const focusCh =
        chapterList.find((c) => c.needs_revision_topics > 0) ||
        chapterList.find((c) => c.in_progress_topics > 0) ||
        chapterList[0];
      if (focusCh) openChapterKeys.add(`${active.id}::${focusCh.title}`);
      lastRenderedSubjectId = active.id;
    }

    wrap.innerHTML = chapterList
      .map((ch) => {
        const chapter = ch.title;
        const chTopics = ch.topics || [];
        const chKey = `${active.id}::${chapter}`;
        const isOpen = Boolean(activeQuery || activeStatusFilter || openChapterKeys.has(chKey));
        const chDone = ch.completed_topics ?? chTopics.filter((t) => t.status === "completed").length;
        const chPct = ch.completion_pct ?? (chTopics.length ? Math.round((chDone / chTopics.length) * 100) : 0);
        const badges = [];
        if (ch.mastered_topics > 0) badges.push(`${ch.mastered_topics} mastered`);
        if (ch.needs_revision_topics > 0) badges.push(`${ch.needs_revision_topics} need revision`);
        return `<div class="syllabus-chapter">
          <button type="button" class="syllabus-chapter__btn" data-chapter-toggle="${esc(chKey)}" aria-expanded="${isOpen ? "true" : "false"}">
            <span>${isOpen ? "▾" : "▸"} ${esc(chapter)}</span>
            <span class="meta-line tabular-nums">${chDone}/${chTopics.length} done (${chPct}%)${badges.length ? ` · ${esc(badges.join(" · "))}` : ""}</span>
          </button>
          <div class="syllabus-topics"${isOpen ? "" : " hidden"}>
            ${chTopics
              .map((t) => {
                if (editingTopicId === t.id) {
                  return `<form class="list-item" data-topic-edit-form="${t.id}" style="flex-direction:column;align-items:stretch;gap:0.55rem;background:#fff8db;">
                    <div class="form-row">
                      <input name="chapter" class="form-input" value="${esc(t.chapter)}" placeholder="Chapter / Unit" required />
                      <input name="title" class="form-input" value="${esc(t.title)}" placeholder="Topic title" required />
                    </div>
                    <div class="form-row">
                      <input name="subtopics" class="form-input" value="${esc(t.subtopics || "")}" placeholder="Subtopics" />
                      <select name="difficulty_label" class="form-select" style="width:auto;min-width:140px;">
                        <option value=""${!t.difficulty_label ? " selected" : ""}>Difficulty</option>
                        <option value="Beginner"${t.difficulty_label === "Beginner" ? " selected" : ""}>Beginner</option>
                        <option value="Core"${t.difficulty_label === "Core" ? " selected" : ""}>Core</option>
                        <option value="Intermediate"${t.difficulty_label === "Intermediate" ? " selected" : ""}>Intermediate</option>
                        <option value="Advanced"${t.difficulty_label === "Advanced" ? " selected" : ""}>Advanced</option>
                      </select>
                    </div>
                    <div class="form-row">
                      <input name="notes" class="form-input" value="${esc(t.notes || "")}" placeholder="Notes / key areas" />
                      <select name="status" class="form-select" style="width:auto;min-width:150px;">
                        <option value="pending"${t.status === "pending" ? " selected" : ""}>Not Started</option>
                        <option value="in_progress"${t.status === "in_progress" ? " selected" : ""}>In Progress</option>
                        <option value="completed"${t.status === "completed" ? " selected" : ""}>Completed</option>
                      </select>
                    </div>
                    <div style="display:flex;gap:0.45rem;">
                      <button type="submit" class="btn btn--dark btn--sm">Save Topic</button>
                      <button type="button" class="btn btn--ghost btn--sm" data-topic-edit-cancel="${t.id}">Cancel</button>
                    </div>
                  </form>`;
                }

                const borderStyle = t.needs_attention
                  ? "border-left:4px solid var(--color-danger, #c62828);padding-left:0.65rem;"
                  : t.status === "in_progress"
                    ? "border-left:4px solid var(--color-yellow, #f6c90e);padding-left:0.65rem;"
                    : "";

                return `<div class="list-item" style="flex-direction:column;align-items:stretch;gap:0.45rem;padding:0.75rem 0.25rem;border:none;border-bottom:1px solid rgba(25,25,25,0.08);background:transparent;${borderStyle}">
                  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.75rem;flex-wrap:wrap;">
                    <div class="list-item__main">
                      <button type="button" data-topic-detail="${t.id}" data-detail-subject="${esc(active.name)}" data-detail-chapter="${esc(t.chapter)}" data-detail-topic="${esc(t.title)}" style="background:none;border:none;padding:0;text-align:left;cursor:pointer;color:inherit;font:inherit;${t.status === "completed" ? "text-decoration:line-through;color:var(--color-muted);" : "font-weight:700;"}">${esc(t.title)}</button>
                      <span class="meta-line" style="margin-left:0.4rem;">· ${esc(STATUS_LABEL[t.status] || t.status)}</span>
                      ${
                        t.mastery_status === "mastered"
                          ? `<span class="status-text status-text--ok" style="margin-left:0.45rem;font-size:0.76rem;">Mastered</span>`
                          : t.mastery_status === "needs_revision"
                            ? `<span class="status-text status-text--high" style="margin-left:0.45rem;font-size:0.76rem;">Needs Revision</span>`
                            : ""
                      }
                      ${t.subtopics ? `<div class="list-item__meta" style="margin-top:0.15rem;"><strong>Subtopics:</strong> ${esc(t.subtopics)}</div>` : ""}
                      ${t.notes ? `<div class="list-item__meta" style="margin-top:0.15rem;">${esc(t.notes)}</div>` : ""}
                      ${renderLinkedChips(t)}
                    </div>
                    <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap;">
                      <button type="button" class="btn btn--yellow btn--sm" data-topic-detail="${t.id}" data-detail-subject="${esc(active.name)}" data-detail-chapter="${esc(t.chapter)}" data-detail-topic="${esc(t.title)}">Learn</button>
                      <select class="form-select" style="width:auto;padding:0.2rem 0.5rem;font-size:0.8rem;" data-topic-status="${t.id}" aria-label="Status for ${esc(t.title)}">
                        <option value="pending"${t.status === "pending" ? " selected" : ""}>Not Started</option>
                        <option value="in_progress"${t.status === "in_progress" ? " selected" : ""}>In Progress</option>
                        <option value="completed"${t.status === "completed" ? " selected" : ""}>Completed</option>
                      </select>
                      <button type="button" class="btn btn--outline btn--sm" data-topic-edit="${t.id}">Edit</button>
                      <button type="button" class="btn btn--ghost btn--sm" data-topic-del="${t.id}" aria-label="Delete topic" style="padding:0.25rem 0.45rem;display:inline-flex;align-items:center;">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                      </button>
                    </div>
                  </div>
                  <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("doubt.html", active.name, t.title, { chapter: t.chapter }))}">Ask Doubt</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("quest.html", active.name, t.title, { chapter: t.chapter }))}">Quest</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("quiz.html", active.name, t.title, { chapter: t.chapter, revision: t.mastery_status === "needs_revision" ? "1" : "" }))}">Quiz</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("flashcards.html", active.name, t.title, { chapter: t.chapter }))}">Flashcards</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("daily-quest.html", active.name, t.title, { chapter: t.chapter }))}">Daily Quest</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("revision.html", active.name, t.title, { chapter: t.chapter }))}">Revision</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("confidence.html", active.name, t.title, { chapter: t.chapter }))}">Confidence</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("planner.html", active.name, t.title, { chapter: t.chapter }))}">Plan</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("knowledge-map.html", active.name, t.title, { chapter: t.chapter }))}">Knowledge Map</a>
                    <a class="btn btn--ghost btn--sm" style="font-size:0.75rem;padding:0.18rem 0.48rem;" href="${esc(encodeLink("analytics.html", active.name, t.title))}">Analytics</a>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
        </div>`;
      })
      .join("");

    wrap.querySelectorAll("[data-chapter-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-chapter-toggle");
        if (openChapterKeys.has(key)) openChapterKeys.delete(key);
        else openChapterKeys.add(key);
        render();
      });
    });

    wrap.querySelectorAll("[data-topic-detail]").forEach((btn) => {
      btn.addEventListener("click", () => {
        openTopicDetails({
          subject: btn.getAttribute("data-detail-subject") || active.name,
          chapter: btn.getAttribute("data-detail-chapter") || "",
          topic: btn.getAttribute("data-detail-topic") || "",
        });
      });
    });

    wrap.querySelectorAll("[data-topic-status]").forEach((sel) => {
      sel.addEventListener("change", async () => {
        const topicId = Number(sel.getAttribute("data-topic-status"));
        try {
          const updated = await window.D2Q.apiFetch(`/api/syllabus/topics/${topicId}`, {
            method: "PATCH",
            body: JSON.stringify({ status: sel.value }),
          });
          if (updated.xp_awarded > 0) {
            window.D2Q.showToast(`Topic completed (+${updated.xp_awarded} XP)!`, "success");
            window.D2Q.refreshLiveStats();
          }
          await loadSyllabus();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    wrap.querySelectorAll("[data-topic-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingTopicId = Number(btn.getAttribute("data-topic-edit"));
        render();
      });
    });

    wrap.querySelectorAll("[data-topic-edit-cancel]").forEach((btn) => {
      btn.addEventListener("click", () => {
        editingTopicId = null;
        render();
      });
    });

    wrap.querySelectorAll("[data-topic-edit-form]").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const topicId = Number(form.getAttribute("data-topic-edit-form"));
        const fd = new FormData(form);
        try {
          const updated = await window.D2Q.apiFetch(`/api/syllabus/topics/${topicId}`, {
            method: "PATCH",
            body: JSON.stringify({
              chapter: String(fd.get("chapter") || "").trim(),
              title: String(fd.get("title") || "").trim(),
              subtopics: String(fd.get("subtopics") || "").trim(),
              difficulty_label: String(fd.get("difficulty_label") || "").trim(),
              notes: String(fd.get("notes") || "").trim(),
              status: String(fd.get("status") || "pending"),
            }),
          });
          editingTopicId = null;
          if (updated.xp_awarded > 0) {
            window.D2Q.showToast(`Topic updated & completed (+${updated.xp_awarded} XP)!`, "success");
            window.D2Q.refreshLiveStats();
          } else {
            window.D2Q.showToast("Topic updated.", "success");
          }
          await loadSyllabus();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    wrap.querySelectorAll("[data-topic-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const topicId = Number(btn.getAttribute("data-topic-del"));
        try {
          await window.D2Q.apiFetch(`/api/syllabus/topics/${topicId}`, { method: "DELETE" });
          await loadSyllabus();
          window.D2Q.showToast("Topic deleted.", "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });
  }

  async function openTopicDetails({ subject, chapter, topic }) {
    const esc = window.D2Q.escapeHtml;
    const modal = document.getElementById("syl-topic-modal");
    const crumbEl = document.getElementById("syl-topic-modal-crumb");
    const titleEl = document.getElementById("syl-topic-modal-title");
    const bodyEl = document.getElementById("syl-topic-modal-body");
    const actEl = document.getElementById("syl-topic-modal-actions");
    if (!modal || !bodyEl) return;

    modal.hidden = false;
    crumbEl.textContent = `${subject}${chapter ? `  /  ${chapter}` : ""}`;
    titleEl.textContent = topic;
    bodyEl.innerHTML = `<div class="text-muted">Loading structured topic guide...</div>`;
    actEl.innerHTML = "";

    try {
      const qs = new URLSearchParams({ subject, topic, chapter: chapter || "" });
      const info = await window.D2Q.apiFetch(`/api/syllabus/topic-intel?${qs.toString()}`);
      const listHtml = (arr) =>
        Array.isArray(arr) && arr.length
          ? `<ul style="margin:0.25rem 0 0 1.15rem;padding:0;">${arr.map((x) => `<li style="margin-bottom:0.2rem;">${esc(x)}</li>`).join("")}</ul>`
          : `<div class="text-muted">—</div>`;

      const check = info.knowledge_check || {};
      bodyEl.innerHTML = `
        <div><strong>1. What it means &amp; Objective</strong><div class="text-muted" style="margin-top:0.2rem;">${esc(info.objective || "")}</div></div>
        <div><strong>2. Why learn it</strong><div class="text-muted" style="margin-top:0.2rem;">${esc(info.why_learn_it || "")}</div></div>
        <div><strong>3. Prerequisites</strong>${listHtml(info.prerequisites)}</div>
        <div><strong>4. Key Concepts &amp; Definitions</strong>${listHtml(info.key_concepts)}</div>
        <div><strong>5. Worked Example</strong>${listHtml(info.examples)}</div>
        <div><strong>6. Common Mistakes &amp; Misconceptions</strong>${listHtml(info.common_misconceptions)}</div>
        <div><strong>7. Related Topics</strong><div class="text-muted" style="margin-top:0.2rem;">${esc((info.related_topics || []).join(" · ") || "—")}</div></div>
        <div><strong>8. Quick Knowledge Check</strong><div style="margin-top:0.2rem;padding:0.65rem;border-radius:10px;background:rgba(246,201,14,0.12);border:1px solid rgba(25,25,25,0.08);"><div>${esc(check.question || "")}</div>${check.options && check.options.length ? `<div class="text-muted" style="font-size:0.82rem;margin-top:0.35rem;">${check.options.map((o, i) => `<div>${String.fromCharCode(65 + i)}. ${esc(o)}</div>`).join("")}</div>` : ""}${check.answer_hint ? `<div class="meta-line" style="margin-top:0.35rem;font-size:0.78rem;">Hint: ${esc(check.answer_hint)}</div>` : ""}</div></div>
        <div><strong>9. Recommended Next Steps</strong>${listHtml(info.recommended_next_steps)}</div>
      `;

      const links = [
        ["Explain / Ask Doubt", "doubt.html", {}],
        ["Practice Quiz", "quiz.html", {}],
        ["Start Quest", "quest.html", {}],
        ["Flashcards", "flashcards.html", {}],
        ["Revision", "revision.html", {}],
        ["Confidence", "confidence.html", {}],
        ["Add to Plan", "planner.html", {}],
        ["Knowledge Map", "knowledge-map.html", {}],
      ];
      actEl.innerHTML = links
        .map(
          ([label, page, extra]) =>
            `<a class="btn ${page === "quiz.html" ? "btn--yellow" : "btn--outline"} btn--sm" href="${esc(encodeLink(page, subject, topic, { chapter: info.chapter || chapter, ...extra }))}">${esc(label)}</a>`
        )
        .join("");
    } catch (err) {
      bodyEl.innerHTML = `<div class="text-muted">${esc(err.message || "Could not load topic details.")}</div>`;
    }
  }

  function renderRecommendations(res) {
    const esc = window.D2Q.escapeHtml;
    const panel = document.getElementById("syl-rec-panel");
    const srcEl = document.getElementById("syl-rec-source");
    const noticeEl = document.getElementById("syl-rec-notice");
    const sumEl = document.getElementById("syl-rec-summary");
    const listEl = document.getElementById("syl-rec-list");
    const focusWrap = document.getElementById("syl-rec-focus-wrap");
    const focusEl = document.getElementById("syl-rec-focus");

    panel.hidden = false;
    srcEl.className = `status-text ${res.is_ai_generated ? "status-text--ok" : "status-text--med"}`;
    srcEl.textContent = res.is_ai_generated ? "Gemini AI" : "Progress-Based";
    if (res.ai_notice) {
      noticeEl.textContent = res.ai_notice;
      noticeEl.hidden = false;
    } else {
      noticeEl.hidden = true;
    }
    sumEl.textContent = res.summary || "";

    const seq = res.study_sequence || [];
    listEl.innerHTML = seq.length
      ? seq
          .map(
            (item, idx) => `<div class="list-item" style="flex-wrap:wrap;">
              <div class="list-item__main">
                <div class="list-item__title">${idx + 1}. ${esc(item.topic)} <span class="text-muted" style="font-weight:400;">(${esc(item.subject)})</span></div>
                <div class="list-item__meta">${esc(item.reason)} · Next: ${esc(item.suggested_action)}</div>
              </div>
              <div style="display:flex;gap:0.4rem;align-items:center;">
                <span class="status-text ${item.priority === "High" ? "status-text--high" : item.priority === "Medium" ? "status-text--med" : "status-text--ok"}">${esc(item.priority)}</span>
                <a class="btn btn--outline btn--sm" href="${esc(encodeLink("quiz.html", item.subject, item.topic, { chapter: item.chapter || "" }))}">Quiz</a>
              </div>
            </div>`
          )
          .join("")
      : `<div class="list-item"><div class="list-item__meta">No pending recommendations right now.</div></div>`;

    const focus = res.revision_focus || [];
    if (focus.length) {
      focusWrap.hidden = false;
      focusEl.innerHTML = focus.map((f) => `<div>• ${esc(f)}</div>`).join("");
    } else {
      focusWrap.hidden = true;
    }
  }

  async function loadCatalog() {
    if (!window.D2Q.getToken()) {
      catalogTracks = [];
      renderCatalog();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/syllabus/catalog");
      catalogTracks = Array.isArray(data.tracks) ? data.tracks : [];
      const params = new URLSearchParams(window.location.search);
      const qTrack = params.get("track");
      if (qTrack && catalogTracks.some((t) => t.code === qTrack)) {
        selectedCatalogCode = qTrack;
      } else if (payload.active_track && catalogTracks.some((t) => t.code === payload.active_track)) {
        selectedCatalogCode = payload.active_track;
      }
      renderCatalog();
    } catch {
      renderCatalog();
    }
  }

  async function loadSyllabus() {
    if (!window.D2Q.getToken()) {
      payload = {
        ...payload,
        subjects: [],
        tracks_summary: [],
        overall: { total_subjects: 0, total_topics: 0, completed_topics: 0, in_progress_topics: 0, pending_topics: 0, attention_topics: 0, completion_pct: 0 },
      };
      render();
      return;
    }
    try {
      const params = new URLSearchParams(window.location.search);
      const qTrack = params.get("track");
      if (qTrack && activeTrackFilter === "all") {
        activeTrackFilter = qTrack.trim().toLowerCase();
      }
      const qs = new URLSearchParams();
      if (activeTrackFilter && activeTrackFilter !== "all") qs.set("track", activeTrackFilter);
      if (activeStatusFilter) qs.set("status", activeStatusFilter);
      if (activeQuery) qs.set("q", activeQuery);
      const data = await window.D2Q.apiFetch(`/api/syllabus${qs.toString() ? "?" + qs.toString() : ""}`);
      payload = data;
      const qSubId = Number(params.get("subject_id") || 0);
      const qSub = params.get("subject");
      if (qSubId && !activeSubjectId && (data.subjects || []).some((s) => s.id === qSubId)) {
        activeSubjectId = qSubId;
      } else if (qSub && !activeSubjectId) {
        const match = (data.subjects || []).find((s) => s.name.toLowerCase() === qSub.toLowerCase());
        if (match) activeSubjectId = match.id;
      }
      if ((data.subjects || []).length > 0 && !data.subjects.some((s) => s.id === activeSubjectId)) {
        activeSubjectId = data.subjects[0].id;
      }
      render();
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        payload = {
          ...payload,
          subjects: [],
          tracks_summary: [],
          overall: { total_subjects: 0, total_topics: 0, completed_topics: 0, in_progress_topics: 0, pending_topics: 0, attention_topics: 0, completion_pct: 0 },
        };
        render();
        renderCatalog();
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  async function loadTrackFromCatalog(selectedSubjectsOnly) {
    if (!window.D2Q.getToken()) {
      window.D2Q.showToast("Please log in first.", "error");
      return;
    }
    const trackCode = selectedCatalogCode;
    if (!trackCode) return;
    let subjects = [];
    if (selectedSubjectsOnly) {
      subjects = Array.from(document.querySelectorAll("[data-catalog-subject]:checked")).map((cb) =>
        cb.getAttribute("data-catalog-subject")
      );
      if (subjects.length === 0) {
        window.D2Q.showToast("Select at least one subject to load.", "error");
        return;
      }
    }
    const btn = document.getElementById(selectedSubjectsOnly ? "syl-load-selected-btn" : "syl-load-full-btn");
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Loading...";
    try {
      const res = await window.D2Q.apiFetch(`/api/syllabus/tracks/${encodeURIComponent(trackCode)}/load`, {
        method: "POST",
        body: JSON.stringify({
          subjects: selectedSubjectsOnly ? subjects : undefined,
          set_active: true,
        }),
      });
      activeTrackFilter = trackCode;
      activeSubjectId = null;
      payload = res.syllabus;
      if ((payload.subjects || []).length > 0) activeSubjectId = payload.subjects[0].id;
      render();
      window.D2Q.refreshLiveStats();
      window.D2Q.showToast(
        `${res.track_name}: added ${res.subjects_added} subject(s) & ${res.topics_added} topic(s) (${res.topics_skipped} preserved).`,
        "success"
      );
    } catch (err) {
      window.D2Q.showToast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("q")) {
      activeQuery = params.get("q").trim();
      const sInput = document.getElementById("syl-search-input");
      if (sInput) sInput.value = activeQuery;
    }
    if (params.get("track") && params.get("onboard") === "1") {
      selectedCatalogCode = params.get("track");
      window.D2Q.showToast("Welcome! Click 'Load Selected Subjects' or 'Load Full Track' to populate your syllabus.", "info", 5000);
    }

    await loadSyllabus();
    await loadCatalog();

    document.getElementById("syl-catalog-select").addEventListener("change", (e) => {
      selectedCatalogCode = e.target.value;
      renderCatalog();
    });

    document.getElementById("syl-set-active-btn").addEventListener("click", async () => {
      if (!window.D2Q.getToken()) return;
      try {
        const res = await window.D2Q.apiFetch("/api/syllabus/tracks/select", {
          method: "POST",
          body: JSON.stringify({ track_code: selectedCatalogCode }),
        });
        window.D2Q.setSession(window.D2Q.getToken(), res.user, Boolean(localStorage.getItem("d2q_access_token")));
        activeTrackFilter = selectedCatalogCode;
        activeSubjectId = null;
        payload = res.syllabus;
        render();
        window.D2Q.refreshLiveStats();
        window.D2Q.showToast(`Active track switched to ${selectedCatalogCode.replace(/_/g, " ").toUpperCase()}. Progress preserved.`, "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("syl-load-selected-btn").addEventListener("click", () => loadTrackFromCatalog(true));
    document.getElementById("syl-load-full-btn").addEventListener("click", () => loadTrackFromCatalog(false));

    document.getElementById("syl-search-input").addEventListener("input", (e) => {
      activeQuery = e.target.value.trim();
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => loadSyllabus(), 220);
    });

    document.getElementById("syl-status-filter").addEventListener("change", (e) => {
      activeStatusFilter = e.target.value;
      loadSyllabus();
    });

    document.getElementById("syl-add-subject-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in to add subjects.", "error");
        return;
      }
      const name = document.getElementById("syl-subject-name").value.trim();
      const examDate = document.getElementById("syl-subject-exam-date").value.trim();
      const sourceNote = document.getElementById("syl-subject-source-note").value.trim();
      if (!name) return;
      try {
        const created = await window.D2Q.apiFetch("/api/syllabus/subjects", {
          method: "POST",
          body: JSON.stringify({
            name,
            track_code: activeTrackFilter !== "all" ? activeTrackFilter : payload.active_track || "custom",
            exam_date: examDate || undefined,
            source_note: sourceNote || undefined,
          }),
        });
        activeSubjectId = created.id;
        e.target.reset();
        await loadSyllabus();
        window.D2Q.showToast(`Added subject "${created.name}".`, "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("syl-add-topic-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activeSubjectId) return;
      const chapter = document.getElementById("syl-topic-chapter").value.trim() || "Unit 1";
      const title = document.getElementById("syl-topic-title").value.trim();
      const subtopics = document.getElementById("syl-topic-subtopics").value.trim();
      const difficultyLabel = document.getElementById("syl-topic-diff").value;
      const notes = document.getElementById("syl-topic-notes").value.trim();
      const status = document.getElementById("syl-topic-status").value || "pending";
      if (!title) return;
      try {
        await window.D2Q.apiFetch(`/api/syllabus/subjects/${activeSubjectId}/topics`, {
          method: "POST",
          body: JSON.stringify({ chapter, title, subtopics, difficulty_label: difficultyLabel, notes, status }),
        });
        document.getElementById("syl-topic-title").value = "";
        document.getElementById("syl-topic-subtopics").value = "";
        document.getElementById("syl-topic-notes").value = "";
        await loadSyllabus();
        window.D2Q.showToast("Topic added.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("syl-rename-subject-btn").addEventListener("click", () => {
      const active = (payload.subjects || []).find((s) => s.id === activeSubjectId);
      if (!active) return;
      document.getElementById("syl-rename-subject-input").value = active.name;
      document.getElementById("syl-rename-exam-date").value = active.exam_date || "";
      document.getElementById("syl-rename-source-note").value = active.source_note || "";
      document.getElementById("syl-rename-subject-form").hidden = false;
    });

    document.getElementById("syl-rename-cancel-btn").addEventListener("click", () => {
      document.getElementById("syl-rename-subject-form").hidden = true;
    });

    document.getElementById("syl-rename-subject-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activeSubjectId) return;
      const name = document.getElementById("syl-rename-subject-input").value.trim();
      const examDate = document.getElementById("syl-rename-exam-date").value.trim();
      const sourceNote = document.getElementById("syl-rename-source-note").value.trim();
      if (!name) return;
      try {
        await window.D2Q.apiFetch(`/api/syllabus/subjects/${activeSubjectId}`, {
          method: "PATCH",
          body: JSON.stringify({ name, exam_date: examDate, source_note: sourceNote }),
        });
        document.getElementById("syl-rename-subject-form").hidden = true;
        await loadSyllabus();
        window.D2Q.showToast("Subject updated without losing progress.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("syl-del-subject-btn").addEventListener("click", async () => {
      if (!activeSubjectId) return;
      if (!deleteSubjectArmed) {
        deleteSubjectArmed = true;
        render();
        window.D2Q.showToast('Click "Confirm Delete" to remove this subject and its topics.', "info");
        return;
      }
      try {
        await window.D2Q.apiFetch(`/api/syllabus/subjects/${activeSubjectId}`, { method: "DELETE" });
        activeSubjectId = null;
        deleteSubjectArmed = false;
        await loadSyllabus();
        window.D2Q.showToast("Subject deleted.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("syl-load-java-btn").addEventListener("click", async () => {
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in first.", "error");
        return;
      }
      try {
        const res = await window.D2Q.apiFetch("/api/syllabus/presets/java-dsa", { method: "POST" });
        activeTrackFilter = "all";
        payload = res.syllabus;
        activeSubjectId = res.subject_id;
        render();
        window.D2Q.showToast(
          res.added > 0
            ? `Loaded Java starter track (${res.added} added, ${res.skipped} preserved).`
            : "Java starter track is already loaded (existing progress preserved).",
          "success"
        );
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("syl-recommend-btn").addEventListener("click", async () => {
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in first.", "error");
        return;
      }
      const btn = document.getElementById("syl-recommend-btn");
      const prev = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Analysing...";
      try {
        const res = await window.D2Q.apiFetch("/api/syllabus/recommendations", {
          method: "POST",
          timeoutMs: 45000,
          body: JSON.stringify({}),
        });
        renderRecommendations(res);
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = prev;
      }
    });

    document.getElementById("syl-rec-close").addEventListener("click", () => {
      document.getElementById("syl-rec-panel").hidden = true;
    });

    const modal = document.getElementById("syl-topic-modal");
    const modalClose = document.getElementById("syl-topic-modal-close");
    if (modal && modalClose) {
      modalClose.addEventListener("click", () => {
        modal.hidden = true;
      });
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.hidden = true;
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !modal.hidden) modal.hidden = true;
      });
    }
  });
})();
