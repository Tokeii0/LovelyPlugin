// LovelyPlugin - Options Page

const form = document.getElementById('settings-form');
const apiUrlInput = document.getElementById('api-url');
const apiKeyInput = document.getElementById('api-key');
const modelInput = document.getElementById('model-name');
const modelDropdown = document.getElementById('model-dropdown');
const modelDropdownBtn = document.getElementById('model-dropdown-btn');
let availableModels = [];
const systemPromptInput = document.getElementById('system-prompt');
const toggleKeyBtn = document.getElementById('toggle-key');
const testBtn = document.getElementById('test-btn');
const refreshModelsBtn = document.getElementById('refresh-models-btn');
const refreshModelsLabel = document.getElementById('refresh-models-label');
const modelHint = document.getElementById('model-hint');
const statusMsg = document.getElementById('status-msg');

// Load saved settings
chrome.storage.sync.get(
  ['apiUrl', 'apiKey', 'modelName', 'systemPrompt'],
  (data) => {
    if (data.apiUrl) apiUrlInput.value = data.apiUrl;
    if (data.apiKey) apiKeyInput.value = data.apiKey;
    if (data.modelName) modelInput.value = data.modelName;
    if (data.systemPrompt) systemPromptInput.value = data.systemPrompt;

    // Auto-refresh models if URL + Key exist
    if (data.apiUrl && data.apiKey) {
      tryFetchModels(true); // silent = true
    }
  }
);

// Toggle API key visibility
toggleKeyBtn.addEventListener('click', () => {
  const isPassword = apiKeyInput.type === 'password';
  apiKeyInput.type = isPassword ? 'text' : 'password';
});

// Save settings
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const settings = {
    apiUrl: apiUrlInput.value.trim(),
    apiKey: apiKeyInput.value.trim(),
    modelName: modelInput.value.trim(),
    systemPrompt: systemPromptInput.value.trim(),
  };

  chrome.storage.sync.set(settings, () => {
    showStatus('success', '设置已保存');
  });
});

// Test connection
testBtn.addEventListener('click', async () => {
  const url = apiUrlInput.value.trim();
  const key = apiKeyInput.value.trim();
  const model = modelInput.value.trim();

  if (!url || !key || !model) {
    showStatus('error', '请先填写所有必填项');
    return;
  }

  showStatus('loading', '正在测试连接...');
  testBtn.disabled = true;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: model,
        messages: [{ role: 'user', content: 'Hi' }],
        max_tokens: 10,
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
      throw new Error(`HTTP ${response.status}: ${detail}`);
    }

    const data = await response.json();
    if (data.choices && data.choices.length > 0) {
      showStatus('success', `连接成功! 模型: ${data.model || model}`);
    } else {
      showStatus('error', '响应格式异常，请检查 API 地址');
    }
  } catch (err) {
    showStatus('error', `连接失败: ${err.message}`);
  } finally {
    testBtn.disabled = false;
  }
});

// Refresh models button
refreshModelsBtn.addEventListener('click', () => tryFetchModels(false));

// Auto-refresh when URL or Key changes and both are filled
let autoFetchTimer = null;
function scheduleAutoFetch() {
  clearTimeout(autoFetchTimer);
  autoFetchTimer = setTimeout(() => {
    if (apiUrlInput.value.trim() && apiKeyInput.value.trim()) {
      tryFetchModels(true);
    }
  }, 800);
}
apiUrlInput.addEventListener('input', scheduleAutoFetch);
apiKeyInput.addEventListener('input', scheduleAutoFetch);

/**
 * Derive /v1/models endpoint from the chat completions URL.
 *   http://host/v1/chat/completions  -> http://host/v1/models
 *   http://host/api/v1/chat/completions -> http://host/api/v1/models
 *   http://host/v1                   -> http://host/v1/models
 *   http://host/                     -> http://host/v1/models
 */
function deriveModelsUrl(chatUrl) {
  try {
    const u = new URL(chatUrl);
    let path = u.pathname;

    if (path.endsWith('/chat/completions')) {
      path = path.replace(/\/chat\/completions\/?$/, '/models');
    } else if (path.endsWith('/completions')) {
      path = path.replace(/\/completions\/?$/, '/models');
    } else if (path.endsWith('/models')) {
      // already correct
    } else {
      // strip trailing slash, append /models (or /v1/models if no /v1)
      path = path.replace(/\/$/, '');
      if (!/\/v\d+$/.test(path)) {
        path = path + '/v1/models';
      } else {
        path = path + '/models';
      }
    }

    u.pathname = path;
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

async function tryFetchModels(silent) {
  const url = apiUrlInput.value.trim();
  const key = apiKeyInput.value.trim();

  if (!url) {
    if (!silent) showStatus('error', '请先填写 API 地址');
    return;
  }
  if (!key) {
    if (!silent) showStatus('error', '请先填写 API Key');
    return;
  }

  const modelsUrl = deriveModelsUrl(url);
  if (!modelsUrl) {
    if (!silent) showStatus('error', '无法解析模型列表地址');
    return;
  }

  refreshModelsBtn.disabled = true;
  refreshModelsBtn.classList.add('loading');
  refreshModelsLabel.textContent = '拉取中...';
  if (!silent) showStatus('loading', `正在拉取模型列表: ${modelsUrl}`);

  try {
    const resp = await fetch(modelsUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
    });

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }

    const data = await resp.json();
    // OpenAI format: { data: [{ id: 'gpt-4o', ... }, ...] }
    // Some APIs: { models: [...] } or just an array
    let models = [];
    if (Array.isArray(data?.data)) {
      models = data.data.map((m) => m.id || m.name).filter(Boolean);
    } else if (Array.isArray(data?.models)) {
      models = data.models.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean);
    } else if (Array.isArray(data)) {
      models = data.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean);
    }

    if (models.length === 0) {
      throw new Error('响应中未找到模型列表');
    }

    availableModels = models.sort();
    renderDropdown(availableModels);

    // Auto-fill if empty
    if (!modelInput.value.trim()) {
      modelInput.value = availableModels[0];
    }

    modelHint.textContent = `已拉取 ${availableModels.length} 个模型，点击右侧 ▾ 展开列表`;
    if (!silent) showStatus('success', `拉取成功，共 ${models.length} 个模型`);
  } catch (err) {
    if (!silent) showStatus('error', `拉取模型列表失败: ${err.message}`);
  } finally {
    refreshModelsBtn.disabled = false;
    refreshModelsBtn.classList.remove('loading');
    refreshModelsLabel.textContent = '刷新列表';
  }
}

// ===== Custom model dropdown =====

function renderDropdown(list) {
  modelDropdown.innerHTML = '';

  if (!list || list.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = '暂无模型，请先刷新列表';
    modelDropdown.appendChild(empty);
    return;
  }

  const currentValue = modelInput.value.trim();
  list.forEach((id) => {
    const li = document.createElement('li');
    li.textContent = id;
    li.dataset.value = id;
    if (id === currentValue) li.classList.add('selected');
    li.addEventListener('click', () => {
      modelInput.value = id;
      closeDropdown();
    });
    modelDropdown.appendChild(li);
  });
}

function openDropdown() {
  if (availableModels.length === 0) {
    renderDropdown([]);
  } else {
    renderDropdown(filterModels(modelInput.value.trim()));
  }
  modelDropdown.hidden = false;
  modelDropdownBtn.classList.add('open');
}

function closeDropdown() {
  modelDropdown.hidden = true;
  modelDropdownBtn.classList.remove('open');
}

function filterModels(query) {
  if (!query) return availableModels;
  const q = query.toLowerCase();
  const filtered = availableModels.filter((m) => m.toLowerCase().includes(q));
  return filtered.length > 0 ? filtered : availableModels;
}

modelDropdownBtn.addEventListener('click', (e) => {
  e.preventDefault();
  if (modelDropdown.hidden) openDropdown();
  else closeDropdown();
});

modelInput.addEventListener('focus', () => {
  if (availableModels.length > 0) openDropdown();
});

modelInput.addEventListener('input', () => {
  if (availableModels.length > 0) {
    renderDropdown(filterModels(modelInput.value.trim()));
    modelDropdown.hidden = false;
    modelDropdownBtn.classList.add('open');
  }
});

// Close dropdown on outside click
document.addEventListener('mousedown', (e) => {
  if (!modelDropdown.contains(e.target) &&
      e.target !== modelInput &&
      e.target !== modelDropdownBtn &&
      !modelDropdownBtn.contains(e.target)) {
    closeDropdown();
  }
});

// Close on Escape
modelInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDropdown();
});

function showStatus(type, text) {
  statusMsg.hidden = false;
  statusMsg.className = `status-msg ${type}`;
  statusMsg.textContent = text;
  if (type !== 'loading') {
    setTimeout(() => {
      statusMsg.hidden = true;
    }, 4000);
  }
}
