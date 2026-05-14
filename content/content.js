// content/content.js — 内容脚本：选词检测、翻译图标、结果气泡

(function () {
  'use strict';

  let shadowHost = null;
  let shadowRoot = null;
  let iconEl = null;
  let bubbleEl = null;
  let currentSelection = '';

  // ========== 初始化 Shadow DOM 容器 ==========

  function initShadowDOM() {
    if (shadowHost) return;

    shadowHost = document.createElement('div');
    shadowHost.id = 'translator-ext-host';
    shadowHost.style.cssText = 'position:absolute;top:0;left:0;z-index:2147483647;';
    document.body.appendChild(shadowHost);

    shadowRoot = shadowHost.attachShadow({ mode: 'closed' });

    // 注入样式
    const style = document.createElement('style');
    style.textContent = getStyles();
    shadowRoot.appendChild(style);
  }

  function getStyles() {
    return `
      .translate-icon {
        position: fixed;
        width: 28px;
        height: 28px;
        background: #4A90D9;
        border-radius: 50%;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 8px rgba(0,0,0,0.2);
        transition: transform 0.15s ease;
        z-index: 2147483647;
        pointer-events: auto;
      }
      .translate-icon:hover {
        transform: scale(1.1);
      }
      .translate-icon svg {
        width: 16px;
        height: 16px;
        fill: white;
      }

      .translate-bubble {
        position: fixed;
        max-width: 380px;
        min-width: 260px;
        background: #fff;
        border-radius: 10px;
        box-shadow: 0 4px 24px rgba(0,0,0,0.15);
        padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
        line-height: 1.5;
        color: #333;
        z-index: 2147483647;
        animation: fadeIn 0.2s ease;
        pointer-events: auto;
      }
      @keyframes fadeIn {
        from { opacity: 0; transform: translateY(-4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .bubble-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: 8px;
      }
      .bubble-source {
        font-size: 13px;
        color: #666;
        font-style: italic;
        word-break: break-word;
        flex: 1;
      }
      .bubble-close {
        cursor: pointer;
        width: 20px;
        height: 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        flex-shrink: 0;
        margin-left: 8px;
      }
      .bubble-close:hover {
        background: #f0f0f0;
      }

      .bubble-translation {
        font-size: 16px;
        font-weight: 600;
        color: #1a1a1a;
        margin-bottom: 10px;
        padding-bottom: 10px;
        border-bottom: 1px solid #eee;
      }

      .bubble-section {
        margin-bottom: 8px;
      }
      .bubble-label {
        font-size: 11px;
        font-weight: 600;
        color: #4A90D9;
        text-transform: uppercase;
        margin-bottom: 2px;
      }
      .bubble-text {
        font-size: 13px;
        color: #555;
      }

      .bubble-examples {
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px solid #f0f0f0;
      }
      .bubble-example {
        font-size: 12px;
        color: #666;
        font-style: italic;
        margin-bottom: 4px;
        padding-left: 8px;
        border-left: 2px solid #4A90D9;
      }

      .bubble-loading {
        display: flex;
        align-items: center;
        gap: 8px;
        color: #888;
      }
      .bubble-loading .spinner {
        width: 16px;
        height: 16px;
        border: 2px solid #ddd;
        border-top-color: #4A90D9;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin {
        to { transform: rotate(360deg); }
      }

      .bubble-error {
        color: #E74C3C;
        font-size: 13px;
      }
    `;
  }

  // ========== 翻译图标 ==========

  function showIcon(x, y) {
    hideIcon();
    initShadowDOM();

    iconEl = document.createElement('div');
    iconEl.className = 'translate-icon';
    iconEl.style.left = `${x + 5}px`;
    iconEl.style.top = `${y - 35}px`;
    iconEl.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0014.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>`;
    iconEl.addEventListener('click', onIconClick);
    shadowRoot.appendChild(iconEl);
  }

  function hideIcon() {
    if (iconEl) {
      iconEl.remove();
      iconEl = null;
    }
  }

  function onIconClick(e) {
    e.stopPropagation();
    e.preventDefault();
    hideIcon();
    doTranslate(currentSelection);
  }

  // ========== 翻译气泡 ==========

  function showBubble(x, y) {
    hideBubble();
    initShadowDOM();

    bubbleEl = document.createElement('div');
    bubbleEl.className = 'translate-bubble';

    // 计算位置（避免超出视口）
    const maxX = window.innerWidth - 400;
    const maxY = window.innerHeight - 300;
    bubbleEl.style.left = `${Math.min(x, maxX)}px`;
    bubbleEl.style.top = `${Math.min(y + 10, maxY)}px`;

    shadowRoot.appendChild(bubbleEl);
    return bubbleEl;
  }

  function hideBubble() {
    if (bubbleEl) {
      bubbleEl.remove();
      bubbleEl = null;
    }
  }

  function renderLoading(bubble) {
    bubble.innerHTML = `
      <div class="bubble-loading">
        <div class="spinner"></div>
        <span>正在翻译...</span>
      </div>
    `;
  }

  function renderResult(bubble, sourceText, data) {
    let html = `
      <div class="bubble-header">
        <div class="bubble-source">${escapeHtml(sourceText)}</div>
        <div class="bubble-close" id="closeBubble">&times;</div>
      </div>
      <div class="bubble-translation">${escapeHtml(data.translation)}</div>
    `;

    if (data.grammar) {
      html += `
        <div class="bubble-section">
          <div class="bubble-label">语法</div>
          <div class="bubble-text">${escapeHtml(data.grammar)}</div>
        </div>
      `;
    }

    if (data.usage) {
      html += `
        <div class="bubble-section">
          <div class="bubble-label">使用场景</div>
          <div class="bubble-text">${escapeHtml(data.usage)}</div>
        </div>
      `;
    }

    if (data.examples && data.examples.length > 0) {
      html += `<div class="bubble-examples">`;
      for (const ex of data.examples) {
        html += `<div class="bubble-example">${escapeHtml(ex)}</div>`;
      }
      html += `</div>`;
    }

    bubble.innerHTML = html;
    bubble.querySelector('#closeBubble')?.addEventListener('click', hideBubble);
  }

  function renderError(bubble, errorMsg) {
    bubble.innerHTML = `
      <div class="bubble-header">
        <div class="bubble-source">翻译失败</div>
        <div class="bubble-close" id="closeBubble">&times;</div>
      </div>
      <div class="bubble-error">${escapeHtml(errorMsg)}</div>
    `;
    bubble.querySelector('#closeBubble')?.addEventListener('click', hideBubble);
  }

  // ========== 翻译调用 ==========

  async function doTranslate(text) {
    if (!text || !text.trim()) return;

    const sel = window.getSelection();
    let x = 100, y = 100;
    if (sel && sel.rangeCount > 0) {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      x = rect.left;
      y = rect.bottom;
    }

    const bubble = showBubble(x, y);
    renderLoading(bubble);

    try {
      const response = await chrome.runtime.sendMessage({
        action: 'translate',
        text: text.trim()
      });

      if (response.success) {
        renderResult(bubble, text.trim(), response.data);
      } else {
        renderError(bubble, response.error || '翻译失败');
      }
    } catch (err) {
      renderError(bubble, err.message || '连接失败');
    }
  }

  // ========== 事件监听 ==========

  let debounceTimer = null;

  document.addEventListener('mouseup', (e) => {
    // 忽略在我们自己的元素上的点击
    if (shadowHost && shadowHost.contains(e.target)) return;

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      const sel = window.getSelection();
      const text = sel?.toString().trim();

      if (!text || text.length < 2 || text.length > 500) {
        hideIcon();
        return;
      }

      currentSelection = text;

      // 获取设置判断是自动翻译还是显示图标
      try {
        const response = await chrome.runtime.sendMessage({ action: 'getSettings' });
        const settings = response?.data;

        if (settings?.behavior?.autoTranslate) {
          doTranslate(text);
        } else if (settings?.behavior?.showIcon !== false) {
          const rect = sel.getRangeAt(0).getBoundingClientRect();
          showIcon(rect.right, rect.top);
        }
      } catch (err) {
        // 默认显示图标
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        showIcon(rect.right, rect.top);
      }
    }, 200);
  });

  // 点击空白区域关闭
  document.addEventListener('mousedown', (e) => {
    if (shadowHost && shadowHost.contains(e.target)) return;
    hideIcon();
    hideBubble();
  });

  // 滚动时关闭
  document.addEventListener('scroll', () => {
    hideIcon();
    hideBubble();
  }, { passive: true });

  // ========== 接收来自 background 的消息 ==========

  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'showTranslation') {
      const sel = window.getSelection();
      let x = 100, y = 100;
      if (sel && sel.rangeCount > 0) {
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        x = rect.left;
        y = rect.bottom;
      }
      const bubble = showBubble(x, y);
      renderResult(bubble, message.data.sourceText, message.data);
    } else if (message.action === 'showError') {
      const sel = window.getSelection();
      let x = 100, y = 100;
      if (sel && sel.rangeCount > 0) {
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        x = rect.left;
        y = rect.bottom;
      }
      const bubble = showBubble(x, y);
      renderError(bubble, message.error);
    }
  });

  // ========== 工具函数 ==========

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
})();
