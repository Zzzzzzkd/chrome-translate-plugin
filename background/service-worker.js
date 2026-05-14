// background/service-worker.js — 后台服务：消息中枢、API调用、右键菜单

import { translate, testConnection } from '../lib/api.js';
import { generateId, getShardKey } from '../lib/utils.js';

// ========== 右键菜单 ==========

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'translate-selection',
    title: '翻译「%s」',
    contexts: ['selection']
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'translate-selection' && info.selectionText) {
    try {
      const result = await translate(info.selectionText);
      const record = await saveTranslation(info.selectionText, result, tab?.url, tab?.title);
      // 发送结果到 content script 展示
      chrome.tabs.sendMessage(tab.id, {
        action: 'showTranslation',
        data: { ...result, sourceText: info.selectionText, id: record.id }
      });
    } catch (err) {
      chrome.tabs.sendMessage(tab.id, {
        action: 'showError',
        error: err.message
      });
    }
  }
});

// ========== 消息监听 ==========

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse).catch(err => {
    sendResponse({ success: false, error: err.message });
  });
  return true; // 保持异步通道
});

async function handleMessage(message, sender) {
  switch (message.action) {
    case 'translate': {
      const result = await translate(message.text);
      const tab = sender.tab;
      const record = await saveTranslation(message.text, result, tab?.url, tab?.title);
      return { success: true, data: { ...result, id: record.id } };
    }

    case 'testConnection': {
      const reply = await testConnection();
      return { success: true, data: reply };
    }

    case 'getSettings': {
      const { settings } = await chrome.storage.local.get('settings');
      return { success: true, data: settings || getDefaultSettings() };
    }

    case 'saveSettings': {
      await chrome.storage.local.set({ settings: message.settings });
      return { success: true };
    }

    case 'getRecentHistory': {
      const limit = message.limit || 10;
      const items = await getRecentHistory(limit);
      return { success: true, data: items };
    }

    case 'getFullRecord': {
      const record = await getFullRecord(message.id, message.shardKey);
      return { success: true, data: record };
    }

    case 'deleteRecord': {
      await deleteRecord(message.id);
      return { success: true };
    }

    case 'markMastered': {
      await markMastered(message.id);
      return { success: true };
    }

    case 'getHistoryIndex': {
      const { history_index } = await chrome.storage.local.get('history_index');
      return { success: true, data: history_index || [] };
    }

    case 'updateSM2': {
      await updateSM2(message.id, message.sm2);
      return { success: true };
    }

    case 'exportData': {
      const data = await exportAllData();
      return { success: true, data };
    }

    case 'importData': {
      await importData(message.data);
      return { success: true };
    }

    case 'getDueItems': {
      const items = await getDueItems(message.limit || 20);
      return { success: true, data: items };
    }

    default:
      return { success: false, error: `未知操作: ${message.action}` };
  }
}

// ========== 数据存储 ==========

function getDefaultSettings() {
  return {
    api: { baseUrl: '', apiKey: '', model: '', maxTokens: 1024, temperature: 0.3 },
    behavior: { autoTranslate: false, showIcon: true },
    drive: { lastSyncAt: null, autoSync: false }
  };
}

async function saveTranslation(sourceText, result, sourceUrl, pageTitle) {
  const { history_index } = await chrome.storage.local.get('history_index');
  const index = history_index || [];

  // 去重：如果同一原文已存在，更新时间但不创建新记录
  const existing = index.find(item => item.sourceText === sourceText.trim());
  if (existing) {
    existing.createdAt = Date.now();
    existing.translation = result.translation;
    await chrome.storage.local.set({ history_index: index });
    // 更新分片中的完整数据
    const { [existing.shardKey]: shard } = await chrome.storage.local.get(existing.shardKey);
    if (shard && shard[existing.id]) {
      shard[existing.id] = {
        ...shard[existing.id],
        ...result,
        sourceUrl: sourceUrl || shard[existing.id].sourceUrl,
        pageTitle: pageTitle || shard[existing.id].pageTitle,
        createdAt: Date.now()
      };
      await chrome.storage.local.set({ [existing.shardKey]: shard });
    }
    return existing;
  }

  // 新记录
  const id = generateId();
  const shardKey = getShardKey();
  const now = Date.now();

  const indexEntry = {
    id,
    sourceText: sourceText.trim(),
    translation: result.translation,
    createdAt: now,
    shardKey,
    sm2: {
      repetition: 0,
      easeFactor: 2.5,
      interval: 0,
      nextReviewAt: now, // 立即可复习
      lastReviewAt: null
    },
    mastered: false,
    masteredAt: null
  };

  index.push(indexEntry);
  await chrome.storage.local.set({ history_index: index });

  // 写入分片
  const { [shardKey]: shard } = await chrome.storage.local.get(shardKey);
  const shardData = shard || {};
  shardData[id] = {
    id,
    sourceText: sourceText.trim(),
    translation: result.translation,
    grammar: result.grammar,
    usage: result.usage,
    examples: result.examples,
    sourceUrl: sourceUrl || '',
    pageTitle: pageTitle || '',
    createdAt: now
  };
  await chrome.storage.local.set({ [shardKey]: shardData });

  // 更新 badge
  updateBadge();

  return indexEntry;
}

async function getRecentHistory(limit) {
  const { history_index } = await chrome.storage.local.get('history_index');
  if (!history_index || history_index.length === 0) return [];

  return history_index
    .filter(item => !item.mastered)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}

async function getFullRecord(id, shardKey) {
  const { [shardKey]: shard } = await chrome.storage.local.get(shardKey);
  return shard?.[id] || null;
}

async function deleteRecord(id) {
  const { history_index } = await chrome.storage.local.get('history_index');
  if (!history_index) return;

  const itemIndex = history_index.findIndex(item => item.id === id);
  if (itemIndex === -1) return;

  const item = history_index[itemIndex];
  // 从索引中移除
  history_index.splice(itemIndex, 1);
  await chrome.storage.local.set({ history_index });

  // 从分片中移除
  const { [item.shardKey]: shard } = await chrome.storage.local.get(item.shardKey);
  if (shard && shard[id]) {
    delete shard[id];
    await chrome.storage.local.set({ [item.shardKey]: shard });
  }

  updateBadge();
}

async function markMastered(id) {
  const { history_index } = await chrome.storage.local.get('history_index');
  if (!history_index) return;

  const item = history_index.find(item => item.id === id);
  if (!item) return;

  item.mastered = true;
  item.masteredAt = Date.now();
  await chrome.storage.local.set({ history_index });

  // 更新 mastered_log
  const { mastered_log } = await chrome.storage.local.get('mastered_log');
  const log = mastered_log || [];
  log.push({
    id: item.id,
    sourceText: item.sourceText,
    translation: item.translation,
    masteredAt: item.masteredAt
  });
  await chrome.storage.local.set({ mastered_log });

  updateBadge();
}

async function updateSM2(id, sm2Data) {
  const { history_index } = await chrome.storage.local.get('history_index');
  if (!history_index) return;

  const item = history_index.find(item => item.id === id);
  if (!item) return;

  item.sm2 = sm2Data;
  await chrome.storage.local.set({ history_index });
}

async function getDueItems(limit) {
  const { history_index } = await chrome.storage.local.get('history_index');
  if (!history_index) return [];

  const now = Date.now();
  const dueItems = history_index
    .filter(item => !item.mastered && item.sm2.nextReviewAt <= now)
    .sort((a, b) => a.sm2.nextReviewAt - b.sm2.nextReviewAt)
    .slice(0, limit);

  // 获取完整数据
  const results = [];
  for (const item of dueItems) {
    const { [item.shardKey]: shard } = await chrome.storage.local.get(item.shardKey);
    if (shard && shard[item.id]) {
      results.push({ ...shard[item.id], sm2: item.sm2 });
    }
  }
  return results;
}

async function exportAllData() {
  const all = await chrome.storage.local.get(null);
  return all;
}

async function importData(data) {
  const { history_index: existingIndex } = await chrome.storage.local.get('history_index');
  const existing = existingIndex || [];
  const existingIds = new Set(existing.map(item => item.id));

  const importIndex = data.history_index || [];
  for (const item of importIndex) {
    if (!existingIds.has(item.id)) {
      existing.push(item);
    }
  }
  await chrome.storage.local.set({ history_index: existing });

  // 合并各分片
  for (const key of Object.keys(data)) {
    if (key.startsWith('history_') && key !== 'history_index') {
      const { [key]: existingShard } = await chrome.storage.local.get(key);
      const merged = { ...(existingShard || {}), ...data[key] };
      await chrome.storage.local.set({ [key]: merged });
    }
  }

  // 合并 mastered_log
  if (data.mastered_log) {
    const { mastered_log } = await chrome.storage.local.get('mastered_log');
    const existingLog = mastered_log || [];
    const logIds = new Set(existingLog.map(l => l.id));
    for (const entry of data.mastered_log) {
      if (!logIds.has(entry.id)) {
        existingLog.push(entry);
      }
    }
    await chrome.storage.local.set({ mastered_log: existingLog });
  }

  updateBadge();
}

// ========== Badge ==========

async function updateBadge() {
  const { history_index } = await chrome.storage.local.get('history_index');
  if (!history_index) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  const now = Date.now();
  const dueCount = history_index.filter(
    item => !item.mastered && item.sm2.nextReviewAt <= now
  ).length;

  if (dueCount > 0) {
    chrome.action.setBadgeText({ text: String(dueCount > 99 ? '99+' : dueCount) });
    chrome.action.setBadgeBackgroundColor({ color: '#E74C3C' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// 定时更新 badge（每小时检查一次）
chrome.alarms.create('updateBadge', { periodInMinutes: 60 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'updateBadge') {
    updateBadge();
  }
});

// 初始化时更新 badge
updateBadge();
