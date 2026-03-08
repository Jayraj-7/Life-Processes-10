/**
 * progress.js — Progress Tracker Component
 *
 * Manages all student progress state: completed concepts, quiz scores,
 * bookmarks, streaks, and overall chapter completion.
 * Uses localStorage for persistence across sessions.
 */

export class ProgressTracker {
  constructor(chapterId) {
    this.chapterId = chapterId;
    this.storageKey = `learn_progress_${chapterId}`;
    this.state = this._loadState();
  }

  // ─── Private: Load from localStorage ───────────────────────────────
  _loadState() {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('[Progress] Could not load saved state:', e);
    }
    // Default fresh state
    return {
      completedConcepts: [],       // array of concept IDs
      quizResults: {},             // { quizId: { answer, correct, attempts } }
      incorrectQueue: [],          // IDs of incorrectly-answered questions for adaptive repeat
      bookmarks: [],               // array of concept IDs
      streak: 1,
      lastVisit: null,
      quizzesCompleted: 0,
      totalScore: 0,
      totalPossible: 0,
    };
  }

  // ─── Private: Persist to localStorage ──────────────────────────────
  _save() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch (e) {
      console.warn('[Progress] Could not save state:', e);
    }
  }

  // ─── Streak Tracking ───────────────────────────────────────────────
  /**
   * Call once on app load. Increments streak if user visited yesterday,
   * resets to 1 if they skipped a day, preserves if same day.
   */
  updateStreak() {
    const today = new Date().toDateString();
    const last = this.state.lastVisit;

    if (last !== today) {
      const yesterday = new Date(Date.now() - 86_400_000).toDateString();
      if (last === yesterday) {
        this.state.streak = (this.state.streak || 1) + 1;
      } else if (!last) {
        this.state.streak = 1;
      } else {
        // Missed a day — reset streak
        this.state.streak = 1;
      }
      this.state.lastVisit = today;
      this._save();
    }

    return this.state.streak;
  }

  // ─── Concept Completion ─────────────────────────────────────────────
  markConceptDone(conceptId) {
    if (!this.state.completedConcepts.includes(conceptId)) {
      this.state.completedConcepts.push(conceptId);
      this._save();
      return true; // was newly completed
    }
    return false; // already completed
  }

  isConceptDone(conceptId) {
    return this.state.completedConcepts.includes(conceptId);
  }

  getCompletedCount() {
    return this.state.completedConcepts.length;
  }

  // ─── Quiz Results ───────────────────────────────────────────────────
  /**
   * Record a quiz answer. Tracks correctness, attempt count.
   * Adds incorrect questions to the adaptive repeat queue.
   */
  recordQuizAnswer(quizId, selectedIndex, correctIndex, conceptId) {
    const isCorrect = selectedIndex === correctIndex;

    const existing = this.state.quizResults[quizId] || { attempts: 0, correct: false };
    const wasAlreadyCorrect = existing.correct;

    this.state.quizResults[quizId] = {
      answer: selectedIndex,
      correct: isCorrect,
      attempts: existing.attempts + 1,
      conceptId,
    };

    // Adaptive queue: add to retry queue if wrong, remove if now correct
    if (!isCorrect) {
      if (!this.state.incorrectQueue.includes(quizId)) {
        this.state.incorrectQueue.push(quizId);
      }
    } else {
      this.state.incorrectQueue = this.state.incorrectQueue.filter(id => id !== quizId);
    }

    // Track aggregate score (only count first correct attempt for fairness)
    if (isCorrect && !wasAlreadyCorrect) {
      this.state.totalScore += 1;
      this.state.quizzesCompleted += 1;
    } else if (!existing.correct) {
      this.state.totalPossible += 0; // penalty-free scoring — only reward correct
    }

    this._save();
    return isCorrect;
  }

  getQuizResult(quizId) {
    return this.state.quizResults[quizId] || null;
  }

  /**
   * Returns the adaptive repeat queue — questions answered incorrectly
   * that should be shown again in Practice or Review mode.
   */
  getRetryQueue() {
    return [...this.state.incorrectQueue];
  }

  getQuizStats() {
    const totalAnswered = Object.keys(this.state.quizResults).length;
    const totalCorrect = Object.values(this.state.quizResults).filter(r => r.correct).length;
    return { totalAnswered, totalCorrect, accuracy: totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0 };
  }

  // ─── Bookmarks ─────────────────────────────────────────────────────
  toggleBookmark(conceptId) {
    const idx = this.state.bookmarks.indexOf(conceptId);
    if (idx === -1) {
      this.state.bookmarks.push(conceptId);
      this._save();
      return true; // added
    } else {
      this.state.bookmarks.splice(idx, 1);
      this._save();
      return false; // removed
    }
  }

  isBookmarked(conceptId) {
    return this.state.bookmarks.includes(conceptId);
  }

  getBookmarks() {
    return [...this.state.bookmarks];
  }

  // ─── Summary Stats ──────────────────────────────────────────────────
  getSummary() {
    return {
      completedConcepts: this.state.completedConcepts.length,
      bookmarks: this.state.bookmarks.length,
      streak: this.state.streak,
      quizStats: this.getQuizStats(),
      retryQueueLength: this.state.incorrectQueue.length,
    };
  }

  // ─── Per-Landmark Progress ──────────────────────────────────────────
  getLandmarkProgress(landmark, allConcepts) {
    const landmarkConcepts = allConcepts.filter(c => c.landmark === landmark.id);
    const done = landmarkConcepts.filter(c => this.isConceptDone(c.id));
    return {
      total: landmarkConcepts.length,
      completed: done.length,
      percentage: landmarkConcepts.length > 0
        ? Math.round((done.length / landmarkConcepts.length) * 100)
        : 0,
      isComplete: done.length === landmarkConcepts.length,
    };
  }

  // ─── Reset (for testing / user request) ────────────────────────────
  reset() {
    localStorage.removeItem(this.storageKey);
    this.state = this._loadState();
  }
}
