// LovelyPlugin - Element Picker Module
// Hover to highlight, scroll wheel to expand/shrink, click to grab text

(function () {
  'use strict';

  class ElementPicker {
    constructor(shadow) {
      this.shadow = shadow;
      this.isActive = false;
      this.highlightEl = null;
      this.currentTarget = null; // the element under cursor (raw)
      this.lockedTarget = null;  // the element after scroll adjustment
      this.hintEl = null;

      this._onMouseMove = (e) => this.onMouseMove(e);
      this._onClick = (e) => this.onClick(e);
      this._onKeyDown = (e) => this.onKeyDown(e);
      this._onWheel = (e) => this.onWheel(e);
    }

    enter() {
      if (this.isActive) return;
      this.isActive = true;

      this.highlightEl = document.createElement('div');
      this.highlightEl.className = 'lovely-picker-highlight';
      this.shadow.appendChild(this.highlightEl);

      this.hintEl = document.createElement('div');
      this.hintEl.className = 'lovely-picker-hint';
      this.hintEl.textContent = '悬停选择元素 | 滚轮↑扩大 ↓缩小 | 点击抓取 | Esc取消';
      this.shadow.appendChild(this.hintEl);

      document.addEventListener('mousemove', this._onMouseMove, true);
      document.addEventListener('click', this._onClick, true);
      document.addEventListener('keydown', this._onKeyDown, true);
      document.addEventListener('wheel', this._onWheel, { capture: true, passive: false });
    }

    exit() {
      this.isActive = false;
      this.currentTarget = null;
      this.lockedTarget = null;
      document.removeEventListener('mousemove', this._onMouseMove, true);
      document.removeEventListener('click', this._onClick, true);
      document.removeEventListener('keydown', this._onKeyDown, true);
      document.removeEventListener('wheel', this._onWheel, { capture: true });

      if (this.highlightEl) {
        this.highlightEl.remove();
        this.highlightEl = null;
      }
      if (this.hintEl) {
        this.hintEl.remove();
        this.hintEl = null;
      }
    }

    onKeyDown(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.exit();
      }
    }

    onMouseMove(e) {
      const host = window.__lovely.host;
      if (host && (e.target === host || host.contains(e.target))) return;

      // Use the raw hovered element directly (no auto walk-up)
      const el = e.target;
      if (el === this.currentTarget) return;

      this.currentTarget = el;
      this.lockedTarget = el; // reset scroll adjustment on mouse move
      this.updateHighlight(el);
    }

    /**
     * Scroll wheel: up = expand to parent, down = shrink to first child with text
     */
    onWheel(e) {
      if (!this.isActive) return;
      e.preventDefault();
      e.stopPropagation();

      const current = this.lockedTarget || this.currentTarget;
      if (!current) return;

      let next = null;

      if (e.deltaY < 0) {
        // Scroll up → expand to parent
        next = current.parentElement;
        if (next === document.body || next === document.documentElement) {
          next = current; // don't go beyond body
        }
      } else {
        // Scroll down → shrink to a child with meaningful text
        next = this.findTextChild(current);
      }

      if (next && next !== current) {
        this.lockedTarget = next;
        this.updateHighlight(next);
      }
    }

    /**
     * Find a child element that contains meaningful text (for shrinking).
     */
    findTextChild(el) {
      const children = el.children;
      if (!children || children.length === 0) return el;

      // Pick the child with the most text content
      let best = null;
      let bestLen = 0;

      for (const child of children) {
        const text = child.innerText?.trim() || '';
        if (text.length > bestLen) {
          bestLen = text.length;
          best = child;
        }
      }

      return best && bestLen > 5 ? best : el;
    }

    updateHighlight(el) {
      if (!el || el === document.body || el === document.documentElement) {
        if (this.highlightEl) this.highlightEl.style.display = 'none';
        return;
      }

      const rect = el.getBoundingClientRect();
      this.highlightEl.style.display = 'block';
      this.highlightEl.style.top = rect.top + 'px';
      this.highlightEl.style.left = rect.left + 'px';
      this.highlightEl.style.width = rect.width + 'px';
      this.highlightEl.style.height = rect.height + 'px';
    }

    onClick(e) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const host = window.__lovely.host;
      if (host && (e.target === host || host.contains(e.target))) return;

      const el = this.lockedTarget || this.currentTarget || e.target;

      if (!el || el === document.body) {
        this.exit();
        return;
      }

      // Extract visible text only (filters DOM poison), then sanitize
      const raw = window.__lovely.extractVisibleText
        ? window.__lovely.extractVisibleText(el)
        : el.innerText?.trim();
      const text = window.__lovely.sanitize ? window.__lovely.sanitize(raw) : raw;
      this.exit();

      if (text && text.length > 2) {
        const prompt = `请直接给出以下题目的答案，只输出答案，不要解释：\n\n${text}`;
        if (window.__lovely.chatPanel) {
          window.__lovely.chatPanel.open({
            type: 'text',
            content: prompt,
            context: text,
          });
        }
      }
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.ElementPicker = ElementPicker;
})();
