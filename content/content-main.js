// LovelyPlugin - Content Script Entry Point

(function () {
  'use strict';

  // Shared namespace for modules
  window.__lovely = window.__lovely || {};
  if (window.__lovely._initialized) return; // prevent double init
  window.__lovely._initialized = true;

  // Create Shadow DOM host
  const host = document.createElement('div');
  host.id = 'lovely-plugin-host';
  host.style.cssText = 'position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; z-index: 2147483647 !important; pointer-events: none !important; display: block !important; padding: 0 !important; margin: 0 !important; border: none !important;';
  document.documentElement.appendChild(host);

  const shadow = host.attachShadow({ mode: 'open' });
  window.__lovely.shadow = shadow;
  window.__lovely.host = host;

  // Load CSS into Shadow DOM
  const cssUrl = chrome.runtime.getURL('content/styles/content.css');
  fetch(cssUrl)
    .then((r) => r.text())
    .then((css) => {
      const style = document.createElement('style');
      style.textContent = css;
      shadow.appendChild(style);

      // Initialize modules after CSS is loaded
      initModules();
    });

  /**
   * Strip zero-width / invisible Unicode characters used for fingerprinting.
   */
  window.__lovely.sanitize = function (text) {
    if (!text) return '';
    text = text
      // Zero-width & invisible formatting characters
      .replace(/[\u200B\u200C\u200D\u200E\u200F\u034F\u061C\u00AD\u180E\uFEFF]/g, '')
      // Bidi overrides & isolates
      .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
      // Invisible math operators & word joiner
      .replace(/[\u2060-\u2064]/g, '')
      // Variation selectors
      .replace(/[\uFE00-\uFE0F]/g, '')
      // Tag characters (U+E0001-U+E007F in supplementary plane)
      .replace(/[\u{E0001}-\u{E007F}]/gu, '')
      // Collapse multiple spaces/newlines left behind
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // Remove repeated noise blocks (toolbar text duplicated across options)
    text = removeRepeatedNoise(text);

    return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  };

  /**
   * Detect and remove text blocks (30+ chars) that appear 3+ times.
   * Toolbar/editor UI text gets duplicated per option — normal content never does.
   */
  function removeRepeatedNoise(text) {
    if (text.length < 200) return text;

    const CHUNK = 40;
    const step = Math.max(1, Math.floor(text.length / 20));

    for (let i = 0; i <= text.length - CHUNK; i += step) {
      const sample = text.substring(i, i + CHUNK);

      // Count how many times this chunk appears
      let count = 0;
      let pos = -1;
      while ((pos = text.indexOf(sample, pos + 1)) !== -1) count++;
      if (count < 3) continue;

      // Found noise. Expand to the full repeated block.
      const pos1 = text.indexOf(sample);
      const pos2 = text.indexOf(sample, pos1 + 1);

      // Expand backward
      let back = 0;
      while (pos1 - back > 0 && pos2 - back > pos1 &&
             text[pos1 - back - 1] === text[pos2 - back - 1]) {
        back++;
      }

      // Expand forward
      let fwd = CHUNK;
      while (pos1 + fwd < pos2 && pos2 + fwd <= text.length &&
             text[pos1 + fwd] === text[pos2 + fwd]) {
        fwd++;
      }

      const block = text.substring(pos1 - back, pos1 + fwd);
      if (block.length < 30) continue;

      // Remove ALL occurrences
      while (text.includes(block)) {
        text = text.replace(block, '');
      }

      // Recurse to catch remaining noise
      return removeRepeatedNoise(text.trim());
    }

    return text;
  }

  /**
   * Extract only genuinely visible text from a DOM element.
   * Filters out intentionally hidden poison text only — conservative checks
   * to avoid removing legitimate content.
   */
  // Common option-container selectors used by exam/quiz platforms.
  // When user picks only the question body, we auto-append these siblings.
  const OPTIONS_SELECTOR = [
    '[role="radiogroup"]',
    '[role="group"]',
    // Element UI
    '.el-radio-group', '.el-checkbox-group',
    // Ant Design
    '.ant-radio-group', '.ant-checkbox-group',
    // XCTF/Cyber-range custom (cb-* prefix)
    '.cb-radio-group', '.cb-checkbox-group',
    // XCTF contest-exam specific wrappers (covers multi/single/judge/fill)
    '.option-single', '.option-multiple', '.option-judge', '.option-fill-groups',
    '.option-item',
    // Common custom containers
    '.topic-options', '.options-wrapper', '.options-list',
    '.choice-list', '.choices-list',
    '.content-item',
  ].join(',');

  function extractTextParts(el) {
    const parts = [];
    function walk(node) {
      if (!node) return;

      if (node.nodeType === 3) {
        const text = node.textContent;
        if (text && text.trim()) {
          const parent = node.parentElement;
          if (parent && (isPoison(parent) || isUIElement(parent))) return;
          parts.push(text);
        }
        return;
      }

      if (node.nodeType !== 1) return;

      const tag = node.tagName;
      if (tag === 'TEXTAREA') {
        const v = node.value || node.textContent;
        if (v && v.trim()) parts.push(v);
        return;
      }
      if (tag === 'INPUT') {
        const type = (node.type || '').toLowerCase();
        if (type === 'hidden' || type === 'text' || type === '') {
          const v = node.value;
          if (v && v.trim()) parts.push(v);
        }
        return;
      }

      if (isPoison(node) || isUIElement(node)) return;

      const beforeText = getPseudoContent(node, '::before');
      if (beforeText) parts.push(beforeText);

      for (const child of node.childNodes) {
        walk(child);
      }

      const afterText = getPseudoContent(node, '::after');
      if (afterText) parts.push(afterText);
    }
    walk(el);
    return parts;
  }

  function cleanText(s) {
    return s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  /**
   * Look for an option-container near `el` (sibling/ancestor descendant),
   * but only if `el` itself doesn't already contain one.
   */
  function findNearbyOptions(el) {
    if (!el || !el.querySelector) return null;
    // Already contains options → don't duplicate
    if (el.querySelector(OPTIONS_SELECTOR)) return null;

    let current = el.parentElement;
    for (let i = 0; i < 6 && current && current !== document.body; i++) {
      const opts = current.querySelector(OPTIONS_SELECTOR);
      if (opts && !el.contains(opts) && opts !== el) {
        return opts;
      }
      current = current.parentElement;
    }
    return null;
  }

  window.__lovely.extractVisibleText = function (el) {
    if (!el) return '';
    let text = cleanText(extractTextParts(el).join(''));

    // Smart: auto-append nearby options if the picked element is only the question body
    const optionsEl = findNearbyOptions(el);
    if (optionsEl) {
      const optionsText = cleanText(extractTextParts(optionsEl).join(''));
      if (optionsText && !text.includes(optionsText.slice(0, 20))) {
        text = text + '\n\n' + optionsText;
      }
    }

    return text;
  };

  /**
   * Read a pseudo-element's resolved `content` value and return its text.
   * CSS `content: attr(data-x)` is already resolved to a quoted string by getComputedStyle.
   */
  function getPseudoContent(el, pseudo) {
    try {
      const style = getComputedStyle(el, pseudo);
      const content = style.content;
      if (!content || content === 'none' || content === 'normal') return '';

      // Typical values: '"text"', 'attr(data-x)', 'counter(...)', 'url(...)'.
      // Resolved attr() comes out as '"value"'.
      // Strip wrapping quotes; skip url()/counter().
      if (content.startsWith('url(') || content.startsWith('counter(') ||
          content.startsWith('attr(')) {
        return '';
      }

      // Unquote: '"foo"' -> 'foo', also handle escaped chars
      let result = content;
      // Handle multi-part content like '"A" attr(data-x) "B"' (rare)
      // Extract all quoted strings
      const quotedParts = [];
      const re = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'/g;
      let m;
      while ((m = re.exec(content)) !== null) {
        quotedParts.push(m[1] || m[2] || '');
      }
      if (quotedParts.length > 0) {
        result = quotedParts.join('')
          .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
          .replace(/\\(.)/g, '$1');
      }

      return result.trim();
    } catch {
      return '';
    }
  }

  function isPoison(el) {
    try {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') return true;
      if (s.opacity === '0') return true;
      if (s.fontSize === '0px') return true;
      if (s.color === 'transparent' || s.color === 'rgba(0, 0, 0, 0)') return true;
      if (parseFloat(s.textIndent) < -900) return true;
      if (s.position === 'absolute' || s.position === 'fixed') {
        const left = parseFloat(s.left);
        const top = parseFloat(s.top);
        if (left < -900 || top < -900) return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Check if an element is a UI control / toolbar element (not content).
   */
  // INPUT/TEXTAREA handled specially in walk() — read their .value regardless of visibility
  const UI_TAGS = new Set(['BUTTON', 'SELECT', 'NAV', 'MENU', 'MENUITEM']);
  const UI_ROLES = new Set(['button', 'toolbar', 'menu', 'menubar', 'menuitem', 'tab', 'tablist', 'tabpanel', 'navigation', 'combobox', 'listbox', 'option', 'tooltip', 'dialog']);

  // Negation prefixes that mean "no X" (so "no-toolbar" means this is NOT a toolbar)
  const UI_NEGATION_RE = /(^|-)(no|non|without|disable|disabled|hide|hidden)-/i;
  // Precise UI-class indicators. Match on whole-class or hyphen-bounded segments.
  const UI_CLASS_RES = [
    /(^|-)toolbar($|-)/i,
    /(^|-)menubar($|-)/i,
    /(^|-)tool-bar($|-)/i,
    /(^|-)btn-group($|-)/i,
    /(^|-)dropdown($|-)/i,
    /(^|-)popover($|-)/i,
    /(^|-)tooltip($|-)/i,
    /(^|-)color-pick(er)?($|-)/i,
    /(^|-)editor-bar($|-)/i,
  ];

  function isUIElement(el) {
    if (!el || el.nodeType !== 1) return false;

    // Check the element and up to 3 ancestors
    let node = el;
    for (let i = 0; i < 4 && node; i++) {
      if (UI_TAGS.has(node.tagName)) return true;
      const role = node.getAttribute?.('role');
      if (role && UI_ROLES.has(role)) return true;
      if (node.getAttribute?.('contenteditable') === 'true') return true;

      const cls = node.className;
      if (typeof cls === 'string' && cls) {
        // Check each individual class name (not the whole string)
        const classes = cls.split(/\s+/);
        for (const c of classes) {
          if (!c) continue;
          // Skip classes that negate UI meaning, e.g. "cherry--no-toolbar"
          if (UI_NEGATION_RE.test(c)) continue;
          // Match precise UI indicators
          if (UI_CLASS_RES.some((re) => re.test(c))) {
            return true;
          }
        }
      }
      node = node.parentElement;
    }
    return false;
  }

  function initModules() {
    // Initialize AI client
    if (window.__lovely.AIClient) {
      window.__lovely.aiClient = new window.__lovely.AIClient();
    }

    // Initialize markdown renderer
    if (window.__lovely.MarkdownRenderer) {
      window.__lovely.mdRenderer = new window.__lovely.MarkdownRenderer();
    }

    // Initialize OCR engine
    if (window.__lovely.OCREngine) {
      window.__lovely.ocrEngine = new window.__lovely.OCREngine();
    }

    // Initialize chat panel
    if (window.__lovely.ChatPanel) {
      window.__lovely.chatPanel = new window.__lovely.ChatPanel(shadow);
    }

    // Initialize text selection handler
    if (window.__lovely.TextSelection) {
      window.__lovely.textSelection = new window.__lovely.TextSelection(shadow);
    }

    // Initialize screenshot handler
    if (window.__lovely.Screenshot) {
      window.__lovely.screenshot = new window.__lovely.Screenshot(shadow);
    }

    // Initialize element picker
    if (window.__lovely.ElementPicker) {
      window.__lovely.elementPicker = new window.__lovely.ElementPicker(shadow);
    }

    // Initialize floating action button
    if (window.__lovely.FloatingButton) {
      window.__lovely.floatingButton = new window.__lovely.FloatingButton(shadow);
    }
  }

  // Listen for messages from background
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'enter-screenshot-mode') {
      if (window.__lovely.screenshot) {
        window.__lovely.screenshot.enter();
      }
      sendResponse({ ok: true });
    }
    if (message.action === 'enter-picker-mode') {
      if (window.__lovely.elementPicker) {
        window.__lovely.elementPicker.enter();
      }
      sendResponse({ ok: true });
    }
    return false;
  });
})();
