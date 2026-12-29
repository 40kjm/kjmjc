/* kjm 教程页媒体区：B 站视频播放器 + 算法动画演示 + 内嵌交互网页（Visualgo 等） */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var ANIM_LABELS = {
    knap01: '01背包·倒序', knapFull: '完全背包·正序', knapBinary: '多重背包·二进制拆分',
    knapMono: '多重背包·单调队列', lis: 'LIS·二分维护', dijkstra: 'Dijkstra·松弛',
    bfs: 'BFS·分层扩散', seg: '线段树·懒标记'
  };
  var CHAPTER_ANIMS = {
    27: ['knap01'], 28: ['knap01', 'knapFull', 'knapBinary', 'knapMono'],
    29: ['lis'], 30: ['knap01'], 31: ['bfs'], 32: ['bfs'], 33: ['bfs'],
    34: ['bfs'], 35: ['dijkstra'], 36: ['dijkstra'], 37: ['bfs'], 38: ['seg'],
    39: ['seg'], 40: ['seg'], 41: ['seg'], 42: ['knap01'], 43: ['knap01'],
    44: ['knap01'], 45: ['lis'], 46: ['knap01']
  };
  // 每章推荐的内嵌交互可视化网页（均已实测无 X-Frame-Options / frame-ancestors 限制）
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

  /* ---------------- Canvas 绘图小工具 ---------------- */
  var C = {
    bg: '#0b1220', panel: '#142036', line: '#2a3b57', text: '#d9e3f2',
    dim: '#8296b4', accent: '#5aa9ff', gold: '#ffd166', green: '#4ade80', red: '#f87171'
  };
  function rect(g, x, y, w, h, fill, stroke, r) {
    g.beginPath();
    if (r) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.3; g.stroke(); }
  }
  function txt(g, s, x, y, color, size, align) {
    g.fillStyle = color || C.text;
    g.font = (size || 13) + 'px "Microsoft YaHei","Segoe UI",sans-serif';
    g.textAlign = align || 'left';
    g.textBaseline = 'middle';
    g.fillText(String(s), x, y);
  }
  function arrow(g, x1, y1, x2, y2, color) {
    g.strokeStyle = color || C.accent; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    var a = Math.atan2(y2 - y1, x2 - x1);
    g.beginPath(); g.moveTo(x2, y2);
    g.lineTo(x2 - 7 * Math.cos(a - 0.5), y2 - 7 * Math.sin(a - 0.5));
    g.lineTo(x2 - 7 * Math.cos(a + 0.5), y2 - 7 * Math.sin(a + 0.5));
    g.closePath(); g.fillStyle = color || C.accent; g.fill();
  }
  // 画一维 dp 数组条
  function drawDp(g, dp, hi, dep, y, label) {
    var n = dp.length, x0 = 28, cell = Math.min(58, (860 - x0) / n);
    txt(g, label || 'dp[j] 容量 j 的最大价值', x0, y - 18, C.accent, 13);
    var maxV = 1;
    for (var i = 0; i < n; i++) if (dp[i] > maxV) maxV = dp[i];
    for (var j = 0; j < n; j++) {
      var x = x0 + j * cell;
      var isHi = (j === hi), isDep = (j === dep);
      var col = isHi ? C.gold : (isDep ? C.green : (dp[j] > 0 ? '#1e3a5f' : '#131d2e'));
      rect(g, x + 1, y, cell - 3, 46, col, isHi ? C.gold : C.line, 5);
      var bh = Math.max(3, Math.round(dp[j] / maxV * 34));
      rect(g, x + 4, y + 42 - bh, cell - 9, bh, isHi ? '#ffd16699' : '#5aa9ff88');
      txt(g, String(dp[j]), x + cell / 2, y + 23, isHi ? '#0b1220' : C.text, 13, 'center');
      txt(g, String(j), x + cell / 2, y + 60, C.dim, 11, 'center');
    }
  }

  /* ---------------- 帧生成器：每个返回 [{title, desc, draw}] ---------------- */
  function framesKnap01(full) {
    var w = [2, 3, 4, 5], v = [3, 4, 5, 6], V = 10;
    var dp = [], old = dp.slice(), frames = [];
    for (var j = 0; j <= V; j++) dp[j] = 0;
    frames.push({ title: '初始状态', desc: 'V=10，dp[0..10] 全为 0：什么都没选时任何容量的价值都是 0。',
      draw: function (g) { drawDp(g, dp, -1, -1, 150, '初始 dp（容量 0..10）'); } });
    for (var i = 0; i < w.length; i++) {
      old = dp.slice();
      for (var k = full ? w[i] : V; full ? k <= V : k >= w[i]; k += (full ? 1 : -1)) {
        var before = dp[k], dep = old[k - w[i]], cand = dep + v[i];
        var take = cand > before;
        if (take) dp[k] = cand;
        (function (ii, kk, b, d, c, tk, snap) {
          frames.push({
            title: '第 ' + (ii + 1) + ' 件物品 w=' + w[ii] + ', v=' + v[ii] + '　容量 j=' + kk,
            desc: (full ? '完全背包正序：' : '01背包倒序：') +
              'dp[' + kk + '] = max(旧dp[' + kk + ']=' + b + ', dp[' + (kk - w[ii]) + ']=' + d + ' + ' + v[ii] + ') = ' +
              Math.max(b, c) + (tk ? '  ← 选第 ' + (ii + 1) + ' 件' : '  ← 不选') +
              (full ? '。正序时 dp[' + (kk - w[ii]) + '] 已含本物品，故可重复选。'
                    : '。倒序时 dp[' + (kk - w[ii]) + '] 还是上一轮的值，保证只选一次。'),
            draw: function (g) {
              drawDp(g, snap, kk, kk - w[ii], 150, '处理第 ' + (ii + 1) + ' 件 · ' + (full ? '正序 ↑' : '倒序 ↓'));
              txt(g, 'max(' + b + ', ' + d + ' + ' + v[ii] + ') = ' + Math.max(b, c), 28, 285, tk ? C.green : C.dim, 14);
              txt(g, full ? '↑ j 递增' : '↓ j 递减', 780, 285, C.gold, 14);
            }
          });
        })(i, k, before, dep, cand, take, dp.slice());
      }
    }
    frames.push({ title: '完成 · 答案 = ' + dp[V],
      desc: '最终 dp[10] = ' + dp[V] + '。对比上面两种顺序：01 背包倒序，完全背包正序，顺序反了结果就完全不同。',
      draw: function (g) { drawDp(g, dp, V, -1, 150, '最终结果'); } });
    return frames;
  }

  function framesKnapBinary() {
    var w = 2, v = 3, k0 = 13, V = 12, dp = [], frames = [];
    for (var j = 0; j <= V; j++) dp[j] = 0;
    var packs = [], k = k0, c = 1;
    while (k > 0) { var take = Math.min(c, k); packs.push(take); k -= take; c <<= 1; }
    frames.push({ title: '把 13 件拆成 01 包',
      desc: '1 + 2 + 4 + 6 = 13。1,2,4 可组合出 0..7，加上 6 可覆盖 0..13，无缺口。每个包当作一件 01 物品（体积 take×w，价值 take×v）。',
      draw: function (g) {
        txt(g, 'k = 13  →  二进制拆分', 28, 60, C.accent, 16);
        for (var i = 0; i < packs.length; i++) {
          var x = 28 + i * 205;
          rect(g, x, 95, 185, 70, '#1e3a5f', C.accent, 8);
          txt(g, '第 ' + (i + 1) + ' 包：' + packs[i] + ' 件', x + 92, 120, C.gold, 14, 'center');
          txt(g, 'w=' + packs[i] * w + '，v=' + packs[i] * v, x + 92, 145, C.text, 13, 'center');
        }
        drawDp(g, dp, -1, -1, 210, '初始 dp');
      } });
    for (var i = 0; i < packs.length; i++) {
      var pw = packs[i] * w, pv = packs[i] * v, old = dp.slice();
      for (var j = V; j >= pw; j--) {
        var cand = old[j - pw] + pv;
        if (cand > dp[j]) dp[j] = cand;
        (function (ii, jj, pvv, snap, pww) {
          frames.push({
            title: '01 处理第 ' + (ii + 1) + ' 包（' + packs[ii] + ' 件，体积 ' + pww + '，价值 ' + pvv + '）· j=' + jj,
            desc: '倒序更新：dp[' + jj + '] = max(' + snap[jj] + ', dp[' + (jj - pww) + '] + ' + pvv + ')。每包只当一件 01 物品，整体复杂度 O(V·log k)。',
            draw: function (g) { drawDp(g, snap, jj, jj - pww, 160, '二进制拆分 · 第 ' + (ii + 1) + ' 包'); }
          });
        })(i, j, pv, dp.slice(), pw);
      }
    }
    frames.push({ title: '完成 · dp[12] = ' + dp[V],
      desc: '全部 4 个包处理完，dp[12] = ' + dp[V] + '。若 k 更大（如 1e5）且 V 达 5e4，就要用下一项「单调队列优化」做到 O(nV)。',
      draw: function (g) { drawDp(g, dp, V, -1, 160, '最终结果'); } });
    return frames;
  }

  function framesKnapMono() {
    var w = 2, v = 3, k = 5, V = 10, old = [], dp = [], frames = [];
    for (var j = 0; j <= V; j++) old[j] = j <= 8 ? 0 : -100000;
    for (var j = 0; j <= V; j++) dp[j] = old[j];
    var q = [], val = [];
    for (var qi = 0; qi <= V / w; qi++) {
      var s = qi, base = old[s * w] - s * v;
      while (q.length && val[val.length - 1] <= base) { q.pop(); val.pop(); }
      q.push(s); val.push(base);
      while (q.length && q[0] < qi - k) { q.shift(); val.shift(); }
      var res = qi * v + val[0];
      dp[qi * w] = res;
      (function (qq, ss, bb, qs, vs, rr, snap) {
        frames.push({
          title: '余数 r=0，q=' + qq + '（容量 j=' + (qq * w) + '）',
          desc: '候选 s=' + ss + ' 入队：val = old[' + (ss * w) + '] - ' + ss + '×' + v + ' = ' + bb +
            '；弹掉队头过期 s < q-k 的项；队头 s=' + qs[0] + ' 给出最大值，dp[' + (qq * w) + '] = ' + qq + '×' + v + ' + ' + vs[0] + ' = ' + rr + '。',
          draw: function (g) {
            txt(g, '单调递减队列（存 s 与 old[r+s·w] - s·v）', 28, 55, C.accent, 14);
            for (var t = 0; t < qs.length; t++) {
              var x = 28 + t * 120;
              rect(g, x, 75, 108, 56, t === 0 ? '#3b5b2a' : '#1e3a5f', t === 0 ? C.green : C.line, 6);
              txt(g, 's=' + qs[t], x + 54, 95, C.text, 13, 'center');
              txt(g, 'val=' + vs[t], x + 54, 116, t === 0 ? C.green : C.dim, 12, 'center');
            }
            if (qs.length) txt(g, '队头 = 窗口最大值', 28 + qs.length * 120 + 12, 103, C.gold, 12);
            drawDp(g, snap, qq * w, -1, 185, 'dp[j]（按余数 r=0 分组递推）');
          }
        });
      })(qi, s, base, q.slice(), val.slice(), res, dp.slice());
    }
    frames.push({ title: '完成 · O(nV) 处理后 dp[10] = ' + dp[V],
      desc: '每个 (r, q) 至多入队出队一次，每个余数 r 独立扫一遍，总时间 O(V)；n 种物品即 O(nV)。记住最后要加 q×v。',
      draw: function (g) { drawDp(g, dp, V, -1, 160, '单调队列最终结果'); } });
    return frames;
  }

  function framesLis() {
    var a = [4, 2, 5, 3, 7, 6, 8], d = [], frames = [];
    frames.push({ title: 'LIS 贪心 + 二分：初始 d 为空',
      desc: 'd[len] 表示长度为 len 的上升子序列的「最小结尾值」。结尾越小，越容易接上后面的数。',
      draw: function (g) { drawDp(g, [0], -1, -1, 150, '等待插入第一个数'); } });
    for (var i = 0; i < a.length; i++) {
      var x = a[i], pos = 0;
      while (pos < d.length && d[pos] < x) pos++;
      if (pos === d.length) d.push(x); else d[pos] = x;
      (function (ii, xx, pp, snap) {
        frames.push({
          title: 'a[' + (ii + 1) + '] = ' + xx + ' → 替换 d[' + pp + ']',
          desc: 'lower_bound 找第一个 ≥ ' + xx + ' 的位置 pos=' + pp + '，用 ' + xx + ' 替换。当前 d = [' + snap.join(', ') + ']，LIS 长度 = ' + snap.length + '。严格上升用 lower_bound，不下降用 upper_bound。',
          draw: function (g) {
            txt(g, '序列 a = [4, 2, 5, 3, 7, 6, 8]', 28, 55, C.dim, 13);
            for (var k = 0; k < 7; k++) {
              var x0 = 28 + k * 110;
              rect(g, x0, 75, 96, 44, k === ii ? C.gold : '#1e3a5f', k === ii ? C.gold : C.line, 6);
              txt(g, String([4,2,5,3,7,6,8][k]), x0 + 48, 97, k === ii ? '#0b1220' : C.text, 16, 'center');
            }
            txt(g, 'd（长度 i 的最小结尾）', 28, 165, C.accent, 13);
            for (var t = 0; t < snap.length; t++) {
              var x1 = 28 + t * 110;
              rect(g, x1, 185, 96, 50, t === pp ? C.green : '#162844', t === pp ? C.green : C.line, 6);
              txt(g, 'len ' + (t + 1), x1 + 48, 200, t === pp ? '#0b1220' : C.dim, 11, 'center');
              txt(g, String(snap[t]), x1 + 48, 220, t === pp ? '#0b1220' : C.text, 15, 'center');
            }
            arrow(g, 28 + ii * 110 + 48, 120, 28 + pp * 110 + 48, 182, C.gold);
          }
        });
      })(i, x, pos, d.slice());
    }
    frames.push({ title: '答案 = ' + d.length,
      desc: 'd 的长度即 LIS 长度 = ' + d.length + '。注意 d 中元素不是某一条真实 LIS，只有长度是答案；要输出方案需记录前驱 pre[]。',
      draw: function (g) { txt(g, 'LIS 长度 = ' + d.length, 40, 140, C.gold, 28); } });
    return frames;
  }

  function framesDijkstra() {
    var g0 = [[0,2,0,0,0],[2,0,1,4,0],[0,1,0,1,5],[0,4,1,0,2],[0,0,5,2,0]];
    var dist = [0, 1e9, 1e9, 1e9, 1e9], vis = [false,false,false,false,false], frames = [];
    var pos = [[110,170],[310,90],[310,250],[530,170],[750,170]];
    function drawGraph(g, u, edge, curDist, curVis) {
      for (var i = 0; i < 5; i++) for (var j = i + 1; j < 5; j++) {
        if (!g0[i][j]) continue;
        var on = edge && ((edge[0] === i && edge[1] === j) || (edge[0] === j && edge[1] === i));
        g.strokeStyle = on ? C.gold : C.line; g.lineWidth = on ? 3 : 1.5;
        g.beginPath(); g.moveTo(pos[i][0], pos[i][1]); g.lineTo(pos[j][0], pos[j][1]); g.stroke();
        txt(g, String(g0[i][j]), (pos[i][0] + pos[j][0]) / 2, (pos[i][1] + pos[j][1]) / 2 - 10, on ? C.gold : C.dim, 12, 'center');
      }
      for (var k = 0; k < 5; k++) {
        rect(g, pos[k][0] - 24, pos[k][1] - 24, 48, 48,
          k === u ? C.gold : (curVis[k] ? '#1e3a5f' : '#162844'),
          k === u ? C.gold : (curVis[k] ? C.green : C.line), 24);
        txt(g, String(k + 1), pos[k][0], pos[k][1] - 5, k === u ? '#0b1220' : C.text, 14, 'center');
        txt(g, curDist[k] >= 1e9 ? '∞' : String(curDist[k]), pos[k][0], pos[k][1] + 12,
          k === u ? '#0b1220' : C.green, 11, 'center');
      }
      txt(g, 'dist[1..5] = [' + curDist.map(function (x) { return x >= 1e9 ? '∞' : x; }).join(', ') + ']', 28, 320, C.accent, 13);
    }
    frames.push({ title: 'Dijkstra：从 1 号点出发', desc: 'dist[1]=0，其余 ∞。每轮从未确定点中取 dist 最小者，确定后松弛它的出边（边权非负）。',
      draw: function (g) { drawGraph(g, 0, null, dist, vis); } });
    for (var step = 0; step < 5; step++) {
      var u = -1;
      for (var i = 0; i < 5; i++) if (!vis[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] >= 1e9) break;
      vis[u] = true;
      var relax = [];
      for (var v = 0; v < 5; v++) {
        if (!g0[u][v] || vis[v]) continue;
        var nd = dist[u] + g0[u][v];
        if (nd < dist[v]) { dist[v] = nd; relax.push([u, v, nd]); }
      }
      (function (uu, rl, snapD, snapV) {
        frames.push({
          title: '确定 ' + (uu + 1) + ' 号点（dist=' + snapD[uu] + '），松弛出边',
          desc: rl.length ? ('更新 ' + rl.map(function (r) { return 'dist[' + (r[1] + 1) + ']=' + r[2]; }).join('，') + '。因为边权非负，dist 最小的未确定点不可能再被绕路变短。')
                          : '没有可松弛的边。堆优化 Dijkstra 用 priority_queue 取最小 dist，复杂度 O((n+m)log n)。',
          draw: function (g) { drawGraph(g, uu, rl.length ? [rl[0][0], rl[0][1]] : null, snapD, snapV);
            txt(g, rl.length ? '松弛：' + rl.map(function (r) { return (r[0] + 1) + '→' + (r[1] + 1) + ' = ' + r[2]; }).join('  ') : '无松弛',
              28, 345, C.gold, 13); }
        });
      })(u, relax, dist.slice(), vis.slice());
    }
    return frames;
  }

  function framesBfs() {
    var grid = [
      'S..#..', '.#..#.', '...#..', '.#.#..', '..#..T'
    ], H = grid.length, W = grid[0].length;
    var dist = [], q = [], frames = [];
    for (var r = 0; r < H; r++) { dist[r] = []; for (var c = 0; c < W; c++) dist[r][c] = -1; }
    dist[0][0] = 0; q.push([0, 0]);
    function drawGrid(g, snap, cur, qa) {
      var cell = 52, x0 = 40, y0 = 50;
      for (var r = 0; r < H; r++) for (var c = 0; c < W; c++) {
        var x = x0 + c * cell, y = y0 + r * cell, ch = grid[r][c];
        var fill = ch === '#' ? '#3a2230' : (snap[r][c] >= 0 ? '#1e3a5f' : '#131d2e');
        if (cur && cur[0] === r && cur[1] === c) fill = C.gold;
        rect(g, x, y, cell - 4, cell - 4, fill, C.line, 5);
        var label = ch === '#' ? '█' : (ch === 'S' ? '起' : (ch === 'T' ? '终' : (snap[r][c] >= 0 ? String(snap[r][c]) : '')));
        txt(g, label, x + (cell - 4) / 2, y + (cell - 4) / 2, ch === '#' ? C.red : (cur && cur[0] === r && cur[1] === c ? '#0b1220' : C.text), 14, 'center');
      }
      txt(g, '队列（待扩展）: ' + qa.map(function (p) { return '(' + p[0] + ',' + p[1] + ')'; }).join(' '), 40, 330, C.accent, 12);
    }
    frames.push({ title: 'BFS：起点 (0,0) 入队，dist=0', desc: '队列保证按距离由近到远扩展；第一次到达终点时的步数就是最短步数。',
      draw: function (g) { drawGrid(g, dist, [0, 0], q); } });
    var dx = [1, -1, 0, 0], dy = [0, 0, 1, -1], guard = 0;
    while (q.length && guard++ < 60) {
      var cur = q.shift();
      var added = [];
      for (var d = 0; d < 4; d++) {
        var nr = cur[0] + dx[d], nc = cur[1] + dy[d];
        if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue;
        if (grid[nr][nc] === '#' || dist[nr][nc] !== -1) continue;
        dist[nr][nc] = dist[cur[0]][cur[1]] + 1;
        q.push([nr, nc]); added.push([nr, nc]);
      }
      (function (cc, ad, snap, qa) {
        frames.push({
          title: '扩展 (' + cc[0] + ',' + cc[1] + ')，距离 ' + snap[cc[0]][cc[1]],
          desc: ad.length ? ('四方向可走的新点入队：' + ad.map(function (p) { return '(' + p[0] + ',' + p[1] + ')=' + snap[p[0]][p[1]]; }).join('，') + '。入队时就写入 dist，避免重复入队。')
                          : '四周无新点，继续出队下一个。',
          draw: function (g) { drawGrid(g, snap, cc, qa); }
        });
      })(cur, added, dist.map(function (row) { return row.slice(); }), q.slice());
    }
    frames.push({ title: '答案：最短步数 = ' + dist[H - 1][W - 1],
      desc: 'BFS 第一次到达终点即最短（边权相等）。若要输出路径，另记 pre[nx][ny]=(x,y)，从终点倒推。',
      draw: function (g) { drawGrid(g, dist, [H - 1, W - 1], []); } });
    return frames;
  }

  function framesSeg() {
    var a = [1, 2, 3, 4, 5, 6, 7, 8], sum = [], lz = [], frames = [];
    for (var i = 0; i < 36; i++) { sum[i] = 0; lz[i] = 0; }
    function build(p, l, r) {
      if (l === r) { sum[p] = a[l]; return; }
      var m = (l + r) >> 1;
      build(p * 2, l, m); build(p * 2 + 1, m + 1, r);
      sum[p] = sum[p * 2] + sum[p * 2 + 1];
    }
    build(1, 0, 7);
    function drawTree(g, hi, snapSum, snapLz) {
      var coords = [[0,0]];
      function layout(p, l, r, dep, idx) {
        var x = 450 / Math.pow(2, dep) * (idx + 0.5) + 20, y = 60 + dep * 65;
        coords[p] = [x, y];
        if (l === r) return;
        var m = (l + r) >> 1;
        layout(p * 2, l, m, dep + 1, idx * 2);
        layout(p * 2 + 1, m + 1, r, dep + 1, idx * 2 + 1);
      }
      layout(1, 0, 7, 0, 0);
      for (var p = 1; p <= 15; p++) {
        if (p * 2 <= 15) {
          g.strokeStyle = C.line; g.lineWidth = 1.4;
          g.beginPath(); g.moveTo(coords[p][0], coords[p][1]); g.lineTo(coords[p * 2][0], coords[p * 2][1]);
          g.moveTo(coords[p][0], coords[p][1]); g.lineTo(coords[p * 2 + 1][0], coords[p * 2 + 1][1]); g.stroke();
        }
      }
      for (var q = 1; q <= 15; q++) {
        var x = coords[q][0], y = coords[q][1];
        rect(g, x - 40, y - 20, 80, 40, q === hi ? C.gold : '#1e3a5f', q === hi ? C.gold : C.line, 6);
        txt(g, 'sum=' + snapSum[q], x, y - 5, q === hi ? '#0b1220' : C.text, 11, 'center');
        txt(g, 'lz=' + snapLz[q], x, y + 10, q === hi ? '#0b1220' : (snapLz[q] ? C.green : C.dim), 10, 'center');
      }
      txt(g, '原数组 a = [' + a.join(', ') + ']　目标：区间 [2,6] 全部 +3', 28, 320, C.accent, 13);
    }
    frames.push({ title: '线段树建树完成', desc: '节点 p 维护一段区间的 sum，数组开 4n。区间 [2,6] 加 3，不逐点修改，用懒标记记账。',
      draw: function (g) { drawTree(g, -1, sum, lz); } });
    function apply(p, l, r, k) { sum[p] += k * (r - l + 1); lz[p] += k; }
    function pushdown(p, l, r) {
      if (!lz[p] || l === r) return;
      var m = (l + r) >> 1;
      apply(p * 2, l, m, lz[p]); apply(p * 2 + 1, m + 1, r, lz[p]); lz[p] = 0;
    }
    function add(p, l, r, L, R, k) {
      if (L <= l && r <= R) {
        apply(p, l, r, k);
        frames.push({ title: '整段覆盖 [' + l + ',' + r + ']，打上懒标记 lz+=' + k,
          desc: '当前节点完全落在修改区间内：sum += k*(r-l+1)，lz += k，不往下递归。这就是「懒」。',
          draw: function (g) { drawTree(g, p, sum, lz); } });
        return;
      }
      pushdown(p, l, r);
      if (p * 2 <= 15) {
        frames.push({ title: '下传 pushdown 到节点 ' + p,
          desc: '要进入子节点，先把父节点的 lz 应用到左右儿子并清空父节点 lz，保证子区间 sum 是最新的。',
          draw: function (g) { drawTree(g, p, sum, lz); } });
      }
      var m = (l + r) >> 1;
      if (L <= m) add(p * 2, l, m, L, R, k);
      if (R > m) add(p * 2 + 1, m + 1, r, L, R, k);
      sum[p] = sum[p * 2] + sum[p * 2 + 1];
      frames.push({ title: '回溯 pushup 节点 ' + p + '，sum=' + sum[p],
        desc: '子树修改完成后，向上重新合并 sum[p] = sum[左] + sum[右]。查询时也必须 pushdown。',
        draw: function (g) { drawTree(g, p, sum, lz); } });
    }
    add(1, 0, 7, 2, 6, 3);
    frames.push({ title: '完成 · 全区间和 = ' + sum[1],
      desc: '区间 [2,6] 加 3 后总和 = ' + sum[1] + '。常见错：查询时忘记 pushdown、pushup 漏写、数组开小。',
      draw: function (g) { drawTree(g, 1, sum, lz); } });
    return frames;
  }

  var BUILDERS = {
    knap01: function () { return framesKnap01(false); },
    knapFull: function () { return framesKnap01(true); },
    knapBinary: framesKnapBinary,
    knapMono: framesKnapMono,
    lis: framesLis,
    dijkstra: framesDijkstra,
    bfs: framesBfs,
    seg: framesSeg
  };

  /* ---------------- 播放器渲染 ---------------- */
  var timer = null, curFrames = [], curIdx = 0, playing = false, curCanvas = null, curDesc = null;

  function stopAnim() {
    if (timer) { clearInterval(timer); timer = null; }
    playing = false;
  }
  function paintFrame() {
    if (!curCanvas || !curFrames.length) return;
    var f = curFrames[curIdx];
    var g = curCanvas.getContext('2d');
    g.fillStyle = C.bg; g.fillRect(0, 0, curCanvas.width, curCanvas.height);
    txt(g, f.title, 24, 26, C.gold, 15);
    try { f.draw(g); } catch (e) { txt(g, '绘制出错: ' + e.message, 24, 200, C.red, 13); }
    if (curDesc) curDesc.textContent = (curIdx + 1) + ' / ' + curFrames.length + '　' + f.desc;
    var cnt = document.getElementById('animCounter');
    if (cnt) cnt.textContent = (curIdx + 1) + ' / ' + curFrames.length;
  }
  function loadAnim(key, root) {
    stopAnim();
    curFrames = (BUILDERS[key] || BUILDERS.knap01)();
    curIdx = 0;
    curCanvas = root.querySelector('#animCanvas');
    curDesc = root.querySelector('#animDesc');
    paintFrame();
  }
  function startTimer(speed) {
    stopAnim(); playing = true;
    var btn = document.getElementById('animPlay');
    if (btn) btn.textContent = '暂停';
    timer = setInterval(function () {
      if (curIdx >= curFrames.length - 1) { stopAnim(); if (btn) btn.textContent = '播放'; return; }
      curIdx++; paintFrame();
    }, speed || 700);
  }

  /* ---- iframe 懒加载：B 站播放器与 Visualgo 都是重型外部页面，
         启动时绝不内联加载，只有用户主动点击或开启自动加载且停留在教程页时才创建 iframe。
         切离教程页立刻卸载，释放外部页面的 JS/内存，避免越用越卡。 ---- */
  var lazyRoot = null;
  function autoMediaOn() {
    try { return localStorage.getItem('kjmMediaAuto') === '1'; } catch (e) { return false; }
  }
  function lazyCover(kind, label) {
    return '<div class="media-lazy" data-lazy-cover="' + kind + '">' +
      '<button class="media-btn primary" data-load="' + kind + '">' + label + '</button>' +
      '<span class="media-sub">外部网页较重，按需加载以免拖慢启动；可在下方「自动加载」开启</span>' +
      '</div>';
  }
  function loadLazy(root, kind) {
    if (!root) return;
    var box = root.querySelector('[data-lazy="' + kind + '"]');
    if (!box) return;
    var f = box.querySelector('iframe');
    if (!f) return;
    var src = f.getAttribute('data-src');
    if (src && f.getAttribute('src') !== src) f.setAttribute('src', src);
    box.classList.add('loaded');
    var cv = box.querySelector('[data-lazy-cover]');
    if (cv) cv.classList.add('hidden');
  }
  function unloadLazy(root) {
    if (!root) return;
    var fs = root.querySelectorAll('[data-lazy] iframe');
    for (var i = 0; i < fs.length; i++) {
      if (fs[i].getAttribute('src') && fs[i].getAttribute('src') !== 'about:blank') {
        fs[i].setAttribute('src', 'about:blank');
      }
      var box = fs[i].parentNode;
      box.classList.remove('loaded');
      var cv = box.querySelector('[data-lazy-cover]');
      if (cv) cv.classList.remove('hidden');
    }
  }
  function activate() {
    if (!lazyRoot || !autoMediaOn()) return;
    loadLazy(lazyRoot, 'vid');
    loadLazy(lazyRoot, 'web');
  }
  function pause() {
    stopAnim();
    unloadLazy(lazyRoot);
  }

  function render(w, chapter, root) {
    stopAnim();
    if (!root) return;
    lazyRoot = root;
    var video = chapter && chapter.video ? chapter.video : {};
    var bv = video.bv || '';
    try { bv = localStorage.getItem('kjmBv_' + w) || bv; } catch (e) {}
    var kw = video.kw || (chapter ? chapter.name : '算法');
    var title = video.title || (chapter ? chapter.name : '');
    var anims = CHAPTER_ANIMS[w] || ['knap01'];
    var playerSrc = '';
    if (/^BV[0-9A-Za-z]{10}$/.test(bv)) {
      playerSrc = 'https://player.bilibili.com/player.html?bvid=' + encodeURIComponent(bv) + '&page=1&high_quality=1&danmaku=0&autoplay=0';
    } else if (/^av\d{5,9}$/i.test(bv)) {
      playerSrc = 'https://player.bilibili.com/player.html?aid=' + encodeURIComponent(bv.slice(2)) + '&page=1&high_quality=1&danmaku=0&autoplay=0';
    }
    var searchUrl = 'https://search.bilibili.com/all?keyword=' + encodeURIComponent(kw + ' C++ 讲解');
    var webDef = CHAPTER_WEB[w] || 'https://visualgo.net/zh';
    var webUrl = webDef;
    try { webUrl = safeWebUrl(localStorage.getItem('kjmWeb_' + w)) || webDef; } catch (e) {}
    var html = '<div class="media-head"><span class="media-title">视频讲解 · 动画演示 · 交互网页</span>' +
      '<span class="media-sub">B 站视频可换源；动画可播放 / 单步 / 调速；网页可内嵌 Visualgo 等可视化站点</span></div>' +
      '<div class="media-grid">' +
      '<div class="media-col"><div class="media-box">' +
      '<div class="media-head" style="margin-bottom:6px"><span class="media-title" style="font-size:13px">▶ 视频（B 站）</span>' +
      '<span class="media-sub">' + esc(title) + '</span></div>' +
      (playerSrc
        ? '<div class="vid-wrap" data-lazy="vid">' + lazyCover('vid', '▶ 点击加载本章视频') +
          '<iframe data-src="' + esc(playerSrc) + '" scrolling="no" frameborder="0" allowfullscreen="true"></iframe></div>'
        : '<div class="vid-wrap" style="display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;padding:16px;text-align:center">' +
          '<div style="color:#8296b4;font-size:13px">本章暂未预置视频，点下方按钮直达 B 站搜索，或粘贴 BV 号内嵌播放</div>' +
          '<a class="media-btn primary" href="' + esc(searchUrl) + '" target="_blank" rel="noopener">去 B 站搜「' + esc(kw) + '」</a></div>') +
      '<div class="vid-bar">' +
      '<input id="bvInput" placeholder="粘贴 BV 号或 av 号，例如 BV1cg411g7Y6" value="' + esc(bv) + '">' +
      '<button class="media-btn primary" id="btnBvApply">播放</button>' +
      (bv ? '<a class="media-btn" href="https://www.bilibili.com/video/' + esc(bv) + '" target="_blank" rel="noopener">B 站打开</a>' : '') +
      '<a class="media-btn" href="' + esc(searchUrl) + '" target="_blank" rel="noopener">搜更多</a>' +
      '</div></div></div>' +
      '<div class="media-col"><div class="media-box">' +
      '<div class="media-head" style="margin-bottom:6px"><span class="media-title" style="font-size:13px">▣ 动画演示</span>' +
      '<span class="media-sub" id="animCounter"></span></div>' +
      '<div class="anim-tabs">' + anims.map(function (k, i) {
        return '<button class="media-btn' + (i === 0 ? ' on' : '') + '" data-anim="' + k + '">' +
          esc(ANIM_LABELS[k] || k) + '</button>';
      }).join('') + '</div>' +
      '<canvas id="animCanvas" class="anim-canvas" width="900" height="380"></canvas>' +
      '<div class="anim-bar">' +
      '<button class="media-btn primary" id="animPlay">播放</button>' +
      '<button class="media-btn" id="animStep">单步</button>' +
      '<button class="media-btn" id="animReset">重置</button>' +
      '<span class="media-sub">速度</span>' +
      '<select id="animSpeed" class="media-btn" style="padding:4px 6px">' +
      '<option value="1200">慢</option><option value="700" selected>中</option><option value="300">快</option></select>' +
      '</div><div class="anim-desc" id="animDesc"></div>' +
      '</div></div></div>' +
      '<div class="media-box web-box">' +
      '<div class="media-head" style="margin-bottom:6px"><span class="media-title" style="font-size:13px">交互可视化网页（15 个站点）</span>' +
      '<span class="media-sub">VisuAlgo / Sort Visualizer / Algorithm Visualizer / labuladong / Python Tutor / Big-O 速查，点选或粘贴网址内嵌；外部站点打不开时用「新窗口打开」</span></div>' +
      '<div class="web-tabs">' + WEB_PRESETS.map(function (p) {
        return '<button class="media-btn' + (p.url === webUrl ? ' on' : '') + '" data-web="' + esc(p.url) + '">' + esc(p.name) + '</button>';
      }).join('') + '</div>' +
      '<div class="web-wrap" data-lazy="web">' + lazyCover('web', '🌐 点击加载交互可视化网页') +
      '<iframe id="webFrame" data-src="' + esc(webUrl) + '" frameborder="0" allow="fullscreen" allowfullscreen="true" referrerpolicy="no-referrer"></iframe></div>' +
      '<div class="web-bar">' +
      '<input id="webInput" placeholder="粘贴任意 http/https 网址，例如 https://visualgo.net/en/sorting" value="' + esc(webUrl) + '">' +
      '<button class="media-btn primary" id="btnWebApply">打开</button>' +
      '<a class="media-btn" id="webOpen" href="' + esc(webUrl) + '" target="_blank" rel="noopener">新窗口打开</a>' +
      '<button class="media-btn" id="btnMediaAuto">' + (autoMediaOn() ? '自动加载：开' : '自动加载：关') + '</button>' +
      '</div></div>';
    root.innerHTML = html;

    var tabs = root.querySelectorAll('[data-anim]');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () {
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove('on');
        this.classList.add('on');
        loadAnim(this.getAttribute('data-anim'), root);
      };
    }
    root.querySelector('#btnBvApply').onclick = function () {
      var v = (root.querySelector('#bvInput').value || '').trim();
      var m = v.match(/BV[0-9A-Za-z]{10}|av\d{5,9}/i);
      if (!m) { root.querySelector('#bvInput').value = ''; return; }
      try { localStorage.setItem('kjmBv_' + w, m[0]); } catch (e) {}
      render(w, chapter, root);
      loadLazy(root, 'vid');
    };
    root.querySelector('#animPlay').onclick = function () {
      if (playing) {
        stopAnim(); this.textContent = '播放';
      } else {
        if (curIdx >= curFrames.length - 1) curIdx = 0;
        startTimer(Number(root.querySelector('#animSpeed').value) || 700);
      }
    };
    root.querySelector('#animStep').onclick = function () {
      stopAnim();
      if (curIdx < curFrames.length - 1) curIdx++;
      paintFrame();
      var b = root.querySelector('#animPlay'); if (b) b.textContent = '播放';
    };
    root.querySelector('#animReset').onclick = function () {
      stopAnim(); curIdx = 0; paintFrame();
      var b = root.querySelector('#animPlay'); if (b) b.textContent = '播放';
    };
    root.querySelector('#animSpeed').onchange = function () {
      if (playing) startTimer(Number(this.value) || 700);
    };
    function applyWeb(url) {
      var u = safeWebUrl(url);
      if (!u) { root.querySelector('#webInput').value = ''; return; }
      var wf = root.querySelector('#webFrame');
      wf.setAttribute('data-src', u);
      loadLazy(root, 'web');
      root.querySelector('#webOpen').href = u;
      root.querySelector('#webInput').value = u;
      var wbs = root.querySelectorAll('[data-web]');
      for (var wi = 0; wi < wbs.length; wi++) {
        if (wbs[wi].getAttribute('data-web') === u) wbs[wi].classList.add('on');
        else wbs[wi].classList.remove('on');
      }
      try { localStorage.setItem('kjmWeb_' + w, u); } catch (e) {}
    }
    var wbs = root.querySelectorAll('[data-web]');
    for (var wi = 0; wi < wbs.length; wi++) {
      wbs[wi].onclick = function () { applyWeb(this.getAttribute('data-web')); };
    }
    root.querySelector('#btnWebApply').onclick = function () {
      applyWeb(root.querySelector('#webInput').value);
    };
    var ab = root.querySelector('#btnMediaAuto');
    if (ab) ab.onclick = function () {
      var on = !autoMediaOn();
      try { localStorage.setItem('kjmMediaAuto', on ? '1' : '0'); } catch (e) {}
      ab.textContent = on ? '自动加载：开' : '自动加载：关';
      if (on) { loadLazy(root, 'vid'); loadLazy(root, 'web'); }
    };
    var loads = root.querySelectorAll('[data-load]');
    for (var li = 0; li < loads.length; li++) {
      loads[li].onclick = function () { loadLazy(root, this.getAttribute('data-load')); };
    }
    loadAnim(anims[0], root);
    activate();
  }

  window.KjmMedia = { render: render, stop: stopAnim, pause: pause, activate: activate };
})();
