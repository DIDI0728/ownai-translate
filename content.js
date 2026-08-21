/* OwnAI Translate · 自有 AI 翻译 — 内容脚本
 *
 * 口号：用自己的 AI 翻译页面。
 * 支持任意网页：优先识别常见正文容器（博客 / 文档 / GitHub 等），
 * 找不到容器时兜底整页翻译（自动跳过导航、页脚、侧栏、表单等区域）。
 *
 * 两种显示模式（在设置弹窗中切换）：
 *   dual    （默认）双语对照：原文保留不动，译文块以新元素插入到原文下方
 *   replace         替换显示：译文替换原文，可点击右下角按钮切换原文/译文
 *
 * 自动跳过代码块、脚本、文件树、URL、文件名等不需要翻译的内容。 */
(() => {
  'use strict';

  const STORAGE_KEY = 'gtSettings';
  const DEFAULT_SETTINGS = {
    apiKey: '',
    targetLang: 'zh-CN',
    auto: true,
    mode: 'tr',      // replace 模式下的显示状态：tr=译文 orig=原文
    display: 'dual'  // dual=双语对照 replace=替换显示
  };

  // 已知的正文容器（GitHub + 常见博客/文档站点）；命中任一即翻译其内部内容
  const KNOWN_CONTAINERS = [
    '.markdown-body', '.markdown', '.prose',
    'article', 'main',
    '.post-content', '.entry-content', '.article-content', '.article-body',
    '.post-body', '.blog-post', '.rich-text', '.text-content', '.page-content',
    '#content',
    '.js-comment-body', '.comment-body', '.edit-comment-hide',
    '.js-issue-title', '.js-issue-title-link',
    '.discussion-item-title', '.timeline-comment-header-text'
  ];
  const KNOWN_CONTAINER_STR = KNOWN_CONTAINERS.join(',');

  // 需要跳过的区域：导航 / 页脚 / 侧栏 / 表单 / 弹窗等
  const SKIP_REGION_SELECTOR = [
    'header', 'footer', 'nav', 'aside', 'menu', 'dialog', 'form',
    '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]',
    '[role="complementary"]', '[role="menu"]',
    '.sidebar', '.menu', '.navbar', '.nav', '.header', '.footer',
    '.navigation', '.toc', '.breadcrumb', '.pagination',
    '.search', '.cookie-banner', '.modal'
  ].join(',');

  // 双语对照模式的「段落」级元素：译文按块插入到原文之后。
  // a/bdi 只有不在任何块内时才会命中，嵌套时优先交给外层块整体翻译。
  const BLOCK_SELECTOR =
    'p, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, summary, dt, dd, figcaption, a, bdi';

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'BUTTON', 'CODE', 'PRE', 'KBD', 'SAMP', 'SVG', 'MATH', 'TEMPLATE',
    'IFRAME', 'OBJECT'
  ]);

  const BATCH_SIZE = 30;   // 每批文本数
  const MAX_BATCHES = 60;  // 单页最多请求批次数（防失控）
  const CONCURRENCY = 2;   // 并发请求数

  let settings = { ...DEFAULT_SETTINGS };
  let busy = false;
  let lastHref = location.href;

  /* ---------------- 工具 ---------------- */
  function debounce(fn, ms) {
    let t = null;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function getProseRoots() {
    const set = new Set();
    for (const el of document.querySelectorAll(KNOWN_CONTAINER_STR)) {
      if (el.closest(SKIP_REGION_SELECTOR)) continue;
      let dup = false;
      for (const other of set) {
        if (other.contains(el) || el.contains(other)) { dup = true; break; }
      }
      if (!dup) set.add(el);
    }
    if (set.size) return [...set];
    return [document.body]; // 兜底：整页翻译（大区域由 SKIP_REGION_SELECTOR 过滤）
  }

  // 判断一段文本是否值得翻译（避免翻译文件名/URL/邮箱/已是目标语言等内容）
  function isWorthText(t, opts = {}) {
    if (t.length < 2) return false;
    const zh = /[\u4e00-\u9fff]/.test(t);
    const latin = /[A-Za-z]{2,}/.test(t);
    const targetZh = settings.targetLang.startsWith('zh');

    // 无空格的单个 token：多半是文件名 / 标识符 / 链接文字（标题除外）
    if (!/\s/.test(t) && t.length <= 32 && !opts.inHeading) return false;

    if (/^(https?:\/\/|www\.)/i.test(t)) return false;  // URL
    if (/^[\w.+-]+@[\w.-]+$/.test(t)) return false;     // 邮箱

    if (targetZh) {
      if (zh) return false;        // 已经是中文
      if (!latin) return false;    // 非拉丁语系不处理
    } else {
      if (!zh && !latin) return false;
      if (zh && /^(zh|ja|ko)/.test(settings.targetLang)) return false; // 同语系跳过
    }
    return true;
  }

  /* ---------------- 浮动 UI ---------------- */
  let statusEl = null;
  let toggleBtn = null;

  function ensureUI() {
    if (statusEl) return;
    statusEl = document.createElement('div');
    statusEl.id = 'gt-status';
    statusEl.setAttribute('data-gt-ignore', '');
    document.documentElement.appendChild(statusEl);

    toggleBtn = document.createElement('button');
    toggleBtn.id = 'gt-toggle';
    toggleBtn.setAttribute('data-gt-ignore', '');
    toggleBtn.addEventListener('click', onToggleClick);
    document.documentElement.appendChild(toggleBtn);
    updateToggleLabel();
  }

  function setStatus(text) {
    ensureUI();
    statusEl.textContent = text || '';
    statusEl.style.display = text ? 'block' : 'none';
  }

  function showToggle(show) {
    ensureUI();
    toggleBtn.style.display = show ? 'inline-block' : 'none';
  }

  function updateToggleLabel() {
    if (!toggleBtn) return;
    if (settings.display === 'replace') {
      toggleBtn.textContent = settings.mode === 'tr' ? '中' : 'EN';
      toggleBtn.title = settings.mode === 'tr' ? '显示原文' : '显示译文';
    } else {
      const hidden = document.body.classList.contains('gt-hide-dual');
      toggleBtn.textContent = hidden ? '译' : '隐';
      toggleBtn.title = hidden ? '显示译文' : '隐藏译文';
    }
  }

  function onToggleClick() {
    if (settings.display === 'dual') {
      // 双语模式：一键隐藏/恢复全部译文块（原文始终保留）
      document.body.classList.toggle('gt-hide-dual');
      updateToggleLabel();
    } else {
      // 替换模式：原文/译文切换
      settings.mode = settings.mode === 'tr' ? 'orig' : 'tr';
      document.querySelectorAll('.gt-i').forEach((s) => {
        s.textContent = settings.mode === 'tr' ? s.dataset.tr : s.dataset.orig;
      });
      chrome.storage.local.set({ [STORAGE_KEY]: settings });
      updateToggleLabel();
    }
  }

  /* ---------------- 翻译请求与批量执行 ---------------- */
  function translateBatch(texts) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: 'gt:translate', texts }, (resp) => {
        if (chrome.runtime.lastError) { resolve(null); return; }
        resolve(resp);
      });
    }).then(
      (resp) => (resp && resp.ok && Array.isArray(resp.translations)) ? resp.translations : null
    );
  }

  // items: [{ t, apply(tr) }]，按批翻译后逐个应用，返回成功应用数量
  async function translateItems(items) {
    if (!items.length) { setStatus('✓ 无需翻译'); return 0; }

    const stored = await chrome.storage.local.get(STORAGE_KEY);
    if (!stored.gtSettings || !stored.gtSettings.apiKey) {
      setStatus('请先点击浏览器工具栏的扩展图标，设置 DeepSeek API Key');
      return 0;
    }

    setStatus(`翻译中 0/${items.length}`);
    const chunks = [];
    for (let i = 0; i < items.length && chunks.length < MAX_BATCHES; i += BATCH_SIZE) {
      chunks.push(items.slice(i, i + BATCH_SIZE));
    }

    let cursor = 0;
    let applied = 0;
    for (let i = 0; i < chunks.length; i += CONCURRENCY) {
      const batch = chunks.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        batch.map((c) => translateBatch(c.map((x) => x.t)))
      );
      results.forEach((trs, idx) => {
        const chunk = batch[idx];
        if (!trs) return;
        chunk.forEach((x, j) => {
          const tr = trs[j];
          if (!tr || !tr.trim()) return;
          const clean = tr.trim();
          if (!clean || clean === x.t) return;
          x.apply(clean);
          applied++;
        });
      });
      cursor += batch.length * BATCH_SIZE;
      setStatus(`翻译中 ${Math.min(cursor, items.length)}/${items.length}`);
    }
    return applied;
  }

  /* ---------------- 替换模式：文本节点级 ---------------- */
  function getTextNodes(root) {
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('.gt-i, [data-gt-ignore]')) return NodeFilter.FILTER_REJECT;
        if (p.closest(SKIP_REGION_SELECTOR)) return NodeFilter.FILTER_REJECT;
        let el = p;
        while (el && el !== root) {
          if (SKIP_TAGS.has(el.tagName)) return NodeFilter.FILTER_REJECT;
          el = el.parentElement;
        }
        if (!(node.nodeValue || '').trim()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n;
    while ((n = walker.nextNode())) out.push(n);
    return out;
  }

  function collectReplaceItems() {
    const roots = getProseRoots();
    let nodes = [];
    for (const r of roots) nodes = nodes.concat(getTextNodes(r));
    nodes = [...new Set(nodes)];
    return nodes
      .filter((n) => {
        const t = n.nodeValue.trim();
        return isWorthText(t, {
          inHeading: !!n.parentElement.closest('h1,h2,h3,h4,h5,h6')
        });
      })
      .map((node) => {
        const orig = node.nodeValue.trim();
        return {
          t: orig,
          apply: (tr) => {
            const span = document.createElement('span');
            span.className = 'gt-i';
            span.dataset.orig = orig;
            span.dataset.tr = tr;
            span.textContent = settings.mode === 'tr' ? tr : orig;
            node.parentNode.replaceChild(span, node);
          }
        };
      });
  }

  /* ---------------- 双语对照模式：块级 ---------------- */
  function makeDualApply(el) {
    return (tr) => {
      const dup = document.createElement('span');
      dup.className = 'gt-dual';
      dup.setAttribute('data-gt-ignore', '');
      dup.textContent = tr;
      el.dataset.gtDone = '1';
      if (el.tagName === 'TD' || el.tagName === 'TH') {
        // 表格单元格：译文插在单元格内部末尾（避免破坏 tr 结构）
        el.appendChild(dup);
      } else {
        el.parentNode.insertBefore(dup, el.nextSibling);
      }
    };
  }

  function collectDualItems() {
    const roots = getProseRoots();
    const seen = new Set();
    const items = [];
    for (const root of roots) {
      for (const el of root.querySelectorAll(BLOCK_SELECTOR)) {
        if (el.dataset.gtDone) continue;                 // 已翻译
        if (el.closest('[data-gt-ignore]')) continue;
        if (el.closest('.gt-dual')) continue;
        if (el.closest(SKIP_REGION_SELECTOR)) continue;  // 导航/页脚/侧栏等
        if (el.querySelector('pre')) continue;           // 段落内含代码块 → 跳过
        // 嵌套块交给外层整体翻译（如 p 在 li 内、a 在 p 内）
        if (el.parentElement && el.parentElement.closest(BLOCK_SELECTOR)) continue;

        const t = (el.innerText || el.textContent || '').trim();
        if (!t || !isWorthText(t, { inHeading: /^H[1-6]$/.test(el.tagName) })) continue;
        if (seen.has(el)) continue;
        seen.add(el);
        items.push({ el, t, apply: makeDualApply(el) });
      }
      // 容器自身直接承载文本（如 Issue 标题），且内部没有块级元素 → 整块翻译
      if (root.dataset.gtDone || root.querySelector(BLOCK_SELECTOR)) continue;
      const rt = (root.innerText || root.textContent || '').trim();
      if (!rt || !isWorthText(rt, { inHeading: /^H[1-6]$/.test(root.tagName) })) continue;
      if (seen.has(root)) continue;
      seen.add(root);
      items.push({ el: root, t: rt, apply: makeDualApply(root) });
    }
    return items;
  }

  /* ---------------- 主流程 ---------------- */
  async function translatePage() {
    if (busy) return;
    busy = true;
    try {
      const items = settings.display === 'dual' ? collectDualItems() : collectReplaceItems();
      const applied = await translateItems(items);
      if (applied > 0) {
        setStatus(
          settings.display === 'dual'
            ? `✓ 已双语对照翻译 ${applied} 段`
            : `✓ 已翻译 ${applied} 处`
        );
        showToggle(true);
      }
    } catch (err) {
      setStatus('翻译出错：' + ((err && err.message) || err));
    } finally {
      busy = false;
    }
  }

  function resetPageState() {
    setStatus('');
    showToggle(false);
    document.body.classList.remove('gt-hide-dual');
    document.querySelectorAll('.gt-dual').forEach((d) => d.remove());
    document.querySelectorAll('[data-gt-done]').forEach((el) => {
      delete el.dataset.gtDone;
    });
    document.querySelectorAll('.gt-i').forEach((s) => {
      s.replaceWith(document.createTextNode(s.dataset.orig));
    });
  }

  /* ---------------- 事件 ---------------- */
  // SPA 导航（Turbo / PJAX / 前进后退）
  const onNavigate = debounce(() => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    resetPageState();
    if (settings.auto && settings.apiKey) translatePage();
  }, 400);
  document.addEventListener('turbo:render', onNavigate);
  document.addEventListener('pjax:end', onNavigate);
  window.addEventListener('popstate', onNavigate);

  // 动态加载的内容（评论分页、懒加载等）
  const mo = new MutationObserver(
    debounce((muts) => {
      if (!settings.auto || busy || !settings.apiKey) return;
      const roots = getProseRoots();
      const fallback = roots.length === 1 && roots[0] === document.body;
      const hasProse = muts.some((m) =>
        [...m.addedNodes].some((n) => {
          if (n.nodeType !== 1) return false;
          if (n.matches && n.matches(KNOWN_CONTAINER_STR)) return true;
          if (n.querySelector && n.querySelector(KNOWN_CONTAINER_STR)) return true;
          if (fallback && n.matches && n.matches(BLOCK_SELECTOR)) return true;
          if (fallback && n.querySelector && n.querySelector(BLOCK_SELECTOR)) return true;
          return false;
        })
      );
      if (hasProse) translatePage();
    }, 900)
  );
  mo.observe(document.body, { childList: true, subtree: true });

  /* ---------------- 启动 ---------------- */
  chrome.storage.local.get(STORAGE_KEY, ({ gtSettings }) => {
    settings = { ...DEFAULT_SETTINGS, ...(gtSettings || {}) };
    ensureUI();
    showToggle(false);
    setStatus('');
    if (settings.auto && settings.apiKey) translatePage();
  });

  // 在设置弹窗中保存后，实时生效
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.gtSettings) return;
    const oldSettings = settings;
    settings = { ...DEFAULT_SETTINGS, ...changes.gtSettings.newValue };
    updateToggleLabel();

    // 仅模式/显示方式变化时重译；单纯切换按钮状态不触发
    const contentChanged =
      oldSettings.apiKey !== settings.apiKey ||
      oldSettings.targetLang !== settings.targetLang ||
      oldSettings.auto !== settings.auto ||
      oldSettings.display !== settings.display;
    if (contentChanged && settings.auto && settings.apiKey) {
      resetPageState();
      translatePage();
    }
  });
})();
