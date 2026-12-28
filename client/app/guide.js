/* kjm 逐题解题指导：基于洛谷真实考点标签 + 标题特征生成，只给思路不给答案代码 */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function stripPrefix(t) {
    return String(t || '').replace(/^\[[^\]]*\]\s*/, '').trim();
  }
  function difName(d) {
    if (typeof d === 'string' && d) return d;
    var m = { 0:'未定级', 1:'入门', 2:'普及-', 3:'普及/提高-', 4:'普及+/提高', 5:'提高+/省选-', 6:'省选/NOI-', 7:'NOI/NOI+/CTSC' };
    return m[d] || '未定级';
  }

  // 标签知识库：按洛谷标签名关键词匹配，给出可执行的解题步骤
  var TAG_KB = [
    { key: ['动态规划', 'DP', '状压', '树形 DP', '区间 DP', '背包'], title: '动态规划',
      steps: [
        '先定义状态 dp[i]（或 dp[i][j]）的确切含义：前 i 个元素/到格子 (i,j)/区间 [l,r] 的最优值，写成一句话再动笔。',
        '找转移来源：只依赖前面哪几个状态？把「最后一步」枚举出来，得到转移方程；注意顺序（01 背包体积倒序、完全背包正序）。',
        '确定初始化与边界：dp[0]、空串、非法状态用 -INF 还是 0，不能把「不可达」误写成 0。',
        '确定答案位置与遍历方向，检查是否需要滚动数组把空间降到 O(V)。'
      ],
      pit: '下标从 0 还是 1 混用；最大值初始化成 0 导致全负数据出错；转移顺序写反造成重复选取。',
      ch: [27, 28, 29, 30], kw: '动态规划 状态转移方程 C++' },
    { key: ['贪心'], title: '贪心',
      steps: [
        '把问题改写成「每一步选当前最优是否能导出全局最优」，先自己找一个反例尝试推翻贪心策略。',
        '常见实现是排序后扫描（按结束时间/性价比/左端点排序）或优先队列维护当前最优候选。',
        '若能证明交换论证或贪心选择性质即可放心写；若举出反例，立刻改 DP 或搜索。'
      ],
      pit: '只凭直觉不证贪心；排序比较函数写错或不稳定；同权重元素的处理顺序影响结果。',
      ch: [25, 26], kw: '贪心算法 排序 优先队列 C++' },
    { key: ['图论', '最短路', '最小生成树', 'Dijkstra', 'SPFA', 'Floyd', '拓扑排序', '网络流'], title: '图论',
      steps: [
        '先定点的编号与建图方式：无向边加两次、有向边加一次； n、m 较大用邻接表/前向星，不要开 n×n 矩阵。',
        '判重边、自环、起点终点重合、图不连通，确认最短路是单源还是任意两点、边权是否非负。',
        '边权非负用 Dijkstra + 优先队列；有负边用 SPFA/Bellman-Ford；点多边少且任意两点用 Floyd；DAG 依赖用拓扑排序。',
        '若求最小生成树，先想 Kruskal（排序边 + 并查集）还是 Prim，连通性不足时输出题面要求的提示。'
      ],
      pit: '忘记 dis[1]=0 或 dis 初始化 INF 过小；Dijkstra 不加 vis/不判过期堆节点；边权与点权搞混；long long 溢出。',
      ch: [34, 35, 36, 37], kw: '图论 Dijkstra Kruskal C++' },
    { key: ['搜索', '深度优先搜索', '广度优先搜索', 'DFS', 'BFS', '剪枝', '回溯'], title: '搜索',
      steps: [
        '先明确「状态」是什么：当前位置、已选集合、剩余步数；状态必须能唯一决定后续可行性。',
        'DFS 用于找全部方案/可行性，写清递归出口与回溯还原（现场恢复）；BFS 用于最少步数/最短距离，入队时标记 visited。',
        '数据稍大必须剪枝：可行性剪枝、最优性剪枝（当前代价已超答案）、重复状态去重（set/哈希）。',
        '若状态数爆炸，考虑记忆化搜索或转成 DP。'
      ],
      pit: '回溯忘记撤销标记；BFS 出队时才打 visited 导致重复入队；递归深度过大栈溢出。',
      ch: [31, 32, 33, 34], kw: 'DFS BFS 搜索 剪枝 C++' },
    { key: ['线段树', '树状数组', ' Fenwick', '区间修改', '区间查询'], title: '区间数据结构',
      steps: [
        '先判断操作类型：单点修改+区间和/最值用树状数组（写短、常数小）；区间修改+区间查询用线段树 + 懒标记。',
        '线段树写清 pushup（由子更新父）与 pushdown（懒标记下推），递归前先下推、修改后必回溯。',
        '树状数组下标从 1 开始，lowbit(i)=i&-i，区间和用前缀和相减。'
      ],
      pit: '懒标记未下推就继续递归；query 跨左右子树时没合并；树状数组忘记 +1 导致 i=0 死循环。',
      ch: [40, 41], kw: '线段树 树状数组 懒标记 C++' },
    { key: ['并查集'], title: '并查集',
      steps: [
        '先定「集合代表」的含义：连通块、等价类、还是「与根的关系」（带权并查集维护差值/奇偶）。',
        'find 做路径压缩，union 按秩或按大小合并；处理带权关系时在压缩路径时同步更新到根的权值。',
        'Kruskal 求最小生成树时，每次取最小边，两端不同集合才加入。'
      ],
      pit: 'find 后忘记更新父节点导致关系错；初始化 fa[i]=i 漏项；把「属于同一集合」写成「根相等」但中途改了根。',
      ch: [38], kw: '并查集 路径压缩 带权并查集 C++' },
    { key: ['二分', '二分答案', '分治'], title: '二分 / 分治',
      steps: [
        '判定答案是否具有单调性：「x 可行则所有比 x 更优/更差都可/不可」，满足才能二分答案。',
        '写 check(x) 时O(n) 或 O(n log n) 判定可行性，不要在里面真的构造完整方案。',
        '用左闭右闭 [l,r] 配 while(l<=r)，或左闭右开 [l,r) 配 while(l<r)，全程只用一种写法；最后验证返回值是 l 还是 r。',
        '分治题先定「区间中点如何拆」「合并两个子答案要多少信息」。'
      ],
      pit: 'mid=(l+r)/2 溢出（用 l+(r-l)/2）；check 写反；边界 l=0、r=1e9 时死循环。',
      ch: [24, 25], kw: '二分答案 check 二分查找 C++' },
    { key: ['前缀和', '差分', '哈希', '字符串哈希'], title: '前缀和 / 差分 / 哈希',
      steps: [
        '静态区间求和先想前缀和 s[i]=s[i-1]+a[i]，查询 [l,r] 为 s[r]-s[l-1]，下标从 1 开始。',
        '多次对区间整体加同一个值、最后问单点或全数组，用差分数组：d[l]+=v, d[r+1]-=v，最后前缀和还原。',
        '二维问题用二维前缀和/二维差分，注意容斥四项符号；字符串快速比较用无符号 long long 双哈希降低冲突。'
      ],
      pit: 's[l-1] 在 l=0 时越界；差分 r+1 不判断 n+1；前缀和不用 long long 溢出。',
      ch: [10, 11, 12], kw: '前缀和 差分 字符串哈希 C++' },
    { key: ['排序', '贪心', '中位数'], title: '排序',
      steps: [
        '先想清楚排序关键字是什么，是否双关键字（先按 a 升序，a 相等再按 b 降序）。',
        '比较函数必须满足严格弱序：相等时必须返回 false，不能写 <=，否则 sort 可能崩。',
        '需要保留原顺序时用 stable_sort 或给元素附原下标；只需第 k 小/大用 nth_element 可降到平均 O(n)。'
      ],
      pit: 'cmp 写 <=；排序后下标与原始编号失联；O(n²) 算法在 n=1e5 超时。',
      ch: [15, 22, 23], kw: 'sort 排序 自定义比较函数 C++' },
    { key: ['字符串', 'KMP', 'Trie', '字典树', 'AC 自动机', '回文'], title: '字符串',
      steps: [
        '字符下标与边界先统一：用 cin >> s 读无空格串，含空格用 getline；注意字符是 char 还是数字字符需 -0。',
        '单模式串匹配用 KMP（next 数组），多模式串用 Trie/AC 自动机，回文串用中心扩展或 Manacher。',
        '若只需统计字符频次/判断重排，用 26 或 128 大小计数数组，别急着上复杂数据结构。'
      ],
      pit: 'getline 前没吃掉上一行换行符；数组只开 26 却处理大小写/ASCII；next 数组下标从 0 还是 1 混用。',
      ch: [13, 45], kw: '字符串 KMP Trie C++' },
    { key: ['数学', '数论', '组合数学', '质数', '欧拉函数', 'gcd', '快速幂', '逆元', '高精度', '进制'], title: '数学 / 数论 / 高精度',
      steps: [
        '先做代数化简再写代码，能约分/取模就别算大整数；涉及除法取模需转逆元（模数为质数用费马小定理）。',
        '质数判定用试除到 sqrt(n) 或埃氏筛；gcd/最小公倍数用 std::gcd 与 a/gcd*b；快速幂用二分幂 O(log b)。',
        '高精度加减乘除按竖式模拟：用字符串或数组存低位在前，逐位处理进位/借位，最后去前导零。',
        '组合数要预处理阶乘与逆元，或打杨辉三角；注意 n 很大但模数是小质数时考虑 Lucas 定理。'
      ],
      pit: 'int 溢出（中间乘法先转 long long）；模数为 1 或 0；高精度减法被减数更小未先比大小；除以 0 未判。',
      ch: [42, 43, 44], kw: '数论 快速幂 高精度 C++' },
    { key: ['枚举', '暴力', '分类讨论', '构造'], title: '枚举 / 构造',
      steps: [
        '先算复杂度上界：n≤20 可子集枚举/状态压缩，n≤100 可 O(n³)，n≤1e5 必须降到 O(n log n)。',
        '枚举时缩小范围（枚举较小的那个量、利用和为定值反推另一个量），配合单调性/双指针去一层循环。',
        '构造题先找必要条件（奇偶、总和、最大值限制），再设计满足不变量的构造方案，最后回代验证输出格式。',
        '分类讨论要按互斥且完备的标准划分，逐类检查边界（0、1、全相等、极端值）。'
      ],
      pit: '漏掉 0 或负数边界；构造方案不满足输出格式要求；多解题没输出任意合法解而是固定输出一组。',
      ch: [18, 19], kw: '枚举 暴力 构造法 C++' },
    { key: ['模拟'], title: '模拟',
      steps: [
        '按题目叙述的顺序建状态变量，把每一条规则逐字翻译成一次状态更新，不要跳步「心算优化」。',
        '把输入输出格式、每行末尾空格、大小写、换行逐条核对；样例先手算一遍再对程序输出。',
        '若涉及循环过程（如轮转、日期推进、队列操作），先确认终止条件与最大循环次数，防止死循环。'
      ],
      pit: '题意细节漏读（含/不含端点、从 0 还是 1 计数）；循环边界差一；字符串与整数混读出错。',
      ch: [0, 1, 2, 3, 4], kw: '模拟 循环 分支 C++' },
    { key: ['栈', '队列', '链表', '堆', '优先队列', '数据结构'], title: '基础数据结构',
      steps: [
        '根据「插入/删除/查询发生在哪一端」选结构：后进先出用栈，先进先出用队列，动态取最值用优先队列。',
        '表达式/括号匹配用栈；单调栈求「左/右第一个更大/更小」；单调队列维护滑动窗口最值。',
        '链表题画图标出前驱与指针改接顺序，先接新节点再断旧链，避免丢链。'
      ],
      pit: '栈空/队空未判断；单调队列队头过期元素未弹出；链表 head 更新与空表特判遗漏。',
      ch: [10, 11, 16, 17, 18], kw: '栈 队列 链表 单调栈 C++' },
    { key: ['树', '二叉树', 'LCA', '树上差分'], title: '树',
      steps: [
        '先定树的存储（邻接表/链式前向星）与遍历（递归 DFS 或 BFS 防栈溢出）。',
        '求子树和/直径/深度用一次或两次 DFS；两点距离与最近公共祖先用倍增 LCA 或 Tarjan。',
        '树上路径整体加值、单点查询用树上差分：对 u、v 加，对 lca、fa[lca] 减，最后自底向上求和。'
      ],
      pit: '无根树忘记任意选一个根；递归深度 1e5 爆栈；LCA 倍增表只开到 log(n) 不足。',
      ch: [37, 38, 39], kw: '二叉树 LCA 树上差分 C++' }
  ];

  // 标题关键词 → 具体建模提示
  var KW_KB = [
    ['回文', '回文串可从中心向两边扩展（奇偶长度各一次），或统计字符频次判断能否重排成回文；DP 区间 [l,r] 可判子串回文。'],
    ['矩阵|网格|方格|棋盘', '把二维坐标 (i,j) 映射成一维下标 i*m+j，注意四方向移动的边界判断；路径计数常用 DP，连通块用 BFS/DFS。'],
    ['排序|第 ?[kK]|中位数|次序', '先确认是稳定排序还是任意排序；第 k 大/小可排序后直接取，也可用 nth_element 或计数排序优化。'],
    ['区间|子段|连续', '连续子段和优先想前缀和与最大子段和 DP；带修改的区间查询上线段树/树状数组；定长窗口用双指针或单调队列。'],
    ['背包|体积|重量|价值', '01 背包体积倒序枚举，完全背包正序；多重背包先二进制拆分再按 01 做，或单调队列优化到 O(nV)。'],
    ['最短路|距离|路径', '先判边权正负：非负走 Dijkstra，负边走 SPFA，任意两点走 Floyd；输出路径需额外记录前驱 pre[]。'],
    ['括号|表达式|合法', '括号合法性用计数器（左 +1 右 -1，任意时刻不为负，末尾为 0）；表达式求值用双栈或递归下降解析优先级。'],
    ['日期|时间|日历|闰年', '闰年规则：能被 400 整除，或能被 4 整除但不能被 100 整除；月份天数表注意 2 月，跨年时先算整年天数。'],
    ['二进制|位运算|异或|位', '异或有 a^a=0、a^0=a 与可交换性；lowbit 取最低位 1；状态压缩用 1<<i 表示第 i 个元素是否被选。'],
    ['质数|素数|因数|因子|约数', '试除到 sqrt(n)；求所有因子可枚举到 sqrt(n) 成对加入；质因数分解先筛质数表再试除。'],
    ['gcd|最大公因数|最小公倍数', '用 std::gcd，lcm = a / gcd(a,b) * b（先除后乘防溢出）。'],
    ['计数|方案|多少种|个数', '先判是否可组合计数（乘法原理）、是否需去重；答案可能很大，看清题面是否要求对某数取模。'],
    ['最大|最小|最优|最少|最多', '最值题先区分「求最优值」还是「求最优方案」，前者可贪心/DP，后者还需记录转移路径。'],
    ['字符串|子串|子序列', '子序列不要求连续（双指针/DP），子串必须连续（滑动窗口/KMP/哈希）；看清大小写与空串。'],
    ['连通|联通|割点|桥', '无向图连通块用 DFS/并查集；割点/桥用 Tarjan 的 dfn 与 low 数组。'],
    ['树|节点|叶子|深度', '树边数 = 点数 - 1；根节点深度通常记 0 或 1 按题面；遍历时注意别用 visited 回走父节点。'],
    ['循环|周期|取模|mod', '周期问题先找最小循环节再取模；大数取模可逐位读逐位更新，避免先存下整个大数。'],
    ['高精度|大整数|大数', '用字符串读入按位竖式运算，低位在前便于进位；减法先比较两数大小决定符号，结束去掉前导零。'],
    ['统计|频率|出现次数', '用 unordered_map / 计数数组统计；若键范围小优先数组，更快且不会哈希退化。'],
    ['模拟|操作|游戏|过程', '把状态转移写成独立函数，每步打印/核对一次中间状态，样例手算与程序输出逐行对照。']
  ];

  var DIFF_STARS = function (d) {
    var n = Math.max(0, Math.min(7, Number(d) || 0));
    return '★'.repeat(n) + '☆'.repeat(Math.max(0, 7 - n));
  };

  // 依据本地教程章节号找章节名
  function chapterName(chapters, w) {
    if (!chapters || w == null) return '';
    for (var i = 0; i < chapters.length; i++) if (chapters[i].w === Number(w)) return chapters[i].name;
    return '';
  }

  // 依据标签/标题推荐相关教程章节
  function recommendChapters(kb, title, tagNames) {
    var s = title + ' ' + tagNames.join(' ');
    for (var i = 0; i < KW_KB.length; i++) {
      if (new RegExp(KW_KB[i][0]).test(s)) {
        for (var t = 0; t < TAG_KB.length; t++) {
          if (TAG_KB[t].kw.indexOf(KW_KB[i][1].split(' ')[0]) >= 0) return TAG_KB[t].ch;
        }
      }
    }
    return kb ? kb.ch : [];
  }

  function matchKb(tagNames, title) {
    var s = title + ' ' + tagNames.join(' ');
    var hits = [];
    for (var i = 0; i < TAG_KB.length; i++) {
      var kb = TAG_KB[i];
      for (var j = 0; j < kb.key.length; j++) {
        if (s.toLowerCase().indexOf(String(kb.key[j]).toLowerCase()) >= 0) { hits.push(kb); break; }
      }
    }
    return hits;
  }

  // 生成单题指导（返回 HTML 字符串）
  function buildGuide(info) {
    // info: {id,title,cat,yr,mo,lvl,dif,rate,tags:[names],w,chapters,onJump(w)}
    var tagNames = info.tags || [];
    var hits = matchKb(tagNames, info.title);
    if (!hits.length) hits = [TAG_KB[TAG_KB.length - 2]]; // 兜底：模拟/枚举
    var main = hits[0];
    var pid = String(info.id || '');
    var url = /^[A-Z]{1,3}[0-9]{1,6}$/i.test(pid) ? 'https://www.luogu.com.cn/problem/' + pid : '';
    var solUrl = url ? 'https://www.luogu.com.cn/problem/solution/' + pid : '';
    var disUrl = url ? 'https://www.luogu.com.cn/discuss/problem/' + pid : '';

    var meta = [];
    if (info.cat) meta.push(esc(info.cat) + (info.yr ? ' ' + info.yr : '') + (info.mo ? '.' + String(info.mo).padStart(2, '0') : '') + (info.lvl ? ' ' + esc(info.lvl) : ''));
    meta.push('难度：' + esc(difName(info.dif)) + ' ' + DIFF_STARS(info.dif));
    if (info.rate) meta.push('洛谷 AC 率：' + info.rate + '%');

    var html = '<div class="guide-box">';
    html += '<div class="guide-head"><b>解题指导 · 只给思路，不直接出答案</b>' +
            '<span class="guide-meta">' + meta.join('　|　') + '</span></div>';
    html += '<div class="guide-tags">' + (tagNames.length ? tagNames.map(function (t) { return '<span class="guide-tag">' + esc(t) + '</span>'; }).join('') : '<span class="guide-tag">未标注考点</span>') + '</div>';

    // ① 读题
    html += '<div class="guide-sec"><h4>① 读题与建模</h4><p>标题：<b>' + esc(stripPrefix(info.title)) + '</b>。' +
      '先圈出三个信息：<b>输入规模</b>（决定复杂度上限，n≤1e3 可 O(n²)，n≤1e5 需 O(n log n)）、<b>输出要求</b>（最优值 / 方案数 / 构造方案 / 是否取模）、<b>特殊约束</b>（是否允许重复、是否要保证字典序、是否有多解）。' +
      '把题面的「自然语言」改写成一个可计算的模型：输入是什么数组/图/串，要求在该模型上求什么。</p></div>';

    // ② 考点与教程
    var chs = [];
    if (info.w != null && info.chapters) {
      var cn = chapterName(info.chapters, info.w);
      if (cn) chs.push({ w: Number(info.w), name: cn });
    }
    var rec = recommendChapters(main, info.title, tagNames);
    if (info.chapters) {
      for (var r = 0; r < rec.length && chs.length < 3; r++) {
        var exists = false;
        for (var c = 0; c < chs.length; c++) if (chs[c].w === rec[r]) exists = true;
        if (!exists) { var rn = chapterName(info.chapters, rec[r]); if (rn) chs.push({ w: rec[r], name: rn }); }
      }
    }
    html += '<div class="guide-sec"><h4>② 考点定位与配套教程</h4><p>' +
      (tagNames.length ? '洛谷真实考点为 <b>' + tagNames.map(esc).join('、') + '</b>，主考点是 <b>' + esc(main.title) + '</b>。' : '本题主考点按题面判断为 <b>' + esc(main.title) + '</b>。') +
      (chs.length ? '先看对应教程再动笔：' + chs.map(function (x) {
        return '<button class="guide-ch" data-guide-ch="' + x.w + '">第 ' + x.w + ' 章 · ' + esc(x.name) + '</button>';
      }).join(' ') : '') + '</p></div>';

    // ③ 详细思路（按命中的知识库逐条展开）
    for (var h = 0; h < Math.min(hits.length, 3); h++) {
      var kb = hits[h];
      html += '<div class="guide-sec"><h4>③ ' + (h === 0 ? '' : '补充 · ') + esc(kb.title) + '思路</h4><ol>';
      for (var st = 0; st < kb.steps.length; st++) html += '<li>' + esc(kb.steps[st]) + '</li>';
      html += '</ol></div>';
    }

    // ④ 标题特征提示
    var tips = [];
    for (var k = 0; k < KW_KB.length; k++) {
      if (new RegExp(KW_KB[k][0]).test(info.title)) tips.push(KW_KB[k][1]);
      if (tips.length >= 3) break;
    }
    if (tips.length) {
      html += '<div class="guide-sec"><h4>④ 本题特征提示</h4><ul>';
      for (var tp = 0; tp < tips.length; tp++) html += '<li>' + esc(tips[tp]) + '</li>';
      html += '</ul></div>';
    }

    // ⑤ 易错与自检
    html += '<div class="guide-sec"><h4>⑤' + (tips.length ? ' ' : '') + '易错点与自检清单</h4>' +
      '<p class="guide-pit">⚠ ' + esc(main.pit) + '</p>' +
      '<p>写完先自测：① 手算样例并逐行对输出；② 检查 n=1、全 0、全相同、最大值/最小值等边界；③ 用题面样例点「样例测试」；④ 若 WA，先打印中间状态定位是第一处转移还是输出格式出错，再看别人的题解对照思路。</p></div>';

    html += '<div class="guide-links">' +
      (url ? '<a class="media-btn" href="' + url + '" target="_blank" rel="noopener">洛谷题面</a>' : '') +
      (solUrl ? '<a class="media-btn primary" href="' + solUrl + '" target="_blank" rel="noopener">洛谷题解（他人 AC 思路）</a>' : '') +
      (disUrl ? '<a class="media-btn" href="' + disUrl + '" target="_blank" rel="noopener">洛谷讨论</a>' : '') +
      (main.kw ? '<a class="media-btn" href="https://search.bilibili.com/all?keyword=' + encodeURIComponent(main.kw) + '" target="_blank" rel="noopener">B 站搜讲解</a>' : '') +
      '</div>';
    html += '<div class="guide-foot">说明：洛谷题解正文需登录洛谷查看，本站不搬运他人题解与 AC 代码；本指导只提供可落地的解题思路，代码请自行完成再提交评测。</div>';
    html += '</div>';
    return html;
  }

  window.KjmGuide = {
    build: buildGuide,
    difName: difName,
    stripPrefix: stripPrefix,
    chapters: []
  };
})();
