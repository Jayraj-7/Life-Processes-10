/**
 * app.js — Main Application Orchestrator
 *
 * Entry point loaded by index.html as:
 *   <script type="module" src="app.js"></script>
 *
 * ES module imports below use paths RELATIVE TO THIS FILE (app.js),
 * which lives at the project root alongside index.html.
 *
 * Required folder structure (must match exactly):
 *
 *   /                          ← repo / server root
 *   ├── index.html
 *   ├── app.js                 ← this file
 *   ├── styles.css
 *   ├── .nojekyll              ← prevents GitHub Pages from ignoring files
 *   ├── components/
 *   │   ├── progress.js
 *   │   ├── quiz.js
 *   │   ├── conceptViewer.js
 *   │   └── chat.js
 *   └── data/
 *       └── life-processes.json
 *
 * HOW TO RUN LOCALLY (ES modules require HTTP — not file://):
 *   python3 -m http.server 8080
 *   → open http://localhost:8080
 *
 * HOW TO DEPLOY ON GITHUB PAGES:
 *   1. Push all files above to the root of your repo's main branch.
 *   2. Settings → Pages → Branch: main → Folder: / (root) → Save.
 *   3. GitHub will serve index.html at https://username.github.io/repo-name/
 */

// ─── Component imports (paths relative to app.js at project root) ─────────
// Each file exports a single named class. No build tools needed.
import { ProgressTracker } from './components/progress.js';
import { QuizEngine }       from './components/quiz.js';
import { ConceptViewer }    from './components/conceptViewer.js';
import { ChatAssistant }    from './components/chat.js';

// ─── Module-level singletons (set after data load) ─────────────────────
let chapterData = null;
let progress = null;
let quizEngine = null;
let conceptViewer = null;
let chatAssistant = null;

let currentView = 'view-dashboard';
let previousView = 'view-dashboard';
let searchDebounceTimer = null;

// ─── INIT ───────────────────────────────────────────────────────────────
// Modules are always deferred: the DOM is fully parsed before this runs.
// A top-level async IIFE is cleaner than a DOMContentLoaded listener inside
// a module — it avoids the edge case where the event already fired before
// the listener was registered (possible in some caching scenarios).
(async () => {
  try {
    await loadChapterData();
    initComponents();
    bindGlobalEvents();
    progress.updateStreak();
    showView('view-dashboard');

    // ── Remove the boot overlay now that the app has initialised ──────
    const overlay = document.getElementById('app-boot-overlay');
    if (overlay) {
      overlay.classList.add('hidden');
      // Remove from DOM after fade-out so it doesn't block interaction
      overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
    }

  } catch (err) {
    console.error('[App] Fatal init error:', err);

    // Update the boot overlay to show the error instead of replacing body
    const overlay  = document.getElementById('app-boot-overlay');
    const spinner  = overlay?.querySelector('.boot-spinner');
    const bootText = overlay?.querySelector('.boot-text');
    const errPanel = document.getElementById('boot-error');

    if (spinner)  spinner.style.display  = 'none';
    if (bootText) bootText.style.display = 'none';
    if (errPanel) {
      errPanel.style.display = 'block';
      errPanel.innerHTML = `
        <h2>⚠️ Failed to load chapter data</h2>
        <p>${err.message}</p>
        <p style="margin-top:12px">
          Make sure <code>data/life-processes.json</code> exists and the app
          is served over HTTP (not opened as a <code>file://</code> URL).
        </p>`;
    }
  }
})();

// ─── DATA LOADING ────────────────────────────────────────────────────────
async function loadChapterData() {
  // './data/life-processes.json' resolves relative to index.html's URL.
  // This works on:
  //   • Any local HTTP server (python3 -m http.server, Live Server, etc.)
  //   • GitHub Pages (repo root or /subdir/ — './' is always relative to HTML)
  //   • NOT file:// — ES modules and fetch() are blocked on file:// by browsers
  const DATA_URL = './data/life-processes.json';

  let res;
  try {
    res = await fetch(DATA_URL);
  } catch (networkErr) {
    // fetch() itself threw — likely file:// protocol or no network
    throw new Error(
      `Network error fetching ${DATA_URL}. ` +
      `If you opened index.html directly (file://), serve it over HTTP instead: ` +
      `run "python3 -m http.server 8080" in this folder and open localhost:8080.`
    );
  }

  if (!res.ok) {
    throw new Error(
      `Failed to load ${DATA_URL} — server returned ${res.status} ${res.statusText}. ` +
      `Make sure the file exists in the data/ folder.`
    );
  }

  let data;
  try {
    data = await res.json();
  } catch (parseErr) {
    throw new Error(`${DATA_URL} is not valid JSON: ${parseErr.message}`);
  }

  // Sanity-check the shape of the data
  if (!data.concepts || !data.landmarks) {
    throw new Error(
      `${DATA_URL} loaded but is missing required fields (concepts, landmarks). ` +
      `Check the JSON structure matches the expected schema.`
    );
  }

  chapterData = data;
  // Expose globally — quiz.js reads this for per-question explanations
  window.__chapterData = chapterData;
}

// ─── COMPONENT INITIALISATION ───────────────────────────────────────────
function initComponents() {
  // Progress tracker (persists to localStorage)
  progress = new ProgressTracker(chapterData.id);

  // Quiz engine (needs progress for adaptive logic)
  quizEngine = new QuizEngine(progress);
  // Expose globally so quiz option onclick handlers can call it
  window.__quizEngine = quizEngine;

  // Concept viewer (renders into #view-concept .container)
  conceptViewer = new ConceptViewer(
    document.getElementById('concept-mount'),
    chapterData,
    progress
  );

  // Chat assistant (renders into #chat-messages)
  chatAssistant = new ChatAssistant(
    document.getElementById('chat-messages'),
    chapterData
  );

  // Initial renders
  renderDashboard();
  renderConceptList();
  renderPractice('all');
  renderProgressView();
  updateTopbarTitle();
}

// ─── GLOBAL EVENT BINDINGS ───────────────────────────────────────────────
function bindGlobalEvents() {
  // Component-dispatched navigation events
  document.addEventListener('navigate', (e) => {
    const { to, conceptId } = e.detail;
    if (conceptId) openConcept(conceptId);
    else showView(to);
  });

  // Bookmark toggled → refresh dashboard stats
  document.addEventListener('bookmarkToggled', () => renderDashboard());

  // Quiz answered → refresh dashboard quick stats
  document.addEventListener('quizAnswered', () => {
    renderDashboard();
    renderProgressView();
  });

  // Search input — debounced
  const searchInput = document.getElementById('search-input');
  searchInput?.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => handleSearch(e.target.value), 200);
  });

  // Chat input: Enter key sends
  const chatInput = document.getElementById('chat-input');
  chatInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
    // Auto-grow textarea
    chatInput.style.height = 'auto';
    chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
  });

  // Filter buttons in practice
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderPractice(btn.dataset.filter);
    });
  });

  // Revision cards
  document.getElementById('btn-flashcards')?.addEventListener('click', renderFlashcards);
  document.getElementById('btn-summary')?.addEventListener('click', renderSummary);
  document.getElementById('btn-formulas')?.addEventListener('click', renderFormulas);

  // Bottom nav items
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => showView(btn.dataset.view));
  });

  // AI chat send button
  document.getElementById('btn-chat-send')?.addEventListener('click', sendChat);

  // Quick prompt chips
  document.querySelectorAll('.quick-prompt').forEach(chip => {
    chip.addEventListener('click', () => {
      const chatInput = document.getElementById('chat-input');
      if (chatInput) {
        chatInput.value = chip.dataset.prompt;
        sendChat();
      }
    });
  });
}

// ─── VIEW ROUTING ────────────────────────────────────────────────────────
const ALL_VIEWS = ['view-dashboard', 'view-learn', 'view-concept', 'view-practice', 'view-revision', 'view-chat', 'view-progress'];

// Map each view to its bottom nav button dataset.view value
const NAV_MAP = {
  'view-dashboard': 'view-dashboard',
  'view-learn': 'view-learn',
  'view-concept': 'view-learn',  // keep "Learn" active during concept
  'view-practice': 'view-practice',
  'view-revision': 'view-revision',
  'view-chat': 'view-chat',
  'view-progress': null,  // accessed from topbar icon
};

function showView(id) {
  if (!ALL_VIEWS.includes(id)) return;

  previousView = currentView;
  currentView = id;

  // Toggle view visibility
  ALL_VIEWS.forEach(v => {
    document.getElementById(v)?.classList.toggle('active', v === id);
  });

  // Update bottom nav highlight
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === NAV_MAP[id]);
  });

  // Trigger view-specific refresh
  if (id === 'view-progress') renderProgressView();
  if (id === 'view-revision') {
    // Reset revision content on re-entry so it shows card grid
    document.getElementById('revision-content').innerHTML = '';
  }
  if (id === 'view-learn') renderConceptList(); // refresh done states

  window.scrollTo(0, 0);
}

function updateTopbarTitle() {
  const el = document.getElementById('topbar-chapter');
  if (el) el.textContent = `${chapterData.subject} · ${chapterData.class}`;

  const logo = document.getElementById('topbar-subject');
  if (logo) logo.textContent = chapterData.subject?.split(' ')[0]?.toLowerCase() || 'bio';
}

// ─── DASHBOARD ───────────────────────────────────────────────────────────
function renderDashboard() {
  const doneConcepts = progress.getCompletedCount();
  const total = chapterData.concepts.length;
  const pct = Math.round((doneConcepts / total) * 100);
  const stats = progress.getSummary();

  // Hero section
  document.getElementById('dash-done-count').textContent = doneConcepts;
  document.getElementById('dash-pct').textContent = pct + '%';
  document.getElementById('dash-fill').style.width = pct + '%';

  // Quick stats row
  document.getElementById('qs-streak').textContent = stats.streak;
  document.getElementById('qs-quiz').textContent = stats.quizStats.totalCorrect;
  document.getElementById('qs-bookmarks').textContent = stats.bookmarks;
  document.getElementById('qs-accuracy').textContent = stats.quizStats.accuracy + '%';

  // Landmarks
  const ll = document.getElementById('landmark-list');
  if (!ll) return;
  ll.innerHTML = '';

  chapterData.landmarks.forEach(lm => {
    const lmProgress = progress.getLandmarkProgress(lm, chapterData.concepts);
    const card = document.createElement('div');
    card.className = `landmark-card ${lmProgress.isComplete ? 'completed' : lmProgress.completed > 0 ? 'active-lm' : ''}`;
    card.onclick = () => openLandmarkModal(lm.id);

    const badge = lmProgress.isComplete
      ? `<div class="landmark-badge badge-done">✓ Done</div>`
      : lmProgress.completed > 0
      ? `<div class="landmark-badge badge-active">${lmProgress.completed}/${lmProgress.total}</div>`
      : `<div class="landmark-badge badge-locked">Locked</div>`;

    card.innerHTML = `
      <div class="landmark-icon">${lm.icon}</div>
      <div class="landmark-info">
        <div class="landmark-name">${lm.name}</div>
        <div class="landmark-sub">
          <div class="lm-progress-bar">
            <div class="lm-progress-fill" style="width:${lmProgress.percentage}%"></div>
          </div>
          <span>${lmProgress.completed}/${lmProgress.total} concepts</span>
        </div>
      </div>
      ${badge}
    `;
    ll.appendChild(card);
  });
}

// ─── "CONTINUE LEARNING" ──────────────────────────────────────────────────
window.continueLearning = function () {
  // Find the first incomplete concept
  const next = chapterData.concepts.find(c => !progress.isConceptDone(c.id));
  openConcept(next ? next.id : chapterData.concepts[0].id);
};

// ─── CONCEPT LIST (Learn view) ────────────────────────────────────────────
function renderConceptList() {
  const container = document.getElementById('concept-list');
  if (!container) return;
  container.innerHTML = '';

  chapterData.landmarks.forEach(lm => {
    // Landmark group header
    const header = document.createElement('div');
    header.className = 'concept-group-header';
    const lmProg = progress.getLandmarkProgress(lm, chapterData.concepts);
    header.innerHTML = `
      <div class="cgh-left">
        <span class="cgh-icon">${lm.icon}</span>
        <span class="cgh-name">${lm.name}</span>
      </div>
      <span class="cgh-count">${lmProg.completed}/${lmProg.total}</span>
    `;
    container.appendChild(header);

    // Concepts in this landmark
    chapterData.concepts.filter(c => c.landmark === lm.id).forEach(c => {
      const done = progress.isConceptDone(c.id);
      const isExam = (c.tags || []).includes('exam-important');
      const item = document.createElement('div');
      item.className = `concept-list-item ${done ? 'done' : ''}`;
      item.onclick = () => openConcept(c.id);

      item.innerHTML = `
        <div class="cli-num ${done ? 'done' : ''}">${c.id}</div>
        <div class="cli-info">
          <div class="cli-name">
            ${c.title}
            ${isExam ? '<span class="exam-star">⭐</span>' : ''}
          </div>
          <div class="cli-sub">${c.subtitle.slice(0, 55)}${c.subtitle.length > 55 ? '…' : ''}</div>
        </div>
        <div class="cli-right">
          ${done ? '<span class="cli-tick">✓</span>' : `<span class="cli-time">${c.estimatedMinutes}m</span>`}
        </div>
      `;
      container.appendChild(item);
    });
  });
}

// ─── CONCEPT VIEWER ───────────────────────────────────────────────────────
function openConcept(conceptId, fromView) {
  const concept = chapterData.concepts.find(c => c.id === conceptId);
  if (!concept) return;

  if (fromView) previousView = fromView;

  // Update chat context so AI gives relevant answers
  chatAssistant.setCurrentConcept(conceptId);

  // Render concept content
  conceptViewer.render(
    concept,
    (prevId) => openConcept(prevId),
    (nextId) => openConcept(nextId),
    (doneId, nextId) => markConceptDone(doneId, nextId)
  );

  // Inject quiz AFTER concept renders (quiz-mount placeholder exists now)
  const quizMount = document.getElementById('quiz-mount');
  if (quizMount) {
    const quizEl = quizEngine.render(concept);
    if (quizEl) quizMount.appendChild(quizEl);
  }

  showView('view-concept');
}

function markConceptDone(conceptId, nextConceptId) {
  const wasNew = progress.markConceptDone(conceptId);

  if (wasNew) {
    // Check if this completed a landmark
    const concept = chapterData.concepts.find(c => c.id === conceptId);
    const lm = chapterData.landmarks.find(l => l.id === concept.landmark);
    const lmProg = progress.getLandmarkProgress(lm, chapterData.concepts);
    const landmarkJustDone = lmProg.isComplete;

    showCompletionOverlay(concept.title, lm, landmarkJustDone, nextConceptId);
  } else {
    // Already done — just navigate to next
    if (nextConceptId) openConcept(nextConceptId);
    else showView('view-dashboard');
  }

  // Swap the button in the concept footer
  conceptViewer.swapDoneToNext(nextConceptId);

  // Refresh ancillary views
  renderDashboard();
  renderProgressView();
}

// ─── COMPLETION OVERLAY ───────────────────────────────────────────────────
let _pendingNextConcept = null;

function showCompletionOverlay(conceptTitle, landmark, landmarkDone, nextConceptId) {
  _pendingNextConcept = nextConceptId;

  const overlay = document.getElementById('completion-overlay');
  const emoji = document.getElementById('comp-emoji');
  const title = document.getElementById('comp-title');
  const sub = document.getElementById('comp-sub');

  if (landmarkDone) {
    emoji.textContent = '🏆';
    title.textContent = `${landmark.icon} Landmark Complete!`;
    sub.textContent = `You've mastered "${landmark.name}"!`;
  } else {
    emoji.textContent = '🎉';
    title.textContent = 'Concept Mastered!';
    sub.textContent = `"${conceptTitle}" — keep going!`;
  }

  overlay.classList.add('show');
}

window.closeCompletion = function () {
  document.getElementById('completion-overlay').classList.remove('show');
  if (_pendingNextConcept) openConcept(_pendingNextConcept);
  else showView('view-dashboard');
  _pendingNextConcept = null;
};

// ─── LANDMARK MODAL ───────────────────────────────────────────────────────
function openLandmarkModal(lmId) {
  const lm = chapterData.landmarks.find(l => l.id === lmId);
  const lmConcepts = chapterData.concepts.filter(c => c.landmark === lmId);
  const lmProg = progress.getLandmarkProgress(lm, chapterData.concepts);

  const content = document.getElementById('lm-modal-content');
  content.innerHTML = `
    <div class="modal-title">${lm.icon} ${lm.name}</div>
    <div class="modal-sub">${lm.description}</div>
    <div class="progress-section" style="margin-bottom:20px">
      <div class="progress-label"><span>${lmProg.completed}/${lmProg.total} concepts</span><span>${lmProg.percentage}%</span></div>
      <div class="progress-bar"><div class="progress-fill" style="width:${lmProg.percentage}%"></div></div>
    </div>
    ${lmConcepts.map(c => {
      const done = progress.isConceptDone(c.id);
      const isExam = (c.tags || []).includes('exam-important');
      return `
        <div class="concept-list-item ${done ? 'done' : ''}" onclick="closeLMModal();openConceptFromModal(${c.id})">
          <div class="cli-num ${done ? 'done' : ''}">${c.id}</div>
          <div class="cli-info">
            <div class="cli-name">${c.title} ${isExam ? '⭐' : ''}</div>
            <div class="cli-sub">${c.subtitle.slice(0, 45)}…</div>
          </div>
          <div class="cli-right">${done ? '<span class="cli-tick">✓</span>' : '→'}</div>
        </div>
      `;
    }).join('')}
    <button class="btn-primary" style="width:100%;margin-top:16px" onclick="closeLMModal();startLandmark(${lmId})">
      ${lmProg.isComplete ? '🔄 Review Landmark' : '▶ Continue Landmark'}
    </button>
  `;

  document.getElementById('lm-modal').classList.add('show');
}

window.openConceptFromModal = function (id) { openConcept(id, 'view-dashboard'); };
window.startLandmark = function (lmId) {
  const lmConcepts = chapterData.concepts.filter(c => c.landmark === lmId);
  const nextIncomplete = lmConcepts.find(c => !progress.isConceptDone(c.id));
  openConcept((nextIncomplete || lmConcepts[0]).id, 'view-dashboard');
};
window.closeLMModal = function (e) {
  if (!e || e.target === document.getElementById('lm-modal')) {
    document.getElementById('lm-modal').classList.remove('show');
  }
};

// ─── SEARCH SYSTEM ────────────────────────────────────────────────────────
function handleSearch(query) {
  const resultsEl = document.getElementById('search-results');
  if (!resultsEl) return;

  if (!query.trim()) {
    resultsEl.innerHTML = '';
    resultsEl.classList.remove('active');
    return;
  }

  const q = query.toLowerCase();

  // Search concept titles, subtitles, keywords, and content body
  const matches = chapterData.concepts.filter(c => {
    return (
      c.title.toLowerCase().includes(q) ||
      c.subtitle.toLowerCase().includes(q) ||
      (c.keywords || []).some(kw => kw.toLowerCase().includes(q)) ||
      c.content.toLowerCase().includes(q)
    );
  });

  if (matches.length === 0) {
    resultsEl.innerHTML = `<div class="search-empty">No results for "<em>${query}</em>"</div>`;
    resultsEl.classList.add('active');
    return;
  }

  resultsEl.innerHTML = matches.slice(0, 6).map(c => {
    const lm = chapterData.landmarks.find(l => l.id === c.landmark);
    const done = progress.isConceptDone(c.id);
    // Extract a snippet around the matched keyword
    const snippet = _getSnippet(c.content, q);
    return `
      <div class="search-result" onclick="closeSearch();openConcept(${c.id})">
        <div class="sr-icon">${done ? '✓' : lm.icon}</div>
        <div class="sr-info">
          <div class="sr-title">${_highlight(c.title, q)}</div>
          <div class="sr-snippet">${snippet}</div>
          <div class="sr-meta">${lm.name}</div>
        </div>
      </div>
    `;
  }).join('');

  resultsEl.classList.add('active');
}

function _getSnippet(text, query) {
  const clean = text.replace(/\*\*/g, '').replace(/\*/g, '');
  const idx = clean.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return clean.slice(0, 70) + '…';
  const start = Math.max(0, idx - 30);
  const end = Math.min(clean.length, idx + query.length + 50);
  return (start > 0 ? '…' : '') + _highlight(clean.slice(start, end), query) + (end < clean.length ? '…' : '');
}

function _highlight(text, query) {
  if (!query) return text;
  const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return text.replace(regex, '<mark>$1</mark>');
}

window.closeSearch = function () {
  document.getElementById('search-input').value = '';
  const resultsEl = document.getElementById('search-results');
  if (resultsEl) { resultsEl.innerHTML = ''; resultsEl.classList.remove('active'); }
};

// ─── PRACTICE VIEW ────────────────────────────────────────────────────────
let currentPracticeFilter = 'all';

function renderPractice(filter = 'all') {
  currentPracticeFilter = filter;
  const container = document.getElementById('pq-list');
  if (!container) return;

  let questions = chapterData.practiceQuestions;

  // Apply filter
  if (filter === 'mcq') questions = questions.filter(q => q.type === 'mcq');
  else if (filter === 'short') questions = questions.filter(q => q.type === 'short');
  else if (filter === 'long') questions = questions.filter(q => q.type === 'long');
  else if (filter === 'exam') questions = questions.filter(q => q.isExamTip);
  else if (filter === 'retry') {
    // Show adaptive retry section
    container.innerHTML = '';
    const retryEl = quizEngine.renderRetryQuiz(chapterData.concepts);
    if (retryEl) container.appendChild(retryEl);
    else container.innerHTML = `<div class="empty-state"><div class="empty-icon">✅</div>No questions in your retry queue — great work!</div>`;
    return;
  }

  window.__practiceQuestions = questions; // stored for MCQ answer checking

  container.innerHTML = questions.map((q, i) => {
    const typeLabel = { mcq: 'MCQ', short: 'Short Answer', long: 'Long Answer' }[q.type] || q.type;
    const typeClass = { mcq: 'type-mcq', short: 'type-short', long: 'type-long' }[q.type] || 'type-short';

    const mcqHtml = q.type === 'mcq' ? `
      <div class="quiz-options pq-options">
        ${q.options.map((opt, oi) => `
          <button class="quiz-option" data-index="${oi}"
            onclick="checkPracticeQ(${i}, ${oi}, ${q.correct})">
            ${opt}
          </button>`).join('')}
      </div>
      <div class="quiz-feedback" id="pqfb-${i}"></div>
    ` : `
      <button class="pq-show-ans" onclick="togglePQAnswer(this, 'pqans-${i}')">Show Answer</button>
      <div class="pq-answer" id="pqans-${i}">${q.answer}</div>
    `;

    return `
      <div class="pq-card">
        <div class="pq-meta">
          <span class="pq-type ${typeClass}">${typeLabel}</span>
          <span class="pq-marks">${q.marks} mark${q.marks > 1 ? 's' : ''}</span>
          ${q.isExamTip ? '<span class="exam-badge" style="font-size:10px">⭐ Exam Tip</span>' : ''}
        </div>
        <div class="pq-question">${q.question}</div>
        ${mcqHtml}
      </div>
    `;
  }).join('');
}

window.checkPracticeQ = function (idx, selected, correct) {
  const questions = window.__practiceQuestions || [];
  const q = questions[idx];
  if (!q) return;

  const optBtns = document.querySelectorAll(`.pq-card:nth-child(${idx + 1}) .quiz-option`);
  optBtns.forEach(btn => {
    btn.disabled = true;
    const oi = parseInt(btn.dataset.index);
    if (oi === correct) btn.classList.add('correct');
    else if (oi === selected && selected !== correct) btn.classList.add('wrong');
  });

  const fb = document.getElementById(`pqfb-${idx}`);
  if (fb) {
    const isCorrect = selected === correct;
    fb.className = `quiz-feedback show ${isCorrect ? 'correct' : 'wrong'}`;
    fb.innerHTML = `<span class="fb-icon">${isCorrect ? '✓' : '✗'}</span> ${isCorrect ? 'Correct! ' : 'Incorrect. '}${q.answer}`;
  }
};

window.togglePQAnswer = function (btn, answerId) {
  const ansEl = document.getElementById(answerId);
  if (!ansEl) return;
  const showing = ansEl.classList.contains('show');
  ansEl.classList.toggle('show', !showing);
  btn.textContent = showing ? 'Show Answer' : 'Hide Answer';
};

// ─── REVISION VIEW ────────────────────────────────────────────────────────
let fcIndex = 0;

function renderFlashcards() {
  fcIndex = 0;
  _drawFlashcard();
}

function _drawFlashcard() {
  const cards = chapterData.flashcards;
  const card = cards[fcIndex];
  const el = document.getElementById('revision-content');
  el.innerHTML = `
    <h3 class="rev-section-title">Flashcards <span style="color:var(--text3);font-weight:400">${fcIndex + 1}/${cards.length}</span></h3>
    <p class="fc-hint">Tap card to reveal the answer</p>
    <div class="flashcard-container">
      <div class="flashcard" id="fc" onclick="this.classList.toggle('flipped')">
        <div class="flashcard-face flashcard-front">
          <div class="fc-label">Question</div>
          <div class="fc-q">${card.front}</div>
        </div>
        <div class="flashcard-face flashcard-back">
          <div class="fc-a">${card.back.replace(/\n/g, '<br>')}</div>
        </div>
      </div>
    </div>
    <div class="flashcard-nav">
      <button onclick="fcNav(-1)" ${fcIndex === 0 ? 'disabled' : ''}>← Prev</button>
      <button onclick="fcNav(1)" ${fcIndex === cards.length - 1 ? 'disabled' : ''}>Next →</button>
    </div>
  `;
}

window.fcNav = function (dir) {
  const max = chapterData.flashcards.length - 1;
  fcIndex = Math.max(0, Math.min(max, fcIndex + dir));
  _drawFlashcard();
};

function renderSummary() {
  const el = document.getElementById('revision-content');
  el.innerHTML = `
    <h3 class="rev-section-title">Chapter Summary</h3>
    ${chapterData.landmarks.map(lm => `
      <div class="card concept-section" style="margin-bottom:12px">
        <div class="concept-section-title">${lm.icon} ${lm.name}</div>
        <ul style="list-style:none;padding:0">
          ${chapterData.concepts.filter(c => c.landmark === lm.id).map(c => `
            <li style="padding:6px 0;border-bottom:1px solid var(--border);font-size:14px">
              <strong>${c.title}</strong> — ${c.subtitle}
            </li>`).join('')}
        </ul>
      </div>`).join('')}
  `;
}

function renderFormulas() {
  const formulas = [
    { label: 'Photosynthesis', text: '6CO₂ + 12H₂O → C₆H₁₂O₆ + 6O₂ + 6H₂O\n(Chlorophyll + Sunlight)' },
    { label: 'Aerobic Respiration', text: 'C₆H₁₂O₆ + 6O₂ → 6CO₂ + 6H₂O + 36–38 ATP' },
    { label: 'Anaerobic — Yeast', text: 'Glucose → Ethanol + CO₂ + 2 ATP' },
    { label: 'Anaerobic — Muscles', text: 'Glucose → Lactic Acid + 2 ATP' },
    { label: 'Glycolysis (Cytoplasm)', text: 'Glucose (6C) → 2 Pyruvate (3C) + 2 ATP + NADH' },
    { label: 'Normal Blood Pressure', text: '120/80 mm Hg (Systolic/Diastolic)' },
    { label: 'Kidney Daily Filtration', text: '~180 L filtered → only 1–2 L excreted as urine' },
  ];

  const el = document.getElementById('revision-content');
  el.innerHTML = `
    <h3 class="rev-section-title">Key Reactions & Formulas</h3>
    ${formulas.map(f => `
      <div class="box-formula">
        <div class="box-label">🧪 ${f.label}</div>
        <div class="box-text">${f.text.replace(/\n/g, '<br>')}</div>
      </div>`).join('')}
  `;
}

// ─── PROGRESS VIEW ────────────────────────────────────────────────────────
function renderProgressView() {
  const total = chapterData.concepts.length;
  const done = progress.getCompletedCount();
  const pct = Math.round((done / total) * 100);
  const quizStats = progress.getQuizStats();

  // Circular progress ring
  const r = 42;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (pct / 100) * circumference;
  const fill = document.getElementById('circle-fill');
  if (fill) fill.style.strokeDashoffset = offset;
  const circLabel = document.getElementById('circle-pct');
  if (circLabel) circLabel.textContent = pct + '%';

  // Summary text
  const summaryMessages = [
    [0, 'Just getting started! 🚀'],
    [25, 'Building momentum! 💪'],
    [50, 'Halfway there! 🔥'],
    [75, 'Almost done! ⚡'],
    [100, 'Chapter Mastered! 🎓'],
  ];
  const msg = summaryMessages.reduce((acc, [threshold, text]) => pct >= threshold ? text : acc, summaryMessages[0][1]);
  const progSummary = document.getElementById('prog-summary');
  if (progSummary) progSummary.textContent = msg;

  // Quiz stats
  document.getElementById('prog-quiz-correct').textContent = quizStats.totalCorrect;
  document.getElementById('prog-quiz-accuracy').textContent = quizStats.accuracy + '%';
  document.getElementById('prog-retry-count').textContent = progress.getRetryQueue().length;

  // Landmark milestone bars
  const ml = document.getElementById('milestone-list');
  if (!ml) return;
  ml.innerHTML = '';
  chapterData.landmarks.forEach(lm => {
    const lmProg = progress.getLandmarkProgress(lm, chapterData.concepts);
    const item = document.createElement('div');
    item.className = 'milestone-item';
    item.innerHTML = `
      <div class="milestone-icon">${lm.icon}</div>
      <div class="milestone-info">
        <div class="milestone-name">${lm.name}</div>
        <div class="milestone-bar"><div class="milestone-bar-fill" style="width:${lmProg.percentage}%"></div></div>
      </div>
      <div class="milestone-pct">${lmProg.completed}/${lmProg.total}</div>
    `;
    ml.appendChild(item);
  });
}

// ─── AI CHAT ─────────────────────────────────────────────────────────────
window.sendChat = function () {
  const input = document.getElementById('chat-input');
  const msg = input?.value.trim();
  if (!msg) return;
  input.value = '';
  input.style.height = 'auto';
  chatAssistant.ask(msg);
};

window.sendQuickPrompt = function (text) {
  const input = document.getElementById('chat-input');
  if (input) input.value = text;
  window.sendChat();
};

// ─── EXPORT for HTML inline onclick compatibility ─────────────────────────
window.showView = showView;
window.openConcept = openConcept;
window.openLandmarkModal = openLandmarkModal;
window.renderFlashcards = renderFlashcards;
window.renderSummary = renderSummary;
window.renderFormulas = renderFormulas;
