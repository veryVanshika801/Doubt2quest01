# DOUBT2QUEST

### Turn every doubt into a learning journey.

DOUBT2QUEST is an AI-powered, personalised learning platform designed to help students move beyond simply getting an answer. It brings doubt solving, guided practice, revision, and progress tracking into one place .

**Ask → Understand → Practise → Revise → Improve**

[Explore the repository](https://github.com/veryVanshika801/Doubt2quest01)

---

## What is DOUBT2QUEST?

Learning can become difficult when explanations, practice questions, notes, and progress are scattered across different tools. DOUBT2QUEST brings these parts of the learning process together in a single workspace.

Students can ask questions, work through learning quests, practise with quizzes and flashcards, learn from PDF material, organise study sessions, and review their progress.

The goal is simple: make learning more structured, interactive, and easier to continue.

## Features

| Feature | What it helps students do |
| --- | --- |
| **AI Doubt Solver** | Ask questions and get learning support powered by Gemini. |
| **Learning Quests** | Turn topics into guided, goal-oriented learning activities. |
| **Quiz Arena** | Practise concepts and check understanding with quizzes. |
| **Flashcards** | Review important terms, facts, and concepts. |
| **PDF Learning** | Upload PDF material and work with its extracted text. |
| **Knowledge Map** | Explore learning topics and how concepts connect. |
| **Revision Coach** | Organise and revisit topics that need more practice. |
| **Smart Study Planner** | Plan study sessions and learning tasks. |
| **Syllabus Tracker** | Keep track of topics and learning progress. |
| **Learning Analytics** | Review activity and progress over time. |
| **Daily Quest** | Keep learning with a focused daily activity. |
| **Achievements** | Recognise milestones and completed learning goals. |
| **Confidence Check** | Reflect on confidence while learning. |
| **Learning Memory** | Support continuity across learning interactions. |

> Availability of individual AI-powered actions depends on the required server-side configuration.

## Technology Stack

**Frontend**
- HTML5
- CSS3
- Vanilla JavaScript

**Backend**
- Node.js 22.13+
- Express

**Database**
- `@libsql/client`
- Turso / libSQL for hosted persistence
- Local SQLite fallback for development

**AI and document processing**
- Google Gemini API via `@google/genai`
- `pdf-parse` for PDF text extraction
- `multer` for handling uploads

**Authentication and security**
- JSON Web Tokens (`jsonwebtoken`)
- `bcryptjs` for password hashing
- `express-rate-limit`
- CORS origin configuration

## Project Structure

```text
DOUBT2QUEST/
├── assets/             # Static assets
├── css/                # Stylesheets
├── js/                 # Frontend JavaScript
├── pages/              # Learning and dashboard pages
├── server/             # Backend routes and services
├── tests/              # Evaluation and test files
├── index.html          # Main entry page
├── login.html          # Login page
├── signup.html         # Registration page
├── server.js           # Express application entry point
├── package.json        # Dependencies and scripts
├── render.yaml         # Render deployment blueprint
└── .env.example        # Environment variable template
```

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) **22.13.0 or newer**
- npm (included with Node.js)
- A Gemini API key for AI-powered features
- A Turso database URL and auth token for hosted persistent storage

### 1. Clone the repository

```bash
git clone https://github.com/veryVanshika801/Doubt2quest01.git
cd Doubt2quest01
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create your local environment file:

```bash
cp .env.example .env
```

Open `.env` and add the required values. At minimum, configure `GEMINI_API_KEY` to use AI-powered features.

For local development, leave `TURSO_DATABASE_URL` unset to use the local SQLite fallback. For hosted deployment, configure both `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.

**Keep secrets private:** never commit your real `.env` file, API keys, database tokens, or JWT secrets.

### 4. Start the application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Available Scripts

| Command | Purpose |
| --- | --- |
| `npm install` | Install project dependencies. |
| `npm run dev` | Start the application locally. |
| `npm start` | Start the application using the production start command. |
| `npm run build` | Check JavaScript files for syntax errors. |
| `npm run lint` | Run the project's JavaScript syntax checks. |
| `npm run test:memory` | Run the persistent-memory evaluation suite. |

## Environment Variables

Configure these values in your local `.env` file or your hosting provider's environment settings.

| Variable | Purpose | Notes |
| --- | --- | --- |
| `APP_ENV` | Application environment | Use `production` for deployment. |
| `GEMINI_API_KEY` | Gemini API authentication | Required for AI features; keep it server-side. |
| `GEMINI_MODEL` | Gemini model selection | Defaults to `gemini-helium`. |
| `TURSO_DATABASE_URL` | Hosted libSQL database URL | Optional locally; configure for hosted persistence. |
| `TURSO_AUTH_TOKEN` | Turso database authentication | Required when using Turso. Treat as a secret. |
| `JWT_SECRET_KEY` | Signs authentication tokens | Required in production; use a strong secret of at least 32 characters. |
| `SQLITE_DB_PATH` | Local SQLite database location | Defaults to `data/doubt2quest.db`. |
| `UPLOADS_DIR` | Local PDF upload directory | Optional; production text-only PDF handling does not require it. |
| `CORS_ORIGINS` | Allowed browser origins | Comma-separated origins, without trailing slashes. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Authentication token lifetime | Defaults to `60`. |
| `AI_REQUEST_TIMEOUT_SECONDS` | AI request timeout | Defaults to `60`. |
| `MAX_UPLOAD_MB` | Maximum PDF upload size | Defaults to `10` MB. |
| `PORT` | Server port | Render supplies this automatically. |

Generate a strong JWT secret locally with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Do not share or commit the generated value.

## Deployment: Render + Turso

The repository includes a `render.yaml` Blueprint for deploying the Express application on Render and using Turso as the hosted database.

### 1. Set up Turso

1. Create an account at [Turso](https://turso.tech/).
2. Create a database in a region suitable for your deployment.
3. Copy its database URL.
4. Generate a database authentication token.

### 2. Deploy to Render

1. Push the repository to GitHub.
2. Open the [Render Dashboard](https://dashboard.render.com/).
3. Choose **New → Blueprint**.
4. Connect this GitHub repository and allow Render to read `render.yaml`.
5. Add the requested secret values:
   - `TURSO_DATABASE_URL`
   - `TURSO_AUTH_TOKEN`
   - `GEMINI_API_KEY`
6. Deploy the service and wait for the build to finish.

The Blueprint configures the Node runtime, build and start commands, health-check path, and generated JWT secret.

### 3. Check the deployment

Visit:

```text
https://<your-render-service>.onrender.com/api/health
```

Confirm that the health response reports a successful database connection. When using Turso, it should identify the Turso database backend.

**Hosting note:** Render's free web services may spin down after inactivity. The first request after a period of inactivity can take longer while the service wakes up.

## Security and Current Limitations

- Keep `.env`, API keys, database tokens, JWT secrets, and local database files out of version control.
- Production startup validates the JWT secret and rejects missing, weak, or placeholder values.
- Demo login is intended for non-production environments and is disabled in production.
- PDF uploads are validated and parsed by the server. In production text-only mode, extracted text is stored in the database rather than relying on temporary server disk.
- OCR for scanned or image-only PDFs is not included.
- Password-reset email delivery needs an SMTP or email-provider integration.

## Contributing

Contributions, bug reports, and ideas are welcome.

1. Fork the repository.
2. Create a branch for your change.
3. Make your changes and run the relevant checks.
4. Open a pull request with a clear explanation of what changed.

## Project

**DOUBT2QUEST** — a learning companion built to turn questions into progress.

If you find the project useful, consider giving the repository a star.
