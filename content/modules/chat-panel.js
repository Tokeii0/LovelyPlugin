// LovelyPlugin - Chat Panel Module

(function () {
  'use strict';

  class ChatPanel {
    constructor(shadow) {
      this.shadow = shadow;
      this.panel = null;
      this.messages = []; // OpenAI format messages
      this.isStreaming = false;
      this.abortController = null;
      this.dragState = null;
    }

    /**
     * Open chat panel with initial content.
     * @param {Object} params
     * @param {string} params.type - 'text' or 'image'
     * @param {string} params.content - User prompt text
     * @param {string} params.context - Original selected text (for display)
     * @param {string} params.imageData - Base64 data URL (for image type)
     */
    open(params) {
      this.close();
      this.messages = [];
      this.createPanel(params);
      this.sendInitialMessage(params);
    }

    /**
     * Open panel, run OCR on screenshot first, then send extracted text to AI.
     */
    async openWithOCR(imageDataUrl) {
      this.close();
      this.messages = [];
      this.createPanel({ type: 'text', content: '' });

      // Show image preview + OCR status
      const msgContainer = this.panel?.querySelector('.lovely-chat-messages');
      if (!msgContainer) return;

      // Image preview
      const previewEl = document.createElement('div');
      previewEl.className = 'lovely-chat-msg user';
      previewEl.innerHTML = `<div class="lovely-chat-msg-bubble"><img src="${imageDataUrl}" alt="截图" style="max-width:100%;border-radius:6px;"></div>`;
      msgContainer.appendChild(previewEl);

      // OCR status element
      const ocrStatusEl = document.createElement('div');
      ocrStatusEl.className = 'lovely-chat-ocr-status';
      ocrStatusEl.innerHTML = `
        <div class="lovely-chat-ocr-label">OCR 识别中...</div>
        <div class="lovely-chat-ocr-bar"><div class="lovely-chat-ocr-bar-fill" style="width:0%"></div></div>
        <div class="lovely-chat-ocr-detail"></div>
      `;
      msgContainer.appendChild(ocrStatusEl);
      msgContainer.scrollTop = msgContainer.scrollHeight;

      const barFill = ocrStatusEl.querySelector('.lovely-chat-ocr-bar-fill');
      const detailEl = ocrStatusEl.querySelector('.lovely-chat-ocr-detail');
      const labelEl = ocrStatusEl.querySelector('.lovely-chat-ocr-label');

      try {
        const rawText = await window.__lovely.ocrEngine.recognize(imageDataUrl, (stage, progress) => {
          if (barFill) barFill.style.width = Math.round(progress * 100) + '%';
          if (detailEl) detailEl.textContent = stage;
        });

        // Remove OCR status
        ocrStatusEl.remove();

        // Sanitize zero-width characters
        const text = window.__lovely.sanitize ? window.__lovely.sanitize(rawText) : rawText;

        if (!text || text.length < 2) {
          this.showError('OCR 未识别到文字，请尝试重新截图或使用拾取模式');
          return;
        }

        // Show recognized text
        const ocrResultEl = document.createElement('div');
        ocrResultEl.className = 'lovely-chat-msg user';
        ocrResultEl.innerHTML = `<div class="lovely-chat-msg-bubble"><div class="lovely-chat-context">OCR 识别结果</div>${text.replace(/</g, '&lt;').replace(/\n/g, '<br>')}</div>`;
        msgContainer.appendChild(ocrResultEl);
        msgContainer.scrollTop = msgContainer.scrollHeight;

        // Send to AI as text
        const prompt = `请直接给出以下题目的答案，只输出答案，不要解释：\n\n${text}`;
        this.messages.push({ role: 'user', content: prompt });
        await this.streamResponse();

      } catch (err) {
        ocrStatusEl.remove();
        this.showError('OCR 失败: ' + err.message);
      }
    }

    createPanel(params) {
      this.panel = document.createElement('div');
      this.panel.className = 'lovely-chat-panel';

      this.panel.innerHTML = `
        <div class="lovely-chat-header">
          <span class="lovely-chat-header-title">LovelyPlugin AI</span>
          <div class="lovely-chat-header-actions">
            <button class="lovely-chat-header-btn lovely-chat-clear-btn" title="清空对话">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="1 4 1 10 7 10"/>
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
              </svg>
            </button>
            <button class="lovely-chat-header-btn lovely-chat-close-btn" title="关闭">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="lovely-chat-messages"></div>
        <div class="lovely-chat-input-area">
          <textarea class="lovely-chat-input" placeholder="继续提问..." rows="1"></textarea>
          <button class="lovely-chat-send-btn" title="发送">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="22" y1="2" x2="11" y2="13"/>
              <polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>
      `;

      // Position panel
      this.positionPanel();

      // Event listeners
      const closeBtn = this.panel.querySelector('.lovely-chat-close-btn');
      closeBtn.addEventListener('click', () => this.close());

      const clearBtn = this.panel.querySelector('.lovely-chat-clear-btn');
      clearBtn.addEventListener('click', () => {
        this.messages = [];
        const msgContainer = this.panel.querySelector('.lovely-chat-messages');
        msgContainer.innerHTML = '';
      });

      const input = this.panel.querySelector('.lovely-chat-input');
      const sendBtn = this.panel.querySelector('.lovely-chat-send-btn');

      sendBtn.addEventListener('click', () => this.sendFollowUp());

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          this.sendFollowUp();
        }
      });

      // Auto-resize textarea
      input.addEventListener('input', () => {
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, 100) + 'px';
      });

      // Draggable header
      this.setupDrag();

      this.shadow.appendChild(this.panel);
    }

    positionPanel() {
      // Default: bottom-right of viewport
      const margin = 20;
      this.panel.style.right = margin + 'px';
      this.panel.style.bottom = margin + 'px';
      this.panel.style.left = 'auto';
      this.panel.style.top = 'auto';
    }

    setupDrag() {
      const header = this.panel.querySelector('.lovely-chat-header');

      header.addEventListener('mousedown', (e) => {
        if (e.target.closest('.lovely-chat-header-btn')) return;

        e.preventDefault();
        const rect = this.panel.getBoundingClientRect();
        this.dragState = {
          startX: e.clientX,
          startY: e.clientY,
          startLeft: rect.left,
          startTop: rect.top,
        };

        // Switch to top/left positioning for dragging
        this.panel.style.left = rect.left + 'px';
        this.panel.style.top = rect.top + 'px';
        this.panel.style.right = 'auto';
        this.panel.style.bottom = 'auto';

        const onMove = (e) => {
          if (!this.dragState) return;
          const dx = e.clientX - this.dragState.startX;
          const dy = e.clientY - this.dragState.startY;
          this.panel.style.left = this.dragState.startLeft + dx + 'px';
          this.panel.style.top = this.dragState.startTop + dy + 'px';
        };

        const onUp = () => {
          this.dragState = null;
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    close() {
      if (this.abortController) {
        this.abortController.abort();
        this.abortController = null;
      }
      if (this.panel) {
        this.panel.remove();
        this.panel = null;
      }
      this.isStreaming = false;
    }

    addMessage(role, content, isHtml = false) {
      const msgContainer = this.panel?.querySelector('.lovely-chat-messages');
      if (!msgContainer) return null;

      const msgEl = document.createElement('div');
      msgEl.className = `lovely-chat-msg ${role}`;

      const bubble = document.createElement('div');
      bubble.className = 'lovely-chat-msg-bubble';

      if (isHtml) {
        bubble.innerHTML = content;
      } else {
        bubble.textContent = content;
      }

      msgEl.appendChild(bubble);
      msgContainer.appendChild(msgEl);

      // Scroll to bottom
      msgContainer.scrollTop = msgContainer.scrollHeight;

      return bubble;
    }

    addLoadingIndicator() {
      const msgContainer = this.panel?.querySelector('.lovely-chat-messages');
      if (!msgContainer) return null;

      const loading = document.createElement('div');
      loading.className = 'lovely-chat-msg assistant';
      loading.innerHTML = `
        <div class="lovely-chat-loading">
          <div class="lovely-chat-loading-dot"></div>
          <div class="lovely-chat-loading-dot"></div>
          <div class="lovely-chat-loading-dot"></div>
        </div>
      `;
      msgContainer.appendChild(loading);
      msgContainer.scrollTop = msgContainer.scrollHeight;
      return loading;
    }

    showError(message) {
      const msgContainer = this.panel?.querySelector('.lovely-chat-messages');
      if (!msgContainer) return;

      const errEl = document.createElement('div');
      errEl.className = 'lovely-chat-error';
      errEl.textContent = message;
      msgContainer.appendChild(errEl);
      msgContainer.scrollTop = msgContainer.scrollHeight;
    }

    async sendInitialMessage(params) {
      // Build user message for display
      if (params.type === 'image' && params.imageData) {
        // Show image preview
        const imgHtml = `<img src="${params.imageData}" alt="截图"><p>${params.content || '请描述这张图片中的内容'}</p>`;
        this.addMessage('user', imgHtml, true);

        // Build API message with vision format
        const userMsg = {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: params.imageData },
            },
            {
              type: 'text',
              text: params.content || '请描述这张图片中的内容，并回答我的问题。',
            },
          ],
        };
        this.messages.push(userMsg);
      } else {
        // Text message
        // Show context preview if different from prompt
        if (params.context && params.context !== params.content) {
          const contextEl = document.createElement('div');
          contextEl.className = 'lovely-chat-context';
          contextEl.textContent = params.context.length > 200
            ? params.context.slice(0, 200) + '...'
            : params.context;

          const msgContainer = this.panel?.querySelector('.lovely-chat-messages');
          if (msgContainer) {
            const wrapper = document.createElement('div');
            wrapper.className = 'lovely-chat-msg user';
            const bubble = document.createElement('div');
            bubble.className = 'lovely-chat-msg-bubble';
            bubble.appendChild(contextEl);
            // Show the action prompt
            const promptText = document.createElement('p');
            promptText.textContent = params.content.split('\n')[0];
            bubble.appendChild(promptText);
            wrapper.appendChild(bubble);
            msgContainer.appendChild(wrapper);
          }
        } else {
          this.addMessage('user', params.content);
        }

        this.messages.push({ role: 'user', content: params.content });
      }

      await this.streamResponse();
    }

    async sendFollowUp() {
      if (this.isStreaming) return;

      const input = this.panel?.querySelector('.lovely-chat-input');
      if (!input) return;

      const text = input.value.trim();
      if (!text) return;

      input.value = '';
      input.style.height = 'auto';

      this.addMessage('user', text);
      this.messages.push({ role: 'user', content: text });

      await this.streamResponse();
    }

    async streamResponse() {
      if (!window.__lovely.aiClient) {
        this.showError('AI 客户端未初始化');
        return;
      }

      this.isStreaming = true;
      this.updateSendButton(true);
      this.abortController = new AbortController();

      const loadingEl = this.addLoadingIndicator();
      let responseBubble = null;

      await window.__lovely.aiClient.streamChat(this.messages, {
        signal: this.abortController.signal,

        onChunk: (chunk, fullText) => {
          // Remove loading indicator on first chunk
          if (loadingEl && loadingEl.parentNode) {
            loadingEl.remove();
          }

          if (!responseBubble) {
            responseBubble = this.addMessage('assistant', '', true);
          }

          if (responseBubble) {
            const renderer = window.__lovely.mdRenderer;
            responseBubble.innerHTML = renderer
              ? renderer.render(fullText)
              : fullText.replace(/</g, '&lt;').replace(/\n/g, '<br>');

            // Scroll to bottom
            const msgContainer = this.panel?.querySelector('.lovely-chat-messages');
            if (msgContainer) {
              msgContainer.scrollTop = msgContainer.scrollHeight;
            }
          }
        },

        onDone: (fullText) => {
          if (loadingEl && loadingEl.parentNode) {
            loadingEl.remove();
          }
          if (!responseBubble && fullText) {
            responseBubble = this.addMessage('assistant', fullText);
          }
          this.messages.push({ role: 'assistant', content: fullText });
          this.isStreaming = false;
          this.updateSendButton(false);
        },

        onError: (err) => {
          if (loadingEl && loadingEl.parentNode) {
            loadingEl.remove();
          }
          this.showError(err.message);
          this.isStreaming = false;
          this.updateSendButton(false);
        },
      });
    }

    updateSendButton(disabled) {
      const btn = this.panel?.querySelector('.lovely-chat-send-btn');
      if (btn) btn.disabled = disabled;
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.ChatPanel = ChatPanel;
})();
