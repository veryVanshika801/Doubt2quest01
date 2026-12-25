/* DOUBT2QUEST — Safe Non-Executing Coding Playground (js/playground.js) */
(function () {
  "use strict";

  let problems = [];
  let active = null;
  let lang = "java";

  function encodeLink(page, subject, topic) {
    const qs = new URLSearchParams();
    if (subject) qs.set("subject", subject);
    if (topic) qs.set("topic", topic);
    return `${page}?${qs.toString()}`;
  }

  function loadProblem(p) {
    if (!p) return;
    active = p;
    const esc = window.D2Q.escapeHtml;
    const topicMeta = document.getElementById("pg-topic-meta");
    if (topicMeta) {
      topicMeta.textContent = p.subject && p.topic ? `Syllabus Topic: ${p.subject} · ${p.topic}` : "";
    }
    const topicLinks = document.getElementById("pg-topic-links");
    if (topicLinks && p.topic) {
      const sub = p.subject || "Data Structures and Algorithms";
      topicLinks.innerHTML = [
        `<a class="btn btn--ghost btn--sm" style="font-size:0.74rem;padding:0.2rem 0.5rem;" href="syllabus.html?q=${encodeURIComponent(p.topic)}">Syllabus</a>`,
        `<a class="btn btn--ghost btn--sm" style="font-size:0.74rem;padding:0.2rem 0.5rem;" href="${esc(encodeLink("doubt.html", sub, p.topic))}">Ask Doubt</a>`,
        `<a class="btn btn--ghost btn--sm" style="font-size:0.74rem;padding:0.2rem 0.5rem;" href="${esc(encodeLink("quiz.html", sub, p.topic))}">Take Quiz</a>`,
      ].join("");
    }
    document.getElementById("pg-problem-title").textContent = `${p.title} (${p.difficulty || "Practice"})`;
    document.getElementById("pg-problem-desc").textContent = p.desc;
    const casesText = Array.isArray(p.test_cases) && p.test_cases.length
      ? p.test_cases.map((tc) => `Input: ${tc.input} -> Expected: ${tc.expected}`).join("\n")
      : p.io;
    document.getElementById("pg-sample-io").textContent = casesText;
    document.getElementById("pg-sample-io").style.whiteSpace = "pre-line";
    document.getElementById("pg-editor").value = (p.templates && p.templates[lang]) || "";
    const hintBox = document.getElementById("pg-hint-box");
    hintBox.hidden = true;
    hintBox.textContent = p.hint || "";
  }

  async function init() {
    const esc = window.D2Q.escapeHtml;
    const list = document.getElementById("pg-problems-list");
    try {
      const data = await window.D2Q.apiFetch("/api/playground/problems");
      problems = data.problems || [];
    } catch {
      list.innerHTML = `<div class="list-item"><div class="list-item__meta">Could not load practice problems from server.</div></div>`;
      return;
    }

    list.innerHTML = problems
      .map(
        (p, i) => `<button type="button" class="list-item" style="width:100%;text-align:left;" data-prob="${i}">
          <div class="list-item__main">
            <div class="list-item__title">${esc(p.title)}</div>
            <div class="list-item__meta">${esc(p.topic ? `${p.topic} · ` : "")}${esc(p.difficulty || "Practice")}</div>
          </div>
        </button>`
      )
      .join("");
    const highlightActive = () => {
      list.querySelectorAll("[data-prob]").forEach((btn) => {
        const isCurrent = active && problems[Number(btn.getAttribute("data-prob"))]?.id === active.id;
        btn.style.background = isCurrent ? "#fff8db" : "";
        btn.style.border = isCurrent ? "1.5px solid var(--color-ink, #191919)" : "";
      });
    };

    list.querySelectorAll("[data-prob]").forEach((btn) => {
      btn.addEventListener("click", () => {
        loadProblem(problems[Number(btn.getAttribute("data-prob"))]);
        highlightActive();
      });
    });

    if (problems.length > 0) {
      loadProblem(problems[0]);
      highlightActive();
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    init();

    document.getElementById("pg-language").addEventListener("change", (e) => {
      lang = e.target.value;
      if (active) document.getElementById("pg-editor").value = (active.templates && active.templates[lang]) || "";
    });
    document.getElementById("pg-hint-btn").addEventListener("click", () => {
      document.getElementById("pg-hint-box").hidden = false;
    });
    document.getElementById("pg-reset-btn").addEventListener("click", () => {
      if (!active) return;
      document.getElementById("pg-editor").value = (active.templates && active.templates[lang]) || "";
      window.D2Q.showToast("Editor reset to starter code.", "info");
    });
    document.getElementById("pg-check-btn").addEventListener("click", () => {
      if (!active) return;
      const code = document.getElementById("pg-editor").value.trim();
      const out = document.getElementById("pg-output");
      if (!code) {
        out.textContent = "Please write a solution before reviewing.";
        return;
      }
      const cases = Array.isArray(active.test_cases)
        ? active.test_cases.map((tc, i) => `  ${i + 1}. Input: ${tc.input} => Expected: ${tc.expected}`).join("\n")
        : `  ${active.io}`;
      out.textContent = `[Safe Practice Mode — No server execution]\nProblem: ${active.title}\nLanguage: ${lang}\nLines drafted: ${code.split("\n").length}\n\nNote: Code is NOT executed on the server for safety. Trace your logic manually against these test cases:\n${cases}\n\nSelf-Review Checklist:\n- Does your solution handle the base or empty input case?\n- Are loop/recursion exit conditions guaranteed to terminate?\n- Hint: ${active.hint}`;
    });
  });
})();
