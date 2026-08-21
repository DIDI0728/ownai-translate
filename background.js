'use strict';

/* GitHub 实时翻译 (DeepSeek) — 后台 Service Worker
 * 负责调用 DeepSeek API（在扩展后台发起请求，避免页面 CORS 限制）。
 * API Key 只从 chrome.storage.local 读取，绝不写入代码或日志。 */

const STORAGE_KEY = 'gtSettings';
const DEFAULT_SETTINGS = { apiKey: '', targetLang: 'zh-CN', auto: true, mode: 'tr' };

const LANG_NAMES = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  ru: 'Русский',
  pt: 'Português',
  it: 'Italiano'
};

function buildSystemPrompt(lang) {
  const name = LANG_NAMES[lang] || lang;
  return [
    'You are a professional translator for GitHub pages.',
    `Translate each text item in the user's JSON array into ${name}.`,
    'Rules:',
    '1. Keep code, identifiers, file paths, URLs, usernames, version numbers and technical terms unchanged.',
    '2. Each translated item must be accurate and natural in the target language.',
    '3. If an item is pure symbols/numbers or is already in the target language, return it unchanged.',
    '4. The number and order of items must match the input exactly.',
    'Reply with ONLY a JSON object of the exact shape: {"translations": ["...", "..."]}. No other text.'
  ].join('\n');
}

async function doTranslate(texts, targetLang, apiKey) {
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: buildSystemPrompt(targetLang) },
        { role: 'user', content: JSON.stringify(texts) }
      ],
      temperature: 0.5,
      max_tokens: 4096,
      response_format: { type: 'json_object' }
    })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error((data.error && data.error.message) || `HTTP ${res.status}`);
  }

  const content =
    data.choices &&
    data.choices[0] &&
    data.choices[0].message &&
    data.choices[0].message.content;
  if (!content) throw new Error('API 返回为空');

  let arr = null;
  try {
    arr = JSON.parse(content).translations;
  } catch (e) {
    const m = content.match(/\[[\s\S]*\]/);
    if (m) {
      try { arr = JSON.parse(m[0]); } catch (e2) { /* 交给下方校验 */ }
    }
  }
  if (!Array.isArray(arr)) throw new Error('无法解析翻译结果');
  return arr;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'gt:translate') return;

  chrome.storage.local.get(STORAGE_KEY, async ({ gtSettings }) => {
    const s = { ...DEFAULT_SETTINGS, ...(gtSettings || {}) };
    if (!s.apiKey) {
      sendResponse({ ok: false, error: 'NO_KEY' });
      return;
    }
    try {
      const translations = await doTranslate(msg.texts || [], s.targetLang, s.apiKey);
      sendResponse({ ok: true, translations });
    } catch (err) {
      sendResponse({ ok: false, error: (err && err.message) || String(err) });
    }
  });

  return true; // 异步 sendResponse
});
