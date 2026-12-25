/* DOUBT2QUEST — Smart Study Planner (js/planner.js) */
(function () {
  "use strict";

  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  let tasks = [];
  let recommendations = [];

  function renderCalendar() {
    const grid = document.getElementById("planner-calendar");
    if (!grid) return;
    const esc = window.D2Q.escapeHtml;
    const now = new Date();
    const todayIdx = (now.getDay() + 6) % 7;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - todayIdx);
    grid.innerHTML = DAYS.map((day, idx) => {
      const cell = new Date(monday);
      cell.setDate(monday.getDate() + idx);
      const cellISO = window.D2Q.localDateISO(cell);
      const dayTasks = tasks.filter((t) => t.scheduled_date === cellISO || t.date === cellISO);
      return `<div class="calendar-day${idx === todayIdx ? " is-today" : ""}">
        <div class="calendar-day__num">${day} <span class="text-muted" style="font-weight:400;">${cellISO.slice(5)}</span></div>
        ${dayTasks
          .map(
            (t) => `<div class="calendar-chip" title="${esc(t.title)} (${esc(t.priority)})">${t.done ? "✓ " : t.overdue ? "! " : ""}${esc(t.title)}</div>`
          )
          .join("")}
      </div>`;
    }).join("");
  }

  function renderList() {
    const esc = window.D2Q.escapeHtml;
    const list = document.getElementById("planner-task-list");
    const countEl = document.getElementById("planner-task-count");
    if (countEl) countEl.textContent = `${tasks.length} task${tasks.length === 1 ? "" : "s"}`;
    if (!list) return;

    if (!window.D2Q.getToken()) {
      list.innerHTML = `<div class="list-item"><div class="list-item__meta"><a href="../login.html" class="card-link">Log in</a> to manage your study planner.</div></div>`;
      return;
    }

    if (tasks.length === 0) {
      list.innerHTML = `<div class="list-item"><div class="list-item__meta">No study tasks yet. Add one above or auto-schedule your topics.</div></div>`;
      return;
    }

    list.innerHTML = tasks
      .map(
        (t) => `<div class="list-item" style="flex-wrap:wrap;">
          <div class="list-item__main">
            <div class="list-item__title" style="${t.done ? "text-decoration:line-through;opacity:0.6;" : ""}">${esc(t.title)}${t.overdue ? ' <span class="status-text status-text--high">· Overdue</span>' : ""}</div>
            <div class="list-item__meta">${esc(t.subject)} · ${t.duration_minutes} min · ${esc(t.priority)} priority</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
            <input type="date" class="form-input" style="width:auto;padding:0.25rem 0.45rem;font-size:0.8rem;" value="${esc(t.scheduled_date)}" data-task-date="${t.id}" aria-label="Reschedule task" />
            <button type="button" class="btn ${t.done ? "btn--ghost" : "btn--outline"} btn--sm" data-task-toggle="${t.id}">${t.done ? "Undo" : "Complete"}</button>
            <button type="button" class="btn btn--ghost btn--sm" data-task-del="${t.id}" aria-label="Delete task" style="padding:0.25rem 0.45rem;display:inline-flex;align-items:center;"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
          </div>
        </div>`
      )
      .join("");

    list.querySelectorAll("[data-task-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-task-toggle"));
        const task = tasks.find((x) => x.id === id);
        if (!task) return;
        try {
          const updated = await window.D2Q.apiFetch(`/api/planner/tasks/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ is_completed: !task.done }),
          });
          const idx = tasks.findIndex((x) => x.id === id);
          if (idx >= 0) tasks[idx] = updated;
          if (updated.xp_awarded > 0) {
            window.D2Q.showToast(`Task completed (+${updated.xp_awarded} XP)!`, "success");
            window.D2Q.refreshLiveStats();
          }
          render();
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    list.querySelectorAll("[data-task-date]").forEach((input) => {
      input.addEventListener("change", async () => {
        const id = Number(input.getAttribute("data-task-date"));
        if (!input.value) return;
        try {
          const updated = await window.D2Q.apiFetch(`/api/planner/tasks/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ scheduled_date: input.value }),
          });
          const idx = tasks.findIndex((x) => x.id === id);
          if (idx >= 0) tasks[idx] = updated;
          render();
          window.D2Q.showToast("Task rescheduled.", "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });

    list.querySelectorAll("[data-task-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.getAttribute("data-task-del"));
        try {
          await window.D2Q.apiFetch(`/api/planner/tasks/${id}`, { method: "DELETE" });
          tasks = tasks.filter((x) => x.id !== id);
          render();
          window.D2Q.showToast("Task removed.", "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    });
  }

  function render() {
    const sumEl = document.getElementById("planner-summary-label");
    if (sumEl) {
      if (!window.D2Q.getToken()) {
        sumEl.textContent = "Sign in to sync tasks";
      } else {
        const overdue = tasks.filter((t) => t.overdue).length;
        const done = tasks.filter((t) => t.done).length;
        sumEl.textContent = `${done}/${tasks.length} done${overdue ? ` · ${overdue} overdue` : ""}`;
      }
    }
    renderCalendar();
    renderList();
  }

  function renderRecommendations() {
    const card = document.getElementById("planner-recs-card");
    const list = document.getElementById("planner-recs-list");
    if (!card || !list) return;
    if (!window.D2Q.getToken() || !recommendations.length) {
      card.hidden = true;
      return;
    }
    const esc = window.D2Q.escapeHtml;
    card.hidden = false;
    list.innerHTML = recommendations
      .map(
        (r, i) => `<div class="list-item" style="flex-wrap:wrap;gap:0.5rem;">
          <div class="list-item__main">
            <div class="list-item__title">${esc(r.topic)} <span class="status-text ${r.priority === "High" ? "status-text--high" : "status-text--med"}">· ${esc(r.priority || "Medium")}</span></div>
            <div class="list-item__meta">${esc(r.subject)}${r.chapter ? ` · ${esc(r.chapter)}` : ""}${r.reason ? ` · ${esc(r.reason)}` : ""}</div>
          </div>
          <button type="button" class="btn btn--outline btn--sm" data-rec-add="${i}">Add to Plan</button>
        </div>`
      )
      .join("");
    list.querySelectorAll("[data-rec-add]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rec = recommendations[Number(btn.getAttribute("data-rec-add"))];
        if (!rec) return;
        btn.disabled = true;
        try {
          const created = await window.D2Q.apiFetch("/api/planner/tasks", {
            method: "POST",
            body: JSON.stringify({
              title: `${rec.priority === "High" ? "Revise" : "Study"}: ${rec.topic}`,
              subject: rec.subject,
              topic: rec.topic,
              scheduled_date: window.D2Q.localDateISO(),
              priority: rec.priority || "Medium",
              duration_minutes: rec.duration_minutes || 35,
            }),
          });
          tasks.unshift(created);
          render();
          window.D2Q.showToast(`Added "${rec.topic}" to your plan.`, "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  async function loadPlanner() {
    if (!window.D2Q.getToken()) {
      tasks = [];
      recommendations = [];
      render();
      renderRecommendations();
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/planner");
      tasks = data.tasks || [];
      recommendations = data.syllabus_recommendations || [];
      render();
      renderRecommendations();
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        tasks = [];
        recommendations = [];
        render();
        renderRecommendations();
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const dateInput = document.getElementById("task-date");
    const deadlineInput = document.getElementById("gen-deadline");
    if (dateInput) dateInput.value = window.D2Q.localDateISO();
    if (deadlineInput) {
      const nextWeek = new Date();
      nextWeek.setDate(nextWeek.getDate() + 7);
      deadlineInput.value = window.D2Q.localDateISO(nextWeek);
    }

    document.querySelectorAll("[data-pview]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-pview]").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const view = btn.getAttribute("data-pview");
        document.getElementById("planner-week-view").hidden = view !== "week";
        document.getElementById("planner-list-view").hidden = view !== "list";
      });
    });

    document.getElementById("planner-add-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in to add study tasks.", "error");
        return;
      }
      const title = document.getElementById("task-title").value.trim();
      if (!title) return;
      try {
        const linkedTopic = (new URLSearchParams(window.location.search).get("topic") || "").trim();
        const created = await window.D2Q.apiFetch("/api/planner/tasks", {
          method: "POST",
          body: JSON.stringify({
            title,
            subject: document.getElementById("task-subject").value,
            topic: linkedTopic || "",
            scheduled_date: document.getElementById("task-date").value || window.D2Q.localDateISO(),
            priority: document.getElementById("task-priority").value,
            duration_minutes: Number(document.getElementById("task-duration").value) || 45,
          }),
        });
        tasks.unshift(created);
        render();
        e.target.reset();
        if (dateInput) dateInput.value = window.D2Q.localDateISO();
        window.D2Q.showToast("Task saved to planner.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    document.getElementById("planner-gen-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.D2Q.getToken()) {
        window.D2Q.showToast("Please log in to generate a study schedule.", "error");
        return;
      }
      try {
        const res = await window.D2Q.apiFetch("/api/planner/schedule/generate", {
          method: "POST",
          body: JSON.stringify({
            subject: document.getElementById("gen-subject").value.trim(),
            target_date: document.getElementById("gen-deadline").value,
            available_minutes_per_day: Number(document.getElementById("gen-minutes").value) || 60,
            topics: document.getElementById("gen-topics").value,
          }),
        });
        tasks = (res.tasks || []).concat(tasks);
        render();
        e.target.reset();
        window.D2Q.showToast(`Scheduled ${res.count} study task(s)!`, "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });

    const params = new URLSearchParams(window.location.search);
    const qSub = (params.get("subject") || "").trim();
    const qTopic = (params.get("topic") || "").trim();
    if (qSub) {
      window.D2Q.ensureSelectOption(document.getElementById("task-subject"), qSub);
      const genSub = document.getElementById("gen-subject");
      if (genSub) genSub.value = qSub;
    }
    if (qTopic) {
      const titleEl = document.getElementById("task-title");
      if (titleEl) titleEl.value = `Study: ${qTopic}`;
      const genTopics = document.getElementById("gen-topics");
      if (genTopics) genTopics.value = qTopic;
    }

    const importBtn = document.getElementById("gen-import-syllabus-btn");
    if (importBtn) {
      importBtn.addEventListener("click", async () => {
        if (!window.D2Q.getToken()) {
          window.D2Q.showToast("Please log in to import syllabus topics.", "error");
          return;
        }
        try {
          const syl = await window.D2Q.apiFetch("/api/syllabus");
          const subs = syl.subjects || [];
          const withPending = subs.find((s) => (s.topics || []).some((t) => t.status !== "completed"));
          if (!withPending) {
            window.D2Q.showToast("No pending syllabus topics found. Add topics in Syllabus Tracker first.", "info");
            return;
          }
          const pending = withPending.topics
            .filter((t) => t.status !== "completed")
            .map((t) => t.title);
          document.getElementById("gen-subject").value = withPending.name;
          document.getElementById("gen-topics").value = pending.join(", ");
          window.D2Q.showToast(`Imported ${pending.length} pending topic(s) from ${withPending.name}.`, "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    }

    loadPlanner();
  });
})();
