// LovelyPlugin - Background Service Worker

// Handle keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;

  const action =
    command === 'take-screenshot' ? 'enter-screenshot-mode' :
    command === 'pick-element' ? 'enter-picker-mode' : null;
  if (!action) return;

  safeSendMessage(tab.id, { action });
});

/**
 * Send a message to a tab's content script, swallowing "no receiver" errors
 * that occur on chrome:// pages, web store, or freshly-loaded extensions.
 */
function safeSendMessage(tabId, payload) {
  try {
    chrome.tabs.sendMessage(tabId, payload, () => {
      if (chrome.runtime.lastError) {
        // Content script not available on this page - silently ignore
        const msg = chrome.runtime.lastError.message || '';
        if (!/Receiving end does not exist|Could not establish connection/.test(msg)) {
          console.warn('LovelyPlugin sendMessage error:', msg);
        }
      }
    });
  } catch (e) {
    // ignore
  }
}

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'capture-tab') {
    chrome.tabs.captureVisibleTab(null, { format: 'png' }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ dataUrl });
      }
    });
    return true;
  }

  if (message.action === 'open-options') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === 'enter-screenshot-from-popup') {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      if (tab?.id) {
        safeSendMessage(tab.id, { action: 'enter-screenshot-mode' });
        sendResponse({ ok: true });
      }
    });
    return true;
  }

  // ====== Umi-OCR: call local API (bypass CORS) ======
  if (message.action === 'umi-ocr') {
    (async () => {
      try {
        const resp = await fetch('http://127.0.0.1:1224/api/ocr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base64: message.base64,
            options: { 'data.format': 'text' },
          }),
        });

        if (!resp.ok) {
          sendResponse({ error: `Umi-OCR 请求失败 (${resp.status})` });
          return;
        }

        const data = await resp.json();

        if (data.code === 100) {
          // Success: data is the recognized text string
          sendResponse({ text: data.data || '' });
        } else if (data.code === 101) {
          sendResponse({ text: '', error: null }); // no text found
        } else {
          sendResponse({ error: `Umi-OCR 错误 (${data.code}): ${data.data || '未知错误'}` });
        }
      } catch (err) {
        sendResponse({
          error: `无法连接 Umi-OCR (127.0.0.1:1224)，请确认 Umi-OCR 已启动。\n${err.message}`,
        });
      }
    })();
    return true; // async
  }
});

// ====== Streaming AI chat via Port (bypass CORS) ======
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'lovely-ai-stream') return;

  let aborted = false;

  port.onDisconnect.addListener(() => {
    aborted = true;
  });

  port.onMessage.addListener(async (msg) => {
    if (msg.action !== 'stream-chat') return;

    const { apiUrl, apiKey, modelName, messages } = msg;

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelName,
          messages: messages,
          stream: true,
        }),
      });

      if (!response.ok) {
        const text = await response.text();
        let detail = '';
        try {
          const json = JSON.parse(text);
          detail = json.error?.message || text;
        } catch {
          detail = text;
        }
        port.postMessage({ type: 'error', error: `API 错误 (${response.status}): ${detail}` });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        if (aborted) {
          reader.cancel();
          return;
        }

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (aborted) return;
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;

          const data = trimmed.slice(5).trim();
          if (data === '[DONE]') {
            port.postMessage({ type: 'done' });
            return;
          }

          try {
            const parsed = JSON.parse(data);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) {
              port.postMessage({ type: 'chunk', content });
            }
          } catch {
            // skip malformed JSON
          }
        }
      }

      port.postMessage({ type: 'done' });
    } catch (err) {
      if (!aborted) {
        port.postMessage({ type: 'error', error: err.message });
      }
    }
  });
});
