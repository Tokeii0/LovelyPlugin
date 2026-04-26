// LovelyPlugin - Text Selection Module

(function () {
  'use strict';

  class TextSelection {
    constructor(shadow) {
      this.shadow = shadow;
      this.selectedText = '';
      this.init();
    }

    init() {
      document.addEventListener('mouseup', (e) => {
        // Ignore if screenshot mode is active
        if (window.__lovely.screenshot?.isActive) return;

        // Ignore clicks inside our own shadow DOM host
        const host = window.__lovely.host;
        if (host && (e.target === host || host.contains(e.target))) return;

        // Small delay to let selection finalize
        setTimeout(() => this.handleSelection(e), 50);
      });
    }

    handleSelection(e) {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;

      let text = '';
      try {
        // Walk selected range, extract only non-UI visible text
        const range = selection.getRangeAt(0);
        const ancestor = range.commonAncestorContainer;
        const container = ancestor.nodeType === 3 ? ancestor.parentElement : ancestor;
        if (container && window.__lovely.extractVisibleText) {
          // Extract from common ancestor, but this may include text outside the selection.
          // Fall back to selection string if result is too different.
          const fullVisible = window.__lovely.extractVisibleText(container);
          const rawSelection = selection.toString().trim();
          // Use the visible-extracted text if it's a reasonable subset,
          // otherwise fall back to raw selection (user selected exactly what they wanted)
          text = fullVisible.length > 0 && fullVisible.length <= rawSelection.length * 1.5
            ? fullVisible
            : rawSelection;
        } else {
          text = selection.toString().trim();
        }
      } catch {
        text = selection.toString().trim();
      }

      if (!text || text.length < 2) return;

      const clean = window.__lovely.sanitize ? window.__lovely.sanitize(text) : text;
      if (!clean || clean.length < 2) return;
      this.selectedText = clean;

      const prompt = `请直接给出以下题目的答案，只输出答案，不要解释：\n\n${clean}`;
      if (window.__lovely.chatPanel) {
        window.__lovely.chatPanel.open({
          type: 'text',
          content: prompt,
          context: text,
        });
      }
    }

  }

  window.__lovely = window.__lovely || {};
  window.__lovely.TextSelection = TextSelection;
})();
