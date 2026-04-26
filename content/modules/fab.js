// LovelyPlugin - Floating Action Button + Force Enable Selection

(function () {
  'use strict';

  class FloatingButton {
    constructor(shadow) {
      this.shadow = shadow;
      this.fab = null;
      this.menu = null;
      this.menuOpen = false;

      this.forceSelectEnabled = false;
      this.forceSelectStyle = null;

      this.createFab();
    }

    createFab() {
      // Main container
      this.fab = document.createElement('div');
      this.fab.className = 'lovely-fab-container';

      // Main button
      const mainBtn = document.createElement('button');
      mainBtn.className = 'lovely-fab-main';
      mainBtn.title = 'LovelyPlugin';
      mainBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          <polyline points="9 11 12 14 22 4" style="stroke:#22c55e;stroke-width:2.5"/>
        </svg>
      `;

      // Menu
      this.menu = document.createElement('div');
      this.menu.className = 'lovely-fab-menu';
      this.menu.style.display = 'none';

      const actions = [
        {
          id: 'auto',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>`,
          label: '一键抓题',
        },
        {
          id: 'picker',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51z"/><path d="M13 13l6 6"/></svg>`,
          label: '拾取题目',
        },
        {
          id: 'screenshot',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3 8h4"/><path d="M17 8h4"/></svg>`,
          label: '截图提问',
        },
        {
          id: 'unlock',
          icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`,
          label: '解除禁选',
        },
      ];

      actions.forEach((action) => {
        const btn = document.createElement('button');
        btn.className = 'lovely-fab-item';
        btn.dataset.action = action.id;
        btn.innerHTML = `<span class="lovely-fab-item-icon">${action.icon}</span><span class="lovely-fab-item-label">${action.label}</span>`;
        this.menu.appendChild(btn);
      });

      this.fab.appendChild(this.menu);
      this.fab.appendChild(mainBtn);
      this.shadow.appendChild(this.fab);

      // Event: toggle menu
      mainBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleMenu();
      });

      // Event: menu item click
      this.menu.addEventListener('click', (e) => {
        e.stopPropagation();
        const item = e.target.closest('[data-action]');
        if (!item) return;
        this.handleAction(item.dataset.action);
        this.toggleMenu(false);
      });

      // Close menu on outside click
      document.addEventListener('mousedown', (e) => {
        const host = window.__lovely.host;
        if (host && (e.target === host || host.contains(e.target))) return;
        if (this.menuOpen) this.toggleMenu(false);
      });

      // Drag support
      this.setupDrag(mainBtn);
    }

    toggleMenu(force) {
      this.menuOpen = force !== undefined ? force : !this.menuOpen;
      this.menu.style.display = this.menuOpen ? 'flex' : 'none';

      // Update unlock button text based on current state
      const unlockBtn = this.menu.querySelector('[data-action="unlock"]');
      if (unlockBtn) {
        const label = unlockBtn.querySelector('.lovely-fab-item-label');
        if (label) {
          label.textContent = this.forceSelectEnabled ? '恢复禁选' : '解除禁选';
        }
      }
    }

    handleAction(action) {
      switch (action) {
        case 'auto':
          this.autoCapture();
          break;
        case 'picker':
          if (window.__lovely.elementPicker) {
            window.__lovely.elementPicker.enter();
          }
          break;
        case 'screenshot':
          if (window.__lovely.screenshot) {
            window.__lovely.screenshot.enter();
          }
          break;
        case 'unlock':
          this.toggleForceSelect();
          break;
      }
    }

    /**
     * Auto-detect the current question on the page and send it to AI.
     * No manual selection needed — finds question + options via common selectors.
     */
    autoCapture() {
      // Common question-container selectors across exam platforms
      const QUESTION_CONTAINERS = [
        // XCTF contest-exam
        '.question-wrapper', '.contest-question-content', '.topic-box',
        '.practice-title', '.practice-basic-title',
        // Other platforms
        '.topic-content-com',
        '.question-container', '.question-item',
        '.practice-wrapper', '.practice-item',
        '.exam-question', '.quiz-question',
        '[class*="question-body"]', '[class*="question-content"]',
      ];
      const OPTIONS_SELECTOR = '[role="radiogroup"], [role="group"], .el-radio-group, .el-checkbox-group, .cb-radio-group, .cb-checkbox-group, .ant-radio-group, .ant-checkbox-group, .option-single, .option-multiple, .option-judge, .option-fill-groups, .option-item, .topic-options, .options-wrapper, .choice-list';

      let container = null;

      // Strategy 1: direct match with known question containers
      for (const sel of QUESTION_CONTAINERS) {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null) { // visible
          container = el;
          break;
        }
      }

      // Strategy 2: find any options container and walk up to find its question parent
      if (!container) {
        const optsEl = document.querySelector(OPTIONS_SELECTOR);
        if (optsEl) {
          let p = optsEl.parentElement;
          for (let i = 0; i < 5 && p && p !== document.body; i++) {
            // A good container has the options AND at least some other text
            if (p.innerText && p.innerText.length > optsEl.innerText.length + 10) {
              container = p;
              break;
            }
            p = p.parentElement;
          }
        }
      }

      if (!container) {
        alert('没找到题目，请尝试「拾取题目」模式');
        return;
      }

      const raw = window.__lovely.extractVisibleText
        ? window.__lovely.extractVisibleText(container)
        : container.innerText;
      const text = window.__lovely.sanitize ? window.__lovely.sanitize(raw) : raw;

      if (!text || text.length < 5) {
        alert('抓到的内容太少，请尝试「拾取题目」模式');
        return;
      }

      const prompt = `请直接给出以下题目的答案，只输出答案，不要解释：\n\n${text}`;
      if (window.__lovely.chatPanel) {
        window.__lovely.chatPanel.open({
          type: 'text',
          content: prompt,
          context: text,
        });
      }
    }

    /**
     * Force enable text selection on the page by injecting a <style> into the main document.
     * Also blocks JS-based selection prevention.
     */
    toggleForceSelect() {
      if (this.forceSelectEnabled) {
        // Remove force select
        if (this.forceSelectStyle) {
          this.forceSelectStyle.remove();
          this.forceSelectStyle = null;
        }
        document.removeEventListener('selectstart', this._blockSelectStart, true);
        document.removeEventListener('copy', this._blockCopy, true);
        document.removeEventListener('contextmenu', this._blockContext, true);
        this.forceSelectEnabled = false;
      } else {
        // Inject force-select CSS into the main document (not shadow DOM)
        this.forceSelectStyle = document.createElement('style');
        this.forceSelectStyle.id = 'lovely-force-select';
        this.forceSelectStyle.textContent = `
          *, *::before, *::after {
            -webkit-user-select: text !important;
            user-select: text !important;
            -webkit-touch-callout: default !important;
          }
        `;
        document.head.appendChild(this.forceSelectStyle);

        // Block JS-based prevention by capturing and stopping
        this._blockSelectStart = (e) => e.stopImmediatePropagation();
        this._blockCopy = (e) => e.stopImmediatePropagation();
        this._blockContext = (e) => e.stopImmediatePropagation();

        document.addEventListener('selectstart', this._blockSelectStart, true);
        document.addEventListener('copy', this._blockCopy, true);
        document.addEventListener('contextmenu', this._blockContext, true);

        this.forceSelectEnabled = true;
      }
    }

    setupDrag(btn) {
      let dragging = false;
      let startX, startY, startRight, startBottom;

      btn.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        startX = e.clientX;
        startY = e.clientY;
        const rect = this.fab.getBoundingClientRect();
        startRight = window.innerWidth - rect.right;
        startBottom = window.innerHeight - rect.bottom;
        dragging = false;

        const onMove = (e) => {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          if (!dragging && Math.abs(dx) + Math.abs(dy) > 5) {
            dragging = true;
          }
          if (dragging) {
            this.fab.style.right = Math.max(0, startRight - dx) + 'px';
            this.fab.style.bottom = Math.max(0, startBottom - dy) + 'px';
          }
        };

        const onUp = () => {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          // If we were dragging, prevent the click from toggling menu
          if (dragging) {
            btn.addEventListener('click', (e) => { e.stopImmediatePropagation(); }, { once: true, capture: true });
          }
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.FloatingButton = FloatingButton;
})();
