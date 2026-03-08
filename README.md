# Life Processes — Class 10 Biology Learning Platform

An interactive learning web app covering the Class 10 Biology chapter on Life Processes.
Built with pure HTML, CSS, and ES modules — no build tools, no frameworks, no dependencies.

---

## Project Structure

```
/                          ← repo root (must be served over HTTP)
├── index.html             ← app shell + all views
├── app.js                 ← main orchestrator (ES module entry point)
├── styles.css             ← design system + all component styles
├── .nojekyll              ← tells GitHub Pages to skip Jekyll processing
├── README.md              ← this file
│
├── components/            ← ES module components (imported by app.js)
│   ├── progress.js        ← ProgressTracker: localStorage persistence
│   ├── quiz.js            ← QuizEngine: adaptive quiz + retry queue
│   ├── conceptViewer.js   ← ConceptViewer: renders concept learning pages
│   └── chat.js            ← ChatAssistant: AI tutor (live API or local fallback)
│
└── data/
    └── life-processes.json  ← all chapter content (concepts, quizzes, flashcards)
```

---

## How to Run Locally

> ⚠️ **You cannot open `index.html` by double-clicking it.**  
> ES modules and `fetch()` are blocked on the `file://` protocol by all browsers.  
> You must serve the project over HTTP.

### Option 1 — Python (no install needed)
```bash
cd path/to/learnplatform
python3 -m http.server 8080
```
Then open **http://localhost:8080** in your browser.

### Option 2 — Node.js
```bash
npx serve .
```

### Option 3 — VS Code Live Server extension
Right-click `index.html` → **Open with Live Server**.

---

## Deploy to GitHub Pages

1. **Push all files** to the root of your GitHub repository's `main` branch.
   The folder structure must be exactly as shown above.

2. In your repo: **Settings → Pages → Branch: `main` → Folder: `/ (root)` → Save**.

3. GitHub Pages will build and serve the site at:
   ```
   https://YOUR-USERNAME.github.io/YOUR-REPO-NAME/
   ```
   All `./` paths in `app.js` resolve correctly relative to `index.html`.

---

## Enable Live AI Tutor

The AI chat works in two modes:

| Mode | Behaviour |
|------|-----------|
| **Local fallback** (default) | Pattern-matching responses for 7 biology topics. Works offline, no key needed. |
| **Live AI** (Claude API) | Real answers from Claude, context-aware per concept you're studying. |

To enable live AI:

1. Get an API key from [console.anthropic.com](https://console.anthropic.com/).
2. Open `components/chat.js`.
3. Find this line near the top of `_callAPI()`:
   ```js
   const API_KEY = ''; // leave empty to use local fallback mode
   ```
4. Replace the empty string with your key:
   ```js
   const API_KEY = 'sk-ant-api03-...your-key...';
   ```

> ⚠️ **Never commit a real API key to a public GitHub repository.**  
> For production deployments, use a backend proxy or server-side environment variable.

---

## Adding a New Chapter

1. Create a new JSON file in `data/` following the same schema as `life-processes.json`.
2. In `app.js`, change the `DATA_URL` constant in `loadChapterData()`:
   ```js
   const DATA_URL = './data/your-new-chapter.json';
   ```
3. That's it — all components read from `chapterData` and adapt automatically.

---

## Technical Notes

- **No build tools** — plain `<script type="module">` handles imports natively.
- **ES modules require HTTP** — `type="module"` scripts are blocked on `file://`.
- **Progress persists** via `localStorage` — clearing browser data resets progress.
- **Fallback AI** triggers automatically if the API returns any error (401, network, CORS).
- **`.nojekyll`** prevents GitHub Pages from ignoring files or running Jekyll transforms.
