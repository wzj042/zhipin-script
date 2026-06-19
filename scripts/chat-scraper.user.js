// ==UserScript==
// @name         BOSS直聘 聊天记录抓取 (API+DOM)
// @namespace    https://www.github.com/wzj042/zhipin-script
// @version      1.0
// @description  API优先→DOM回退, localStorage断点续传+去重, 逐个geekEnter→historyMsg→getBossData
// @author       wzj042
// @match        https://www.zhipin.com/web/geek/chat*
// @grant        GM_download
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  var ENCRYPT_SYSTEM_ID = '8cee15b718bda27e0Hx6';
  var STORAGE_DATA = 'boss_chat_data';     // 已抓取的会话
  var STORAGE_PROG  = 'boss_chat_progress'; // 断点: { lastIndex, totalFriends }

  var API = {
    friendFilter: '/wapi/zprelation/friend/geekFilterByLabel',
    friendDetail: '/wapi/zprelation/friend/getGeekFriendList.json',
    geekEnter:    '/wapi/zpchat/session/geekEnter',
    bossData:     '/wapi/zpchat/geek/getBossData',
    historyMsg:   '/wapi/zpchat/geek/historyMsg',
  };

  // ======================== STYLE ========================
  var STYLE = [
    '.bcd-float{position:fixed;right:16px;bottom:80px;z-index:99999;display:flex;flex-direction:column;gap:8px;}',
    '.bcd-float button{width:48px;height:48px;border-radius:24px;border:none;cursor:pointer;font-size:11px;font-weight:700;color:#fff;box-shadow:0 3px 10px rgba(0,0,0,0.2);transition:transform 0.15s;display:flex;align-items:center;justify-content:center;}',
    '.bcd-float button:hover{transform:scale(1.1);}',
    '.bcd-float .bcd-grab{background:linear-gradient(135deg,#52C41A,#389E0D);}',
    '.bcd-float .bcd-resume{background:linear-gradient(135deg,#5B8DEF,#3B6FD4);}',
    '.bcd-float .bcd-curr{background:linear-gradient(135deg,#FA8C16,#D46B08);}',
    '.bcd-float .bcd-reset{background:linear-gradient(135deg,#FF4D4F,#CF1322);}',
    '.bcd-float .bcd-badge{position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:10px;background:#FF4D4F;color:#fff;font-size:10px;display:flex;align-items:center;justify-content:center;}',
    '.bcd-panel{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:100000;background:#fff;border-radius:12px;padding:24px 30px;width:500px;box-shadow:0 8px 30px rgba(0,0,0,0.25);font-family:-apple-system,BlinkMacSystemFont,sans-serif;}',
    '.bcd-panel h3{margin:0 0 4px;font-size:16px;}',
    '.bcd-panel .sub{font-size:12px;color:#999;margin-bottom:10px;}',
    '.bcd-panel .bar-wrap{height:6px;background:#eee;border-radius:3px;margin:10px 0;overflow:hidden;}',
    '.bcd-panel .bar-fill{height:100%;background:#52C41A;border-radius:3px;transition:width 0.2s;width:0;}',
    '.bcd-panel .info{font-size:12px;color:#888;}',
    '.bcd-panel .log{font-size:11px;color:#bbb;margin-top:4px;max-height:200px;overflow-y:auto;}',
    '.bcd-panel .btn-row{margin-top:14px;display:flex;gap:8px;justify-content:flex-end;}',
    '.bcd-panel .btn-row button{padding:6px 18px;border-radius:4px;border:1px solid #ddd;cursor:pointer;background:#fff;color:#555;font-size:13px;}',
    '.bcd-toast{position:fixed;top:24px;left:50%;transform:translateX(-50%);z-index:999999;padding:10px 24px;border-radius:6px;color:#fff;font-size:14px;pointer-events:none;animation:bcdFade 2.5s ease forwards;}',
    '.bcd-toast.ok{background:#52C41A;} .bcd-toast.err{background:#FF4D4F;} .bcd-toast.info{background:#5B8DEF;}',
    '@keyframes bcdFade{0%{opacity:0;transform:translateX(-50%) translateY(-12px)}15%{opacity:1;transform:translateX(-50%) translateY(0)}75%{opacity:1}100%{opacity:0}}',
  ].join('\n');

  // ======================== UTILS ========================
  function toast(msg, type) {
    var el = document.createElement('div'); el.className = 'bcd-toast ' + (type || 'ok'); el.textContent = msg;
    document.body.appendChild(el); setTimeout(function () { el.remove(); }, 3000);
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function randDelay(base, jitter) { return sleep(base + Math.floor(Math.random() * jitter)); }
  function buildDownloadLink(data, prefix) {
    var json = JSON.stringify(data, null, 2);
    var ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    var filename = (prefix || 'boss_chat') + '_' + ts + '.json';
    var blob = new Blob([json], { type: 'application/json' });
    return { url: URL.createObjectURL(blob), filename: filename, size: json.length };
  }

  function downloadJSON(data, prefix) {
    var dl = buildDownloadLink(data, prefix);
    // 优先用 GM_download (小文件)
    if (dl.size < 500000 && typeof GM_download !== 'undefined') {
      try { GM_download({ url: 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(data, null, 2)), name: dl.filename, saveAs: true }); URL.revokeObjectURL(dl.url); return; } catch (e) {}
    }
    // Blob 下载 (需要用户手势, 由调用方处理)
    var a = document.createElement('a'); a.href = dl.url; a.download = dl.filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(dl.url); }, 500);
  }
  function apiGet(path, params) {
    var qs = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return fetch('https://www.zhipin.com' + path + (qs ? '?' + qs : ''), {
      credentials: 'include', headers: { 'X-Requested-With': 'XMLHttpRequest' }
    }).then(function (r) { return r.json(); });
  }
  function apiPost(path, body) {
    return fetch('https://www.zhipin.com' + path, {
      method: 'POST', credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString()
    }).then(function (r) { return r.json(); });
  }

  // ======================== localStorage 断点续传 ========================
  function loadStorage() {
    try {
      var data = JSON.parse(localStorage.getItem(STORAGE_DATA) || '[]');
      var prog = JSON.parse(localStorage.getItem(STORAGE_PROG) || '{}');
      return { data: data, progress: prog };
    } catch (e) { return { data: [], progress: {} }; }
  }
  function saveStorage(conversations, progress) {
    try {
      // 只保留关键字段以节省空间
      var slim = conversations.map(function (c) {
        return {
          friendId: c.friendId, encryptBossId: c.encryptBossId, name: c.name,
          company: c.company, jobName: c.jobName, title: c.title,
          hasSecurityId: c.hasSecurityId, bossData: c.bossData,
          messageCount: c.messageCount, messages: c.messages
        };
      });
      localStorage.setItem(STORAGE_DATA, JSON.stringify(slim));
      if (progress) localStorage.setItem(STORAGE_PROG, JSON.stringify(progress));
    } catch (e) {
      // localStorage 满了，尝试清旧数据
      toast('存储空间不足，正在清理...', 'info');
      try { localStorage.removeItem(STORAGE_DATA); localStorage.setItem(STORAGE_DATA, JSON.stringify(conversations.slice(-50))); } catch (e2) {}
    }
  }
  function clearStorage() {
    localStorage.removeItem(STORAGE_DATA);
    localStorage.removeItem(STORAGE_PROG);
  }
  function getCapturedSet() {
    var saved = loadStorage().data;
    var set = {};
    saved.forEach(function (c) { if (c.encryptBossId) set[c.encryptBossId] = true; });
    return set;
  }

  // ======================== 进度面板 ========================
  function showPanel(title) {
    var panel = document.createElement('div'); panel.className = 'bcd-panel';
    panel.innerHTML = '<h3>' + title + '</h3><div class=\"sub\" id=\"bcd-sub\"></div><div class=\"bar-wrap\"><div class=\"bar-fill\" id=\"bcd-bar\"></div></div><div class=\"info\" id=\"bcd-info\"></div><div class=\"log\" id=\"bcd-log\"></div><div class=\"btn-row\"><button id=\"bcd-close\">关闭</button></div>';
    document.body.appendChild(panel);
    var _stop = false;
    panel.querySelector('#bcd-close').addEventListener('click', function () {
      if (!_stop) { _stop = true; this.textContent = '正在停止...'; } else panel.remove();
    });
    return {
      update: function (pct, info, logLine) {
        if (_stop) return;
        var bar = document.getElementById('bcd-bar'), inf = document.getElementById('bcd-info'), log = document.getElementById('bcd-log'), sub = document.getElementById('bcd-sub');
        if (bar) bar.style.width = Math.min(100, Math.round(pct)) + '%';
        if (inf) inf.textContent = info;
        if (sub) sub.textContent = '点击"关闭"中止(已抓部分保留)';
        if (log && logLine) { var d = document.createElement('div'); d.textContent = logLine; log.appendChild(d); log.scrollTop = log.scrollHeight; }
      },
      stopped: function () { return _stop; },
      done: function (info, download) {
        var inf = document.getElementById('bcd-info'), sub = document.getElementById('bcd-sub'), btn = document.getElementById('bcd-close'), bar = document.getElementById('bcd-bar');
        if (inf) inf.innerHTML = info;
        if (bar) bar.style.width = '100%';
        if (sub) sub.textContent = '';
        // 显示下载按钮
        if (download) {
          var btnRow = panel.querySelector('.btn-row');
          var dlBtn = document.createElement('button');
          dlBtn.id = 'bcd-download';
          dlBtn.textContent = '⬇ 下载 JSON (' + (download.size / 1024).toFixed(0) + 'KB)';
          dlBtn.style.cssText = 'background:#52C41A;border-color:#52C41A;color:#fff;font-size:14px;padding:8px 24px;';
          dlBtn.addEventListener('click', function () {
            var a = document.createElement('a');
            a.href = download.url; a.download = download.filename;
            document.body.appendChild(a); a.click();
            document.body.removeChild(a);
            dlBtn.textContent = '已下载 ✓';
            dlBtn.style.background = '#bbb';
            dlBtn.style.borderColor = '#bbb';
            setTimeout(function () { URL.revokeObjectURL(download.url); }, 1000);
          });
          btnRow.insertBefore(dlBtn, btn);
        }
        if (btn) { btn.textContent = '关闭'; btn.onclick = function () { panel.remove(); }; }
      },
      remove: function () { panel.remove(); }
    };
  }

  // ======================== 方法A: API抓取 ========================
  async function grabViaAPI(progress, result, capturedSet, resumeFrom) {
    // Phase 1: 获取好友列表
    progress.update(2, 'API Phase 1: 获取好友列表...');
    var friends = [];
    try {
      var flResp = await apiGet(API.friendFilter, { labelId: '0', encryptSystemId: ENCRYPT_SYSTEM_ID });
      if (flResp.code === 0 && flResp.zpData && flResp.zpData.friendList && flResp.zpData.friendList.length > 0) {
        friends = flResp.zpData.friendList;
      }
    } catch (e) { result.errors.push({ phase: 'friendFilter', error: e.message }); }
    if (friends.length === 0) return false;

    result.totalFriends = friends.length;

    // 检查已有缓存
    var skipped = 0, cachedCount = Object.keys(capturedSet).length;
    if (cachedCount > 0) {
      progress.update(4, 'API: ' + friends.length + ' 个好友 (localStorage已有 ' + cachedCount + ' 个)', '跳过已抓取的会话');
    } else {
      progress.update(6, 'API: ' + friends.length + ' 个好友', 'API列表获取成功');
    }

    // Phase 2: 批量获取 securityId
    var securityMap = {};
    var BATCH = 80;
    var ids = friends.map(function (f) { return f.friendId; });
    var batches = [];
    for (var b = 0; b < ids.length; b += BATCH) batches.push(ids.slice(b, b + BATCH));

    for (var bi = 0; bi < batches.length; bi++) {
      if (progress.stopped()) break;
      try {
        var resp = await apiPost(API.friendDetail, { friendIds: batches[bi].join(',') });
        if (resp.code === 0 && resp.zpData && resp.zpData.result) {
          resp.zpData.result.forEach(function (item) {
            if (item.securityId && item.encryptBossId) securityMap[item.encryptBossId] = item.securityId;
          });
        }
      } catch (e) { result.errors.push({ phase: 'friendDetail', batch: bi, error: e.message }); }
      progress.update(6 + Math.round(((bi + 1) / batches.length) * 8),
        'API Phase 2: ' + (bi + 1) + '/' + batches.length, '已获 ' + Object.keys(securityMap).length + ' 个 securityId');
      await randDelay(150, 100);
    }

    // Phase 3: 逐个好友
    var successCount = 0, totalMsgs = 0, consecutiveErrors = 0;
    var startIdx = Math.max(0, resumeFrom || 0);

    // 初始化 localStorage
    if (startIdx === 0 && cachedCount === 0) saveStorage([], { lastIndex: 0, totalFriends: friends.length });
    // 把已有缓存合并到 result
    var saved = loadStorage().data;
    result.conversations = saved.slice();

    for (var i = startIdx; i < friends.length; i++) {
      if (progress.stopped()) break;
      var f = friends[i];
      var encryptId = f.encryptFriendId;

      // 跳过已抓取的
      if (capturedSet[encryptId]) { skipped++; continue; }

      var secId = securityMap[encryptId];
      var pct = 15 + Math.round((i / friends.length) * 83);
      var soFar = result.conversations.length;
      progress.update(pct, 'API: ' + (i + 1) + '/' + friends.length +
        ' (已存:' + soFar + ' 有消息:' + successCount + ' 共' + totalMsgs + '条 跳过:' + skipped + ')',
        f.name + (f.brandName ? ' @' + f.brandName : '') + (f.jobName ? ' [' + f.jobName + ']' : ''));

      var conv = {
        friendId: f.friendId, encryptBossId: encryptId, name: f.name,
        company: f.brandName || '', jobName: f.jobName || '', title: f.bossTitle || '',
        position: f.positionName || '', hasSecurityId: !!secId,
        bossData: null, messages: [], messageCount: 0
      };

      if (secId) {
        try {
          var bossP = apiGet(API.bossData, { bossId: encryptId, bossSource: '0', securityId: secId });
          var msgP = apiGet(API.historyMsg, { bossId: encryptId, maxMsgId: '0', c: '50', page: '1', src: '0', securityId: secId });
          var bdResp = await bossP, msgResp = await msgP;

          if (bdResp.code === 0 && bdResp.zpData) {
            conv.bossData = bdResp.zpData;
            if (bdResp.zpData.data && bdResp.zpData.data.securityId) {
              securityMap[encryptId] = bdResp.zpData.data.securityId; secId = bdResp.zpData.data.securityId;
            }
          }
          var allMsgs = [];
          if (msgResp.code === 0 && msgResp.zpData) {
            var msgs = msgResp.zpData.messages || []; allMsgs = allMsgs.concat(msgs);
            var hasMore = msgResp.zpData.hasMore && msgs.length > 0, page = 2;
            while (hasMore && page <= 30 && !progress.stopped()) {
              var oldestMid = allMsgs[allMsgs.length - 1].mid || '0';
              await randDelay(100, 60);
              var mpResp = await apiGet(API.historyMsg, { bossId: encryptId, maxMsgId: String(oldestMid), c: '50', page: String(page), src: '0', securityId: secId });
              if (mpResp.code === 0 && mpResp.zpData && mpResp.zpData.messages) {
                var more = mpResp.zpData.messages; if (more.length === 0) break;
                allMsgs = allMsgs.concat(more); hasMore = mpResp.zpData.hasMore; page++;
              } else break;
            }
          }
          conv.messages = allMsgs.map(function (m) {
            var t = m.type || 0, s = t === 1 || t === 3 ? 'boss' : t === 2 || t === 4 ? 'me' : 'system';
            return { mid: m.mid, sender: s, type: t, body: m.body, time: m.time, status: m.status };
          });
          conv.messageCount = allMsgs.length;
          if (allMsgs.length > 0) { successCount++; totalMsgs += allMsgs.length; }

          await randDelay(100, 60);
          await apiPost(API.geekEnter, { jobSource: '0', k810: '0', securityId: secId }).catch(function () {});
          consecutiveErrors = 0;
        } catch (e) {
          consecutiveErrors++;
          result.errors.push({ phase: 'fetch', name: f.name, error: e.message });
          if (consecutiveErrors >= 5) { await sleep(20000); consecutiveErrors = 0; }
        }
      }

      // 立即存入 localStorage (断点续传)
      capturedSet[encryptId] = true;
      result.conversations.push(conv);
      saveStorage(result.conversations, { lastIndex: i + 1, totalFriends: friends.length });

      // 会话间延迟
      if (i < friends.length - 1) {
        await randDelay(2000, 2000);
        if ((i - startIdx + 1) % 15 === 0) {
          progress.update(15 + Math.round((i / friends.length) * 83), '批量暂停 (' + result.conversations.length + ' 已存)...', '休息15-25秒, localStorage已同步');
          await randDelay(15000, 10000);
        }
      }
    }

    result.withMessages = successCount; result.totalMessages = totalMsgs;
    result.fromLocalStorage = skipped;
    return true;
  }

  // ======================== 方法B: DOM抓取 ========================
  function parseDOMConvItem(el) {
    var name = '', company = '', title = '';
    var nameEl = el.querySelector('.name-text'); if (nameEl) name = nameEl.textContent.trim();
    var nb = el.querySelector('.name-box');
    if (nb) { var sp = nb.querySelectorAll(':scope > span'); if (sp.length > 1) company = sp[1].textContent.trim(); if (sp.length > 3) title = sp[3].textContent.trim(); }
    var avatar = ''; var img = el.querySelector('.figure img'); if (img) avatar = img.src || '';
    var lastMsg = ''; var lm = el.querySelector('.last-msg-text'); if (lm) lastMsg = lm.textContent.trim();
    var time = ''; var tm = el.querySelector('.time'); if (tm) time = tm.textContent.trim();
    return { name: name, company: company, title: title, avatar: avatar, lastMsg: lastMsg, time: time };
  }

  function parseDOMMessages() {
    var msgs = [], seen = {};
    document.querySelectorAll('.im-list .message-item').forEach(function (el) {
      var cls = el.className || '', mid = el.getAttribute('data-mid') || '';
      if (mid && seen[mid]) return; if (mid) seen[mid] = true;
      var sender = cls.indexOf('item-myself') !== -1 ? 'me' : cls.indexOf('item-friend') !== -1 ? 'boss' : 'system';
      var content = '';
      var card = el.querySelector('.message-card-wrap, .articles-center');
      if (card) { content = card.textContent.replace(/\s+/g, ' ').trim(); }
      else { var te = el.querySelector('.text p span') || el.querySelector('.text p') || el.querySelector('.text'); if (te) content = te.textContent.trim(); else content = el.textContent.trim(); }
      var time = ''; var tme = el.querySelector('.time, [class*=\"time\"], .item-time'); if (tme) time = tme.textContent.trim();
      if (content.length > 0) msgs.push({ mid: mid, sender: sender, type: 'text', content: content, time: time });
    });
    return msgs;
  }

  async function scrollConvList(progress) {
    var wrap = document.querySelector('.list-warp.v2'); if (!wrap) return [];
    var prev = 0, stable = 0;
    for (var i = 0; i < 60; i++) {
      if (progress && progress.stopped()) break;
      var items = document.querySelectorAll('.friend-content-warp');
      if (items.length === prev) { stable++; if (stable >= 4) break; } else { stable = 0; }
      prev = items.length; wrap.scrollTop = wrap.scrollHeight;
      if (progress) progress.update(Math.min(5, Math.round((i / 20) * 5)), 'DOM滚动列表 ' + items.length + ' 个...');
      await sleep(500);
    }
    return Array.from(document.querySelectorAll('.friend-content-warp'));
  }

  async function scrollMsgToTop(progress) {
    var chat = document.querySelector('.chat-content'); if (!chat) return 0;
    var prev = 0, stable = 0;
    for (var i = 0; i < 80; i++) {
      if (progress && progress.stopped()) return prev;
      var items = document.querySelectorAll('.im-list .message-item');
      if (items.length === prev) { stable++; if (stable >= 5) break; } else { stable = 0; }
      prev = items.length; chat.scrollTop = 0; await sleep(400);
    }
    return prev;
  }

  async function grabViaDOM(progress, result) {
    progress.update(2, 'DOM: 滚动会话列表...', 'API失败，回退DOM');
    var convItems = await scrollConvList(progress);
    if (convItems.length === 0) { result.errors.push({ phase: 'DOM', error: '未发现会话列表' }); return; }
    result.totalFriends = convItems.length;
    progress.update(8, 'DOM: ' + convItems.length + ' 个会话');

    var staticList = convItems.map(function (el) { return parseDOMConvItem(el); });
    var msgOk = 0, totalMsg = 0;

    for (var i = 0; i < convItems.length; i++) {
      if (progress.stopped()) break;
      var info = staticList[i];
      var pct = 10 + Math.round((i / convItems.length) * 88);
      progress.update(pct, 'DOM: ' + (i + 1) + '/' + convItems.length + ' (ok:' + msgOk + ')',
        info.name + (info.company ? ' @' + info.company : ''));
      try {
        (convItems[i].querySelector('.friend-content') || convItems[i]).click(); await sleep(800);
        await scrollMsgToTop(progress); await sleep(300);
        var messages = parseDOMMessages();
        result.conversations.push({ info: info, header: {}, messageCount: messages.length, messages: messages });
        if (messages.length > 0) { msgOk++; totalMsg += messages.length; }
        saveStorage(result.conversations, { lastIndex: i + 1, totalFriends: convItems.length });
      } catch (e) {
        result.errors.push({ index: i, name: info.name, error: e.message });
        result.conversations.push({ info: info, header: null, messageCount: 0, messages: [], _error: e.message });
      }
      if (i < convItems.length - 1) {
        await randDelay(1500, 1500);
        if ((i + 1) % 15 === 0) { await randDelay(15000, 10000); }
      }
    }
    result.withMessages = msgOk; result.totalMessages = totalMsg;
  }

  // ======================== 主入口 ========================
  async function grabAll(resume) {
    var progress = showPanel(resume ? '继续抓取 (断点续传)' : '抓取聊天记录');
    var capturedSet = resume ? getCapturedSet() : {};
    var saved = loadStorage();
    var resumeFrom = resume ? (saved.progress.lastIndex || 0) : 0;

    if (resume && Object.keys(capturedSet).length > 0) {
      toast('恢复: 已有 ' + Object.keys(capturedSet).length + ' 个会话, 从 #' + (resumeFrom + 1) + ' 继续', 'info');
    }

    var result = {
      source: location.href, capturedAt: new Date().toISOString(), method: '',
      totalFriends: 0, withMessages: 0, totalMessages: 0, fromLocalStorage: 0,
      conversations: [], errors: []
    };

    var apiOk = await grabViaAPI(progress, result, capturedSet, resumeFrom);
    if (apiOk) { result.method = 'API'; }
    else {
      result.conversations = [];
      await grabViaDOM(progress, result);
      result.method = 'DOM';
    }

    var info = '方法:' + result.method + ' | 会话:' + result.totalFriends +
      ' | 有消息:' + result.withMessages + ' | 共' + result.totalMessages + '条';
    if (result.fromLocalStorage) info += ' | 跳过缓存:' + result.fromLocalStorage;
    if (progress.stopped()) info = '[已中止] ' + info + ' (已存localStorage, 下次可续传)';

    var dl = buildDownloadLink(result, 'boss_chat');
    progress.done(info, dl);
    // 也保留自动下载作为备份 (Blob click)
    setTimeout(function () { downloadJSON(result, 'boss_chat'); }, 500);
    // 抓取完成后保留 localStorage (供下次续传或手动清除)
    saveStorage(result.conversations, { lastIndex: result.totalFriends, totalFriends: result.totalFriends });
    toast(result.method + ': ' + result.withMessages + '会话 ' + result.totalMessages + '条' +
      (result.fromLocalStorage ? ' (跳过' + result.fromLocalStorage + '缓存)' : ''), 'ok');
  }

  // ======================== 当前会话 ========================
  async function grabCurrent() {
    var headerName = ''; var hn = document.querySelector('.top-info-content .name-text'); if (hn) headerName = hn.textContent.trim();
    toast('匹配: ' + (headerName || '...'), 'info');
    var flResp = await apiGet(API.friendFilter, { labelId: '0', encryptSystemId: ENCRYPT_SYSTEM_ID });
    if (flResp.code !== 0 || !flResp.zpData || !flResp.zpData.friendList) { toast('API失败', 'err'); return; }
    var target = null;
    for (var i = 0; i < flResp.zpData.friendList.length; i++) {
      if (flResp.zpData.friendList[i].name === headerName) { target = flResp.zpData.friendList[i]; break; }
    }
    if (!target) { toast('未找到: ' + headerName, 'err'); return; }
    var secResp = await apiPost(API.friendDetail, { friendIds: String(target.friendId) });
    var secId = (secResp.zpData && secResp.zpData.result && secResp.zpData.result[0]) ? secResp.zpData.result[0].securityId || '' : '';
    if (!secId) { toast('无securityId', 'err'); return; }
    var bossP = apiGet(API.bossData, { bossId: target.encryptFriendId, bossSource: '0', securityId: secId });
    var msgP = apiGet(API.historyMsg, { bossId: target.encryptFriendId, maxMsgId: '0', c: '50', page: '1', src: '0', securityId: secId });
    var bdResp = await bossP, msgResp = await msgP;
    var allMsgs = msgResp.zpData ? (msgResp.zpData.messages || []) : [];
    if (msgResp.zpData && msgResp.zpData.hasMore) {
      var hasMore = true, page = 2;
      while (hasMore && page <= 30) {
        var oldestMid = allMsgs[allMsgs.length - 1].mid || '0';
        var mpResp = await apiGet(API.historyMsg, { bossId: target.encryptFriendId, maxMsgId: String(oldestMid), c: '50', page: String(page), src: '0', securityId: secId });
        if (mpResp.code === 0 && mpResp.zpData && mpResp.zpData.messages) { var more = mpResp.zpData.messages; if (more.length === 0) break; allMsgs = allMsgs.concat(more); hasMore = mpResp.zpData.hasMore; page++; } else break;
        await randDelay(100, 60);
      }
    }
    await apiPost(API.geekEnter, { jobSource: '0', k810: '0', securityId: secId }).catch(function () {});
    downloadJSON({ source: location.href, capturedAt: new Date().toISOString(), friend: target, bossData: bdResp.zpData || null, messageCount: allMsgs.length, messages: allMsgs }, 'boss_chat_current');
    toast('当前: ' + allMsgs.length + ' 条', 'ok');
  }

  // ======================== INIT ========================
  function updateBadge() {
    var saved = loadStorage().data;
    var badge = document.getElementById('bcd-cache-badge');
    if (badge) {
      if (saved.length > 0) { badge.textContent = saved.length > 99 ? '99+' : saved.length; badge.style.display = 'flex'; }
      else badge.style.display = 'none';
    }
  }

  function init() {
    var styleEl = document.createElement('style'); styleEl.textContent = STYLE; document.head.appendChild(styleEl);
    var container = document.createElement('div'); container.className = 'bcd-float';

    // 全部 (新抓)
    var grabBtn = document.createElement('button'); grabBtn.className = 'bcd-grab'; grabBtn.textContent = '全部';
    grabBtn.title = '全新抓取 (忽略localStorage缓存)';
    grabBtn.addEventListener('click', function (e) { e.preventDefault(); grabAll(false); }); container.appendChild(grabBtn);

    // 续传
    var resumeBtn = document.createElement('button'); resumeBtn.className = 'bcd-resume'; resumeBtn.textContent = '续传';
    resumeBtn.title = '从上次中断位置继续 (断点续传, 跳过已抓会话)';
    var badge = document.createElement('span'); badge.id = 'bcd-cache-badge'; badge.className = 'bcd-badge';
    badge.style.display = 'none'; resumeBtn.appendChild(badge);
    resumeBtn.addEventListener('click', function (e) { e.preventDefault(); grabAll(true); }); container.appendChild(resumeBtn);

    // 当前
    var currBtn = document.createElement('button'); currBtn.className = 'bcd-curr'; currBtn.textContent = '当前';
    currBtn.title = 'API获取当前会话全部消息';
    currBtn.addEventListener('click', function (e) { e.preventDefault(); grabCurrent(); }); container.appendChild(currBtn);

    // 重置
    var resetBtn = document.createElement('button'); resetBtn.className = 'bcd-reset'; resetBtn.textContent = '重置';
    resetBtn.title = '清除localStorage缓存数据';
    resetBtn.addEventListener('click', function (e) {
      e.preventDefault();
      var count = loadStorage().data.length;
      clearStorage();
      updateBadge();
      toast('已清除缓存 (' + count + ' 条)', 'info');
    }); container.appendChild(resetBtn);

    document.body.appendChild(container);
    updateBadge();
    var savedCount = loadStorage().data.length;
    toast('BOSS直聘聊天抓取 v1.0' + (savedCount > 0 ? ' | 缓存:' + savedCount + '条' : ''), 'info');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
