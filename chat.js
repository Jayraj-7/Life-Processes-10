/**
 * chat.js — AI Doubt Assistant Component
 *
 * Connects to the Anthropic Claude API to provide real-time
 * biology tutoring. Uses the current concept as context so
 * Claude gives targeted, relevant answers.
 *
 * Falls back gracefully to a pattern-matching local responder
 * if the API call fails (network issues, rate limits, etc.).
 */

export class ChatAssistant {
  /**
   * @param {HTMLElement} messagesEl - scrollable message container
   * @param {Object} chapterData - full chapter JSON for context
   */
  constructor(messagesEl, chapterData) {
    this.messagesEl = messagesEl;
    this.chapterData = chapterData;
    this.currentConceptId = null;   // updated by app.js as student navigates
    this.conversationHistory = [];  // for multi-turn context
  }

  // ─── Public: update context when student changes concept ───────────
  setCurrentConcept(conceptId) {
    this.currentConceptId = conceptId;
  }

  // ─── Main entry point: send a question ─────────────────────────────
  async ask(question) {
    if (!question.trim()) return;

    // 1. Show user message immediately
    this.addMessage(question, 'user');
    this.conversationHistory.push({ role: 'user', content: question });

    // 2. Show typing indicator
    const typingId = this._showTyping();

    // 3. Get AI response ─────────────────────────────────────────────
    //    _callAPI throws on ANY failure (network error, 4xx, 5xx, parse error).
    //    The catch block falls back to the local pattern-matching responder.
    //    Once the API is known to be unavailable, we skip it on future calls
    //    to avoid the latency of a doomed request.
    let answer;
    if (this._apiAvailable === false) {
      // API already confirmed unavailable this session — go straight to fallback
      answer = this._localFallback(question);
    } else {
      try {
        answer = await this._callAPI(question);
        this._apiAvailable = true; // confirmed working
      } catch (err) {
        console.warn('[Chat] API unavailable, switching to local fallback:', err.message);
        this._apiAvailable = false;
        answer = this._localFallback(question);

        // Show a one-time notice so the student knows what happened
        if (!this._shownFallbackNotice) {
          this._shownFallbackNotice = true;
          this._showSystemNotice(
            '⚡ Running in offline mode — AI tutor is answering from local knowledge. ' +
            'To enable live AI, add your Anthropic API key to components/chat.js.'
          );
        }
      }
    }

    // 4. Remove typing, show response
    this._removeTyping(typingId);
    this.addMessage(answer, 'ai');
    this.conversationHistory.push({ role: 'assistant', content: answer });

    // Keep history manageable (last 10 turns = 20 messages)
    if (this.conversationHistory.length > 20) {
      this.conversationHistory = this.conversationHistory.slice(-20);
    }
  }

  // ─── Anthropic API call ────────────────────────────────────────────
  /**
   * Calls the Anthropic Claude API with a biology tutor system prompt.
   *
   * ┌─────────────────────────────────────────────────────────────────┐
   * │  TO ENABLE LIVE AI:                                             │
   * │  Replace the empty string below with your Anthropic API key.   │
   * │  Get one at: https://console.anthropic.com/                     │
   * │                                                                 │
   * │  const API_KEY = 'sk-ant-...your-key-here...';                  │
   * │                                                                 │
   * │  WARNING: Never commit a real key to a public GitHub repo.      │
   * │  For production, use a backend proxy or environment variable.   │
   * └─────────────────────────────────────────────────────────────────┘
   *
   * Without a key the server returns 401 → this method throws →
   * ask() catches it and calls _localFallback() automatically.
   */
  async _callAPI(question) {
    // ── API key ── set this to enable live AI responses ──────────────
    const API_KEY = ''; // leave empty to use local fallback mode

    const conceptContext = this._buildConceptContext();

    const systemPrompt = `You are an expert, patient, and encouraging biology tutor for Class 10 students (age 14-16) studying the chapter "${this.chapterData.chapter}".

Your teaching style:
- Use simple, clear language appropriate for 14-16 year olds
- Break complex ideas into numbered steps or bullet points when helpful
- Use relatable analogies and everyday comparisons
- Always explain WHY, not just WHAT
- Highlight exam-important points with "⭐ Exam Tip:" prefix
- Keep answers focused and not overly long (2-4 paragraphs max unless asked for more)
- Be warm and encouraging — never make students feel stupid

${conceptContext}

The student's chapter covers: Nutrition (photosynthesis, human digestion, Amoeba), Respiration (aerobic, anaerobic, lung structure), Transportation (blood, heart, blood vessels, plant xylem/phloem), and Excretion (kidneys, nephrons, plant excretion).

Important formulas to know:
- Photosynthesis: 6CO₂ + 12H₂O → C₆H₁₂O₆ + 6O₂ + 6H₂O (chlorophyll + sunlight)
- Aerobic respiration: C₆H₁₂O₆ + 6O₂ → 6CO₂ + 6H₂O + ATP
- Anaerobic (yeast): Glucose → Ethanol + CO₂ + small ATP
- Anaerobic (muscles): Glucose → Lactic Acid + small ATP`;

    // Build request headers
    const headers = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      // Required for direct browser-to-API calls (bypasses CORS restriction)
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    // Only add x-api-key if one is configured — omitting it causes a clean 401
    if (API_KEY) headers['x-api-key'] = API_KEY;

    let response;
    try {
      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 600,
          system: systemPrompt,
          // Last 6 turns of conversation for multi-turn context
          messages: this.conversationHistory.slice(-6),
        }),
      });
    } catch (networkErr) {
      // fetch() itself threw — CORS pre-flight blocked, no internet, etc.
      throw new Error(`Network error reaching Anthropic API: ${networkErr.message}`);
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      if (response.status === 401) {
        throw new Error('Anthropic API key missing or invalid (401). Set API_KEY in chat.js to enable live AI.');
      }
      throw new Error(`Anthropic API error ${response.status}: ${body.slice(0, 120)}`);
    }

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      throw new Error(`Unexpected non-JSON response from Anthropic API: ${parseErr.message}`);
    }

    const text = (data.content || [])
      .filter(b => b.type === 'text')
      .map(b => b.text)
      .join('');

    if (!text) throw new Error('Anthropic API returned an empty response.');
    return text;
  }

  // ─── Build current concept context string for system prompt ─────────
  _buildConceptContext() {
    if (!this.currentConceptId) return '';

    const concept = this.chapterData.concepts.find(c => c.id === this.currentConceptId);
    if (!concept) return '';

    const lm = this.chapterData.landmarks.find(l => l.id === concept.landmark);

    return `
CURRENT CONTEXT: The student is currently studying the concept "${concept.title}" (${concept.subtitle}) in Landmark ${concept.landmark}: "${lm?.name}".

Key content of this concept: ${concept.content.slice(0, 400)}...

Tailor your answer to this topic if the question relates to it.`;
  }

  // ─── Local fallback (if API unavailable) ──────────────────────────
  /**
   * Pattern-based response for offline use or API failures.
   * Covers the most common question types for this chapter.
   */
  _localFallback(question) {
    const q = question.toLowerCase();

    const patterns = [
      {
        match: ['photosynthesis', 'photo synthesis'],
        answer: `**Photosynthesis** is how plants make their own food using sunlight 🌿\n\nThe equation is:\n**6CO₂ + 12H₂O → C₆H₁₂O₆ + 6O₂ + 6H₂O**\n(in presence of chlorophyll and sunlight)\n\nThree key events: (1) Chlorophyll absorbs light, (2) Water is split to release O₂, (3) CO₂ is reduced to glucose.\n\n⭐ Exam Tip: Note that water appears on BOTH sides of the equation — 12 molecules go in, 6 come out as by-product.`
      },
      {
        match: ['aerobic', 'aerobic respiration'],
        answer: `**Aerobic Respiration** happens in the mitochondria when oxygen is available:\n\n**C₆H₁₂O₆ + 6O₂ → 6CO₂ + 6H₂O + 36-38 ATP**\n\nFirst step: Glycolysis in cytoplasm breaks glucose → 2 pyruvate + 2 ATP.\nThen: Pyruvate enters mitochondria → fully broken down → lots of ATP.\n\nThis is far more efficient than anaerobic respiration (36-38 ATP vs just 2 ATP).`
      },
      {
        match: ['anaerobic', 'lactic acid', 'fermentation', 'yeast', 'muscle cramp'],
        answer: `**Anaerobic Respiration** happens when oxygen is insufficient:\n\n🍞 **In Yeast:** Glucose → Ethanol + CO₂ + 2 ATP (fermentation — used in bread making!)\n\n💪 **In Muscles:** Glucose → Lactic Acid + 2 ATP\n\nMuscle cramps during intense exercise happen because lactic acid builds up faster than the blood can clear it. Rest allows aerobic respiration to resume and lactic acid to break down.\n\n⭐ Exam Tip: Only 2 ATP produced anaerobically vs 36-38 aerobically!`
      },
      {
        match: ['heart', 'double circulation', 'atrium', 'ventricle'],
        answer: `The human heart has **4 chambers** for double circulation:\n\n🔴 **Right Atrium** → receives deoxygenated blood from body\n🔴 **Right Ventricle** → pumps it to lungs (pulmonary circuit)\n🟠 **Left Atrium** → receives oxygenated blood from lungs\n🟠 **Left Ventricle** → pumps to ENTIRE body (systemic circuit) — thickest walls!\n\nBlood passes through the heart TWICE per cycle — that's double circulation.\n\n⭐ Exam Tip: Pulmonary ARTERY carries deoxygenated blood (exception to the rule that arteries = oxygenated).`
      },
      {
        match: ['nephron', 'kidney', 'urine', 'filtration', 'reabsorption'],
        answer: `**Nephron** = the functional unit of the kidney (millions per kidney).\n\nUrine formation happens in 3 steps:\n1️⃣ **Filtration** — blood forced through glomerulus under pressure → filtrate enters Bowman's capsule\n2️⃣ **Reabsorption** — tubule reabsorbs glucose, amino acids, ~99% of water, useful salts\n3️⃣ **Secretion** — remaining urea + excess salts = concentrated urine\n\n⭐ Exam Tip: 180 L filtered daily, only 1-2 L excreted. The rest is reabsorbed!`
      },
      {
        match: ['xylem', 'phloem', 'transpiration', 'plant transport'],
        answer: `Plants have two transport highways:\n\n🌊 **Xylem** — Water + Minerals, only UPWARD, driven by physical forces (transpiration pull + root pressure). No energy needed!\n\n🍬 **Phloem** — Food (sucrose), BOTH directions, requires ATP energy for loading sucrose.\n\n**Transpiration** = water evaporation from leaves through stomata. This creates suction that pulls water all the way up from roots — even in tall trees!\n\n⭐ Exam Tip: Xylem = physical force. Phloem = metabolic energy. This distinction is frequently tested.`
      },
      {
        match: ['digestion', 'alimentary', 'intestine', 'bile', 'saliva', 'amylase'],
        answer: `Food's journey through the human alimentary canal:\n\n👄 **Mouth** — Salivary amylase breaks starch → simple sugars\n🔴 **Stomach** — HCl + Pepsin digest proteins; Mucus protects lining\n🟡 **Small Intestine** — Complete digestion! Bile (from liver) emulsifies fats; Pancreatic juice has lipase + trypsin; Villi absorb everything\n🟤 **Large Intestine** — Water absorbed; faeces formed\n\n⭐ Exam Tip: Bile is NOT an enzyme — it only emulsifies fats. Actual fat digestion is done by LIPASE.`
      },
    ];

    for (const pattern of patterns) {
      if (pattern.match.some(kw => q.includes(kw))) {
        return pattern.answer;
      }
    }

    return `That's a great question! I'm currently operating in offline mode, but here's what I can tell you:\n\nThis chapter covers: **Nutrition** (photosynthesis, digestion), **Respiration** (aerobic, anaerobic), **Transportation** (blood, heart, xylem, phloem), and **Excretion** (kidneys, nephrons).\n\nTry asking about one of these specific topics and I'll give you a detailed explanation. Or try questions like:\n- "What is photosynthesis?"\n- "Explain aerobic respiration"\n- "How does the heart work?"\n- "What are nephrons?"`;
  }

  // ─── Render a message bubble ─────────────────────────────────────
  addMessage(text, role) {
    const div = document.createElement('div');
    div.className = `chat-msg ${role}`;

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Convert simple markdown: **bold**, numbered lists, bullet points
    const formatted = this._formatText(text);

    div.innerHTML = `
      <div class="msg-bubble">${formatted}</div>
      <div class="msg-meta">${role === 'ai' ? 'Bio Tutor · ' : ''}${now}</div>
    `;

    this.messagesEl.appendChild(div);
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    return div;
  }

  // ─── Format AI response text (simple markdown → HTML) ─────────────
  _formatText(text) {
    return text
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>')
      .replace(/^/, '<p>')
      .replace(/$/, '</p>');
  }

  // ─── Typing indicator ──────────────────────────────────────────────
  _showTyping() {
    const id = 'typing-' + Date.now();
    const div = document.createElement('div');
    div.className = 'chat-msg ai typing-indicator';
    div.id = id;
    div.innerHTML = `
      <div class="msg-bubble">
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
      </div>
    `;
    this.messagesEl.appendChild(div);
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    return id;
  }

  // ─── System notice (one-time status messages) ──────────────────────
  _showSystemNotice(text) {
    const div = document.createElement('div');
    div.className = 'chat-msg system-notice';
    div.innerHTML = `<div class="msg-bubble" style="
      background: rgba(255,209,102,0.08);
      border: 1px solid rgba(255,209,102,0.2);
      color: #ffd166; font-size: 12px; text-align: center;
    ">${text}</div>`;
    this.messagesEl.appendChild(div);
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }

  _removeTyping(id) {
    document.getElementById(id)?.remove();
  }
}
