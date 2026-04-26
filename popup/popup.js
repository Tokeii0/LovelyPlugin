// LovelyPlugin - Popup

const statusDot = document.getElementById('status-dot');
const modelInfo = document.getElementById('model-info');
const modelNameEl = document.getElementById('model-name');
const btnScreenshot = document.getElementById('btn-screenshot');
const btnSettings = document.getElementById('btn-settings');

// Load settings to show status
chrome.storage.sync.get(['apiUrl', 'apiKey', 'modelName'], (data) => {
  if (data.apiUrl && data.apiKey && data.modelName) {
    statusDot.classList.add('active');
    statusDot.title = '已配置';
    modelInfo.hidden = false;
    modelNameEl.textContent = data.modelName;
  } else {
    statusDot.title = '未配置 - 请先进入设置';
  }
});

// Screenshot button
btnScreenshot.addEventListener('click', () => {
  chrome.runtime.sendMessage({ action: 'enter-screenshot-from-popup' }, () => {
    window.close();
  });
});

// Settings button
btnSettings.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});
