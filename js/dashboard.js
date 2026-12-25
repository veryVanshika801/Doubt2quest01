/* DOUBT2QUEST — Live Dashboard (js/dashboard.js) */
(function () {
  "use strict";

  function formatShortDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch {
      return "";
    }
  }

  function renderEmptyState(el, message, href, linkText) {
    if (!el) return;
    const esc = window.D2Q.escapeHtml;
    el.innerHTML = `<div class="list-item"><div class="list-item__main"><div class="list-item__meta">${esc(message)}</div></div>${href ? `<a href="${esc(href)}" class="btn btn--outline btn--sm">${esc(linkText || "Open")}</a>` : ""}</div>`;
  }

  function renderDashboard(data, isLive) {
    const esc = window.D2Q.escapeHtml;
    const s = window.D2Q.getDemoStudent();
    const nameEl = document.getElementById("dash-student-name");
    if (nameEl) nameEl.textContent = s.full_name.split(/\s+/)[0] || "Student";

    const statusText = document.getElementById("dash-status-text");
    if (statusText) {
      statusText.innerHTML = isLive
        ? `<strong>Synced to SQLite:</strong> Showing your real study stats, quests, doubts, quizzes, and activity logs.`
        : `<strong>Sign In Required:</strong> <a href="../login.html" class="card-link">Log in</a> to view your live XP, streaks, quests, doubts, and progress.`;
    }

    const trackLine = document.getElementById("dash-track-line");
    if (trackLine) {
      const code = data.active_track || s.active_track || "custom";
      const label = (window.D2Q.TRACK_LABELS && window.D2Q.TRACK_LABELS[code]) || "Custom / Personal";
      const meta = data.academic_meta || {};
      const parts = [`Active Track: ${label}`];
      if (meta.class_or_semester) parts.push(meta.class_or_semester);
      if (meta.exam_goal) parts.push(`Goal: ${meta.exam_goal}`);
      trackLine.textContent = isLive ? parts.join(" · ") : "Choose CBSE 11/12, BTech CSE/AIML, JEE, or NEET after login.";
    }

    const syl = data.syllabus_summary || { completed_topics: 0, total_topics: 0, completion_pct: 0 };
    const kpis = [
      { label: "Total XP", value: Number(data.total_xp || 0).toLocaleString(), sub: `Level ${data.level || 1}` },
      { label: "Current Level", value: `Lv ${data.level || 1}`, sub: `${data.xp_to_next_level ?? 375} XP to Lv ${(data.level || 1) + 1}` },
      { label: "Learning Streak", value: `${data.current_streak || 0} day${data.current_streak === 1 ? "" : "s"}`, sub: `Best: ${data.best_streak || 0} day${data.best_streak === 1 ? "" : "s"}` },
      { label: "Doubts Solved", value: String(data.doubts_solved || 0), sub: `${data.weekly_doubts || 0} this week` },
      { label: "Quizzes Completed", value: String(data.quizzes_completed || 0), sub: `${data.quests_completed || 0} quests done` },
      { label: "Syllabus Progress", value: `${syl.completion_pct || 0}%`, sub: `${syl.completed_topics || 0}/${syl.total_topics || 0} topics done` },
    ];
    const kpiGrid = document.getElementById("dash-kpi-grid");
    if (kpiGrid) {
      kpiGrid.innerHTML = kpis
        .map(
          (k) => `<div class="kpi-card"><div class="kpi-card__label">${esc(k.label)}</div><div class="kpi-card__value tabular-nums">${esc(k.value)}</div><div class="kpi-card__sub">${esc(k.sub)}</div></div>`
        )
        .join("");
    }

    const cList = document.getElementById("dash-continue-list");
    const activeQuests = Array.isArray(data.active_quests) ? data.active_quests : [];
    if (cList) {
      if (activeQuests.length === 0) {
        renderEmptyState(cList, isLive ? "No active quests yet. Generate a personalised quest to begin." : "Log in to track your quests.", "quest.html", "Open Quests");
      } else {
        cList.innerHTML = activeQuests
          .map(
            (q) => `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${esc(q.title)}</div><div class="list-item__meta">${esc(q.subject)} · ${q.tasks_completed} of ${q.tasks_total} steps</div><div class="progress-track" style="margin-top:0.5rem;"><div class="progress-fill progress-fill--yellow" style="width:${q.progress_pct || 0}%;"></div></div></div><a href="quest.html" class="btn btn--outline btn--sm">${q.status === "completed" ? "Review" : "Resume"}</a></div>`
          )
          .join("");
      }
    }

    const dq = data.daily_quest;
    if (dq) {
      if (dq.setup_required) {
        document.getElementById("dash-dq-title").textContent = "Set up your syllabus";
        document.getElementById("dash-dq-xp").textContent = `+${dq.xp_reward || 60} XP`;
        document.getElementById("dash-dq-meta").textContent = "Complete Academic Setup to unlock personalized Daily Quests";
        document.getElementById("dash-dq-bar").style.width = "0%";
        document.getElementById("dash-dq-progress").innerHTML = `<span>No syllabus topics added yet</span>`;
        document.getElementById("dash-dq-btn").textContent = "Open Daily Quest";
      } else {
        const pct = dq.steps_total ? Math.round((dq.steps_done / dq.steps_total) * 100) : 0;
        document.getElementById("dash-dq-title").textContent = dq.title;
        document.getElementById("dash-dq-xp").textContent = `+${dq.xp_reward} XP`;
        document.getElementById("dash-dq-meta").textContent = `${dq.subject} · ${dq.steps_total} steps · ${dq.claimed ? "Claimed" : "In progress"}`;
        document.getElementById("dash-dq-bar").style.width = `${pct}%`;
        document.getElementById("dash-dq-progress").innerHTML = `<span>${dq.steps_done} of ${dq.steps_total} steps completed</span>`;
        document.getElementById("dash-dq-btn").textContent = dq.claimed ? "View Completed Quest" : "Continue Daily Quest";
      }
    }

    const chart = document.getElementById("dash-weekly-chart");
    const bars = Array.isArray(data.weekly_activity) ? data.weekly_activity : [
      { label: "Mon", minutes: 0 }, { label: "Tue", minutes: 0 }, { label: "Wed", minutes: 0 },
      { label: "Thu", minutes: 0 }, { label: "Fri", minutes: 0 }, { label: "Sat", minutes: 0 }, { label: "Sun", minutes: 0 },
    ];
    const maxMin = Math.max(15, ...bars.map((b) => Number(b.minutes || 0)));
    const peakVal = Math.max(...bars.map((b) => Number(b.minutes || 0)));
    const chartSub = document.getElementById("dash-chart-sub");
    if (chartSub) {
      const totalMins = bars.reduce((sum, b) => sum + Number(b.minutes || 0), 0);
      chartSub.textContent = `${totalMins} min over last 7 days`;
    }
    if (chart) {
      chart.innerHTML = bars
        .map(
          (w) => `<div class="bar-col${peakVal > 0 && w.minutes === peakVal ? " is-peak" : ""}"><span class="bar-col__value">${w.minutes}m</span><div class="bar-col__track"><div class="bar-col__fill" style="height:${Math.round((Number(w.minutes || 0) / maxMin) * 100)}%;"></div></div><span class="bar-col__label">${esc(w.label)}</span></div>`
        )
        .join("");
    }

    const rList = document.getElementById("dash-revision-list");
    const revs = Array.isArray(data.revision_queue) ? data.revision_queue : [];
    if (rList) {
      if (revs.length === 0) {
        renderEmptyState(rList, isLive ? "No urgent revisions yet. Complete quizzes or rate confidence to populate recommendations." : "Log in to view recommendations.", "revision.html", "Revision");
      } else {
        const clsMap = { High: "status-text--high", Medium: "status-text--med", Low: "status-text--ok" };
        rList.innerHTML = revs
          .map(
            (r) => `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${esc(r.topic)}</div><div class="list-item__meta">${esc(r.subject)} · ${esc(r.reason)}</div></div><span class="status-text ${clsMap[r.priority] || "status-text--med"}">${esc(r.priority)}</span></div>`
          )
          .join("");
      }
    }

    const dList = document.getElementById("dash-doubts-list");
    const doubts = Array.isArray(data.recent_doubts) ? data.recent_doubts : [];
    if (dList) {
      if (doubts.length === 0) {
        renderEmptyState(dList, isLive ? "No doubts asked yet." : "Log in to see your history.", "doubt.html", "Ask");
      } else {
        dList.innerHTML = doubts
          .map(
            (d) => `<a href="doubt.html?id=${d.id}" class="list-item"><div class="list-item__main"><div class="list-item__title">${esc(d.question)}</div><div class="list-item__meta">${esc(d.subject)} · ${esc(formatShortDate(d.created_at))}</div></div></a>`
          )
          .join("");
      }
    }

    const bList = document.getElementById("dash-badges-list");
    const badges = Array.isArray(data.badges_preview) ? data.badges_preview : [];
    if (bList) {
      if (badges.length === 0) {
        renderEmptyState(bList, "Log in to unlock badges.", "achievements.html", "Badges");
      } else {
        bList.innerHTML = badges
          .map(
            (b) => `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${esc(b.title)}</div><div class="list-item__meta">${esc(b.desc)}</div></div><span class="status-text ${b.earned ? "status-text--ok" : "status-text--med"}">${b.earned ? "Unlocked" : `${b.pct}%`}</span></div>`
          )
          .join("");
      }
    }

    const tList = document.getElementById("dash-tasks-list");
    const tasks = Array.isArray(data.upcoming_tasks) ? data.upcoming_tasks : [];
    if (tList) {
      if (tasks.length === 0) {
        renderEmptyState(tList, isLive ? "No upcoming study tasks scheduled." : "Log in to view your planner.", "planner.html", "Plan");
      } else {
        tList.innerHTML = tasks
          .map(
            (t) => `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${esc(t.title)}</div><div class="list-item__meta">${esc(t.scheduled_date)} · ${t.duration_minutes} min · ${esc(t.priority)}</div></div></div>`
          )
          .join("");
      }
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const emptyData = {
      total_xp: 0, level: 1, xp_to_next_level: 375, current_streak: 0, best_streak: 0,
      doubts_solved: 0, weekly_doubts: 0, quests_completed: 0, quizzes_completed: 0,
      avg_quiz_score: null, active_quests: [], recent_doubts: [], upcoming_tasks: [],
      revision_queue: [], weekly_activity: [], badges_preview: [], daily_quest: null,
    };

    if (!window.D2Q.getToken()) {
      renderDashboard(emptyData, false);
      return;
    }

    try {
      const summary = await window.D2Q.apiFetch("/api/progress/summary");
      renderDashboard(summary, true);
    } catch (err) {
      if (err.status === 401) window.D2Q.clearSession();
      renderDashboard(emptyData, false);
      window.D2Q.showToast(err.message, "error");
    }
  });
})();
