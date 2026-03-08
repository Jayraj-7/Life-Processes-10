/**
 * quiz.js — Adaptive Quiz Engine
 *
 * Renders quiz questions for a concept and handles answer evaluation.
 * Integrates with ProgressTracker for adaptive repetition:
 * wrongly answered questions are queued for later review.
 *
 * Supports three difficulty levels (1=easy, 2=medium, 3=hard) and
 * adjusts visual cues accordingly.
 */

export class QuizEngine {
  /**
   * @param {ProgressTracker} progressTracker - the shared progress instance
   */
  constructor(progressTracker) {
    this.progress = progressTracker;
  }

  // ─── Difficulty Label ───────────────────────────────────────────────
  _difficultyLabel(level) {
    return ['', 'Easy', 'Medium', 'Hard'][level] || 'Medium';
  }

  _difficultyColor(level) {
    return ['', 'var(--accent)', 'var(--yellow)', 'var(--red)'][level] || 'var(--yellow)';
  }

  // ─── Render all quiz questions for a concept ─────────────────────────
  /**
   * Builds and returns a container element with all quiz questions.
   * Automatically restores previously-answered state from progress tracker.
   *
   * @param {Object} concept - the concept object with quiz array
   * @returns {HTMLElement}
   */
  render(concept) {
    if (!concept.quiz || concept.quiz.length === 0) return null;

    const section = document.createElement('div');
    section.className = 'quiz-section card';
    section.innerHTML = `
      <div class="quiz-header">
        <span class="quiz-icon">🧠</span>
        <span class="quiz-title">Quick Check</span>
        <span class="quiz-count">${concept.quiz.length} question${concept.quiz.length > 1 ? 's' : ''}</span>
      </div>
    `;

    concept.quiz.forEach((q, idx) => {
      const qEl = this._renderQuestion(concept.id, q, idx);
      section.appendChild(qEl);
    });

    return section;
  }

  // ─── Render a single question ─────────────────────────────────────
  _renderQuestion(conceptId, q, idx) {
    const savedResult = this.progress.getQuizResult(q.id);
    const isAnswered = !!savedResult;

    const wrapper = document.createElement('div');
    wrapper.className = 'quiz-q' + (isAnswered ? ' answered' : '');
    wrapper.id = `qq-${q.id}`;
    wrapper.dataset.qid = q.id;

    // Difficulty badge
    const diffBadge = q.difficulty
      ? `<span class="q-difficulty" style="color:${this._difficultyColor(q.difficulty)}">${this._difficultyLabel(q.difficulty)}</span>`
      : '';

    wrapper.innerHTML = `
      <div class="quiz-q-meta">${diffBadge}</div>
      <div class="quiz-q-text">${idx + 1}. ${q.question}</div>
      <div class="quiz-options" id="opts-${q.id}">
        ${q.options.map((opt, oi) => `
          <button
            class="quiz-option"
            data-index="${oi}"
            onclick="window.__quizEngine.handleAnswer('${q.id}', ${oi}, ${q.correct}, ${conceptId})"
          >${opt}</button>
        `).join('')}
      </div>
      <div class="quiz-feedback" id="fb-${q.id}"></div>
    `;

    // If already answered, restore the visual state immediately
    if (isAnswered) {
      // Use requestAnimationFrame to ensure DOM is ready
      requestAnimationFrame(() => {
        this._applyAnswerState(q.id, savedResult.answer, q.correct, q.explanation, true);
      });
    }

    return wrapper;
  }

  // ─── Handle Answer Submission ──────────────────────────────────────
  /**
   * Called when a student clicks an option. Records the answer, updates
   * the UI with correct/wrong highlighting, and shows the explanation.
   */
  handleAnswer(qid, selectedIndex, correctIndex, conceptId) {
    // Find the quiz question data (search all concepts)
    const explanation = this._getExplanation(qid);

    // Record in progress tracker (adaptive logic happens inside)
    const isCorrect = this.progress.recordQuizAnswer(qid, selectedIndex, correctIndex, conceptId);

    // Update UI
    this._applyAnswerState(qid, selectedIndex, correctIndex, explanation, false);

    // Emit event so app.js can update stats display
    document.dispatchEvent(new CustomEvent('quizAnswered', {
      detail: { qid, isCorrect, conceptId }
    }));
  }

  // ─── Apply visual answer state ──────────────────────────────────────
  _applyAnswerState(qid, selectedIndex, correctIndex, explanation, isRestoring) {
    const optContainer = document.getElementById(`opts-${qid}`);
    const fb = document.getElementById(`fb-${qid}`);
    const wrapper = document.getElementById(`qq-${qid}`);

    if (!optContainer || !fb) return;

    const isCorrect = selectedIndex === correctIndex;

    // Disable all buttons
    optContainer.querySelectorAll('.quiz-option').forEach((btn, i) => {
      btn.disabled = true;
      btn.classList.remove('correct', 'wrong', 'missed');

      if (i === correctIndex) {
        btn.classList.add('correct'); // always highlight the right answer
      }
      if (i === selectedIndex && !isCorrect) {
        btn.classList.add('wrong'); // highlight wrong choice in red
      }
    });

    // Show feedback explanation
    fb.className = `quiz-feedback show ${isCorrect ? 'correct' : 'wrong'}`;
    fb.innerHTML = `
      <span class="fb-icon">${isCorrect ? '✓' : '✗'}</span>
      <span>${isCorrect ? 'Correct! ' : 'Incorrect. '}${explanation || ''}</span>
    `;

    if (wrapper) wrapper.classList.add('answered');

    // Animate the feedback in (skip animation when restoring old state)
    if (!isRestoring) {
      fb.style.animation = 'none';
      requestAnimationFrame(() => {
        fb.style.animation = '';
        fb.classList.add('animate-in');
      });
    }
  }

  // ─── Helper: find explanation from loaded chapter data ─────────────
  _getExplanation(qid) {
    // Explanation is stored in window.__chapterData set by app.js
    const data = window.__chapterData;
    if (!data) return '';
    for (const concept of data.concepts) {
      const q = concept.quiz?.find(q => q.id === qid);
      if (q) return q.explanation;
    }
    return '';
  }

  // ─── Build a focused Retry Quiz from the adaptive queue ─────────────
  /**
   * Creates a standalone quiz section from the retry queue.
   * This is used in the Practice view to serve only incorrectly-answered Qs.
   *
   * @param {Array} allConcepts - full concept list to look up questions
   * @returns {HTMLElement|null}
   */
  renderRetryQuiz(allConcepts) {
    const retryIds = this.progress.getRetryQueue();
    if (retryIds.length === 0) return null;

    const retryQuestions = [];
    for (const concept of allConcepts) {
      for (const q of (concept.quiz || [])) {
        if (retryIds.includes(q.id)) {
          retryQuestions.push({ ...q, conceptId: concept.id });
        }
      }
    }

    if (retryQuestions.length === 0) return null;

    const section = document.createElement('div');
    section.className = 'quiz-section card retry-quiz';
    section.innerHTML = `
      <div class="quiz-header">
        <span class="quiz-icon">🔁</span>
        <span class="quiz-title">Adaptive Review</span>
        <span class="quiz-count" style="color:var(--red)">${retryQuestions.length} to retry</span>
      </div>
      <p style="font-size:13px;color:var(--text3);margin-bottom:16px;">These are questions you got wrong before. Try them again!</p>
    `;

    retryQuestions.forEach((q, idx) => {
      const qEl = this._renderQuestion(q.conceptId, q, idx);
      section.appendChild(qEl);
    });

    return section;
  }
}
