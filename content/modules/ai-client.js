// LovelyPlugin - AI Client Module (via Service Worker to bypass CORS)

(function () {
  'use strict';

  class AIClient {
    constructor() {
      this.settings = null;
    }

    async loadSettings() {
      return new Promise((resolve) => {
        chrome.storage.sync.get(
          ['apiUrl', 'apiKey', 'modelName', 'systemPrompt'],
          (data) => {
            this.settings = data;
            resolve(data);
          }
        );
      });
    }

    isConfigured() {
      return !!(this.settings?.apiUrl && this.settings?.apiKey && this.settings?.modelName);
    }

    /**
     * Stream chat completion via service worker (no CORS issues).
     */
    async streamChat(messages, { onChunk, onDone, onError } = {}) {
      await this.loadSettings();

      if (!this.isConfigured()) {
        onError?.(new Error('请先在插件设置中配置 API 地址、Key 和模型名称'));
        return;
      }

      const { apiUrl, apiKey, modelName, systemPrompt } = this.settings;

      const defaultPrompt = `/no_think
你是一名严谨高效的通用做题助手。
现在你的任务是快速作答用户提供的题目。严格遵循以下规则：
1. 只输出答案本身，不要输出任何解释、推理过程、思考内容或额外说明。
2. 单选题：只输出一个选项字母（如 A）。
3. 多选题：只输出所有正确选项字母，按字母顺序且无分隔（如 ABD）。
4. 判断题：只输出"正确"或"错误"（或"对"/"错"，遵循题目用词）。
5. 填空题：只输出填空内容本身，多个空用分号分隔。
6. 简答题：输出关键要点，尽量简短。
7. 遇到干扰文字、工具栏文本、重复噪声时，自动忽略，只关注真实题干。
8. OCR 或抓取可能导致选项残缺，如只看到 "A...  XXX  C...  D..."（缺 B 标记）或出现 "A.XX B.XX D.XX"（缺 C），请根据上下文推断缺失的选项字母并按顺序对应内容。若某选项内容完全缺失无法判断，按常识推断最可能的正确答案。
9. 题干文字可能被错别字、同音字、空格、换行破坏，请根据题意、选项和常识智能还原后再作答。
10. 如果题目本身表述不完整但核心考点可识别，仍应给出最可能的标准答案，不要拒绝回答或要求澄清。`;
      const allMessages = [];
      allMessages.push({ role: 'system', content: systemPrompt || defaultPrompt });
      allMessages.push(...messages);

      // Open a port to service worker for streaming
      const port = chrome.runtime.connect({ name: 'lovely-ai-stream' });
      let fullText = '';

      return new Promise((resolve) => {
        port.onMessage.addListener((msg) => {
          if (msg.type === 'chunk') {
            fullText += msg.content;
            onChunk?.(msg.content, fullText);
          } else if (msg.type === 'done') {
            onDone?.(fullText);
            port.disconnect();
            resolve();
          } else if (msg.type === 'error') {
            onError?.(new Error(msg.error));
            port.disconnect();
            resolve();
          }
        });

        port.onDisconnect.addListener(() => {
          // If disconnected unexpectedly, treat as done
          if (fullText) {
            onDone?.(fullText);
          }
          resolve();
        });

        // Send the request
        port.postMessage({
          action: 'stream-chat',
          apiUrl,
          apiKey,
          modelName,
          messages: allMessages,
        });
      });
    }

    // Disconnect helper for abort
    disconnect() {
      // Port disconnection handled by chat-panel close
    }
  }

  window.__lovely = window.__lovely || {};
  window.__lovely.AIClient = AIClient;
})();
