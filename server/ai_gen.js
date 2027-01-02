'use strict';
/**
 * 服务端参数化 AI 出题引擎（不依赖外接大模型）
 * 按 GESP 1~8 级考纲合成题目、样例与三级阶梯引导；
 * 样例输出一律由同参数参考解法计算，并做自检，保证题面与数据自洽。
 * 参考解法只留在服务端用于校验，绝不作为答案下发客户端。
 */

function rng(seed) {
  var a = (Number(seed) >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function ri(r, lo, hi) { return lo + Math.floor(r() * (hi - lo + 1)); }
function shuffle(r, arr) {
  for (var i = arr.length - 1; i > 0; i--) {
    var j = ri(r, 0, i), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}
function joinLines(a) { return a.join('\n'); }

var LEVEL_NAME = ['', '一级', '二级', '三级', '四级', '五级', '六级', '七级', '八级'];
var LEVEL_DIF = [1, 1, 1, 2, 3, 4, 5, 6, 7]; // GESP 级别 -> 站内外难度 1~7

var T = [];
function add(t) { T.push(t); return t; }

/* ================= 一级：顺序 / 分支 / 循环 ================= */
add({
  id: 'L1-SUM', level: 1, name: '整数分类统计', tags: ['顺序结构', '分支结构', '循环结构'],
  gen: function (r) {
    var n = ri(r, 5, 20), a = [];
    for (var i = 0; i < n; i++) a.push(ri(r, -30, 30));
    return { n: n, a: a };
  },
  input: function (d) { return d.n + '\n' + d.a.join(' '); },
  solve: function (d) {
    var pos = 0, neg = 0, zero = 0, sum = 0;
    for (var i = 0; i < d.a.length; i++) {
      var x = d.a[i];
      if (x > 0) pos++; else if (x < 0) neg++; else zero++;
      sum += x;
    }
    return pos + ' ' + neg + ' ' + zero + '\n' + sum;
  },
  title: function () { return '整数分类统计'; },
  desc: function (d) {
    return '给定 n 个整数，请统计其中正数、负数、零的个数，并求所有数的总和。\n' +
      '输入共两行：第一行一个整数 n（1 ≤ n ≤ 20），第二行 n 个整数 ai（-30 ≤ ai ≤ 30）。';
  },
  inSpec: function () { return '第一行 n，第二行 n 个整数。'; },
  outSpec: function () { return '第一行依次输出正数、负数、零的个数，空格隔开；第二行输出总和。'; },
  hint: function () { return '用三个计数器分别记录正、负、零，再用一个累加器求和；注意 0 既不是正数也不是负数。'; },
  guide: function () {
    return [
      '本题是顺序 + 分支 + 循环的基础题。先把「四类信息」拆开：正数个数、负数个数、零个数、总和，各用一个变量保存。',
      '读入 n 后循环 n 次读 ai：先无条件累加到总和，再用 if / else if / else 三分支判断 ai > 0、ai < 0、其余即为 0。不要把 0 算进正数。',
      '循环结束后按题目要求的顺序输出三个计数，换行再输出总和。用 int 足够（绝对值不超过 600）；读入时别漏掉最后一个数。'
    ];
  }
});

add({
  id: 'L1-GRADE', level: 1, name: '成绩等级统计', tags: ['分支结构', '循环结构', '模拟'],
  gen: function (r) {
    var n = ri(r, 4, 15), a = [];
    for (var i = 0; i < n; i++) a.push(ri(r, 0, 100));
    return { n: n, a: a };
  },
  input: function (d) { return d.n + '\n' + d.a.join(' '); },
  solve: function (d) {
    var mx = -1, mn = 101, pass = 0, excellent = 0;
    for (var i = 0; i < d.a.length; i++) {
      var x = d.a[i];
      if (x > mx) mx = x;
      if (x < mn) mn = x;
      if (x >= 60) pass++;
      if (x >= 90) excellent++;
    }
    return mx + ' ' + mn + '\n' + pass + ' ' + excellent;
  },
  title: function () { return '成绩等级统计'; },
  desc: function (d) {
    return '某班有 n 名同学，给出每位同学的成绩（0~100 的整数）。\n' +
      '请输出最高分、最低分、及格（≥60）人数和优秀（≥90）人数。\n' +
      '第一行 n（1 ≤ n ≤ 15），第二行 n 个整数。';
  },
  inSpec: function () { return '第一行 n，第二行 n 个成绩。'; },
  outSpec: function () { return '第一行「最高分 最低分」，第二行「及格人数 优秀人数」。'; },
  hint: function () { return '最高分初值设为 -1、最低分初值设为 101，保证第一次比较一定会被更新；优秀一定也是及格。'; },
  guide: function () {
    return [
      '这是「边读边维护极值 + 计数」的模拟题，一次遍历就能同时得到四个答案，不需要先把数组存下来。',
      'max 初始化为比所有可能值都小（如 -1），min 初始化为比所有可能值都大（如 101）。每读一个 x：更新 max/min，若 x >= 60 及格数 +1，若 x >= 90 优秀数 +1。',
      '注意优秀 (>=90) 与及格 (>=60) 是两个独立条件，不要用 else 把它们互斥掉；输出两行，先极值后人数。'
    ];
  }
});

/* ================= 二级：数组 / 字符串 ================= */
add({
  id: 'L2-REV', level: 2, name: '数组逆序去重', tags: ['数组', '枚举', '模拟'],
  gen: function (r) {
    var n = ri(r, 4, 12), a = [];
    for (var i = 0; i < n; i++) a.push(ri(r, 1, 9));
    return { n: n, a: a };
  },
  input: function (d) { return d.n + '\n' + d.a.join(' '); },
  solve: function (d) {
    var seen = {}, out = [];
    for (var i = d.a.length - 1; i >= 0; i--) {
      var x = d.a[i];
      if (!seen[x]) { seen[x] = 1; out.push(x); }
    }
    return out.join(' ');
  },
  title: function () { return '数组逆序去重'; },
  desc: function (d) {
    return '给定 n 个 1~9 的整数，从后往前扫描，每个数只在第一次遇到时输出，重复出现的后面那些跳过。\n' +
      '第一行 n（1 ≤ n ≤ 12），第二行 n 个整数。';
  },
  inSpec: function () { return '第一行 n，第二行 n 个整数（1~9）。'; },
  outSpec: function () { return '一行，按从后往前的顺序输出去重后的整数，空格隔开。'; },
  hint: function () { return '从下标 n-1 循环到 0，用一个布尔数组（或集合）记录某个值是否已经输出过。'; },
  guide: function () {
    return [
      '关键在「从后往前」和「只保留第一次遇到」这两条规则，顺序反了答案就完全不同。',
      '开一个大小为 10 的 bool 数组 vis（因为数值只有 1~9），下标从 n-1 递减到 0：若 vis[a[i]] 为 false，输出 a[i] 并置 vis[a[i]] = true；否则跳过。',
      '输出时用空格隔开，别在最后一个数后面多带空格也可以（一般评测不严格，但尽量规范）；n 至少为 1，所以结果不为空。'
    ];
  }
});

add({
  id: 'L2-CHARS', level: 2, name: '字符分类计数', tags: ['字符串', '循环结构', '分支结构'],
  gen: function (r) {
    var len = ri(r, 6, 18), pool = 'aeiouAEIOU0123456789#@!$%&xyzqw';
    var s = '';
    for (var i = 0; i < len; i++) s += pool[ri(r, 0, pool.length - 1)];
    return { s: s };
  },
  input: function (d) { return d.s; },
  solve: function (d) {
    var v = 0, dg = 0, ot = 0;
    for (var i = 0; i < d.s.length; i++) {
      var c = d.s[i];
      if ('aeiouAEIOU'.indexOf(c) >= 0) v++;
      else if (c >= '0' && c <= '9') dg++;
      else ot++;
    }
    return v + ' ' + dg + ' ' + ot;
  },
  title: function () { return '字符分类计数'; },
  desc: function (d) {
    return '给定一个只含英文字母、数字和标点符号的字符串（长度 ≤ 18，不含空格），统计其中：\n' +
      '元音字母（a e i o u，不区分大小写）、数字字符、其他字符各有多少个。';
  },
  inSpec: function () { return '一行字符串，不含空格。'; },
  outSpec: function () { return '一行三个整数：元音数、数字数、其他字符数，空格隔开。'; },
  hint: function () { return '判断元音时别忘了大写；判断数字用 c >= \'0\' && c <= \'9\'，比手写十个比较更稳。'; },
  guide: function () {
    return [
      '逐个字符扫描字符串，三个计数器互斥分类：元音、数字、其余。',
      '元音可以用字符串 "aeiouAEIOU" 的 find / indexOf 判断；数字用字符范围比较；两者都不满足就归到「其他」。',
      '用 cin >> s 或 getline 读入均可（题目保证无空格）；注意 y 不是元音，大写 A/E/I/O/U 要算元音。'
    ];
  }
});

/* ================= 三级：枚举 / 前缀和 ================= */
add({
  id: 'L3-PALIN', level: 3, name: '回文子串计数', tags: ['字符串', '枚举'],
  gen: function (r) {
    var len = ri(r, 6, 14), pool = 'abcaab';
    var s = '';
    for (var i = 0; i < len; i++) s += pool[ri(r, 0, pool.length - 1)];
    return { s: s };
  },
  input: function (d) { return d.s; },
  solve: function (d) {
    var s = d.s, n = s.length, cnt = 0;
    for (var l = 0; l < n; l++) {
      for (var rr = l; rr < n; rr++) {
        var ok = true;
        for (var i = l, j = rr; i < j; i++, j--) if (s[i] !== s[j]) { ok = false; break; }
        if (ok) cnt++;
      }
    }
    return String(cnt);
  },
  title: function () { return '回文子串计数'; },
  desc: function (d) {
    return '给定一个长度不超过 14 的小写字符串，求它的「回文子串」个数。\n' +
      '子串是连续的一段；两个子串位置不同就算不同，即使内容相同也要分别计数。单个字符也是回文。';
  },
  inSpec: function () { return '一行小写字符串，长度 1~14。'; },
  outSpec: function () { return '一个整数，回文子串总数。'; },
  hint: function () { return '三层循环即可：枚举左端点 l、右端点 r，再用双指针检查 s[l..r] 是否回文；n ≤ 14 时完全够快。'; },
  guide: function () {
    return [
      '数据范围很小（n ≤ 14），直接枚举所有子串再判定是可行做法，时间复杂度 O(n³)，约 2744 次比较。',
      '外层两重循环枚举区间 [l, r]，内层用两个指针 i = l、j = r 同时向中间移动，只要 s[i] != s[j] 就立即判定不是回文；全部相等则答案 +1。',
      '别漏掉长度为 1 的子串（一定回文），也不要把「子序列」当成「子串」——子串必须连续。想进阶可以研究 O(n²) 的中心扩展法。'
    ];
  }
});

add({
  id: 'L3-PREFIX', level: 3, name: '区间和快速查询', tags: ['前缀和', '数组'],
  gen: function (r) {
    var n = ri(r, 6, 15), a = [], q = ri(r, 3, 6);
    for (var i = 0; i < n; i++) a.push(ri(r, 1, 20));
    var qs = [];
    for (var k = 0; k < q; k++) { var l = ri(r, 1, n), rr = ri(r, l, n); qs.push([l, rr]); }
    return { n: n, a: a, qs: qs };
  },
  input: function (d) {
    var lines = [d.n + ' ' + d.qs.length, d.a.join(' ')];
    for (var i = 0; i < d.qs.length; i++) lines.push(d.qs[i][0] + ' ' + d.qs[i][1]);
    return joinLines(lines);
  },
  solve: function (d) {
    var pre = [0];
    for (var i = 0; i < d.a.length; i++) pre.push(pre[i] + d.a[i]);
    var out = [];
    for (var k = 0; k < d.qs.length; k++) out.push(pre[d.qs[k][1]] - pre[d.qs[k][0] - 1]);
    return out.join('\n');
  },
  title: function () { return '区间和快速查询'; },
  desc: function (d) {
    return '给定 n 个整数和 m 次询问，每次询问给出区间 [l, r]（下标从 1 开始），求 a[l] + ... + a[r]。\n' +
      '第一行 n 和 m，第二行 n 个整数，接下来 m 行每行两个整数 l、r。\n' +
      '1 ≤ n ≤ 15，1 ≤ m ≤ 6，1 ≤ l ≤ r ≤ n。';
  },
  inSpec: function () { return '第一行 n m；第二行 n 个整数；接下来 m 行 l r。'; },
  outSpec: function () { return '每行一个整数，对应一次询问的区间和。'; },
  hint: function () { return '预处理前缀和 pre[i] = a[1] + ... + a[i]，则 [l, r] 的和 = pre[r] - pre[l-1]。'; },
  guide: function () {
    return [
      '如果每次询问都重新累加区间，数据大时会超时。核心思想是「预处理一次，之后 O(1) 回答」。',
      '定义 pre[0] = 0，pre[i] = pre[i-1] + a[i]。对于询问 [l, r]，把 pre[r] 里多算的前 l-1 项减掉：ans = pre[r] - pre[l - 1]。',
      '数组下标从 1 开始存 a，能让 pre[l-1] 正好表示「l 之前所有元素的和」，避免边界特判；int 足够（最大 15×20 = 300）。'
    ];
  }
});

/* ================= 四级：贪心 / 二分 ================= */
add({
  id: 'L4-ACTIVITY', level: 4, name: '最多不重叠活动', tags: ['贪心', '排序'],
  gen: function (r) {
    var n = ri(r, 5, 12), acts = [];
    for (var i = 0; i < n; i++) {
      var s = ri(r, 1, 20), e = s + ri(r, 1, 8);
      acts.push([s, e]);
    }
    return { n: n, acts: acts };
  },
  input: function (d) {
    var lines = [String(d.n)];
    for (var i = 0; i < d.acts.length; i++) lines.push(d.acts[i][0] + ' ' + d.acts[i][1]);
    return joinLines(lines);
  },
  solve: function (d) {
    var a = d.acts.slice().sort(function (x, y) { return x[1] - y[1] || x[0] - y[0]; });
    var last = -1, cnt = 0;
    for (var i = 0; i < a.length; i++) {
      if (a[i][0] >= last) { cnt++; last = a[i][1]; }
    }
    return String(cnt);
  },
  title: function () { return '最多不重叠活动'; },
  desc: function (d) {
    return '有 n 个活动，第 i 个活动占用时间区间 [si, ei]（含两端）。同一人不能参加两个有公共时间点的活动，\n' +
      '即若上一个活动结束于 e，下一个活动必须满足 s ≥ e 才能参加（结束时刻立刻参加下一场是允许的）。\n' +
      '求最多能参加多少个活动。第一行 n（1 ≤ n ≤ 12），接下来 n 行 si ei（1 ≤ si ≤ ei ≤ 28）。';
  },
  inSpec: function () { return '第一行 n，接下来 n 行 si ei。'; },
  outSpec: function () { return '一个整数，最多可参加的活动数。'; },
  hint: function () { return '经典区间调度：按结束时间从早到晚排序，每次选结束最早且与已选不冲突的活动。'; },
  guide: function () {
    return [
      '这是经典的「选择最多不重叠区间」。直觉上应该优先保留结束早的活动，因为它给后面留下的空档最大。',
      '把活动按结束时间 ei 升序排序（结束相同可按开始时间升序），维护 lastEnd 表示最后选中活动的结束时刻；依次扫描，若 si >= lastEnd 就选中它并更新 lastEnd = ei。',
      '贪心的正确性可用交换论证：任意最优解的第一个活动都可替换成结束最早的那个而不减少总数。注意区间是闭区间，所以判断条件是 si >= lastEnd 而不是 >。'
    ];
  }
});

add({
  id: 'L4-BINSEARCH', level: 4, name: '有序数组插入位置', tags: ['二分', '数组'],
  gen: function (r) {
    var n = ri(r, 6, 14), a = [];
    var x = ri(r, 1, 60);
    for (var i = 0; i < n; i++) a.push(ri(r, 1, 60));
    a.sort(function (p, q) { return p - q; });
    return { n: n, a: a, x: x };
  },
  input: function (d) { return d.n + ' ' + d.x + '\n' + d.a.join(' '); },
  solve: function (d) {
    var lo = 0, hi = d.a.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (d.a[mid] < d.x) lo = mid + 1; else hi = mid;
    }
    return (lo + 1) + '\n' + (lo < d.a.length && d.a[lo] === d.x ? 'YES' : 'NO');
  },
  title: function () { return '有序数组插入位置'; },
  desc: function (d) {
    return '给定一个升序排列的 n 个整数和一个目标值 x。求把 x 插入数组后仍保持升序的最靠左位置（从 1 开始编号），\n' +
      '并判断原数组中是否已经存在等于 x 的元素。\n' +
      '第一行 n 和 x（1 ≤ n ≤ 14，1 ≤ x ≤ 60），第二行升序的 n 个整数。';
  },
  inSpec: function () { return '第一行 n x；第二行升序 n 个整数。'; },
  outSpec: function () { return '第一行插入位置（1~n+1），第二行存在则为 YES，否则 NO。'; },
  hint: function () { return '找第一个 >= x 的下标（lower_bound），插入位置就是它 + 1；该位置的值等于 x 说明已存在。'; },
  guide: function () {
    return [
      '数组已经有序，用二分把 O(n) 扫描降到 O(log n)。要找的是「第一个不小于 x 的位置」。',
      '设 lo = 0, hi = n（左闭右开）。每次取 mid = (lo + hi) / 2：若 a[mid] < x，说明答案在右半边，lo = mid + 1；否则 hi = mid。循环结束时 lo 就是第一个 >= x 的下标。',
      '插入位置为 lo + 1（当 lo == n 时即插到末尾，位置 n+1）。判断存在要检查 lo < n 且 a[lo] == x，别漏掉 lo == n 的越界情况。'
    ];
  }
});

/* ================= 五级：DP 入门 / 滑动窗口 ================= */
add({
  id: 'L5-MAXSUB', level: 5, name: '最大子段和', tags: ['动态规划 DP', '数组'],
  gen: function (r) {
    var n = ri(r, 5, 14), a = [];
    for (var i = 0; i < n; i++) a.push(ri(r, -12, 15));
    return { n: n, a: a };
  },
  input: function (d) { return d.n + '\n' + d.a.join(' '); },
  solve: function (d) {
    var best = d.a[0], cur = d.a[0];
    for (var i = 1; i < d.a.length; i++) {
      cur = Math.max(d.a[i], cur + d.a[i]);
      if (cur > best) best = cur;
    }
    return String(best);
  },
  title: function () { return '最大子段和'; },
  desc: function (d) {
    return '给定 n 个可正可负的整数，求连续一段（至少一个数）的最大和。\n' +
      '第一行 n（1 ≤ n ≤ 14），第二行 n 个整数 ai（-12 ≤ ai ≤ 15）。';
  },
  inSpec: function () { return '第一行 n；第二行 n 个整数。'; },
  outSpec: function () { return '一个整数，最大连续子段和。'; },
  hint: function () { return '设 cur 为「必须以当前位置结尾」的最大子段和：cur = max(ai, cur + ai)。'; },
  guide: function () {
    return [
      '如果前面累计的和已经是负数，它只会拖累当前位置，不如从当前数重新开始——这是本题 DP 的核心直觉。',
      '定义 dp[i] 为以 a[i] 结尾的最大子段和，转移 dp[i] = max(a[i], dp[i-1] + a[i])；答案是所有 dp[i] 的最大值。用一个滚动变量 cur 代替整个数组即可。',
      '初始化 cur = best = a[0]，从第二个元素开始转移，这样即使全是负数也能得到最大的那个负数，不会错答 0。'
    ];
  }
});

add({
  id: 'L5-WINDOW', level: 5, name: '定长窗口最大和', tags: ['滑动窗口', '数组', '前缀和'],
  gen: function (r) {
    var n = ri(r, 6, 15), k = ri(r, 2, Math.min(5, n - 1)), a = [];
    for (var i = 0; i < n; i++) a.push(ri(r, 1, 30));
    return { n: n, k: k, a: a };
  },
  input: function (d) { return d.n + ' ' + d.k + '\n' + d.a.join(' '); },
  solve: function (d) {
    var s = 0, k = d.k, a = d.a;
    for (var i = 0; i < k; i++) s += a[i];
    var best = s;
    for (var j = k; j < a.length; j++) { s += a[j] - a[j - k]; if (s > best) best = s; }
    return String(best);
  },
  title: function () { return '定长窗口最大和'; },
  desc: function (d) {
    return '给定 n 个非负整数，求长度恰好为 k 的连续子数组的最大元素和。\n' +
      '第一行 n 和 k（1 ≤ k ≤ n ≤ 15），第二行 n 个整数 ai（1 ≤ ai ≤ 30）。';
  },
  inSpec: function () { return '第一行 n k；第二行 n 个整数。'; },
  outSpec: function () { return '一个整数，长度为 k 的窗口最大和。'; },
  hint: function () { return '先算第一个窗口的和，右移一格时「加上新进来的，减去离开的」，O(n) 扫一遍。'; },
  guide: function () {
    return [
      '枚举每个长度为 k 的窗口并重新求和是 O(nk)。利用相邻窗口的重叠部分，可以一次移动只更新两个数。',
      '先累加 a[1..k] 得到初始窗口和 sum，best = sum。窗口右端从 k+1 到 n 依次滑动：sum += a[right] - a[right - k]，再更新 best = max(best, sum)。',
      '注意窗口长度是「恰好 k」而不是「不超过 k」；下标写成 0-based 时，离开的元素是 a[j - k]。本题也可用前缀和 pre[j] - pre[j-k] 直接计算。'
    ];
  }
});

/* ================= 六级：背包 / BFS ================= */
add({
  id: 'L6-KNAPSACK', level: 6, name: '0/1 背包最大价值', tags: ['背包 DP', '动态规划 DP'],
  gen: function (r) {
    var n = ri(r, 3, 8), V = ri(r, 8, 20), w = [], v = [];
    for (var i = 0; i < n; i++) { w.push(ri(r, 1, 8)); v.push(ri(r, 2, 20)); }
    return { n: n, V: V, w: w, v: v };
  },
  input: function (d) {
    var lines = [d.n + ' ' + d.V];
    for (var i = 0; i < d.n; i++) lines.push(d.w[i] + ' ' + d.v[i]);
    return joinLines(lines);
  },
  solve: function (d) {
    var f = new Array(d.V + 1).fill(0);
    for (var i = 0; i < d.n; i++) {
      for (var c = d.V; c >= d.w[i]; c--) {
        var val = f[c - d.w[i]] + d.v[i];
        if (val > f[c]) f[c] = val;
      }
    }
    return String(f[d.V]);
  },
  title: function () { return '0/1 背包最大价值'; },
  desc: function (d) {
    return '有 n 件物品，第 i 件体积 wi、价值 vi，每件最多选一次。总容积不超过 V，求能装下的最大总价值。\n' +
      '第一行 n 和 V（1 ≤ n ≤ 8，1 ≤ V ≤ 20），接下来 n 行 wi vi（1 ≤ wi ≤ 8，1 ≤ vi ≤ 20）。';
  },
  inSpec: function () { return '第一行 n V；接下来 n 行 wi vi。'; },
  outSpec: function () { return '一个整数，最大总价值。'; },
  hint: function () { return '一维 dp[j] 表示容量不超过 j 时的最大价值；每件物品必须倒序枚举容量，防止同一件被重复选。'; },
  guide: function () {
    return [
      '每件物品只有「选 / 不选」两种状态，这是 0/1 背包。状态 dp[i][j] 表示前 i 件物品、容量不超过 j 的最大价值。',
      '转移：dp[i][j] = max(dp[i-1][j], dp[i-1][j-wi] + vi)。压缩成一维数组 f[j] 后，容量 j 必须从 V 倒序到 wi——正序会让刚更新的 f[j-wi] 包含本件物品，变成可重复选的完全背包。',
      '初始化 f 全为 0，表示「什么都不选」合法；答案是 f[V]（因为 f[j] 定义是「不超过 j」，不是「恰好 j」，所以不需要 -INF 初始化）。'
    ];
  }
});

add({
  id: 'L6-BFS', level: 6, name: '网格最短路径', tags: ['图的遍历', 'BFS', '最短路'],
  gen: function (r) {
    var R = ri(r, 4, 7), C = ri(r, 4, 7), g = [], sr = 0, sc = 0, tr = R - 1, tc = C - 1;
    for (var i = 0; i < R; i++) {
      var row = [];
      for (var j = 0; j < C; j++) row.push(r() < 0.22 ? '#' : '.');
      g.push(row);
    }
    // 挖出一条保证可达的路径，避免样例一上来就是 -1
    var x = 0, y = 0; g[0][0] = '.';
    while (x < R - 1 || y < C - 1) {
      if (x < R - 1 && (y >= C - 1 || r() < 0.5)) x++; else y++;
      g[x][y] = '.';
    }
    return { R: R, C: C, g: g };
  },
  input: function (d) {
    var lines = [d.R + ' ' + d.C];
    for (var i = 0; i < d.R; i++) lines.push(d.g[i].join(''));
    return joinLines(lines);
  },
  solve: function (d) {
    var R = d.R, C = d.C, g = d.g;
    var dist = [], q = [[0, 0, 0]], head = 0;
    for (var i = 0; i < R; i++) dist.push(new Array(C).fill(-1));
    dist[0][0] = 0;
    var dx = [1, -1, 0, 0], dy = [0, 0, 1, -1];
    while (head < q.length) {
      var cur = q[head++];
      for (var k = 0; k < 4; k++) {
        var nx = cur[0] + dx[k], ny = cur[1] + dy[k];
        if (nx < 0 || nx >= R || ny < 0 || ny >= C) continue;
        if (g[nx][ny] === '#' || dist[nx][ny] !== -1) continue;
        dist[nx][ny] = cur[2] + 1;
        q.push([nx, ny, dist[nx][ny]]);
      }
    }
    return String(dist[R - 1][C - 1]);
  },
  title: function () { return '网格最短路径'; },
  desc: function (d) {
    return '给定 R 行 C 列的网格，英文句点表示可走，井号表示障碍。从左上角 (1,1) 走到右下角 (R,C)，\n' +
      '每次可向上、下、左、右移动一格，不能走出边界或进入障碍。求最少步数；若无法到达输出 -1。\n' +
      '第一行 R C（2 ≤ R, C ≤ 7），接下来 R 行每行 C 个字符；保证起点和终点是可走格。';
  },
  inSpec: function () { return '第一行 R C；接下来 R 行网格。'; },
  outSpec: function () { return '一个整数，最少步数，不可达输出 -1。'; },
  hint: function () { return '每条边权值都是 1，用 BFS 从起点扩散，第一次到达终点时的步数就是最短路。'; },
  guide: function () {
    return [
      '网格上四方向移动、每步代价相同，是典型的「无权图最短路」，用广度优先搜索（BFS），不要用 DFS（DFS 找到的路径不一定最短）。',
      'dist 数组初始化为 -1 表示未访问，起点 dist[0][0] = 0 入队；每次取队首，向四个方向扩展，只把「在界内、不是障碍、未访问」的格子入队并令 dist = 当前 dist + 1。',
      'BFS 的队列保证按步数从小到大扩展，所以第一次碰到终点即可停止；如果队列空了还没到终点，输出 -1。用数组模拟队列比 std::queue 更容易调试。'
    ];
  }
});

/* ================= 七级：多重背包 / MST ================= */
add({
  id: 'L7-MULTI', level: 7, name: '多重背包最大价值', tags: ['背包 DP', '动态规划 DP', '贪心'],
  gen: function (r) {
    var n = ri(r, 3, 6), V = ri(r, 10, 24), w = [], v = [], c = [];
    for (var i = 0; i < n; i++) { w.push(ri(r, 1, 6)); v.push(ri(r, 2, 18)); c.push(ri(r, 1, 4)); }
    return { n: n, V: V, w: w, v: v, c: c };
  },
  input: function (d) {
    var lines = [d.n + ' ' + d.V];
    for (var i = 0; i < d.n; i++) lines.push(d.w[i] + ' ' + d.v[i] + ' ' + d.c[i]);
    return joinLines(lines);
  },
  solve: function (d) {
    // 二进制拆分 + 0/1 背包
    var items = [];
    for (var i = 0; i < d.n; i++) {
      var cnt = d.c[i], k = 1;
      while (cnt > 0) {
        var take = Math.min(k, cnt);
        items.push([d.w[i] * take, d.v[i] * take]);
        cnt -= take; k *= 2;
      }
    }
    var f = new Array(d.V + 1).fill(0);
    for (var t = 0; t < items.length; t++) {
      for (var cap = d.V; cap >= items[t][0]; cap--) {
        var val = f[cap - items[t][0]] + items[t][1];
        if (val > f[cap]) f[cap] = val;
      }
    }
    return String(f[d.V]);
  },
  title: function () { return '多重背包最大价值'; },
  desc: function (d) {
    return '有 n 种物品，第 i 种单件体积 wi、价值 vi、数量上限 ci。总容积不超过 V，求最大总价值。\n' +
      '第一行 n 和 V（1 ≤ n ≤ 6，1 ≤ V ≤ 24），接下来 n 行 wi vi ci（1 ≤ wi ≤ 6，1 ≤ ci ≤ 4）。';
  },
  inSpec: function () { return '第一行 n V；接下来 n 行 wi vi ci。'; },
  outSpec: function () { return '一个整数，最大总价值。'; },
  hint: function () { return '二进制拆分：把 ci 件拆成 1、2、4、... 及余数的若干个「捆绑包」，再逐个做 0/1 背包。'; },
  guide: function () {
    return [
      '多重背包介于 0/1 背包与完全背包之间：同一种物品能选 0 到 ci 件。直接枚举每件选几件是 O(n·V·c)，数据小时能用，但更通用的是二进制拆分。',
      '把 ci 件按 1、2、4、8... 拆成若干包，最后一个包放剩余件数；每个「包」只能整体选或不选，于是问题转化为若干个 0/1 物品。例如 c=13 拆成 1+2+4+6 四包，任意 0~13 都能由它们组合出来。',
      '对每个拆出来的包做一次倒序容量的 0/1 背包转移。注意体积和价值都要乘以包内件数；容量倒序是防止同一包被重复使用。'
    ];
  }
});

add({
  id: 'L7-MST', level: 7, name: '最小生成树代价', tags: ['最小生成树', '并查集', '图论'],
  gen: function (r) {
    var n = ri(r, 4, 7), edges = [], maxE = n * (n - 1) / 2;
    for (var i = 1; i < n; i++) edges.push([i - 1, i, ri(r, 1, 20)]); // 保证连通
    var extra = ri(r, 2, Math.min(5, maxE - edges.length));
    var have = {};
    for (var k = 0; k < edges.length; k++) have[edges[k][0] + '-' + edges[k][1]] = 1;
    var guard = 0;
    while (extra > 0 && guard++ < 200) {
      var u = ri(r, 0, n - 1), v = ri(r, 0, n - 1);
      if (u === v) continue;
      var a = Math.min(u, v), b = Math.max(u, v), key = a + '-' + b;
      if (have[key]) continue;
      have[key] = 1; edges.push([a, b, ri(r, 1, 20)]); extra--;
    }
    return { n: n, edges: edges };
  },
  input: function (d) {
    var lines = [d.n + ' ' + d.edges.length];
    for (var i = 0; i < d.edges.length; i++) lines.push((d.edges[i][0] + 1) + ' ' + (d.edges[i][1] + 1) + ' ' + d.edges[i][2]);
    return joinLines(lines);
  },
  solve: function (d) {
    var p = [], es = d.edges.slice().sort(function (a, b) { return a[2] - b[2]; });
    for (var i = 0; i < d.n; i++) p.push(i);
    function find(x) { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; }
    var sum = 0, cnt = 0;
    for (var k = 0; k < es.length && cnt < d.n - 1; k++) {
      var a = find(es[k][0]), b = find(es[k][1]);
      if (a !== b) { p[a] = b; sum += es[k][2]; cnt++; }
    }
    return String(sum);
  },
  title: function () { return '最小生成树代价'; },
  desc: function (d) {
    return '给定 n 个点、m 条无向带权边（点编号 1~n，保证图连通），求连接所有点的最小生成树总权值。\n' +
      '第一行 n m，接下来 m 行 u v w 表示一条边。1 ≤ n ≤ 7，1 ≤ m ≤ 15，1 ≤ w ≤ 20。';
  },
  inSpec: function () { return '第一行 n m；接下来 m 行 u v w。'; },
  outSpec: function () { return '一个整数，最小生成树的总权值。'; },
  hint: function () { return 'Kruskal：边按权值升序排序，用并查集跳过会成环的边，选满 n-1 条为止。'; },
  guide: function () {
    return [
      '要让所有点连通且总边权最小，用 Kruskal 算法：每次挑当前最短的、不会形成环的边。',
      '先把所有边按 w 升序排序；用并查集维护连通块，对每条边 (u, v, w)：若 find(u) != find(v) 就合并并把 w 加入答案，否则这条边会成环、跳过。选中 n-1 条边即可结束。',
      '并查集要写路径压缩（find 时把父节点指向祖父）才高效；输入点编号从 1 开始，转成 0-based 或让数组开 n+1；题目保证连通，所以一定能选满 n-1 条。'
    ];
  }
});

/* ================= 八级：线段树 / 树形 DP ================= */
add({
  id: 'L8-SEGTREE', level: 8, name: '区间加与区间和', tags: ['线段树', '差分', '数据结构'],
  gen: function (r) {
    var n = ri(r, 6, 12), m = ri(r, 3, 6), a = [], ops = [];
    for (var i = 0; i < n; i++) a.push(ri(r, 1, 20));
    for (var k = 0; k < m; k++) {
      var l = ri(r, 1, n), rr = ri(r, l, n);
      if (r() < 0.5) ops.push([1, l, rr, ri(r, 1, 8)]);
      else ops.push([2, l, rr, 0]);
    }
    return { n: n, a: a, ops: ops };
  },
  input: function (d) {
    var lines = [d.n + ' ' + d.ops.length, d.a.join(' ')];
    for (var i = 0; i < d.ops.length; i++) lines.push(d.ops[i].join(' '));
    return joinLines(lines);
  },
  solve: function (d) {
    var a = d.a.slice();
    var out = [];
    for (var i = 0; i < d.ops.length; i++) {
      var op = d.ops[i], l = op[1] - 1, rr = op[2] - 1;
      if (op[0] === 1) { for (var j = l; j <= rr; j++) a[j] += op[3]; }
      else { var s = 0; for (var k = l; k <= rr; k++) s += a[k]; out.push(s); }
    }
    return out.length ? out.join('\n') : '0';
  },
  title: function () { return '区间加与区间和'; },
  desc: function (d) {
    return '给定 n 个整数和 m 次操作，操作有两种：\n' +
      '1 l r x：把区间 [l, r] 内每个数都加上 x；\n' +
      '2 l r：查询区间 [l, r] 的元素和。\n' +
      '下标从 1 开始，1 ≤ n ≤ 12，1 ≤ m ≤ 6，1 ≤ l ≤ r ≤ n，1 ≤ x ≤ 8。请依次输出每次查询的结果。';
  },
  inSpec: function () { return '第一行 n m；第二行 n 个整数；接下来 m 行操作。'; },
  outSpec: function () { return '每行一个查询结果；若没有查询操作输出 0。'; },
  hint: function () { return '本题 n 很小可直接暴力模拟；数据量变大时需要线段树 + 懒标记，或树状数组 + 差分。'; },
  guide: function () {
    return [
      '先看清数据规模：n ≤ 12 时直接暴力修改、暴力求和就能过，别被「区间加与区间和」的字样吓住；但要把思路延伸到大数据版本。',
      '暴力做法：操作 1 从 l 到 r 逐项加 x，操作 2 从 l 到 r 逐项累加输出。先用它把本题做对，再思考 O((n+m) log n) 的做法。',
      '大数据版本：用线段树维护区间和 sum 与懒标记 lazy；区间加时整段覆盖则 sum += x*(r-l+1)、lazy += x，否则下传标记递归子节点；查询时下传并合并左右子段和。也可以用两个树状数组维护差分完成区间加、区间和。'
    ];
  }
});

add({
  id: 'L8-TREEDP', level: 8, name: '树上最大独立集', tags: ['树形结构', '树形 DP', '动态规划 DP'],
  gen: function (r) {
    var n = ri(r, 5, 10), par = [], w = [];
    for (var i = 0; i < n; i++) w.push(ri(r, 1, 20));
    for (var j = 1; j < n; j++) par.push(ri(r, 0, j - 1)); // 父节点编号小于自己，保证是树
    return { n: n, w: w, par: par };
  },
  input: function (d) {
    var lines = [String(d.n), d.w.join(' ')];
    for (var i = 0; i < d.par.length; i++) lines.push((i + 2) + ' ' + (d.par[i] + 1));
    return joinLines(lines);
  },
  solve: function (d) {
    var n = d.n, w = d.w, ch = [];
    for (var i = 0; i < n; i++) ch.push([]);
    for (var j = 1; j < n; j++) ch[d.par[j - 1]].push(j);
    var dp0 = new Array(n).fill(0), dp1 = new Array(n).fill(0);
    function dfs(u) {
      dp1[u] = w[u]; dp0[u] = 0;
      for (var k = 0; k < ch[u].length; k++) {
        var v = ch[u][k]; dfs(v);
        dp0[u] += Math.max(dp0[v], dp1[v]);
        dp1[u] += dp0[v];
      }
    }
    dfs(0);
    return String(Math.max(dp0[0], dp1[0]));
  },
  title: function () { return '树上最大独立集'; },
  desc: function (d) {
    return '给定一棵 n 个点的树（点 1 为根），每个点有点权 wi。选若干点，要求任意两个被选中的点不能相邻（不能有父子边），\n' +
      '求被选点的最大权值和。\n' +
      '第一行 n（1 ≤ n ≤ 10），第二行 n 个整数 wi（1 ≤ wi ≤ 20），接下来 n-1 行每行 u v 表示一条父子边（父编号 < 子编号）。';
  },
  inSpec: function () { return '第一行 n；第二行点权；接下来 n-1 行 u v。'; },
  outSpec: function () { return '一个整数，最大独立集权值和。'; },
  hint: function () { return '树形 DP：dp0[u] 表示不选 u 时子树最大权，dp1[u] 表示选 u 时子树最大权。'; },
  guide: function () {
    return [
      '「相邻不能同时选」在树上就是「父子不能同时选」，适合树形 DP：对每个节点分「选它」和「不选它」两种状态。',
      '设 f[u][0] 为不选 u 时 u 子树的最大权，f[u][1] 为选 u 时的最大权。转移：f[u][0] += max(f[v][0], f[v][1])（不选 u，儿子随意）；f[u][1] += f[v][0]（选了 u，儿子必不能选）。叶子初始 f[u][1] = w[u]、f[u][0] = 0。',
      '用DFS 后序遍历（先递归儿子再合并自己），答案在根处取 max(f[1][0], f[1][1])。建图时无向边要加双向，或按题意父编号小于子编号只存父子关系即可。'
    ];
  }
});

/* ---------- 对外 API ---------- */
function topics() {
  var out = [];
  for (var lv = 1; lv <= 8; lv++) {
    var list = T.filter(function (t) { return t.level === lv; });
    out.push({
      level: lv, name: LEVEL_NAME[lv], dif: LEVEL_DIF[lv],
      topics: list.map(function (t) { return { id: t.id, name: t.name, tags: t.tags }; })
    });
  }
  return out;
}

function buildOne(tpl, seed, idOverride) {
  var r = rng(seed);
  var d = tpl.gen(r);
  var sample1 = tpl.input(d), ans1 = tpl.solve(d);
  var d2 = tpl.gen(rng(seed ^ 0x9E3779B9));
  var sample2 = tpl.input(d2), ans2 = tpl.solve(d2);
  // 自检：样例输出必须非空且合理，两个样例都要能正常求解
  if (!ans1 || !ans2 || ans1.length > 4000 || ans2.length > 4000) return null;
  return {
    id: idOverride || ('AI-' + String(seed >>> 0).slice(-6)),
    title: tpl.title(d),
    cat: 'AI模拟',
    lvl: LEVEL_NAME[tpl.level],
    level: tpl.level,
    dif: LEVEL_DIF[tpl.level],
    tags: tpl.tags,
    desc: tpl.desc(d),
    inputSpec: tpl.inSpec(d),
    outputSpec: tpl.outSpec(d),
    hint: tpl.hint(d),
    samples: [[sample1, ans1], [sample2, ans2]],
    guide: tpl.guide(d),
    seed: seed >>> 0,
    tpl: tpl.id,
    ai: true
  };
}

function generate(opt) {
  opt = opt || {};
  var level = Math.max(1, Math.min(8, Math.round(Number(opt.level) || 1)));
  var count = Math.max(1, Math.min(5, Math.round(Number(opt.count) || 1)));
  var tplId = String(opt.topic || '');
  var pool = T.filter(function (t) { return t.level === level && (!tplId || t.id === tplId); });
  if (!pool.length) pool = T.filter(function (t) { return t.level === level; });
  var base = (Number(opt.seed) >>> 0) || ((Date.now() ^ Math.floor(Math.random() * 0x7FFFFFFF)) >>> 0);
  var out = [];
  for (var i = 0; i < count; i++) {
    var tpl = pool[(base + i) % pool.length];
    var q = buildOne(tpl, (base + i * 7919) >>> 0, 'AI-' + ((base + i * 7919) >>> 0).toString(36).toUpperCase());
    if (q) out.push(q);
  }
  return out;
}

function bank() {
  // 固定种子生成 16 道精编模拟题：1~8 级每级 2 道，编号 AI01~AI16
  var out = [], idx = 0;
  for (var lv = 1; lv <= 8; lv++) {
    var list = T.filter(function (t) { return t.level === lv; });
    for (var k = 0; k < list.length; k++) {
      idx++;
      var q = buildOne(list[k], (20270102 + idx * 104729) >>> 0, 'AI' + String(idx).padStart(2, '0'));
      if (q) out.push(q);
    }
  }
  return out;
}

module.exports = { topics: topics, generate: generate, bank: bank, templates: T };
