import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, "data", "doubt2quest.db");
const rawDbPath = (process.env.SQLITE_DB_PATH || "").trim();
export const DB_PATH = rawDbPath
  ? path.isAbsolute(rawDbPath)
    ? rawDbPath
    : path.resolve(PROJECT_ROOT, rawDbPath)
  : DEFAULT_DB_PATH;

const rawTursoUrl = (process.env.TURSO_DATABASE_URL || "").trim();
const rawTursoToken = (process.env.TURSO_AUTH_TOKEN || "").trim();
export const IS_REMOTE_DB = /^(libsql|https?|wss?):\/\//i.test(rawTursoUrl);

const DB_URL = rawTursoUrl || `file:${DB_PATH}`;

if (!rawTursoUrl) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
} else if (rawTursoUrl.startsWith("file:")) {
  const filePart = rawTursoUrl.slice("file:".length);
  if (filePart && filePart !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(filePart)), { recursive: true });
  }
}

const DEFAULT_UPLOADS_DIR = path.join(PROJECT_ROOT, "uploads");
const rawUploadsDir = (process.env.UPLOADS_DIR || "").trim();
export const UPLOADS_DIR = rawUploadsDir
  ? path.isAbsolute(rawUploadsDir)
    ? rawUploadsDir
    : path.resolve(PROJECT_ROOT, rawUploadsDir)
  : DEFAULT_UPLOADS_DIR;

export const USE_DISK_PDF_STORAGE = !IS_REMOTE_DB && (
  process.env.APP_ENV !== "production" || Boolean(rawUploadsDir)
);

if (USE_DISK_PDF_STORAGE) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const DB_BACKEND = IS_REMOTE_DB ? "turso" : "local_sqlite";

export const DB_LABEL = IS_REMOTE_DB
  ? (() => {
      try {
        return new URL(rawTursoUrl).host;
      } catch {
        return "turso-remote";
      }
    })()
  : path.basename(DB_PATH);

const client = createClient(
  IS_REMOTE_DB
    ? {
        url: DB_URL,
        authToken: rawTursoToken || undefined,
      }
    : {
        url: DB_URL,
      }
);

const txStorage = new AsyncLocalStorage();
let txQueue = Promise.resolve();
let dbClosed = false;

function normalizeArg(arg) {
  if (arg === undefined) return null;
  if (typeof arg === "boolean") return arg ? 1 : 0;
  return arg;
}

function normalizeValue(val) {
  if (typeof val === "bigint") {
    const asNum = Number(val);
    return Number.isSafeInteger(asNum) ? asNum : val.toString();
  }
  return val;
}

function toPlainRow(row, columns) {
  if (!row) return undefined;
  const obj = {};
  for (let i = 0; i < columns.length; i += 1) {
    const col = columns[i];
    obj[col] = normalizeValue(row[i]);
  }
  return obj;
}

function getExecutor() {
  return txStorage.getStore() || client;
}

function prepare(sql) {
  return {
    async get(...args) {
      const exec = getExecutor();
      const res = await exec.execute({
        sql,
        args: args.map(normalizeArg),
      });
      if (!res.rows || res.rows.length === 0) return undefined;
      return toPlainRow(res.rows[0], res.columns);
    },
    async all(...args) {
      const exec = getExecutor();
      const res = await exec.execute({
        sql,
        args: args.map(normalizeArg),
      });
      if (!res.rows || res.rows.length === 0) return [];
      return res.rows.map((row) => toPlainRow(row, res.columns));
    },
    async run(...args) {
      const exec = getExecutor();
      const res = await exec.execute({
        sql,
        args: args.map(normalizeArg),
      });
      const rowid =
        res.lastInsertRowid !== undefined && res.lastInsertRowid !== null
          ? Number(res.lastInsertRowid)
          : 0;
      return {
        changes: Number(res.rowsAffected ?? 0),
        lastInsertRowid: Number.isFinite(rowid) ? rowid : 0,
      };
    },
  };
}

export const db = {
  prepare,
  async exec(sql) {
    const exec = getExecutor();
    await exec.executeMultiple(sql);
  },
  close() {
    if (dbClosed) return;
    dbClosed = true;
    try {
      client.close();
    } catch {
      // ignore close errors
    }
  },
};

export async function withTransaction(fn) {
  if (txStorage.getStore()) {
    return fn();
  }

  const runTx = async () => {
    const tx = await client.transaction("write");
    try {
      const result = await txStorage.run(tx, () => fn());
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        // ignore rollback failure
      }
      throw err;
    } finally {
      try {
        if (!tx.closed) tx.close();
      } catch {
        // ignore close failure
      }
    }
  };

  if (IS_REMOTE_DB) {
    return runTx();
  }

  // Serialize local file: SQLite write transactions to prevent SQLITE_BUSY
  const next = txQueue.then(runTx, runTx);
  txQueue = next.catch(() => {});
  return next;
}

const ALLOWED_MIGRATION_TABLES = new Set([
  "users",
  "syllabus_subjects",
  "syllabus_topics",
  "pdf_documents",
]);

async function hasColumn(table, name) {
  if (!ALLOWED_MIGRATION_TABLES.has(table)) {
    throw new Error(`Invalid migration table: ${table}`);
  }
  const cols = await db.prepare(`PRAGMA table_info(${table})`).all();
  return cols.some((c) => c.name === name);
}

let initPromise = null;

export async function initDatabase() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (IS_REMOTE_DB) {
      try {
        await db.exec("PRAGMA foreign_keys = ON;");
      } catch {
        // Turso server enforces connection pragmas automatically
      }
    } else {
      await db.exec("PRAGMA foreign_keys = ON;");
      await db.exec("PRAGMA journal_mode = WAL;");
      await db.exec("PRAGMA busy_timeout = 5000;");
    }

    await db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        learning_level TEXT NOT NULL DEFAULT 'undergraduate',
        preferred_subjects_json TEXT NOT NULL DEFAULT '[]',
        notify_daily_quest INTEGER NOT NULL DEFAULT 1,
        notify_weak_topics INTEGER NOT NULL DEFAULT 1,
        notify_weekly_digest INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        token_version INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_progress (
        user_id INTEGER PRIMARY KEY,
        total_xp INTEGER NOT NULL DEFAULT 0,
        level INTEGER NOT NULL DEFAULT 1,
        current_streak INTEGER NOT NULL DEFAULT 0,
        best_streak INTEGER NOT NULL DEFAULT 0,
        doubts_solved INTEGER NOT NULL DEFAULT 0,
        quests_completed INTEGER NOT NULL DEFAULT 0,
        quizzes_completed INTEGER NOT NULL DEFAULT 0,
        last_activity_date TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS xp_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        source_type TEXT NOT NULL,
        source_id TEXT NOT NULL,
        xp_delta INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (user_id, source_type, source_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        activity_type TEXT NOT NULL,
        subject TEXT,
        topic TEXT,
        minutes INTEGER NOT NULL DEFAULT 0,
        score REAL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS doubts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        parent_doubt_id INTEGER,
        subject TEXT NOT NULL,
        topic TEXT,
        difficulty TEXT NOT NULL DEFAULT 'intermediate',
        question TEXT NOT NULL,
        explanation_json TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'standard',
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_doubt_id) REFERENCES doubts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS saved_explanations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        doubt_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        summary_text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (user_id, doubt_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (doubt_id) REFERENCES doubts(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS quests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL,
        difficulty TEXT NOT NULL DEFAULT 'intermediate',
        learning_goal TEXT,
        study_time_minutes INTEGER NOT NULL DEFAULT 30,
        objective TEXT NOT NULL,
        xp_reward INTEGER NOT NULL DEFAULT 100,
        source_doubt_id INTEGER,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        completed_at TEXT,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS quest_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quest_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        step_order INTEGER NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        xp_reward INTEGER NOT NULL DEFAULT 20,
        estimated_minutes INTEGER NOT NULL DEFAULT 10,
        is_completed INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        FOREIGN KEY (quest_id) REFERENCES quests(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS quizzes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL,
        difficulty TEXT NOT NULL DEFAULT 'intermediate',
        source_type TEXT NOT NULL DEFAULT 'topic',
        source_id INTEGER,
        question_count INTEGER NOT NULL,
        questions_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS quiz_attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        quiz_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        submission_key TEXT NOT NULL UNIQUE,
        answers_json TEXT NOT NULL,
        results_json TEXT NOT NULL,
        score INTEGER NOT NULL,
        total_questions INTEGER NOT NULL,
        accuracy_pct INTEGER NOT NULL,
        xp_awarded INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS flashcards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL DEFAULT '',
        front TEXT NOT NULL,
        back TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        is_saved INTEGER NOT NULL DEFAULT 1,
        source_type TEXT NOT NULL DEFAULT 'manual',
        source_id INTEGER,
        review_count INTEGER NOT NULL DEFAULT 0,
        last_reviewed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS pdf_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        original_name TEXT NOT NULL,
        stored_name TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL,
        page_count INTEGER NOT NULL DEFAULT 0,
        extracted_text TEXT NOT NULL DEFAULT '',
        text_length INTEGER NOT NULL DEFAULT 0,
        is_scanned INTEGER NOT NULL DEFAULT 0,
        summary_text TEXT,
        status TEXT NOT NULL DEFAULT 'ready',
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS pdf_questions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        document_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        question TEXT NOT NULL,
        answer TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (document_id) REFERENCES pdf_documents(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS study_goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        target_date TEXT NOT NULL,
        available_minutes_per_day INTEGER NOT NULL DEFAULT 60,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS study_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        goal_id INTEGER,
        title TEXT NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL DEFAULT '',
        scheduled_date TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'Medium',
        duration_minutes INTEGER NOT NULL DEFAULT 45,
        is_completed INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (goal_id) REFERENCES study_goals(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS syllabus_subjects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (user_id, name),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS syllabus_topics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        chapter TEXT NOT NULL DEFAULT 'Unit 1',
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (subject_id) REFERENCES syllabus_subjects(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS daily_quests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        quest_date TEXT NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL,
        title TEXT NOT NULL,
        challenge_question TEXT NOT NULL DEFAULT '',
        tasks_json TEXT NOT NULL,
        xp_reward INTEGER NOT NULL DEFAULT 60,
        is_ai_generated INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        claimed_at TEXT,
        created_at TEXT NOT NULL,
        UNIQUE (user_id, quest_date),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS confidence_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL,
        confidence_level INTEGER NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        recorded_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS revision_completions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        topic_key TEXT NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        UNIQUE (user_id, topic_key),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS achievements_earned (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        badge_code TEXT NOT NULL,
        xp_reward INTEGER NOT NULL,
        earned_at TEXT NOT NULL,
        UNIQUE (user_id, badge_code),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS notification_reads (
        user_id INTEGER NOT NULL,
        notif_key TEXT NOT NULL,
        read_at TEXT NOT NULL,
        PRIMARY KEY (user_id, notif_key),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS feedback_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL DEFAULT 'feedback',
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        page_ref TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_doubts_user ON doubts(user_id, parent_doubt_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_quests_user ON quests(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_quizzes_user ON quizzes(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user ON quiz_attempts(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_flashcards_user ON flashcards(user_id, subject, status);
      CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_logs(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_pdf_user ON pdf_documents(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_tasks_user ON study_tasks(user_id, scheduled_date);
      CREATE INDEX IF NOT EXISTS idx_confidence_user ON confidence_records(user_id, subject, topic, recorded_at);
      CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback_reports(user_id, created_at);
    `);

    // Safe idempotent column migrations for existing databases (never destroys existing rows)
    if (!(await hasColumn("users", "active_track"))) {
      await db.exec("ALTER TABLE users ADD COLUMN active_track TEXT NOT NULL DEFAULT 'custom';");
    }
    if (!(await hasColumn("users", "academic_meta_json"))) {
      await db.exec("ALTER TABLE users ADD COLUMN academic_meta_json TEXT NOT NULL DEFAULT '{}';");
    }

    if (!(await hasColumn("syllabus_subjects", "track_code"))) {
      await db.exec("ALTER TABLE syllabus_subjects ADD COLUMN track_code TEXT NOT NULL DEFAULT 'custom';");
    }
    if (!(await hasColumn("syllabus_subjects", "source_pdf_id"))) {
      await db.exec("ALTER TABLE syllabus_subjects ADD COLUMN source_pdf_id INTEGER;");
    }
    if (!(await hasColumn("syllabus_subjects", "source_note"))) {
      await db.exec("ALTER TABLE syllabus_subjects ADD COLUMN source_note TEXT NOT NULL DEFAULT '';");
    }
    if (!(await hasColumn("syllabus_subjects", "exam_date"))) {
      await db.exec("ALTER TABLE syllabus_subjects ADD COLUMN exam_date TEXT NOT NULL DEFAULT '';");
    }

    if (!(await hasColumn("syllabus_topics", "order_index"))) {
      await db.exec("ALTER TABLE syllabus_topics ADD COLUMN order_index INTEGER NOT NULL DEFAULT 0;");
    }
    if (!(await hasColumn("syllabus_topics", "notes"))) {
      await db.exec("ALTER TABLE syllabus_topics ADD COLUMN notes TEXT NOT NULL DEFAULT '';");
    }
    if (!(await hasColumn("syllabus_topics", "track_code"))) {
      await db.exec("ALTER TABLE syllabus_topics ADD COLUMN track_code TEXT NOT NULL DEFAULT 'custom';");
    }
    if (!(await hasColumn("syllabus_topics", "subtopics"))) {
      await db.exec("ALTER TABLE syllabus_topics ADD COLUMN subtopics TEXT NOT NULL DEFAULT '';");
    }
    if (!(await hasColumn("syllabus_topics", "difficulty_label"))) {
      await db.exec("ALTER TABLE syllabus_topics ADD COLUMN difficulty_label TEXT NOT NULL DEFAULT '';");
    }
    if (!(await hasColumn("syllabus_topics", "resource_type"))) {
      await db.exec("ALTER TABLE syllabus_topics ADD COLUMN resource_type TEXT NOT NULL DEFAULT '';");
    }

    if (!(await hasColumn("pdf_documents", "subject"))) {
      await db.exec("ALTER TABLE pdf_documents ADD COLUMN subject TEXT NOT NULL DEFAULT '';");
    }
    if (!(await hasColumn("pdf_documents", "topic"))) {
      await db.exec("ALTER TABLE pdf_documents ADD COLUMN topic TEXT NOT NULL DEFAULT '';");
    }
    if (!(await hasColumn("pdf_documents", "doc_type"))) {
      await db.exec("ALTER TABLE pdf_documents ADD COLUMN doc_type TEXT NOT NULL DEFAULT 'study_notes';");
    }

    // PS08 Long-Term Agent Memory columns on users (safe idempotent migrations)
    if (!(await hasColumn("users", "memory_enabled"))) {
      await db.exec("ALTER TABLE users ADD COLUMN memory_enabled INTEGER NOT NULL DEFAULT 1;");
    }
    if (!(await hasColumn("users", "preferred_explanation_style"))) {
      await db.exec("ALTER TABLE users ADD COLUMN preferred_explanation_style TEXT NOT NULL DEFAULT '';");
    }

    // PS08 Long-Term Agent Memory tables
    await db.exec(`
      CREATE TABLE IF NOT EXISTS student_memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        memory_key TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        topic TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        source_type TEXT NOT NULL DEFAULT 'system',
        source_id TEXT NOT NULL DEFAULT '',
        confidence_score REAL NOT NULL DEFAULT 0.7,
        evidence_count INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'active',
        schema_version TEXT NOT NULL DEFAULT '1.0',
        retrieval_count INTEGER NOT NULL DEFAULT 0,
        last_retrieved_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (user_id, memory_key),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS memory_timeline (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        topic TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        source_type TEXT NOT NULL DEFAULT '',
        source_id TEXT NOT NULL DEFAULT '',
        memory_id INTEGER,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (memory_id) REFERENCES student_memories(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS concept_mistake_tracker (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        subject TEXT NOT NULL,
        topic TEXT NOT NULL,
        concept_key TEXT NOT NULL,
        total_attempts INTEGER NOT NULL DEFAULT 0,
        correct_count INTEGER NOT NULL DEFAULT 0,
        incorrect_count INTEGER NOT NULL DEFAULT 0,
        consecutive_correct INTEGER NOT NULL DEFAULT 0,
        last_accuracy_pct INTEGER,
        last_question TEXT NOT NULL DEFAULT '',
        last_explanation TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'isolated_mistake',
        last_incorrect_at TEXT,
        last_correct_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (user_id, concept_key),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_memories_user_cat ON student_memories(user_id, category, updated_at);
      CREATE INDEX IF NOT EXISTS idx_memories_user_sub_topic ON student_memories(user_id, subject, topic);
      CREATE INDEX IF NOT EXISTS idx_timeline_user_date ON memory_timeline(user_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_timeline_user_type ON memory_timeline(user_id, event_type);
      CREATE INDEX IF NOT EXISTS idx_mistakes_user_status ON concept_mistake_tracker(user_id, status, updated_at);
    `);
  })();

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function checkDbConnection() {
  try {
    const row = await db.prepare("SELECT 1 AS ok").get();
    return Boolean(row && Number(row.ok) === 1);
  } catch {
    return false;
  }
}
