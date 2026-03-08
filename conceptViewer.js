/**
 * conceptViewer.js — Concept Viewer Component
 *
 * Responsible for rendering a single concept's full learning page:
 * - Header with metadata
 * - Formatted main content (with markdown-lite parsing)
 * - Highlight boxes (important / tip / formula / example)
 * - Optional diagram image
 * - Navigation footer (prev / next / mark done)
 *
 * It does NOT manage quizzes (handled by QuizEngine) or
 * progress (handled by ProgressTracker) — it receives what it needs.
 */

export class ConceptViewer {
  /**
   * @param {HTMLElement} container - DOM element to render into
   * @param {Object} chapterData - full loaded chapter JSON
   * @param {ProgressTracker} progress - shared progress instance
   */
  constructor(container, chapterData, progress) {
    this.container = container;
    this.data = chapterData;
    this.progress = progress;
  }

  // ─── Find prev / next concept ─────────────────────────────────────
  _adjacentConcepts(conceptId) {
    const idx = this.data.concepts.findIndex(c => c.id === conceptId);
    return {
      prev: idx > 0 ? this.data.concepts[idx - 1] : null,
      next: idx < this.data.concepts.length - 1 ? this.data.concepts[idx + 1] : null,
      index: idx,
    };
  }

  // ─── Get landmark info for a concept ─────────────────────────────
  _getLandmark(landmarkId) {
    return this.data.landmarks.find(l => l.id === landmarkId);
  }

  // ─── Markdown-lite: bold, newlines, bullet lists ───────────────────
  _formatContent(text) {
    return text
      // Bold: **text** → <strong>text</strong>
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      // Italic: *text* → <em>text</em>
      .replace(/(?<!\*)\*(?!\*)(.*?)(?<!\*)\*(?!\*)/g, '<em>$1</em>')
      // Newline bullet lists: lines starting with "- " or "* "
      .replace(/^[-*] (.+)/gm, '<li>$1</li>')
      // Wrap consecutive <li> in a <ul>
      .replace(/(<li>.*<\/li>)/gs, '<ul>$1</ul>')
      // Numbered lists: "1. " at start of line
      .replace(/^\d+\. (.+)/gm, '<li>$1</li>')
      // Double newlines → paragraph breaks
      .split('\n\n').map(para => {
        para = para.trim();
        if (!para) return '';
        // If it's already a list block, don't wrap in <p>
        if (para.startsWith('<ul>') || para.startsWith('<li>')) return para;
        return `<p>${para.replace(/\n/g, '<br>')}</p>`;
      }).join('');
  }

  // ─── Render a highlight box ────────────────────────────────────────
  _renderHighlight(h) {
    const typeClass = {
      important: 'box-important',
      tip: 'box-tip',
      formula: 'box-formula',
      example: 'box-example',
    }[h.type] || 'box-tip';

    const iconMap = {
      important: '⚠️',
      tip: '💡',
      formula: '🧪',
      example: '📌',
    };

    return `
      <div class="${typeClass}">
        <div class="box-label">${iconMap[h.type] || '•'} ${h.label}</div>
        <div class="box-text">${h.text.replace(/\n/g, '<br>')}</div>
      </div>
    `;
  }

  // ─── Render difficulty badge ───────────────────────────────────────
  _difficultyBadge(level) {
    const labels = ['', 'Foundational', 'Standard', 'Advanced'];
    const colors = ['', 'var(--accent)', 'var(--yellow)', 'var(--red)'];
    if (!level) return '';
    return `<span class="concept-difficulty" style="color:${colors[level]}">● ${labels[level]}</span>`;
  }

  // ─── Main render method ────────────────────────────────────────────
  /**
   * Renders the full concept page into `this.container`.
   * The QuizEngine renders separately and is injected after this call.
   *
   * @param {Object} concept - the concept to display
   * @param {Function} onPrev - callback for previous button
   * @param {Function} onNext - callback for next button
   * @param {Function} onMarkDone - callback for "Mark Complete" button
   */
  render(concept, onPrev, onNext, onMarkDone) {
    const lm = this._getLandmark(concept.landmark);
    const { prev, next, index } = this._adjacentConcepts(concept.id);
    const isDone = this.progress.isConceptDone(concept.id);
    const isBookmarked = this.progress.isBookmarked(concept.id);
    const total = this.data.concepts.length;

    // Tags HTML
    const tagsHtml = (concept.tags || [])
      .filter(t => t !== 'exam-important') // rendered separately as badge
      .map(t => `<span class="concept-tag-pill">${t}</span>`)
      .join('');

    const isExamImportant = (concept.tags || []).includes('exam-important');

    // Highlight boxes HTML
    const highlightsHtml = (concept.highlights || [])
      .map(h => this._renderHighlight(h))
      .join('');

    // Diagram section
    const diagramHtml = concept.diagram
      ? `<div class="concept-diagram-wrap">
           <img src="${concept.diagram}" alt="${concept.title} diagram" class="concept-diagram"
                onerror="this.parentElement.style.display='none'">
           <div class="diagram-label">📊 Diagram: ${concept.title}</div>
         </div>`
      : '';

    this.container.innerHTML = `
      <!-- Navigation bar -->
      <div class="concept-nav">
        <button class="back-btn" id="btn-back" title="Back">←</button>
        <div class="concept-nav-info">
          <div class="concept-nav-title">${concept.title}</div>
          <div class="concept-nav-lm">${lm.icon} ${lm.name}</div>
        </div>
        <div class="concept-progress-mini">${index + 1} / ${total}</div>
      </div>

      <!-- Progress bar strip -->
      <div class="concept-progress-strip">
        <div class="concept-progress-fill" style="width:${((index + 1) / total) * 100}%"></div>
      </div>

      <!-- Header card -->
      <div class="concept-header card">
        <div class="concept-header-meta">
          ${isExamImportant ? '<span class="exam-badge">⭐ High Exam Weightage</span>' : ''}
          ${this._difficultyBadge(concept.difficulty)}
          <span class="concept-time">⏱ ~${concept.estimatedMinutes} min</span>
        </div>
        <h2 class="concept-title">${concept.title}</h2>
        <p class="concept-subtitle">${concept.subtitle}</p>
        ${tagsHtml ? `<div class="concept-tags">${tagsHtml}</div>` : ''}
        <button class="bookmark-btn ${isBookmarked ? 'active' : ''}" id="btn-bookmark" title="Bookmark">
          ${isBookmarked ? '🔖' : '🔖'}
          <span>${isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
        </button>
      </div>

      <!-- Main content -->
      <div class="concept-section card">
        <div class="concept-section-title">EXPLANATION</div>
        <div class="concept-body">
          ${this._formatContent(concept.content)}
        </div>
        ${highlightsHtml}
      </div>

      <!-- Diagram (if present) -->
      ${diagramHtml}

      <!-- Quiz placeholder — QuizEngine injects here -->
      <div id="quiz-mount"></div>

      <!-- Footer navigation -->
      <div class="concept-footer">
        <button class="btn-secondary" id="btn-prev" ${!prev ? 'disabled' : ''}>
          ← ${prev ? prev.title.slice(0, 20) + (prev.title.length > 20 ? '…' : '') : 'Start'}
        </button>
        ${isDone
          ? `<button class="btn-secondary" id="btn-next" ${!next ? 'disabled' : ''}>
               ${next ? 'Next →' : '🎉 Chapter Done'}
             </button>`
          : `<button class="btn-primary" id="btn-done">Mark Complete ✓</button>`
        }
      </div>
    `;

    // Attach event listeners after render
    this.container.querySelector('#btn-back')?.addEventListener('click', () => {
      document.dispatchEvent(new CustomEvent('navigate', { detail: { to: 'view-learn' } }));
    });

    this.container.querySelector('#btn-prev')?.addEventListener('click', () => {
      if (prev) onPrev(prev.id);
    });

    const nextBtn = this.container.querySelector('#btn-next');
    nextBtn?.addEventListener('click', () => {
      if (next) onNext(next.id);
    });

    this.container.querySelector('#btn-done')?.addEventListener('click', () => {
      onMarkDone(concept.id, next?.id || null);
    });

    this.container.querySelector('#btn-bookmark')?.addEventListener('click', (e) => {
      const added = this.progress.toggleBookmark(concept.id);
      const btn = e.currentTarget;
      btn.classList.toggle('active', added);
      btn.querySelector('span').textContent = added ? 'Bookmarked' : 'Bookmark';
      document.dispatchEvent(new CustomEvent('bookmarkToggled', { detail: { conceptId: concept.id, added } }));
    });
  }

  // ─── Update the "Mark Done" button to show "Next →" after completion ──
  swapDoneToNext(nextConceptId) {
    const footer = this.container.querySelector('.concept-footer');
    if (!footer) return;

    const doneBtn = footer.querySelector('#btn-done');
    if (!doneBtn) return;

    doneBtn.outerHTML = nextConceptId
      ? `<button class="btn-secondary" id="btn-next">Next →</button>`
      : `<button class="btn-secondary" disabled>🎉 Chapter Done</button>`;

    if (nextConceptId) {
      footer.querySelector('#btn-next')?.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('navigate', {
          detail: { to: 'view-concept', conceptId: nextConceptId }
        }));
      });
    }
  }
}
