/* kjm IDE 前端：只负责界面和发消息，编译 / 网络 / 提交都在 C++ 宿主里做。 */
(function () {
  'use strict';

  var chapters = [], cur = null, prob = null, editor = null;
  var state = { online: true, host: '', compiler: '', chapters: [] };
  var seq = 0, pending = {};
  var readSet = {};                 // 已读章节 w -> true（按章节号）
  var doneKeys = {};            // 'w|题号' -> true，完成状态只认服务器
  var chapterProblems = {};     // w -> [题号...]，题库清单来自服务器
  var localBank = {};           // w -> [{id,title,dif}...]，随客户端分发的本地题库，启动即用
  var probW = 0, probI = -1;
  var chatName = '', chatLastId = 0, chatTimer = null, chatES = null, unread = 0;
  var me = null;                    // 我的资料（币/好友码/装扮）
  var profileNamed = false;         // 云端是否已确认昵称（以服务端为准，重装不丢）
  var APP_VER = 'V12.6.0';          // 客户端本地版本，用于自动更新比对
  var deviceId = '';                // 本机持久设备凭证（服务端身份隔离，同网不串号）
  function devParam() { return deviceId ? '&device=' + enc(deviceId) : ''; }
  var catalog = [], myFriends = [], pmWith = null, pmLastId = 0, pmTimer = null;
  var pageRestored = false;         // 启动恢复页面前不写本地页状态，避免被 openChapter 覆盖

  var $ = function (id) { return document.getElementById(id); };

  function status(s) { $('runStatus').textContent = s; }
  function out(text, kind) {
    var el = $('output');
    if (text) el.textContent += text + '\n';
    if (kind) el.className = kind;
    el.scrollTop = el.scrollHeight;
  }
  // 清空运行结果框（每次点运行/样例前调用）
  function clrOut() {
    var el = $('output');
    el.textContent = '';
    el.className = '';
  }
  // 轻提示：签到/好友/商城/昵称等杂项消息，不污染"运行结果"框
  var toastTimer = null;
  function note(text, kind) {
    var el = $('toast');
    if (!el) { out(text, kind); return; }
    el.textContent = text;
    el.className = 'toast' + (kind ? ' ' + kind : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 2600);
  }

  /* ---- 和 C++ 通信 ---- */
  function call(cmd, p, cb) {
    var id = ++seq;
    if (cb) pending[id] = cb;
    var msg = { id: id, cmd: cmd };
    if (p) for (var k in p) msg[k] = p[k];
    window.chrome.webview.postMessage(JSON.stringify(msg));
  }
  window.__kjmReply = function (txt) {
    var d;
    try { d = JSON.parse(txt); } catch (e) { return; }
    // 消息 id 用 rid（题目等业务数据里也有 id，避免同名覆盖）；兼容旧版 id
    var mid = (typeof d.rid !== 'undefined') ? d.rid : d.id;
    var cb = pending[mid];
    if (cb) { delete pending[mid]; cb(d); }
  };
  window.__kjmEvent = function (txt) {
    var d;
    try { d = JSON.parse(txt); } catch (e) { return; }
    if (d.type === 'output') out(d.text, d.kind);
    if (d.type === 'status') status(d.text);
    if (d.type === 'loginDone') {
      status('洛谷已登录');
      $('loginLabel').textContent = '已登录';
      note('洛谷登录成功', 'out-ok');
    }
    if (d.type === 'submitResult') {
      if (d.rid) {
        var st = Number(d.status || 0);
        var names = {0:'等待评测',1:'评测中',2:'编译错误 CE',3:'输出超限 OLE',4:'内存超限 MLE',
                     5:'时间超限 TLE',6:'答案错误 WA',7:'运行错误 RE',11:'未知错误 UKE',12:'通过 AC',14:'未通过'};
        var label = names[st] || ('评测中(' + st + ')');
        var passed = (st === 12);
        var sm = '提交成功 R' + d.rid + '：' + label;
        status(passed ? '评测通过' : (st <= 1 ? '已提交，评测中' : '评测未通过'));
        note(sm, passed ? 'out-ok' : 'out-err');
        out(sm, passed ? 'out-ok' : '');
        if (passed) {
          var ctx = null;
          try { ctx = JSON.parse(localStorage.getItem('kjmSubmitCtx') || 'null'); } catch (e) {}
          if (ctx && ctx.w > 0 && ctx.pid) markDone(ctx.w, ctx.pid);
        }
      } else {
        status('提交失败');
        var em2 = '提交失败：' + (d.error || '未知原因');
        note(em2, 'out-err');
        out(em2 + '。请先在应用里点「登录洛谷」重新登录，再重试提交。', 'out-err');
      }
    }
  };

  /* ---- 章节 / 题目列表（按顺序解锁） ---- */
  // 完成状态只认服务器：doneKeys 由 /api/progress 返回，题库清单由 /api/tk/list 返回
  function markDone(w, pid) {
    doneKeys[w + '|' + pid] = true;
    syncProgressCloud();
    renderChapters($('search').value);
  }
  function chapterDone(w) {
    var ids = chapterProblems[w];
    if (!ids) return !!readSet[w];        // 清单还没回来时不误锁
    if (!ids.length) return !!readSet[w]; // 没题的章节以打开为准
    for (var i = 0; i < ids.length; i++) {
      if (!doneKeys[w + '|' + ids[i]]) return false;
    }
    return true;
  }
  function unlocked(w) {
    if (w <= 0) return true;                       // 第 0 章（导读）永远开放
    if (me && me.gold) return true;                // 作者全解锁
    if (readSet[w]) return true;                   // 已经打开过的章节不倒锁
    return chapterDone(w - 1);                     // 必须做完上一章全部题目
  }

  function renderChapters(kw) {
    var box = $('chapterList'), html = '';
    kw = (kw || '').trim();
    for (var i = 0; i < state.chapters.length; i++) {
      var c = state.chapters[i];
      var label = c.name || ('第 ' + c.w + ' 章');
      if (kw && label.indexOf(kw) < 0 && String(c.w).indexOf(kw) < 0) continue;
      var lock = !unlocked(c.w);
      var done = !!readSet[c.w];
      var cls = 'item' + (cur && cur.w === c.w && !prob ? ' active' : '') +
                (lock ? ' locked' : '') + (done ? ' done' : '');
      var badge = lock ? '🔒' : (done ? '✓' : '');
      html += '<div class="' + cls + '" data-w="' + c.w + '">' +
              '<span class="num">' + c.w + '</span>' +
              '<span class="label">' + esc(label) + '</span>' +
              '<span class="badge">' + badge + '</span></div>';
    }
    box.innerHTML = html;
    var items = box.querySelectorAll('.item');
    for (var j = 0; j < items.length; j++) {
      items[j].onclick = function () {
        var w = parseInt(this.getAttribute('data-w'), 10);
        if (!unlocked(w)) { note('先做完第 ' + (w - 1) + ' 章的全部题目才能进入这里', 'out-dim'); return; }
        openChapter(w);
      };
    }
    // 进度
    var doneCount = 0;
    for (var k in readSet) if (readSet[k]) doneCount++;
    var total = state.chapters.length;
    $('progressText').textContent = doneCount + ' / ' + total;
    $('progressBar').style.width = (total ? (doneCount / total * 100) : 0) + '%';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function openChapter(w, keepPage) {
    for (var i = 0; i < chapters.length; i++) if (chapters[i].w === w) { cur = chapters[i]; break; }
    if (!cur) return;
    if (!keepPage) {
      prob = null;
      switchPage('tutorial');
    }
    $('chapName').textContent = cur.name || ('第 ' + w + ' 章');
    $('probName').textContent = '教程';
    $('probCrumbWrap').classList.add('hidden');
    if (window.KjmMedia) window.KjmMedia.renderChapter(w, cur, $('docView'), $('docMedia'));
    else { $('docView').textContent = cur.text; $('docView').classList.remove('hidden'); }
    $('editorWrap').classList.add('hidden');
    // 进章节：先只显示章节目录；loadProblems 成功后才切到题目列表（见 renderProblemList）
    $('chapterList').classList.remove('hidden');
    $('problemList').classList.add('hidden');
    readSet[w] = true;                       // 打开即算学过，解锁下一章
    renderChapters($('search').value);
    call('saveProgress', { w: w, i: -1 });
    syncProgressCloud();
    if (state.online) loadProblems(w);
  }

  // 本地题库随客户端分发，启动时读进来，列表显示不依赖任何网络回包
  function loadLocalBank(cb) {
    fetch('bank-local.json').then(function (r) { return r.json(); }).then(function (d) {
      if (d && typeof d === 'object') localBank = d;
      if (window.KjmGuide) window.KjmGuide.bank = localBank;
    }).catch(function (e) {}).then(function () { if (cb) cb(); });
  }

  function fetchChapterProblems(w, cb) {
    var local = localBank[String(w)] || [];
    var ids = local.map(function (q) { return q.id; });
    chapterProblems[w] = ids;
    if (ids.length) { if (cb) cb(ids); return; }
    // 本地没有再用网络补（离线用户靠本地题库）
    if (!state.online) { if (cb) cb([]); return; }
    apiGet('/api/tk/list?w=' + w + '&offset=0&limit=200', function (d) {
      var net = (d && d.ok && Array.isArray(d.items)) ? d.items.map(function (q) { return q.id; }) : [];
      if (net.length) { chapterProblems[w] = net; localBank[String(w)] = d.items; }
      if (cb) cb(chapterProblems[w] || []);
    });
  }

  function renderProblemList(w, n) {
    var box = $('problemList'), html = '';
    var list = localBank[String(w)] || [];
    for (var i = 0; i < n && i < 300; i++) {
      var q = list[i];
      var label = q ? (q.id + (q.title ? ' · ' + q.title : '')) : ('第 ' + (i + 1) + ' 题');
      html += '<div class="item" data-i="' + i + '"><span class="num">' + (i + 1) + '</span>' + esc(label) + '</div>';
    }
    box.innerHTML = html;
    box.classList.remove('hidden');
    $('chapterList').classList.add('hidden');   // 题目列表与章节列表互斥，避免混在一起
    var items = box.querySelectorAll('.item');
    for (var j = 0; j < items.length; j++) {
      items[j].onclick = function () { openProblem(w, parseInt(this.getAttribute('data-i'), 10)); };
    }
  }
  function loadProblems(w) {
    var local = localBank[String(w)] || [];
    if (local.length) { renderProblemList(w, local.length); return; }
    fetchChapterProblems(w, function (ids) {
      if (ids && ids.length) { renderProblemList(w, ids.length); return; }
      call('getCount', { w: w }, function (r) {
        if (r.ok && r.count) renderProblemList(w, r.count);
      });
    });
  }

  /* ---- 分级解题引导：价格和解锁状态以服务端为准，不直接给答案 ---- */
  var guideView = null;
  function drawGuideView() {
    if (!guideView || !window.KjmGuide) return;
    var v = guideView, box = v.container;
    var st = v.state || { rule: window.KjmGuide.rule(v.info.dif) };
    box.innerHTML = (v.prefix || '') + window.KjmGuide.build(v.info, st) + (v.suffix || '');
    var back = box.querySelector('#btnProbBack');
    if (back) back.onclick = showProbStatement;
    var go = box.querySelector('#exGoCode');
    if (go) go.onclick = function () { openExamProblem(v.info); };
    var cs = box.querySelectorAll('[data-guide-ch]');
    for (var i = 0; i < cs.length; i++) {
      cs[i].onclick = function () { openChapter(Number(this.getAttribute('data-guide-ch'))); };
    }
    var bs = box.querySelectorAll('[data-unlock]');
    for (var j = 0; j < bs.length; j++) {
      bs[j].onclick = function () { unlockGuideLevel(Number(this.getAttribute('data-unlock'))); };
    }
  }
  function drawAiGuideView() {
    if (!guideView || !guideView.info) return;
    var v = guideView, rec = v.info, g = rec.guide || [];
    var lv = window.KjmGuide ? window.KjmGuide.difName(rec.dif) : '';
    var h = '<div class="guide-box">' +
      '<div class="guide-head"><b>分级解题引导 · AI 模拟题（免费）</b>' +
      '<span class="guide-meta">AI模拟 · ' + esc(rec.lvl || '') + ' · ' + esc(lv) + '</span></div>' +
      '<div class="guide-sec">★ 由服务端参数化生成，与 CCF 真题分开；不扣小白币、做完也不加币，仅供练习。</div>' +
      (g[0] ? '<div class="guide-sec">① 方向提示：' + esc(g[0]) + '</div>' : '') +
      (g[1] ? '<div class="guide-sec">② 关键步骤：' + esc(g[1]) + '</div>' : '') +
      (g[2] ? '<div class="guide-sec">③ 完整引导：' + esc(g[2]) + '</div>' : '') +
      '</div>';
    v.container.innerHTML = (v.prefix || '') + h + (v.suffix || '');
    var back = v.container.querySelector('#btnProbBack');
    if (back) back.onclick = showProbStatement;
    var go = v.container.querySelector('#exGoCode');
    if (go) go.onclick = function () { openExamProblem(rec); };
  }
  function loadGuideState(info, container, prefix, suffix) {
    if (!window.KjmGuide) return;
    guideView = { info: info, container: container, prefix: prefix || '', suffix: suffix || '', state: null };
    drawGuideView();   // 先显示扣币规则和价格，不等网络
    if (!state.online) {
      guideView.state = { free: true, paidLevel: 3, coins: 0, rule: window.KjmGuide.rule(info.dif) };
      drawGuideView();
      return;
    }
    var pid = String(info.id || '');
    apiGet('/api/guide/state?pid=' + enc(pid), function (d) {
      if (!d || !d.ok || !guideView || guideView.info !== info) return;
      guideView.state = { coins: d.coins, paidLevel: d.paidLevel, free: d.free, rule: d.dif };
      if (typeof d.coins === 'number') { if (me) me.coins = d.coins; $('coinsNum').textContent = d.coins; }
      drawGuideView();
    });
  }
  function unlockGuideLevel(lv) {
    if (!guideView) return;
    var v = guideView, rule = (v.state && v.state.rule) || window.KjmGuide.rule(v.info.dif);
    var cost = rule.costs[lv - 1];
    var rw = rule.reward * (v.info.ai ? 3 : 1);
    if (v.state && v.state.free) { note('作者设备免扣，已解锁', 'out-ok'); return; }
    if (v.state && typeof v.state.coins === 'number' && v.state.coins < cost) {
      note('小白币不够：解锁本级需 ' + cost + ' 币，当前 ' + v.state.coins +
        ' 币。做完题目/学完章按难度加币，或每日签到领取，别光看题解。', 'out-err');
      return;
    }
    if (!confirm('查看「第 ' + lv + ' 级引导」将扣除 ' + cost + ' 小白币（做完本题可得 ' + rule.reward +
      ' 币，按难度计价；做对可得 ' + rw + ' 币' + (v.info.ai ? '（AI 题 3 倍）' : '') + '）。同一级只扣一次，重看免费。确定扣币解锁？')) return;
    apiPost('/api/guide/unlock', { pid: String(v.info.id || ''), level: lv }, function (d) {
      if (!d || !d.ok) { note((d && d.error) || '解锁失败，请稍后重试', 'out-err'); return; }
      if (typeof d.coins === 'number') {
        v.state = Object.assign({}, v.state || {}, { coins: d.coins, paidLevel: d.paidLevel, free: !!d.free, rule: d.rule || rule });
        if (me) me.coins = d.coins;
        $('coinsNum').textContent = d.coins;
        if ($('shopCoins')) $('shopCoins').textContent = d.coins;
        if ($('shopCoinsSide')) $('shopCoinsSide').textContent = d.coins;
      } else if (v.state) {
        v.state.paidLevel = Math.max(v.state.paidLevel || 0, d.paidLevel || lv);
      }
      note(d.paid ? ('已扣 ' + d.cost + ' 小白币解锁第 ' + lv + ' 级引导；做完本题可赚 ' + rw + ' 币')
        : '本级已解锁，重看不扣币', 'out-ok');
      drawGuideView();
    });
  }

  // 所有题面统一走 Markdown + LaTeX 渲染器（支持标题/加粗/代码/表格/列表/公式）
  function fmtMathHtml(raw) {
    return window.KjmMarkdown
      ? window.KjmMarkdown.render(raw)
      : esc(raw == null ? '' : String(raw));
  }
  var probGuideInfo = null, probStatementHtml = '';
  function showProbStatement() {
    $('probInfo').innerHTML = probStatementHtml +
      (probGuideInfo && window.KjmGuide
        ? '<button class="prob-guide-btn" id="btnProbGuide">' +
          (probGuideInfo.ai ? '查看分级解题指导（看题解扣小白币 · AI 题做对加 3 倍）' :
            '查看分级解题指导（看题解扣小白币 · 按难度计价 · 不直接出答案）') + '</button>' : '');
    var b = $('btnProbGuide');
    if (b) b.onclick = showProbGuide;
  }
  function showProbGuide() {
    if (!probGuideInfo || !window.KjmGuide) return;
    loadGuideState(probGuideInfo, $('probInfo'),
      '<button class="prob-guide-btn" id="btnProbBack">‹ 返回题面</button>', '');
  }
  function tagNamesOf(ids) {
    var D = window.KjmExamBank && window.KjmExamBank.data;
    if (!D || !D.tags || !ids) return [];
    var out = [];
    for (var i = 0; i < ids.length; i++) if (D.tags[String(ids[i])]) out.push(D.tags[String(ids[i])]);
    return out;
  }
  function guideOfBank(r, w) {
    var D = window.KjmExamBank && window.KjmExamBank.data;
    var b = D && D.bank && D.bank[r.id];
    return {
      id: r.id, title: r.title, dif: r.dif || (b && b.dif) || '',
      tags: tagNamesOf(b ? b.tags : []), w: w != null ? w : (b ? b.w : null),
      chapters: chapters
    };
  }
  function guideOfExam(rec) {
    var g = {
      id: rec.id, title: rec.title, cat: rec.cat, yr: rec.yr, mo: rec.mo, lvl: rec.lvl,
      dif: rec.dif, rate: rec.rate, tags: tagNamesOf(rec.tags), chapters: chapters
    };
    if (rec.ai) { g.ai = true; g.guide = rec.guide || []; }
    if (rec.gesp) { g.gesp = true; g.cat = rec.cat || 'GESP题库'; g.levelId = rec.levelId; g.chapterId = rec.chapterId; }
    return g;
  }
  function renderProblemPanel(p, gInfo) {
    probGuideInfo = gInfo || null;
    var info = '【' + (p.title || '') + '】 ' + (p.dif || '') + '\n' +
               '题号：' + (p.id || '') + '\n' +
               '地址：' + (p.url || '') + '\n\n题目详情加载中...';
    probStatementHtml = fmtMathHtml(info);
    showProbStatement();
    if (p.ai || p.gesp) {
      probStatementHtml = fmtMathHtml('【' + (p.title || '') + '】 ' + (p.dif || '') + '\n\n' + (p.desc || ''));
      showProbStatement();
      return;
    }
    call('getStatement', { pid: p.id }, function (s) {
      if (!s.ok) { probStatementHtml = fmtMathHtml(info + '\n（题面加载失败，可点下方解题指导里的「洛谷题面」查看）'); showProbStatement(); return; }
      var t = '【' + (p.title || '') + '】 ' + (p.dif || '') + '　' + (p.url || '') + '\n\n';
      if (s.desc) t += '【题面】\n' + s.desc + '\n\n';
      if (s.input) t += '【输入】\n' + s.input + '\n\n';
      if (s.output) t += '【输出】\n' + s.output + '\n\n';
      if (s.samples && s.samples.length) {
        t += '【样例】\n';
        for (var k = 0; k < s.samples.length; k++) {
          t += '样例 ' + (k + 1) + '\n输入:\n' + s.samples[k][0] + '\n输出:\n' + s.samples[k][1] + '\n';
        }
      }
      probStatementHtml = fmtMathHtml(t);
      showProbStatement();
    });
  }
  function openProblem(w, i) {
    call('getProblem', { w: w, i: i }, function (r) {
      if (!r.ok) { note('取题失败：' + (r.error || '无响应'), 'out-err'); return; }
      prob = r; probW = w; probI = i;
      try { localStorage.setItem('kjmLastProb', JSON.stringify({ w: w, i: i })); } catch (e) {}
      switchPage('code');
      $('probName').textContent = r.id || ('第 ' + (i + 1) + ' 题');
      $('probCrumbWrap').classList.remove('hidden');
      $('docView').classList.add('hidden');
      $('editorWrap').classList.remove('hidden');
      renderProblemPanel(r, guideOfBank(r, w));
      call('saveProgress', { w: w, i: i });
      if (!state.online) markDone(w, r.id);      // 离线模式按打开题目算完成
      syncProgressCloud();
      call('loadCode', { w: w, i: i }, function (c) {
        var code = c.code || defaultCode();
        if (editor) editor.setValue(code);
        else { pendingCode = code; initEditor(); }   // Monaco 还没加载好，先存着
      });
    });
  }
  function openExamProblem(rec, stay) {
    var isAi = !!rec.ai, isGesp = !!rec.gesp, isLocal = isAi || isGesp, aiDesc = '';
    if (isAi) {
      aiDesc = (rec.desc || '') + '\n\n【输入格式】' + (rec.inputSpec || '') +
        '\n【输出格式】' + (rec.outputSpec || '') + '\n\n【样例】\n';
      var ss = rec.samples || [];
      for (var si = 0; si < ss.length; si++) {
        aiDesc += '样例 ' + (si + 1) + '\n输入:\n' + ss[si][0] + '\n输出:\n' + ss[si][1] + '\n';
      }
    } else if (isGesp) {
      aiDesc = (rec.desc || '') + (rec.hint ? '\n\n【提示】' + rec.hint : '') + '\n\n【样例】\n';
      var gs = rec.samples || [];
      for (var gi = 0; gi < gs.length; gi++) {
        aiDesc += '样例 ' + (gi + 1) + '\n输入:\n' + gs[gi][0] + '\n输出:\n' + gs[gi][1] + '\n';
      }
    }
    prob = { id: rec.id, title: rec.title, dif: window.KjmGuide ? window.KjmGuide.difName(rec.dif) : '',
             url: isLocal ? '' : ('https://www.luogu.com.cn/problem/' + rec.id),
             ai: isAi, gesp: isGesp, desc: aiDesc, samples: rec.samples || [] };
    probW = -1; probI = -1;
    if (!stay) switchPage('code');
    $('probName').textContent = rec.id;
    $('probCrumbWrap').classList.remove('hidden');
    $('docView').classList.add('hidden');
    $('editorWrap').classList.remove('hidden');
    renderProblemPanel(prob, guideOfExam(rec));
    if (editor) editor.setValue(defaultCode());
    else { pendingCode = defaultCode(); initEditor(); }
    if (!stay) note('已打开' + (isAi ? 'AI 模拟题 ' : '真题 ') + rec.id + '，可在「运行 / 样例测试」中验证', 'out-dim');
  }

  /* ---- 真题库（GESP / CSP-J / CSP-S / CSP-X 全部真题 + 逐题解题指导） ---- */
  window.KjmExamBank = {
    data: null,
    sel: null,
    loading: false,
    init: function () {
      if (this.data) { this.render(); return; }
      if (this.loading) return;
      this.loading = true;
      var self = this;
      fetch('exams.json').then(function (r) { return r.json(); }).then(function (d) {
        // 三个集合各自保持原始顺序：原真题 → AI 模拟题 → GESP 题库，不混排、不重排
        for (var z = 0; z < d.exams.length; z++) d.exams[z].set = 'orig';
        apiGet('/api/ai/bank', function (ad) {
          var ids = {};
          for (var z = 0; z < d.exams.length; z++) ids[d.exams[z].id] = 1;
          if (ad && ad.ok && ad.problems) {
            for (var k = 0; k < ad.problems.length; k++) {
              var q = Object.assign({ cat: 'AI模拟', yr: 0, set: 'ai' }, ad.problems[k]);
              if (!ids[q.id]) { d.exams.push(q); ids[q.id] = 1; }
            }
          }
          apiGet('/api/gesp/list', function (gd) {
            if (gd && gd.ok) self.chapters = gd.chapters || [];
            if (gd && gd.ok && gd.problems) {
              for (var m = 0; m < gd.problems.length; m++) {
                var gp = Object.assign({ cat: 'GESP题库', yr: 0, set: 'gesp' }, gd.problems[m]);
                if (!ids[gp.id]) { d.exams.push(gp); ids[gp.id] = 1; }
              }
            }
            self.data = d; self.loading = false;
            if (window.KjmGuide) window.KjmGuide.chapters = chapters;
            self.bind();
            self.render();
          });
        });
      }).catch(function (e) {
        self.loading = false;
        $('examGuide').innerHTML = '<div class="ex-empty">真题库加载失败：' + esc(e.message) + '</div>';
      });
    },
    folder: { root: 'gespOrig', sub: '一级题', chapter: '', limit: 120 },
    viewList: [], index: null,
    roots: [
      { key: 'gespOrig', name: 'GESP真题' },
      { key: 'cspOrig', name: 'CSP真题' },
      { key: 'gespBank', name: 'GESP题库' },
      { key: 'ai', name: 'AI模拟题' },
      { key: 'graph', name: '图论算法' },
      { key: 'dp', name: '动态规划' },
      { key: 'basic', name: '搜索与基础' },
      { key: 'ds', name: '数据结构' },
      { key: 'math', name: '数学数论' },
      { key: 'dif', name: '按难度' },
    ],
    tagMap: (function () {
      var m = {
        '深度优先搜索 DFS': ['graph', '图的dfs遍历'], '图遍历': ['graph', '图的dfs遍历'],
        '遍历': ['graph', '图的dfs遍历'], '图': ['graph', '图的dfs遍历'],
        '广度优先搜索 BFS': ['graph', '图的bfs遍历'], '图论': ['graph', '图论建模'],
        '图论建模': ['graph', '图论建模'], '最短路': ['graph', '最短路'],
        '生成树': ['graph', '最小生成树'], '拓扑排序': ['graph', '拓扑排序'],
        '并查集': ['graph', '并查集'], '连通块': ['graph', '连通块'],
        '二分图': ['graph', '二分图'], '网络流': ['graph', '网络流'], 'Tarjan': ['graph', 'Tarjan'],
        '背包 DP': ['dp', '背包 DP'], '动态规划 DP': ['dp', '线性 DP'], '动态规划': ['dp', '线性 DP'],
        '区间 DP': ['dp', '区间 DP'], '树形 DP': ['dp', '树形 DP'], '数位 DP': ['dp', '数位 DP'],
        '递推': ['dp', '递推'], '记忆化搜索': ['dp', '记忆化搜索'],
        '动态规划优化': ['dp', 'DP 优化'], '状态合并': ['dp', 'DP 优化'], '四边形不等式': ['dp', 'DP 优化'],
        '二分': ['basic', '二分'], '枚举': ['basic', '枚举'], '分治': ['basic', '分治'],
        '剪枝': ['basic', '剪枝'], '排序': ['basic', '排序'], '模拟': ['basic', '模拟'],
        '贪心': ['basic', '贪心'], '递归': ['basic', '递归'], '高精度': ['basic', '高精度'],
        '字符串': ['basic', '字符串'],
        '栈': ['ds', '栈'], '队列': ['ds', '队列'], '堆': ['ds', '堆'], '优先队列': ['ds', '堆'],
        '单调队列': ['ds', '单调队列'], '树状数组': ['ds', '树状数组'], '线段树': ['ds', '线段树'],
        '哈希表': ['ds', '哈希表'], '链表': ['ds', '链表'], '二叉树': ['ds', '二叉树'],
        '线性数据结构': ['ds', '线性数据结构'],
        '数学': ['math', '数学'], '数论': ['math', '数论'], '计数': ['math', '计数'],
        '博弈论': ['math', '博弈论'], '离散化': ['math', '离散化'], '倍增': ['math', '倍增'],
        '三分': ['math', '三分'],
      };
      return m;
    })(),
    tagsOf: function (e) {
      var out = [], src = e.tags || [], D = this.data || {};
      for (var i = 0; i < src.length; i++) {
        var t = typeof src[i] === 'number' ? (D.tags && D.tags[String(src[i])] || '') : String(src[i]);
        if (t) out.push(t);
      }
      return out;
    },
    classify: function (e) {
      var out = [], self = this;
      if (e.set === 'orig' && e.cat === 'GESP') out.push(['gespOrig', (e.lvl || '其他') + '题']);
      if (e.set === 'orig' && /^CSP-/.test(e.cat || '')) out.push(['cspOrig', e.cat]);
      if (e.set === 'gesp') out.push(['gespBank', 'L' + (e.levelId || 1) + ' 级']);
      if (e.set === 'ai') out.push(['ai', window.KjmGuide.difName(e.dif || 1) + '题']);
      var ts = this.tagsOf(e);
      for (var i = 0; i < ts.length; i++) {
        var m = self.tagMap[ts[i]];
        if (m) out.push(m);
      }
      out.push(['dif', window.KjmGuide.difName(e.dif || 1)]);
      return out;
    },
    buildIndex: function () {
      var idx = {}, exams = this.data.exams;
      for (var r = 0; r < this.roots.length; r++) idx[this.roots[r].key] = {};
      for (var i = 0; i < exams.length; i++) {
        var e = exams[i], pairs = this.classify(e), seen = {};
        for (var p = 0; p < pairs.length; p++) {
          var rk = pairs[p][0], sn = pairs[p][1], k = rk + '\u0001' + sn;
          if (seen[k] || !idx[rk]) continue;
          seen[k] = 1;
          if (!idx[rk][sn]) idx[rk][sn] = [];
          idx[rk][sn].push(e);
        }
      }
      this.index = idx;
    },
    openFolder: function (rootKey, sub) {
      this.folder = { root: rootKey || '', sub: sub || '', chapter: '', limit: 120 };
      $('exKw').value = '';
      this.render();
    },
    bind: function () {
      var self = this;
      $('exKw').oninput = function () { self.folder.chapter = ''; self.render(); };
      $('exAiBtn').onclick = function () { self.aiPanel(); };
      $('exOpenCode').onclick = function () { if (self.sel) openExamProblem(self.sel); else note('先选一道题', 'out-err'); };
    },
    render: function () {
      if (!this.data) return;
      if (!this.index) this.buildIndex();
      if (window.KjmGuide) window.KjmGuide.chapters = chapters;
      var self = this, f = this.folder, idx = this.index;
      var kw = ($('exKw').value || '').trim().toLowerCase();
      var pool = [], ok = {};
      for (var i = 0; i < this.data.exams.length; i++) {
        var e = this.data.exams[i];
        if (f.chapter && e.chapterId !== f.chapter) continue;
        if (kw) {
          var tn = this.tagsOf(e).join(' ');
          if ((e.id + ' ' + e.title + ' ' + tn).toLowerCase().indexOf(kw) < 0) continue;
        }
        pool.push(e); ok[e.id] = true;
      }
      $('exCount').textContent = '收录 ' + this.data.exams.length + ' 题 · 当前 ' + pool.length + ' 题';
      var html = '', view = [];
      if (f.chapter) html = '<div class="fld-chip">章节 ' + esc(f.chapter) + '<span data-clear-ch="1">×</span></div>';
      for (var r = 0; r < this.roots.length; r++) {
        var R = this.roots[r], open = f.root === R.key, subs = idx[R.key] || {};
        var rcnt = 0, subNames = Object.keys(subs);
        for (var s = 0; s < subNames.length; s++) {
          for (var q = 0; q < subs[subNames[s]].length; q++) if (ok[subs[subNames[s]][q].id]) { rcnt++; break; }
        }
        html += '<div class="fld-cat' + (open ? ' open' : '') + '" data-root="' + esc(R.key) + '"><span class="fld-arrow">' +
          (open ? '▾' : '▸') + '</span><span class="fld-name">' + esc(R.name) + '</span><span class="fld-count">' + rcnt + '</span></div>';
        if (!open) continue;
        var DFO = { '入门': 1, '普及-': 2, '普及/提高-': 3, '普及+/提高': 4, '提高+/省选-': 5, '省选/NOI-': 6, 'NOI/NOI+/CTSC': 7, '未定级': 8 };
        subNames.sort(function (a, b) {
          var na = /^L(\d+)/.exec(a), nb = /^L(\d+)/.exec(b);
          if (na && nb) return Number(na[1]) - Number(nb[1]);
          var oa = /^([一二三四五六七八])(级题)/.exec(a), ob = /^([一二三四五六七八])(级题)/.exec(b);
          if (oa && ob) return '一二三四五六七八'.indexOf(oa[1]) - '一二三四五六七八'.indexOf(ob[1]);
          if (DFO[a] && DFO[b]) return DFO[a] - DFO[b];
          return a.localeCompare(b, 'zh');
        });
        var flat = f.chapter && !f.sub;
        for (var sn = 0; sn < subNames.length; sn++) {
          var name = subNames[sn], items = subs[name].filter(function (x) { return ok[x.id]; });
          if (!items.length) continue;
          var sOpen = f.sub === name;
          if (!flat) {
            html += '<div class="fld-dif' + (sOpen ? ' open' : '') + '" data-sub="' + esc(name) + '"><span class="fld-arrow">' +
              (sOpen ? '▾' : '▸') + '</span><span class="fld-name">' + esc(name) + '</span><span class="fld-count">' + items.length + '</span></div>';
          }
          if (!flat && !sOpen) continue;
          var shown = items.slice(0, f.limit);
          for (var z = 0; z < shown.length; z++) view.push(shown[z]);
          for (var j = 0; j < shown.length; j++) {
            var it = shown[j];
            html += '<div class="fld-prob' + (self.sel && self.sel.id === it.id ? ' on' : '') + '" data-id="' + esc(it.id) + '">' +
              '<span class="fld-pid">' + esc(it.id) + '</span><span class="fld-title">' + esc(window.KjmGuide.stripPrefix(it.title)) + '</span>' +
              '<span class="fld-sub">' + esc(window.KjmGuide.difName(it.dif || 1)) + '</span></div>';
          }
          if (items.length > f.limit) html += '<div class="fld-more" data-more="1">还有 ' + (items.length - f.limit) + ' 题 · 展开更多</div>';
        }
      }
      var box = $('examList');
      box.innerHTML = html || '<div class="ex-empty">没有匹配的题目</div>';
      this.viewList = view;
      var fc = box.querySelectorAll('[data-root]');
      for (var a = 0; a < fc.length; a++) fc[a].onclick = function () {
        var k = this.getAttribute('data-root');
        f.root = (f.root === k) ? '' : k; f.sub = ''; f.chapter = ''; f.limit = 120; self.render();
      };
      var fd = box.querySelectorAll('[data-sub]');
      for (var b = 0; b < fd.length; b++) fd[b].onclick = function () {
        var s = this.getAttribute('data-sub');
        f.sub = (f.sub === s) ? '' : s; f.limit = 120; self.render();
      };
      var more = box.querySelectorAll('[data-more]');
      for (var mo = 0; mo < more.length; mo++) more[mo].onclick = function () { f.limit += 200; self.render(); };
      var clear = box.querySelectorAll('[data-clear-ch]');
      for (var cc = 0; cc < clear.length; cc++) clear[cc].onclick = function () { f.chapter = ''; self.render(); };
      var probs = box.querySelectorAll('.fld-prob');
      for (var k2 = 0; k2 < probs.length; k2++) probs[k2].onclick = function () {
        var pid = this.getAttribute('data-id');
        for (var z2 = 0; z2 < view.length; z2++) if (view[z2].id === pid) { self.select(view[z2]); break; }
      };
      if (view.length && (!this.sel || view.indexOf(this.sel) < 0)) this.select(view[0]);
      else if (this.sel) this.showGuide(this.sel);
      else $('examGuide').innerHTML = '<div class="ex-empty">点开左侧文件夹，选择题目查看解题指导</div>';
    },
    select: function (rec) {
      this.sel = rec;
      var its = $('examList').querySelectorAll('.fld-prob');
      for (var i = 0; i < its.length; i++) its[i].classList.toggle('on', its[i].getAttribute('data-id') === rec.id);
      openExamProblem(rec, true);   // 直接装进中间 IDE + 题面，不用再点一次
      this.showGuide(rec);
    },
    // 段位页入口：按章节定位 GESP题库 文件夹，优先载入第一道未做题直接做
    gotoLevel: function (lv, chapterId) {
      if (!this.data) { this.init(); return; }
      var self = this;
      if (!chapterId && lv) {
        var cs = this.chapters || [];
        for (var i = 0; i < cs.length; i++) if (cs[i].levelId === Number(lv)) { chapterId = cs[i].id; break; }
      }
      this.folder = { root: 'gespBank', sub: '', chapter: chapterId || '', limit: 120 };
      $('exKw').value = ''; this.sel = null;
      this.render();
      switchPage('exams');
      var its = $('examList').querySelectorAll('.fld-prob'), pick = '';
      for (var k = 0; k < its.length; k++) {
        var pid = its[k].getAttribute('data-id');
        if (!doneKeys['0|' + pid]) { pick = pid; break; }
      }
      if (!pick && its.length) pick = its[0].getAttribute('data-id');
      for (var m = 0; m < its.length; m++) {
        if (its[m].getAttribute('data-id') === pick) { its[m].click(); break; }
      }
    },
    gotoProblem: function (pid) {
      if (!this.data) { this.init(); return; }
      var found = null;
      for (var i = 0; i < this.data.exams.length; i++) if (this.data.exams[i].id === String(pid)) { found = this.data.exams[i]; break; }
      if (!found) return false;
      var pairs = this.classify(found);
      var rk = pairs.length ? pairs[0][0] : 'dif', sub = pairs.length ? pairs[0][1] : '';
      this.folder = { root: rk, sub: sub, chapter: '', limit: 120 };
      $('exKw').value = ''; this.sel = null;
      this.render();
      switchPage('exams');
      var its = $('examList').querySelectorAll('.fld-prob');
      for (var k = 0; k < its.length; k++) if (its[k].getAttribute('data-id') === String(pid)) { its[k].click(); return true; }
      return false;
    },
    showGuide: function (rec) {
      var tip = rec.ai ? '（AI 题：出题扣币 · 样例全通过加 3 倍币）'
        : rec.gesp ? '（GESP 题库 · 样例全通过按难度加币）'
        : '（做完按难度加小白币）';
      var suffix = '<div style="margin-top:10px"><button class="media-btn primary" id="exGoCode">全屏打开 ' + esc(rec.id) + ' 写代码' + tip + '</button></div>';
      loadGuideState(guideOfExam(rec), $('examGuide'), '', suffix);
    },
    aiTopics: null, aiPrices: null, aiCoins: null, aiFree: false,
    paintAi: function () {
      var T = this.aiTopics || [], lv = Number($('aiLevel') ? $('aiLevel').value : 1) || 1;
      var cnt = Number($('aiNum') ? $('aiNum').value : 1) || 1;
      var cur = T.filter(function (x) { return x.level === lv; })[0] || { topics: [] };
      var sel = $('aiTopic');
      if (sel) {
        sel.innerHTML = '<option value="">随机考点</option>' + cur.topics.map(function (t) {
          return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>';
        }).join('');
      }
      var pr = (this.aiPrices && this.aiPrices[lv]) || { cost: 25, reward: 36 };
      var box = $('aiPrice');
      if (box) {
        box.innerHTML = '🪙 当前余额：<b>' + (this.aiCoins == null ? '...' : this.aiCoins) + ' 币</b>　|　' +
          '生成 <b>' + cnt + ' 题</b>扣 <b>' + (this.aiFree ? 0 : pr.cost * cnt) + ' 币</b>' +
          '　|　样例全通过可得 <b>+' + pr.reward * cnt + ' 币</b>（3 倍奖励）' +
          (this.aiFree ? '　<span class="guide-paid-tag">作者设备免扣</span>' : '');
      }
    },
    aiPanel: function () {
      var self = this;
      var opts = '';
      for (var i = 1; i <= 8; i++) opts += '<option value="' + i + '">' + '一二三四五六七八'[i - 1] + '级</option>';
      $('examGuide').innerHTML = '<div class="guide-box">' +
        '<div class="guide-head"><b>AI 出题 · 服务端参数化生成</b><span class="guide-meta">与正常题同规则计币</span></div>' +
        '<div class="guide-sec">按 GESP 考纲和级别实时合成题目与样例，样例由同参数参考解法算出并自检；' +
        '参考代码只留在服务端校验，绝不直接给答案。<b>出题先扣小白币，例题全部样例通过即算做对，按难度发 3 倍奖励</b>；' +
        '生成失败或限频自动退币，同一题只发一次奖励。生成的题持久化保存在服务端。</div>' +
        '<div class="guide-sec">级别 <select id="aiLevel" style="margin:0 6px">' + opts + '</select>' +
        ' 考点 <select id="aiTopic" style="margin:0 6px"><option value="">随机考点</option></select>' +
        ' 数量 <select id="aiNum" style="margin:0 6px"><option value="1">1 题</option><option value="2">2 题</option><option value="3">3 题</option></select></div>' +
        '<div class="guide-sec" id="aiPrice">价格加载中...</div>' +
        '<div style="margin-top:10px"><button class="media-btn primary" id="aiGenBtn">✦ 扣币生成新题</button> ' +
        '<button class="media-btn" id="aiBankBtn">精编题库 16 题</button> ' +
        '<button class="media-btn" id="aiGespBtn">GESP 题库 1740 题</button></div>' +
        '<div class="guide-sec" id="aiGenMsg">选择级别和数量后点「扣币生成新题」；也可切换到「GESP 题库」做服务端导入的题目。</div></div>';
      $('aiLevel').onchange = function () { self.paintAi(); };
      $('aiNum').onchange = function () { self.paintAi(); };
      $('aiBankBtn').onclick = function () { self.openFolder('ai'); };
      $('aiGespBtn').onclick = function () { self.openFolder('gespBank'); };
      $('aiGenBtn').onclick = function () { self.generateAi(); };
      if (self.aiTopics) { self.paintAi(); return; }
      apiGet('/api/ai/topics?name=' + enc(myName()), function (d) {
        if (d && d.ok) {
          self.aiTopics = d.topics || []; self.aiPrices = d.prices || {};
          self.aiCoins = d.coins; self.aiFree = !!d.free;
          self.paintAi();
        } else {
          var m = $('aiGenMsg'); if (m) m.textContent = '连接服务端失败，AI 出题暂不可用';
        }
      });
    },
    generateAi: function () {
      var self = this, msg = $('aiGenMsg');
      var lv = Number($('aiLevel') ? $('aiLevel').value : 1) || 1;
      var cnt = Number($('aiNum') ? $('aiNum').value : 1) || 1;
      var pr = (self.aiPrices && self.aiPrices[lv]) || { cost: 25, reward: 36 };
      var cost = self.aiFree ? 0 : pr.cost * cnt, reward = pr.reward * cnt;
      if (!self.aiFree && !confirm('生成 ' + cnt + ' 道 ' + lv + ' 级 AI 题将扣除 ' + cost +
          ' 小白币（当前 ' + (self.aiCoins == null ? '?' : self.aiCoins) + ' 币）；' +
          '做完并样例全通过可得 +' + reward + ' 币（3 倍奖励）。确定生成？')) return;
      if (msg) msg.textContent = '正在扣币并在服务端生成、自检样例...';
      apiPost('/api/ai/generate', {
        level: lv, topic: $('aiTopic') ? $('aiTopic').value : '', count: cnt, name: myName()
      }, function (d) {
        if (!d || !d.ok || !d.problems || !d.problems.length) {
          if (msg) msg.textContent = '生成失败：' + ((d && d.error) || '服务端未响应');
          if (d && typeof d.coins === 'number') {
            self.aiCoins = d.coins;
            $('coinsNum').textContent = d.coins;
            if ($('shopCoins')) $('shopCoins').textContent = d.coins;
            self.paintAi();
          }
          return;
        }
        if (typeof d.coins === 'number') {
          self.aiCoins = d.coins;
          $('coinsNum').textContent = d.coins;
          if ($('shopCoins')) $('shopCoins').textContent = d.coins;
          if ($('shopCoinsSide')) $('shopCoinsSide').textContent = d.coins;
          if (me) me.coins = d.coins;
          self.paintAi();
        }
        var ids = {};
        for (var i = 0; i < self.data.exams.length; i++) ids[self.data.exams[i].id] = 1;
        var added = [];
        for (var k = 0; k < d.problems.length; k++) {
          var q = Object.assign({ cat: 'AI模拟', yr: 0, set: 'ai' }, d.problems[k]);
          if (ids[q.id]) continue;
          // 追加在 AI 集合末尾，不打乱原真题与 AI 精编题的原始顺序
          var pos = -1;
          for (var p = self.data.exams.length - 1; p >= 0; p--) {
            if (self.data.exams[p].set === 'ai') { pos = p; break; }
          }
          if (pos >= 0) self.data.exams.splice(pos + 1, 0, q);
          else self.data.exams.push(q);
          ids[q.id] = 1; added.push(q);
        }
        var last = added.length ? added[added.length - 1] : null;
        self.sel = null;
        self.openFolder('ai', last ? (window.KjmGuide.difName(last.dif || 1) + '题') : '');
        if (last) self.select(last);
        if (msg) msg.textContent = '已生成 ' + added.length + ' 道新题并载入中间 IDE；扣 ' + (d.cost || 0) +
          ' 币，样例全通过可得 +' + (d.reward || reward) + ' 币';
      });
    }
  };

  /* ---- kjm 段位系统：档 / 阶位 / Karma 门槛 / 对应进度 + 荣誉档，直接跳题库做题 ---- */
  window.KjmLevel = {
    state: null, loading: false,
    load: function () {
      if (this.loading) return;
      var self = this;
      this.loading = true;
      apiGet('/api/level/state?name=' + enc(myName()), function (d) {
        self.loading = false;
        if (!d || !d.ok) {
          var box = $('realmTable');
          if (box) box.innerHTML = '<div class="ex-empty">段位进度加载失败，请点「刷新进度」重试</div>';
          return;
        }
        self.state = d;
        self.render();
      });
    },
    render: function () {
      var d = this.state, self = this, box = $('realmTable'), hero = $('realmHero');
      if (!d || !box || !hero) return;
      var cur = d.tier || {}, nxt = d.nextTier || null;
      $('lvSummary').textContent = '当前 ' + (cur.code || '') + ' · ' + (cur.name || '') + ' · 已全通 ' + (d.fullLevelCount || 0) + '/8 级';
      var need = nxt ? Math.max(0, nxt.threshold - d.karma) : 0;
      var span = nxt ? Math.max(1, nxt.threshold - (cur.threshold || 0)) : 1;
      var pct = nxt ? Math.max(0, Math.min(100, Math.round((d.karma - (cur.threshold || 0)) * 100 / span))) : 100;
      hero.innerHTML = '<div class="realm-badge">' + esc(cur.code || 'L0') + '</div>' +
        '<div class="realm-hero-main"><div class="realm-hero-line"><b>' + esc(cur.name || '初见') + '</b>' +
        '<span class="muted">当前段位 · 每做对 1 题 +' + (d.karmaPerProblem || 2) + ' Karma，只增不减</span></div>' +
        '<div class="realm-karma">Karma <b>' + d.karma + '</b><span>已做对 ' + d.doneCount + ' 题</span>' +
        '<span class="realm-gap">' + (nxt ? ('距「' + esc(nxt.name) + '」还差 ' + need + ' Karma') : '已抵达最高常规段位') + '</span></div>' +
        '<div class="realm-bar"><i style="width:' + pct + '%"></i></div></div>';
      var rows = '';
      for (var i = 0; i < (d.tiers || []).length; i++) {
        var t = d.tiers[i];
        var cls = 'realm-row' + (t.current ? ' current' : (t.achieved ? ' achieved' : '')) + (t.current ? ' clickable' : '');
        var st = t.current ? '当前段位' : (t.achieved ? '已达成' : '未达成');
        rows += '<tr class="' + cls + '" data-lv="' + (t.needLevel || 1) + '">' +
          '<td class="realm-code">' + esc(t.code) + '</td><td class="realm-name">' + esc(t.name) + '</td>' +
          '<td class="realm-th">' + t.threshold + '</td><td>' + esc(t.progress) + '</td>' +
          '<td class="realm-st">' + st + '</td></tr>';
      }
      var h = d.honor || {};
      rows += '<tr class="realm-row honor"><td class="realm-code">' + esc(h.code || '荣誉') + '</td>' +
        '<td class="realm-name">' + esc(h.name || '') + '</td><td class="realm-th">—</td>' +
        '<td>' + esc(h.desc || '') + '</td><td class="realm-st">荣誉档</td></tr>';
      box.innerHTML = '<table class="realm-grid"><thead><tr><th>档</th><th>阶位</th><th>Karma 门槛</th><th>对应进度</th><th>状态</th></tr></thead><tbody>' + rows + '</tbody></table>';
      var clickable = box.querySelectorAll('.realm-row.clickable');
      for (var k = 0; k < clickable.length; k++) {
        clickable[k].onclick = function () {
          if (window.KjmExamBank) window.KjmExamBank.gotoLevel(Number(this.getAttribute('data-lv')));
        };
      }
      var map = $('levelMap'), html = '';
      for (var j = 0; j < (d.levels || []).length; j++) {
        var L = d.levels[j];
        var pctL = L.total ? Math.round(L.done * 100 / L.total) : 0;
        var clsL = 'lv-card' + (L.full ? ' passed' : '');
        html += '<div class="' + clsL + '"><div class="lv-card-head">' +
          '<div class="lv-no">L' + L.id + '</div>' +
          '<div class="lv-info"><b>' + esc(L.name || '') + '</b><span class="lv-tag">' + esc(L.tag || '') + '</span></div>' +
          '<div class="lv-stat"><b>' + L.done + '/' + L.total + '</b><span>' + pctL + '%</span><span class="lv-badge">' + (L.full ? '本级全通' : '主线 ' + L.mainDone + '/' + L.mainTotal) + '</span></div>' +
          '</div><div class="lv-bar"><i style="width:' + pctL + '%"></i></div>';
        html += '<div class="lv-chs">';
        for (var m = 0; m < (L.chapters || []).length; m++) {
          var c = L.chapters[m];
          var cp = c.total ? Math.round(c.done * 100 / c.total) : 0;
          html += '<button class="lv-ch' + (c.done > 0 ? ' doing' : '') + '" data-lv="' + L.id + '" data-ch="' + esc(c.id) + '" title="' + esc(c.theme || '') + '">' +
            '<span class="lv-ch-id">' + esc(c.id) + '</span><b>' + esc(c.title || '') + '</b>' +
            '<span class="lv-ch-prog">' + c.done + '/' + c.total + '</span>' +
            '<i style="width:' + cp + '%"></i></button>';
        }
        html += '</div></div>';
      }
      map.innerHTML = html;
      var chs = map.querySelectorAll('.lv-ch');
      for (var n = 0; n < chs.length; n++) {
        chs[n].onclick = function () {
          if (window.KjmExamBank) window.KjmExamBank.gotoLevel(Number(this.getAttribute('data-lv')), this.getAttribute('data-ch'));
        };
      }
    }
  };
  if ($('lvRefresh')) $('lvRefresh').onclick = function () { window.KjmLevel.load(); };

  function defaultCode() {
    return '#include <bits/stdc++.h>\nusing namespace std;\n\nint main(){\n    \n    return 0;\n}\n';
  }

  /* ---- Monaco（懒加载：第一次打开代码页才加载，加快启动） ---- */
  var editorLoading = false;
  function initEditor() {
    if (editor || editorLoading) return;
    editorLoading = true;
    // loader.js 改为按需加载：启动时不再下载 Monaco，首屏更快
    function boot() {
      require.config({ paths: { vs: 'monaco/vs' } });
      require(['vs/editor/editor.main'], function () {
      editor = monaco.editor.create($('editor'), {
        value: defaultCode(),
        language: 'cpp',
        theme: 'vs-dark',
        automaticLayout: true,
        fontSize: 15,
        lineNumbers: 'on',
        tabSize: 4,
        insertSpaces: true,
        autoIndent: 'full',
        matchBrackets: 'always',
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        renderLineHighlight: 'line'
      });
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, runCode);
      // 应用懒加载期间暂存的代码
      if (pendingCode != null) { editor.setValue(pendingCode); pendingCode = null; }
      if (pageMap && (!$('pageCode').classList.contains('hidden') || !$('pageExams').classList.contains('hidden'))) editor.layout();
      });
    }
    // 确保 loader.js 已加载后再 boot（首次点代码页时才加载 Monaco）
    if (typeof require === 'function' && typeof require.config === 'function') {
      boot();
    } else {
      var s = document.createElement('script');
      s.src = 'monaco/vs/loader.js';
      s.onload = boot;
      document.head.appendChild(s);
    }
  }
  var pendingCode = null;

  /* ---- 动作 ---- */
  var ideRid = 0; // 在线 IDE 请求编号：回包核对，防止并发串台

  // 本地兜底编译（服务端连不上时才用）
  function runLocal(code, stdin) {
    out('[无法访问在线IDE，已为您切换备用本地IDE可能有bug。]', 'out-err');
    status('本地编译中...');
    call('compile', { code: code, input: stdin }, function (r) {
      status(r.ok ? '运行完成(本地)' : '运行失败(本地)');
      if (r.out) out(r.out.replace(/\r\n/g, '\n'), r.ok ? 'out-ok' : 'out-err');
      if (r.ms) out('耗时 ' + r.ms + ' ms', 'out-dim');
    });
  }

  function runCode() {
    if (!editor) { note('先打开一道题，再运行代码', 'out-err'); switchPage('code'); return; }
    // 运行框只在 IDE 页：从其它页点运行时自动切过去，保证看得到结果
    if ($('pageCode').classList.contains('hidden')) switchPage('code');
    status('在线编译中...');
    clrOut();
    out('----- 编译运行（在线）-----', 'out-dim');
    var stdin = $('runInput') ? $('runInput').value : '';
    if (stdin && stdin.charAt(stdin.length - 1) !== '\n') stdin += '\n';
    var code = editor.getValue();
    var rid = ++ideRid;
    apiPost('/api/ide/run', { code: code, stdin: stdin, rid: rid }, function (r) {
      // 串台保护：回包 rid 与本次不一致就丢弃
      if (r && r.rid != null && r.rid !== rid) return;
      // 网络不通 / 服务端没响应 → 回退本地
      if (!r || (r.error === '服务器没响应') || (r.ok === false && r.out == null && r.error)) {
        runLocal(code, stdin);
        return;
      }
      // 服务端已响应：编译错误(out 带[编译失败])也照常显示，不回退
      status(r.stage === 'compile' ? '编译失败' : '运行完成');
      if (r.out) out(r.out.replace(/\r\n/g, '\n'), r.ok ? 'out-ok' : 'out-err');
      if (r.ms) out('耗时 ' + r.ms + ' ms · 在线编译', 'out-dim');
    });
  }

  function testSamples() {
    if (!prob || !prob.id || !editor) { note('先打开一道题', 'out-err'); switchPage('code'); return; }
    if ($('pageCode').classList.contains('hidden')) switchPage('code');
    status('样例测试中...');
    clrOut();
    out('----- 样例测试 -----', 'out-dim');
    call('testSamples', { pid: prob.id, code: editor.getValue() }, function (r) {
      status(r.ok ? '测试完成' : '测试失败');
      var txt = r.out ? r.out.replace(/\r\n/g, '\n') : '';
      if (txt) out(txt, r.ok ? 'out-ok' : 'out-err');
      // AI 题与导入的 GESP 题库：样例全通过即算做完，服务端按难度发币（AI 题 3 倍）
      if ((prob.ai || prob.gesp) && r.ok) {
        var mm = txt.match(/\[通过\s+(\d+)\s*\/\s*(\d+)\]/);
        if (mm && Number(mm[1]) > 0 && Number(mm[1]) === Number(mm[2])) {
          var dk = '0|' + prob.id;
          if (!doneKeys[dk]) {
            doneKeys[dk] = true;
            syncProgressCloud();
            note('全部样例通过，已记入完成记录；云端按难度发放小白币' +
              (prob.ai ? '（AI 题 3 倍奖励）' : '') + '，同一题只发一次', 'out-ok');
          } else {
            note('全部样例通过；本题已完成过，奖励不重复发放', 'out-ok');
          }
        }
      }
    });
  }

  function saveSettings() {
    state.online = $('setOnline').checked;
    state.host = $('setHost').value.trim();
    state.compiler = $('setCompiler').value.trim();
    try {
      localStorage.setItem('kjmCfg', JSON.stringify({
        online: state.online, host: state.host, compiler: state.compiler
      }));
    } catch (e) {}
    call('setSettings', {
      online: state.online, host: state.host, compiler: state.compiler
    }, function () {
      $('settings').classList.add('hidden');
      note('设置已保存', 'out-dim');
      if (chatES) { try { chatES.close(); } catch (e) {} chatES = null; }
      startChatStream();
      if (curGroup) { stopGroupStream(); startGroupStream(groupStreamToken); }
    });
  }

  function loadSettings() {
    var cfg = null;
    try { cfg = JSON.parse(localStorage.getItem('kjmCfg') || 'null'); } catch (e) {}
    if (cfg) {
      state.online = cfg.online !== false;
      state.host = cfg.host || state.host;
      state.compiler = cfg.compiler || state.compiler;
    }
    $('setOnline').checked = state.online;
    $('setHost').value = state.host;
    $('setCompiler').value = state.compiler;
    call('setSettings', {
      online: state.online, host: state.host, compiler: state.compiler
    });
  }

  /* ---- 社交 API（走 C++ 通用转发） ---- */
  function apiGet(path, cb) {
    call('apiGet', { path: path }, function (r) {
      var d = null;
      try { d = JSON.parse(r.raw || 'null'); } catch (e) {}
      cb(d || { ok: false, error: '服务器没响应' });
    });
  }
  function apiPost(path, body, cb) {
    call('apiPost', { path: path, body: JSON.stringify(body || {}) }, function (r) {
      var d = null;
      try { d = JSON.parse(r.raw || 'null'); } catch (e) {}
      cb(d || { ok: false, error: '服务器没响应' });
    });
  }
  function enc(s) { return encodeURIComponent(s); }
  // 平台网关要求每个请求带 sharecode；<img>/CSS background 是原生请求，不走 fetch 注入脚本，
  // 必须在这里手动补上，否则头像/装扮图片全部 403 显示不出来。
  var SHARECODE = 'YOUR_SHARE_CODE';
  function imgUrl(u) {
    if (!u) return u;
    if (u.indexOf('sharecode=') >= 0) return u;
    return u + (u.indexOf('?') >= 0 ? '&' : '?') + 'sharecode=' + SHARECODE;
  }
  // 把主题色按比例混入深色底，生成协调的面板背景色
  function mixHex(base, tint, ratio) {
    function parse(h) {
      h = String(h || '').replace('#', '');
      if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
      if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
      return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
    }
    var b = parse(base), t = parse(tint);
    if (!b || !t) return base;
    var out = '#';
    for (var i = 0; i < 3; i++) {
      var v = Math.round(b[i] * (1 - ratio) + t[i] * ratio);
      out += ('0' + v.toString(16)).slice(-2);
    }
    return out;
  }
  function myName() { return chatName || '同学'; }

  /* ---- 用户头像：服务端存储，按名字渲染 ---- */
  var avatarMap = {};   // 名字 -> 头像完整URL（别人）
  var groupAvatars = {}; // 群id -> 群头像完整URL
  function myAvatarUrl() { return (me && me.avatar) ? me.avatar : ''; }
  function avatarUrlOf(name) {
    if (!name) return '';
    if (name === chatName || name === (me && me.name)) return myAvatarUrl();
    return avatarMap[name] || '';
  }
  // 批量拉取头像URL，回调后调用方重绘
  function loadAvatars(names, cb) {
    var list = [];
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      if (n && n !== chatName && !(n in avatarMap) && list.indexOf(n) < 0) list.push(n);
    }
    if (!list.length) { if (cb) cb(0); return 0; }
    apiGet('/api/avatars?names=' + enc(list.join(',')), function (d) {
      var added = 0;
      if (d && d.ok && d.avatars) {
        for (var k in d.avatars) if (Object.prototype.hasOwnProperty.call(d.avatars, k) && !(k in avatarMap)) {
          avatarMap[k] = d.avatars[k]; added++;
        }
      }
      if (cb) cb(added);
    });
  }
  // 给头像容器设置图片或首字母；fallbackBg 是没图片时的渐变背景
  function paintAvatar(el, name, fallbackText, fallbackBg) {
    if (!el) return;
    var url = avatarUrlOf(name);
    if (url) {
      var img = el.querySelector('img.kjm-avatar-img');
      if (!img) {
        el.textContent = '';
        img = document.createElement('img');
        img.className = 'kjm-avatar-img';
        img.src = imgUrl(url);
        el.appendChild(img);
      } else if (img.getAttribute('src') !== imgUrl(url)) img.src = imgUrl(url);
      el.style.background = '';
    } else {
      var old = el.querySelector('img.kjm-avatar-img');
      if (old) el.removeChild(old);
      el.textContent = fallbackText || (name || '?').slice(0, 1);
      if (fallbackBg) el.style.background = fallbackBg;
    }
  }
  // 上传头像：压缩到 256px 正方形 PNG 再传，减小体积
  function uploadAvatar(file, cb) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { note('图片不能超过 8 MB', 'out-err'); return; }
    var reader = new FileReader();
    reader.onload = function (ev) {
      var img = new Image();
      img.onload = function () {
        try {
          var S = 256, c = document.createElement('canvas');
          c.width = S; c.height = S;
          var ctx = c.getContext('2d');
          // 居中裁剪成正方形
          var side = Math.min(img.width, img.height);
          var sx = (img.width - side) / 2, sy = (img.height - side) / 2;
          ctx.drawImage(img, sx, sy, side, side, 0, 0, S, S);
          var data = c.toDataURL('image/png');
          apiPost('/api/avatar/upload', { data: data }, function (r) {
            if (r && r.ok) {
              me = me || {}; me.avatar = r.url;
              refreshPageAfterShop('头像已更新，页面刷新中…');
            } else note('上传失败：' + ((r && r.error) || '未知错误'), 'out-err');
            if (cb) cb(r);
          });
        } catch (e) { note('图片处理失败', 'out-err'); if (cb) cb(null); }
      };
      img.onerror = function () { note('图片读取失败', 'out-err'); if (cb) cb(null); };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }
  // 商城操作后软刷新页面（不重启程序）：reload 后 refreshMe 会从服务端拉权威装扮数据，
  // 绕开任何前端状态缓存/时序问题。用 sessionStorage 标记防止意外循环刷新。
  function refreshPageAfterShop(msg) {
    if (msg) note(msg, 'out-ok');
    try { sessionStorage.setItem('kjm_shop_reloaded', '1'); } catch (e) {}
    setTimeout(function () {
      try { location.reload(); } catch (e) {}
    }, 700);
  }
  // 上传群头像：压缩后 POST /api/group/avatar，成功后刷新群列表
  function uploadGroupAvatar(file, gid, cb) {
    if (!file || !gid) return;
    if (file.size > 8 * 1024 * 1024) { note('图片不能超过 8 MB', 'out-err'); return; }
    var reader = new FileReader();
    reader.onload = function (ev) {
      var img = new Image();
      img.onload = function () {
        try {
          var S = 256, c = document.createElement('canvas');
          c.width = S; c.height = S;
          var ctx = c.getContext('2d');
          var side = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
          apiPost('/api/group/avatar', { gid: gid, data: c.toDataURL('image/png') }, function (r) {
            if (r && r.ok) { loadGroups(); refreshPageAfterShop('群头像已更新，页面刷新中…'); }
            else note('上传失败：' + ((r && r.error) || '未知错误'), 'out-err');
            if (cb) cb(r);
          });
        } catch (e) { note('图片处理失败', 'out-err'); if (cb) cb(null); }
      };
      img.onerror = function () { note('图片读取失败', 'out-err'); if (cb) cb(null); };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  // ---- 学习进度上云：以服务端为准，客户端重装/升级后进度不丢 ----
  function readList() {
    var a = [];
    for (var k in readSet) if (readSet[k] && /^\d+$/.test(k)) a.push(Number(k));
    return a;
  }
  function doneList() {
    var a = [];
    for (var k in doneKeys) if (doneKeys[k]) a.push(k);
    return a;
  }
  function syncProgressCloud() {
    if (!state.online) return;
    apiPost('/api/progress', {
      name: myName(),
      read: readList(),
      done: doneList(),
      ver: APP_VER
    }, function (d) {
      if (d && typeof d.coinGain === 'number' && d.coinGain > 0) {
        note('学完章节 / 做完题目，按难度获得 +' + d.coinGain + ' 小白币', 'out-ok');
        refreshMe();
      }
    });
  }
  // 启动时从云端恢复进度明细
  function restoreProgressCloud(cb) {
    if (!state.online) { if (cb) cb(); return; }
    apiGet('/api/progress?name=' + enc(myName()), function (d) {
      if (d && d.ok && d.record) {
        var rec = d.record;
        if (Array.isArray(rec.read)) rec.read.forEach(function (w) { readSet[Number(w)] = true; });
        if (Array.isArray(rec.done)) {
          doneKeys = {};
          rec.done.forEach(function (k) {
            if (typeof k === 'string' && (k.indexOf('|') > 0 || /^(AI|g\d|past-)/i.test(k))) doneKeys[k] = true;
          });
        }
      }
      if (cb) cb();
    });
  }

  // ---- 自动更新：从官网版本接口比对，发现新版提示下载安装 ----
  function verKey(v) {
    var m = String(v || '').match(/V?(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  }
  function verGreater(a, b) {
    var x = verKey(a), y = verKey(b);
    for (var i = 0; i < 3; i++) { if (x[i] > y[i]) return true; if (x[i] < y[i]) return false; }
    return false;
  }
  function checkUpdate() {
    if (!state.online) return;
    apiGet('/api/desktop/version', function (d) {
      if (!d || !d.ok || !d.available || !d.ver) return;
      if (!verGreater(d.ver, APP_VER)) return;   // 已是最新
      // 弹更新提示（用已存在的 nameModal 结构做成一个轻量确认框）
      var box = $('updateBox');
      if (!box) {
        box = document.createElement('div');
        box.id = 'updateBox';
        box.className = 'update-box hidden';
        document.body.appendChild(box);
      }
      box.className = 'update-box';
      box.innerHTML = '<div class="update-card">' +
        '<h3>发现新版本 ' + esc(d.ver) + '</h3>' +
        '<p>当前版本 ' + APP_VER + '，官网已发布新版本。更新可体验最新功能，你的学习数据已保存在云端，不会丢失。</p>' +
        '<div class="update-actions"><button id="upLater">稍后再说</button><button id="upNow" class="primary">立即更新</button></div>' +
        '</div>';
      $('upLater').onclick = function () { box.className = 'update-box hidden'; };
      $('upNow').onclick = function () {
        $('upNow').textContent = '正在下载...';
        $('upNow').disabled = true;
        call('downloadUpdate', {}, function (r) {
          if (r && r.ok) {
            box.innerHTML = '<div class="update-card"><h3>下载完成</h3><p>安装包即将启动，请在安装向导里点「下一步」完成升级。</p></div>';
            setTimeout(function () { box.className = 'update-box hidden'; }, 3000);
          } else {
            box.innerHTML = '<div class="update-card"><h3>下载失败</h3><p>' + esc((r && r.error) || '请检查网络后重试') + '</p><div class="update-actions"><button id="upLater">关闭</button></div></div>';
            $('upLater').onclick = function () { box.className = 'update-box hidden'; };
          }
        });
      };
    });
  }

  /* ---- 装扮：把装备的主题/气泡/称号实际应用到界面 ---- */
  function applyLook() {
    if (!me || !me.equipped) return;
    var eq = me.equipped;
    // 优先用服务端随资料直接返回的装扮详情，不依赖商城目录的加载时序
    var look = me.equippedLook || {};
    var item = function (id) {
      // 服务端有的版本按装备类型(theme/bubble)存、有的按商品 id(theme_gold)存，两边都认
      var viaType = look[eqTypeOf(id)];
      if (viaType && viaType.id === id) return viaType;
      if (look[id]) return look[id];
      for (var i = 0; i < catalog.length; i++) if (catalog[i].id === id) return catalog[i];
      return null;
    };
    function eqTypeOf(id) {
      for (var k in eq) if (eq[k] === id) return k;
      return '';
    }
    // 主题皮肤：改 CSS 主色变量，并把主题色混入深色面板，让整个界面都随主题变化
    var th = item(eq.theme);
    if (th && th.css) {
      var parts = th.css.split(',');
      var c1 = parts[0].trim(), c2 = (parts[1] || parts[0]).trim();
      document.documentElement.style.setProperty('--accent', c1);
      document.documentElement.style.setProperty('--accent-2', c2);
      // 面板/背景也带主题色调（混入少量主题色到深色底），换主题一眼可见
      var base = [
        ['--bg', '#0f1218', 0.10], ['--panel', '#171b24', 0.14],
        ['--panel-2', '#1c212c', 0.16], ['--panel-3', '#222837', 0.18],
        ['--line', '#2b3242', 0.20], ['--line-soft', '#232936', 0.16]
      ];
      for (var bi = 0; bi < base.length; bi++) {
        var b = base[bi];
        document.documentElement.style.setProperty(b[0], mixHex(b[1], c1, b[2]));
      }
    }
    // 我的气泡颜色：存到变量，渲染自己消息时用
    var bu = item(eq.bubble);
    if (bu && bu.css && $('chatList')) $('chatList').style.setProperty('--bubble-me', bu.css);
    // 称号显示在昵称旁
    var ti = item(eq.title);
    var titleText = ti && ti.id !== 'title_newbie' ? '『' + ti.name + '』' : '';
    // VIP 专属称号：没戴其他称号时自动显示
    if (!titleText && me && me.vip && me.vip.active) titleText = '『VIP 会员』';
    if ($('myTitle')) $('myTitle').textContent = titleText;
    // 名片背景
    var cd = item(eq.cardbg);
    if (cd && cd.css && $('profileCard')) $('profileCard').style.background = cd.css;
    // 头像框：只画边框（border / box-shadow），绝不覆盖头像图片背景
    var fr = item(eq.frame);
    var av = $('meAvatar');
    if (!av) return;   // 头像元素不在 DOM 时安全退出，避免中断已应用的主题色
    [av, $('meAvatar2Wrap') || $('meAvatar2')].forEach(function (a) {
      if (!a) return;
      if (fr && fr.css && fr.css !== 'none' && fr.css.indexOf('gradient') >= 0) {
        // 渐变框：用 border-image 画外圈，不动 a.style.background
        a.style.border = '3px solid transparent';
        a.style.borderImage = 'linear-gradient(135deg,' + fr.css + ') 1';
        a.style.boxShadow = '0 0 0 1px #ffffff22';
      } else if (fr && fr.css && fr.css !== 'none') {
        a.style.border = '3px solid ' + fr.css;
        a.style.borderImage = '';
        a.style.boxShadow = '0 0 0 1px #ffffff22';
      } else if (fr && fr.img) {
        // 图片框：用图片做 border-image，头像本体不受影响
        a.style.border = '4px solid transparent';
        a.style.borderImage = 'url(' + imgUrl(fr.img) + ') 4 stretch';
        a.style.boxShadow = '';
      } else {
        a.style.border = ''; a.style.borderImage = ''; a.style.boxShadow = '';
      }
    });
    // 自定义图片装扮：背景 / 名片背景 / 头像框
    var bg = item(eq.bg);
    if (bg && bg.img) {
      document.body.style.backgroundImage = 'url(' + imgUrl(bg.img) + ')';
      document.body.style.backgroundSize = 'cover';
      document.body.style.backgroundPosition = 'center';
      document.body.style.backgroundRepeat = 'no-repeat';
    } else {
      document.body.style.backgroundImage = '';
      document.body.style.backgroundSize = '';
      document.body.style.backgroundPosition = '';
      document.body.style.backgroundRepeat = '';
    }
    var cd2 = item(eq.cardbg);
    if (cd2 && cd2.img && $('profileCard')) $('profileCard').style.background = 'url(' + imgUrl(cd2.img) + ') center/cover';
    // 头像框已改为只画边框（见上），头像本体图片由 paintAvatar 渲染，两者互不覆盖。
  }

  function refreshMe(cb) {
    apiGet('/api/user?name=' + enc(myName()), function (d) {
      if (!d.ok) return;
      me = d;
      updateAcctUI(d.account);
      chatName = d.name || chatName;
      // 是否注册只看服务器按 IP 返回的状态；本地缓存不参与判断
      if (typeof d.named !== 'undefined') profileNamed = !!d.named;
      try { localStorage.setItem('kjmChatName', chatName); } catch (e) {}
      $('coinsNum').textContent = d.coins;
      $('myCode').textContent = d.code;
      if ($('renameCardNum')) $('renameCardNum').textContent = '改名卡 ' + (d.renameCards || 0);
      if ($('vipBadge')) $('vipBadge').classList.toggle('hidden', !(d.vip && d.vip.active));
      $('myProgress').textContent = '已学 ' + d.read + ' 章 · 已做 ' + d.done + ' 题';
      paintAvatar($('meAvatar'), d.name, d.name.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
      paintAvatar($('meAvatar2'), d.name, d.name.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
      if ($('shopAvatar')) paintAvatar($('shopAvatar'), d.name, d.name.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
      if ($('shopName')) $('shopName').textContent = d.name;
      // 名字配色：作者金 > 管理员银 > 会员蓝
      var nameCls = d.gold ? 'vip-gold-input'
        : ((d.name === '管理员' || d.admin) ? 'vip-silver-input'
        : ((d.vip && d.vip.active) ? 'vip-blue-input' : ''));
      ['profileName', 'chatName', 'shopName'].forEach(function (id) {
        var el = $(id); if (!el) return;
        el.classList.remove('vip-gold-input', 'vip-silver-input', 'vip-blue-input');
        if (nameCls) el.classList.add(nameCls);
      });
      applyLook();
      if (d.checkinGain) note('每日签到 +' + d.checkinGain + ' 小白币', 'out-ok');
      if (cb) cb();
    });
  }

  /* ---- VIP 会员 ---- */
  function loadVip() {
    apiGet('/api/vip/plans', function (d) {
      var plans = d.plans || {};
      var html = '<div class="vip-status-box" id="vipStatusBox">加载中…</div>';
      var order = ['vip_7d', 'vip_15d', 'vip_30d'];
      for (var i = 0; i < order.length; i++) {
        var p = plans[order[i]];
        if (!p) continue;
        html += '<div class="vip-plan"><div class="vip-plan-name">' + esc(p.name || (p.days + '天会员')) + '</div>' +
          '<div class="vip-plan-days">' + p.days + ' 天</div>' +
          '<div class="vip-plan-price">' + p.price + ' 🪙</div>' +
          '<button class="primary small" data-vip="' + order[i] + '">开通</button></div>';
      }
      $('vipPlans').innerHTML = html;
      var bs = $('vipPlans').querySelectorAll('button[data-vip]');
      for (var j = 0; j < bs.length; j++) bs[j].onclick = function () {
        var btn = this, plan = btn.getAttribute('data-vip');
        btn.disabled = true;
        apiPost('/api/vip/buy', { plan: plan }, function (r) {
          btn.disabled = false;
          if (!r.ok) { note('开通失败：' + r.error, 'out-err'); return; }
          note('开通成功！有效 ' + r.daysLeft + ' 天', 'out-ok');
          loadVip(); refreshMe();
        });
      };
      apiGet('/api/vip/status', function (s) {
        var box = $('vipStatusBox');
        if (!box) return;
        if (!s.ok) return;
        if (s.vip && s.vip.active) {
          box.innerHTML = '<b>👑 会员有效</b><span>还剩 ' + s.vip.daysLeft + ' 天</span>';
          box.className = 'vip-status-box active';
        } else if (s.gold) {
          box.innerHTML = '<b>⭐ 专属 VIP</b><span>永久金色名字 · 全部装扮</span>';
          box.className = 'vip-status-box gold';
        } else {
          box.innerHTML = '<b>未开通会员</b><span>开通后名字镀蓝、每天多领小白币</span>';
          box.className = 'vip-status-box';
        }
      });
    });
  }

  /* ---- 商城 ---- */
  function loadShop(cb) {
    apiGet('/api/shop?name=' + enc(myName()), function (d) {
      if (!d.ok) { if (cb) cb(); return; }
      me = Object.assign({}, me || {}, d);
      catalog = d.catalog || [];
      $('coinsNum').textContent = d.coins;
      $('shopCoins').textContent = d.coins;
      if ($('shopCoinsSide')) $('shopCoinsSide').textContent = d.coins;
      renderShop();
      // 目录和装备状态都更新完再应用装扮，避免装扮只闪一下就没了
      applyLook();
      if (cb) cb();
    });
  }

  function renderShop() {
    var types = [
      ['theme', '主题皮肤'], ['bg', '背景'], ['bubble', '聊天气泡'], ['frame', '头像框'],
      ['title', '称号'], ['cardbg', '名片背景'], ['item', '功能道具'],
    ];
    var html = '';
    for (var t = 0; t < types.length; t++) {
      var list = catalog.filter(function (x) { return x.type === types[t][0]; });
      if (!list.length) continue;
      html += '<h4 class="shop-cat">' + types[t][1] + '</h4><div class="shop-grid">';
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        var owned = me.owned && me.owned.indexOf(it.id) >= 0;
        var on = me.equipped && me.equipped[it.type] === it.id;
        var swatch = it.img
          ? '<span class="swatch" style="background-image:url(' + imgUrl(it.img) + ');background-size:cover;background-position:center"></span>'
          : it.css && it.css !== 'none'
            ? '<span class="swatch" style="background:' + (it.css.indexOf(',') >= 0 ? 'linear-gradient(135deg,' + it.css + ')' : it.css) + '"></span>'
            : '<span class="swatch none">—</span>';
        if (it.type === 'item') {
          var cardCount = it.id === 'item_rename' ? (me.renameCards || 0) : 0;
          html += '<div class="shop-item">' + swatch +
            '<b>' + esc(it.name) + '</b>' +
            '<small>' + (it.desc || ('持有 ' + cardCount)) + '</small>' +
            '<button class="shop-act" data-buy="' + it.id + '">购买 ' + it.price + ' 币</button>' +
            '</div>';
        } else {
          html += '<div class="shop-item' + (on ? ' on' : '') + '">' + swatch +
            '<b>' + esc(it.name) + '</b>' +
            '<small>' + (on ? '使用中' : (owned ? '已拥有' : it.price + ' 币')) + '</small>' +
            (on ? '<span class="shop-act using">使用中</span>'
                : owned ? '<button class="shop-act" data-eq="' + it.id + '">装备</button>'
                        : '<button class="shop-act" data-buy="' + it.id + '">购买</button>') +
            '</div>';
        }
      }
      html += '</div>';
    }
    $('shopList').innerHTML = html;
    bindShop();
  }

  function bindShop() {
    var bs = $('shopList').querySelectorAll('button[data-buy]');
    for (var i = 0; i < bs.length; i++) bs[i].onclick = function () {
      var id = this.getAttribute('data-buy');
      var btn = this;
      btn.disabled = true;
      apiPost('/api/shop/buy?name=' + enc(myName()), { item: id }, function (d) {
        btn.disabled = false;
        if (!d.ok) { note('购买失败：' + d.error, 'out-err'); return; }
        // 立即应用返回值：扣币 + 标记已拥有，不依赖二次请求
        if (typeof d.coins === 'number') {
          me.coins = d.coins;
          $('coinsNum').textContent = d.coins;
          $('shopCoins').textContent = d.coins;
          if ($('shopCoinsSide')) $('shopCoinsSide').textContent = d.coins;
        }
        me.owned = me.owned || [];
        if (me.owned.indexOf(id) < 0) me.owned.push(id);
        if (typeof d.renameCards === 'number') {
          me.renameCards = d.renameCards;
          if ($('renameCardNum')) $('renameCardNum').textContent = '改名卡 ' + d.renameCards;
        }
        renderShop();                 // 立刻重画：出现「装备」按钮
        loadShop();                   // 再和服务器对账
        refreshMe();                  // 币/改名卡以服务端为准，避免定时刷新又变回去
        // 软刷新页面：确保购买状态（已拥有/装备按钮）从服务端权威数据重绘
        refreshPageAfterShop(id === 'item_rename' ? '改名卡购买成功！' : '购买成功！页面刷新中…');
      });
    };
    var es = $('shopList').querySelectorAll('button[data-eq]');
    for (var j = 0; j < es.length; j++) es[j].onclick = function () {
      var id = this.getAttribute('data-eq');
      apiPost('/api/shop/equip?name=' + enc(myName()), { item: id }, function (d) {
        if (!d.ok) { note('装备失败：' + d.error, 'out-err'); return; }
        me.equipped = d.equipped || me.equipped;   // 立即同步装备状态
        if (d.equippedLook) me.equippedLook = d.equippedLook;
        renderShop();
        applyLook();                              // 用服务端返回的样式详情立刻应用，不依赖目录
        // 软刷新页面：确保装扮状态从服务端权威数据重绘（含头像框/主题色）
        refreshPageAfterShop('已佩戴，页面刷新中…');
      });
    };
  }

  /* ---- 好友 ---- */
  function loadFriends() {
    apiGet('/api/friend/list?name=' + enc(myName()), function (d) {
      if (!d.ok) return;
      myFriends = d.list || [];
      var html = '';
      for (var i = 0; i < myFriends.length; i++) {
        var f = myFriends[i];
        html += '<div class="friend-item" data-code="' + f.code + '">' +
          '<span class="friend-avatar" data-avname="' + esc(f.name) + '">' + esc(f.name.slice(0, 1)) + '</span>' +
          '<span class="friend-meta"><b>' + esc(f.name) + '</b><small>好友码 ' + f.code + ' · 学 ' + f.read + ' 章</small></span>' +
          '<button class="friend-chat" data-chat="' + f.code + '">私聊</button>' +
          '</div>';
      }
      $('friendList').innerHTML = html || '<div class="empty-hint">还没有好友，右边搜索添加</div>';
      var cs = $('friendList').querySelectorAll('button[data-chat]');
      for (var j = 0; j < cs.length; j++) cs[j].onclick = function () { openPm(this.getAttribute('data-chat')); };
      // 渲染好友头像（批量拉取服务端头像URL）
      var avs = $('friendList').querySelectorAll('span[data-avname]');
      var names = [];
      for (var k = 0; k < avs.length; k++) names.push(avs[k].getAttribute('data-avname'));
      loadAvatars(names, function () {
        for (var q = 0; q < avs.length; q++) {
          var nm2 = avs[q].getAttribute('data-avname');
          paintAvatar(avs[q], nm2, nm2.slice(0, 1), 'linear-gradient(135deg,#3ecf8e,#2aa9a0)');
        }
      });
    });
  }

  function doSearchUser() {
    var kw = $('friendSearch').value.trim();
    if (!kw) return;
    apiGet('/api/user/search?kw=' + enc(kw), function (d) {
      if (!d.ok) { note('搜索失败：' + d.error, 'out-err'); return; }
      var html = '';
      var list = d.list || [];
      for (var i = 0; i < list.length; i++) {
        var u = list[i];
        if (u.name === myName()) continue;
        var isFriend = false;
        for (var k = 0; k < myFriends.length; k++) if (myFriends[k].code === u.code) isFriend = true;
        html += '<div class="search-user"><span>' + esc(u.name) + ' <small>' + u.code + '</small></span>' +
          (isFriend ? '<span class="already">已是好友</span>'
                    : '<button class="add-friend" data-code="' + u.code + '">加好友</button>') + '</div>';
      }
      $('searchResult').innerHTML = html || '<div class="empty-hint">没找到</div>';
      var bs = $('searchResult').querySelectorAll('button[data-code]');
      for (var j = 0; j < bs.length; j++) bs[j].onclick = function () {
        var code = this.getAttribute('data-code');
        apiPost('/api/friend/add?name=' + enc(myName()), { code: code }, function (r) {
          if (!r.ok) { note('添加失败：' + r.error, 'out-err'); return; }
          note('已添加好友 ' + r.name, 'out-ok');
          loadFriends();
        });
      };
    });
  }

  /* ---- 私聊 ---- */
  function openPm(code) {
    pmWith = code;
    pmLastId = 0;
    $('pmTitle').textContent = '私聊 · ' + code;
    $('pmList').innerHTML = '';
    switchPage('pm');
    loadPm();
  }

  function loadPm() {
    if (!pmWith) return;
    apiGet('/api/pm/list?name=' + enc(myName()) + '&code=' + enc(pmWith) + '&since=' + pmLastId, function (d) {
      if (!d.ok) return;
      var list = d.msgs || [];
      for (var i = 0; i < list.length; i++) {
        appendPmMsg(list[i]);
        pmLastId = Math.max(pmLastId, list[i].id);
      }
    });
  }

  function appendPmMsg(m) {
    var box = $('pmList');
    var row = document.createElement('div');
    row.className = 'msg-row' + (m.mine ? ' mine' : '');
    var av = document.createElement('div');
    av.className = 'msg-avatar';
    var avName = m.mine ? (chatName || '我') : (m.fromName || '?');
    paintAvatar(av, avName, avName.slice(0, 1),
      m.mine ? 'linear-gradient(135deg,#5aa9ff,#7c6cff)' : chatColor(m.fromName || '?'));
    var body = document.createElement('div');
    body.className = 'msg-body';
    var nm = document.createElement('div'); nm.className = 'msg-name'; nm.textContent = m.fromName || '';
    var bubble = document.createElement('div'); bubble.className = 'msg-bubble'; bubble.textContent = m.text;
    body.appendChild(nm); body.appendChild(bubble);
    row.appendChild(av); row.appendChild(body);
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  function sendPm() {
    var t = $('pmText').value.trim();
    if (!t || !pmWith) return;
    $('pmText').value = '';
    apiPost('/api/pm/send?name=' + enc(myName()), { code: pmWith, text: t }, function (d) {
      if (!d.ok) { note('发送失败：' + d.error, 'out-err'); $('pmText').value = t; return; }
      appendPmMsg({ fromName: chatName, text: t, mine: true });
    });
  }

  /* ---- 聊天（微信风格） ---- */
  function chatColor(name) {
    var h = 0;
    for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return 'hsl(' + h + ',55%,52%)';
  }

  function escRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // 把 @ 名字染成醒目色、URL 转成可点链接；全程 DOM 节点，防注入
  function fillBubble(bubble, text, mentions) {
    var str = String(text == null ? '' : text);
    var names = mentions || [];
    var pieces = [];
    if (names.length) {
      var pat = names.slice().sort(function (a, b) { return b.length - a.length; })
        .map(escRe).join('|');
      var re = new RegExp('@(' + pat + ')', 'g');
      var last = 0, mm;
      while ((mm = re.exec(str)) !== null) {
        if (mm.index > last) pieces.push({ t: 'text', v: str.slice(last, mm.index) });
        pieces.push({ t: 'at', v: mm[0] });
        last = mm.index + mm[0].length;
      }
      if (last < str.length) pieces.push({ t: 'text', v: str.slice(last) });
    } else pieces.push({ t: 'text', v: str });
    var urlRe = /(https?:\/\/[^\s<>"]+)/g;
    pieces.forEach(function (pc) {
      if (pc.t !== 'text') {
        var sp = document.createElement('span'); sp.className = 'mention'; sp.textContent = pc.v;
        bubble.appendChild(sp); return;
      }
      var sub = pc.v, pos = 0, um;
      while ((um = urlRe.exec(sub)) !== null) {
        if (um.index > pos) bubble.appendChild(document.createTextNode(sub.slice(pos, um.index)));
        var a = document.createElement('a');
        a.className = 'msg-link'; a.href = um[0]; a.target = '_blank'; a.rel = 'noopener';
        a.textContent = um[0]; bubble.appendChild(a);
        pos = um.index + um[0].length;
      }
      if (pos < sub.length) bubble.appendChild(document.createTextNode(sub.slice(pos)));
    });
  }

  function appendMsg(m) {
    var box = $('chatList');
    var empty = box.querySelector('.chat-empty');
    if (empty) box.removeChild(empty);
    var mine = m.name === chatName;
    var mentioned = !!(m.mentions && m.mentions.indexOf(chatName) >= 0);
    var kind = m.type === 'admin' || m.type === 'notice' ? ' ' + m.type : '';
    var row = document.createElement('div');
    row.className = 'msg-row' + (mine ? ' mine' : '') + kind + (mentioned ? ' mentioned' : '');
    var av = document.createElement('div');
    av.className = 'msg-avatar';
    var avName = kind ? '' : (mine ? chatName : (m.name || '?'));
    paintAvatar(av, avName, kind ? '公' : (m.name || '?').slice(0, 1),
      kind ? 'linear-gradient(135deg,#d29922,#a371f7)'
        : (mine ? 'linear-gradient(135deg,#5aa9ff,#7c6cff)' : chatColor(m.name || '?')));
    av.setAttribute('data-avname', avName);
    var body = document.createElement('div');
    body.className = 'msg-body';
    var nm = document.createElement('div');
    nm.className = 'msg-name';
    // 名字配色：作者金 > 管理员银 > 会员蓝（服务端 badge 为准，本地兜底同规则）
    var nmBadge = m.badge;
    if (!nmBadge && mine && me) {
      nmBadge = me.gold ? 'gold' : (me.name === '管理员' || me.admin ? 'silver'
        : (me.vip && me.vip.active ? 'vip' : ''));
    }
    if (!nmBadge) nmBadge = m.name === '管理员' ? 'silver' : '';
    if (nmBadge === 'gold') nm.className += ' vip-gold';
    else if (nmBadge === 'silver') nm.className += ' vip-silver';
    else if (nmBadge === 'vip' || nmBadge === 'blue') nm.className += ' vip-blue';
    nm.textContent = (m.type === 'admin' ? '管理员 · ' : (m.type === 'notice' ? '公告 · ' : '')) + (m.name || '匿名');
    // 公共聊天群主 = 作者（badge=gold），名字后标「群主」
    if (nmBadge === 'gold') {
      var ownerTag = document.createElement('span');
      ownerTag.className = 'owner-tag'; ownerTag.textContent = ' 👑群主';
      nm.appendChild(ownerTag);
    }
    var bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    if (m.type === 'recalled') {
      bubble.className += ' recalled';
      bubble.textContent = '这条消息已撤回';
      appendMsgTail(m, row, body, nm, av, tm); return;
    }
    if (m.type === 'redpacket' && m.rp) {
      var rc = document.createElement('div');
      rc.className = 'rp-card' + (mine ? ' mine' : '');
      var ri = document.createElement('span'); ri.className = 'rp-icon'; ri.textContent = '🧧';
      var rm = document.createElement('span'); rm.className = 'rp-meta';
      var rt = document.createElement('b'); rt.textContent = m.rp.wish || '恭喜发财';
      var rs = document.createElement('small'); rs.textContent = m.rp.fromName + ' 的红包 · ' + m.rp.count + ' 份';
      rm.appendChild(rt); rm.appendChild(rs);
      rc.appendChild(ri); rc.appendChild(rm);
      (function (rp, card) {
        rc.onclick = function () { openRedPacket(rp, card); };
      })(m.rp, rc);
      bubble.appendChild(rc);
    } else if (m.file) {
      // 文件消息：渲染成可点击下载的文件卡片，文字（如有）作为说明放上面
      if (m.text) fillBubble(bubble, m.text, m.mentions);
      var fc = document.createElement('a');
      fc.className = 'file-card';
      fc.href = serverHost() + m.file.url + '?filename=' + encodeURIComponent(m.file.name || '') + '&sharecode=' + SHARECODE;
      fc.setAttribute('download', m.file.name || 'file');
      fc.target = '_blank';
      var fi = document.createElement('span');
      fi.className = 'file-icon';
      fi.textContent = fileIcon(m.file.ext);
      var fm = document.createElement('span');
      fm.className = 'file-meta';
      var fnm = document.createElement('b'); fnm.textContent = m.file.name || '文件';
      var fs = document.createElement('small'); fs.textContent = fileSize(m.file.size) + ' · 点击下载';
      fm.appendChild(fnm); fm.appendChild(fs);
      fc.appendChild(fi); fc.appendChild(fm);
      bubble.appendChild(fc);
    } else {
      fillBubble(bubble, m.text, m.mentions);
    }
    var tm = document.createElement('div');
    tm.className = 'msg-time';
    var d = new Date(m.time);
    tm.textContent = isNaN(d.getTime()) ? '' :
      (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    appendMsgTail(m, row, body, nm, av, tm, bubble);
  }
  function appendMsgTail(m, row, body, nm, av, tm, bubble) {
    body.appendChild(nm);
    if (bubble) body.appendChild(bubble);
    body.appendChild(tm);
    row.appendChild(av); row.appendChild(body);
    $('chatList').appendChild(row);
    // 自己的消息：2 分钟内显示撤回按钮
    if (m.name === chatName && m.type !== 'recalled' && m.type !== 'notice' && m.type !== 'admin') {
      var d0 = new Date(m.time);
      if (!isNaN(d0.getTime()) && Date.now() - d0.getTime() <= 120000) {
        var rb = document.createElement('button');
        rb.className = 'msg-recall'; rb.textContent = '撤回';
        rb.onclick = function () { doRecall(m); };
        body.appendChild(rb);
      }
    }
    $('chatList').scrollTop = $('chatList').scrollHeight;
  }

  function applyChatData(d) {
    if (!d || !d.ok || !d.msgs || !d.msgs.length) return false;
    if (!window.__chatMsgs) window.__chatMsgs = [];
    var gotNew = false;
    for (var i = 0; i < d.msgs.length; i++) {
      var m = d.msgs[i];
      if (m.id <= chatLastId) continue;
      gotNew = true;
      window.__chatMsgs.push(m);
      // 在群聊里时只累计未读，不把公共消息画进当前群窗口
      if (!curGroup) appendMsg(m);
      chatLastId = m.id;
      $('chatCount').textContent = chatLastId + ' 条消息';
      var important = m.type === 'admin' || m.type === 'notice' ||
        (m.mentions && m.mentions.indexOf(chatName) >= 0);
        if ((m.name !== chatName || important) && $('pageChat').classList.contains('hidden')) {
          unread++;
          $('chatDot').classList.remove('hidden');
        }
      }
      // 只有真正出现新消息、且拿到新头像时才重绘；空轮询零 DOM 操作
      if (gotNew) {
        var need = [];
        for (var j = 0; j < d.msgs.length; j++) {
          var nn = d.msgs[j].name;
          if (nn && nn !== chatName && need.indexOf(nn) < 0) need.push(nn);
        }
        if (need.length) {
          loadAvatars(need, function (added) { if (added > 0 && !curGroup) rerenderChat(); });
        }
      }
      return gotNew;
    }

  function chatPoll() {
    call('chatGet', { since: chatLastId }, function (r) { applyChatData(r); });
  }

  function serverHost() {
    var h = state.host || 'https://your-domain.example.com';
    return h.replace(/\/+$/, '');
  }

  // 公共聊天：一条长连接，消息由服务端立刻推送；轮询只做兜底
  function startChatStream() {
    if (!state.online || typeof EventSource === 'undefined') return;
    try {
      if (chatES) chatES.close();
      var url = serverHost() + '/api/chat/stream?since=' + chatLastId + '&sharecode=YOUR_SHARE_CODE' + devParam();
      chatES = new EventSource(url);
      chatES.addEventListener('chat', function (e) {
        try { applyChatData(JSON.parse(e.data)); } catch (err) {}
      });
      chatES.addEventListener('chatReload', function () { reloadCurrentChat(); });
    } catch (e) {
      chatES = null;
    }
  }

  function chatSend(isNotice) {
    var t = $('chatText').value.trim();
    if (!t) return;
    if (!chatName) { note('先在左侧填个昵称', 'out-err'); return; }
    $('chatText').value = '';
    hideMentionBox();
    call('chatSend', { name: chatName, text: t, notice: !!isNotice }, function (r) {
      if (!r.ok) { note('发送失败：' + (r.error || '未知原因'), 'out-err'); $('chatText').value = t; }
      else chatPoll();
    });
  }

  /* ---- 发文件（公共群 / 群聊通用）---- */
  function fileIcon(ext) {
    ext = String(ext || '').toLowerCase();
    if (/^(png|jpg|jpeg|gif|webp)$/.test(ext)) return '🖼';
    if (/^(zip|rar|7z)$/.test(ext)) return '🗜';
    if (/^(pdf)$/.test(ext)) return '📕';
    if (/^(doc|docx)$/.test(ext)) return '📘';
    if (/^(xls|xlsx|csv)$/.test(ext)) return '📗';
    if (/^(ppt|pptx)$/.test(ext)) return '📙';
    if (/^(mp3|wav)$/.test(ext)) return '🎵';
    return '📎';
  }
  function fileSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  // 选文件 → 读 base64 → 上传 → 作为带 file 的消息发出
  function sendFile() {
    if (!chatName) { note('先在左侧填个昵称', 'out-err'); return; }
    var inp = $('fileInput');
    inp.value = '';
    inp.click();
  }
  function onFileChosen(e) {
    var f = (e.target.files || [])[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { note('文件太大了，最大 2 MB', 'out-err'); return; }
    var dot = f.name.lastIndexOf('.');
    var ext = dot > 0 ? f.name.slice(dot + 1).toLowerCase() : '';
    if (!ext) { note('文件要有扩展名', 'out-err'); return; }
    note('正在上传 ' + f.name + '…', 'out-ok');
    var fr = new FileReader();
    fr.onload = function () {
      var dataUrl = String(fr.result || '');
      apiPost('/api/file/upload', { name: f.name, ext: ext, data: dataUrl }, function (up) {
        if (!up || !up.ok) { note('上传失败：' + ((up && up.error) || '未知原因'), 'out-err'); return; }
        var fileField = { id: up.id, name: up.name, ext: up.ext, size: up.size, url: up.url };
        var caption = $('chatText').value.trim();
        if (curGroup) {
          apiPost('/api/group/send?name=' + enc(myName()),
            { gid: curGroup, text: caption, notice: false, file: fileField }, function (d) {
              if (!d.ok) { note('发送失败：' + (d.error || '未知原因'), 'out-err'); return; }
              $('chatText').value = ''; pollGroup();
            });
        } else {
          apiPost('/api/chat', { name: chatName, text: caption, file: fileField }, function (d) {
            if (!d.ok) { note('发送失败：' + (d.error || '未知原因'), 'out-err'); return; }
            $('chatText').value = ''; chatPoll();
          });
        }
      });
    };
    fr.onerror = function () { note('读取文件失败', 'out-err'); };
    fr.readAsDataURL(f);
  }

  /* ---- 撤回 / 红包 ---- */
  function reloadCurrentChat() {
    if (curGroup) {
      groupMsgs = []; groupLastId = 0;
      $('chatList').innerHTML = '';
      pollGroup();
    } else {
      chatLastId = 0; window.__chatMsgs = [];
      $('chatList').innerHTML = '<div class="chat-empty">还没有消息，打个招呼吧 👋</div>';
      chatPoll();
    }
  }
  function doRecall(m) {
    var url = curGroup ? '/api/group/recall' : '/api/chat/recall';
    var body = curGroup ? { name: myName(), gid: curGroup, id: m.id } : { name: chatName, id: m.id };
    apiPost(url, body, function (d) {
      if (!d || !d.ok) { note('撤回失败：' + ((d && d.error) || '未知原因'), 'out-err'); return; }
      note('已撤回', 'out-ok');
      reloadCurrentChat();
    });
  }
  function sendRedPacket() {
    var total = parseInt($('rpTotal').value, 10);
    var count = parseInt($('rpCount').value, 10);
    var wish = ($('rpWish').value || '').trim() || '恭喜发财';
    if (!isFinite(total) || total < 1) { note('总币数不对', 'out-err'); return; }
    if (!isFinite(count) || count < 1 || count > 20) { note('份数要在 1~20 之间', 'out-err'); return; }
    if (total < count) { note('每份至少 1 币', 'out-err'); return; }
    apiPost('/api/rp/send', { name: curGroup ? myName() : chatName,
      scope: curGroup || 'public', total: total, count: count, wish: wish }, function (d) {
      if (!d || !d.ok) { note('发红包失败：' + ((d && d.error) || '未知原因'), 'out-err'); return; }
      $('rpPanel').classList.add('hidden');
      note('红包已发出，共 ' + d.rp.total + ' 币 / ' + d.rp.count + ' 份', 'out-ok');
      if (curGroup) pollGroup(); else chatPoll();
    });
  }
  function openRedPacket(rp, card) {
    apiGet('/api/rp/status?id=' + enc(rp.id) + '&name=' + enc(myName()), function (d) {
      if (!d || !d.ok) { note('红包状态读取失败', 'out-err'); return; }
      var rp2 = d.rp;
      if (card && rp2.taken >= rp2.count && rp2.got <= 0) { note('红包已抢完', 'out-err'); return; }
      if (rp2.got > 0) { note('你已经领了 ' + rp2.got + ' 币', 'out-ok'); return; }
      apiPost('/api/rp/grab', { name: myName(), id: rp.id }, function (g) {
        if (!g || !g.ok) { note('抢红包失败：' + ((g && g.error) || '未知原因'), 'out-err'); return; }
        note('抢到 ' + g.amount + ' 币！当前余额 ' + g.coins, 'out-ok');
        if (card) { card.classList.add('rp-opened'); }
        if (me) { me.coins = g.coins; refreshMe && refreshMe(); }
      });
    });
  }

  /* ---- 群聊 ---- */
  var curGroup = null;          // 当前群 id，null 表示公共群
  var groupLastId = 0, groupTimer = null, groupMsgs = [], groupES = null, groupStreamToken = 0;

  function loadGroups() {
    apiGet('/api/group/list?name=' + enc(myName()), function (d) {
      if (!d.ok || !d.list) return;
      var box = $('groupList');
      box.innerHTML = '';
      if (!d.list.length) {
        box.innerHTML = '<div class="group-empty">还没有群，点「+ 建群」创建</div>';
        return;
      }
      d.list.forEach(function (g) {
        var it = document.createElement('div');
        it.className = 'group-item' + (g.id === curGroup ? ' active' : '');
        if (g.avatar) groupAvatars[g.id] = g.avatar; else delete groupAvatars[g.id];
        var av = document.createElement('div');
        av.className = 'room-avatar';
        if (g.avatar) {
          var gimg = document.createElement('img');
          gimg.className = 'kjm-avatar-img'; gimg.src = imgUrl(g.avatar);
          av.appendChild(gimg);
        } else av.textContent = '群';
        var meta = document.createElement('div');
        meta.className = 'room-meta';
        var nm = document.createElement('b'); nm.textContent = g.name;
        var sm = document.createElement('small');
        sm.textContent = g.members + ' 人' + (g.last ? ' · ' + g.last : '');
        meta.appendChild(nm); meta.appendChild(sm);
        it.appendChild(av); it.appendChild(meta);
        it.onclick = function () { openGroup(g.id, g.name, g.role); };
        box.appendChild(it);
      });
    });
  }

  function openGroup(gid, name, role) {
    stopGroupStream();
    curGroup = gid; groupLastId = 0; groupMsgs = [];
    $('groupBar').classList.remove('hidden');
    $('groupTitle').textContent = name;
    $('groupRole').textContent = role === 'owner' ? '群主' : (role === 'admin' ? '管理员' : '成员');
    // 群头像（有则显示图片，否则"群"字）
    var gba = $('groupBarAvatar');
    if (gba) {
      gba.textContent = '';
      var gu = groupAvatars[gid];
      if (gu) { var gi = document.createElement('img'); gi.className = 'kjm-avatar-img'; gi.src = imgUrl(gu); gba.appendChild(gi); }
      else gba.textContent = '群';
    }
    var canManage = role === 'owner' || role === 'admin';
    $('btnGroupNotice').classList.toggle('hidden', !canManage);
    $('btnGroupManage').classList.toggle('hidden', !canManage);
    $('chatList').innerHTML = '<div class="chat-empty">载入群消息…</div>';
    $('roomPublic').classList.remove('active');
    pollGroup();
    startGroupStream(groupStreamToken);
    loadGroups();
  }

  function backToPublic() {
    stopGroupStream();
    curGroup = null;
    $('groupBar').classList.add('hidden');
    $('roomPublic').classList.add('active');
    $('chatList').innerHTML = '<div class="chat-empty">还没有消息，打个招呼吧 👋</div>';
    chatLastId = 0; window.__chatMsgs = [];
    chatPoll();
    loadGroups();
  }

  function applyGroupData(d, token) {
    if (!d || !d.ok || !d.msgs) return false;
    if (!curGroup || (token && token !== groupStreamToken)) return false;
    var box = $('chatList');
    if (!groupMsgs.length) box.innerHTML = '';
    d.msgs.forEach(function (m) {
      if (m.id <= groupLastId) return;
      groupMsgs.push(m);
      appendMsg(m);
      groupLastId = m.id;
    });
    return true;
  }

  function pollGroup() {
    if (!curGroup) return;
    var token = groupStreamToken;
    apiGet('/api/group/messages?name=' + enc(myName()) + '&gid=' + enc(curGroup) + '&since=' + groupLastId,
      function (d) { applyGroupData(d, token); });
  }

  function stopGroupStream() {
    groupStreamToken++;
    if (groupES) { try { groupES.close(); } catch (e) {} groupES = null; }
  }

  // 群聊：同样用服务端推送，发消息后其他人立刻看到
  function startGroupStream(token) {
    if (!state.online || !curGroup || token !== groupStreamToken || typeof EventSource === 'undefined') return;
    try {
      if (groupES) groupES.close();
      var url = serverHost() + '/api/group/stream?name=' + enc(myName()) +
        '&gid=' + enc(curGroup) + '&since=' + groupLastId + '&sharecode=YOUR_SHARE_CODE' + devParam();
      groupES = new EventSource(url);
      groupES.addEventListener('group', function (e) {
        try { applyGroupData(JSON.parse(e.data), token); } catch (err) {}
      });
      groupES.addEventListener('groupReload', function () { reloadCurrentChat(); });
    } catch (e) {
      groupES = null;
    }
  }

  function groupSend(isNotice) {
    var t = $('chatText').value.trim();
    if (!t) return;
    if (!chatName) { note('先在左侧填个昵称', 'out-err'); return; }
    apiPost('/api/group/send?name=' + enc(myName()),
      { gid: curGroup, text: t, notice: !!isNotice }, function (d) {
        if (!d.ok) { note('发送失败：' + (d.error || '未知原因'), 'out-err'); return; }
        $('chatText').value = '';
        pollGroup();
      });
  }

  function createGroup() {
    var name = prompt('给新群起个名字：', '我的群聊');
    if (!name) return;
    apiPost('/api/group/create?name=' + enc(myName()), { name: name }, function (d) {
      if (!d.ok) { note('建群失败：' + (d.error || ''), 'out-err'); return; }
      note('群已创建', 'out-ok');
      loadGroups();
      openGroup(d.group.id, d.group.name, d.group.role);
    });
  }

  function openGroupManage() {
    if (!curGroup) return;
    apiGet('/api/group/info?name=' + enc(myName()) + '&gid=' + enc(curGroup), function (d) {
      if (!d.ok) { note(d.error || '打开失败', 'out-err'); return; }
      $('groupModalTitle').textContent = d.group.name + ' · 管理';
      var box = $('groupMembers');
      box.innerHTML = '';
      d.members.forEach(function (m) {
        var row = document.createElement('div');
        row.className = 'group-member';
        var nm = document.createElement('span'); nm.className = 'm-name';
        nm.textContent = m.name + '（' + m.code + '）';
        var role = document.createElement('span'); role.className = 'm-role';
        role.textContent = m.role === 'owner' ? '群主' : (m.role === 'admin' ? '管理员' : '成员');
        row.appendChild(nm); row.appendChild(role);
        // 只有群主能任命/撤销管理员；管理员不能踢群主或其他管理员
        var isOwner = d.me.role === 'owner';
        if (m.role !== 'owner' && isOwner) {
          var ab = document.createElement('button');
          ab.className = 'ghost small';
          ab.textContent = m.role === 'admin' ? '撤销管理' : '设为管理';
          (function (code, on) {
            ab.onclick = function () {
              apiPost('/api/group/admin?name=' + enc(myName()),
                { gid: curGroup, code: code, on: on }, function (r) {
                  if (!r.ok) note(r.error || '操作失败', 'out-err');
                  else { note('已' + (on ? '设为管理员' : '撤销管理员'), 'out-ok'); openGroupManage(); }
                });
            };
          })(m.code, m.role !== 'admin');
          row.appendChild(ab);
        }
        if (m.role !== 'owner' && m.uid !== d.me.uid &&
            (isOwner || m.role === 'member')) {
          var kb = document.createElement('button');
          kb.className = 'ghost small danger'; kb.textContent = '踢出';
          (function (code) {
            kb.onclick = function () {
              if (!confirm('确定踢出这个成员？')) return;
              apiPost('/api/group/kick?name=' + enc(myName()),
                { gid: curGroup, code: code }, function (r) {
                  if (!r.ok) note(r.error || '操作失败', 'out-err');
                  else { note('已踢出', 'out-ok'); openGroupManage(); loadGroups(); pollGroup(); }
                });
            };
          })(m.code);
          row.appendChild(kb);
        }
        box.appendChild(row);
      });
      $('btnGroupLeave').classList.toggle('hidden', d.me.role === 'owner');
      $('btnGroupDissolve').classList.toggle('hidden', d.me.role !== 'owner');
      if ($('groupAvatarLine')) $('groupAvatarLine').classList.toggle('hidden', d.me.role === 'member');
      $('groupModal').classList.remove('hidden');
    });
  }

  /* ---- @ 提及选择框 ---- */
  var mentionCtx = null;

  function mentionCandidates() {
    var names = ['管理员'];
    var i;
    if (window.__chatMsgs) {
      for (i = 0; i < window.__chatMsgs.length; i++) {
        var n = window.__chatMsgs[i].name;
        if (n && names.indexOf(n) < 0) names.push(n);
      }
    }
    for (i = 0; i < myFriends.length; i++) {
      if (myFriends[i].name && names.indexOf(myFriends[i].name) < 0) names.push(myFriends[i].name);
    }
    if (chatName) names = names.filter(function (x) { return x !== chatName; });
    return names;
  }

  function hideMentionBox() {
    $('mentionBox').classList.add('hidden');
    $('mentionBox').innerHTML = '';
    mentionCtx = null;
  }

  function showMentionBox(token, start, end) {
    mentionCtx = { start: start, end: end };
    var list = mentionCandidates().filter(function (n) { return n.indexOf(token) >= 0; }).slice(0, 12);
    if (!list.length) { hideMentionBox(); return; }
    $('mentionBox').innerHTML = list.map(function (n) {
      return '<div class="mention-item" data-name="' + esc(n) + '">@' + esc(n) + '</div>';
    }).join('');
    $('mentionBox').classList.remove('hidden');
    var items = $('mentionBox').querySelectorAll('.mention-item');
    for (var i = 0; i < items.length; i++) {
      items[i].onclick = function () {
        var name = this.getAttribute('data-name');
        var ta = $('chatText');
        var v = ta.value;
        var ctx = mentionCtx || { start: v.length, end: v.length };
        ta.value = v.slice(0, ctx.start) + '@' + name + ' ' + v.slice(ctx.end);
        var pos = ctx.start + name.length + 2;
        ta.focus();
        ta.setSelectionRange(pos, pos);
        hideMentionBox();
      };
    }
  }

  function onChatInput() {
    var ta = $('chatText');
    var before = ta.value.slice(0, ta.selectionStart);
    var at = before.lastIndexOf('@');
    if (at < 0) { hideMentionBox(); return; }
    var token = before.slice(at + 1);
    if (/[\s@]/.test(token) || token.length > 20) { hideMentionBox(); return; }
    showMentionBox(token, at, ta.selectionStart);
  }

  function insertAt() {
    var ta = $('chatText');
    var pos = ta.selectionStart;
    ta.value = ta.value.slice(0, pos) + '@' + ta.value.slice(pos);
    ta.focus();
    ta.setSelectionRange(pos + 1, pos + 1);
    showMentionBox('', pos, pos + 1);
  }

  function updateNoticeBtn() {
    // 管理员 或 作者（公共聊天群主）可发公告
    var canNotice = chatName === '管理员' || !!(me && me.gold);
    $('btnNotice').classList.toggle('hidden', !canNotice);
  }

  function saveChatName() {
    // 改名统一走 saveProfileName（首次免费，之后消耗改名卡）
    var nm = $('chatName').value.trim().slice(0, 20) || '同学';
    $('profileName').value = nm;
    saveProfileName();
    note('改名请到「我的」页确认（首次免费，之后用改名卡）', 'out-dim');
  }

  // 大标签页：tutorial / exam / exams / code / chat / shop / social / pm
  var pageMap = {
    tutorial: 'pageTutorial', exam: 'pageExam', exams: 'pageExams', code: 'pageCode', chat: 'pageChat',
    shop: 'pageShop', social: 'pageSocial', pm: 'pagePm'
  };
  var ideHome = null;
  function dockIde(which) {
    var target = (which === 'exams') ? $('exIde') : $('pageCode');
    var nodes = [$('editorWrap'), $('hsplit'), $('bottom')];
    if (!target || !nodes[0]) return;
    if (ideHome === which && nodes[0].parentNode === target) return;
    for (var i = 0; i < nodes.length; i++) if (nodes[i]) target.appendChild(nodes[i]);
    ideHome = which;
    $('editorWrap').classList.remove('hidden');
    if (editor) setTimeout(function () { editor.layout(); }, 0);
  }
  function switchPage(which) {
    if (!pageMap[which]) return;
    dockIde(which);
    if (which !== 'tutorial' && window.KjmMedia) window.KjmMedia.pause();
    if (which === 'tutorial' && window.KjmMedia) window.KjmMedia.activate();
    if (pageRestored) { try { localStorage.setItem('kjmCurPage', which); } catch (e) {} }
    for (var p in pageMap) {
      var el = $(pageMap[p]);
      if (el) el.classList.toggle('hidden', p !== which);
    }
    var tabs = $('bigTabs').querySelectorAll('.big-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.toggle('active', tabs[i].getAttribute('data-page') === which);
    }
    // 左栏（章节 / 题目列表）只在教程页和 IDE 页显示；测试/聊天/我的/私聊 占满整块
    var withSide = (which === 'tutorial' || which === 'code');
    $('app').classList.toggle('hide-side', !withSide);
    if (which === 'code' || which === 'exams') {
      // 直接点"代码"/"真题"标签时也要显示编辑器，避免整页空白；Monaco 在隐藏容器里初始化尺寸为 0，这里补一次 layout
      $('editorWrap').classList.remove('hidden');
      initEditor();                       // 懒加载：第一次打开 IDE 才加载 Monaco
      if (editor) editor.layout();
    }
    if (which === 'chat') { unread = 0; $('chatDot').classList.add('hidden'); chatPoll(); loadGroups(); }
    if (which === 'shop') { shopView('shop'); refreshMe(); loadShop(); loadVip(); }
    if (which === 'social') { refreshMe(); loadFriends(); syncProfileName(); }
    if (which === 'exam' && window.KjmLevel) { window.KjmLevel.load(); }
    if (which === 'exams' && window.KjmExamBank) window.KjmExamBank.init();
  }
  function switchBottom(which) { switchPage(which); }
  function switchTab(which) { switchPage(which); }

  // 让"我的"页昵称框和聊天昵称保持同步
  function syncProfileName() {
    $('profileName').value = chatName || '同学';
    $('profileTitle').textContent = '改昵称按回车';
  }
  // 统一把新名字应用到本地界面；first=true 时写入云端（首次命名免费）
  function applyName(nm, first) {
    chatName = nm;
    $('profileName').value = nm;
    $('chatName').value = nm;
    paintAvatar($('meAvatar'), nm, nm.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
    paintAvatar($('meAvatar2'), nm, nm.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
    if ($('shopAvatar')) paintAvatar($('shopAvatar'), nm, nm.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
    if ($('shopName')) $('shopName').textContent = nm;
    try { localStorage.setItem('kjmChatName', nm); } catch (e) {}
    call('setName', { name: nm });
    updateNoticeBtn();
    syncProfileName();
    if (first) {
      // 注册状态由服务端确认后才生效；客户端只负责把名字送上去
      apiPost('/api/setname', { name: nm }, function (d) {
        if (d && d.ok) {
          profileNamed = true;
          chatName = d.name || nm;
          refreshPageAfterShop('名字已设置，页面刷新中…');
        }
        syncProgressCloud();
      });
    }
  }

  function saveProfileName() {
    var nm = $('profileName').value.trim().slice(0, 20) || '同学';
    if (nm === chatName) { syncProfileName(); return; }
    // 首次设置免费（以云端 named 为准）；之后消耗一张改名卡
    if (!profileNamed) {
      applyName(nm, true);
      $('profileTitle').textContent = '已设置';
      note('名字已设为 ' + nm, 'out-ok');
      return;
    }
    apiPost('/api/rename?name=' + enc(myName()), { name: nm }, function (d) {
      if (!d.ok) { note(d.error || '改名失败', 'out-err'); syncProfileName(); return; }
      applyName(nm);
      $('profileTitle').textContent = '已改名（-1 张改名卡）';
      refreshPageAfterShop('改名成功，页面刷新中…');
    });
  }
  $('profileName').onkeydown = function (e) { if (e.keyCode === 13) saveProfileName(); };

  // 大标签点击 + 拖动重排
  (function initBigTabs() {
    var bar = $('bigTabs');
    var tabs = bar.querySelectorAll('.big-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () { switchPage(this.getAttribute('data-page')); };
      tabs[i].draggable = true;
      tabs[i].ondragstart = function (e) { e.dataTransfer.setData('text/plain', this.getAttribute('data-page')); };
      tabs[i].ondragover = function (e) { e.preventDefault(); this.classList.add('drag-over'); };
      tabs[i].ondragleave = function () { this.classList.remove('drag-over'); };
      tabs[i].ondrop = function (e) {
        e.preventDefault(); this.classList.remove('drag-over');
        var from = e.dataTransfer.getData('text/plain');
        if (from && from !== this.getAttribute('data-page')) {
          bar.insertBefore(
            bar.querySelector('.big-tab[data-page="' + from + '"]'), this);
        }
      };
    }
  })();

  // 重新渲染已加载的群聊消息（换气泡颜色后调用）
  function rerenderChat() {
    if (!curGroup && window.__chatMsgs && window.__chatMsgs.length) {
      var all = window.__chatMsgs, from = Math.max(0, all.length - 300);
      $('chatList').innerHTML = '';
      for (var i = from; i < all.length; i++) appendMsg(all[i]);
    }
  }

  $('btnChatSend').onclick = function () { if (curGroup) groupSend(false); else chatSend(false); };
  function noticeAction() { if (curGroup) groupSend(true); else chatSend(true); }

  /* ---- 群聊事件 ---- */
  $('btnGroupCreate').onclick = createGroup;
  $('btnGroupBack').onclick = backToPublic;
  $('roomPublic').onclick = backToPublic;
  $('btnGroupNotice').onclick = noticeAction;
  $('btnGroupManage').onclick = openGroupManage;
  $('btnGroupModalClose').onclick = function () { $('groupModal').classList.add('hidden'); };
  $('btnGroupInvite').onclick = function () {
    var code = $('groupInviteCode').value.trim();
    if (!code) { note('请输入好友码', 'out-err'); return; }
    apiPost('/api/group/invite?name=' + enc(myName()), { gid: curGroup, code: code }, function (d) {
      if (!d.ok) { note(d.error || '拉人失败', 'out-err'); return; }
      $('groupInviteCode').value = '';
      note('已拉 ' + d.name + ' 入群', 'out-ok');
      openGroupManage(); loadGroups();
    });
  };
  $('btnGroupLeave').onclick = function () {
    if (!confirm('确定退群？')) return;
    apiPost('/api/group/leave?name=' + enc(myName()), { gid: curGroup }, function (d) {
      if (!d.ok) { note(d.error || '退群失败', 'out-err'); return; }
      $('groupModal').classList.add('hidden');
      note('已退群', 'out-ok'); backToPublic();
    });
  };
  $('btnGroupDissolve').onclick = function () {
    if (!confirm('确定解散群？所有人都会被移出，不可恢复。')) return;
    apiPost('/api/group/dissolve?name=' + enc(myName()), { gid: curGroup }, function (d) {
      if (!d.ok) { note(d.error || '解散失败', 'out-err'); return; }
      $('groupModal').classList.add('hidden');
      note('已解散', 'out-ok'); backToPublic();
    });
  };

  $('btnAt').onclick = insertAt;
  $('btnNotice').onclick = noticeAction;
  $('btnFile').onclick = sendFile;
  $('btnRedPacket').onclick = function () { $('rpPanel').classList.toggle('hidden'); };
  $('btnRpSend').onclick = sendRedPacket;
  $('btnRpCancel').onclick = function () { $('rpPanel').classList.add('hidden'); };
  $('fileInput').onchange = onFileChosen;
  $('chatText').oninput = onChatInput;
  $('chatText').onkeydown = function (e) {
    if (e.keyCode === 27) { hideMentionBox(); return; }
    if (e.keyCode === 13 && !e.shiftKey) { e.preventDefault(); chatSend(false); }
  };
  $('chatName').onkeydown = function (e) { if (e.keyCode === 13) saveChatName(); };

  /* ---- 社交事件绑定（我的页：好友 / 兑换码） ---- */
  function socialView(which) {
    $('menuFriend').classList.toggle('active', which === 'friend');
    $('menuRedeem').classList.toggle('active', which === 'redeem');
    $('viewFriend').classList.toggle('hidden', which !== 'friend');
    $('viewRedeem').classList.toggle('hidden', which !== 'redeem');
  }
  /* ---- 商城事件绑定（商城页：装扮 / 会员） ---- */
  function shopView(which) {
    $('menuShop').classList.toggle('active', which === 'shop');
    $('menuVip').classList.toggle('active', which === 'vip');
    $('viewShop').classList.toggle('hidden', which !== 'shop');
    $('viewVip').classList.toggle('hidden', which !== 'vip');
  }
  $('menuFriend').onclick = function () { socialView('friend'); };
  $('menuShop').onclick = function () { shopView('shop'); loadShop(); };
  $('menuVip').onclick = function () { shopView('vip'); loadVip(); };
  $('menuRedeem').onclick = function () { socialView('redeem'); loadOutCodes(); };
  $('btnFindFriend').onclick = doSearchUser;
  $('friendSearch').onkeydown = function (e) { if (e.keyCode === 13) doSearchUser(); };
  $('btnPmSend').onclick = sendPm;
  $('pmText').onkeydown = function (e) { if (e.keyCode === 13 && !e.shiftKey) { e.preventDefault(); sendPm(); } };
  $('pmBack').onclick = function () { pmWith = null; switchPage('chat'); };
  $('btnRedeem').onclick = function () {
    var code = $('redeemCode').value.trim();
    if (!code) return;
    apiPost('/api/redeem?name=' + enc(myName()), { code: code }, function (d) {
      if (!d.ok) { note('兑换失败：' + d.error, 'out-err'); return; }
      note('兑换成功！+' + d.coins + ' 小白币' + (d.item ? '，得到装扮' : ''), 'out-ok');
      $('redeemCode').value = '';
      refreshMe();
    });
  };
  if ($('examBack1')) $('examBack1').onclick = function () { showExamHome(); };
  if ($('examBack2')) $('examBack2').onclick = function () { showExamHome(); };

  /* ---- 测试中心：分类 + 卡片（分级 / 真题 / 自建）---- */
  var examListData = null, examCat = 'all';
  var EXAM_CATS = [
    { id: 'all', name: '全部' },
    { id: 'levels', name: '分级闯关' },
    { id: 'contest', name: '历年真题' },
    { id: 'custom', name: '我的测试' }
  ];
  function examUnlockedIds() {
    try { return JSON.parse(localStorage.getItem('kjm_exam_unlocked') || '[]'); } catch (e) { return []; }
  }
  function examRememberUnlock(id) {
    var a = examUnlockedIds();
    if (a.indexOf(id) < 0) { a.push(id); try { localStorage.setItem('kjm_exam_unlocked', JSON.stringify(a)); } catch (e) {} }
  }
  function showExamHome() {
    $('examPanel').classList.add('hidden');
    $('examCustomPanel').classList.add('hidden');
    $('examHome').classList.remove('hidden');
    loadExamList();
  }
  function examCatOf(t) {
    if (/^L[1-6]$/.test(t.id)) return 'levels';
    if (t.builtin) return 'contest';
    return 'custom';
  }
  function loadExamList() {
    var unlocked = examUnlockedIds().join(',');
    apiGet('/api/exam/list?name=' + enc(myName()) + '&unlocked=' + enc(unlocked), function (d) {
      if (!d.ok) { $('examCards').innerHTML = '<div class="muted">测试列表加载失败：' + esc(d.error || '') + '</div>'; return; }
      examListData = d;
      renderExamCats();
      renderExamCards();
    });
  }
  function renderExamCats() {
    var box = $('examCats');
    if (!box) return;
    var counts = { all: 0, levels: 0, contest: 0, custom: 0 };
    for (var i = 0; i < examListData.tests.length; i++) counts[examCatOf(examListData.tests[i])]++;
    counts.all = examListData.tests.length;
    var h = '';
    for (var c = 0; c < EXAM_CATS.length; c++) {
      var cat = EXAM_CATS[c];
      h += '<button class="exam-cat' + (examCat === cat.id ? ' on' : '') + '" data-cat="' + cat.id + '">' +
        esc(cat.name) + ' <span class="exam-cat-n">' + counts[cat.id] + '</span></button>';
    }
    box.innerHTML = h;
    var bs = box.querySelectorAll('button[data-cat]');
    for (var j = 0; j < bs.length; j++) bs[j].onclick = function () {
      examCat = this.getAttribute('data-cat'); renderExamCats(); renderExamCards();
    };
  }
  function examTimeLabel(t) {
    if (t.builtin) return '长期开放';
    var now = Date.now();
    if (t.startAt && now < t.startAt) return '未开始';
    if (t.endAt && now > t.endAt) return '已结束';
    var parts = [];
    if (t.duration) parts.push('限时 ' + t.duration + ' 分钟');
    parts.push('长期开放');
    return parts.join(' · ');
  }
  function renderExamCards() {
    var box = $('examCards');
    if (!box || !examListData) return;
    var list = [];
    for (var i = 0; i < examListData.tests.length; i++) {
      var t = examListData.tests[i];
      if (examCat === 'all' || examCatOf(t) === examCat) list.push(t);
    }
    if (!list.length) { box.innerHTML = '<div class="muted">这个分类下还没有测试</div>'; return; }
    var catName = { levels: '分级闯关', contest: '历年真题', custom: '我的测试' };
    var h = '';
    for (var k = 0; k < list.length; k++) {
      var t2 = list[k];
      var tag = catName[examCatOf(t2)];
      var status = t2.passed ? '<span class="exam-card-pass">✓ 已通过</span>' :
        (t2.locked ? '<span class="exam-card-lock">🔒 需密码</span>' : '');
      var vis = (!t2.builtin && t2.visibility === 'private') ? '<span class="exam-card-priv">私有</span>' : '';
      h += '<div class="exam-card" data-id="' + esc(t2.id) + '">' +
        '<div class="exam-card-top"><span class="exam-card-tag">' + tag + '</span>' + vis + status + '</div>' +
        '<div class="exam-card-name">' + esc(t2.name) + '</div>' +
        '<div class="exam-card-desc">' + esc(t2.desc || '暂无说明') + '</div>' +
        '<div class="exam-card-meta">' + (t2.qcount || 0) + ' 题 · ' + examTimeLabel(t2) + '</div>' +
        '</div>';
    }
    box.innerHTML = h;
    var cards = box.querySelectorAll('.exam-card');
    for (var n = 0; n < cards.length; n++) cards[n].onclick = function () {
      openExamTest(this.getAttribute('data-id'));
    };
  }
  function openExamTest(id) {
    if (/^L[1-6]$/.test(id)) {
      $('examHome').classList.add('hidden');
      $('examPanel').classList.remove('hidden');
      examCur = Number(id.slice(1));
      loadExam();
      return;
    }
    openCustomExam(id);
  }

  /* ---- 真题 / 自建测试答题 ---- */
  var customExam = null, customPw = '';
  function openCustomExam(id, pw) {
    var t = null;
    for (var i = 0; i < (examListData ? examListData.tests.length : 0); i++) {
      if (examListData.tests[i].id === id) { t = examListData.tests[i]; break; }
    }
    var tryOpen = function (pass) {
      apiGet('/api/exam/detail?id=' + enc(id) + '&pw=' + enc(pass || ''), function (d) {
        if (!d.ok) {
          if (d.needPassword) {
            var input = window.prompt('这份测试是私有的，请输入密码：', '');
            if (input === null || input === '') return;
            tryOpen(input);
          } else {
            note('打不开测试：' + (d.error || ''), 'out-err');
          }
          return;
        }
        customExam = d; customPw = pass || '';
        examRememberUnlock(id);
        $('examHome').classList.add('hidden');
        $('examPanel').classList.add('hidden');
        $('examCustomPanel').classList.remove('hidden');
        renderCustomList();
        renderCustomBody();   // 必须渲染题目正文，否则只有标题、无法作答
      });
    };
    tryOpen(pw || '');
  }
  function renderCustomList() {
    var box = $('examCustomList');
    if (!box || !customExam) return;
    box.innerHTML = '<button class="exam-lv active"><b>' + esc(customExam.name) + '</b><small>' + esc(customExam.desc || '') + '</small></button>';
  }
  function renderCustomBody() {
    var body = $('examCustomBody');
    if (!body || !customExam) return;
    var qs = customExam.questions || [];
    var h = '<div class="exam-head"><h2>' + esc(customExam.name) + '</h2><p class="muted">' + esc(customExam.desc || '') + '</p></div><div id="cqBox">';
    for (var n = 0; n < qs.length; n++) {
      var q = qs[n];
      h += '<div class="exam-q" data-qid="' + esc(q.id) + '"><div class="exam-q-title">' + (n + 1) + '. ' + esc(q.q) +
        ' <span class="exam-q-type">' + (q.type === 'choice' ? '单选' : q.type === 'judge' ? '判断' : '编程') + '</span></div>';
      if (q.type === 'choice') {
        h += '<div class="exam-opts">';
        for (var oi = 0; oi < q.options.length; oi++)
          h += '<label class="exam-opt"><input type="radio" name="cq_' + esc(q.id) + '" value="' + oi + '"> ' + esc(q.options[oi]) + '</label>';
        h += '</div>';
      } else if (q.type === 'judge') {
        h += '<div class="exam-opts"><label class="exam-opt"><input type="radio" name="cq_' + esc(q.id) + '" value="true"> 正确</label>' +
          '<label class="exam-opt"><input type="radio" name="cq_' + esc(q.id) + '" value="false"> 错误</label></div>';
      } else {
        var smpHtml = '';
        for (var si = 0; si < (q.samples || []).length; si++)
          smpHtml += '<div class="exam-sample"><div>输入<pre>' + esc(q.samples[si].in) + '</pre></div><div>输出<pre>' + esc(q.samples[si].out) + '</pre></div></div>';
        h += '<div class="exam-samples">' + smpHtml + '</div>' +
          '<textarea class="exam-code" id="ccode_' + esc(q.id) + '" rows="8" spellcheck="false" placeholder="在这里写 C++ 代码…">#include &lt;bits/stdc++.h&gt;\nusing namespace std;\nint main(){\n  \n  return 0;\n}</textarea>' +
          '<div class="exam-judge" id="cjudge_' + esc(q.id) + '"></div>' +
          '<button class="primary small exam-prog-btn" data-cprog="' + esc(q.id) + '">提交判题</button>';
      }
      h += '</div>';
    }
    h += '</div><div class="exam-actions"><button class="primary" id="cSubmit">提交客观题</button></div>' +
      '<div id="cResult" class="exam-result"></div>';
    body.innerHTML = h;
    $('cSubmit').onclick = submitCustomObjective;
    var pbs = body.querySelectorAll('button[data-cprog]');
    for (var pi = 0; pi < pbs.length; pi++) pbs[pi].onclick = function () { submitCustomProgram(this.getAttribute('data-cprog')); };
  }
  function submitCustomObjective() {
    var answers = {};
    var radios = $('cqBox').querySelectorAll('input[type=radio]:checked');
    for (var i = 0; i < radios.length; i++) {
      answers[radios[i].name.replace(/^cq_/, '')] = radios[i].value;
    }
    apiPost('/api/exam/submit', { name: myName(), id: customExam.id, pw: customPw, answers: answers }, function (d) {
      var r = $('cResult');
      if (!d.ok) { r.className = 'exam-result bad'; r.textContent = '提交失败：' + (d.error || ''); return; }
      if (d.gold) { r.className = 'exam-result ok'; r.textContent = '作者默认全部通过 ✓'; return; }
      var txt = '客观题 ' + d.correct + ' / ' + d.total + ' 正确';
      r.className = 'exam-result ' + (d.all ? 'ok' : 'bad');
      r.textContent = txt + (d.all ? ' · 全对！' : ' · 再想想') + (d.passed ? ' · 本测试通过 🎉' : '');
    });
  }
  function submitCustomProgram(qid) {
    var code = $('ccode_' + qid).value;
    var r = $('cjudge_' + qid);
    r.className = 'exam-judge pending'; r.textContent = '判题中…';
    apiPost('/api/exam/judge', { name: myName(), id: customExam.id, pw: customPw, qid: qid, code: code }, function (d) {
      if (!d.gold && !d.ok && d.stage === 'compile') { r.className = 'exam-judge bad'; r.textContent = d.out || '编译失败'; return; }
      if (!d.gold && !d.ok) { r.className = 'exam-judge bad'; r.textContent = d.error || '判题失败'; return; }
      if (d.gold) { r.className = 'exam-judge'; r.innerHTML = '<div class="judge-ok">✓ 作者默认通过</div>'; return; }
      var h = '<div class="' + (d.passed ? 'judge-ok' : 'judge-bad') + '">' + (d.passed ? '✓ 全部用例通过' : '✗ 未通过') + '</div>';
      if (d.cases) for (var i = 0; i < d.cases.length; i++) {
        var c = d.cases[i];
        h += '<div class="judge-case ' + (c.pass ? 'ok' : 'bad') + '">用例 ' + (i + 1) + '：' +
          (c.pass ? '通过' : ('期望 ' + esc(c.expect) + '，得到 ' + esc(c.got) + (c.reason ? '（' + esc(c.reason) + '）' : ''))) + '</div>';
      }
      r.className = 'exam-judge'; r.innerHTML = h;
      if (d.passed) note('编程题通过！', 'out-ok');
    });
  }

  /* ---- 分级测试 L1~L6 ---- */
  var examData = null, examCur = 1;
  function loadExam(cb) {
    apiGet('/api/exam?name=' + enc(myName()), function (d) {
      if (!d.ok) { $('examBody').innerHTML = '<div class="muted">测试加载失败：' + esc(d.error || '') + '</div>'; return; }
      examData = d;
      renderExamLevels();
      if (cb) cb();
    });
  }
  function renderExamLevels() {
    var box = $('examLevels');
    if (!box || !examData) return;
    var h = '';
    for (var i = 0; i < examData.levels.length; i++) {
      var L = examData.levels[i];
      var cls = 'exam-lv' + (L.passed ? ' passed' : '') + (L.unlocked ? '' : ' locked') + (examCur === L.lv ? ' active' : '');
      var mark = L.passed ? ' ✓' : (!L.unlocked ? ' 🔒' : '');
      h += '<button class="' + cls + '" data-lv="' + L.lv + '"' + (L.unlocked ? '' : ' disabled') + '>' +
        '<b>' + esc(L.name) + '</b><small>' + esc(L.desc) + '</small>' +
        '<span class="exam-lv-mark">' + mark + '</span></button>';
    }
    box.innerHTML = h;
    var bs = box.querySelectorAll('button[data-lv]');
    for (var j = 0; j < bs.length; j++) {
      bs[j].onclick = function () { examCur = Number(this.getAttribute('data-lv')); renderExamLevels(); renderExamBody(); };
    }
    renderExamBody();
  }
  function renderExamBody() {
    var body = $('examBody');
    if (!body || !examData) return;
    var st = null;
    for (var i = 0; i < examData.levels.length; i++) if (examData.levels[i].lv === examCur) st = examData.levels[i];
    var qs = [];
    for (var k = 0; k < examData.questions.length; k++) if (examData.questions[k].lv === examCur) qs = examData.questions[k].questions;
    if (!st || !st.unlocked) { body.innerHTML = '<div class="exam-lock">这一级还没解锁，先通过上一级。</div>'; return; }
    var h = '<div class="exam-head"><h2>' + esc(st.name) + '</h2><p class="muted">' + esc(st.desc) + '</p>';
    if (st.passed) h += '<span class="exam-passed-tag">✓ 已通过</span>';
    h += '</div><div id="examQs">';
    for (var n = 0; n < qs.length; n++) {
      var q = qs[n];
      h += '<div class="exam-q" data-qid="' + esc(q.id) + '"><div class="exam-q-title">' + (n + 1) + '. ' + esc(q.q) +
        ' <span class="exam-q-type">' + (q.type === 'choice' ? '单选' : q.type === 'judge' ? '判断' : '编程') + '</span></div>';
      var saved = st.answers && st.answers[q.id];
      if (q.type === 'choice') {
        h += '<div class="exam-opts">';
        for (var oi = 0; oi < q.options.length; oi++) {
          var sel = (saved !== undefined && Number(saved) === oi) ? ' checked' : '';
          h += '<label class="exam-opt"><input type="radio" name="q_' + esc(q.id) + '" value="' + oi + '"' + sel + '> ' + esc(q.options[oi]) + '</label>';
        }
        h += '</div>';
      } else if (q.type === 'judge') {
        var t = (saved !== undefined && String(saved) === 'true') ? ' checked' : '';
        var f = (saved !== undefined && String(saved) === 'false') ? ' checked' : '';
        h += '<div class="exam-opts"><label class="exam-opt"><input type="radio" name="q_' + esc(q.id) + '" value="true"' + t + '> 正确</label>' +
          '<label class="exam-opt"><input type="radio" name="q_' + esc(q.id) + '" value="false"' + f + '> 错误</label></div>';
      } else {
        var smpHtml = '';
        for (var si = 0; si < (q.samples || []).length; si++) {
          smpHtml += '<div class="exam-sample"><div>输入<pre>' + esc(q.samples[si].in) + '</pre></div><div>输出<pre>' + esc(q.samples[si].out) + '</pre></div></div>';
        }
        h += '<div class="exam-samples">' + smpHtml + '</div>' +
          '<textarea class="exam-code" id="code_' + esc(q.id) + '" rows="8" spellcheck="false" placeholder="在这里写 C++ 代码…">#include &lt;bits/stdc++.h&gt;\nusing namespace std;\nint main(){\n  \n  return 0;\n}</textarea>' +
          '<div class="exam-judge" id="judge_' + esc(q.id) + '"></div>' +
          '<button class="primary small exam-prog-btn" data-prog="' + esc(q.id) + '">提交判题</button>';
      }
      h += '</div>';
    }
    h += '</div><div class="exam-actions"><button class="primary" id="examSubmit">提交客观题</button>' +
      '<span class="muted" style="margin-left:10px">客观题全对 + 编程题全部通过即可过关</span></div>' +
      '<div id="examResult" class="exam-result"></div>';
    body.innerHTML = h;
    $('examSubmit').onclick = submitExamObjective;
    var pbs = body.querySelectorAll('button[data-prog]');
    for (var pi = 0; pi < pbs.length; pi++) {
      pbs[pi].onclick = function () { submitExamProgram(this.getAttribute('data-prog')); };
    }
  }
  function submitExamObjective() {
    var answers = {};
    var radios = $('examQs').querySelectorAll('input[type=radio]:checked');
    for (var i = 0; i < radios.length; i++) {
      var nm = radios[i].name.replace(/^q_/, '');
      answers[nm] = radios[i].value;
    }
    apiPost('/api/exam/answer', { name: myName(), lv: examCur, answers: answers }, function (d) {
      if (!d.ok) { note('提交失败：' + (d.error || ''), 'out-err'); return; }
      var r = $('examResult');
      if (d.gold) { r.className = 'exam-result ok'; r.textContent = '作者默认全部通过 ✓'; }
      else {
        var txt = '客观题 ' + d.correct + ' / ' + d.total + ' 正确';
        r.className = 'exam-result ' + (d.all ? 'ok' : 'bad');
        r.textContent = txt + (d.all ? ' · 全对！' : ' · 再想想');
        if (d.passed) r.textContent += ' · 本等级通过 🎉';
      }
      loadExam();
    });
  }
  function submitExamProgram(qid) {
    var code = $('code_' + qid).value;
    var r = $('judge_' + qid);
    r.className = 'exam-judge pending'; r.textContent = '判题中…';
    apiPost('/api/exam/program', { name: myName(), lv: examCur, qid: qid, code: code }, function (d) {
      if (!d.ok && d.stage === 'compile') { r.className = 'exam-judge bad'; r.textContent = d.out || '编译失败'; return; }
      if (!d.ok) { r.className = 'exam-judge bad'; r.textContent = d.error || '判题失败'; return; }
      var h = '<div class="' + (d.passed ? 'judge-ok' : 'judge-bad') + '">' + (d.passed ? '✓ 全部用例通过' : '✗ 未通过') + '</div>';
      if (d.cases) for (var i = 0; i < d.cases.length; i++) {
        var c = d.cases[i];
        h += '<div class="judge-case ' + (c.pass ? 'ok' : 'bad') + '">用例 ' + (i + 1) + '：' +
          (c.pass ? '通过' : ('期望 ' + esc(c.expect) + '，得到 ' + esc(c.got) + (c.reason ? '（' + esc(c.reason) + '）' : ''))) + '</div>';
      }
      r.className = 'exam-judge'; r.innerHTML = h;
      if (d.passed) note('编程题通过！', 'out-ok');
      if (d.passed && d.passed === true) loadExam();
    });
  }

  /* ---- 向外兑换码：花小白币换管理员录入的外部作品码 ---- */
  function loadOutCodes() {
    apiGet('/api/outcodes?name=' + enc(myName()), function (d) {
      if (!d.ok) return;
      var box = $('outCodeList');
      if (!d.list || !d.list.length) {
        box.innerHTML = '<div class="outcode-empty">管理员还没录入外部兑换码</div>';
        return;
      }
      var html = '';
      for (var i = 0; i < d.list.length; i++) {
        var c = d.list[i];
        html += '<div class="outcode-item"><div class="outcode-top">' +
          '<span class="outcode-title">' + esc(c.title || '外部作品码') + '</span>' +
          '<span class="outcode-price">' + (c.mine ? '已换走' : (c.taken ? '已被换走' : c.price + ' 🪙')) + '</span>' +
          '</div>';
        if (c.mine) {
          html += '<div class="outcode-code"><code id="oc-' + i + '">' + esc(c.code) + '</code>' +
            '<button class="primary small" data-copy="oc-' + i + '">复制</button></div>' +
            '<div class="outcode-taken">这是你的码，复制去对应作品里使用</div>';
        } else if (c.taken) {
          html += '<div class="outcode-taken">这个码已经被别人换走了</div>';
        } else {
          html += '<div class="outcode-code" style="justify-content:flex-end">' +
            '<button class="primary small" data-ex="' + esc(c.id) + '">花 ' + c.price + ' 币兑换</button></div>';
        }
        html += '</div>';
      }
      box.innerHTML = html;
      var exs = box.querySelectorAll('button[data-ex]');
      for (var j = 0; j < exs.length; j++) exs[j].onclick = function () {
        var id = this.getAttribute('data-ex');
        apiPost('/api/outcodes/exchange?name=' + enc(myName()), { id: id }, function (r) {
          if (!r.ok) { note('兑换失败：' + r.error, 'out-err'); return; }
          note('兑换成功！拿到码：' + r.code + '（复制去别的作品用）', 'out-ok');
          refreshMe(function () { loadOutCodes(); });
        });
      };
      var cps = box.querySelectorAll('button[data-copy]');
      for (var k = 0; k < cps.length; k++) cps[k].onclick = function () {
        var el = $(this.getAttribute('data-copy'));
        var txt = el ? el.textContent : '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () { note('已复制：' + txt, 'out-ok'); });
        } else {
          var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta);
          ta.select(); try { document.execCommand('copy'); note('已复制：' + txt, 'out-ok'); } catch (e) {}
          document.body.removeChild(ta);
        }
      };
    });
  }

  /* ---- 事件绑定 ---- */
  $('btnRun').onclick = runCode;
  $('btnTest').onclick = testSamples;
  $('btnClear').onclick = function () { $('output').textContent = ''; };
  $('btnBack').onclick = function () {
    prob = null;
    $('problemList').classList.add('hidden');
    $('chapterList').classList.remove('hidden');   // 返回目录：恢复章节列表
    switchPage('tutorial');
    if (cur) { $('chapName').textContent = cur.name; $('probName').textContent = '教程'; $('probCrumbWrap').classList.add('hidden'); }
  };
  $('btnWeb').onclick = function () { call('openWebsite'); };
  $('btnSet').onclick = function () { $('settings').classList.remove('hidden'); };
  $('btnCancelSet').onclick = function () { $('settings').classList.add('hidden'); };
  $('btnSaveSet').onclick = saveSettings;
  $('search').oninput = function () { $('problemList').classList.add('hidden'); $('chapterList').classList.remove('hidden'); prob = null; renderChapters(this.value); };
  $('btnLogin').onclick = function () {
    status('正在打开登录窗口...');
    call('login');
  };
  $('btnSubmit').onclick = function () {
    if (!prob || !prob.id || !editor) { note('先打开一道题', 'out-err'); return; }
    status('提交中...');
    // 记住本次提交对应哪章哪题，等洛谷真实评测结果回来后再决定是否标记完成
    try { localStorage.setItem('kjmSubmitCtx', JSON.stringify({ w: probW, pid: prob.id })); } catch (e) {}
    call('submit', { pid: prob.id, code: editor.getValue() }, function (r) {
      status(r.ok ? '已提交，等待评测结果' : '提交失败');
      out(r.out || (r.ok ? '提交完成，正在等待洛谷评测' : '提交失败'), r.ok ? 'out-ok' : 'out-err');
      // 不在这里标记完成：以洛谷的真实评测结果（submitResult）为准，AC 才算完成
    });
  };

  /* ---- 分隔条拖拽：像桌面软件一样调整各区域大小 ---- */
  function initSplitters() {
    var app = $('app'), exBody = $('exBody'), editorWrap = $('editorWrap'), bottom = $('bottom');
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('kjmLayout') || 'null'); } catch (e) {}
    if (saved && saved.sideW > 120) $('side').style.width = saved.sideW + 'px';
    if (saved && saved.bottomH > 80) app.style.setProperty('--bottom-h', saved.bottomH + 'px');
    if (saved && saved.examListW >= 10 && saved.examListW <= 60) exBody.style.setProperty('--exam-list-w', saved.examListW + '%');
    if (saved && saved.examGuideW >= 10 && saved.examGuideW <= 60) exBody.style.setProperty('--exam-guide-w', saved.examGuideW + '%');
    if (saved && saved.probH >= 56 && saved.probH <= 600) editorWrap.style.setProperty('--prob-h', saved.probH + 'px');
    if (saved && saved.ioW >= 15 && saved.ioW <= 85) bottom.style.setProperty('--io-w', saved.ioW + '%');

    function pctOr(el, name, def) {
      var v = parseFloat(el.style.getPropertyValue(name));
      return isFinite(v) ? v : def;
    }
    function pxOr(el, name, def) {
      var v = parseInt(el.style.getPropertyValue(name), 10);
      return isFinite(v) ? v : def;
    }
    function persist() {
      try {
        localStorage.setItem('kjmLayout', JSON.stringify({
          sideW: parseInt($('side').style.width, 10) || 262,
          bottomH: pxOr(app, '--bottom-h', 200),
          examListW: pctOr(exBody, '--exam-list-w', 22),
          examGuideW: pctOr(exBody, '--exam-guide-w', 24),
          probH: pxOr(editorWrap, '--prob-h', 200),
          ioW: pctOr(bottom, '--io-w', 50)
        }));
      } catch (e) {}
      if (editor) editor.layout();
    }
    function drag(el, init, apply) {
      if (!el) return;
      el.onmousedown = function (e) {
        if (e.button !== 0) return;
        e.preventDefault(); this.classList.add('drag');
        var st = init(), sx = e.clientX, sy = e.clientY;
        function move(ev) { apply(st, ev.clientX - sx, ev.clientY - sy); if (editor) editor.layout(); }
        function up() {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          el.classList.remove('drag'); persist();
        }
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      };
    }
    // 左侧导航 ↔ 主区
    drag($('vsplit'),
      function () { return $('side').getBoundingClientRect().width; },
      function (w, dx) { $('side').style.width = Math.max(150, Math.min(520, w + dx)) + 'px'; });
    // 编辑器 ↔ 运行结果
    drag($('hsplit'),
      function () { return pxOr(app, '--bottom-h', 200); },
      function (h, dx, dy) { app.style.setProperty('--bottom-h', Math.max(90, Math.min(620, h - dy)) + 'px'); });
    // 真题页：真题列表 ↔ 中间 IDE
    drag($('exSplitL'),
      function () { return { bw: exBody.getBoundingClientRect().width || 1, list: pctOr(exBody, '--exam-list-w', 22), guide: pctOr(exBody, '--exam-guide-w', 24) }; },
      function (st, dx) {
        var minL = 150 / st.bw * 100, maxL = Math.max(minL, 100 - st.guide - 260 / st.bw * 100);
        exBody.style.setProperty('--exam-list-w', Math.max(minL, Math.min(maxL, st.list + dx / st.bw * 100)).toFixed(2) + '%');
      });
    // 真题页：中间 IDE ↔ 分级引导
    drag($('exSplitR'),
      function () { return { bw: exBody.getBoundingClientRect().width || 1, list: pctOr(exBody, '--exam-list-w', 22), guide: pctOr(exBody, '--exam-guide-w', 24) }; },
      function (st, dx) {
        var minR = 180 / st.bw * 100, maxR = Math.max(minR, 100 - st.list - 260 / st.bw * 100);
        exBody.style.setProperty('--exam-guide-w', Math.max(minR, Math.min(maxR, st.guide - dx / st.bw * 100)).toFixed(2) + '%');
      });
    // 题面 ↔ 代码编辑器
    drag($('probSplit'),
      function () { return { h: pxOr(editorWrap, '--prob-h', 200), max: Math.max(56, editorWrap.getBoundingClientRect().height - 120) }; },
      function (st, dx, dy) { editorWrap.style.setProperty('--prob-h', Math.max(56, Math.min(st.max, st.h + dy)) + 'px'); });
    // stdin ↔ 程序输出
    drag($('ioSplit'),
      function () { return { bw: bottom.querySelector('.run-io').getBoundingClientRect().width || 1, w: pctOr(bottom, '--io-w', 50) }; },
      function (st, dx) { bottom.style.setProperty('--io-w', Math.max(15, Math.min(85, st.w + dx / st.bw * 100)).toFixed(2) + '%'); });
  }

  /* ---- 启动 ---- */
  // 刷新/重启后回到上次所在页面；洛谷登录/提交回跳强制回代码页
  var startPage = 'tutorial';
  try { startPage = localStorage.getItem('kjmCurPage') || 'tutorial'; } catch (e) {}
  if (!pageMap[startPage]) startPage = 'tutorial';
  try {
    if (/[?&]logged=1/.test(location.search) || qsHasSubmit()) startPage = 'code';
  } catch (e) {}
  function qsHasSubmit() {
    var q = new URLSearchParams(location.search);
    return !!(q.get('submitRid') || q.get('submitErr'));
  }

  // 洛谷登录成功回跳：?logged=1
  try {
    if (/[?&]logged=1/.test(location.search)) {
      $('loginLabel').textContent = '已登录';
      status('洛谷已登录');
      note('洛谷登录成功', 'out-ok');
      if (window.history && history.replaceState) history.replaceState(null, '', 'https://kjm/index.html');
    }
  } catch (e) {}

  // 洛谷提交评测结果回跳：?submitRid=..&submitStatus=..&submitErr=..
  // 提交脚本在洛谷页无法直接调用 window.__kjmEvent，改为宿主导航回来带参数
  try {
    var qs = new URLSearchParams(location.search);
    var sr = qs.get('submitRid'), ss = qs.get('submitStatus'), se = qs.get('submitErr');
    if (sr || se) {
      if (sr) {
        // 有 rid 说明提交已经成功送达洛谷，评测结果用 ss 区分；se 仅作附加说明（如超时）
        var rst = Number(ss || 0);
        var rnames = {0:'等待评测',1:'评测中',2:'编译错误 CE',3:'输出超限 OLE',4:'内存超限 MLE',
                      5:'时间超限 TLE',6:'答案错误 WA',7:'运行错误 RE',11:'未知错误 UKE',12:'通过 AC',14:'未通过'};
        var rlabel = rnames[rst] || ('评测中(' + rst + ')');
        var rpassed = (rst === 12);
        var msg = '提交成功 R' + sr + '：' + rlabel + (se ? '（' + se + '）' : '');
        status(rpassed ? '评测通过' : (rst <= 1 ? '已提交，评测中' : '评测未通过'));
        note(msg, rpassed ? 'out-ok' : 'out-err');
        out(msg + '。可到洛谷 https://www.luogu.com.cn/record/' + sr + ' 查看详情', rpassed ? 'out-ok' : '');
        if (rpassed) {
          var rctx = null;
          try { rctx = JSON.parse(localStorage.getItem('kjmSubmitCtx') || 'null'); } catch (e) {}
          if (rctx && rctx.w > 0 && rctx.pid) markDone(rctx.w, rctx.pid);
        }
      } else {
        // 没有 rid：真的没提交成功，把洛谷返回的真实原因显示出来
        var err = se || '未知原因';
        status('提交失败');
        var em = '提交失败：' + err;
        note(em, 'out-err');
        out(em + '。请先在应用里点「登录洛谷」重新登录，再重试提交。', 'out-err');
      }
      if (window.history && history.replaceState) history.replaceState(null, '', 'https://kjm/index.html');
    }
  } catch (e) {}

  // 先读昵称缓存（仅用于先渲染，最终以云端为准）
  try { chatName = localStorage.getItem('kjmChatName') || ''; } catch (e) {}
  if (chatName) { $('chatName').value = chatName; paintAvatar($('meAvatar'), chatName, chatName.slice(0,1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)'); }
  updateNoticeBtn();

  // 首次命名弹窗：只按服务器按 IP 返回的 named 判断，本地缓存不参与
  function showNameModalIfNeeded() {
    if (profileNamed || !state.online) return;   // 服务端已注册或离线时不弹
    $('nameModal').classList.remove('hidden');
    $('nameInput').value = (chatName && chatName !== '同学') ? chatName : '';
    setTimeout(function () { try { $('nameInput').focus(); } catch (e) {} }, 100);
  }
  $('btnNameOk').onclick = function () {
    var nm = $('nameInput').value.trim().slice(0, 20);
    if (!nm) { $('nameInput').placeholder = '请先输入名字'; return; }
    applyName(nm, true);
    $('nameModal').classList.add('hidden');
    note('欢迎，' + nm + '！', 'out-ok');
  };
  $('nameInput').onkeydown = function (e) { if (e.keyCode === 13) $('btnNameOk').onclick(); };
  // 从云端拿权威昵称和命名状态；拿到后决定是否弹窗
  if (state.online) {
    refreshMe(function () { showNameModalIfNeeded(); });
  }

  loadLocalBank(function () {
  // 真题库延后加载，避免与教程正文争抢首屏带宽和主线程解析
  setTimeout(function () {
    fetch('exams.json').then(function (r) { return r.json(); }).then(function (d) {
      window.KjmExamBank.data = d;
      if (window.KjmGuide) window.KjmGuide.chapters = chapters;
    }).catch(function () {});
  }, 1200);

  fetch('tutorial.json').then(function (r) { return r.json(); }).then(function (d) {
    state.chapters = d.chapters || [];
    chapters = state.chapters;
    if (window.KjmGuide) window.KjmGuide.chapters = chapters;
    // 先问宿主拿旧进度，再渲染章节（顺序解锁）
    call('getProgress', {}, function (p) {
      if (p.ok && p.read) {
        for (var i = 0; i < p.read.length; i++) readSet[p.read[i]] = true;
        if (p.name && !chatName) {
          chatName = p.name; $('chatName').value = chatName; paintAvatar($('meAvatar'), chatName, chatName.slice(0,1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
          updateNoticeBtn();
        }
      }
      // 再从云端恢复进度（重装/升级后本地丢了也能续上）
      restoreProgressCloud(function () {
        renderChapters();
        // 预取每章题目清单（服务器权威），全部回来后再刷新一次锁状态
        var left = chapters.length;
        if (!left) renderChapters();
        chapters.forEach(function (c) {
          fetchChapterProblems(c.w, function () {
            if (--left === 0) renderChapters();
          });
        });
        // 定位到已学的最新一章（不强行切页，页面由 startPage 决定）
        var openW = 0;
        for (var k in readSet) if (readSet[k] && Number(k) > openW) openW = Number(k);
        if (chapters.length) openChapter(openW <= chapters.length - 1 ? openW : chapters[0].w, startPage !== 'tutorial');
        status('教程已载入 ' + chapters.length + ' 章');
        // 恢复刷新前的页面（商城/聊天/我的/测试/代码），避免软刷新被踢回教程
        pageRestored = true;
        switchPage(startPage);
        if (startPage === 'code') {
          try {
            var lp = JSON.parse(localStorage.getItem('kjmLastProb') || 'null');
            if (lp && lp.w > 0 && lp.i >= 0) openProblem(lp.w, lp.i);
          } catch (e) {}
        }
        // 拉个人资料（签到 + 装扮），商城与更新检查延后到首屏稳定后
        refreshMe(function () { setTimeout(function () { loadShop(); }, 800); });
        setTimeout(checkUpdate, 3000);
      });
    });
  }).catch(function (e) {
    note('教程载入失败：' + e.message, 'out-err');
    pageRestored = true;
    switchPage(startPage);
  });
  });

  // 商城操作后的软刷新标记：本次加载已经在用服务端权威数据了，清掉标记避免再次刷新
  try { sessionStorage.removeItem('kjm_shop_reloaded'); } catch (e) {}

  // 点头像上传（资料卡大头像）
  (function initAvatarUpload() {
    var wrap = $('meAvatar2Wrap'), file = $('avatarFile');
    if (!wrap || !file) return;
    wrap.onclick = function () { file.click(); };
    file.onchange = function () {
      var f = file.files && file.files[0];
      if (!f) return;
      uploadAvatar(f, function (r) {
        file.value = '';
        if (r && r.ok) {
          var nm = myName();
          paintAvatar($('meAvatar'), nm, nm.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
          paintAvatar($('meAvatar2'), nm, nm.slice(0, 1), 'linear-gradient(135deg,#5aa9ff,#7c6cff)');
        }
      });
    };
  })();
  // 群头像上传
  (function initGroupAvatarUpload() {
    var btn = $('btnGroupAvatar'), file = $('groupAvatarFile');
    if (!btn || !file) return;
    btn.onclick = function () { if (!curGroup) { note('先进入一个群', 'out-err'); return; } file.click(); };
    file.onchange = function () {
      var f = file.files && file.files[0];
      if (!f) return;
      uploadGroupAvatar(f, curGroup, function () { file.value = ''; });
    };
  })();

  /* ---- 账号：登录 / 注册 / 退出（换电脑同步数据） ---- */
  function updateAcctUI(acc) {
    var info = $('acctInfo'), btn = $('btnAcctAuth'), out = $('btnAcctLogout');
    if (!info || !btn || !out) return;
    if (acc && acc.user) {
      info.textContent = '已登录账号：' + acc.name + '（' + acc.user + '）';
      info.className = 'acct-info bound';
      btn.textContent = '切换账号';
      out.classList.remove('hidden');
    } else {
      info.textContent = '未绑定账号 · 仅本机';
      info.className = 'acct-info';
      btn.textContent = '登录 / 注册';
      out.classList.add('hidden');
    }
  }
  (function initAccount() {
    var modal = $('acctModal'), msg = $('acctMsg'), mode = 'login';
    if (!modal) return;
    function setMode(m) {
      mode = m;
      msg.textContent = ''; msg.className = 'acct-msg';
      $('btnAcctTabLogin').className = m === 'login' ? 'primary small' : 'ghost small';
      $('btnAcctTabReg').className = m === 'register' ? 'primary small' : 'ghost small';
      $('btnAcctSubmit').textContent = m === 'login' ? '登录' : '注册并同步本机进度';
      $('acctPass').setAttribute('autocomplete', m === 'login' ? 'current-password' : 'new-password');
      $('acctAdminPass').classList.toggle('hidden', m !== 'register');
    }
    $('btnAcctAuth').onclick = function () { setMode('login'); modal.classList.remove('hidden'); };
    $('btnAcctCancel').onclick = function () { modal.classList.add('hidden'); };
    $('btnAcctTabLogin').onclick = function () { setMode('login'); };
    $('btnAcctTabReg').onclick = function () { setMode('register'); };
    $('btnAcctSubmit').onclick = function () {
      var u = ($('acctUser').value || '').trim(), p = $('acctPass').value || '';
      if (!u || !p) { msg.textContent = '请输入用户名和密码'; return; }
      msg.textContent = '处理中…'; msg.className = 'acct-msg';
      var body = { user: u, pass: p };
      if (mode === 'register' && $('acctAdminPass').value) body.adminPass = $('acctAdminPass').value;
      apiPost('/api/account/' + (mode === 'login' ? 'login' : 'register'),
        body, function (r) {
          if (!r || !r.ok) { msg.textContent = (r && r.error) || '操作失败'; msg.className = 'acct-msg'; return; }
          try { localStorage.setItem('kjmChatName', r.name); } catch (e) {}
          modal.classList.add('hidden');
          location.reload();
        });
    };
    $('btnAcctLogout').onclick = function () {
      apiPost('/api/account/logout', {}, function (r) {
        if (!r || !r.ok) { note('退出失败'); return; }
        try { localStorage.setItem('kjmChatName', r.name || '同学'); } catch (e) {}
        location.reload();
      });
    };
  })();

  loadSettings();
  call('getDevice', {}, function (r) { deviceId = (r && r.device) || ''; });
  initSplitters();
  // 首屏先渲染，聊天轮询延后；长连接负责实时推送，轮询只做兜底
  setTimeout(function () { chatPoll(); startChatStream(); }, 1500);
  var tickN = 0;
  function tickPull() {
    if (curGroup) pollGroup(); else chatPoll();
    // 资料每 15s 刷新一次足够，避免高频同步请求堆在 UI 线程
    if (++tickN % 6 === 0 && state.online) refreshMe();
  }
  chatTimer = setInterval(tickPull, 2500);
})();
