// LovelyPlugin - Markdown Renderer Module

(function () {
  'use strict';

  class MarkdownRenderer {
    constructor() {
      // Configure marked.js if available
      if (typeof marked !== 'undefined') {
        marked.setOptions({
          breaks: true,
          gfm: true,
        });
      }
    }

    /**
     * Render markdown string to HTML.
     * Falls back to basic formatting if marked.js is not loaded.
     */
    render(markdown) {
      if (!markdown) return '';

      if (typeof marked !== 'undefined') {
        try {
          return marked.parse(markdown);
        } catch {
          return this.basicRender(markdown);
        }
      }

      return this.basicRender(markdown);
    }

    /**
     * Basic markdown rendering fallback (no external lib).
     */
    basicRender(text) {
      return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/\n/g, '<br>');
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.MarkdownRenderer = MarkdownRenderer;
})();
