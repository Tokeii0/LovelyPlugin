// LovelyPlugin - Screenshot Module

(function () {
  'use strict';

  class Screenshot {
    constructor(shadow) {
      this.shadow = shadow;
      this.overlay = null;
      this.isActive = false;
      this.startX = 0;
      this.startY = 0;
      this.selectionEl = null;
      this.sizeLabel = null;
      this.hintEl = null;
    }

    enter() {
      if (this.isActive) return;
      this.isActive = true;

      // Create overlay
      this.overlay = document.createElement('div');
      this.overlay.className = 'lovely-screenshot-overlay';

      // Background dim
      this.bgEl = document.createElement('div');
      this.bgEl.className = 'lovely-screenshot-bg';
      this.overlay.appendChild(this.bgEl);

      // Hint text
      this.hintEl = document.createElement('div');
      this.hintEl.className = 'lovely-screenshot-hint';
      this.hintEl.textContent = '拖拽选择截图区域，按 Esc 取消';
      this.overlay.appendChild(this.hintEl);

      // Selection rectangle
      this.selectionEl = document.createElement('div');
      this.selectionEl.className = 'lovely-screenshot-selection';
      this.selectionEl.style.display = 'none';
      this.overlay.appendChild(this.selectionEl);

      // Size label
      this.sizeLabel = document.createElement('div');
      this.sizeLabel.className = 'lovely-screenshot-size';
      this.sizeLabel.style.display = 'none';
      this.selectionEl.appendChild(this.sizeLabel);

      // Bind event listeners
      this._onMouseDown = (e) => this.onMouseDown(e);
      this._onMouseMove = (e) => this.onMouseMove(e);
      this._onMouseUp = (e) => this.onMouseUp(e);
      this._onKeyDown = (e) => this.onKeyDown(e);

      // Use the overlay directly for mousedown
      this.overlay.addEventListener('mousedown', this._onMouseDown);
      // Keydown on document to catch Escape
      document.addEventListener('keydown', this._onKeyDown, true);

      this.shadow.appendChild(this.overlay);
    }

    exit() {
      this.isActive = false;
      document.removeEventListener('mousemove', this._onMouseMove);
      document.removeEventListener('mouseup', this._onMouseUp);
      document.removeEventListener('keydown', this._onKeyDown, true);
      if (this.overlay) {
        this.overlay.remove();
        this.overlay = null;
      }
    }

    onKeyDown(e) {
      if (e.key === 'Escape') {
        this.exit();
      }
    }

    onMouseDown(e) {
      e.preventDefault();
      e.stopPropagation();
      this.startX = e.clientX;
      this.startY = e.clientY;

      // Hide hint and background (selection box-shadow will handle dimming)
      if (this.hintEl) this.hintEl.style.display = 'none';
      if (this.bgEl) this.bgEl.style.display = 'none';

      // Show selection
      this.selectionEl.style.display = 'block';
      this.selectionEl.style.left = this.startX + 'px';
      this.selectionEl.style.top = this.startY + 'px';
      this.selectionEl.style.width = '0px';
      this.selectionEl.style.height = '0px';

      document.addEventListener('mousemove', this._onMouseMove);
      document.addEventListener('mouseup', this._onMouseUp);
    }

    onMouseMove(e) {
      const x = Math.min(e.clientX, this.startX);
      const y = Math.min(e.clientY, this.startY);
      const w = Math.abs(e.clientX - this.startX);
      const h = Math.abs(e.clientY - this.startY);

      this.selectionEl.style.left = x + 'px';
      this.selectionEl.style.top = y + 'px';
      this.selectionEl.style.width = w + 'px';
      this.selectionEl.style.height = h + 'px';

      // Update size label
      this.sizeLabel.style.display = 'block';
      this.sizeLabel.textContent = `${w} × ${h}`;
    }

    async onMouseUp(e) {
      document.removeEventListener('mousemove', this._onMouseMove);
      document.removeEventListener('mouseup', this._onMouseUp);

      const x = Math.min(e.clientX, this.startX);
      const y = Math.min(e.clientY, this.startY);
      const w = Math.abs(e.clientX - this.startX);
      const h = Math.abs(e.clientY - this.startY);

      // Ignore tiny selections (accidental clicks)
      if (w < 10 || h < 10) {
        this.exit();
        return;
      }

      // Hide overlay before capture to avoid capturing it
      this.overlay.style.display = 'none';

      // Small delay to ensure overlay is hidden
      await new Promise((r) => setTimeout(r, 50));

      try {
        // Request tab capture from service worker
        const response = await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage({ action: 'capture-tab' }, (resp) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else if (resp?.error) {
              reject(new Error(resp.error));
            } else {
              resolve(resp);
            }
          });
        });

        if (!response?.dataUrl) {
          throw new Error('截图失败：未获取到图像数据');
        }

        // Crop the captured image
        const croppedDataUrl = await this.cropImage(
          response.dataUrl,
          x, y, w, h
        );

        this.exit();

        // OCR the screenshot, then send text to AI
        if (window.__lovely.chatPanel && window.__lovely.ocrEngine) {
          window.__lovely.chatPanel.openWithOCR(croppedDataUrl);
        } else if (window.__lovely.chatPanel) {
          // Fallback: send image directly if OCR not available
          window.__lovely.chatPanel.open({
            type: 'image',
            imageData: croppedDataUrl,
            content: '这是一道题目的截图，请直接给出答案，只输出答案，不要解释。',
          });
        }
      } catch (err) {
        this.exit();
        console.error('LovelyPlugin screenshot error:', err);

        if (window.__lovely.chatPanel) {
          window.__lovely.chatPanel.open({
            type: 'text',
            content: `截图失败：${err.message}`,
            context: '截图错误',
          });
        }
      }
    }

    /**
     * Crop a region from the full tab screenshot.
     * Accounts for devicePixelRatio.
     */
    cropImage(dataUrl, x, y, w, h) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const dpr = window.devicePixelRatio || 1;
          const canvas = document.createElement('canvas');
          canvas.width = w * dpr;
          canvas.height = h * dpr;

          const ctx = canvas.getContext('2d');
          ctx.drawImage(
            img,
            x * dpr, y * dpr, w * dpr, h * dpr, // source rect
            0, 0, w * dpr, h * dpr               // dest rect
          );

          resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = () => reject(new Error('图像加载失败'));
        img.src = dataUrl;
      });
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.Screenshot = Screenshot;
})();
