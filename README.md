# DOUBT2QUEST

### Turn every doubt into a learning journey.

**DOUBT2QUEST** is an AI-powered learning platform that helps students understand difficult topics, practise what they learn, revise important concepts, and track their progress — all in one place.

<p align="center">
  <a href="https://doubt2quest01.vercel.app/index.html">Live Demo</a> |
  <a href="https://github.com/veryVanshika801/Doubt2quest01">GitHub Repository</a>
</p>

**Ask → Understand → Practise → Revise → Improve**

---

## What is DOUBT2QUEST?

Students often use different apps for solving doubts, making notes, practising questions, and tracking their studies.

DOUBT2QUEST brings these learning activities together in one platform.

Students can ask AI to explain a topic, follow guided learning quests, test themselves with quizzes, revise using flashcards, study from PDFs, organise study sessions, and monitor their learning progress.

The aim is to make studying more organised, interactive, and easier to continue every day.

## Features

| Feature | What it does |
|---|---|
| **AI Doubt Solver** | Ask questions and get AI-generated explanations. |
| **Learning Quests** | Learn topics through guided tasks and activities. |
| **Quiz Arena** | Test your understanding with quizzes. |
| **Flashcards** | Revise important concepts using question-and-answer cards. |
| **PDF Learning** | Upload PDFs and learn from their extracted text. |
| **Knowledge Map** | Explore topics and connected concepts. |
| **Revision Coach** | Revisit topics that need more practice. |
| **Smart Study Planner** | Organise study sessions and learning tasks. |
| **Syllabus Tracker** | Track completed topics in your syllabus. |
| **Learning Analytics** | View your learning activity and progress. |
| **Daily Quest** | Complete a focused learning activity every day. |
| **Achievements** | Track milestones and completed goals. |
| **Confidence Check** | Reflect on your confidence while learning. |
| **Learning Memory** | Support continuity across learning interactions. |
| **Code Playground** | Practise coding and work on programming problems. |
| **Explain Differently** | Explore alternative explanations of difficult concepts. |

*Some AI-powered features require server-side API configuration.*

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Backend | Node.js, Express.js |
| Database | Turso, libSQL, SQLite |
| AI Integration | Google Gemini API |
| PDF Processing | pdf-parse |
| File Uploads | multer |
| Authentication | JSON Web Tokens (JWT), bcryptjs |
| Security | express-rate-limit, CORS |
| Deployment | Vercel, Render, Turso |

## Project Structure

```text
DOUBT2QUEST/
├── assets/          # Images and other assets
├── css/             # Stylesheets
├── js/              # Frontend JavaScript
├── pages/           # Application pages
├── server/          # Backend routes and services
├── tests/           # Evaluation and test files
├── index.html       # Main entry page
├── login.html       # Login page
├── signup.html      # Registration page
├── server.js        # Backend entry point
├── package.json     # Project dependencies
├── render.yaml      # Render deployment configuration
└── .env.example     # Environment variable template
```

## Getting Started

### Prerequisites

- Node.js 22.13.0 or newer
- npm
- Gemini API key for AI-powered features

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

Create a local `.env` file:

```bash
cp .env.example .env
```

Open `.env` and add your required configuration.

At minimum, configure `GEMINI_API_KEY` to enable AI-powered features.

For local development, the application can use SQLite. For hosted database storage, configure both `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.

**Important:** Never upload your actual `.env` file, API keys, database tokens, or JWT secrets to GitHub.

### 4. Start the application

```bash
npm run dev
```

Open the application in your browser:

```text
http://localhost:3000
```

## Available Commands

| Command | Purpose |
|---|---|
| `npm install` | Install project dependencies. |
| `npm run dev` | Start the development server. |
| `npm start` | Start the application using the production command. |
| `npm run build` | Check JavaScript files for syntax errors. |
| `npm run lint` | Run JavaScript syntax checks. |
| `npm run test:memory` | Run the memory evaluation tests. |

## Environment Variables

Configure these values in your local `.env` file or your hosting provider's environment settings.

| Variable | Purpose |
|---|---|
| `APP_ENV` | Application environment. |
| `GEMINI_API_KEY` | Gemini API authentication. |
| `GEMINI_MODEL` | Gemini model selection. |
| `TURSO_DATABASE_URL` | Hosted database URL. |
| `TURSO_AUTH_TOKEN` | Database authentication token. |
| `JWT_SECRET_KEY` | Signs authentication tokens. |
| `SQLITE_DB_PATH` | Local SQLite database location. |
| `UPLOADS_DIR` | PDF upload directory. |
| `CORS_ORIGINS` | Allowed frontend origins. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Authentication token lifetime. |
| `AI_REQUEST_TIMEOUT_SECONDS` | AI request timeout. |
| `MAX_UPLOAD_MB` | Maximum PDF upload size. |
| `PORT` | Application server port. |

See `.env.example` for the complete configuration.

Generate a strong JWT secret locally using:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Keep the generated value private.

## Deployment

DOUBT2QUEST uses separate services for its frontend, backend, and hosted database.

- **Vercel:** Frontend deployment.
- **Render:** Backend application hosting.
- **Turso:** Hosted database and persistent storage.

### Frontend Deployment

1. Push the project repository to GitHub.
2. Import the repository into Vercel.
3. Configure the required project settings.
4. Deploy the frontend.
5. Open the generated Vercel URL to access the application.

### Backend Deployment

1. Connect the GitHub repository to Render.
2. Configure the required environment variables.
3. Deploy the Node.js application.
4. Wait for the deployment to finish.
5. Check the backend health endpoint.

Backend health endpoint:

```text
https://doubt2quest-8hk0.onrender.com/api/health
```

### Database Setup

Turso provides hosted database storage using libSQL.

Configure the following environment variables on the backend:

- `TURSO_DATABASE_URL`
- `TURSO_AUTH_TOKEN`

For local development, SQLite can be used as a fallback.

## Security and Current Limitations

- Environment files, API keys, database tokens, and JWT secrets should never be committed to version control.
- Production startup validates the JWT secret.
- Demo login is disabled in production.
- PDF uploads are validated and processed on the server.
- Scanned or image-only PDF OCR is not included.
- Password-reset email delivery requires an email-provider integration.
- AI features depend on valid API configuration and service availability.
- Render's free services may take some time to wake up after inactivity.

## Contributing

Contributions, suggestions, and bug reports are welcome.

1. Fork this repository.
2. Create a new branch for your changes.
3. Make your changes and test them.
4. Submit a pull request with a clear explanation.

## Project

**DOUBT2QUEST** is built around one simple idea: learning should be more than just finding answers.

It should help students understand, practise, revise, and improve continuously.

**Every doubt deserves a quest.**

If you find this project useful, consider giving the repository a star.
