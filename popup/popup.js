// popup/popup.js — 弹出面板逻辑

(async function () {
  'use strict';

  // ========== 快捷入口 ==========

  document.getElementById('quizBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('quiz/quiz.html') });
  });

  document.getElementById('statsBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('stats/stats.html') });
  });

  document.getElementById('optionsBtn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // ========== 待复习数量 ==========

  try {
    const dueRes = await chrome.runtime.sendMessage({ action: 'getDueItems', limit: 100 });
    if (dueRes.success && dueRes.data.length > 0) {
      const badge = document.getElementById('dueCount');
      badge.textContent = `${dueRes.data.length} 词待复习`;
      badge.classList.add('show');
    }
  } catch (e) {}

  // ========== 最近翻译列表 ==========

  const listEl = document.getElementById('historyList');

  try {
    const res = await chrome.runtime.sendMessage({ action: 'getRecentHistory', limit: 15 });
    if (res.success && res.data.length > 0) {
      listEl.innerHTML = '';
      for (const item of res.data) {
        const div = document.createElement('div');
        div.className = 'history-item';
        div.innerHTML = `
          <div class="history-word">${escapeHtml(item.sourceText)}</div>
          <div class="history-translation">${escapeHtml(item.translation)}</div>
          <div class="history-time">${formatTime(item.createdAt)}</div>
        `;
        listEl.appendChild(div);
      }
    } else {
      listEl.innerHTML = '<div class="empty">暂无翻译记录<br>选中网页文本即可开始翻译</div>';
    }
  } catch (err) {
    listEl.innerHTML = '<div class="empty">加载失败</div>';
  }

  // ========== 工具函数 ==========

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const now = new Date();
    const diffMs = now - d;
    const diffMin = Math.floor(diffMs / 60000);

    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin}分钟前`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}小时前`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay < 7) return `${diffDay}天前`;
    return d.toLocaleDateString('zh-CN');
  }
})();
