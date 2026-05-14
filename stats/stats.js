// stats/stats.js — 学习进度统计页面

(async function () {
  'use strict';

  const indexRes = await chrome.runtime.sendMessage({ action: 'getHistoryIndex' });
  const index = indexRes.success ? indexRes.data : [];

  const { mastered_log } = await chrome.storage.local.get('mastered_log');
  const masteredLog = mastered_log || [];

  // ========== 统计概览 ==========

  const now = Date.now();
  const totalWords = index.length;
  const masteredWords = index.filter(i => i.mastered).length;
  const learningWords = totalWords - masteredWords;
  const dueWords = index.filter(i => !i.mastered && i.sm2.nextReviewAt <= now).length;

  document.getElementById('totalWords').textContent = totalWords;
  document.getElementById('masteredWords').textContent = masteredWords;
  document.getElementById('learningWords').textContent = learningWords;
  document.getElementById('dueWords').textContent = dueWords;

  // ========== 近期掌握 ==========

  const oneWeekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const oneMonthAgo = now - 30 * 24 * 60 * 60 * 1000;

  const weekMastered = masteredLog.filter(l => l.masteredAt >= oneWeekAgo).length;
  const monthMastered = masteredLog.filter(l => l.masteredAt >= oneMonthAgo).length;

  document.getElementById('weekMastered').textContent = weekMastered;
  document.getElementById('monthMastered').textContent = monthMastered;

  // ========== 学习曲线（近30天每日翻译数+掌握数）==========

  drawChart(index, masteredLog);

  // ========== 已掌握词汇列表 ==========

  const listEl = document.getElementById('masteredList');
  const masteredItems = index
    .filter(i => i.mastered)
    .sort((a, b) => (b.masteredAt || 0) - (a.masteredAt || 0));

  renderMasteredList(masteredItems);

  // 搜索过滤
  document.getElementById('searchInput').addEventListener('input', (e) => {
    const query = e.target.value.trim().toLowerCase();
    if (!query) {
      renderMasteredList(masteredItems);
    } else {
      const filtered = masteredItems.filter(
        item => item.sourceText.toLowerCase().includes(query) ||
                item.translation.toLowerCase().includes(query)
      );
      renderMasteredList(filtered);
    }
  });

  function renderMasteredList(items) {
    if (items.length === 0) {
      listEl.innerHTML = '<div class="empty-msg">暂无已掌握的词汇</div>';
      return;
    }
    listEl.innerHTML = '';
    items.forEach(item => {
      const div = document.createElement('div');
      div.className = 'word-item';
      div.innerHTML = `
        <div>
          <div class="word-text">${escapeHtml(item.sourceText)}</div>
          <div class="word-translation">${escapeHtml(item.translation)}</div>
        </div>
        <div class="word-date">${item.masteredAt ? formatDate(item.masteredAt) : ''}</div>
      `;
      listEl.appendChild(div);
    });
  }

  // ========== 学习曲线绘制 ==========

  function drawChart(index, masteredLog) {
    const canvas = document.getElementById('chartCanvas');
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;

    canvas.width = canvas.offsetWidth * dpr;
    canvas.height = 200 * dpr;
    ctx.scale(dpr, dpr);

    const width = canvas.offsetWidth;
    const height = 200;
    const padding = { top: 20, right: 16, bottom: 30, left: 40 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    // 近30天数据
    const days = 30;
    const dayMs = 24 * 60 * 60 * 1000;
    const todayStart = new Date().setHours(0, 0, 0, 0);

    const translatedPerDay = new Array(days).fill(0);
    const masteredPerDay = new Array(days).fill(0);

    index.forEach(item => {
      const dayIndex = Math.floor((todayStart - new Date(item.createdAt).setHours(0, 0, 0, 0)) / dayMs);
      if (dayIndex >= 0 && dayIndex < days) {
        translatedPerDay[days - 1 - dayIndex]++;
      }
    });

    masteredLog.forEach(item => {
      const dayIndex = Math.floor((todayStart - new Date(item.masteredAt).setHours(0, 0, 0, 0)) / dayMs);
      if (dayIndex >= 0 && dayIndex < days) {
        masteredPerDay[days - 1 - dayIndex]++;
      }
    });

    const maxVal = Math.max(...translatedPerDay, ...masteredPerDay, 1);

    // 背景
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);

    // Y轴网格
    ctx.strokeStyle = '#f0f0f0';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding.top + (chartH / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();

      ctx.fillStyle = '#aaa';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(Math.round(maxVal * (4 - i) / 4), padding.left - 6, y + 4);
    }

    // 绘制折线
    function drawLine(data, color) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      data.forEach((val, i) => {
        const x = padding.left + (chartW / (days - 1)) * i;
        const y = padding.top + chartH - (val / maxVal) * chartH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    drawLine(translatedPerDay, '#4A90D9');
    drawLine(masteredPerDay, '#27AE60');

    // X轴标签
    ctx.fillStyle = '#aaa';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    [0, 7, 14, 21, 29].forEach(i => {
      const x = padding.left + (chartW / (days - 1)) * i;
      const date = new Date(todayStart - (days - 1 - i) * dayMs);
      ctx.fillText(`${date.getMonth() + 1}/${date.getDate()}`, x, height - 8);
    });

    // 图例
    ctx.fillStyle = '#4A90D9';
    ctx.fillRect(padding.left, height - 22, 10, 3);
    ctx.fillStyle = '#666';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('翻译', padding.left + 14, height - 18);

    ctx.fillStyle = '#27AE60';
    ctx.fillRect(padding.left + 60, height - 22, 10, 3);
    ctx.fillStyle = '#666';
    ctx.fillText('掌握', padding.left + 74, height - 18);
  }

  // ========== 工具 ==========

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function formatDate(ts) {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }
})();
