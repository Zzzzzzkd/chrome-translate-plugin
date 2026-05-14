// lib/api.js — 大模型 API 调用封装（OpenAI 兼容格式）

import { isWord } from './utils.js';

/**
 * 获取 API 配置
 */
async function getApiConfig() {
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings || !settings.api || !settings.api.apiKey) {
    throw new Error('请先在设置页面配置 API 信息');
  }
  return settings.api;
}

/**
 * 构建翻译 prompt
 */
function buildPrompt(text) {
  const trimmed = text.trim();
  const wordMode = isWord(trimmed);

  if (wordMode) {
    return {
      system: '你是一个专业的英语学习助手。用户会给你一个英文单词，请返回JSON格式的详细解析。只返回JSON，不要返回其他内容。',
      user: `请翻译并解析以下英文单词：「${trimmed}」

返回如下JSON格式：
{
  "translation": "中文翻译（如有多个含义用分号分隔）",
  "grammar": "词性说明（如 noun, verb, adjective 等）",
  "usage": "常见搭配和使用场景说明",
  "examples": ["包含该单词的英文例句1", "例句2"]
}`
    };
  } else {
    return {
      system: '你是一个专业的英语学习助手。用户会给你一个英文句子或短语，请返回JSON格式的详细解析。只返回JSON，不要返回其他内容。',
      user: `请翻译并解析以下英文内容：「${trimmed}」

返回如下JSON格式：
{
  "translation": "中文翻译",
  "grammar": "关键语法点说明（如时态、从句类型、特殊句式等）",
  "usage": "该表达的使用场景和语境说明",
  "examples": ["类似的英文表达或该句式的其他例句1", "例句2"]
}`
    };
  }
}

/**
 * 解析大模型返回的 JSON 内容
 * 处理模型可能包裹的 markdown 代码块
 */
function parseResponse(content) {
  let text = content.trim();
  // 去除 markdown 代码块包裹
  if (text.startsWith('```json')) {
    text = text.slice(7);
  } else if (text.startsWith('```')) {
    text = text.slice(3);
  }
  if (text.endsWith('```')) {
    text = text.slice(0, -3);
  }
  text = text.trim();

  try {
    const result = JSON.parse(text);
    return {
      translation: result.translation || '',
      grammar: result.grammar || '',
      usage: result.usage || '',
      examples: Array.isArray(result.examples) ? result.examples : []
    };
  } catch (e) {
    // 如果 JSON 解析失败，把整个内容当作纯翻译
    return {
      translation: content.trim(),
      grammar: '',
      usage: '',
      examples: []
    };
  }
}

/**
 * 调用大模型进行翻译
 * @param {string} text - 要翻译的英文文本
 * @returns {Promise<{translation, grammar, usage, examples}>}
 */
export async function translate(text) {
  const config = await getApiConfig();
  const prompt = buildPrompt(text);

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: prompt.system },
        { role: 'user', content: prompt.user }
      ],
      max_tokens: config.maxTokens || 1024,
      temperature: config.temperature || 0.3,
      stream: false
    })
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`API 请求失败 (${response.status}): ${errBody}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('API 返回内容为空');
  }

  return parseResponse(content);
}

/**
 * 测试 API 连通性
 */
export async function testConnection() {
  const config = await getApiConfig();

  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'user', content: '请回复"连接成功"' }
      ],
      max_tokens: 20,
      temperature: 0
    })
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`连接失败 (${response.status}): ${errBody}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '连接成功';
}
