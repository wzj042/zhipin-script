// ==UserScript==
// @name         zhipin-script 示例
// @namespace    https://github.com/<your-name>/zhipin-script
// @version      0.1.0
// @description  zhipin-script 仓库的示例脚本，演示 UserScript Header 与最小可运行结构。
// @author       <your-name>
// @match        https://www.zhipin.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /**
   * 等待元素出现（最多 timeout ms）。
   * @param {string} selector
   * @param {number} [timeout=5000]
   * @returns {Promise<Element|null>}
   */
  function waitForElement(selector, timeout = 5000) {
    return new Promise((resolve) => {
      const el = document.querySelector(selector);
      if (el) return resolve(el);
      const start = Date.now();
      const observer = new MutationObserver(() => {
        const found = document.querySelector(selector);
        if (found) {
          observer.disconnect();
          resolve(found);
        } else if (Date.now() - start > timeout) {
          observer.disconnect();
          resolve(null);
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });
  }

  async function main() {
    // 示例：仅在页面顶部注入一行提示，不影响 zhipin.com 原有行为。
    await waitForElement('body', 3000);
    const banner = document.createElement('div');
    banner.textContent = 'zhipin-script 示例脚本已加载';
    banner.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:99999;padding:4px 10px;background:#00c2b8;color:#fff;border-radius:4px;font-size:12px;opacity:.85;';
    document.body.appendChild(banner);
  }

  main().catch((err) => console.error('[zhipin-script/example]', err));
})();