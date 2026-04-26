// LovelyPlugin - OCR Module (via Umi-OCR local API)

(function () {
  'use strict';

  class OCREngine {
    constructor() {}

    /**
     * Recognize text from image via Umi-OCR (127.0.0.1:1224).
     * Request goes through service worker to bypass CORS.
     * @param {string} imageDataUrl - Base64 data URL (data:image/png;base64,...)
     * @param {Function} onProgress - Progress callback
     * @returns {Promise<string>} Recognized text
     */
    async recognize(imageDataUrl, onProgress) {
      onProgress?.('发送至 Umi-OCR...', 0.3);

      // Strip the data URI prefix, keep only base64 string
      const base64 = imageDataUrl.replace(/^data:image\/\w+;base64,/, '');

      return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
          {
            action: 'umi-ocr',
            base64: base64,
          },
          (resp) => {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
              return;
            }
            if (resp?.error) {
              reject(new Error(resp.error));
              return;
            }

            onProgress?.('识别完成', 1);
            resolve(resp?.text || '');
          }
        );
      });
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.OCREngine = OCREngine;
})();
