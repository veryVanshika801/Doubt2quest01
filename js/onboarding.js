/* DOUBT2QUEST — Simple Academic Onboarding (js/onboarding.js) */
(function () {
  "use strict";

  const SCHOOL_STREAMS = {
    cbse_11: {
      Science: ["Physics (Class 11)", "Chemistry (Class 11)", "Mathematics (Class 11)", "Biology (Class 11)", "Computer Science (Class 11)", "English Core (Class 11)"],
      Commerce: ["Accountancy (Class 11)", "Business Studies (Class 11)", "Economics (Class 11)", "English Core (Class 11)", "Informatics Practices (Class 11)"],
      "Humanities/Arts": ["History (Class 11)", "Political Science (Class 11)", "Psychology (Class 11)", "Economics (Class 11)", "English Core (Class 11)"],
      Other: ["English Core (Class 11)", "Physical Education (Class 11)", "Computer Science (Class 11)"],
    },
    cbse_12: {
      Science: ["Physics (Class 12)", "Chemistry (Class 12)", "Mathematics (Class 12)", "Biology (Class 12)", "Computer Science (Class 12)", "English Core (Class 12)"],
      Commerce: ["Accountancy (Class 12)", "Business Studies (Class 12)", "Economics (Class 12)", "English Core (Class 12)", "Informatics Practices (Class 12)"],
      "Humanities/Arts": ["History (Class 12)", "Political Science (Class 12)", "Psychology (Class 12)", "Economics (Class 12)", "English Core (Class 12)"],
      Other: ["English Core (Class 12)", "Physical Education (Class 12)", "Computer Science (Class 12)"],
    },
  };

  const EXAM_SUBJECTS = {
    jee_main: ["Physics (JEE Main)", "Chemistry (JEE Main)", "Mathematics (JEE Main)"],
    jee_advanced: ["Physics (JEE Advanced)", "Chemistry (JEE Advanced)", "Mathematics (JEE Advanced)"],
    neet_ug: ["Physics (NEET)", "Chemistry (NEET)", "Botany (NEET)", "Zoology (NEET)"],
    custom: [],
  };

  const COURSE_LABELS = {
    btech_cse: "BTech CSE",
    btech_aiml: "BTech AIML",
    btech_ece: "BTech ECE",
    btech_mech: "BTech Mechanical",
    bca: "BCA",
    bsc: "BSc",
    custom: "Other",
  };

  function showStep(stepId) {
    ["ob-step-1", "ob-step-school", "ob-step-college", "ob-step-exam", "ob-step-custom"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = id !== stepId;
    });
  }

  function renderSchoolSubjects() {
    const cls = document.getElementById("ob-school-class").value;
    const stream = document.getElementById("ob-school-stream").value;
    const wrap = document.getElementById("ob-school-subjects");
    const esc = window.D2Q.escapeHtml;
    const list = (SCHOOL_STREAMS[cls] && SCHOOL_STREAMS[cls][stream]) || [];
    const defaultUnchecked = (s) => stream === "Science" && s.startsWith("Biology");
    wrap.innerHTML = list
      .map(
        (sub) => `<label class="subject-option" style="display:inline-flex;align-items:center;gap:0.4rem;cursor:pointer;font-size:0.84rem;">
          <input type="checkbox" data-ob-school-sub="${esc(sub)}"${defaultUnchecked(sub) ? "" : " checked"} />
          <span>${esc(sub)}</span>
        </label>`
      )
      .join("");
  }

  function renderExamSubjects() {
    const exam = document.getElementById("ob-exam-select").value;
    const wrap = document.getElementById("ob-exam-subjects");
    const esc = window.D2Q.escapeHtml;
    if (exam === "custom") {
      wrap.innerHTML = `<span class="text-muted" style="font-size:0.86rem;">We will set your active track to Custom so you can add any exam subjects manually in Syllabus Tracker.</span>`;
      return;
    }
    const list = EXAM_SUBJECTS[exam] || [];
    const examTag = exam === "neet_ug" ? "Physics · Chemistry · Biology (Botany & Zoology)" : "Physics · Chemistry · Mathematics";
    wrap.innerHTML = `<div style="width:100%;font-size:0.82rem;color:var(--color-muted);margin-bottom:0.25rem;">${esc(examTag)}</div>` +
      list
        .map(
          (sub) => `<label class="subject-option" style="display:inline-flex;align-items:center;gap:0.4rem;cursor:pointer;font-size:0.84rem;">
            <input type="checkbox" data-ob-exam-sub="${esc(sub)}" checked />
            <span>${esc(sub)}</span>
          </label>`
        )
        .join("");
  }

  function renderCollegePreview() {
    const year = document.getElementById("ob-college-year").value;
    const course = document.getElementById("ob-college-course").value;
    const loadAll = document.getElementById("ob-college-load-all").checked;
    const prev = document.getElementById("ob-college-preview");
    if (course === "custom") {
      prev.textContent = "We will save your college details and switch to a clean Custom track where you can add your own subjects or upload your university PDF.";
      return;
    }
    prev.textContent =
      year === "Other" || loadAll
        ? `Loads all starter template units for ${COURSE_LABELS[course]} organized by Year → Semester → Subjects → Units → Topics.`
        : `Loads ${year} starter template units for ${COURSE_LABELS[course]} (organized by Semester → Subjects → Units → Topics). Your existing syllabus progress stays preserved.`;
  }

  async function saveAndLoad({ trackCode, learningLevel, preferredSubjects, academicMeta, loadSubjects, yearFilter, btn }) {
    if (!window.D2Q.getToken()) {
      window.D2Q.showToast("Please log in first to save your academic setup.", "error");
      return;
    }
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Saving...";
    try {
      const profilePayload = {
        learning_level: learningLevel,
        active_track: trackCode,
        academic_meta: {
          ...academicMeta,
          onboarding_completed: true,
        },
      };
      if (Array.isArray(preferredSubjects) && preferredSubjects.length > 0) {
        profilePayload.preferred_subjects = preferredSubjects.slice(0, 10);
      }

      const updatedUser = await window.D2Q.apiFetch("/api/auth/me", {
        method: "PUT",
        body: JSON.stringify(profilePayload),
      });

      window.D2Q.setSession(
        window.D2Q.getToken(),
        updatedUser,
        Boolean(localStorage.getItem("d2q_access_token"))
      );

      if (trackCode !== "custom") {
        const loadRes = await window.D2Q.apiFetch(`/api/syllabus/tracks/${encodeURIComponent(trackCode)}/load`, {
          method: "POST",
          body: JSON.stringify({
            subjects: loadSubjects && loadSubjects.length ? loadSubjects : undefined,
            year_filter: yearFilter || undefined,
            set_active: true,
          }),
        });
        const added = Number(loadRes.topics_added || 0);
        const skipped = Number(loadRes.topics_skipped || 0);
        if (added === 0 && skipped === 0 && yearFilter) {
          window.D2Q.showToast(
            `No starter units matched ${yearFilter} in this template. You can load all years or add custom subjects in Syllabus Tracker.`,
            "info"
          );
          window.setTimeout(() => {
            window.location.href = `syllabus.html?track=${encodeURIComponent(trackCode)}`;
          }, 900);
          return;
        }
      }

      window.D2Q.showToast("Academic setup saved! Opening your syllabus...", "success");
      window.setTimeout(() => {
        window.location.href = `syllabus.html?track=${encodeURIComponent(trackCode)}`;
      }, 450);
    } catch (err) {
      window.D2Q.showToast(err.message || "Could not save setup.", "error");
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const authNotice = document.getElementById("ob-auth-notice");
    if (authNotice) authNotice.hidden = Boolean(window.D2Q.getToken());

    document.querySelectorAll("[data-ob-category]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.getAttribute("data-ob-category");
        if (cat === "school") {
          renderSchoolSubjects();
          showStep("ob-step-school");
        } else if (cat === "college") {
          renderCollegePreview();
          showStep("ob-step-college");
        } else if (cat === "exam") {
          renderExamSubjects();
          showStep("ob-step-exam");
        } else if (cat === "custom") {
          showStep("ob-step-custom");
        }
      });
    });

    document.querySelectorAll("[data-ob-back]").forEach((btn) => {
      btn.addEventListener("click", () => showStep("ob-step-1"));
    });

    document.getElementById("ob-school-class").addEventListener("change", renderSchoolSubjects);
    document.getElementById("ob-school-stream").addEventListener("change", renderSchoolSubjects);
    document.getElementById("ob-exam-select").addEventListener("change", renderExamSubjects);
    document.getElementById("ob-college-year").addEventListener("change", renderCollegePreview);
    document.getElementById("ob-college-course").addEventListener("change", renderCollegePreview);
    document.getElementById("ob-college-load-all").addEventListener("change", renderCollegePreview);

    // Pre-select current user's category/details if revisiting from Profile/Settings
    const u = window.D2Q.getUser();
    const meta = (u && u.academic_meta) || {};
    if (meta.class_level === "Class 12") document.getElementById("ob-school-class").value = "cbse_12";
    if (meta.stream && ["Science", "Commerce", "Humanities/Arts", "Other"].includes(meta.stream)) {
      document.getElementById("ob-school-stream").value = meta.stream;
    }
    if (meta.year && ["Year 1", "Year 2", "Year 3", "Year 4", "Other"].includes(meta.year)) {
      document.getElementById("ob-college-year").value = meta.year;
    }
    if (meta.course_branch && COURSE_LABELS[meta.course_branch]) {
      document.getElementById("ob-college-course").value = meta.course_branch;
    }
    if (meta.board) {
      const bEl = document.getElementById("ob-school-board");
      if (bEl && Array.from(bEl.options).some((o) => o.value === meta.board)) bEl.value = meta.board;
    }
    if (meta.academic_year) {
      const ayEl = document.getElementById("ob-school-year");
      if (ayEl) ayEl.value = meta.academic_year;
      const eyEl = document.getElementById("ob-exam-year");
      if (eyEl) eyEl.value = meta.academic_year;
      const cyEl = document.getElementById("ob-custom-year");
      if (cyEl) cyEl.value = meta.academic_year;
    }
    if (meta.semester) {
      const sEl = document.getElementById("ob-college-semester");
      if (sEl) sEl.value = meta.semester;
    }
    if (Array.isArray(meta.electives) && meta.electives.length) {
      const eEl = document.getElementById("ob-college-electives");
      if (eEl) eEl.value = meta.electives.join(", ");
    }
    if (meta.university) document.getElementById("ob-college-university").value = meta.university;
    if (meta.exam && EXAM_SUBJECTS[meta.exam]) document.getElementById("ob-exam-select").value = meta.exam;
    if (meta.exam_goal) {
      const cgEl = document.getElementById("ob-custom-goal");
      if (cgEl) cgEl.value = meta.exam_goal;
    }
    if (u && Array.isArray(u.preferred_subjects) && u.preferred_subjects.length) {
      const csEl = document.getElementById("ob-custom-subjects");
      if (csEl) csEl.value = u.preferred_subjects.join(", ");
    }

    // School submit
    document.getElementById("ob-school-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const trackCode = document.getElementById("ob-school-class").value;
      const stream = document.getElementById("ob-school-stream").value;
      const classLabel = trackCode === "cbse_12" ? "Class 12" : "Class 11";
      const chosen = Array.from(document.querySelectorAll("[data-ob-school-sub]:checked")).map((cb) =>
        cb.getAttribute("data-ob-school-sub")
      );
      if (chosen.length === 0) {
        window.D2Q.showToast("Please select at least one subject.", "error");
        return;
      }
      const board = document.getElementById("ob-school-board").value;
      const academicYear = document.getElementById("ob-school-year").value.trim();
      await saveAndLoad({
        trackCode,
        learningLevel: "high_school",
        preferredSubjects: chosen.map((s) => s.replace(/\s*\(Class \d+\)\s*/i, "")),
        academicMeta: {
          category: "school",
          board,
          class_level: classLabel,
          stream,
          year: "",
          academic_year: academicYear,
          semester: "",
          course_branch: "",
          exam: "",
          electives: [],
          selected_subjects: chosen,
          class_or_semester: `${classLabel} · ${stream}`,
          exam_goal: `${board} ${classLabel} Boards`,
        },
        loadSubjects: chosen,
        btn: document.getElementById("ob-school-submit"),
      });
    });

    // College submit
    document.getElementById("ob-college-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const year = document.getElementById("ob-college-year").value;
      const semester = document.getElementById("ob-college-semester").value;
      const course = document.getElementById("ob-college-course").value;
      const university = document.getElementById("ob-college-university").value.trim();
      const electives = document
        .getElementById("ob-college-electives")
        .value.split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 8);
      const loadAll = document.getElementById("ob-college-load-all").checked;
      const yearFilter = !loadAll && year !== "Other" ? year : "";
      const courseLabel = COURSE_LABELS[course] || "College";
      await saveAndLoad({
        trackCode: course,
        learningLevel: "undergraduate",
        preferredSubjects: [courseLabel, ...electives].slice(0, 10),
        academicMeta: {
          category: "college",
          board: "",
          class_level: "",
          stream: "",
          year,
          academic_year: year,
          semester,
          course_branch: course,
          exam: "",
          university,
          electives,
          selected_subjects: [courseLabel, ...electives],
          class_or_semester: semester ? `${courseLabel} · ${year} (${semester})` : `${courseLabel} · ${year}`,
          exam_goal: `${courseLabel} Semester Exams`,
        },
        yearFilter,
        btn: document.getElementById("ob-college-submit"),
      });
    });

    // Exam submit
    document.getElementById("ob-exam-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const exam = document.getElementById("ob-exam-select").value;
      const examYear = document.getElementById("ob-exam-year").value.trim();
      const chosen =
        exam === "custom"
          ? []
          : Array.from(document.querySelectorAll("[data-ob-exam-sub]:checked")).map((cb) =>
              cb.getAttribute("data-ob-exam-sub")
            );
      if (exam !== "custom" && chosen.length === 0) {
        window.D2Q.showToast("Please select at least one subject.", "error");
        return;
      }
      const examName =
        exam === "jee_main" ? "JEE Main" : exam === "jee_advanced" ? "JEE Advanced" : exam === "neet_ug" ? "NEET UG" : "Other Exam";
      await saveAndLoad({
        trackCode: exam,
        learningLevel: "high_school",
        preferredSubjects: chosen.map((s) => s.replace(/\s*\((JEE Main|JEE Advanced|NEET)\)\s*/i, "")),
        academicMeta: {
          category: "exam",
          board: "",
          class_level: "",
          stream: "",
          year: "",
          academic_year: examYear,
          semester: "",
          course_branch: "",
          exam,
          electives: [],
          selected_subjects: chosen,
          class_or_semester: examYear ? `${examName} ${examYear}` : examName,
          exam_goal: examYear ? `${examName} ${examYear}` : examName,
        },
        loadSubjects: chosen,
        btn: document.getElementById("ob-exam-submit"),
      });
    });

    // Custom submit
    document.getElementById("ob-custom-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const goal = document.getElementById("ob-custom-goal").value.trim();
      const year = document.getElementById("ob-custom-year").value.trim();
      const subjects = document
        .getElementById("ob-custom-subjects")
        .value.split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 10);
      if (subjects.length === 0) {
        window.D2Q.showToast("Enter at least one subject to create your custom profile.", "error");
        return;
      }
      await saveAndLoad({
        trackCode: "custom",
        learningLevel: "self_paced",
        preferredSubjects: subjects,
        academicMeta: {
          category: "custom",
          board: "",
          class_level: "",
          stream: "",
          year: "",
          academic_year: year,
          semester: "",
          course_branch: "",
          exam: "",
          electives: [],
          selected_subjects: subjects,
          class_or_semester: goal || "Custom Learning Path",
          exam_goal: goal || "Personal Mastery",
        },
        btn: document.getElementById("ob-custom-submit"),
      });
    });
  });
})();
