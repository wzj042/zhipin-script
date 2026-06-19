// ==UserScript==
// @name         BOSS直聘 职位数据抓取
// @namespace    https://www.github.com/wzj042/zhipin-script
// @version      1.0
// @description  支持详情页/列表页/个人中心抓取，「立即沟通」「收藏」自动存入IndexedDB，卡片显示已抓取状态，一键导出JSON
// @author       wzj042
// @match        https://www.zhipin.com/job_detail/*
// @match        https://www.zhipin.com/web/geek/jobs*
// @match        https://www.zhipin.com/web/geek/recommend*
// @grant        GM_addStyle
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  // ======================== 常量 ========================
  var DB_NAME = 'boss_scraper_v1';
  var DB_VERSION = 2;
  var PAGE_TYPES = { DETAIL: 1, LIST: 2, CENTER: 3 };

  // ======================== IndexedDB ========================

  function openDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        // v1→v2: 重建 jobs store，keyPath 改用 _id（稳定 job_id）
        if (e.oldVersion < 1) {
          if (!db.objectStoreNames.contains('jobs')) {
            db.createObjectStore('jobs', { keyPath: '_id' });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }
        }
        if (e.oldVersion >= 1 && e.oldVersion < 2) {
          // 删除旧 store 重建
          if (db.objectStoreNames.contains('jobs')) {
            db.deleteObjectStore('jobs');
          }
          if (!db.objectStoreNames.contains('jobs')) {
            db.createObjectStore('jobs', { keyPath: '_id' });
          }
        }
        // 确保 meta 存在
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    });
  }

  function dbPut(storeName, data) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readwrite');
        var store = tx.objectStore(storeName);
        if (Array.isArray(data)) {
          data.forEach(function (item) { store.put(item); });
        } else {
          store.put(data);
        }
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbGetAll(storeName) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readonly');
        var store = tx.objectStore(storeName);
        var req = store.getAll();
        req.onsuccess = function () { db.close(); resolve(req.result || []); };
        req.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbGet(storeName, key) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readonly');
        var store = tx.objectStore(storeName);
        var req = store.get(key);
        req.onsuccess = function () { db.close(); resolve(req.result); };
        req.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbDelete(storeName, key) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbClear(storeName) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).clear();
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbGetKeys() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('jobs', 'readonly');
        var store = tx.objectStore('jobs');
        var req = store.getAllKeys();
        req.onsuccess = function () { db.close(); resolve(req.result || []); };
        req.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbCount() {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('jobs', 'readonly');
        var store = tx.objectStore('jobs');
        var req = store.count();
        req.onsuccess = function () { db.close(); resolve(req.result); };
        req.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  // ======================== 样式 ========================
  GM_addStyle([
    '.scraper-float-btn{position:fixed;right:16px;bottom:160px;z-index:9999;display:flex;flex-direction:column;gap:6px;}',
    '.scraper-float-btn button{width:44px;height:44px;border-radius:22px;border:none;cursor:pointer;font-size:11px;font-weight:600;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,0.18);transition:transform 0.15s,box-shadow 0.15s;display:flex;align-items:center;justify-content:center;white-space:nowrap;}',
    '.scraper-float-btn button:hover{transform:scale(1.08);box-shadow:0 4px 14px rgba(0,0,0,0.25);}',
    '.scraper-float-btn .btn-capture{background:linear-gradient(135deg,#5B8DEF,#3B6FD4);}',
    '.scraper-float-btn .btn-export{background:linear-gradient(135deg,#52C41A,#389E0D);}',
    '.scraper-float-btn .btn-batch{background:linear-gradient(135deg,#FA8C16,#D46B08);}',
    '.scraper-float-btn .btn-reset{background:linear-gradient(135deg,#FF4D4F,#CF1322);}',
    '.scraper-float-btn .btn-count{background:linear-gradient(135deg,#722ED1,#531DAB);}',
    '.scraper-float-btn .scraper-progress{width:44px;text-align:center;color:#5B8DEF;font-size:10px;font-weight:700;line-height:1.2;}',
    '.scraper-toast{position:fixed;top:24px;left:50%;transform:translateX(-50%);z-index:99999;padding:10px 24px;border-radius:6px;color:#fff;font-size:14px;pointer-events:none;animation:scraperFadeInOut 2.2s ease forwards;}',
    '.scraper-toast.success{background:#52C41A;}',
    '.scraper-toast.error{background:#FF4D4F;}',
    '.scraper-toast.info{background:#5B8DEF;}',
    '@keyframes scraperFadeInOut{0%{opacity:0;transform:translateX(-50%) translateY(-12px)}15%{opacity:1;transform:translateX(-50%) translateY(0)}75%{opacity:1}100%{opacity:0}}',
    // 卡片已抓取徽章
    '.boss-scraped-badge{position:absolute;top:2px;right:2px;z-index:99;padding:1px 5px;border-radius:3px;font-size:9px;font-weight:700;line-height:1.4;pointer-events:none;}',
    '.boss-scraped-badge.scraped{background:rgba(255,77,79,0.8);color:#fff;}',
    '.boss-scraped-badge.chatted{background:rgba(22,119,255,0.8);color:#fff;}',
    '.boss-scraped-badge.liked{background:rgba(250,140,22,0.8);color:#fff;}',
    '.job-card-wrap,.job-card-box{position:relative;}',
    // 详情面板已抓取状态标记（像 commute-time 一样注入到 header 区域）
    '.bs-scraped-panel-tag{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:600;line-height:1.6;vertical-align:middle;}',
    '.bs-scraped-panel-tag.bs-tag-scraped{background:#fff1f0;color:#ff4d4f;border:1px solid #ffccc7;}',
    '.bs-scraped-panel-tag.bs-tag-chatted{background:#e6f7ff;color:#1677ff;border:1px solid #91d5ff;}',
    '.bs-scraped-panel-tag.bs-tag-liked{background:#fff7e6;color:#fa8c16;border:1px solid #ffd591;}',
    // 确认弹窗
    '.scraper-modal{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;}',
    '.scraper-modal .panel{background:#fff;border-radius:12px;padding:20px 24px;width:480px;max-height:80vh;overflow-y:auto;box-shadow:0 8px 30px rgba(0,0,0,0.2);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:13px;color:#333;}',
    '.scraper-modal h3{margin:0 0 8px;font-size:16px;color:#333;}',
    '.scraper-modal .sub{font-size:12px;color:#666;margin-bottom:12px;line-height:1.6;}',
    '.scraper-modal .btn-row{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;}',
    '.scraper-modal .btn-row button{padding:7px 16px;border-radius:5px;border:1px solid #ddd;cursor:pointer;font-size:12px;background:#fff;color:#555;}',
    '.scraper-modal .btn-row button.primary{background:#5B8DEF;border-color:#5B8DEF;color:#fff;}',
    '.scraper-modal .btn-row button.danger{background:#FF4D4F;border-color:#FF4D4F;color:#fff;}',
    '.scraper-modal .stat-table{width:100%;border-collapse:collapse;margin:8px 0;font-size:12px;}',
    '.scraper-modal .stat-table th,.scraper-modal .stat-table td{padding:6px 8px;border-bottom:1px solid #eee;text-align:left;}',
    '.scraper-modal .stat-table th{color:#999;font-weight:500;}',
    '.scraper-modal .stat-table .num{text-align:right;font-weight:600;}',
  ].join('\n'));

  // ======================== 工具函数 ========================

  function showToast(msg, type) {
    var el = document.createElement('div');
    el.className = 'scraper-toast ' + (type || 'success');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2500);
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function rand(min, max) {
    return min + Math.floor(Math.random() * (max - min));
  }

  function nowISO() {
    return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  }

  // BOSS直聘薪资 PUA 字符解码
  function decodeSalary(text) {
    if (!text) return text;
    return text.replace(/[-]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xE031 + 0x30);
    }).replace(/[-]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xE030 + 0x30);
    });
  }

  function getJobIdFromPath(path) {
    var m = (path || '').match(/job_detail\/([a-zA-Z0-9_~]+)/);
    return m ? m[1] : '';
  }

  function extractSecurityIdFromHref(href) {
    if (!href) return '';
    var m = href.match(/securityId=([^&]+)/);
    if (m) {
      try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
    }
    return '';
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  // ==================== HTML 描述清洗 ====================

  function cleanHtmlDescription(raw) {
    if (!raw) return '';
    var s = String(raw);
    if (s.indexOf('<') === -1) return s;
    // 1) 移除 <style> 块（内含 CSS 规则）
    s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
    // 2) 移除内联样式 style="..." 属性
    s = s.replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
    // 3) 移除所有 <span> 标签及其内容（BOSS反爬注入）
    s = s.replace(/<span[^>]*>[\s\S]*?<\/span>/gi, '');
    // 4) 换行标签转 \n
    s = s.replace(/<br\s*\/?>/gi, '\n');
    s = s.replace(/<\/p>/gi, '\n');
    s = s.replace(/<p[^>]*>/gi, '');
    s = s.replace(/<\/div>/gi, '\n');
    s = s.replace(/<div[^>]*>/gi, '');
    s = s.replace(/<\/li>/gi, '\n');
    s = s.replace(/<li[^>]*>/gi, '');
    // 5) 剥离剩余标签
    s = s.replace(/<[^>]+>/g, '');
    // 6) HTML 实体解码
    var entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ', '&#x27;': "'", '&#x2F;': '/' };
    s = s.replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|#x27|#x2F);/g, function (m) { return entities[m] || m; });
    // 7) 清理空白
    s = s.replace(/\r\n/g, '\n');
    s = s.replace(/\r/g, '\n');
    s = s.replace(/\n{3,}/g, '\n\n');
    s = s.replace(/[ \t]{2,}/g, ' ');
    s = s.replace(/^\n+/, '');
    s = s.replace(/\n+$/, '');
    return s.trim();
  }

  // ======================== 数据采集 ========================

  function collectDetailPageData() {
    var data = {
      source: 'job_detail',
      url: location.href,
      captured_at: new Date().toISOString(),
      job_id: getJobIdFromPath(location.pathname),
      job_title: '', salary: '', city: '', experience: '', degree: '',
      job_status: '', welfare_tags: [], skill_keywords: [], job_description: '',
      hr_info: { name: '', title: '', active_status: '' },
      company: { name: '', funding_stage: '', size: '', industry: '', introduction: '' },
      business_info: { full_name: '', legal_representative: '', established_date: '',
        company_type: '', operating_status: '', registered_capital: '' },
      work_address: ''
    };

    var titleEl = document.querySelector('.job-primary .info-primary .name h1');
    if (titleEl) data.job_title = titleEl.textContent.trim();
    var salaryEl = document.querySelector('.job-primary .info-primary .name .salary');
    if (salaryEl) data.salary = decodeSalary(salaryEl.textContent.trim());
    var cityEl = document.querySelector('.job-primary .info-primary .text-city');
    if (cityEl) data.city = cityEl.textContent.trim();
    var expEl = document.querySelector('.job-primary .info-primary .text-experiece');
    if (expEl) data.experience = expEl.textContent.trim();
    var degEl = document.querySelector('.job-primary .info-primary .text-degree');
    if (degEl) data.degree = degEl.textContent.trim();
    var statusEl = document.querySelector('.job-primary .info-primary .job-status span');
    if (statusEl) data.job_status = statusEl.textContent.trim();

    var tagContainer = document.querySelector('.job-primary .tag-container-new .tag-all');
    if (!tagContainer) tagContainer = document.querySelector('.job-primary .tag-container-new .job-tags');
    if (tagContainer) {
      tagContainer.querySelectorAll('span').forEach(function (s) {
        data.welfare_tags.push(s.textContent.trim());
      });
    }

    document.querySelectorAll('.job-detail .job-keyword-list li').forEach(function (li) {
      data.skill_keywords.push(li.textContent.trim());
    });

    var descEl = document.querySelector('.job-detail .job-detail-section .job-sec-text');
    if (descEl) data.job_description = cleanHtmlDescription(descEl.innerHTML || descEl.textContent);

    var bossInfo = document.querySelector('.job-detail .job-boss-info');
    if (bossInfo) {
      var hrNameEl = bossInfo.querySelector('.name');
      if (hrNameEl) data.hr_info.name = hrNameEl.textContent.trim().replace(/VIP|\s+/g, ' ').trim();
      var hrTitleEl = bossInfo.querySelector('.boss-info-attr');
      if (hrTitleEl) data.hr_info.title = hrTitleEl.textContent.trim();
      var activeEl = bossInfo.querySelector('.boss-active-time');
      if (activeEl) data.hr_info.active_status = activeEl.textContent.trim();
    }

    var siderCompany = document.querySelector('.sider-company');
    if (siderCompany) {
      var compLink = siderCompany.querySelector('.company-info a[ka="job-detail-company_custompage"]');
      if (compLink) data.company.name = compLink.textContent.trim();
      var stageEl = siderCompany.querySelector('.icon-stage');
      if (stageEl && stageEl.parentElement) data.company.funding_stage = stageEl.parentElement.textContent.trim();
      var scaleEl = siderCompany.querySelector('.icon-scale');
      if (scaleEl && scaleEl.parentElement) data.company.size = scaleEl.parentElement.textContent.trim();
      var industryEl = siderCompany.querySelector('.icon-industry a');
      if (industryEl) data.company.industry = industryEl.textContent.trim();
    }

    var companyIntroEl = document.querySelector('.job-detail-company .company-info-box .job-sec-text');
    if (companyIntroEl) data.company.introduction = cleanHtmlDescription(companyIntroEl.innerHTML || companyIntroEl.textContent);

    var bizBox = document.querySelector('.job-detail-company .business-info-box');
    if (bizBox) {
      var bizMap = { '公司名称': 'full_name', '法定代表人': 'legal_representative',
        '成立日期': 'established_date', '企业类型': 'company_type',
        '经营状态': 'operating_status', '注册资金': 'registered_capital' };
      bizBox.querySelectorAll('.level-list li').forEach(function (li) {
        var labelEl = li.querySelector('span');
        if (!labelEl) return;
        var key = bizMap[labelEl.textContent.trim()];
        if (key) {
          var clone = li.cloneNode(true);
          clone.querySelector('span').remove();
          data.business_info[key] = clone.textContent.trim();
        }
      });
    }

    var addrEl = document.querySelector('.company-address .location-address');
    if (addrEl) data.work_address = addrEl.textContent.trim();

    return data;
  }

  // 从列表卡片的详情面板采集数据
  function collectPanelData() {
    var detailBox = document.querySelector('.job-detail-container .job-detail-box');
    if (!detailBox) return null;

    var header = detailBox.querySelector('.job-detail-header');
    var body = detailBox.querySelector('.job-detail-body');

    var jobName = header ? (header.querySelector('.job-name') || {}).textContent || '' : '';
    var salary = header ? (header.querySelector('.job-salary') || {}).textContent || '' : '';
    var tagList = [];
    if (header) {
      header.querySelectorAll('.tag-list li span, .tag-list li a').forEach(function (el) {
        tagList.push(el.textContent.trim());
      });
    }
    var descEl = body ? body.querySelector('.desc') : null;
    var description = descEl ? cleanHtmlDescription(descEl.innerHTML || descEl.textContent) : '';
    var skillLabels = [];
    if (body) {
      body.querySelectorAll('.job-label-list li').forEach(function (li) {
        skillLabels.push(li.textContent.trim());
      });
    }
    var hrName = '', hrTitle = '', hrActive = '';
    var bossInfoEl = body ? body.querySelector('.job-boss-info') : null;
    if (bossInfoEl) {
      var nameH2 = bossInfoEl.querySelector('.name');
      if (nameH2) hrName = nameH2.childNodes[0] ? nameH2.childNodes[0].textContent.trim() : '';
      var attrEl = bossInfoEl.querySelector('.boss-info-attr');
      if (attrEl) hrTitle = attrEl.textContent.trim();
      var activeEl = bossInfoEl.querySelector('.boss-active-time, .boss-online-tag');
      if (activeEl) hrActive = activeEl.textContent.trim();
    }
    var addrEl = body ? body.querySelector('.job-address-desc') : null;
    var workAddress = addrEl ? addrEl.textContent.trim() : '';

    // 从 more-job-btn 提取 securityId + job_id
    var securityId = '';
    var job_id = '';
    var moreBtn = document.querySelector('.job-detail-container .more-job-btn');
    if (moreBtn) {
      var href = moreBtn.getAttribute('href') || '';
      securityId = extractSecurityIdFromHref(href);
      job_id = getJobIdFromPath(href);  // href 路径中带稳定 job_id
    }
    // 备选：从 op-btn 获取 securityId
    if (!securityId) {
      var chatBtn = header ? header.querySelector('.op-btn-chat') : null;
      if (chatBtn) {
        var ka = chatBtn.getAttribute('ka') || '';
        // ka="cpc_job_list_chat_SECURITYID"
        var parts = ka.split('_');
        securityId = parts[parts.length - 1] || '';
      }
    }

    return {
      securityId: securityId,
      job_id: job_id,
      job_title: jobName,
      salary: decodeSalary(salary),
      tags: tagList,
      description: description,
      skill_labels: skillLabels,
      hr_name: hrName,
      hr_title: hrTitle,
      hr_active: hrActive,
      work_address: workAddress,
      detail_url: location.href,
      captured_at: new Date().toISOString()
    };
  }

  // 采集列表卡片基本信息
  function collectCardData(cardBox) {
    if (!cardBox) return null;
    var jobInfo = cardBox.querySelector('.job-info');
    var footer = cardBox.querySelector('.job-card-footer');
    var nameEl = jobInfo ? jobInfo.querySelector('.job-name') : null;
    var salaryEl = jobInfo ? jobInfo.querySelector('.job-salary') : null;
    var tags = [];
    if (jobInfo) {
      jobInfo.querySelectorAll('.tag-list li').forEach(function (li) {
        tags.push(li.textContent.trim());
      });
    }
    var flagIcon = cardBox.querySelector('.job-tag-icon');
    var flagType = flagIcon ? (flagIcon.getAttribute('alt') || '') : '';
    var hrOnline = footer ? !!footer.querySelector('.boss-online-icon') : false;
    var bossNameEl = footer ? footer.querySelector('.boss-name') : null;
    var locationEl = footer ? footer.querySelector('.company-location') : null;
    var detailHref = nameEl ? nameEl.getAttribute('href') : '';
    var jobId = getJobIdFromPath(detailHref);

    return {
      securityId: null,
      job_id: jobId,
      job_title: nameEl ? nameEl.textContent.trim() : '',
      salary: salaryEl ? decodeSalary(salaryEl.textContent.trim()) : '',
      tags: tags,
      flag_type: flagType,
      hr_online: hrOnline,
      company_name: bossNameEl ? bossNameEl.textContent.trim() : '',
      location: locationEl ? locationEl.textContent.trim() : '',
      detail_url: detailHref ? 'https://www.zhipin.com' + detailHref : '',
      captured_at: new Date().toISOString()
    };
  }

  // 合并卡片 + 面板数据
  function collectCardWithPanel(cardBox) {
    var card = collectCardData(cardBox);
    if (!card) return null;
    var panel = collectPanelData();
    if (panel) {
      if (panel.securityId) card.securityId = panel.securityId;
      if (panel.salary) card.salary = panel.salary;
      card.tags = panel.tags;
      card.description = panel.description;
      card.skill_labels = panel.skill_labels;
      card.hr_name = panel.hr_name;
      card.hr_title = panel.hr_title;
      card.hr_active = panel.hr_active;
      card.work_address = panel.work_address;
    }
    return card;
  }

  // ======================== 个人中心页 ========================

  function collectCenterCard(itemBoss) {
    var infoHeader = itemBoss.querySelector('.info-header');
    var infoPrimary = itemBoss.querySelector('.info-primary');
    var companyInfo = infoPrimary ? infoPrimary.querySelector('.company-info') : null;
    var jobInfo = infoPrimary ? infoPrimary.querySelector('.job-info') : null;
    var hrName = '', hrTitle = '';
    if (infoHeader) {
      var nameH3 = infoHeader.querySelector('.name');
      if (nameH3) {
        nameH3.querySelectorAll('span').forEach(function (s, i) {
          if (i === 0) hrName = s.textContent.trim();
          else if (i === 1) hrTitle = s.textContent.trim();
        });
      }
    }
    var jobLink = jobInfo ? jobInfo.querySelector('.job-name a[href*="/job_detail/"]') : null;
    var jobNameEl = jobInfo ? jobInfo.querySelector('.job-name-text') : null;
    var locationEl = jobInfo ? jobInfo.querySelector('.location') : null;
    var detailHref = jobLink ? jobLink.getAttribute('href') : '';
    var jobId = getJobIdFromPath(detailHref);
    var salary = '', experience = '', degree = '';
    if (jobInfo) {
      var pGray = jobInfo.querySelector('p.gray');
      if (pGray) {
        var texts = [];
        pGray.childNodes.forEach(function (n) {
          if (n.nodeType === 3) texts.push(n.textContent.trim());
          else if (n.nodeType === 1 && n.tagName === 'SPAN') texts.push(n.textContent.trim());
        });
        texts = texts.filter(function (t) { return t; });
        if (texts.length > 0) salary = decodeSalary(texts[0]);
        if (texts.length > 1) experience = texts[1];
        if (texts.length > 2) degree = texts[2];
      }
    }
    var companyName = '', industry = '', funding = '', size = '';
    if (companyInfo) {
      var compLinkEl = companyInfo.querySelector('.text b a');
      if (compLinkEl) companyName = compLinkEl.textContent.trim();
      var pGray2 = companyInfo.querySelector('p.gray');
      if (pGray2) {
        var cSpans = pGray2.querySelectorAll('span');
        if (cSpans.length > 0) industry = cSpans[0].textContent.trim();
        if (cSpans.length > 1) funding = cSpans[1].textContent.trim();
        if (cSpans.length > 2) size = cSpans[2].textContent.trim();
      }
    }
    return {
      source: 'personal_center',
      url: location.href,
      captured_at: new Date().toISOString(),
      job_id: jobId,
      job_title: jobNameEl ? jobNameEl.textContent.trim() : '',
      salary: salary,
      city: locationEl ? locationEl.textContent.trim().replace(/[[\]]/g, '') : '',
      experience: experience,
      degree: degree,
      hr_name: hrName,
      hr_title: hrTitle,
      company_name: companyName,
      detail_url: detailHref ? (detailHref.indexOf('http') === 0 ? detailHref : 'https://www.zhipin.com' + detailHref) : '',
      securityId: null
    };
  }

  // ======================== IndexedDB 存取 ========================

  function saveJobToDB(jobEntry) {
    if (!jobEntry) return Promise.resolve();
    // 解析稳定 job_id 作为 _id（主键）
    var stableId = jobEntry.job_id && jobEntry.job_id.length > 5 && jobEntry.job_id.indexOf('sid_') !== 0
      ? jobEntry.job_id : (getJobIdFromPanel() || getJobIdFromPath(location.pathname));

    if (!stableId) {
      // 实在拿不到 job_id，用 securityId 哈希作为 _id（至少不丢数据）
      if (jobEntry.securityId) {
        stableId = 'sid_' + jobEntry.securityId.substring(0, 20);
      } else {
        return Promise.resolve();
      }
    }

    jobEntry._id = stableId;
    if (!jobEntry.job_id || jobEntry.job_id.indexOf('sid_') === 0) jobEntry.job_id = stableId;

    return dbGet('jobs', stableId).then(function (existing) {
      var merged = existing || {};
      Object.keys(jobEntry).forEach(function (k) {
        if (jobEntry[k] !== null && jobEntry[k] !== undefined && jobEntry[k] !== '') {
          merged[k] = jobEntry[k];
        }
      });
      if (!merged.captured_at) merged.captured_at = jobEntry.captured_at || new Date().toISOString();
      merged.updated_at = new Date().toISOString();
      merged._id = stableId; // 确保主键
      return dbPut('jobs', merged);
    });
  }

  function getAllJobs() {
    return dbGetAll('jobs');
  }

  function getScrapedJobIds() {
    return dbGetAll('jobs').then(function (jobs) {
      var ids = {};
      jobs.forEach(function (j) {
        var key = j.job_id || j._id;
        if (key) ids[key] = { _interacted: j._interacted, updated_at: j.updated_at || j.captured_at };
      });
      return ids;
    });
  }

  // ======================== 导出 ========================

  function downloadJSON(data, prefix) {
    var json = JSON.stringify(data, null, 2);
    var filename = (prefix || 'boss') + '_' + nowISO() + '.json';
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 300);
  }

  function exportAllJobs() {
    getAllJobs().then(function (jobs) {
      if (jobs.length === 0) { showToast('暂无数据可导出', 'info'); return; }
      var result = {
        source: 'boss_job_scraper_v3',
        export_at: new Date().toISOString(),
        total: jobs.length,
        jobs: jobs
      };
      downloadJSON(result, 'boss_all_jobs');
      showToast('已导出 ' + jobs.length + ' 条数据', 'success');
    });
  }

  function showStatusModal() {
    var existing = document.querySelector('.scraper-modal');
    if (existing) existing.remove();

    var mask = document.createElement('div');
    mask.className = 'scraper-modal';

    getAllJobs().then(function (jobs) {
      var scrapedCount = jobs.length;
      var chattedCount = jobs.filter(function (j) { return j._interacted === 'chat'; }).length;
      var likedCount = jobs.filter(function (j) { return j._interacted === 'like'; }).length;

      mask.innerHTML =
        '<div class="panel">' +
        '<h3>抓取数据统计</h3>' +
        '<div class="sub">IndexedDB 持久化存储</div>' +
        '<table class="stat-table">' +
        '<tr><th>指标</th><th class="num">数量</th></tr>' +
        '<tr><td>总抓取职位</td><td class="num">' + scrapedCount + '</td></tr>' +
        '<tr><td>已沟通</td><td class="num">' + chattedCount + '</td></tr>' +
        '<tr><td>已收藏</td><td class="num">' + likedCount + '</td></tr>' +
        '</table>' +
        '<div class="btn-row">' +
        '<button class="primary" id="sm-export">导出全部</button>' +
        '<button id="sm-close">关闭</button>' +
        '</div>' +
        '</div>';
      document.body.appendChild(mask);

      mask.querySelector('#sm-export').addEventListener('click', function () { exportAllJobs(); });
      mask.querySelector('#sm-close').addEventListener('click', function () { mask.remove(); });
      mask.addEventListener('click', function (e) { if (e.target === mask) mask.remove(); });
    });
  }

  function showConfirmModal(title, message, confirmLabel, onConfirm) {
    var mask = document.createElement('div');
    mask.className = 'scraper-modal';
    mask.innerHTML =
      '<div class="panel">' +
      '<h3>' + title + '</h3>' +
      '<div class="sub">' + message.replace(/\n/g, '<br>') + '</div>' +
      '<div class="btn-row">' +
      '<button id="sm-cancel">取消</button>' +
      '<button class="danger" id="sm-confirm">' + (confirmLabel || '确认') + '</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(mask);
    mask.querySelector('#sm-cancel').onclick = function () { mask.remove(); };
    mask.querySelector('#sm-confirm').onclick = function () { mask.remove(); onConfirm && onConfirm(); };
    mask.addEventListener('click', function (e) { if (e.target === mask) mask.remove(); });
  }

  // ======================== 已抓取徽章 ========================

  var scrapedCache = null; // { securityId: true } 的缓存

  function refreshScrapedCache() {
    return getScrapedJobIds().then(function (ids) {
      scrapedCache = ids;
      return ids;
    });
  }

  function markCardBadge(card) {
    if (!card || !scrapedCache) return;
    var wrap = card.closest('.job-card-wrap') || card;
    if (wrap.querySelector('.boss-scraped-badge')) return;

    var jid = getJobIdFromCard(card);
    if (!jid || !scrapedCache[jid]) return;

    var badge = document.createElement('div');
    badge.className = 'boss-scraped-badge scraped';
    badge.textContent = '已抓取';
    wrap.style.position = 'relative';
    wrap.appendChild(badge);
  }

  function markAllVisibleCards() {
    if (!scrapedCache) return;
    document.querySelectorAll('.job-card-box').forEach(function (card) {
      markCardBadge(card);
    });
    // 同时更新详情面板标签
    injectPanelTag();
  }

  // ======================== 详情面板状态标记 ========================

  /** 像 commute-time 一样在详情面板 header 中注入已抓取状态标签 */
  function injectPanelTag() {
    // 列表页详情面板
    var headerInfo = document.querySelector('.job-detail-header .job-header-info');
    if (headerInfo) {
      var jid = getJobIdFromPanel();
      injectTagToContainer(headerInfo, jid);
    }
    // 详情页详情区
    var detailName = document.querySelector('.job-primary .info-primary .name');
    if (detailName) {
      var jid2 = getJobIdFromPath(location.pathname);
      injectTagToContainer(detailName, jid2);
    }
  }

  function injectTagToContainer(container, jid) {
    if (!container || !jid) return;
    // 不重复注入
    if (container.querySelector('.bs-scraped-panel-tag')) return;

    var entry = scrapedCache && scrapedCache[jid];
    if (!entry) return;

    var tag = document.createElement('span');
    var cls = 'bs-tag-scraped';
    var text = '已抓取';
    if (entry._interacted === 'chat') { cls = 'bs-tag-chatted'; text = '已沟通'; }
    else if (entry._interacted === 'like') { cls = 'bs-tag-liked'; text = '已收藏'; }

    tag.className = 'bs-scraped-panel-tag ' + cls;
    tag.textContent = '✓ ' + text + ' · ' + (entry.updated_at || '').slice(0, 10);
    container.appendChild(tag);
  }

  // ======================== 按钮拦截 ========================

  function setupButtonHooks() {
    // 拦截所有 "立即沟通" 和 "收藏" 按钮
    document.querySelectorAll('.op-btn-chat, .op-btn-like, .btn-startchat, .btn-interest').forEach(function (btn) {
      if (btn.dataset.sbV3) return;
      btn.dataset.sbV3 = '1';

      var isChat = btn.classList.contains('op-btn-chat') || btn.classList.contains('btn-startchat');
      var interaction = isChat ? 'chat' : 'like';
      var label = isChat ? '沟通' : '收藏';

      btn.addEventListener('click', function () {
        // 延迟等 Vue 完成跳转后再采集
        setTimeout(function () {
          var data = null;
          var pageType = detectPageType();

          if (pageType === PAGE_TYPES.DETAIL) {
            data = collectDetailPageData();
            if (data) data.securityId = data.job_id;
          } else if (pageType === PAGE_TYPES.LIST) {
            // 找详情面板
            var activeCard = getActiveCard();
            data = activeCard ? collectCardWithPanel(activeCard) : collectPanelData();
            if (data && !data.securityId) {
              // 从按钮 ka 属性提取
              var ka = btn.getAttribute('ka') || '';
              var parts = ka.split('_');
              var last = parts[parts.length - 1] || '';
              if (last.length > 10) data.securityId = last;
            }
          }

          if (data) {
            data._interacted = interaction;
            data._interacted_at = new Date().toISOString();
            saveJobToDB(data).then(function () {
              // 刷新缓存后标记卡片
              refreshScrapedCache().then(function () {
                markAllVisibleCards();
              });
              showToast('已保存 ' + label + ' 记录: ' + (data.job_title || data.securityId || ''), 'success');
            });
          } else {
            // 备选：至少保存 job_id
            var jobId = extractJobIdFromPage();
            if (jobId) {
              var entry = {
                securityId: jobId,
                _interacted: interaction,
                _interacted_at: new Date().toISOString(),
                captured_at: new Date().toISOString(),
                url: location.href
              };
              saveJobToDB(entry).then(function () {
                refreshScrapedCache().then(function () { markAllVisibleCards(); });
                showToast('已保存 ' + label + ' 记录', 'success');
              });
            }
          }
        }, 500);
      });
    });
  }

  function extractJobIdFromPage() {
    // 详情页 URL
    var jid = getJobIdFromPath(location.pathname);
    if (jid) return jid;
    // 列表页：从详情面板获取
    var moreBtn = document.querySelector('.job-detail-container .more-job-btn');
    if (moreBtn) {
      var sid = extractSecurityIdFromHref(moreBtn.getAttribute('href') || '');
      if (sid) return sid;
    }
    return '';
  }

  function getJobIdFromCard(card) {
    if (!card) return '';
    var nameEl = card.querySelector('.job-info .job-name');
    if (nameEl) {
      var href = nameEl.getAttribute('href') || '';
      return getJobIdFromPath(href);
    }
    return '';
  }

  // ======================== 页面类型检测 ========================

  function detectPageType() {
    if (/\/web\/geek\/recommend/.test(location.pathname)) return PAGE_TYPES.CENTER;
    if (/\/web\/geek\/jobs/.test(location.pathname)) return PAGE_TYPES.LIST;
    return PAGE_TYPES.DETAIL;
  }

  // ======================== 详情页 ========================

  function setupDetailPage(container) {
    var captureBtn = document.createElement('button');
    captureBtn.className = 'btn-capture'; captureBtn.textContent = '抓取';
    captureBtn.title = '抓取当前详情并保存到 IndexedDB';
    captureBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      try {
        var data = collectDetailPageData();
        if (!data) { showToast('采集失败', 'error'); return; }
        data.securityId = data.job_id;
        saveJobToDB(data).then(function () {
          refreshScrapedCache();
          showToast('已保存: ' + (data.job_title || data.job_id), 'success');
        });
      } catch (err) { showToast('失败: ' + err.message, 'error'); }
    });
    container.appendChild(captureBtn);
  }

  // ======================== 列表页 ========================

  function getActiveCard() {
    var activeWrap = document.querySelector('.job-card-wrap.active');
    if (activeWrap) return activeWrap.querySelector('.job-card-box');
    return document.querySelector('.job-card-box');
  }

  function setupListPage(container) {
    var captureBtn = document.createElement('button');
    captureBtn.className = 'btn-capture'; captureBtn.textContent = '抓取';
    captureBtn.title = '抓取当前卡片+详情面板并保存';
    captureBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      try {
        var card = getActiveCard();
        if (!card) { showToast('未找到激活卡片', 'error'); return; }
        var data = collectCardWithPanel(card);
        if (!data) { showToast('采集失败', 'error'); return; }
        if (!data.securityId) data.securityId = data.job_id || extractJobIdFromPage();
        saveJobToDB(data).then(function () {
          refreshScrapedCache().then(function () { markAllVisibleCards(); });
          showToast('已保存: ' + (data.job_title || data.securityId), 'success');
        });
      } catch (err) { showToast('失败: ' + err.message, 'error'); }
    });
    container.appendChild(captureBtn);
  }

  // ======================== 个人中心页 ========================

  function getCurrentTabName() {
    var current = document.querySelector('.job-tab.user-jobs-tab-nav .current, .job-tab.user-jobs-tab-nav span.current');
    if (current) return current.textContent.trim();
    var kaMap = { 'personal_top_added': '沟通过', 'personal_top_submitted': '已投递', 'personal_top_interview': '面试', 'personal_top_interest': '感兴趣' };
    var tab = document.querySelector('.job-tab.user-jobs-tab-nav span.current');
    if (tab) {
      var ka = tab.getAttribute('ka');
      return kaMap[ka] || '';
    }
    var m = location.search.match(/tab=(\d)/);
    var tabNames = { '1': '沟通过', '2': '已投递', '3': '面试', '4': '感兴趣' };
    return m ? (tabNames[m[1]] || '') : '';
  }

  function scrapeCenterPage() {
    var results = [];
    document.querySelectorAll('.user-jobs-ul li.item-boss').forEach(function (item) {
      var data = collectCenterCard(item);
      if (data && data.job_id) results.push(data);
    });
    return results;
  }

  function setupCenterPage(container) {
    var captureBtn = document.createElement('button');
    captureBtn.className = 'btn-capture'; captureBtn.textContent = '抓取';
    captureBtn.title = '抓取当前页所有卡片';
    captureBtn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      try {
        var items = scrapeCenterPage();
        if (items.length === 0) { showToast('当前页无数据', 'info'); return; }
        var saved = 0;
        var promises = items.map(function (item) {
          item.securityId = item.job_id;
          return saveJobToDB(item).then(function () { saved++; });
        });
        Promise.all(promises).then(function () {
          refreshScrapedCache();
          showToast('已保存 ' + saved + '/' + items.length + ' 条', 'success');
        });
      } catch (err) { showToast('失败: ' + err.message, 'error'); }
    });
    container.appendChild(captureBtn);
  }

  // ======================== 浮动按钮 ========================

  function createFloatButtons() {
    var container = document.createElement('div');
    container.className = 'scraper-float-btn';

    var addBtn = function (cls, text, title, handler) {
      var btn = document.createElement('button');
      btn.className = cls; btn.textContent = text; btn.title = title;
      btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); handler(); });
      container.appendChild(btn);
    };

    addBtn('btn-export', '导出', '从 IndexedDB 导出全部数据为 JSON', function () { exportAllJobs(); });
    addBtn('btn-capture', '统计', '查看已抓取数据统计', function () { showStatusModal(); });

    var pageType = detectPageType();
    if (pageType === PAGE_TYPES.CENTER) {
      setupCenterPage(container);
    } else if (pageType === PAGE_TYPES.LIST) {
      setupListPage(container);
    } else {
      setupDetailPage(container);
    }

    addBtn('btn-reset', '重置', '清除 IndexedDB 所有数据', function () {
      dbCount().then(function (count) {
        showConfirmModal('确认重置', '将删除 ' + count + ' 条已抓取数据，不可恢复。', '删除全部', function () {
          dbClear('jobs').then(function () {
            scrapedCache = null;
            // 移除所有徽章
            document.querySelectorAll('.boss-scraped-badge').forEach(function (b) { b.remove(); });
            showToast('已重置所有数据', 'info');
          });
        });
      });
    });

    document.body.appendChild(container);
  }

  // ======================== 面板切换检测 ========================

  // 基于实际 DOM 结构检测详情面板变化：
  // - 列表页：点击卡片 → .job-detail-container 内填充 .job-detail-header / .more-job-btn
  // - 详情页：URL 路径 /job_detail/{jobId}.html
  // - 无面板或面板关闭 → more-job-btn 不存在

  var lastJobId = null;

  /** 从 more-job-btn href 提取 job_id（面板打开的唯一可靠信号） */
  function getJobIdFromPanel() {
    var moreBtn = document.querySelector('.job-detail-container .more-job-btn');
    if (!moreBtn) return '';
    var href = moreBtn.getAttribute('href') || '';
    return getJobIdFromPath(href);
  }

  /** 判断当前是否有打开的详情面板 */
  function isDetailPanelOpen() {
    // 列表页：面板内标题有内容
    var headerName = document.querySelector('.job-detail-header .job-name');
    if (headerName && headerName.textContent.trim()) return true;
    // 详情页：URL 包含 job_detail
    if (detectPageType() === PAGE_TYPES.DETAIL && getJobIdFromPath(location.pathname)) return true;
    return false;
  }

  /** 面板切换时的采集入口 */
  function scrapeOnPanelSwitch() {
    // 不在前台不处理
    if (document.hidden) return;

    // 面板关闭 → 清状态
    if (!isDetailPanelOpen()) {
      if (lastJobId) lastJobId = null;
      return;
    }

    // 列表页优先从 more-job-btn 取 job_id
    var jobId = getJobIdFromPanel();
    // 详情页回退到 URL
    if (!jobId) jobId = getJobIdFromPath(location.pathname);
    if (!jobId) return;

    // 同一岗位未切换
    if (jobId === lastJobId) return;
    lastJobId = jobId;

    // 已抓取过 → 更新徽章即可
    if (scrapedCache && scrapedCache[jobId]) {
      markAllVisibleCards();
      return;
    }

    // 延迟采集（等 Vue 渲染稳定）
    setTimeout(function () {
      var data;
      if (detectPageType() === PAGE_TYPES.DETAIL) {
        data = collectDetailPageData();
        if (data) data.job_id = jobId;
      } else {
        data = collectPanelData();
        // 面板数据不完整时补充卡片信息
        if (data && !data.company_name) {
          var activeCard = getActiveCard();
          if (activeCard) {
            var cardData = collectCardData(activeCard);
            if (cardData) {
              if (!data.company_name) data.company_name = cardData.company_name;
              if (!data.job_title) data.job_title = cardData.job_title;
              if (!data.salary) data.salary = cardData.salary;
            }
          }
        }
      }
      if (!data || !data.job_title) return;
      data._auto_captured = true;
      data._capture_method = 'panel_switch';

      saveJobToDB(data).then(function () {
        refreshScrapedCache().then(function () { markAllVisibleCards(); });
      });
    }, 600);
  }

  // ======================== 观察者 ========================

  function setupObservers() {
    // 一个 body 级 MutationObserver，和 commute-time 一样直接调用不 debounce
    // scrapeOnPanelSwitch 内部会快速判断是否真的有面板变化
    var mo = new MutationObserver(function () {
      scrapeOnPanelSwitch();
      markAllVisibleCards();
      setupButtonHooks();
    });
    mo.observe(document.body, { childList: true, subtree: true });

    // 初始加载完成后检测一次
    setTimeout(function () {
      refreshScrapedCache().then(function () {
        markAllVisibleCards();
        scrapeOnPanelSwitch();
      });
    }, 1500);
  }

  // ======================== 初始化 ========================

  function init() {
    // 创建浮动按钮
    createFloatButtons();

    // 加载缓存数据
    refreshScrapedCache().then(function (ids) {
      var count = Object.keys(ids).length;
      if (count > 0) {
        showToast('已加载 ' + count + ' 条历史数据', 'info');
        markAllVisibleCards();
      }
    });

    // 初始化按钮拦截
    setupButtonHooks();

    // 设置观察者
    setupObservers();

    // 页面关闭前 IndexedDB 自动持久化（无需额外操作，每次 saveJobToDB 都已写入）
    console.log('[BOSS-Scraper-V1] 已启动, 页面类型:', detectPageType());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
