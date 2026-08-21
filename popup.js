'use strict';

/* GitHub 实时翻译 (DeepSeek) — 设置弹窗逻辑 */

const STORAGE_KEY = 'gtSettings';
const DEFAULTS = { apiKey: '', targetLang: 'zh-CN', auto: true, mode: 'tr' };

const $ = (s) => document.querySelector(s);

let currentMode = 'tr';

function setMsg(text, kind) {
  const el = $('#msg');
  el.textContent = text;
  el.className = kind || '';
}

function load() {
  chrome.storage.local.get(STORAGE_KEY, ({ gtSettings }) => {
    const s = { ...DEFAULTS, ...(gtSettings || {}) };
    currentMode = s.mode || 'tr';
    $('#apiKey').value = s.apiKey || '';
    $('#targetLang').value = s.targetLang || 'zh-CN';
    $('#display').value = s.display || 'dual';
    $('#auto').checked = !!s.auto;
  });
}

function save(cb) {
  const s = {
    apiKey: $('#apiKey').value.trim(),
    targetLang: $('#targetLang').value,
    display: $('#display').value,
    auto: $('#auto').checked,
    mode: currentMode
  };
  chrome.storage.local.set({ [STORAGE_KEY]: s }, cb);
}

$('#save').addEventListener('click', () => {
  save(() => setMsg('✓ 已保存，打开的 GitHub 页面将自动生效', 'ok'));
});

$('#test').addEventListener('click', () => {
  const key = $('#apiKey').value.trim();
  if (!key) { setMsg('请先填写 API Key', 'err'); return; }
  setMsg('保存并测试中…');
  save(() => {
    chrome.runtime.sendMessage(
      {
        type: 'gt:translate',
        texts: ['Hello, welcome to GitHub!', 'This text is translated in real time.']
      },
      (resp) => {
        if (chrome.runtime.lastError) {
          setMsg('错误：' + chrome.runtime.lastError.message, 'err');
          return;
        }
        if (!resp || !resp.ok) {
          setMsg('失败：' + ((resp && resp.error) || '未知错误'), 'err');
          return;
        }
        const first = (resp.translations && resp.translations[0]) || '';
        setMsg('✓ 连接成功！\n示例译文：' + first, 'ok');
      }
    );
  });
});

load();
