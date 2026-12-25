/* DOUBT2QUEST — PDF Learning Studio (js/pdf-learning.js) */
(function () {
  "use strict";

  const MAX_BYTES = 10 * 1024 * 1024;
  let docs = [];
  let activeDoc = null;
  let deleteArmed = false;

  function renderQaHistory(questions) {
    const wrap = document.getElementById("pdf-qa-history");
    if (!wrap) return;
    const esc = window.D2Q.escapeHtml;
    if (!Array.isArray(questions) || questions.length === 0) {
      wrap.innerHTML = "";
      return;
    }
    wrap.innerHTML = questions
      .map(
        (q) => `<div class="list-item"><div class="list-item__main"><div class="list-item__title">${esc(q.question)}</div><div class="list-item__meta" style="white-space:pre-line;margin-top:0.25rem;">${esc(q.answer)}</div></div></div>`
      )
      .join("");
  }

  function renderActiveDoc(doc) {
    const panel = document.getElementById("pdf-active-panel");
    if (!panel) return;
    if (!doc) {
      panel.hidden = true;
      return;
    }
    activeDoc = doc;
    deleteArmed = false;
    panel.hidden = false;
    document.getElementById("pdf-doc-title").textContent = doc.original_name;
    const typeLabel = doc.doc_type === "official_syllabus" ? "Official Syllabus PDF" : "Study Notes";
    const linkLabel = doc.subject ? `${doc.subject}${doc.topic ? " · " + doc.topic : ""}` : "Unlinked";
    document.getElementById("pdf-doc-meta").textContent = `${typeLabel} · ${linkLabel} · ${doc.file_size_label} · ${doc.page_count} page${doc.page_count === 1 ? "" : "s"} · ${doc.text_length} chars extracted`;

    const editType = document.getElementById("pdf-edit-type");
    const editSub = document.getElementById("pdf-edit-subject");
    const editTopic = document.getElementById("pdf-edit-topic");
    if (editType) editType.value = doc.doc_type === "official_syllabus" ? "official_syllabus" : "study_notes";
    if (editSub) editSub.value = doc.subject || "";
    if (editTopic) editTopic.value = doc.topic || "";

    document.getElementById("pdf-summary-text").textContent =
      doc.summary_text ||
      (doc.text_preview ? `${doc.text_preview}${doc.text_length > 800 ? "..." : ""}` : "No selectable text extracted from this PDF.");

    const warnBox = document.getElementById("pdf-warning-box");
    if (warnBox) {
      if (doc.is_scanned || doc.warning) {
        warnBox.textContent = doc.warning || "This PDF appears to be scanned or has very little selectable text. OCR is not available here, so AI summary and Q&A cannot read image-only pages.";
        warnBox.hidden = false;
      } else {
        warnBox.hidden = true;
      }
    }

    const delBtn = document.getElementById("pdf-delete-btn");
    if (delBtn) delBtn.textContent = "Delete PDF";
    document.getElementById("pdf-qa-answer").hidden = true;
    renderQaHistory(doc.questions || []);
  }

  function renderDocList() {
    const esc = window.D2Q.escapeHtml;
    document.getElementById("pdf-list-count").textContent = `${docs.length} file${docs.length === 1 ? "" : "s"}`;
    const list = document.getElementById("pdf-doc-list");
    if (!window.D2Q.getToken()) {
      list.innerHTML = `<div class="list-item"><div class="list-item__meta"><a href="../login.html" class="card-link">Log in</a> to upload and study your PDFs.</div></div>`;
      return;
    }
    if (docs.length === 0) {
      list.innerHTML = `<div class="list-item"><div class="list-item__meta">No documents uploaded yet. Drop a PDF on the left to start.</div></div>`;
      return;
    }
    list.innerHTML = docs
      .map(
        (d) => `<button type="button" class="list-item" style="width:100%;text-align:left;${activeDoc && activeDoc.id === d.id ? "background:#fff8db;border:1.5px solid var(--color-ink, #191919);" : ""}" data-doc-id="${d.id}">
          <div class="list-item__main">
            <div class="list-item__title">${esc(d.original_name)}</div>
            <div class="list-item__meta">${esc(d.doc_type === "official_syllabus" ? "Syllabus PDF" : "Study PDF")}${d.subject ? ` · ${esc(d.subject)}` : ""} · ${esc(d.file_size_label)} · ${d.page_count} page(s)${d.is_scanned ? " · scanned/empty" : ""}</div>
          </div>
        </button>`
      )
      .join("");
    list.querySelectorAll("[data-doc-id]").forEach((btn) => {
      btn.addEventListener("click", () => openDoc(Number(btn.getAttribute("data-doc-id"))));
    });
  }

  async function openDoc(docId) {
    try {
      const detail = await window.D2Q.apiFetch(`/api/pdf/${docId}`);
      renderActiveDoc(detail);
      renderDocList();
    } catch (err) {
      window.D2Q.showToast(err.message, "error");
    }
  }

  async function loadDocs() {
    if (!window.D2Q.getToken()) {
      docs = [];
      renderDocList();
      renderActiveDoc(null);
      return;
    }
    try {
      const data = await window.D2Q.apiFetch("/api/pdf");
      docs = data.items || [];
      renderDocList();
      const params = new URLSearchParams(window.location.search);
      const requestedId = Number(params.get("doc") || 0);
      if (requestedId && docs.some((d) => d.id === requestedId)) {
        await openDoc(requestedId);
      } else if (docs.length > 0 && !activeDoc) {
        await openDoc(docs[0].id);
      } else if (docs.length === 0) {
        renderActiveDoc(null);
      }
    } catch (err) {
      if (err.status === 401) {
        window.D2Q.clearSession();
        docs = [];
        activeDoc = null;
        renderDocList();
        renderActiveDoc(null);
      }
      window.D2Q.showToast(err.message, "error");
    }
  }

  async function uploadFile(file) {
    if (!file) return;
    if (!window.D2Q.getToken()) {
      window.D2Q.showToast("Please log in before uploading PDFs.", "error");
      return;
    }
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      window.D2Q.showToast("Only PDF files are allowed.", "error");
      return;
    }
    if (file.size > MAX_BYTES) {
      window.D2Q.showToast("File exceeds the 10 MB upload limit.", "error");
      return;
    }

    const fd = new FormData();
    fd.append("file", file);
    const typeEl = document.getElementById("pdf-upload-type");
    const subEl = document.getElementById("pdf-upload-subject");
    const topicEl = document.getElementById("pdf-upload-topic");
    if (typeEl) fd.append("doc_type", typeEl.value || "study_notes");
    if (subEl && subEl.value.trim()) fd.append("subject", subEl.value.trim());
    if (topicEl && topicEl.value.trim()) fd.append("topic", topicEl.value.trim());
    window.D2Q.showToast(`Uploading "${file.name}"...`, "info");
    try {
      const created = await window.D2Q.apiFetch("/api/pdf/upload", {
        method: "POST",
        timeoutMs: 30000,
        body: fd,
      });
      docs.unshift(created);
      renderDocList();
      renderActiveDoc(created);
      window.D2Q.showToast(
        created.is_scanned
          ? "Uploaded, but little selectable text was found."
          : `Uploaded and extracted ${created.text_length} chars from ${created.page_count} page(s).`,
        created.is_scanned ? "info" : "success"
      );
    } catch (err) {
      window.D2Q.showToast(err.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const params = new URLSearchParams(window.location.search);
    const typeEl = document.getElementById("pdf-upload-type");
    const subEl = document.getElementById("pdf-upload-subject");
    const topicEl = document.getElementById("pdf-upload-topic");
    if (typeEl && params.get("doc_type") === "official_syllabus") {
      typeEl.value = "official_syllabus";
    }
    if (subEl && params.get("subject")) subEl.value = params.get("subject");
    if (topicEl && params.get("topic")) topicEl.value = params.get("topic");

    loadDocs();
    const metaForm = document.getElementById("pdf-meta-form");
    if (metaForm) {
      metaForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!activeDoc) return;
        try {
          const updated = await window.D2Q.apiFetch(`/api/pdf/${activeDoc.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              doc_type: document.getElementById("pdf-edit-type").value,
              subject: document.getElementById("pdf-edit-subject").value.trim(),
              topic: document.getElementById("pdf-edit-topic").value.trim(),
            }),
          });
          docs = docs.map((d) => (d.id === updated.id ? { ...d, ...updated } : d));
          renderActiveDoc({ ...activeDoc, ...updated });
          renderDocList();
          window.D2Q.showToast("PDF syllabus link saved.", "success");
        } catch (err) {
          window.D2Q.showToast(err.message, "error");
        }
      });
    }

    const drop = document.getElementById("pdf-dropzone");
    const input = document.getElementById("pdf-file-input");

    input.addEventListener("change", () => {
      uploadFile(input.files[0]);
      input.value = "";
    });
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("is-dragover"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("is-dragover"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("is-dragover");
      uploadFile(e.dataTransfer.files[0]);
    });

    document.querySelectorAll("[data-pdf-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!activeDoc) return;
        const action = btn.getAttribute("data-pdf-action");
        const prev = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Working...";
        try {
          const res = await window.D2Q.apiFetch(`/api/pdf/${activeDoc.id}/${action}`, {
            method: "POST",
            timeoutMs: 45000,
            body: JSON.stringify({}),
          });
          if (action === "summary") {
            activeDoc.summary_text = res.summary_text;
            document.getElementById("pdf-summary-text").textContent = res.summary_text;
            window.D2Q.showToast("Summary generated!", "success");
          } else if (action === "quiz") {
            window.D2Q.showToast(`Created quiz "${res.title}". Opening Quizzes...`, "success");
            window.setTimeout(() => { window.location.href = "quiz.html"; }, 700);
          } else if (action === "flashcards") {
            window.D2Q.showToast(`Created ${res.count} flashcards. Opening Flashcards...`, "success");
            window.setTimeout(() => { window.location.href = "flashcards.html"; }, 700);
          }
        } catch (err) {
          const box = document.getElementById("pdf-qa-answer");
          if (box) {
            box.className = "alert alert--error";
            box.textContent = err.message;
            box.hidden = false;
          }
          window.D2Q.showToast(err.message, "error");
        } finally {
          btn.disabled = false;
          btn.textContent = prev;
        }
      });
    });

    document.getElementById("pdf-qa-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!activeDoc) return;
      const inputEl = document.getElementById("pdf-qa-input");
      const q = inputEl.value.trim();
      if (q.length < 3) return;
      const box = document.getElementById("pdf-qa-answer");
      const btn = document.getElementById("pdf-qa-submit");
      btn.disabled = true;
      btn.textContent = "Asking...";
      try {
        const res = await window.D2Q.apiFetch(`/api/pdf/${activeDoc.id}/ask`, {
          method: "POST",
          timeoutMs: 45000,
          body: JSON.stringify({ question: q }),
        });
        box.className = "alert alert--info";
        box.textContent = res.answer;
        box.hidden = false;
        activeDoc.questions = [res].concat(activeDoc.questions || []);
        renderQaHistory(activeDoc.questions);
        inputEl.value = "";
      } catch (err) {
        box.className = "alert alert--error";
        box.textContent = err.message;
        box.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = "Ask Document";
      }
    });

    document.getElementById("pdf-delete-btn").addEventListener("click", async () => {
      if (!activeDoc) return;
      const delBtn = document.getElementById("pdf-delete-btn");
      if (!deleteArmed) {
        deleteArmed = true;
        delBtn.textContent = "Confirm Delete";
        window.D2Q.showToast("Click \"Confirm Delete\" to remove this PDF.", "info");
        return;
      }
      try {
        await window.D2Q.apiFetch(`/api/pdf/${activeDoc.id}`, { method: "DELETE" });
        docs = docs.filter((d) => d.id !== activeDoc.id);
        activeDoc = null;
        renderDocList();
        if (docs.length > 0) await openDoc(docs[0].id);
        else renderActiveDoc(null);
        window.D2Q.showToast("PDF deleted.", "success");
      } catch (err) {
        window.D2Q.showToast(err.message, "error");
      }
    });
  });
})();
