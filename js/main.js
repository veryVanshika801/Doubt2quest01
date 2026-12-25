/* ==========================================================================
   DOUBT2QUEST — Shared Frontend Utilities & App Shell (js/main.js)
   Provides API/auth/landing utilities and shared 18-page sidebar/topbar
   ========================================================================== */

(function () {
  "use strict";

  const TOKEN_KEY = "d2q_access_token";
  const USER_KEY = "d2q_user";
  const REMEMBER_EMAIL_KEY = "d2q_remember_email";
  const SIDEBAR_KEY = "d2q_sidebar_collapsed";
  const PROFILE_PREFS_KEY = "d2q_profile_prefs";

  function getApiBaseUrl() {
    if (window.D2Q_API_BASE_URL) {
      return window.D2Q_API_BASE_URL.replace(/\/+$/, "");
    }
    const { protocol, hostname, port } = window.location;
    if (protocol === "file:") return "http://127.0.0.1:3000";
    if (port === "3000" || port === "8000") return "";
    if (hostname === "localhost" || hostname === "127.0.0.1") return "";
    return "";
  }

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || "";
  }

  function localDateISO(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function getUser() {
    const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function getDemoStudent() {
    const saved = getUser();
    let prefs = {};
    try {
      prefs = JSON.parse(localStorage.getItem(PROFILE_PREFS_KEY) || "{}") || {};
    } catch {
      prefs = {};
    }
    const name = (saved && saved.full_name) || prefs.full_name || "Student";
    const email = (saved && saved.email) || prefs.email || "student@doubt2quest.local";
    const level = (saved && saved.learning_level) || prefs.learning_level || "Undergraduate";
    const subjects = (saved && saved.preferred_subjects) || prefs.preferred_subjects || ["Mathematics", "Computer Science", "Physics"];
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join("") || "ST";
    const isLive = Boolean(saved);
    return {
      full_name: name,
      email,
      learning_level: level,
      preferred_subjects: subjects,
      initials,
      xp: isLive && typeof saved.xp === "number" ? saved.xp : 0,
      user_level: isLive && typeof saved.user_level === "number" ? saved.user_level : 1,
      streak: isLive && typeof saved.streak === "number" ? saved.streak : 0,
      isLive,
    };
  }

  function setSession(token, user, remember = true) {
    clearSession();
    const store = remember ? localStorage : sessionStorage;
    if (token) store.setItem(TOKEN_KEY, token);
    if (user) store.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }

  async function apiFetch(endpoint, options = {}) {
    const baseUrl = getApiBaseUrl();
    const url = `${baseUrl}${endpoint.startsWith("/") ? endpoint : "/" + endpoint}`;
    const headers = Object.assign({}, options.headers || {});
    const token = getToken();

    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }

    const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
    if (options.body && !isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const controller = new AbortController();
    const timeoutMs = options.timeoutMs || 15000;
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") || "";
      const payload = contentType.includes("application/json")
        ? await response.json()
        : await response.text();

      if (!response.ok) {
        let message = `Request failed (${response.status})`;
        if (payload && typeof payload === "object") {
          if (typeof payload.detail === "string") {
            message = payload.detail;
          } else if (Array.isArray(payload.detail) && payload.detail.length > 0) {
            message = payload.detail.map((d) => d.msg || String(d)).join(" ");
          } else if (payload.message) {
            message = payload.message;
          }
        }
        const err = new Error(message);
        err.status = response.status;
        err.payload = payload;
        throw err;
      }

      return payload;
    } catch (error) {
      if (error.name === "AbortError") {
        const err = new Error("The request timed out. Please try again.");
        err.isNetwork = true;
        throw err;
      }
      if (error instanceof TypeError) {
        const err = new Error(
          `Could not reach the server at ${baseUrl || window.location.origin}. Please check that the server is running.`
        );
        err.isNetwork = true;
        throw err;
      }
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  function showToast(message, type = "info", durationMs = 3400) {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className = "toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `toast ${type === "success" ? "toast--success" : type === "error" ? "toast--error" : ""}`;
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("is-visible"));

    window.setTimeout(() => {
      toast.classList.remove("is-visible");
      window.setTimeout(() => toast.remove(), 260);
    }, durationMs);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* Landing Page Helpers */
  function initHeaderScroll() {
    const header = document.getElementById("site-header");
    if (!header) return;
    const onScroll = () => {
      header.classList.toggle("is-scrolled", window.scrollY > 18);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  function initMobileDrawer() {
    const openBtn = document.getElementById("mobile-menu-open");
    const closeBtn = document.getElementById("mobile-menu-close");
    const drawer = document.getElementById("mobile-drawer");
    if (!openBtn || !drawer) return;

    const setOpen = (isOpen) => {
      drawer.classList.toggle("is-open", isOpen);
      drawer.setAttribute("aria-hidden", String(!isOpen));
      openBtn.setAttribute("aria-expanded", String(isOpen));
      document.body.style.overflow = isOpen ? "hidden" : "";
    };

    openBtn.addEventListener("click", () => setOpen(true));
    if (closeBtn) closeBtn.addEventListener("click", () => setOpen(false));
    drawer.addEventListener("click", (e) => {
      if (e.target === drawer) setOpen(false);
    });
    drawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setOpen(false));
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drawer.classList.contains("is-open")) {
        setOpen(false);
        openBtn.focus();
      }
    });
  }

  function initToolTabs() {
    const tabs = Array.from(document.querySelectorAll("[data-tool-tab]"));
    if (tabs.length === 0) return;

    const activateTab = (targetId) => {
      tabs.forEach((tab) => {
        const isActive = tab.getAttribute("data-tool-tab") === targetId;
        tab.setAttribute("aria-selected", String(isActive));
        const panel = document.getElementById(tab.getAttribute("data-tool-tab"));
        if (panel) panel.hidden = !isActive;
      });
    };

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => activateTab(tab.getAttribute("data-tool-tab")));
    });

    document.querySelectorAll("[data-jump-tab]").forEach((link) => {
      link.addEventListener("click", () => {
        const targetId = link.getAttribute("data-jump-tab");
        if (targetId) activateTab(targetId);
      });
    });
  }

  function initImageFallbacks() {
    document.querySelectorAll("img").forEach((img) => {
      img.addEventListener("error", () => {
        const frame = img.closest(".illustration-frame");
        if (frame) {
          img.style.display = "none";
          frame.classList.add("img-failed");
        }
      });
    });
  }

  function initRevealObserver() {
    const items = document.querySelectorAll(".reveal");
    if (items.length === 0 || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.remove("is-waiting");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
    );

    items.forEach((el) => {
      if (el.getBoundingClientRect().top > window.innerHeight * 0.96) {
        el.classList.add("is-waiting");
        observer.observe(el);
      }
    });
  }

  /* ==========================================================================
     Shared 18-Page Student App Shell (Sidebar + Topbar)
     ========================================================================== */
  const NAV_GROUPS = [
    {
      label: "Core Learning",
      items: [
        { id: "dashboard", label: "Dashboard", href: "dashboard.html", icon: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>' },
        { id: "doubt", label: "Ask a Doubt", href: "doubt.html", icon: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5"/><circle cx="12" cy="15.8" r="0.6" fill="currentColor"/>' },
        { id: "quest", label: "Learning Quests", href: "quest.html", icon: '<polygon points="12 2 15 8.5 22 9.3 17 14 18.4 21 12 17.5 5.6 21 7 14 2 9.3 9 8.5 12 2"/>' },
        { id: "quiz", label: "Quizzes", href: "quiz.html", icon: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>' },
        { id: "flashcards", label: "Flashcards", href: "flashcards.html", icon: '<rect x="2" y="6" width="16" height="13" rx="2"/><path d="M6 6V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-2"/>' },
      ],
    },
    {
      label: "Mastery & Insights",
      items: [
        { id: "knowledge-map", label: "Knowledge Map", href: "knowledge-map.html", icon: '<circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M9 18h6M18 9v6M8.2 15.8l7.6-7.6"/>' },
        { id: "revision", label: "Revision", href: "revision.html", icon: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><path d="M12 7v5l3 2"/>' },
        { id: "analytics", label: "Analytics", href: "analytics.html", icon: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>' },
        { id: "confidence", label: "Confidence Tracker", href: "confidence.html", icon: '<path d="M12 20V10"/><path d="M18 20v-4"/><path d="M6 20v-7"/><circle cx="12" cy="6" r="3"/>' },
        { id: "memory", label: "My AI Memory", href: "memory.html", icon: '<path d="M12 2a7 7 0 0 0-4 12.74V17a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-2.26A7 7 0 0 0 12 2z"/><line x1="9" y1="22" x2="15" y2="22"/>' },
      ],
    },
    {
      label: "Study Tools",
      items: [
        { id: "pdf-learning", label: "PDF Learning", href: "pdf-learning.html", icon: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>' },
        { id: "playground", label: "Playground", href: "playground.html", icon: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>' },
        { id: "planner", label: "Study Planner", href: "planner.html", icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>' },
        { id: "achievements", label: "Achievements", href: "achievements.html", icon: '<circle cx="12" cy="8" r="6"/><path d="M8.2 13.9L7 22l5-3 5 3-1.2-8.1"/>' },
        { id: "daily-quest", label: "Daily Quest", href: "daily-quest.html", icon: '<path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/>' },
        { id: "syllabus", label: "Syllabus", href: "syllabus.html", icon: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>' },
        { id: "library", label: "Library", href: "library.html", icon: '<path d="M4 4h4v16H4z"/><path d="M10 6h4v14h-4z"/><path d="M16 4l4 1v15h-4z"/>' },
      ],
    },
    {
      label: "Account",
      items: [
        { id: "onboarding", label: "Academic Setup", href: "onboarding.html", icon: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>' },
        { id: "profile", label: "Profile", href: "profile.html", icon: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>' },
        { id: "settings", label: "Settings", href: "settings.html", icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01A1.65 1.65 0 0 0 10 3.09V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' },
        { id: "help", label: "Help & Feedback", href: "help.html", icon: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/>' },
      ],
    },
  ];

  const ALL_PAGES = NAV_GROUPS.flatMap((g) => g.items.map((item) => ({ ...item, group: g.label })));

  function initAppShell() {
    const shell = document.getElementById("app-shell");
    const sidebarEl = document.getElementById("app-sidebar");
    const topbarEl = document.getElementById("app-topbar");
    if (!shell || !sidebarEl || !topbarEl) return;

    const currentPage = document.body.getAttribute("data-page") || "dashboard";
    const pageTitle = document.body.getAttribute("data-title") || "Dashboard";
    const student = getDemoStudent();

    if (localStorage.getItem(SIDEBAR_KEY) === "1") {
      shell.classList.add("is-collapsed");
    }

    const navHtml = NAV_GROUPS.map(
      (group) => `
      <div>
        <div class="sidebar-group__label">${escapeHtml(group.label)}</div>
        <ul class="sidebar-list">
          ${group.items
            .map((item) => {
              const active = item.id === currentPage ? " is-active" : "";
              const aria = item.id === currentPage ? ' aria-current="page"' : "";
              return `<li>
                <a href="${item.href}" class="sidebar-link${active}" title="${escapeHtml(item.label)}"${aria}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.icon}</svg>
                  <span class="sidebar-link__text">${escapeHtml(item.label)}</span>
                </a>
              </li>`;
            })
            .join("")}
        </ul>
      </div>`
    ).join("");

    sidebarEl.innerHTML = `
      <div class="sidebar-head">
        <a href="../index.html" class="sidebar-brand" title="Back to Landing Page">
          <span class="sidebar-brand__mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z" />
            </svg>
          </span>
          <span class="sidebar-brand__text">DOUBT2QUEST</span>
        </a>
        <button type="button" class="sidebar-collapse-btn" id="sidebar-collapse-btn" aria-label="Collapse sidebar" title="Toggle sidebar">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
      </div>
      <nav class="sidebar-nav" aria-label="Application navigation">${navHtml}</nav>
      <div class="sidebar-profile">
        <a href="profile.html" class="sidebar-profile__card" title="View profile">
          <span class="sidebar-avatar" aria-hidden="true">${escapeHtml(student.initials)}</span>
          <div class="sidebar-profile__info">
            <div class="sidebar-profile__name">${escapeHtml(student.full_name)}</div>
            <div class="sidebar-profile__meta tabular-nums" id="shell-sidebar-meta">Level ${student.user_level} · ${student.xp.toLocaleString()} XP</div>
          </div>
        </a>
      </div>
    `;

    topbarEl.innerHTML = `
      <div class="topbar-left">
        <button type="button" class="topbar-mobile-btn" id="topbar-mobile-btn" aria-label="Open navigation menu">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/>
          </svg>
        </button>
        <div class="topbar-heading">
          <div class="topbar-breadcrumb">DOUBT2QUEST / ${escapeHtml(pageTitle)}</div>
          <div class="topbar-title">${escapeHtml(pageTitle)}</div>
        </div>
      </div>
      <div class="topbar-right">
        <div class="topbar-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>
          </svg>
          <input type="search" id="global-nav-search" placeholder="Search topics, doubts, modules..." aria-label="Search modules and study items" autocomplete="off" />
          <div class="search-results-pop" id="global-search-results" hidden></div>
        </div>
        <a href="achievements.html" class="topbar-xp" id="shell-topbar-xp" title="Total XP earned">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#FFC45E" stroke="#191919" stroke-width="2" aria-hidden="true"><polygon points="12 2 15 8.5 22 9.3 17 14 18.4 21 12 17.5 5.6 21 7 14 2 9.3 9 8.5 12 2"/></svg>
          <span id="shell-topbar-xp-val">${student.xp.toLocaleString()} XP</span>
        </a>
        <div class="topbar-pop-wrap">
          <button type="button" class="topbar-icon-btn" id="notif-toggle-btn" aria-label="Notifications" aria-expanded="false">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
            <span class="topbar-notif-dot" id="shell-notif-dot" hidden aria-hidden="true"></span>
          </button>
          <div class="dropdown-menu dropdown-menu--wide" id="notif-menu" hidden>
            <div class="dropdown-header" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
              <div><strong>Study Reminders</strong><span id="shell-notif-sub" style="display:block;">${student.isLive ? "Live updates" : "Sign in for updates"}</span></div>
              <button type="button" class="btn btn--ghost btn--sm" id="shell-notif-mark-all" style="font-size:0.72rem;padding:0.2rem 0.5rem;" hidden>Mark all read</button>
            </div>
            <div id="shell-notif-items">
              <div class="notif-item"><strong>Welcome to DOUBT2QUEST</strong><span>${student.isLive ? "Loading your study reminders..." : "Log in to track your XP, streak, and revision queue."}</span></div>
            </div>
          </div>
        </div>
        <div class="topbar-pop-wrap">
          <button type="button" class="topbar-avatar-btn" id="profile-toggle-btn" aria-label="Account menu" aria-expanded="false">${escapeHtml(student.initials)}</button>
          <div class="dropdown-menu" id="profile-menu" hidden>
            <div class="dropdown-header">
              <strong>${escapeHtml(student.full_name)}</strong>
              <span>${escapeHtml(student.email)}</span>
            </div>
            <a href="profile.html" class="dropdown-item">Profile &amp; Stats</a>
            <a href="settings.html" class="dropdown-item">Settings</a>
            <a href="help.html" class="dropdown-item">Help &amp; Feedback</a>
            <a href="../index.html" class="dropdown-item">Landing Page</a>
            <button type="button" class="dropdown-item dropdown-item--danger" id="logout-btn">Log Out</button>
          </div>
        </div>
      </div>
    `;

    // Backdrop for mobile drawer
    let backdrop = document.getElementById("sidebar-backdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.id = "sidebar-backdrop";
      backdrop.className = "sidebar-backdrop";
      shell.appendChild(backdrop);
    }

    // Collapse Toggle (Desktop)
    const collapseBtn = document.getElementById("sidebar-collapse-btn");
    collapseBtn.addEventListener("click", () => {
      const next = !shell.classList.contains("is-collapsed");
      shell.classList.toggle("is-collapsed", next);
      localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
    });

    // Mobile Drawer
    const mobileBtn = document.getElementById("topbar-mobile-btn");
    const setMobileOpen = (open) => {
      shell.classList.toggle("is-mobile-open", open);
      backdrop.classList.toggle("is-open", open);
      document.body.style.overflow = open ? "hidden" : "";
    };
    mobileBtn.addEventListener("click", () => setMobileOpen(true));
    backdrop.addEventListener("click", () => setMobileOpen(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        notifMenu.hidden = true;
        profileMenu.hidden = true;
        searchPop.hidden = true;
      }
    });

    // Dropdowns
    const notifBtn = document.getElementById("notif-toggle-btn");
    const notifMenu = document.getElementById("notif-menu");
    const profileBtn = document.getElementById("profile-toggle-btn");
    const profileMenu = document.getElementById("profile-menu");

    notifBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = notifMenu.hidden;
      notifMenu.hidden = !willOpen;
      profileMenu.hidden = true;
      notifBtn.setAttribute("aria-expanded", String(willOpen));
    });

    profileBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = profileMenu.hidden;
      profileMenu.hidden = !willOpen;
      notifMenu.hidden = true;
      profileBtn.setAttribute("aria-expanded", String(willOpen));
    });

    document.addEventListener("click", () => {
      notifMenu.hidden = true;
      profileMenu.hidden = true;
      notifBtn.setAttribute("aria-expanded", "false");
      profileBtn.setAttribute("aria-expanded", "false");
    });

    const notifMarkAllBtn = document.getElementById("shell-notif-mark-all");
    if (notifMarkAllBtn) {
      notifMarkAllBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        if (!getToken()) return;
        try {
          const data = await apiFetch("/api/notifications/read", {
            method: "POST",
            body: JSON.stringify({ all: true }),
          });
          renderNotifications(data);
          showToast("All notifications marked as read.", "success", 2000);
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    }

    // Global Quick Search (Pages + Live /api/search when signed in)
    const searchInput = document.getElementById("global-nav-search");
    const searchPop = document.getElementById("global-search-results");
    let searchTimer = null;
    let searchSeq = 0;

    const renderSearchPopup = (pageMatches, liveGroups, query, loading = false) => {
      const chunks = [];
      if (pageMatches.length > 0) {
        chunks.push(`<div style="padding:0.35rem 0.65rem;font-size:0.7rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#777;">Modules</div>`);
        chunks.push(
          pageMatches
            .slice(0, 6)
            .map((m) => `<a href="${m.href}"><span>${escapeHtml(m.label)}</span><span style="font-size:0.74rem;color:#777;">${escapeHtml(m.group)}</span></a>`)
            .join("")
        );
      }
      if (liveGroups && Array.isArray(liveGroups) && liveGroups.length > 0) {
        chunks.push(`<div style="padding:0.35rem 0.65rem;font-size:0.7rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#777;border-top:1px solid rgba(25,25,25,0.08);margin-top:0.2rem;">Your Study Records</div>`);
        chunks.push(
          liveGroups
            .slice(0, 10)
            .map(
              (item) =>
                `<a href="${escapeHtml(item.href)}" style="flex-direction:column;align-items:flex-start;gap:0.1rem;"><span>${escapeHtml(item.title)}</span><span style="font-size:0.72rem;color:#777;">${escapeHtml(item.meta)}</span></a>`
            )
            .join("")
        );
      } else if (loading) {
        chunks.push(`<div style="padding:0.55rem 0.65rem;font-size:0.78rem;color:#777;">Searching your notes, syllabus, doubts...</div>`);
      }
      if (chunks.length === 0) {
        searchPop.innerHTML = `<div style="padding:0.65rem;font-size:0.83rem;color:#777;">No matches found for &ldquo;${escapeHtml(query)}&rdquo;</div>`;
      } else {
        searchPop.innerHTML = chunks.join("");
      }
      searchPop.hidden = false;
    };

    searchInput.addEventListener("input", () => {
      const q = searchInput.value.trim();
      if (!q) {
        searchPop.hidden = true;
        return;
      }
      const ql = q.toLowerCase();
      const pageMatches = ALL_PAGES.filter(
        (p) => p.label.toLowerCase().includes(ql) || p.group.toLowerCase().includes(ql)
      );
      if (!getToken() || q.length < 2) {
        renderSearchPopup(pageMatches, [], q, false);
        return;
      }
      renderSearchPopup(pageMatches, [], q, true);
      window.clearTimeout(searchTimer);
      const mySeq = ++searchSeq;
      searchTimer = window.setTimeout(async () => {
        try {
          const data = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
          if (mySeq !== searchSeq) return;
          const r = data.results || {};
          const flat = [
            ...(r.subjects || []),
            ...(r.topics || []),
            ...(r.doubts || []),
            ...(r.flashcards || []),
            ...(r.pdfs || []),
            ...(r.quests || []),
            ...(r.quizzes || []),
            ...(r.memories || []),
          ];
          renderSearchPopup(pageMatches, flat, q, false);
        } catch {
          if (mySeq !== searchSeq) return;
          renderSearchPopup(pageMatches, [], q, false);
        }
      }, 220);
    });

    searchInput.addEventListener("click", (e) => e.stopPropagation());
    searchPop.addEventListener("click", (e) => e.stopPropagation());

    // Logout (calls backend to rotate token_version when authenticated, then clears client storage)
    document.getElementById("logout-btn").addEventListener("click", async () => {
      await performLogout();
    });

    if (getToken()) {
      refreshLiveStats();
    }
  }

  function renderNotifications(data) {
    const notifEl = document.getElementById("shell-notif-items");
    const notifDot = document.getElementById("shell-notif-dot");
    const notifSub = document.getElementById("shell-notif-sub");
    const markAllBtn = document.getElementById("shell-notif-mark-all");
    if (!notifEl) return;

    const items = Array.isArray(data?.items) ? data.items : [];
    const unread = Number(data?.unread_count || 0);
    if (notifSub) {
      notifSub.textContent = unread > 0 ? `${unread} unread` : items.length ? "All read" : "Up to date";
    }
    if (notifDot) notifDot.hidden = unread === 0;
    if (markAllBtn) markAllBtn.hidden = unread === 0;

    if (items.length === 0) {
      notifEl.innerHTML = `<div class="notif-item"><strong>All Caught Up</strong><span>Ask a doubt, start a quest, or open today&apos;s Daily Quest.</span></div>`;
      return;
    }

    notifEl.innerHTML = items
      .map(
        (n) =>
          `<a href="${escapeHtml(n.href || "dashboard.html")}" class="notif-item" data-notif-key="${escapeHtml(n.key || "")}" style="display:block;text-decoration:none;color:inherit;${n.read ? "opacity:0.65;" : "border-left:3px solid var(--color-turquoise, #3EC1D3);padding-left:0.65rem;"}"><strong>${escapeHtml(n.title)}${n.read ? "" : " · New"}</strong><span>${escapeHtml(n.body)}</span></a>`
      )
      .join("");

    notifEl.querySelectorAll("[data-notif-key]").forEach((el) => {
      el.addEventListener("click", () => {
        const key = el.getAttribute("data-notif-key");
        if (key && getToken()) {
          apiFetch("/api/notifications/read", {
            method: "POST",
            body: JSON.stringify({ key }),
          }).catch(() => {});
        }
      });
    });
  }

  async function refreshNotifications() {
    if (!getToken()) return null;
    try {
      const data = await apiFetch("/api/notifications");
      renderNotifications(data);
      return data;
    } catch {
      return null;
    }
  }

  async function refreshLiveStats() {
    if (!getToken()) return null;
    try {
      const summary = await apiFetch("/api/progress/summary");
      const metaEl = document.getElementById("shell-sidebar-meta");
      const xpEl = document.getElementById("shell-topbar-xp-val");
      if (metaEl) metaEl.textContent = `Level ${summary.level} · ${Number(summary.total_xp || 0).toLocaleString()} XP`;
      if (xpEl) xpEl.textContent = `${Number(summary.total_xp || 0).toLocaleString()} XP`;

      const saved = getUser();
      if (saved) {
        saved.xp = summary.total_xp;
        saved.user_level = summary.level;
        saved.streak = summary.current_streak;
        if (summary.active_track) saved.active_track = summary.active_track;
        if (summary.academic_meta) saved.academic_meta = summary.academic_meta;
        setSession(getToken(), saved, Boolean(localStorage.getItem(TOKEN_KEY)));
      }

      refreshNotifications();
      return summary;
    } catch (err) {
      if (err.status === 401) {
        clearSession();
      }
      return null;
    }
  }

  function refreshShellIdentity() {
    const s = getDemoStudent();
    document.querySelectorAll(".sidebar-avatar, .topbar-avatar-btn").forEach((el) => {
      el.textContent = s.initials;
    });
    const sideName = document.querySelector(".sidebar-profile__name");
    if (sideName) sideName.textContent = s.full_name;
    const menuName = document.querySelector("#profile-menu .dropdown-header strong");
    if (menuName) menuName.textContent = s.full_name;
    const menuEmail = document.querySelector("#profile-menu .dropdown-header span");
    if (menuEmail) menuEmail.textContent = s.email;
  }

  /**
   * Token Storage Strategy (Local Prototype):
   * Calls backend logout route when running against the Node/Express API.
   * origins during local development, this prototype stores the Bearer JWT in
   * localStorage (when "Remember me" is checked) or sessionStorage.
   * For production same-origin HTTPS deployments, migrate to Secure, HttpOnly, SameSite cookies
   * to reduce XSS exposure.
   */
  async function performLogout() {
    if (getToken()) {
      try {
        await apiFetch("/api/auth/logout", { method: "POST" });
      } catch {
        // Proceed with client-side cleanup even if backend is temporarily unreachable.
      }
    }
    clearSession();
    showToast("Logged out. Redirecting to login...", "success");
    window.setTimeout(() => {
      window.location.href = "../login.html";
    }, 450);
  }

  const TRACK_LABELS = {
    custom: "Custom / Personal",
    cbse_11: "CBSE Class 11 (2025–26)",
    cbse_12: "CBSE Class 12 (2025–26)",
    btech_cse: "BTech CSE (Starter Template)",
    btech_aiml: "BTech AIML (Starter Template)",
    btech_ece: "BTech ECE (Starter Template)",
    btech_mech: "BTech Mechanical (Starter Template)",
    bca: "BCA (Starter Template)",
    bsc: "BSc (Starter Template)",
    jee_main: "JEE Main (2025–26)",
    jee_advanced: "JEE Advanced (2025–26)",
    neet_ug: "NEET UG (2025–26)",
  };

  /* Profile & Settings shared handlers (connected to /api/auth/me, /api/progress/summary, /api/auth/password) */
  async function initProfilePage() {
    const root = document.getElementById("profile-page-root");
    if (!root) return;

    const set = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    const renderUser = (s) => {
      const initials = (s.full_name || "ST")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0].toUpperCase())
        .join("") || "ST";
      set("profile-avatar-lg", initials);
      set("profile-name", s.full_name || "Student");
      set("profile-email", s.email || "");
      set("profile-level-text", (s.learning_level || "undergraduate").replace(/_/g, " "));

      const trackCode = s.active_track || "custom";
      const trackLabel = TRACK_LABELS[trackCode] || "Custom / Personal";
      const meta = s.academic_meta || {};
      const metaParts = [trackLabel];
      if (meta.class_or_semester) metaParts.push(meta.class_or_semester);
      if (meta.university) metaParts.push(meta.university);
      if (meta.regulation) metaParts.push(meta.regulation);
      if (meta.exam_goal) metaParts.push(`Goal: ${meta.exam_goal}`);
      set("profile-track-meta", metaParts.join(" · "));

      const subjWrap = document.getElementById("profile-subjects");
      if (subjWrap) {
        const subjects = Array.isArray(s.preferred_subjects) ? s.preferred_subjects : [];
        subjWrap.innerHTML = subjects.length
          ? subjects
              .map((sub) => `<span class="subject-option" aria-pressed="true" style="cursor:default;">${escapeHtml(sub)}</span>`)
              .join("")
          : `<span class="text-muted" style="font-size:0.86rem;">No preferred subjects added yet. Update them in Settings.</span>`;
      }
    };

    const renderSummary = (summary) => {
      const xp = Number(summary?.total_xp || 0);
      const lvl = Number(summary?.level || 1);
      set("profile-level-meta", `Level ${lvl} · ${xp.toLocaleString()} XP`);

      const kpiWrap = document.getElementById("profile-kpis");
      if (kpiWrap) {
        const syl = summary?.syllabus_summary || { completed_topics: 0, total_topics: 0, completion_pct: 0 };
        const avgScore =
          summary?.avg_quiz_score !== null && summary?.avg_quiz_score !== undefined
            ? `${summary.avg_quiz_score}% avg score`
            : "No quizzes taken yet";
        const kpis = [
          { label: "Total XP", value: xp.toLocaleString(), sub: `Level ${lvl} · ${summary?.xp_to_next_level ?? 375} XP to next` },
          { label: "Doubts Solved", value: String(summary?.doubts_solved || 0), sub: `${summary?.weekly_doubts || 0} this week` },
          { label: "Quizzes Completed", value: String(summary?.quizzes_completed || 0), sub: avgScore },
          { label: "Current Streak", value: `${summary?.current_streak || 0} day${summary?.current_streak === 1 ? "" : "s"}`, sub: `Best: ${summary?.best_streak || 0} · Syllabus ${syl.completion_pct || 0}%` },
        ];
        kpiWrap.innerHTML = kpis
          .map(
            (k) =>
              `<div class="kpi-card"><div class="kpi-card__label">${escapeHtml(k.label)}</div><div class="kpi-card__value tabular-nums">${escapeHtml(k.value)}</div><div class="kpi-card__sub">${escapeHtml(k.sub)}</div></div>`
          )
          .join("");
      }

      const mileWrap = document.getElementById("profile-milestones");
      if (mileWrap) {
        const badges = Array.isArray(summary?.badges_preview) ? summary.badges_preview : [];
        if (badges.length === 0) {
          mileWrap.innerHTML = `<div class="list-item"><div class="list-item__main"><div class="list-item__meta">${getToken() ? "Complete your first doubt, quiz, or syllabus topic to unlock milestones." : "Log in to view your earned achievements."}</div></div></div>`;
        } else {
          mileWrap.innerHTML = badges
            .map(
              (b) =>
                `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${escapeHtml(b.title)}</div><div class="list-item__meta">${escapeHtml(b.desc)}</div></div><span class="status-text ${b.earned ? "status-text--ok" : "status-text--med"}">${b.earned ? "Earned" : `${b.pct}%`}</span></div>`
            )
            .join("");
        }
      }
    };

    renderUser(getDemoStudent());
    renderSummary(null);

    if (getToken()) {
      try {
        const [liveUser, summary] = await Promise.all([
          apiFetch("/api/auth/me"),
          apiFetch("/api/progress/summary"),
        ]);
        const remember = Boolean(localStorage.getItem(TOKEN_KEY));
        setSession(getToken(), { ...liveUser, xp: summary.total_xp, user_level: summary.level, streak: summary.current_streak }, remember);
        renderUser(liveUser);
        renderSummary(summary);
      } catch (err) {
        if (err.status === 401) {
          clearSession();
          showToast("Your session expired. Please log in again.", "error");
        }
      }
    }
  }

  async function initSettingsPage() {
    const form = document.getElementById("settings-profile-form");
    if (!form) return;
    const s = getUser() || getDemoStudent();
    const nameEl = document.getElementById("set-name");
    const emailEl = document.getElementById("set-email");
    const levelEl = document.getElementById("set-level");
    const trackEl = document.getElementById("set-track");
    const classEl = document.getElementById("set-class-sem");
    const uniEl = document.getElementById("set-university");
    const regEl = document.getElementById("set-regulation");
    const yearEl = document.getElementById("set-academic-year");
    const semEl = document.getElementById("set-semester");
    const elecEl = document.getElementById("set-electives");
    const goalEl = document.getElementById("set-exam-goal");
    const subjEl = document.getElementById("set-subjects");

    const populateForm = (u) => {
      if (nameEl) nameEl.value = u.full_name || "";
      if (emailEl) {
        emailEl.value = u.email || "";
        emailEl.readOnly = Boolean(getToken());
      }
      if (levelEl && u.learning_level) levelEl.value = u.learning_level.toLowerCase().replace(/\s+/g, "_");
      if (trackEl) trackEl.value = u.active_track || "custom";
      const meta = u.academic_meta || {};
      if (classEl) classEl.value = meta.class_or_semester || "";
      if (uniEl) uniEl.value = meta.university || "";
      if (regEl) regEl.value = meta.regulation || meta.board || "";
      if (yearEl) yearEl.value = meta.academic_year || meta.year || "";
      if (semEl) semEl.value = meta.semester || "";
      if (elecEl) elecEl.value = Array.isArray(meta.electives) ? meta.electives.join(", ") : "";
      if (goalEl) goalEl.value = meta.exam_goal || "";
      if (subjEl) {
        const arr = Array.isArray(u.preferred_subjects) ? u.preferred_subjects : [];
        subjEl.value = arr.join(", ");
      }
    };

    populateForm(s);

    if (getToken()) {
      try {
        const fresh = await apiFetch("/api/auth/me");
        setSession(getToken(), fresh, Boolean(localStorage.getItem(TOKEN_KEY)));
        populateForm(fresh);
      } catch (err) {
        if (err.status === 401) clearSession();
      }
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fullName = nameEl.value.trim();
      const learningLevel = levelEl.value;
      const activeTrack = trackEl ? trackEl.value : "custom";
      const subjectsRaw = subjEl ? subjEl.value : "";
      const preferredSubjects = subjectsRaw
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 12);
      const existingMeta = (getUser() && getUser().academic_meta) || {};
      const electives = elecEl
        ? elecEl.value
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)
            .slice(0, 10)
        : Array.isArray(existingMeta.electives)
          ? existingMeta.electives
          : [];
      const academicMeta = {
        ...existingMeta,
        class_or_semester: classEl ? classEl.value.trim() : "",
        university: uniEl ? uniEl.value.trim() : "",
        regulation: regEl ? regEl.value.trim() : "",
        board: regEl ? regEl.value.trim() : existingMeta.board || "",
        academic_year: yearEl ? yearEl.value.trim() : existingMeta.academic_year || "",
        year: yearEl ? yearEl.value.trim() : existingMeta.year || "",
        semester: semEl ? semEl.value.trim() : existingMeta.semester || "",
        electives,
        exam_goal: goalEl ? goalEl.value.trim() : "",
      };

      if (fullName.length < 2) {
        showToast("Full name must be at least 2 characters.", "error");
        return;
      }

      if (getToken()) {
        try {
          const payload = {
            full_name: fullName,
            learning_level: learningLevel,
            active_track: activeTrack,
            academic_meta: academicMeta,
          };
          if (preferredSubjects.length > 0) payload.preferred_subjects = preferredSubjects;
          const updated = await apiFetch("/api/auth/me", {
            method: "PUT",
            body: JSON.stringify(payload),
          });
          setSession(getToken(), updated, Boolean(localStorage.getItem(TOKEN_KEY)));
          showToast("Profile and academic track saved.", "success");
          refreshShellIdentity();
          return;
        } catch (err) {
          showToast(err.message, "error");
          return;
        }
      }

      const prefs = {
        full_name: fullName,
        email: emailEl.value.trim() || "student@doubt2quest.local",
        learning_level: learningLevel,
        active_track: activeTrack,
        academic_meta: academicMeta,
        preferred_subjects: preferredSubjects.length ? preferredSubjects : s.preferred_subjects,
      };
      localStorage.setItem(PROFILE_PREFS_KEY, JSON.stringify(prefs));
      showToast("Saved locally. Log in to sync with your account.", "info");
      refreshShellIdentity();
    });

    const pwdForm = document.getElementById("settings-password-form");
    if (pwdForm) {
      pwdForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const current = document.getElementById("set-current-password").value;
        const next = document.getElementById("set-new-password").value;
        const confirm = document.getElementById("set-confirm-password").value;

        if (!current) {
          showToast("Enter your current password.", "error");
          return;
        }
        if (next.length < 8 || !/[A-Z]/.test(next) || !/[a-z]/.test(next) || !/\d/.test(next)) {
          showToast("New password needs 8+ chars, uppercase, lowercase, and a digit.", "error");
          return;
        }
        if (next !== confirm) {
          showToast("New passwords do not match.", "error");
          return;
        }
        if (!getToken()) {
          showToast("Please log in to change your password.", "error");
          return;
        }

        try {
          const rotated = await apiFetch("/api/auth/password", {
            method: "PATCH",
            body: JSON.stringify({
              current_password: current,
              new_password: next,
              confirm_new_password: confirm,
            }),
          });
          setSession(rotated.access_token, rotated.user, Boolean(localStorage.getItem(TOKEN_KEY)));
          pwdForm.reset();
          showToast("Password updated and active session rotated.", "success");
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    }

    const logoutBtn = document.getElementById("settings-logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        await performLogout();
      });
    }

    const PREF_FIELD = {
      "Daily Quest Reminder": "notify_daily_quest",
      "Weak Topic Alerts": "notify_weak_topics",
      "Weekly Progress Digest": "notify_weekly_digest",
      "AI Memory Personalization": "memory_enabled",
    };
    document.querySelectorAll("[data-pref-toggle]").forEach((toggle) => {
      const field = PREF_FIELD[toggle.getAttribute("data-pref-toggle")];
      const savedUser = getUser();
      if (savedUser && field && field in savedUser) toggle.checked = Boolean(savedUser[field]);

      toggle.addEventListener("change", async () => {
        if (!field) return;
        if (!getToken()) {
          toggle.checked = !toggle.checked;
          showToast("Log in to save notification preferences.", "error");
          return;
        }
        try {
          const updated = await apiFetch("/api/auth/me", {
            method: "PUT",
            body: JSON.stringify({ [field]: toggle.checked }),
          });
          setSession(getToken(), updated, Boolean(localStorage.getItem(TOKEN_KEY)));
          showToast("Preference saved.", "success", 2000);
        } catch (err) {
          toggle.checked = !toggle.checked;
          showToast(err.message, "error");
        }
      });
    });
  }

  function ensureSelectOption(selectEl, value) {
    if (!selectEl || !value) return;
    const target = String(value).trim();
    if (!target) return;
    const lower = target.toLowerCase();
    for (const opt of selectEl.options) {
      if (opt.value.toLowerCase() === lower || opt.textContent.toLowerCase() === lower) {
        selectEl.value = opt.value;
        return;
      }
    }
    const opt = document.createElement("option");
    opt.value = target;
    opt.textContent = target;
    selectEl.appendChild(opt);
    selectEl.value = target;
  }

  window.D2Q = {
    REMEMBER_EMAIL_KEY,
    TRACK_LABELS,
    getApiBaseUrl,
    getToken,
    getUser,
    getDemoStudent,
    setSession,
    clearSession,
    apiFetch,
    showToast,
    escapeHtml,
    localDateISO,
    refreshLiveStats,
    refreshNotifications,
    ensureSelectOption,
  };

  document.addEventListener("DOMContentLoaded", () => {
    initHeaderScroll();
    initMobileDrawer();
    initToolTabs();
    initImageFallbacks();
    initRevealObserver();
    initAppShell();
    initProfilePage();
    initSettingsPage();
  });
})();
