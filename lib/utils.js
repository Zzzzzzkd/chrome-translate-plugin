// lib/utils.js — 通用工具函数

/**
 * 生成 UUID v4
 */
export function generateId() {
  return crypto.randomUUID();
}

/**
 * 获取当前月份分片键名，如 "history_2024_11"
 */
export function getShardKey(timestamp = Date.now()) {
  const d = new Date(timestamp);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `history_${year}_${month}`;
}

/**
 * 格式化时间戳为可读日期
 */
export function formatDate(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * 判断文本是否为单词（非句子）
 * 简单判断：无空格或仅含连字符视为单词
 */
export function isWord(text) {
  return /^[a-zA-Z]+(-[a-zA-Z]+)*$/.test(text.trim());
}

/**
 * 截断文本到指定长度
 */
export function truncate(text, maxLen = 50) {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + '...';
}
