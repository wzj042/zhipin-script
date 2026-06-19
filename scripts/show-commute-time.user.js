// ==UserScript==
// @name         BOSS直聘 通勤时长展示
// @namespace    https://www.github.com/wzj042/zhipin-script
// @version      1.0
// @description  基于高德地图API(个人认证后一个月约150k次路径规划调用)，在职位详情面板实时展示从预设出发点的通勤时长（驾车/公交/步行/骑行/电动车）
// @author       wzj042
// @match        https://www.zhipin.com/web/geek/jobs*
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @run-at       document-end
// ==/UserScript==

(function () {
  'use strict';

  // ==================== 常量 ====================

  var AMAP_HOST = 'https://restapi.amap.com';

  var TRAVEL_MODES = [
    { key: 'driving',    label: '驾车',   icon: '🚗', endpoint: '/v5/direction/driving' },
    { key: 'transit',    label: '公交',   icon: '🚌', endpoint: '/v5/direction/transit/integrated' },
    { key: 'walking',    label: '步行',   icon: '🚶', endpoint: '/v5/direction/walking' },
    { key: 'bicycling',  label: '骑行',   icon: '🚴', endpoint: '/v5/direction/bicycling' },
    { key: 'electrobike',label: '电动车', icon: '🛵', endpoint: '/v5/direction/electrobike' }
  ];

  // 城市名 → 高德 citycode（用于公交路径规划的 city1/city2 参数）
  var CITY_CODE_MAP = {
    '北京':'010','上海':'020','广州':'020','深圳':'0755','天津':'022',
    '重庆':'023','杭州':'0571','南京':'025','武汉':'027','成都':'028',
    '西安':'029','郑州':'0371','济南':'0531','青岛':'0532','大连':'0411',
    '苏州':'0512','无锡':'0510','宁波':'0574','温州':'0577','福州':'0591',
    '厦门':'0592','长沙':'0731','合肥':'0551','南昌':'0791','昆明':'0871',
    '贵阳':'0851','南宁':'0771','海口':'0898','石家庄':'0311','太原':'0351',
    '沈阳':'024','长春':'0431','哈尔滨':'0451','兰州':'0931','乌鲁木齐':'0991',
    '东莞':'0769','佛山':'0757','珠海':'0756','惠州':'0752','中山':'0760'
  };

  var STORAGE_CONFIG = 'commute_config_v2';

  // ==================== IndexedDB ====================

  var DB_NAME = 'boss_commute_cache';
  var DB_VERSION = 2;

  function openCommuteDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (e.oldVersion < 1) {
          db.createObjectStore('routes', { keyPath: 'jobId' });
        } else {
          db.deleteObjectStore('routes');
          db.createObjectStore('routes', { keyPath: 'jobId' });
        }
      };
      req.onsuccess = function (e) { resolve(e.target.result); };
      req.onerror = function (e) { reject(e.target.error); };
    });
  }

  function dbGetRoute(jobId) {
    return openCommuteDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('routes', 'readonly');
        var store = tx.objectStore('routes');
        var req = store.get(jobId);
        req.onsuccess = function () { db.close(); resolve(req.result); };
        req.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbPutRoute(entry) {
    return openCommuteDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('routes', 'readwrite');
        var store = tx.objectStore('routes');
        store.put(entry);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbGetAllRoutes() {
    return openCommuteDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('routes', 'readonly');
        var store = tx.objectStore('routes');
        var req = store.getAll();
        req.onsuccess = function () { db.close(); resolve(req.result || []); };
        req.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbDeleteRoute(jobId) {
    return openCommuteDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('routes', 'readwrite');
        var store = tx.objectStore('routes');
        store.delete(jobId);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbClearRoutes() {
    return openCommuteDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('routes', 'readwrite');
        var store = tx.objectStore('routes');
        store.clear();
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  function dbImportRoutes(entries, merge) {
    return openCommuteDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('routes', 'readwrite');
        var store = tx.objectStore('routes');
        if (!merge) store.clear();
        entries.forEach(function (e) {
          if (e.jobId) store.put(e);
        });
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function (e) { db.close(); reject(e.target.error); };
      });
    });
  }

  // ==================== 状态 ====================

  var config = {
    homeAddress: '',
    homeLng: 0,
    homeLat: 0,
    homeCityCode: '',
    apiKey: '',
    modes: ['transit'] // 默认驾车+公交
  };

  var cache = {};            // { jobId: { jobId, originAddress, driving: {...}, ... } }
  var currentJobId = null;   // 当前详情面板显示的 jobId
  var pendingRequests = {};  // 防止同一 jobId 重复请求

  // ==================== 初始化：加载配置与缓存 ====================

  function loadConfig() {
    try {
      var saved = GM_getValue(STORAGE_CONFIG);
      if (saved && typeof saved === 'object') {
        if (saved.homeAddress) config.homeAddress = saved.homeAddress;
        if (saved.homeLng) config.homeLng = saved.homeLng;
        if (saved.homeLat) config.homeLat = saved.homeLat;
        if (saved.homeCityCode) config.homeCityCode = saved.homeCityCode;
        if (saved.apiKey) config.apiKey = saved.apiKey;
        if (saved.modes && saved.modes.length > 0) config.modes = saved.modes;
      }
    } catch (e) { /* ignore */ }
  }

  function saveConfig() {
    GM_setValue(STORAGE_CONFIG, config);
  }

  function loadCache() {
    dbGetAllRoutes().then(function (rows) {
      var cleaned = false;
      var now = Date.now();
      rows.forEach(function (r) {
        if (!r.jobId) return;
        // 出发点地址变了 → 删除旧缓存
        if (r.originAddress && r.originAddress !== config.homeAddress) {
          dbDeleteRoute(r.jobId);
          cleaned = true;
          return;
        }
        // _pending 超过 10 秒，且没有有效模式数据 → 删除脏条目
        if (r._pending && now - r._ts > 10000) {
          var hasData = config.modes.some(function (m) { return r[m] && !r[m].error; });
          if (!hasData) {
            dbDeleteRoute(r.jobId);
            cleaned = true;
            return;
          }
          // 有数据但 _pending 残留：清除 _pending 后继续使用
          delete r._pending;
          dbPutRoute(r).catch(function(){});
        }
        // 7 天前且非待处理状态的条目 → 过期删除
        if (!r._pending && now - r._ts > 7 * 24 * 3600 * 1000) {
          dbDeleteRoute(r.jobId);
          cleaned = true;
          return;
        }
        cache[r.jobId] = r;
      });
      if (cleaned) console.log('[通勤] 已清理过期缓存');
      if (Object.keys(cache).length > 0) refreshCurrentDisplay();
    }).catch(function (e) {
      console.warn('[通勤] IndexedDB 读取失败:', e);
    });
  }

  function saveRoute(jobId, entry) {
    // 保存到内存缓存的副本（去掉不可序列化的属性）
    cache[jobId] = entry;
    entry.jobId = jobId;
    entry.originAddress = config.homeAddress;
    // 异步写 IndexedDB
    dbPutRoute(entry).catch(function (e) {
      console.warn('[通勤] IndexedDB 写入失败:', e);
    });
  }

  function isConfigured() {
    return config.apiKey && config.homeLng && config.homeLat;
  }

  // ==================== 工具函数 ====================

  function formatDuration(seconds) {
    if (seconds == null) return '--';
    var s = parseInt(seconds, 10);
    if (s < 60) return '小于1分钟';
    if (s < 3600) return Math.round(s / 60) + '分钟';
    var h = Math.floor(s / 3600);
    var m = Math.round((s % 3600) / 60);
    if (m === 0) return h + '小时';
    return h + '小时' + m + '分';
  }

  function formatDistance(meters) {
    if (meters == null) return '';
    var m = parseInt(meters, 10);
    if (m < 1000) return m + 'm';
    return (m / 1000).toFixed(1) + 'km';
  }

  /** 从城市名查找高德 citycode，找不到返回空 */
  function lookupCityCode(cityName) {
    if (!cityName) return '';
    var short = cityName.replace(/市$/, '');
    if (CITY_CODE_MAP[cityName]) return CITY_CODE_MAP[cityName];
    if (CITY_CODE_MAP[short]) return CITY_CODE_MAP[short];
    return '';
  }

  /** 当 API 不返回 duration 时，用距离和平均速度估算（秒） */
  function estimateDuration(meters, modeKey) {
    var speeds = {
      walking: 5,
      bicycling: 15,
      electrobike: 25,
      transit: 20       // 公交含等车 ~20 km/h
    };
    var kmh = speeds[modeKey];
    if (!kmh) return 0;
    return Math.round((meters / 1000) / kmh * 3600);
  }

  // ==================== 高德 API 调用 ====================

  /** 地理编码：地址文本 → 坐标 */
  function geocodeAddress(address, apiKey, callback) {
    var url = AMAP_HOST + '/v3/geocode/geo?key=' + encodeURIComponent(apiKey)
      + '&address=' + encodeURIComponent(address) + '&output=JSON';
    GM_xmlhttpRequest({
      method: 'GET',
      url: url,
      onload: function (resp) {
        try {
          var data = JSON.parse(resp.responseText);
          if (data.status === '1' && data.geocodes && data.geocodes.length > 0) {
            var geo = data.geocodes[0];
            var lnglat = geo.location.split(',');
            callback(null, {
              lng: parseFloat(lnglat[0]),
              lat: parseFloat(lnglat[1]),
              address: geo.formatted_address || address,
              citycode: geo.citycode || '',
              adcode: geo.adcode || ''
            });
          } else {
            callback(new Error('地理编码失败: ' + (data.info || '未知错误')));
          }
        } catch (e) {
          callback(new Error('解析地理编码响应失败'));
        }
      },
      onerror: function () { callback(new Error('地理编码请求失败，请检查网络')); },
      ontimeout: function () { callback(new Error('地理编码请求超时')); },
      timeout: 10000
    });
  }

  /** 单模式路径规划 */
  function fetchRoute(originLng, originLat, destLng, destLat, mode, destCityCode, callback) {
    var params = 'origin=' + originLng.toFixed(6) + ',' + originLat.toFixed(6)
      + '&destination=' + destLng.toFixed(6) + ',' + destLat.toFixed(6)
      + '&show_fields=cost'
      + '&key=' + encodeURIComponent(config.apiKey);

    // 公交模式需要 city1/city2，并请求多条备选方案
    if (mode.key === 'transit') {
      var c1 = config.homeCityCode;
      var c2 = destCityCode || c1;
      if (c1) params += '&city1=' + encodeURIComponent(c1);
      if (c2) params += '&city2=' + encodeURIComponent(c2);
      params += '&AlternativeRoute=3';
    }

    var url = AMAP_HOST + mode.endpoint + '?' + params;

    GM_xmlhttpRequest({
      method: 'GET',
      url: url,
      onload: function (resp) {
        try {
          var data = JSON.parse(resp.responseText);
          if (data.status === '1' && data.route) {
            // 公交: route.transits[]; 其他: route.paths[]
            var list = (mode.key === 'transit') ? (data.route.transits || []) : (data.route.paths || []);
            if (list.length > 0) {
              if (mode.key === 'transit') {
                var routes = list.slice(0, 3).map(function (t) {
                  var c = t.cost || {};
                  var d = parseInt(c.duration, 10) || 0;
                  var dist = parseInt(t.distance, 10) || 0;
                  if (!d && dist > 0) d = estimateDuration(dist, 'transit');
                  return {
                    duration: d,
                    distance: dist,
                    text: formatDuration(d),
                    desc: buildTransitDesc(t)
                  };
                });
                callback(null, { routes: routes });
              } else {
                var item = list[0];
                var cost = item.cost || {};
                var duration = parseInt(cost.duration, 10) || 0;
                var distance = parseInt(item.distance, 10) || 0;
                var estimated = false;
                if (!duration && distance > 0) {
                  duration = estimateDuration(distance, mode.key);
                  estimated = true;
                }
                callback(null, {
                  duration: duration,
                  distance: distance,
                  estimated: estimated
                });
              }
            } else {
              callback(new Error(data.info || '无可用路线'));
            }
          } else {
            callback(new Error(data.info || '路径规划失败'));
          }
        } catch (e) {
          callback(new Error('解析路径规划响应失败'));
        }
      },
      onerror: function () { callback(new Error('路径规划请求失败')); },
      ontimeout: function () { callback(new Error('路径规划请求超时')); },
      timeout: 10000
    });
  }

  /** 从公交方案 segments 中提取线路描述，如 "5号线→M299路" */
  function buildTransitDesc(transit) {
    if (!transit.segments) return '';
    var names = [];
    transit.segments.forEach(function (seg) {
      if (seg.bus && seg.bus.buslines && seg.bus.buslines.length > 0) {
        // 公交线路名，去掉括号中的方向信息
        var name = seg.bus.buslines[0].name || '';
        name = name.replace(/\([^)]*\)/g, '').replace(/（[^）]*）/g, '').trim();
        if (name) names.push(name);
      } else if (seg.railway) {
        // 地铁线路名
        if (seg.railway.name) {
          names.push(seg.railway.name.replace(/\([^)]*\)/g, '').trim());
        }
      } else if (seg.walking && seg.walking.distance) {
        // 步行超过 500m 才标注
        var wd = parseInt(seg.walking.distance, 10) || 0;
        if (names.length === 0 && wd > 500) {
          names.push('步行' + Math.round(wd / 100) / 10 + 'km');
        }
      }
    });
    return names.join('→') || '';
  }

  // ==================== 通勤计算（多模式并发） ====================

  function calcCommuteForJob(jobId, lng, lat, destAddress, destCityCode, securityId) {
    if (!isConfigured()) return;
    if (pendingRequests[jobId]) return; // 已在请求中
    // 如果已有真实数据（非 pending 非 error）则跳过
    if (cache[jobId] && cache[jobId]._ts && !cache[jobId]._pending && !cache[jobId]._error) return;

    // 标记请求中
    var modesToCheck = config.modes.filter(function (m) {
      // transit 模式额外检查：必须有城市码
      if (m === 'transit') return config.homeCityCode || destCityCode;
      return true;
    }).map(function (m) {
      return TRAVEL_MODES.find(function (tm) { return tm.key === m; });
    }).filter(Boolean);

    if (modesToCheck.length === 0) {
      // 无可用的出行方式（如公交缺少城市码时全部被过滤）
      saveRoute(jobId, { _ts: Date.now(), _error: '无可用的出行方式', securityId: securityId || '' });
      refreshCurrentDisplay();
      return;
    }

    pendingRequests[jobId] = true;

    var entry = { _ts: Date.now(), _pending: true, securityId: securityId || '' };
    saveRoute(jobId, entry);
    refreshCurrentDisplay();

    var completed = 0;
    var total = modesToCheck.length;

    modesToCheck.forEach(function (mode) {
      fetchRoute(config.homeLng, config.homeLat, lng, lat, mode, destCityCode, function (err, result) {
        completed++;
        if (err) {
          entry[mode.key] = { error: err.message };
        } else if (result.routes) {
          // 公交多方案
          entry[mode.key] = { routes: result.routes };
        } else {
          entry[mode.key] = {
            duration: result.duration,
            distance: result.distance,
            text: (result.estimated ? '~' : '') + formatDuration(result.duration)
          };
        }
        if (completed >= total) {
          delete entry._pending;
          delete pendingRequests[jobId];
        }
        dbPutRoute(entry).catch(function(){});
        refreshCurrentDisplay();
      });
    });
  }

  // ==================== DOM 地址回退：提取地址 → 地理编码 → 路径规划 ====================

  var domGeocodePending = {}; // 防止同一地址重复地理编码

  /** 从 .job-address-desc 提取地址文本，地理编码后触发路径规划 */
  function calcCommuteFromDomAddress(jobId) {
    if (!isConfigured()) return;
    if (pendingRequests[jobId] || cache[jobId] || domGeocodePending[jobId]) return;

    var addrEl = document.querySelector('.job-detail-container .job-address-desc');
    if (!addrEl) return;
    var addrText = addrEl.textContent.trim();
    if (!addrText || addrText.length < 4) return; // 地址太短不处理

    domGeocodePending[jobId] = true;

    // 在地理编码前显示"计算中"
    saveRoute(jobId, { _ts: Date.now(), _pending: true });
    refreshCurrentDisplay();

    geocodeAddress(addrText, config.apiKey, function (err, result) {
      if (err) {
        // 只在没有真实数据时才写入错误
        if (!cache[jobId] || cache[jobId]._pending) {
          saveRoute(jobId, { _ts: Date.now(), _error: '地址定位失败: ' + err.message });
        }
        delete domGeocodePending[jobId];
        refreshCurrentDisplay();
        return;
      }

      // 如果已有真实数据，不覆盖
      if (cache[jobId] && cache[jobId]._ts && !cache[jobId]._pending && !cache[jobId]._error) {
        delete domGeocodePending[jobId];
        return;
      }

      var destCityCode = result.citycode || lookupCityCodeFromAdcode(result.adcode) || config.homeCityCode;
      delete cache[jobId];
      dbDeleteRoute(jobId).catch(function(){});
      delete domGeocodePending[jobId];

      calcCommuteForJob(jobId, result.lng, result.lat, result.address, destCityCode);
    });
  }

  /** 从 adcode 推断 citycode（6位行政区划代码 → 电话区号格式） */
  function lookupCityCodeFromAdcode(adcode) {
    if (!adcode || adcode.length < 4) return '';
    // 城市 adcode 前4位 → 电话区号 的常见映射
    var prefix = adcode.substring(0, 4);
    var map = {
      '1100': '010',  // 北京
      '3100': '021',  // 上海
      '4401': '020',  // 广州
      '4403': '0755', // 深圳
      '4406': '0757', // 佛山
      '4419': '0769', // 东莞
      '3301': '0571', // 杭州
      '3205': '0512', // 苏州
      '3201': '025',  // 南京
      '5101': '028',  // 成都
      '4201': '027',  // 武汉
      '6101': '029',  // 西安
      '1200': '022',  // 天津
      '5000': '023',  // 重庆
      '3502': '0592', // 厦门
      '3501': '0591', // 福州
      '3701': '0531', // 济南
      '3702': '0532', // 青岛
      '2102': '0411', // 大连
      '3202': '0510', // 无锡
      '3302': '0574', // 宁波
      '3505': '0595', // 泉州
      '4301': '0731', // 长沙
      '3401': '0551', // 合肥
      '3601': '0791', // 南昌
      '5301': '0871', // 昆明
      '5201': '0851', // 贵阳
      '4501': '0771', // 南宁
      '4601': '0898', // 海口
      '1301': '0311', // 石家庄
      '1401': '0351', // 太原
      '2101': '024',  // 沈阳
      '2201': '0431', // 长春
      '2301': '0451', // 哈尔滨
      '6201': '0931', // 兰州
      '6501': '0991'  // 乌鲁木齐
    };
    return map[prefix] || '';
  }

  function setupApiInterceptor() {
    var originalFetch = window.fetch;
    window.fetch = function (url, options) {
      var urlStr = '';
      if (typeof url === 'string') urlStr = url;
      else if (url && url.url) urlStr = url.url;
      else if (url && url.href) urlStr = url.href;

      return originalFetch.apply(this, arguments).then(function (response) {
        if (urlStr.indexOf('job/detail.json') !== -1 && urlStr.indexOf('zpgeek') !== -1 && isConfigured()) {
          var clone = response.clone();
          clone.json().then(function (data) {
            if (data.code === 0 && data.zpData) {
              var secId = data.zpData.securityId;
              var jobInfo = data.zpData.jobInfo;
              if (secId && jobInfo) {
                // 优先用 jobId 做缓存 key（稳定可关联），取不到时回退到 securityId
                var cacheKey = resolveJobId() || secId;
                // 优先使用 API 返回的经纬度
                if (jobInfo.longitude && jobInfo.latitude) {
                  var destCityCode = lookupCityCode(jobInfo.locationName || '');
                  calcCommuteForJob(cacheKey, jobInfo.longitude, jobInfo.latitude, jobInfo.address, destCityCode, secId);
                } else if (jobInfo.address) {
                  calcCommuteFromDomAddress(cacheKey);
                }
              }
            }
          }).catch(function () {});
        }
        return response;
      }, function (err) { return Promise.reject(err); });
    };
  }

  // ==================== ID 提取工具 ====================

  /** 从详情面板提取 securityId */
  function getSecurityIdFromPanel() {
    var btn = document.querySelector('.job-detail-container .more-job-btn');
    if (!btn) return null;
    var href = btn.getAttribute('href') || '';
    var m = href.match(/securityId=([^&]+)/);
    return m ? m[1] : null;
  }

  /** 从详情面板提取 jobId（/job_detail/{jobId}.html） */
  function getJobIdFromPanel() {
    var btn = document.querySelector('.job-detail-container .more-job-btn');
    if (!btn) return null;
    var href = btn.getAttribute('href') || '';
    var m = href.match(/\/job_detail\/([a-zA-Z0-9_~]+)\.html/);
    return m ? m[1] : null;
  }

  /** 从列表页活跃卡片提取 jobId */
  function getJobIdFromActiveCard() {
    var card = document.querySelector('.job-card-wrap.active .job-name');
    if (!card) return null;
    var href = card.getAttribute('href') || '';
    var m = href.match(/\/job_detail\/([a-zA-Z0-9_~]+)\.html/);
    return m ? m[1] : null;
  }

  /** 尝试从多种来源获取 jobId：面板优先，回退到活跃卡片 */
  function resolveJobId() {
    return getJobIdFromPanel() || getJobIdFromActiveCard();
  }

  /** 获取缓存查询 key：优先 jobId（稳定），回退 securityId（兼容） */
  function resolveCacheKey() {
    return resolveJobId() || getSecurityIdFromPanel();
  }

  // ==================== UI 注入 ====================

  function getCommuteHtml(entry) {
    if (!entry) return '';

    if (entry._pending) {
      // 检查是否已有所有选中模式的有效数据（_pending 可能因 DB 写入时序残留在已完成条目上）
      var hasAllModeData = config.modes.every(function (m) {
        return entry[m] && !entry[m].error;
      });
      if (hasAllModeData) {
        // 有完整数据，清除残留的 _pending 并继续渲染
        delete entry._pending;
        dbPutRoute(entry).catch(function(){});
      } else if (Date.now() - entry._ts > 15000) {
        // 超过 15 秒无数据视为异常
        return '<span class="ct-commute-info ct-error">⚠ 请求超时</span>';
      } else {
        // return '<span class="ct-commute-info ct-loading">⏳ 计算中...</span>';
        return '<span class="ct-commute-info ct-loading"></span>';
        // return '';
      }
    }
    if (entry._error) {
      return '<span class="ct-commute-info ct-error">⚠ ' + escapeHtml(entry._error) + '</span>';
    }

    var parts = [];
    config.modes.forEach(function (modeKey) {
      var modeData = entry[modeKey];
      var modeDef = TRAVEL_MODES.find(function (m) { return m.key === modeKey; });
      if (!modeDef) return;

      if (!modeData) {
        parts.push('<span class="ct-mode ct-pending">' + modeDef.icon + ' ' + modeDef.label + ' --</span>');
      } else if (modeData.error) {
        parts.push('<span class="ct-mode ct-error" title="' + escapeHtml(modeData.error) + '">' + modeDef.icon + ' ⚠</span>');
      } else if (modeData.routes) {
        // 公交多方案：显示前 3 条，含线路描述
        var routeSpans = modeData.routes.map(function (r) {
          var title = modeDef.label + ' ' + r.text + ' / ' + formatDistance(r.distance) + (r.desc ? ' (' + r.desc + ')' : '');
          var label = r.text;
          if (r.desc) label += ' <span class="ct-route-desc">' + escapeHtml(r.desc) + '</span>';
          return '<span class="ct-route" title="' + escapeHtml(title) + '">' + label + '</span>';
        });
        parts.push('<span class="ct-mode ct-ok">' + modeDef.icon + ' ' + routeSpans.join(' <span class="ct-sep">|</span> ') + '</span>');
      } else {
        var title = modeDef.label + ' ' + modeData.text + ' / ' + formatDistance(modeData.distance);
        parts.push('<span class="ct-mode ct-ok" title="' + escapeHtml(title) + '">' + modeDef.icon + ' ' + modeData.text + '</span>');
      }
    });

    if (parts.length === 0) return '';
    return '<span class="ct-commute-info">' + parts.join(' <span class="ct-sep">|</span> ') + '</span>';
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  function injectCommuteInfo() {
    var titleEl = document.querySelector('.job-detail-container .job-detail-body .title');
    if (!titleEl) {
      removeCommuteDisplay();
      return;
    }

    var key = resolveCacheKey();

    // key 为空说明 panel href 还没被 Vue 填充，延迟重试
    if (!key) {
      setTimeout(function () { injectCommuteInfo(); }, 600);
      return;
    }

    if (key !== currentJobId) {
      currentJobId = key;
      removeCommuteDisplay();
    }

    if (titleEl.parentNode.querySelector('.ct-commute-info')) return;

    var wrapper = document.createElement('span');
    wrapper.className = 'ct-commute-wrapper';

    var entry = cache[key];

    // 出发点地址改变了 → 清除旧缓存
    if (entry && entry.originAddress && entry.originAddress !== config.homeAddress) {
      delete cache[key];
      dbDeleteRoute(key).catch(function(){});
      entry = null;
    }

    // key 未命中时尝试用另一标识符查找（interceptor 可能用 secId 存了数据）
    if (!entry) {
      var altKey = (key === resolveJobId()) ? getSecurityIdFromPanel() : resolveJobId();
      if (altKey && altKey !== key && cache[altKey] && cache[altKey]._ts) {
        entry = cache[altKey];
        delete cache[altKey];
        dbDeleteRoute(altKey).catch(function(){});
        saveRoute(key, entry);
      }
    }

    if (!entry && !isConfigured()) {
      wrapper.innerHTML = '<span class="ct-commute-info ct-no-config">⚙ <a class="ct-config-link" href="javascript:void(0)">设置出发点</a></span>';
    } else if (!entry) {
      wrapper.innerHTML = '<span class="ct-commute-info ct-loading"></span>';
      calcCommuteFromDomAddress(key);
    } else {
      wrapper.innerHTML = getCommuteHtml(entry);
    }

    titleEl.parentNode.insertBefore(wrapper, titleEl);

    var configLink = wrapper.querySelector('.ct-config-link');
    if (configLink) {
      configLink.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        showConfigPanel();
      });
    }
  }

  function removeCommuteDisplay() {
    var existing = document.querySelector('.job-detail-container .ct-commute-wrapper');
    if (existing) existing.remove();
  }

  function refreshCurrentDisplay() {
    var titleEl = document.querySelector('.job-detail-container .job-detail-body .title');
    if (!titleEl) return;
    var key = resolveCacheKey();
    var wrapper = titleEl.parentNode.querySelector('.ct-commute-wrapper');
    if (!wrapper) {
      injectCommuteInfo();
      return;
    }
    var entry = cache[key];
    if (!entry) {
      // 尝试 alternate key 迁移
      var altKey = (key === resolveJobId()) ? getSecurityIdFromPanel() : resolveJobId();
      if (altKey && altKey !== key && cache[altKey] && cache[altKey]._ts) {
        entry = cache[altKey];
        delete cache[altKey];
        dbDeleteRoute(altKey).catch(function(){});
        saveRoute(key, entry);
      }
    }
    if (entry) {
      wrapper.innerHTML = getCommuteHtml(entry);
    }
  }

  // ==================== MutationObserver ====================

  function setupDetailObserver() {
    var observer = new MutationObserver(function () {
      // 检查详情面板是否存在
      var container = document.querySelector('.job-detail-container');
      if (container && container.querySelector('.job-detail-body .title')) {
        injectCommuteInfo();
      } else if (!container) {
        // 详情面板关闭
        currentJobId = null;
        removeCommuteDisplay();
      }
    });

    // 观察整个 body，但只关注子节点变化
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  // ==================== 配置面板 UI ====================

  function createStyles() {
    GM_addStyle([
      '/* 设置按钮 */',
      '#ct-settings-btn {',
      '  position: fixed; bottom: 80px; right: 20px; z-index: 99999;',
      '  width: 44px; height: 44px; border-radius: 50%;',
      '  background: #1677ff; color: #fff; border: none;',
      '  font-size: 20px; cursor: pointer; box-shadow: 0 4px 12px rgba(22,119,255,0.4);',
      '  display: flex; align-items: center; justify-content: center;',
      '  transition: transform 0.2s, box-shadow 0.2s;',
      '}',
      '#ct-settings-btn:hover { transform: scale(1.1); box-shadow: 0 6px 16px rgba(22,119,255,0.5); }',
      '',
      '/* 设置面板遮罩 */',
      '.ct-overlay {',
      '  position: fixed; inset: 0; z-index: 100000;',
      '  background: rgba(0,0,0,0.45);',
      '  display: flex; align-items: center; justify-content: center;',
      '}',
      '',
      '/* 设置面板 */',
      '.ct-panel {',
      '  background: #fff; border-radius: 12px; padding: 24px;',
      '  width: 420px; max-width: 95vw; max-height: 85vh; overflow-y: auto;',
      '  box-shadow: 0 8px 32px rgba(0,0,0,0.15);',
      '  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;',
      '}',
      '.ct-panel h3 { margin: 0 0 20px; font-size: 18px; color: #1a1a1a; }',
      '.ct-panel label { display: block; margin-bottom: 4px; font-size: 13px; color: #666; font-weight: 500; }',
      '.ct-panel input[type="text"] {',
      '  width: 100%; padding: 8px 12px; border: 1px solid #d9d9d9; border-radius: 6px;',
      '  font-size: 14px; box-sizing: border-box; margin-bottom: 12px;',
      '  transition: border-color 0.2s;',
      '}',
      '.ct-panel input[type="text"]:focus { border-color: #1677ff; outline: none; box-shadow: 0 0 0 2px rgba(22,119,255,0.15); }',
      '',
      '/* 出行方式多选 */',
      '.ct-mode-options { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }',
      '.ct-mode-chip {',
      '  padding: 6px 14px; border: 1px solid #d9d9d9; border-radius: 20px;',
      '  font-size: 13px; cursor: pointer; user-select: none;',
      '  transition: all 0.2s; background: #fafafa;',
      '}',
      '.ct-mode-chip:hover { border-color: #1677ff; }',
      '.ct-mode-chip.ct-checked { background: #1677ff; color: #fff; border-color: #1677ff; }',
      '',
      '/* 按钮 */',
      '.ct-panel .ct-buttons { display: flex; gap: 8px; margin-top: 8px; }',
      '.ct-panel button {',
      '  flex: 1; padding: 8px 16px; border: none; border-radius: 6px;',
      '  font-size: 14px; cursor: pointer; transition: opacity 0.2s;',
      '}',
      '.ct-panel button:hover { opacity: 0.85; }',
      '.ct-btn-primary { background: #1677ff; color: #fff; }',
      '.ct-btn-default { background: #f0f0f0; color: #333; }',
      '.ct-btn-danger { background: #ff4d4f; color: #fff; }',
      '',
      '/* 提示 & 状态 */',
      '.ct-hint { font-size: 12px; color: #999; margin-bottom: 12px; line-height: 1.6; }',
      '.ct-hint a { color: #1677ff; }',
      '.ct-status { font-size: 13px; margin-bottom: 12px; padding: 8px 12px; border-radius: 6px; display: none; }',
      '.ct-status.ct-show { display: block; }',
      '.ct-status-success { background: #f6ffed; color: #52c41a; border: 1px solid #b7eb8f; }',
      '.ct-status-error { background: #fff2f0; color: #ff4d4f; border: 1px solid #ffccc7; }',
      '.ct-status-info { background: #e6f7ff; color: #1677ff; border: 1px solid #91d5ff; }',
      '',
      '/* 当前配置摘要 */',
      '.ct-config-summary { font-size: 12px; color: #999; margin-top: 12px; padding-top: 12px; border-top: 1px solid #f0f0f0; }',
      '',
      '/* 通勤信息展示 */',
      '.ct-commute-wrapper { display: block; margin-top: 4px; font-size: 13px; }',
      '.ct-commute-info { color: #666; }',
      '.ct-commute-info.ct-loading { color: #faad14; }',
      '.ct-commute-info.ct-error { color: #ff4d4f; }',
      '.ct-commute-info.ct-no-config { color: #999; }',
      '.ct-mode { display: inline-block; }',
      '.ct-mode.ct-ok { color: #52c41a; }',
      '.ct-mode.ct-error { color: #ff4d4f; cursor: help; }',
      '.ct-mode.ct-pending { color: #d9d9d9; }',
      '.ct-route { display: inline-block; white-space: nowrap; }',
      '.ct-route-desc { color: #999; font-size: 11px; margin-left: 1px; }',
      '.ct-sep { color: #e8e8e8; margin: 0 2px; }',
      '.ct-config-link { color: #1677ff; cursor: pointer; text-decoration: underline; }'
    ].join('\n'));
  }

  function showConfigPanel() {
    // 移除旧面板
    var old = document.querySelector('.ct-overlay');
    if (old) old.remove();

    var overlay = document.createElement('div');
    overlay.className = 'ct-overlay';

    var modesHtml = TRAVEL_MODES.map(function (m) {
      var checked = config.modes.indexOf(m.key) !== -1;
      return '<span class="ct-mode-chip' + (checked ? ' ct-checked' : '') + '" data-mode="' + m.key + '">' + m.icon + ' ' + m.label + '</span>';
    }).join('');

    var hasHome = config.homeLat && config.homeLng;

    overlay.innerHTML = [
      '<div class="ct-panel">',
        '<h3>📍 通勤设置</h3>',
        '<label>高德地图 API Key</label>',
        '<input type="text" id="ct-input-key" placeholder="输入你的 Web服务 API Key" value="' + escapeHtml(config.apiKey) + '">',
        '<div class="ct-hint">还没有 Key？<a href="https://console.amap.com/dev/key/app" target="_blank">点击这里申请</a>，选择"Web服务"类型即可。个人开发者每天 5000 次免费调用。</div>',
        '<label>出发点地址</label>',
        '<input type="text" id="ct-input-address" placeholder="例如：深圳市南山区科技园" value="' + escapeHtml(config.homeAddress) + '">',
        '<div class="ct-hint">输入详细地址以精确定位。点击"校验地址"将调用地理编码确认坐标。</div>',
        '<label>出行方式（可多选）</label>',
        '<div class="ct-mode-options" id="ct-mode-options">' + modesHtml + '</div>',
        '<div class="ct-status" id="ct-status"></div>',
        '<div class="ct-buttons">',
          '<button class="ct-btn-default" id="ct-btn-geocode">📍 校验地址</button>',
          '<button class="ct-btn-primary" id="ct-btn-save">✅ 保存设置</button>',
        '</div>',
        '<div class="ct-buttons" style="margin-top:4px">',
          '<button class="ct-btn-dashed" id="ct-btn-export" style="flex:1;padding:6px 8px;border:1px dashed #d9d9d9;border-radius:6px;font-size:12px;cursor:pointer;background:#fff;color:#666;">📤 导出数据</button>',
          '<button class="ct-btn-dashed" id="ct-btn-import" style="flex:1;padding:6px 8px;border:1px dashed #d9d9d9;border-radius:6px;font-size:12px;cursor:pointer;background:#fff;color:#666;">📥 导入数据</button>',
          '<button class="ct-btn-dashed" id="ct-btn-clear-cache" style="flex:1;padding:6px 8px;border:1px dashed #d9d9d9;border-radius:6px;font-size:12px;cursor:pointer;background:#fff;color:#999;">🗑 清除</button>',
        '</div>',
        (hasHome ? '<div class="ct-config-summary">✅ 当前出发点：' + escapeHtml(config.homeAddress) + '（已定位）</div>' : '<div class="ct-config-summary">⚠ 尚未设置出发点或地址未校验</div>'),
      '</div>'
    ].join('');

    document.body.appendChild(overlay);

    // 绑定事件
    overlay.querySelector('#ct-btn-save').addEventListener('click', function () {
      config.apiKey = overlay.querySelector('#ct-input-key').value.trim();
      config.homeAddress = overlay.querySelector('#ct-input-address').value.trim();
      saveConfig();
      showStatus('ct-status', '✅ 设置已保存', 'success');
      setTimeout(function () { overlay.remove(); }, 800);
    });

    overlay.querySelector('#ct-btn-geocode').addEventListener('click', function () {
      var addr = overlay.querySelector('#ct-input-address').value.trim();
      var key = overlay.querySelector('#ct-input-key').value.trim();
      if (!key) { showStatus('ct-status', '⚠ 请先输入 API Key', 'error'); return; }
      if (!addr) { showStatus('ct-status', '⚠ 请输入出发点地址', 'error'); return; }
      // 临时使用 key 做地理编码
      showStatus('ct-status', '⏳ 正在查询地址坐标...', 'info');
      geocodeAddress(addr, key, function (err, result) {
        if (err) {
          showStatus('ct-status', '⚠ ' + err.message, 'error');
        } else {
          config.homeAddress = result.address;
          config.homeLng = result.lng;
          config.homeLat = result.lat;
          config.homeCityCode = result.citycode || '';
          overlay.querySelector('#ct-input-address').value = result.address;
          config.apiKey = key;
          saveConfig();
          showStatus('ct-status', '✅ 定位成功：' + result.address + '（' + result.lng.toFixed(4) + ', ' + result.lat.toFixed(4) + '）', 'success');
          // 更新底部摘要
          var summaryEl = overlay.querySelector('.ct-config-summary');
          if (summaryEl) {
            summaryEl.textContent = '✅ 当前出发点：' + result.address + '（已定位）';
          }
        }
      });
    });

    overlay.querySelector('#ct-btn-clear-cache').addEventListener('click', function () {
      cache = {};
      dbClearRoutes().then(function () {
        showStatus('ct-status', '✅ 通勤缓存已清除', 'success');
        refreshCurrentDisplay();
      }).catch(function () {
        showStatus('ct-status', '⚠ 清除失败', 'error');
      });
    });

    // 导出
    overlay.querySelector('#ct-btn-export').addEventListener('click', function () {
      dbGetAllRoutes().then(function (rows) {
        var data = {
          version: 2,
          exportedAt: new Date().toISOString(),
          origin: {
            address: config.homeAddress,
            lng: config.homeLng,
            lat: config.homeLat
          },
          routes: rows.map(function (r) {
            var clean = {};
            Object.keys(r).forEach(function (k) {
              if (k !== '_pending') clean[k] = r[k];
            });
            return clean;
          })
        };
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'boss-commute-data-' + new Date().toISOString().slice(0, 10) + '.json';
        a.click();
        URL.revokeObjectURL(a.href);
        showStatus('ct-status', '✅ 已导出 ' + rows.length + ' 条通勤数据', 'success');
      }).catch(function () {
        showStatus('ct-status', '⚠ 导出失败', 'error');
      });
    });

    // 导入
    overlay.querySelector('#ct-btn-import').addEventListener('click', function () {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.addEventListener('change', function () {
        var file = input.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          try {
            var data = JSON.parse(reader.result);
            if (!data.routes || !Array.isArray(data.routes)) {
              showStatus('ct-status', '⚠ 文件格式不正确（缺少 routes 数组）', 'error');
              return;
            }
            var count = data.routes.length;
            dbImportRoutes(data.routes, true).then(function () {
              // 刷新内存缓存
              cache = {};
              return dbGetAllRoutes();
            }).then(function (rows) {
              rows.forEach(function (r) { if (r.jobId) cache[r.jobId] = r; });
              showStatus('ct-status', '✅ 已导入 ' + count + ' 条通勤数据', 'success');
              refreshCurrentDisplay();
            }).catch(function () {
              showStatus('ct-status', '⚠ 导入失败', 'error');
            });
          } catch (e) {
            showStatus('ct-status', '⚠ 文件解析失败: ' + e.message, 'error');
          }
        };
        reader.readAsText(file);
      });
      input.click();
    });

    // 出行方式多选
    overlay.querySelector('#ct-mode-options').addEventListener('click', function (e) {
      var chip = e.target.closest('.ct-mode-chip');
      if (!chip) return;
      var mode = chip.getAttribute('data-mode');
      var idx = config.modes.indexOf(mode);
      if (idx === -1) {
        config.modes.push(mode);
        chip.classList.add('ct-checked');
      } else {
        config.modes.splice(idx, 1);
        chip.classList.remove('ct-checked');
      }
    });

    // 点击遮罩关闭
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) overlay.remove();
    });
  }

  function showStatus(id, message, type) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = message;
    el.className = 'ct-status ct-show ct-status-' + type;
  }

  // ==================== 初始化 ====================

  function init() {
    loadConfig();
    loadCache();
    createStyles();
    setupApiInterceptor();
    setupDetailObserver();
    createSettingsButton();
  }

  function createSettingsButton() {
    var btn = document.createElement('button');
    btn.id = 'ct-settings-btn';
    btn.title = '通勤设置';
    btn.innerHTML = '📍';
    btn.addEventListener('click', showConfigPanel);
    document.body.appendChild(btn);
  }

  // 页面加载完成后初始化
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    setTimeout(init, 500);
  } else {
    window.addEventListener('DOMContentLoaded', function () { setTimeout(init, 500); });
  }

})();
