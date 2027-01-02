/* kjm 教程页媒体区：视频与动画穿插进正文 + 底部交互可视化网页（进章自动加载，切页卸载） */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var VG = 'https://visualgo.net/zh/';
  var WEB_PRESETS = [
    { name: 'VisuAlgo·排序', url: VG + 'sorting' },
    { name: 'VisuAlgo·链表', url: VG + 'list' },
    { name: 'VisuAlgo·二叉搜索树', url: VG + 'bst' },
    { name: 'VisuAlgo·堆', url: VG + 'heap' },
    { name: 'VisuAlgo·图', url: VG + 'graphds' },
    { name: 'VisuAlgo·最小生成树', url: VG + 'mst' },
    { name: 'VisuAlgo·最短路', url: VG + 'sssp' },
    { name: 'VisuAlgo·并查集', url: VG + 'graphds' },
    { name: 'Sort Visualizer·19种排序', url: 'https://www.sortvisualizer.com' },
    { name: 'Algorithm Visualizer·代码动画', url: 'https://algorithm-visualizer.org/' },
    { name: 'labuladong·算法可视化', url: 'https://labuladong.online/algo/' },
    { name: 'Python Tutor·单步执行', url: 'https://pythontutor.com/' },
    { name: 'Big-O 复杂度速查', url: 'https://www.bigocheatsheet.com/' },
    { name: 'VisuAlgo·中文首页', url: 'https://visualgo.net/zh' },
    { name: 'VisuAlgo·EN', url: 'https://visualgo.net/en' }
  ];
  var CHAPTER_WEB = {
    1: 'https://labuladong.online/algo/', 2: 'https://pythontutor.com/',
    3: 'https://pythontutor.com/', 4: 'https://pythontutor.com/',
    10: VG + 'list', 11: VG + 'list', 15: VG + 'sorting', 16: VG + 'list',
    17: VG + 'bst', 18: VG + 'heap', 19: 'https://www.sortvisualizer.com',
    20: VG + 'graphds', 22: 'https://www.sortvisualizer.com', 23: 'https://www.sortvisualizer.com',
    24: 'https://www.bigocheatsheet.com/', 25: 'https://www.bigocheatsheet.com/',
    26: 'https://www.bigocheatsheet.com/',
    27: 'https://labuladong.online/algo/', 28: 'https://labuladong.online/algo/',
    29: 'https://labuladong.online/algo/', 30: VG + 'bst',
    31: VG + 'graphds', 32: VG + 'graphds', 33: VG + 'graphds', 34: VG + 'graphds',
    35: VG + 'sssp', 36: VG + 'mst', 37: VG + 'graphds', 38: VG + 'graphds',
    39: VG + 'bst', 40: VG + 'bst', 41: VG + 'bst',
    42: 'https://www.bigocheatsheet.com/', 43: 'https://www.bigocheatsheet.com/',
    45: 'https://algorithm-visualizer.org/', 46: 'https://labuladong.online/algo/'
  };
  function safeWebUrl(s) {
    var v = String(s || '').trim();
    return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : '';
  }
  function playerUrl(bv) {
    if (/^BV[0-9A-Za-z]{10}$/.test(bv)) {
      return 'https://player.bilibili.com/player.html?bvid=' + encodeURIComponent(bv) +
        '&page=1&high_quality=1&danmaku=0&autoplay=0';
    }
    if (/^av\d{5,9}$/i.test(bv)) {
      return 'https://player.bilibili.com/player.html?aid=' + encodeURIComponent(bv.slice(2)) +
        '&page=1&high_quality=1&danmaku=0&autoplay=0';
    }
    return '';
  }

  /* ---------------- 动画实例（互不干扰，可同时播放多个） ---------------- */
  var instances = [];
  function stopAll() {
    for (var i = 0; i < instances.length; i++) {
      if (instances[i].timer) clearInterval(instances[i].timer);
    }
    instances = [];
  }
  function mountAnim(root, key) {
    var canvas = root.querySelector('canvas');
    var desc = root.querySelector('.anim-desc');
    var cnt = root.querySelector('.anim-counter');
    var playBtn = root.querySelector('.anim-play');
    if (!canvas || !window.KjmAnim) return null;
    var A = window.KjmAnim;
    var inst = { root: root, key: key, frames: A.frames(key), idx: 0, timer: null, playing: false,
      canvas: canvas, desc: desc, cnt: cnt, playBtn: playBtn };
    function paint() {
      var f = inst.frames[inst.idx];
      if (!f) return;
      var g = canvas.getContext('2d');
      g.fillStyle = '#0b1220'; g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = '#ffd166';
      g.font = '15px "Microsoft YaHei","Segoe UI",sans-serif';
      g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(f.title, 24, 26);
      try { f.draw(g); } catch (e) { g.fillStyle = '#f87171'; g.fillText('绘制出错: ' + e.message, 24, 200); }
      if (desc) desc.textContent = (inst.idx + 1) + ' / ' + inst.frames.length + '　' + (f.desc || '');
      if (cnt) cnt.textContent = (inst.idx + 1) + ' / ' + inst.frames.length;
    }
    function stop() {
      if (inst.timer) clearInterval(inst.timer);
      inst.timer = null; inst.playing = false;
      if (playBtn) playBtn.textContent = '播放';
    }
    function play(speed) {
      stop(); inst.playing = true;
      if (inst.idx >= inst.frames.length - 1) inst.idx = 0;
      if (playBtn) playBtn.textContent = '暂停';
      inst.timer = setInterval(function () {
        if (inst.idx >= inst.frames.length - 1) { stop(); return; }
        inst.idx++; paint();
      }, speed || 700);
    }
    inst.paint = paint; inst.stop = stop; inst.play = play;
    instances.push(inst);
    // tab 切换
    var tabs = root.querySelectorAll('[data-anim]');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () {
        stop();
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove('on');
        this.classList.add('on');
        inst.key = this.getAttribute('data-anim');
        inst.frames = A.frames(inst.key); inst.idx = 0; paint();
      };
    }
    var bPlay = root.querySelector('.anim-play');
    if (bPlay) bPlay.onclick = function () { if (inst.playing) stop(); else play(Number(root.querySelector('.anim-speed').value) || 700); };
    var bStep = root.querySelector('.anim-step');
    if (bStep) bStep.onclick = function () { stop(); if (inst.idx < inst.frames.length - 1) inst.idx++; paint(); };
    var bReset = root.querySelector('.anim-reset');
    if (bReset) bReset.onclick = function () { stop(); inst.idx = 0; paint(); };
    var sel = root.querySelector('.anim-speed');
    if (sel) sel.onchange = function () { if (inst.playing) play(Number(this.value) || 700); };
    paint();
    return inst;
  }

  /* ---------------- 正文分段 ---------------- */
  function splitSections(text) {
    var lines = String(text || '').split(/\r?\n/), secs = [], cur = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^【[^】]+】/.test(line)) {
        cur = { title: line, body: [] }; secs.push(cur);
      } else {
        if (!cur) { cur = { title: '', body: [] }; secs.push(cur); }
        cur.body.push(line);
      }
    }
    return secs;
  }

  function videoBlock(w, idx, bv, title, kw) {
    var src = playerUrl(bv);
    var key = 'kjmBv_' + w + '_' + idx;
    try { bv = localStorage.getItem(key) || bv; } catch (e) {}
    src = playerUrl(bv) || src;
    var searchUrl = 'https://search.bilibili.com/all?keyword=' + encodeURIComponent((kw || 'C++ 算法') + ' 讲解');
    return '<div class="inline-media im-video" data-vid="' + idx + '" data-w="' + w + '">' +
      '<div class="im-head"><b>▶ 视频讲解 ' + (idx === 0 ? '①' : '②') + '</b>' +
      '<span class="im-title">' + esc(title || '本章配套视频') + '</span>' +
      (bv ? '<a class="media-btn" href="https://www.bilibili.com/video/' + esc(bv) + '" target="_blank" rel="noopener">B 站打开</a>' : '') +
      '<a class="media-btn" href="' + esc(searchUrl) + '" target="_blank" rel="noopener">搜更多</a></div>' +
      '<div class="vid-wrap"><iframe data-src="' + esc(src) + '" src="' + esc(src) + '" scrolling="no" frameborder="0" allowfullscreen="true"></iframe></div>' +
      '<div class="im-bar"><input class="bv-input" placeholder="粘贴 BV 号或 av 号换源" value="' + esc(bv) + '">' +
      '<button class="media-btn primary bv-apply">换源播放</button></div></div>';
  }

  function animBlock(w, idx, anims) {
    var A = window.KjmAnim;
    return '<div class="inline-media im-anim" data-anim-idx="' + idx + '">' +
      '<div class="im-head"><b>▣ 动画演示 ' + (idx === 0 ? '①' : '②') + '</b>' +
      '<span class="anim-counter"></span></div>' +
      '<div class="anim-tabs">' + anims.map(function (k, i) {
        return '<button class="media-btn' + (i === 0 ? ' on' : '') + '" data-anim="' + esc(k) + '">' +
          esc(A ? A.label(k) : k) + '</button>';
      }).join('') + '</div>' +
      '<canvas width="900" height="380"></canvas>' +
      '<div class="anim-bar"><button class="media-btn primary anim-play">播放</button>' +
      '<button class="media-btn anim-step">单步</button>' +
      '<button class="media-btn anim-reset">重置</button>' +
      '<span class="media-sub">速度</span><select class="media-btn anim-speed" style="padding:4px 6px">' +
      '<option value="1200">慢</option><option value="700" selected>中</option><option value="300">快</option></select></div>' +
      '<div class="anim-desc"></div></div>';
  }

  /* ---------------- 底部拓展面板（交互可视化网页 + 大屏动画） ---------------- */
  function bottomPanel(w, chapter, root, anims) {
    var A = window.KjmAnim;
    var def = CHAPTER_WEB[w] || 'https://visualgo.net/zh';
    var webUrl = def;
    try { webUrl = safeWebUrl(localStorage.getItem('kjmWeb_' + w)) || def; } catch (e) {}
    root.innerHTML =
      '<div class="media-head"><span class="media-title">拓展工具 · 交互可视化网页</span>' +
      '<span class="media-sub">进章自动加载，切离教程页自动释放；打不开可用「新窗口打开」</span></div>' +
      '<div class="web-tabs">' + WEB_PRESETS.map(function (p) {
        return '<button class="media-btn' + (p.url === webUrl ? ' on' : '') + '" data-web="' + esc(p.url) + '">' + esc(p.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="web-wrap"><iframe id="webFrame" data-src="' + esc(webUrl) + '" src="' + esc(webUrl) +
      '" frameborder="0" allow="fullscreen" allowfullscreen="true" referrerpolicy="no-referrer"></iframe></div>' +
      '<div class="web-bar"><input id="webInput" placeholder="粘贴任意 http/https 网址" value="' + esc(webUrl) + '">' +
      '<button class="media-btn primary" id="btnWebApply">打开</button>' +
      '<a class="media-btn" id="webOpen" href="' + esc(webUrl) + '" target="_blank" rel="noopener">新窗口打开</a></div>';
    function applyWeb(url) {
      var u = safeWebUrl(url);
      if (!u) { root.querySelector('#webInput').value = ''; return; }
      var f = root.querySelector('#webFrame');
      f.setAttribute('data-src', u); f.setAttribute('src', u);
      root.querySelector('#webOpen').href = u;
      root.querySelector('#webInput').value = u;
      var bs = root.querySelectorAll('[data-web]');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', bs[i].getAttribute('data-web') === u);
      try { localStorage.setItem('kjmWeb_' + w, u); } catch (e) {}
    }
    var bs = root.querySelectorAll('[data-web]');
    for (var i = 0; i < bs.length; i++) bs[i].onclick = function () { applyWeb(this.getAttribute('data-web')); };
    root.querySelector('#btnWebApply').onclick = function () { applyWeb(root.querySelector('#webInput').value); };
  }

  /* ---------------- 主入口：正文穿插 + 底部拓展 ---------------- */
  function renderChapter(w, chapter, docView, docMedia) {
    stopAll();
    if (!docView) return;
    var A = window.KjmAnim;
    var anims = A ? A.list(w) : ['flow'];
    var video = (chapter && chapter.video) || {};
    var v1 = video.bv || '';
    var v2 = video.bv2 || v1;
    var t1 = video.title || ((chapter && chapter.name || '本章') + ' · 视频讲解');
    var t2 = video.title2 || ((chapter && chapter.name || '本章') + ' · 拓展讲解');
    var kw = video.kw || (chapter && chapter.name) || 'C++ 算法';
    var secs = splitSections(chapter ? chapter.text : '');
    var n = secs.length;
    // 按需穿插：按正文主题与视频/动画内容匹配位置，不套固定交替规则；
    // 练习、易错、总结、完整代码等段落不插入，避免打断做题和阅读。
    var ins = {}, used = {};
    var BAD_SEC = /练习|习题|动手|易错|总结|小结|答案|完整代码|参考代码|源码|课后|做一做|配套|考纲|训练/;
    var PROCESS_SEC = /过程|流程|步骤|推导|执行|图解|演示|模拟|变化|运行|内存|遍历|转移|状态|分析|手推|举例|示例|为什么|原理|思路|定义/;
    function tokens(s) {
      var out = {}, parts = String(s || '').toLowerCase().match(/[\u4e00-\u9fa5]{2,}|[a-z][a-z0-9_+#-]{1,}/g) || [];
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (/^[\u4e00-\u9fa5]+$/.test(p)) {
          for (var k = 0; k + 2 <= p.length; k++) out[p.slice(k, k + 2)] = 1;
          if (p.length >= 3) out[p] = 1;
        } else out[p] = 1;
      }
      return out;
    }
    function scoreSection(sec, terms, wantProcess) {
      var head = sec.title + '\n' + sec.body.slice(0, 6).join('\n');
      var tk = tokens(head), sc = 0;
      for (var t in terms) if (tk[t]) sc += 3;
      if (PROCESS_SEC.test(sec.title)) sc += wantProcess ? 4 : 1;
      if (BAD_SEC.test(sec.title)) return -999;
      if (/^【[^】]*(代码|程序|样例输出)/.test(sec.title)) return -999;
      if (!sec.body.length) sc -= 3;
      return sc;
    }
    function choosePos(terms, wantProcess, minIdx, need) {
      var best = -1, bestSc = -999;
      for (var i = 0; i < n; i++) {
        if (i < minIdx || used[i]) continue;
        var sc = scoreSection(secs[i], terms, wantProcess);
        if (sc > bestSc) { bestSc = sc; best = i; }
      }
      return { idx: best, score: bestSc, ok: best >= 0 && bestSc >= need };
    }
    var tV1 = tokens((chapter && chapter.name || '') + ' ' + (video.kw || '') + ' ' + (video.title || ''));
    var tV2 = tokens((video.title2 || '') + ' ' + (video.kw || ''));
    var tA1 = tokens((A ? A.label(anims[0]) : '') + ' ' + anims[0]);
    var tA2 = anims.length > 1 ? tokens((A ? A.label(anims[1]) : '') + ' ' + anims[1]) : null;
    var tA3 = anims.length > 2 ? tokens((A ? A.label(anims[2]) : '') + ' ' + anims[2]) : null;
    var rV1 = choosePos(tV1, false, 0, -999);
    if (rV1.ok) { ins[rV1.idx + 1] = 'v1'; used[rV1.idx] = true; }
    var rA1 = choosePos(tA1, true, rV1.ok ? rV1.idx + 1 : 0, -999);
    if (!rA1.ok && rV1.ok) rA1 = choosePos(tA1, true, 0, -999);
    if (rA1.ok) { ins[rA1.idx + 1] = 'a1'; used[rA1.idx] = true; }
    var rV2 = choosePos(tV2, false, rV1.ok ? rV1.idx + 1 : 0, 2);
    if (rV2.ok) { ins[rV2.idx + 1] = 'v2'; used[rV2.idx] = true; }
    if (tA2) {
      var rA2 = choosePos(tA2, true, rA1.ok ? rA1.idx + 1 : 0, 2);
      if (rA2.ok) { ins[rA2.idx + 1] = 'a2'; used[rA2.idx] = true; }
    }
    if (tA3) {
      var rA3 = choosePos(tA3, true, rA1.ok ? rA1.idx + 1 : 0, 3);
      if (rA3.ok) { ins[rA3.idx + 1] = 'a3'; used[rA3.idx] = true; }
    }
    var html = '';
    for (var i = 0; i < n; i++) {
      var s = secs[i];
      html += '<div class="doc-sec">' +
        (s.title ? '<h3 class="doc-sec-title">' + esc(s.title) + '</h3>' : '') +
        '<div class="doc-body">' + (window.KjmMarkdown
          ? window.KjmMarkdown.render(s.body.join('\n'))
          : esc(s.body.join('\n'))) + '</div></div>';
      var kind = ins[i + 1];
      if (kind === 'v1') html += videoBlock(w, 0, v1, t1, kw);
      else if (kind === 'v2') html += videoBlock(w, 1, v2, t2, kw);
      else if (kind === 'a1') html += animBlock(w, 0, anims);
      else if (kind === 'a2') html += animBlock(w, 1, anims.slice(1));
      else if (kind === 'a3') html += animBlock(w, 2, anims.slice(2));
    }
    docView.innerHTML = html;
    docView.classList.remove('hidden');

    // 绑定换源
    var vbs = docView.querySelectorAll('.im-video');
    for (var vi = 0; vi < vbs.length; vi++) {
      (function (box) {
        var idx = Number(box.getAttribute('data-vid'));
        var key = 'kjmBv_' + w + '_' + idx;
        box.querySelector('.bv-apply').onclick = function () {
          var v = (box.querySelector('.bv-input').value || '').trim();
          var m = v.match(/BV[0-9A-Za-z]{10}|av\d{5,9}/i);
          if (!m) { box.querySelector('.bv-input').value = ''; return; }
          var src = playerUrl(m[0]);
          var f = box.querySelector('iframe');
          f.setAttribute('data-src', src); f.setAttribute('src', src);
          box.querySelector('.bv-input').value = m[0];
          try { localStorage.setItem(key, m[0]); } catch (e) {}
        };
      })(vbs[vi]);
    }
    // 挂载每个动画实例
    var abs = docView.querySelectorAll('.im-anim');
    for (var ai = 0; ai < abs.length; ai++) {
      var k = abs[ai].querySelector('[data-anim]');
      mountAnim(abs[ai], k ? k.getAttribute('data-anim') : anims[0]);
    }
    if (docMedia) bottomPanel(w, chapter, docMedia, anims);
  }

  /* ---------------- 切页释放 / 回页恢复 ---------------- */
  function pause() {
    stopAll();
    var fs = document.querySelectorAll('#docView iframe, #docMedia iframe');
    for (var i = 0; i < fs.length; i++) {
      var src = fs[i].getAttribute('data-src');
      if (src) { fs[i].setAttribute('data-src', src); fs[i].setAttribute('src', 'about:blank'); }
    }
  }
  function activate() {
    var fs = document.querySelectorAll('#docView iframe, #docMedia iframe');
    for (var i = 0; i < fs.length; i++) {
      var src = fs[i].getAttribute('data-src');
      if (src && (!fs[i].getAttribute('src') || fs[i].getAttribute('src') === 'about:blank')) {
        fs[i].setAttribute('src', src);
      }
    }
  }

  window.KjmMedia = {
    renderChapter: renderChapter, render: renderChapter,
    pause: pause, activate: activate, stop: stopAll
  };
})();
