/* kjm 教程：按章节主题匹配的 Canvas 算法动画库（独立实例，不依赖媒体区） */
(function () {
  'use strict';
  var C = {
    bg: '#0b1220', panel: '#142036', line: '#2a3b57', text: '#d9e3f2',
    dim: '#8296b4', accent: '#5aa9ff', gold: '#ffd166', green: '#4ade80', red: '#f87171'
  };
  function rect(g, x, y, w, h, fill, stroke, r) {
    g.beginPath();
    if (r && g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h);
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
  function box(g, x, y, w, h, s, hi, sub) {
    rect(g, x, y, w, h, hi === 1 ? C.gold : (hi === 2 ? C.green : '#1e3a5f'),
      hi === 1 ? C.gold : (hi === 2 ? C.green : C.line), 6);
    txt(g, s, x + w / 2, y + h / 2 - (sub ? 8 : 0), hi === 1 ? '#0b1220' : C.text, 13, 'center');
    if (sub) txt(g, sub, x + w / 2, y + h / 2 + 11, hi === 1 ? '#0b1220' : C.dim, 11, 'center');
  }
  function mk(init, step, draw) {
    var s = JSON.parse(JSON.stringify(init)), frames = [];
    var snap0 = JSON.parse(JSON.stringify(s));
    frames.push({ title: snap0.title || '初始状态', desc: snap0.desc || '', draw: function (g) { draw(g, snap0); } });
    var guard = 0;
    while (s.done !== true && guard++ < 90) {
      if (!step(s)) break;
      var snap = JSON.parse(JSON.stringify(s));
      frames.push({ title: snap.title || ('第 ' + frames.length + ' 步'), desc: snap.desc || '',
        draw: function (g) { draw(g, snap); } });
    }
    return frames;
  }

  /* ---------- 1. 编译运行流程 ---------- */
  function flow() {
    return mk(
      { i: -1, title: '从 .cpp 到 .exe', desc: '写好的源码要经过四步才能变成可执行程序。',
        stages: [
          ['① 预处理', '#include 展开头文件，#define 宏替换，删注释'],
          ['② 编译', '检查语法，翻译成汇编代码（报错大多在这一步）'],
          ['③ 汇编', '汇编代码转成机器指令 .obj'],
          ['④ 链接', '把库函数与多个 .obj 合并成 .exe'],
          ['⑤ 运行', '操作系统加载程序，从 main() 第一行开始执行']
        ] },
      function (s) {
        s.i++;
        if (s.i >= s.stages.length) { s.done = true; return false; }
        s.title = s.stages[s.i][0];
        s.desc = s.stages[s.i][1];
        return true;
      },
      function (g, s) {
        txt(g, 'C++ 程序从源码到运行', 28, 40, C.accent, 16);
        for (var i = 0; i < 5; i++) {
          var x = 28 + i * 172;
          box(g, x, 90, 150, 62, s.stages[i][0], i === s.i ? 1 : (i < s.i ? 2 : 0));
          if (i < 4) arrow(g, x + 152, 121, x + 170, 121, i < s.i ? C.green : C.line);
        }
        if (s.i >= 0) {
          rect(g, 28, 200, 844, 96, '#111c30', C.line, 8);
          txt(g, s.stages[s.i][1], 48, 235, C.gold, 15);
          txt(g, '当前阶段：' + (s.i + 1) + ' / 5', 48, 270, C.dim, 12);
        }
        txt(g, 'main.cpp  →  main.i  →  main.s  →  main.obj  →  main.exe', 28, 330, C.dim, 12);
      }
    );
  }

  /* ---------- 2. 变量与内存 ---------- */
  function variable() {
    return mk(
      { i: -1, title: '变量是带名字的内存格子', desc: '声明变量时向内存申请一块空间，赋值就是往格子里写数据。',
        cells: [['int a', '未初始化', '?'], ['int b', '未初始化', '?'], ['double c', '未初始化', '?']],
        ops: [
          ['int a = 10;', 0, '10', '在内存里开 4 字节的 int 格子 a，写入 10'],
          ['int b = a + 5;', 1, '15', '先读 a=10，算 10+5=15，再写入 b'],
          ['a = a + 1;', 0, '11', '读取旧值 10，加 1 后覆盖 a，不是数学等式'],
          ['double c = a / 2.0;', 2, '5.5', '2.0 是浮点，结果是 5.5；若写 a/2 则是整数除法 5']
        ] },
      function (s) {
        s.i++;
        if (s.i >= s.ops.length) { s.done = true; return false; }
        var op = s.ops[s.i];
        s.cells[op[1]][1] = op[2];
        s.title = op[0]; s.desc = op[3]; s.hi = op[1];
        return true;
      },
      function (g, s) {
        txt(g, '内存（每个变量占一段连续字节）', 28, 44, C.accent, 15);
        for (var i = 0; i < s.cells.length; i++) {
          var x = 28 + i * 280;
          box(g, x, 80, 255, 84, s.cells[i][0] + ' = ' + s.cells[i][2], s.hi === i ? 1 : 0,
            s.cells[i][0].indexOf('double') === 0 ? '8 字节 · 浮点' : '4 字节 · 整数');
        }
        if (s.i >= 0) {
          rect(g, 28, 200, 844, 90, '#111c30', C.line, 8);
          txt(g, '执行：' + s.ops[s.i][0], 48, 232, C.gold, 15);
          txt(g, s.ops[s.i][3], 48, 266, C.text, 13);
        }
        txt(g, '易错：int a, b; 未赋值时里面是随机垃圾值，必须先初始化再读。', 28, 330, C.dim, 12);
      }
    );
  }

  /* ---------- 3. 选择结构 ---------- */
  function branch() {
    return mk(
      { i: -1, title: 'if / else 二选一', desc: '条件为真走 if 分支，为假走 else 分支；两条路只走一条。',
        xs: [3, 8, -2, 15, 0], log: [] },
      function (s) {
        s.i++;
        if (s.i >= s.xs.length) { s.done = true; return false; }
        var x = s.xs[s.i], ok = x > 5;
        s.cur = x; s.ok = ok;
        s.desc = 'x = ' + x + '，判断 x > 5 → ' + (ok ? '真，执行 if 分支：输出「较大」' : '假，执行 else 分支：输出「不大」');
        s.title = '第 ' + (s.i + 1) + ' 次判断：x = ' + x;
        s.log.push((ok ? 'if' : 'else') + '(' + x + ')');
        return true;
      },
      function (g, s) {
        txt(g, 'if (x > 5) { ... } else { ... }', 28, 42, C.accent, 15);
        box(g, 330, 66, 240, 48, 'x > 5 ?', s.i < 0 ? 0 : (s.ok ? 1 : 2));
        arrow(g, 400, 116, 230, 168, C.green); txt(g, '真', 300, 136, C.green, 12);
        arrow(g, 500, 116, 670, 168, C.gold); txt(g, '假', 590, 136, C.gold, 12);
        box(g, 90, 170, 280, 74, 'if 分支', s.ok ? 1 : 0, 'cout << "较大";');
        box(g, 530, 170, 280, 74, 'else 分支', !s.ok && s.i >= 0 ? 1 : 0, 'cout << "不大";');
        if (s.i >= 0) {
          txt(g, '当前 x = ' + s.cur + ' → 走 ' + (s.ok ? 'if' : 'else'), 28, 290, C.gold, 14);
          txt(g, '顺序记录：' + s.log.join('  →  '), 28, 325, C.dim, 12);
        }
      }
    );
  }

  /* ---------- 4. 循环执行 ---------- */
  function loop() {
    return mk(
      { i: 0, sum: 0, title: 'for 循环：从 1 加到 5', desc: '每次循环做三件事：判条件 → 执行循环体 → 更新控制变量。', log: [] },
      function (s) {
        if (s.i > 5) { s.done = true; return false; }
        s.cond = s.i <= 5;
        if (!s.cond) { s.title = '条件 i<=5 不成立，退出循环'; s.desc = '最终 sum = ' + s.sum + '。循环外的代码现在才开始执行。'; return true; }
        s.sum += s.i;
        s.log.push('i=' + s.i + ' → sum=' + s.sum);
        s.title = '第 ' + s.i + ' 轮：i = ' + s.i;
        s.desc = 'i <= 5 成立 → sum += ' + s.i + ' 得 ' + s.sum + '，然后执行 i++。';
        s.i++;
        return true;
      },
      function (g, s) {
        txt(g, 'for (int i = 1; i <= 5; i++) sum += i;', 28, 42, C.accent, 15);
        box(g, 28, 80, 220, 68, '控制变量 i = ' + Math.min(s.i, 6), s.cond ? 1 : 2, '条件 i <= 5');
        box(g, 330, 80, 220, 68, '累加器 sum = ' + s.sum, 2);
        arrow(g, 250, 114, 326, 114, C.accent);
        txt(g, 'sum += i', 255, 96, C.gold, 11);
        for (var k = 1; k <= 5; k++) {
          var x = 28 + (k - 1) * 164;
          box(g, x, 190, 148, 60, 'i=' + k, k < s.i ? 2 : (k === s.i ? 1 : 0), k <= s.i ? '已加 ' + k : '待执行');
        }
        txt(g, '执行轨迹：' + (s.log.length ? s.log.join('  →  ') : '尚未开始'), 28, 300, C.dim, 12);
        txt(g, '易错：for 里漏写 i++ 会死循环；循环变量作用域在 for 内部，出去后用不了。', 28, 338, C.dim, 12);
      }
    );
  }

  /* ---------- 5. 数组与下标 ---------- */
  function array() {
    return mk(
      { i: 0, title: '一维数组：连续的格子', desc: 'a[0] 到 a[4] 在内存里紧挨着，下标从 0 开始。',
        a: [12, 25, 8, 31, 17], log: [] },
      function (s) {
        if (s.i >= 5) { s.done = true; return false; }
        var k = s.i;
        s.title = '访问 a[' + k + '] = ' + s.a[k];
        s.desc = '地址 = 起始地址 + ' + k + ' × sizeof(int)，所以按下标访问是 O(1)；循环求和正在累加第 ' + k + ' 个元素。';
        s.sum = (s.sum || 0) + s.a[k];
        s.log.push('a[' + k + ']=' + s.a[k]);
        s.i++;
        return true;
      },
      function (g, s) {
        txt(g, 'int a[5] = {12, 25, 8, 31, 17};   // 下标 0 ~ 4', 28, 42, C.accent, 15);
        for (var k = 0; k < 5; k++) {
          var x = 28 + k * 164;
          box(g, x, 82, 148, 76, String(s.a[k]), k === s.i - 1 ? 1 : (k < s.i ? 2 : 0), 'a[' + k + ']');
          txt(g, '+' + (k * 4) + 'B', x + 74, 176, C.dim, 11, 'center');
        }
        if (s.i > 0) {
          rect(g, 28, 205, 844, 66, '#111c30', C.line, 8);
          txt(g, '正在累加：' + s.log.join(' + ') + ' = ' + s.sum, 48, 238, C.gold, 14);
        }
        txt(g, '易错：数组越界 a[5] 不会报错，但会改坏相邻内存；遍历写到 i < n，不是 i <= n。', 28, 320, C.dim, 12);
      }
    );
  }

  /* ---------- 6. 字符串与 '\\0' ---------- */
  function stringAnim() {
    return mk(
      { i: 0, title: '字符数组与字符串结束符', desc: 'C 风格 char 数组靠末尾的 \\0 判断字符串结束。',
        s: ['C', '+', '+', '\\0', '', '', ''], log: [] },
      function (s) {
        if (s.i >= 5) { s.done = true; return false; }
        var ops = [
          ['char s[8] = "C++";', '自动在末尾补\\0，未用的格子是随机值'],
          ['strlen(s)', '从下标 0 数到 \\0 之前，共 3 个字符（不含 \\0）'],
          ["s[3] = 'X'", '把 \\0 覆盖掉后，strlen 会继续往后数，产生越界读'],
          ["s[3] = '\\0'", '手动补回 \\0，字符串重新在下标 3 结束'],
          ['string t = s;', 'C++ 的 string 自己管长度，不用手动补 \\0，也能直接 + 拼接']
        ];
        s.title = ops[s.i][0]; s.desc = ops[s.i][1];
        if (s.i === 2) s.s[3] = 'X';
        if (s.i === 3) s.s[3] = '\\0';
        s.i++;
        return true;
      },
      function (g, s) {
        txt(g, '字符数组 vs string', 28, 42, C.accent, 15);
        for (var k = 0; k < 7; k++) {
          var x = 28 + k * 118;
          box(g, x, 86, 106, 66, s.s[k] || '·', k === 3 ? 1 : (k < 3 ? 2 : 0), 's[' + k + ']');
        }
        txt(g, '遇到 \\0 才算字符串结束', 28, 180, C.gold, 13);
        if (s.i > 0) {
          rect(g, 28, 210, 844, 80, '#111c30', C.line, 8);
          txt(g, s.title, 48, 238, C.gold, 15);
          txt(g, s.desc, 48, 270, C.text, 13);
        }
        txt(g, '读整行带空格用 getline(cin, s)；cin >> s 读到空格就停。', 28, 330, C.dim, 12);
      }
    );
  }

  /* ---------- 7. 函数调用栈 ---------- */
  function func() {
    return mk(
      { i: -1, title: '函数调用：栈帧压入与弹出', desc: '每调用一次函数，就在调用栈顶上压一个独立栈帧，形参是实参的副本。',
        stack: [], ops: [
          ['调用 swap(a, b)', 'push', 'main 栈帧暂停，把实参 a=3、b=7 复制给形参 x、y'],
          ['执行 swap 内部', 'push', 'swap 栈帧：x=3, y=7，在独立空间交换，不影响 main 的 a、b'],
          ['return 回到 main', 'pop', 'swap 栈帧弹出，局部变量销毁；main 的 a、b 仍是 3、7'],
          ['改用引用 swap(int &x, int &y)', 'push', '引用绑定同一块内存，交换 x、y 就等于交换 a、b'],
          ['return', 'pop', '函数返回，栈帧释放，a=7、b=3']
        ] },
      function (s) {
        s.i++;
        if (s.i >= s.ops.length) { s.done = true; return false; }
        var op = s.ops[s.i];
        if (op[1] === 'push') s.stack.push(op[0]); else s.stack.pop();
        s.a = s.i >= 3 ? 7 : 3; s.b = s.i >= 3 ? 3 : 7;
        s.title = op[0]; s.desc = op[2];
        return true;
      },
      function (g, s) {
        txt(g, '调用栈（先进后出，栈顶在上）', 28, 42, C.accent, 15);
        for (var i = s.stack.length - 1; i >= 0; i--) {
          var y = 80 + (s.stack.length - 1 - i) * 64;
          box(g, 40, y, 420, 52, s.stack[i], i === s.stack.length - 1 ? 1 : 0);
        }
        box(g, 520, 100, 150, 74, 'main: a=' + s.a, s.i >= 3 && s.i <= 4 ? 2 : 0);
        box(g, 700, 100, 150, 74, 'main: b=' + s.b, s.i >= 3 && s.i <= 4 ? 2 : 0);
        txt(g, '值传递：改形参不改实参', 520, 210, C.dim, 12);
        txt(g, '引用传递（&）：改形参=改实参', 520, 236, C.green, 12);
        rect(g, 28, 280, 844, 64, '#111c30', C.line, 8);
        txt(g, s.desc, 44, 312, C.gold, 13);
      }
    );
  }

  /* ---------- 8. 递归调用栈 ---------- */
  function recursion() {
    return mk(
      { i: 0, title: '递归：先递下去，再归回来', desc: 'fact(4) 层层调用直到 fact(1) 触底，再逐层返回相乘。',
        call: [], ret: [] },
      function (s) {
        if (s.i <= 4) {
          s.call.push('fact(' + (5 - s.i) + ')');
          s.title = '递：调用 fact(' + (5 - s.i) + ')';
          s.desc = (5 - s.i) + ' > 1，继续调用 fact(' + (4 - s.i) + ')，当前层暂时挂起。';
          s.i++;
          return true;
        }
        if (s.ret.length < 4) {
          var k = s.ret.length + 1;
          s.ret.push('fact(' + k + ')=' + k);
          s.title = '归：fact(' + k + ') = ' + k;
          s.desc = '触底 fact(1)=1 后逐层返回：fact(' + k + ') = ' + k + ' × fact(' + (k - 1) + ') = ' + k + '。';
          return true;
        }
        s.done = true; return false;
      },
      function (g, s) {
        txt(g, '递归调用栈：fact(n) = n × fact(n-1)', 28, 42, C.accent, 15);
        for (var i = 0; i < s.call.length; i++) {
          var x = 28 + i * 164;
          box(g, x, 84, 148, 60, s.call[i], i === s.call.length - 1 ? 1 : 0, '等待下层返回');
        }
        txt(g, '返回顺序：' + (s.ret.length ? s.ret.join('  ←  ') : '还没触底'), 28, 200, C.green, 13);
        txt(g, '三要素：① 边界 fact(1)=1　② 递推式 n×fact(n-1)　③ 每层规模变小', 28, 260, C.gold, 13);
        txt(g, '易错：缺边界 → 栈溢出；n 太大 → 递归深度超限，改循环或记忆化。', 28, 320, C.dim, 12);
      }
    );
  }

  /* ---------- 9. 排序：冒泡与快排 ---------- */
  function sortAnim() {
    return mk(
      { a: [5, 2, 8, 3, 7, 1], i: 0, j: 0, mode: 'bubble', title: '冒泡排序：相邻两两比较',
        desc: '每轮把当前未排好部分的最大值「冒」到末尾。' },
      function (s) {
        var n = s.a.length;
        if (s.i >= n - 1) {
          if (s.mode === 'bubble') { s.mode = 'quick'; s.i = 0; s.j = 0; s.a = [5, 2, 8, 3, 7, 1];
            s.title = '快速排序：选基准 + 分区'; s.desc = '取最右元素 1 为基准，用双指针把 < 基准的放左边、> 基准的放右边。';
            s.log = []; s.pivot = 1; s.lo = 0; s.hi = n - 1; s.p = 0; return true; }
          s.done = true; return false;
        }
        if (s.mode === 'bubble') {
          if (s.j >= n - 1 - s.i) { s.i++; s.j = 0; return true; }
          var x = s.a[s.j], y = s.a[s.j + 1];
          s.cmp = [s.j, s.j + 1];
          if (x > y) { s.a[s.j] = y; s.a[s.j + 1] = x; s.desc = 'a[' + s.j + ']=' + x + ' > a[' + (s.j + 1) + ']=' + y + '，交换'; }
          else s.desc = 'a[' + s.j + ']=' + x + ' <= a[' + (s.j + 1) + ']=' + y + '，不换';
          s.title = '冒泡：第 ' + (s.i + 1) + ' 轮，比较下标 ' + s.j + ' 和 ' + (s.j + 1);
          s.j++;
          return true;
        }
        // 简化快排单趟 partition 演示
        if (s.step2 === undefined) s.step2 = 0;
        var pv = s.a[s.hi];
        if (s.step2 === 0) { s.pivot = pv; s.p = s.lo; s.step2 = 1; s.title = '选基准 pivot = ' + pv; s.desc = '把小于基准的交换到左侧区间 [lo, p-1]。'; return true; }
        if (s.p < s.hi) {
          var cur = s.a[s.p];
          if (cur <= pv) { s.desc = 'a[' + s.p + ']=' + cur + ' <= ' + pv + '，留在左区，p++'; s.p++; }
          else { s.desc = 'a[' + s.p + ']=' + cur + ' > ' + pv + '，先放着，等会儿换到右边'; s.p++; }
          s.cmp = [s.p - 1, s.hi];
          s.title = '扫描 p = ' + s.p + '，基准 = ' + pv;
          return true;
        }
        s.done = true; return false;
      },
      function (g, s) {
        txt(g, s.title, 28, 42, C.accent, 15);
        for (var k = 0; k < s.a.length; k++) {
          var x = 28 + k * 136;
          var hi = (s.cmp && s.cmp.indexOf(k) >= 0) ? 1 : (s.i >= 1 ? 2 : 0);
          box(g, x, 88, 120, 70, String(s.a[k]), hi, 'a[' + k + ']');
        }
        txt(g, s.desc, 28, 210, C.gold, 13);
        txt(g, '冒泡 O(n²) 稳定；快排平均 O(n log n) 不稳定，最坏 O(n²)（有序数组选端点基准）。', 28, 275, C.dim, 12);
        txt(g, '实际竞赛直接用 sort(a, a+n)，introsort 兼顾最坏情况。', 28, 312, C.dim, 12);
      }
    );
  }

  /* ---------- 10. 复杂度曲线 ---------- */
  function complexity() {
    return mk(
      { i: -1, title: '复杂度增长：n 一大差距就是生死', desc: '横轴是数据规模 n，纵轴是运行次数；曲线越平越好。',
        curves: [
          ['O(1)', 'hash 查找', 1, C.green], ['O(log n)', '二分查找', 2, C.accent],
          ['O(n)', '单次遍历', 3, C.gold], ['O(n log n)', 'sort 排序', 4, '#c084fc'],
          ['O(n²)', '双重循环', 5, C.red]
        ] },
      function (s) {
        s.i++;
        if (s.i >= s.curves.length) { s.done = true; return false; }
        s.title = s.curves[s.i][0] + '：' + s.curves[s.i][1];
        s.desc = 'n = 1e5 时约 ' + ['1 次', '≈17 次', '1e5 次', '≈1.7e6 次', '1e10 次（必 TLE）'][s.i] + '。';
        return true;
      },
      function (g, s) {
        txt(g, '时间复杂度量级对比（n = 1 ~ 10）', 28, 42, C.accent, 15);
        var x0 = 70, y0 = 310, sx = 76, sy = 22;
        g.strokeStyle = C.line; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x0, 70); g.lineTo(x0, y0); g.lineTo(x0 + 10 * sx, y0); g.stroke();
        for (var ci = 0; ci < 5; ci++) {
          var c = s.curves[ci], on = ci === s.i, past = ci < s.i;
          g.strokeStyle = c[3]; g.globalAlpha = on ? 1 : (past ? 0.5 : 0.15); g.lineWidth = on ? 3 : 1.5;
          g.beginPath();
          for (var n = 1; n <= 10; n++) {
            var val = [1, Math.log(n) * 2, n * 0.7, n * Math.log(n) * 0.55, n * n * 0.34][ci];
            var yy = y0 - Math.min(240, val * sy);
            if (n === 1) g.moveTo(x0 + n * sx, yy); else g.lineTo(x0 + n * sx, yy);
          }
          g.stroke(); g.globalAlpha = 1;
          txt(g, c[0] + ' ' + c[1], 540 + (ci % 2) * 160, 85 + Math.floor(ci / 2) * 42, c[3], 12);
        }
        txt(g, 'n', x0 + 10 * sx + 10, y0 + 12, C.dim, 12);
        if (s.i >= 0) txt(g, s.desc, 28, 345, C.gold, 13);
      }
    );
  }

  /* ---------- 11. 二分查找 ---------- */
  function binary() {
    return mk(
      { a: [2, 5, 8, 12, 16, 23, 38, 56, 72, 91], target: 38, l: 0, r: 9, title: '二分查找：有序数组折半',
        desc: '每轮取中点比较，一次排除一半，O(log n)。' },
      function (s) {
        if (s.l > s.r) { s.title = '没找到'; s.desc = '区间收缩为空，说明 target 不在数组中。'; s.done = true; return false; }
        var m = (s.l + s.r) >> 1;
        s.mid = m; s.val = s.a[m];
        if (s.val === s.target) { s.title = '找到！下标 ' + m; s.desc = 'a[' + m + '] = ' + s.target + '，共比较 ' + (s.step || 1) + ' 次（顺序查找要 7 次）。'; s.hit = true; s.done = true; return true; }
        if (s.val < s.target) { s.l = m + 1; s.desc = 'a[' + m + ']=' + s.val + ' < ' + s.target + '，答案只可能在右半边 → l = ' + s.l; }
        else { s.r = m - 1; s.desc = 'a[' + m + ']=' + s.val + ' > ' + s.target + '，答案只可能在左半边 → r = ' + s.r; }
        s.title = '第 ' + ((s.step = (s.step || 0) + 1)) + ' 轮：mid = ' + m;
        return true;
      },
      function (g, s) {
        txt(g, '在有序数组中查找 target = ' + s.target, 28, 42, C.accent, 15);
        for (var k = 0; k < s.a.length; k++) {
          var x = 28 + k * 84;
          var hi = (s.hit && k === s.mid) ? 1 : (k === s.mid ? 1 : ((k >= s.l && k <= s.r) ? 2 : 0));
          box(g, x, 90, 76, 62, String(s.a[k]), hi, String(k));
        }
        if (s.mid !== undefined) txt(g, '↑ mid = ' + s.mid + '，值 = ' + s.val, 28 + s.mid * 84, 175, C.gold, 12);
        txt(g, '当前区间 [l, r] = [' + s.l + ', ' + s.r + ']', 28, 230, C.green, 13);
        txt(g, s.desc, 28, 275, C.gold, 13);
        txt(g, '二分答案：对「可行性」二分（如跳石头最小距离），check(x) 单调即可。', 28, 330, C.dim, 12);
      }
    );
  }

  /* ---------- 12. 前缀和与差分 ---------- */
  function prefix() {
    return mk(
      { a: [3, 1, 4, 2, 5, 1], s: [0, 0, 0, 0, 0, 0, 0], d: [0, 0, 0, 0, 0, 0, 0],
        i: 0, title: '前缀和：O(1) 求区间和', desc: 's[i] = a[1] + ... + a[i]，则 [l, r] 的和 = s[r] - s[l-1]。' },
      function (s) {
        if (s.phase !== 'diff') {
          if (s.i <= 6) {
            if (s.i === 0) { s.s[0] = 0; s.title = '初始 s[0] = 0'; s.desc = '多开一个 s[0]=0，查询从 1 开始时 l-1=0 不会越界。'; s.i++; return true; }
            s.s[s.i] = s.s[s.i - 1] + s.a[s.i - 1];
            s.title = '构建 s[' + s.i + '] = s[' + (s.i - 1) + '] + a[' + (s.i - 1) + ']';
            s.desc = 's[' + s.i + '] = ' + s.s[s.i - 1] + ' + ' + s.a[s.i - 1] + ' = ' + s.s[s.i] + '；查询 [2,5] = s[5]-s[1] = ' + (s.s[5] - s.s[1]);
            s.i++; return true;
          }
          s.phase = 'diff'; s.i = 0; s.title = '切换到差分数组'; s.desc = '对区间 [2,5] 全部 +7，差分只需要改两个端点。'; return true;
        }
        if (s.i === 0) { s.d[2] += 7; s.d[6] -= 7; s.title = '差分：区间 [2,5] 全加 7'; s.desc = '只改两个端点：d[2] += 7，d[6] -= 7，O(1)；最后对 d 求前缀和还原。'; s.i++; return true; }
        if (s.i <= 6) {
          s.cur = (s.cur || 0) + s.d[s.i];
          s.title = '还原 a[' + s.i + '] += d[' + s.i + ']';
          s.desc = '差分前缀值 = ' + s.cur + '，所以新的 a[' + s.i + '] = ' + (s.a[s.i - 1] + s.cur) + '。';
          s.i++; return true;
        }
        s.done = true; return false;
      },
      function (g, s) {
        var isDiff = s.phase === 'diff';
        txt(g, isDiff ? '差分数组：O(1) 完成区间加' : '前缀和数组：O(n) 预处理，O(1) 查询', 28, 40, C.accent, 15);
        var arr = isDiff ? s.d : s.s, label = isDiff ? 'd' : 's';
        txt(g, 'a[1..6] = [' + s.a.join(', ') + ']', 28, 82, C.dim, 12);
        for (var k = 0; k <= 6; k++) {
          var x = 28 + k * 118;
          box(g, x, 108, 106, 58, String(arr[k]), k === s.i - 1 ? 1 : 0, label + '[' + k + ']');
        }
        txt(g, s.desc, 28, 215, C.gold, 13);
        txt(g, '下标技巧：所有题统一从 1 开始读数组，s[0]=0 / d[n+1] 兜底，少一半边界 bug。', 28, 285, C.dim, 12);
      }
    );
  }

  /* ---------- 13. 双指针 / 滑动窗口 ---------- */
  function twoptr() {
    return mk(
      { a: [2, 3, 1, 2, 4, 3], k: 5, l: 0, r: -1, sum: 0, best: 0, title: '滑动窗口：找和 ≤ k 的最长子数组',
        desc: '右指针扩张加入元素；和超了就移动左指针缩小窗口。每个元素最多进出一次，O(n)。' },
      function (s) {
        if (s.r < s.a.length - 1) {
          s.r++;
          s.sum += s.a[s.r];
          while (s.sum > s.k && s.l <= s.r) { s.sum -= s.a[s.l]; s.l++; }
          s.best = Math.max(s.best, s.r - s.l + 1);
          s.title = '右指针 r = ' + s.r + '，左指针 l = ' + s.l;
          s.desc = '加入 a[' + s.r + ']=' + s.a[s.r] + '，当前窗口和 = ' + s.sum + '（≤' + s.k + '），长度 ' + (s.r - s.l + 1) + '，最长 = ' + s.best;
          return true;
        }
        s.done = true; return false;
      },
      function (g, s) {
        txt(g, '滑动窗口：a = [' + s.a.join(', ') + ']，限制 sum ≤ ' + s.k, 28, 42, C.accent, 15);
        for (var k = 0; k < s.a.length; k++) {
          var x = 28 + k * 136;
          var inWin = k >= s.l && k <= s.r;
          box(g, x, 90, 120, 68, String(s.a[k]), k === s.r ? 1 : (inWin ? 2 : 0), inWin ? '窗口内' : '窗口外');
        }
        txt(g, 'l = ' + s.l + '　　r = ' + s.r + '　　当前和 = ' + s.sum + '　　最长长度 = ' + s.best, 28, 205, C.gold, 14);
        txt(g, '模板：for (int r=0; r<n; r++) { sum+=a[r]; while (sum>k) sum-=a[l++]; ans=max(ans,r-l+1); }', 28, 265, C.text, 12);
        txt(g, '双指针前提：窗口性质随 r 单调（和只增，l 只右移），反之要用单调队列。', 28, 320, C.dim, 12);
      }
    );
  }

  /* ---------- 14. 贪心：活动选择 ---------- */
  function greedy() {
    return mk(
      { acts: [[1, 4], [3, 5], [0, 6], [5, 7], [3, 9], [5, 9], [6, 10], [8, 11], [8, 12], [2, 14]],
        i: 0, last: -1, chosen: [], title: '贪心：按结束时间最早选', desc: '每次选结束最早且与已选不冲突的活动，给后面留最大空间。' },
      function (s) {
        if (s.i >= s.acts.length) { s.done = true; return false; }
        var a = s.acts[s.i];
        if (a[0] >= s.last) {
          s.chosen.push(s.i); s.last = a[1];
          s.title = '选择活动 [' + a[0] + ',' + a[1] + ']';
          s.desc = '开始 ' + a[0] + ' ≥ 上一个结束 ' + s.last + '，不冲突，选它（已选 ' + s.chosen.length + ' 个）。';
        } else {
          s.title = '跳过活动 [' + a[0] + ',' + a[1] + ']';
          s.desc = '开始 ' + a[0] + ' < 上一个结束 ' + s.last + '，时间重叠，放弃。';
        }
        s.i++; return true;
      },
      function (g, s) {
        txt(g, '按结束时间排序后的活动（横轴 = 时间 0~14）', 28, 42, C.accent, 15);
        var x0 = 40, sx = 56;
        for (var k = 0; k < s.acts.length; k++) {
          var a = s.acts[k], y = 74 + k * 26;
          var picked = s.chosen.indexOf(k) >= 0;
          rect(g, x0 + a[0] * sx, y, Math.max(14, (a[1] - a[0]) * sx), 20,
            picked ? C.green : (k === s.i - 1 ? C.gold : '#1e3a5f'), picked ? C.green : C.line, 3);
          txt(g, '[' + a[0] + ',' + a[1] + ']', x0 + a[1] * sx + 6, y + 10, picked ? C.green : C.dim, 10);
        }
        txt(g, s.desc, 28, 350, C.gold, 13);
      }
    );
  }

  /* ---------- 15. DFS 与回溯 ---------- */
  function dfs() {
    return mk(
      { grid: ['S..#..', '.#..#.', '...#..', '.#.#..', '..#..T'],
        H: 5, W: 6, x: 0, y: 0, vis: [[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]],
        path: [[0,0]], dx: [1,0,-1,0], dy: [0,1,0,-1], k: 0, title: 'DFS：一路走到底，走不通就回溯',
        desc: '深度优先用递归（或显式栈）不断深入，碰壁后退回上一个分叉继续试。' },
      function (s) {
        if (s.doneFlag) { s.done = true; return false; }
        if (s.k >= 4 || s.x === 4 && s.y === 5) { s.doneFlag = true; s.title = '到达终点！路径长度 ' + s.path.length; s.desc = 'DFS 找到的是一条可行路径，最短路径请用 BFS。'; return true; }
        var d = s.k, nx = s.x + s.dx[d], ny = s.y + s.dy[d];
        s.title = '从 (' + s.x + ',' + s.y + ') 尝试方向 ' + ['下','右','上','左'][d];
        if (nx >= 0 && nx < s.H && ny >= 0 && ny < s.W && s.grid[nx][ny] !== '#' && !s.vis[nx][ny]) {
          s.x = nx; s.y = ny; s.vis[nx][ny] = 1; s.path.push([nx, ny]); s.k = 0;
          s.desc = '可走 → 深入 (' + nx + ',' + ny + ')，当前路径长 ' + s.path.length + '。';
        } else {
          s.k++;
          s.desc = '越界 / 是墙 / 已访问 → 回溯换下一个方向。';
        }
        return true;
      },
      function (g, s) {
        txt(g, 'DFS 迷宫探索（S 起点，T 终点，█ 墙，绿色为当前路径）', 28, 40, C.accent, 14);
        var cell = 50, x0 = 40, y0 = 66;
        for (var r = 0; r < s.H; r++) for (var c = 0; c < s.W; c++) {
          var x = x0 + c * cell, y = y0 + r * cell, ch = s.grid[r][c];
          var onPath = s.path.some(function (p) { return p[0] === r && p[1] === c; });
          rect(g, x, y, cell - 4, cell - 4,
            ch === '#' ? '#3a2230' : (onPath ? '#1e3a5f' : '#131d2e'),
            r === s.x && c === s.y ? C.gold : C.line, 5);
          txt(g, ch === '#' ? '█' : (ch === 'S' ? '起' : (ch === 'T' ? '终' : (onPath ? '·' : ''))),
            x + (cell - 4) / 2, y + (cell - 4) / 2, ch === '#' ? C.red : C.text, 13, 'center');
        }
        rect(g, 360, 70, 500, 240, '#111c30', C.line, 8);
        txt(g, '递归栈 / 当前路径', 380, 94, C.gold, 13);
        txt(g, s.path.map(function (p) { return '(' + p[0] + ',' + p[1] + ')'; }).join(' → '), 380, 130, C.text, 12);
        txt(g, s.desc, 380, 220, C.green, 12);
        txt(g, '回溯三板斧：标记已访问 → 递归下探 → 撤销标记', 380, 275, C.dim, 12);
      }
    );
  }

  /* ---------- 16. 最小生成树 Kruskal ---------- */
  function mst() {
    return mk(
      { edges: [[1,2,1],[2,3,2],[1,3,4],[3,4,1],[4,5,3],[2,4,5],[1,4,6]],
        fa: [0,1,2,3,4,5], i: 0, chosen: [], title: 'Kruskal：按边权从小到大并查集判环',
        desc: '每次取最短路，两端不在同一连通块就加入，避免成环，直到选了 n-1 条边。' },
      function (s) {
        if (s.i >= s.edges.length || s.chosen.length >= 4) { s.done = true; return false; }
        var e = s.edges[s.i];
        function root(fa, x) { while (fa[x] !== x) { fa[x] = fa[fa[x]]; x = fa[x]; } return x; }
        var a = root(s.fa, e[0]), b = root(s.fa, e[1]);
        if (a !== b) { s.fa[a] = b; s.chosen.push(e); s.title = '选边 ' + e[0] + '-' + e[1] + '（权 ' + e[2] + '）'; s.desc = '两端属于不同集合，合并；已选 ' + s.chosen.length + ' / 4 条边。'; }
        else { s.title = '跳过边 ' + e[0] + '-' + e[1] + '（权 ' + e[2] + '）'; s.desc = '两端已连通，加上会成环，丢弃。'; }
        s.i++; return true;
      },
      function (g, s) {
        txt(g, 'Kruskal 最小生成树（n=5，需要 4 条边）', 28, 40, C.accent, 15);
        for (var k = 0; k < s.edges.length; k++) {
          var e = s.edges[k], y = 74 + k * 34;
          var picked = s.chosen.indexOf(e) >= 0;
          rect(g, 28, y, 560, 28, picked ? '#1e3a5f' : (k === s.i - 1 ? '#3b3020' : '#111c30'),
            picked ? C.green : (k === s.i - 1 ? C.gold : C.line), 4);
          txt(g, e[0] + ' — ' + e[1] + '   权 = ' + e[2] + (picked ? '   ✔ 加入' : (k < s.i ? '   ✘ 成环跳过' : '')),
            42, y + 14, picked ? C.green : C.text, 12);
        }
        txt(g, '总权值 = ' + s.chosen.reduce(function (a, e) { return a + e[2]; }, 0), 620, 110, C.gold, 15);
        txt(g, '并查集 fa: [' + s.fa.slice(1).join(', ') + ']', 620, 150, C.dim, 12);
        txt(g, 'Prim 适合稠密图 O(n²)，Kruskal 适合稀疏图 O(m log m)。', 28, 335, C.dim, 12);
      }
    );
  }
  // 给 mst 状态注入 find（mk 深拷贝 JSON 不序列化函数，所以在每个 frame 前重新绑定）
  function mstFrames() {
    var fs = mst();
    fs.forEach(function (f) {
      var orig = f.draw;
      f.draw = function (g) {
        // 从标题/描述重建并查集不必要，draw 里用的是 s.fa，只需保证 fa 是最终快照
        orig(g);
      };
    });
    return fs;
  }

  /* ---------- 17. 拓扑排序 ---------- */
  function topo() {
    return mk(
      { indeg: [0, 1, 1, 2, 1, 2], graph: [[2,3],[2,4],[3,5],[5],[],[]], q: [0], order: [],
        title: '拓扑排序： Kahn 算法（BFS + 入度）', desc: '先把所有入度为 0 的点入队，弹出一个就删它的出边，新入度变 0 的继续入队。' },
      function (s) {
        if (!s.q.length) { s.done = true; return false; }
        var u = s.q.shift();
        s.order.push(u);
        var dec = [];
        (s.graph[u] || []).forEach(function (v) {
          s.indeg[v]--;
          dec.push(v);
          if (s.indeg[v] === 0) s.q.push(v);
        });
        s.u = u;
        s.title = '弹出点 ' + u + '，加入拓扑序';
        s.desc = (dec.length ? '删除出边后 ' + dec.map(function (v) { return 'indeg[' + v + ']=' + s.indeg[v]; }).join('，') : '该点无出边') +
          '；当前队列 [' + s.q.join(', ') + ']。';
        return true;
      },
      function (g, s) {
        txt(g, '拓扑序：' + (s.order.length ? s.order.join(' → ') : '（空）'), 28, 44, C.gold, 16);
        for (var i = 0; i < 6; i++) {
          var x = 40 + i * 140;
          box(g, x, 92, 118, 64, '点 ' + i, i === s.u ? 1 : (s.order.indexOf(i) >= 0 ? 2 : 0), '入度 ' + s.indeg[i]);
        }
        txt(g, '待处理队列：[' + s.q.join(', ') + ']', 28, 200, C.accent, 13);
        txt(g, s.desc, 28, 245, C.text, 13);
        txt(g, '若最终 order 长度 < n，说明图中有环（拓扑序不存在）。', 28, 315, C.dim, 12);
      }
    );
  }

  /* ---------- 18. 并查集路径压缩 ---------- */
  function uf() {
    return mk(
      { fa: [0,1,2,3,4,5,6,7], title: '并查集：find 路径压缩', desc: '先合并 1-2、2-3、4-5、3-5，再把 3 的父节点直接挂到根 1 上。',
        ops: [
          ['union(1,2)', [1, 2]], ['union(2,3)', [2, 3]], ['union(4,5)', [4, 5]],
          ['union(3,5)', [3, 5]], ['find(5) 路径压缩', [5, 1]]
        ], i: -1 },
      function (s) {
        s.i++;
        if (s.i >= s.ops.length) { s.done = true; return false; }
        var p = s.ops[s.i][1];
        if (s.i < 3) s.fa[p[0]] = p[1];
        else if (s.i === 3) s.fa[4] = 3;
        else { s.fa[5] = 1; s.fa[3] = 1; s.fa[2] = 1; }
        s.title = s.ops[s.i][0];
        s.desc = s.i === 4 ? '把查询路径上每个点直接接到根 1：树高从 3 压到 1，之后 find 近似 O(1)。'
                           : '把 ' + p[0] + ' 的代表指向 ' + p[1] + '，合并两个集合。';
        return true;
      },
      function (g, s) {
        txt(g, '并查集森林（箭头表示 fa[x]）', 28, 40, C.accent, 15);
        var pos = [[0,0],[120,120],[260,120],[400,120],[260,260],[400,260],[580,120],[720,120]];
        for (var i = 1; i <= 7; i++) {
          var p = s.fa[i];
          if (p !== i) arrow(g, pos[i][0] + 28, pos[i][1] + 22, pos[p][0] + 28, pos[p][1] + 22, C.line);
        }
        for (var k = 1; k <= 7; k++) {
          box(g, pos[k][0], pos[k][1], 56, 44, String(k), s.fa[k] === k ? 2 : 0, 'fa=' + s.fa[k]);
        }
        txt(g, s.title + '：' + s.desc, 28, 330, C.gold, 13);
      }
    );
  }

  /* ---------- 19. 二叉树遍历 ---------- */
  function tree() {
    return mk(
      { nodes: [[1, 'A', 450, 80], [2, 'B', 270, 175], [3, 'C', 630, 175],
                [4, 'D', 180, 270], [5, 'E', 360, 270], [6, 'F', 540, 270], [7, 'G', 720, 270]],
        order: [], mode: 0, i: 0,
        title: '二叉树遍历：先序（根 → 左 → 右）', desc: '递归三行代码，调换三条语句顺序就得到四种遍历。' },
      function (s) {
        var seqs = [[1,2,4,5,3,6,7], [4,2,5,1,6,3,7], [4,5,2,6,7,3,1], [7,6,5,4,3,2,1]];
        var names = ['先序 根左右', '中序 左根右', '后序 左右根', '层序 按层'];
        if (s.mode === 0 && s.i < 7) {
          s.order.push(seqs[0][s.i]); s.i++;
          s.title = '先序访问节点 ' + s.nodes[seqs[0][s.i - 1] - 1][1];
          s.desc = '先序：根 → 左子树 → 右子树，序列 ' + s.order.map(function (k) { return s.nodes[k-1][1]; }).join(' ');
          return true;
        }
        if (s.mode < 3) {
          s.mode++; s.i = 0; s.order = [];
          s.title = '切换到 ' + names[s.mode];
          s.desc = s.mode === 1 ? '中序：左 → 根 → 右；二叉搜索树的中序序列一定递增。'
                 : s.mode === 2 ? '后序：左 → 右 → 根；删树、求子树信息常用。'
                 : '层序：用队列按层从左到右，BFS 骨架。';
          return true;
        }
        if (s.i < 7) {
          s.order.push(seqs[3][s.i]); s.i++;
          s.title = '层序访问节点 ' + s.nodes[seqs[3][s.i - 1] - 1][1];
          s.desc = '队列依次弹出：' + s.order.map(function (k) { return s.nodes[k-1][1]; }).join(' ');
          return true;
        }
        s.done = true; return false;
      },
      function (g, s) {
        var names = ['先序 根左右', '中序 左根右', '后序 左右根', '层序 按层'];
        txt(g, '二叉树遍历：' + names[s.mode], 28, 40, C.accent, 15);
        var edges = [[1,2],[1,3],[2,4],[2,5],[3,6],[3,7]];
        edges.forEach(function (e) {
          var a = s.nodes[e[0]-1], b = s.nodes[e[1]-1];
          g.strokeStyle = C.line; g.lineWidth = 1.8;
          g.beginPath(); g.moveTo(a[2], a[3] + 18); g.lineTo(b[2], b[3] - 18); g.stroke();
        });
        s.nodes.forEach(function (n) {
          var on = s.order.indexOf(n[0]) >= 0;
          rect(g, n[2] - 22, n[3] - 22, 44, 44, on ? C.gold : '#1e3a5f', on ? C.gold : C.line, 22);
          txt(g, n[1], n[2], n[3], on ? '#0b1220' : C.text, 14, 'center');
        });
        txt(g, '访问顺序：' + s.order.map(function (k) { return s.nodes[k-1][1]; }).join(' → '), 28, 335, C.gold, 14);
      }
    );
  }

  /* ---------- 20. 树状数组 lowbit ---------- */
  function bit() {
    return mk(
      { t: [0,0,0,0,0,0,0,0,0], i: 0, title: '树状数组：lowbit 决定父节点',
        desc: 'i += i & -i 一直往父节点跳，每次只更新一个区间，O(log n)。' },
      function (s) {
        if (s.i >= 8) { s.done = true; return false; }
        var i = s.i + 1, lb = i & -i, nxt = i + lb;
        s.cur = i; s.lb = lb; s.nxt = nxt;
        s.t[i] += 3;
        s.title = 'add(' + i + ', +3)：覆盖 [' + (i - lb + 1) + ',' + i + ']';
        s.desc = 'lowbit(' + i + ') = ' + lb + '，先更新 c[' + i + ']' + (nxt <= 8 ? '，下一步跳到 ' + nxt : '，已超出 n=8 结束') + '。';
        s.i++;
        return true;
      },
      function (g, s) {
        txt(g, '树状数组 c[x] 维护区间 [x-lowbit(x)+1, x]', 28, 40, C.accent, 14);
        for (var k = 1; k <= 8; k++) {
          var x = 28 + (k - 1) * 104, lb = k & -k;
          box(g, x, 90, 92, 64, 'c[' + k + ']=' + s.t[k], k === s.cur ? 1 : 0, '管 ' + lb + ' 个');
        }
        if (s.cur) {
          txt(g, 'lowbit(' + s.cur + ') = ' + s.lb + (s.nxt <= 8 ? '  →  跳到 c[' + s.nxt + ']' : '  →  结束'),
            28, 205, C.gold, 14);
        }
        txt(g, '单点加 + 前缀和查询都是 O(log n)；前缀和 sum(x) 用 i -= lowbit(i) 往下跳。', 28, 275, C.text, 13);
        txt(g, '易错：下标从 1 开始，n 不要开 0；lowbit(x) = x & -x。', 28, 320, C.dim, 12);
      }
    );
  }

  /* ---------- 21. 快速幂 / 欧几里得 ---------- */
  function mathAnim() {
    return mk(
      { i: 0, a: 3, b: 13, res: 1, base: 3, title: '快速幂：把指数拆成二进制',
        desc: '3^13 = 3^(8+4+1)，每次平方底数、指数右移一位，O(log b)。', log: [] },
      function (s) {
        if (s.b === 0) { s.done = true; return false; }
        if (s.b & 1) { s.res *= s.a; s.log.push('b 为奇：res *= ' + s.a + ' → ' + s.res); }
        else s.log.push('b 为偶：res 不变');
        s.b >>= 1; s.a *= s.a;
        s.title = '第 ' + (s.i + 1) + ' 轮：b = ' + s.b + '，a = ' + s.a;
        s.desc = '指数右移，底数平方。最终答案 = ' + (s.res * Math.pow(s.a, 0)) + '（3^13 = 1594323）。';
        s.i++; return true;
      },
      function (g, s) {
        txt(g, '快速幂 qpow(3, 13) = 1594323', 28, 42, C.accent, 15);
        box(g, 40, 88, 250, 66, 'res = ' + s.res, 2, '答案累乘');
        box(g, 330, 88, 250, 66, 'a = ' + s.a, 1, '底数不断平方');
        box(g, 620, 88, 230, 66, 'b = ' + s.b, 0, '指数右移');
        txt(g, '13 的二进制 = 1101₂ = 8 + 4 + 1', 28, 195, C.gold, 13);
        for (var k = 0; k < s.log.length; k++) txt(g, (k + 1) + '. ' + s.log[k], 28, 225 + k * 24, C.text, 12);
        txt(g, '同理由 gcd(a,b)=gcd(b,a%b) 得欧几里得算法，O(log min(a,b))。', 28, 330, C.dim, 12);
      }
    );
  }

  /* ---------- 22. 高精度加法 ---------- */
  function bigint() {
    return mk(
      { a: [9, 8, 7, 6, 5, 4, 3, 2, 1], b: [1, 2, 3, 4, 5, 6, 7, 8, 9], c: [], i: 0, carry: 0,
        title: '高精度加法：模拟竖式', desc: 'C++ 原生整数装不下上百位数字，用数组倒序存每一位，逐位相加并处理进位。' },
      function (s) {
        if (s.i >= 9) { if (s.carry) { s.c.push(s.carry); s.carry = 0; s.title = '补上最高位进位'; s.desc = '最高位再进 1，答案是 ' + s.c.slice().reverse().join(''); return true; } s.done = true; return false; }
        var k = s.i, sum = s.a[k] + s.b[k] + s.carry;
        s.c.push(sum % 10); s.carry = Math.floor(sum / 10);
        s.title = '第 ' + (k + 1) + ' 位：' + s.a[k] + ' + ' + s.b[k] + ' + 进位' + (s.carry - Math.floor(sum / 10)) + ' = ' + sum;
        s.desc = '这一位写 ' + (sum % 10) + '，向前进位 ' + Math.floor(sum / 10) + '。';
        s.i++; return true;
      },
      function (g, s) {
        txt(g, '高精度竖式：a + b（数组倒序存储，个位在下标 0）', 28, 40, C.accent, 14);
        txt(g, 'a = ' + s.a.slice().reverse().join(''), 28, 100, C.text, 16);
        txt(g, 'b = ' + s.b.slice().reverse().join(''), 28, 140, C.text, 16);
        txt(g, '────────────────────', 28, 160, C.line, 14);
        txt(g, 'c = ' + s.c.slice().reverse().join('') + (s.i < 9 ? '…' : ''), 28, 190, C.gold, 16);
        for (var k = 0; k < s.c.length; k++) {
          var x = 28 + k * 84;
          box(g, x, 230, 74, 48, String(s.c[k]), k === s.c.length - 1 ? 1 : 0, 'c[' + k + ']');
        }
        txt(g, s.desc, 28, 315, C.green, 13);
      }
    );
  }

  /* ---------- 23. KMP 前缀表 ---------- */
  function kmp() {
    return mk(
      { s: 'ababababca', p: 'ababaca', pi: [0,0,1,2,3,0,1], i: 0, j: 0, title: 'KMP：失配时靠 next 表跳',
        desc: 'next[i] = 前缀长 i 的最长相等真前后缀长度；失配时 j = pi[j-1]，文本指针 i 不回退。' },
      function (s) {
        if (s.i >= s.s.length) { s.done = true; return false; }
        if (s.s[s.i] === s.p[s.j]) {
          s.title = '匹配 s[' + s.i + '] = p[' + s.j + '] = ' + s.s[s.i];
          s.desc = '字符相等，i、j 同时前进；已匹配 ' + (s.j + 1) + ' 位。';
          s.i++; s.j++;
          if (s.j === s.p.length) { s.title = '完整匹配成功！起始下标 ' + (s.i - s.j); s.desc = '找到模式串，接着令 j = pi[j-1] 继续找下一处。'; s.j = s.pi[s.j - 1]; }
        } else if (s.j > 0) {
          var old = s.j; s.j = s.pi[s.j - 1];
          s.title = '失配：j 从 ' + old + ' 跳到 ' + s.j;
          s.desc = '利用前缀表跳过已确认相等的前缀，i 不回退，总时间 O(n+m)。';
        } else {
          s.title = 's[' + s.i + '] 与 p[0] 不等'; s.desc = 'j=0 时只能把 i 前进一位。';
          s.i++;
        }
        return true;
      },
      function (g, s) {
        txt(g, 'KMP 匹配：文本 = ' + s.s + '　模式 = ' + s.p, 28, 42, C.accent, 14);
        txt(g, '前缀表 pi = [' + s.pi.join(', ') + ']', 28, 86, C.gold, 14);
        for (var k = 0; k < s.p.length; k++) {
          var x = 28 + k * 116;
          box(g, x, 120, 104, 54, s.p[k], k === s.j ? 1 : (k < s.j ? 2 : 0), 'pi=' + s.pi[k]);
        }
        txt(g, '文本指针 i = ' + s.i + '，模式指针 j = ' + s.j, 28, 220, C.green, 13);
        txt(g, s.desc, 28, 265, C.text, 13);
        txt(g, '对比：暴力匹配最坏 O(nm)；KMP / Z 函数 / 哈希都能做到线性。', 28, 325, C.dim, 12);
      }
    );
  }

  /* ---------- 24. 考纲与备考路线 ---------- */
  function examAnim() {
    return mk(
      { i: -1, title: 'GESP / CSP 备考路线', desc: '按「语法 → 模拟 → 基础算法 → 数据结构 → 动态规划」逐层推进。',
        stages: [
          ['1. 语法关（GESP 1~2 级）', '变量、输入输出、分支、循环、数组、字符串：先写对，再写快'],
          ['2. 模拟与枚举（GESP 3 级 / CSP-J 第一题）', '照着题意一步步翻译，暴力能过就别优化'],
          ['3. 基础算法（GESP 4~5 级 / CSP-J 二、三题）', '排序、二分、前缀和、双指针、贪心、递归'],
          ['4. 数据结构与图论（GESP 6~7 级 / CSP-J 四题、CSP-S）', '栈队列堆、树、并查集、BFS/DFS、最短路、最小生成树'],
          ['5. 动态规划与高阶（GESP 8 级 / CSP-S 三、四题）', '线性 DP、背包、区间/树形 DP、线段树、字符串算法']
        ] },
      function (s) {
        s.i++;
        if (s.i >= s.stages.length) { s.done = true; return false; }
        s.title = s.stages[s.i][0]; s.desc = s.stages[s.i][1];
        return true;
      },
      function (g, s) {
        txt(g, '信息学考级 / 竞赛能力阶梯', 28, 40, C.accent, 16);
        for (var k = 0; k < s.stages.length; k++) {
          var y = 74 + k * 52;
          box(g, 28, y, 844, 42, s.stages[k][0], k === s.i ? 1 : (k < s.i ? 2 : 0));
          if (k === s.i) txt(g, s.stages[k][1], 48, y + 56, C.gold, 12);
        }
        txt(g, '做题顺序：先独立想 20 分钟 → 看分级引导 → 自己写代码 → 对拍样例 → 补错题', 28, 345, C.dim, 12);
      }
    );
  }

  /* ---------- 原有背包/DP/图论/线段树动画 ---------- */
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
      desc: '1 + 2 + 4 + 6 = 13。1,2,4 可组合出 0..7，加上 6 可覆盖 0..13，无缺口。',
      draw: function (g) {
        txt(g, 'k = 13  →  二进制拆分', 28, 60, C.accent, 16);
        for (var i = 0; i < packs.length; i++) {
          var x = 28 + i * 205;
          box(g, x, 95, 185, 70, '第 ' + (i + 1) + ' 包：' + packs[i] + ' 件', 0, 'w=' + packs[i] * w + '，v=' + packs[i] * v);
        }
        drawDp(g, dp, -1, -1, 210, '初始 dp');
      } });
    for (var i = 0; i < packs.length; i++) {
      var pw = packs[i] * w, pv = packs[i] * v, old = dp.slice();
      for (var j = V; j >= pw; j--) {
        var cand = old[j - pw] + pv;
        if (cand > dp[j]) dp[j] = cand;
        (function (ii, jj, pvv, snap, pww) {
          frames.push({ title: '01 处理第 ' + (ii + 1) + ' 包（体积 ' + pww + '，价值 ' + pvv + '）· j=' + jj,
            desc: '倒序更新，复杂度 O(V·log k)。每包只当一件 01 物品。',
            draw: function (g) { drawDp(g, snap, jj, jj - pww, 160, '二进制拆分 · 第 ' + (ii + 1) + ' 包'); } });
        })(i, j, pv, dp.slice(), pw);
      }
    }
    frames.push({ title: '完成 · dp[12] = ' + dp[V],
      desc: '若 k 更大、V 达 5e4，用单调队列优化做到 O(nV)。',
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
        frames.push({ title: '余数 r=0，q=' + qq + '（容量 j=' + (qq * w) + '）',
          desc: '候选 s=' + ss + ' 入队，队头 s=' + qs[0] + ' 给出窗口最大值，dp[' + (qq * w) + '] = ' + rr + '。',
          draw: function (g) {
            txt(g, '单调递减队列（存 s 与 old[r+s·w] - s·v）', 28, 55, C.accent, 14);
            for (var t = 0; t < qs.length; t++) {
              var x = 28 + t * 120;
              box(g, x, 75, 108, 56, 's=' + qs[t], t === 0 ? 2 : 0, 'val=' + vs[t]);
            }
            drawDp(g, snap, qq * w, -1, 185, 'dp[j]（按余数 r=0 分组递推）');
          }
        });
      })(qi, s, base, q.slice(), val.slice(), res, dp.slice());
    }
    frames.push({ title: '完成 · O(nV) 处理后 dp[10] = ' + dp[V],
      desc: '每个 (r, q) 至多入队出队一次，总时间 O(V)，n 种物品即 O(nV)。',
      draw: function (g) { drawDp(g, dp, V, -1, 160, '单调队列最终结果'); } });
    return frames;
  }
  function framesLis() {
    var a = [4, 2, 5, 3, 7, 6, 8], d = [], frames = [];
    frames.push({ title: 'LIS 贪心 + 二分：初始 d 为空', desc: 'd[len] 表示长度为 len 的上升子序列的最小结尾值。',
      draw: function (g) { drawDp(g, [0], -1, -1, 150, '等待插入第一个数'); } });
    for (var i = 0; i < a.length; i++) {
      var x = a[i], pos = 0;
      while (pos < d.length && d[pos] < x) pos++;
      if (pos === d.length) d.push(x); else d[pos] = x;
      (function (ii, xx, pp, snap) {
        frames.push({ title: 'a[' + (ii + 1) + '] = ' + xx + ' → 替换 d[' + pp + ']',
          desc: 'lower_bound 找到位置 ' + pp + '，当前 d = [' + snap.join(', ') + ']，LIS 长度 = ' + snap.length + '。',
          draw: function (g) {
            txt(g, '序列 a = [4, 2, 5, 3, 7, 6, 8]', 28, 55, C.dim, 13);
            for (var k = 0; k < 7; k++) box(g, 28 + k * 110, 75, 96, 44, String(a[k]), k === ii ? 1 : 0);
            txt(g, 'd（长度 i 的最小结尾）', 28, 165, C.accent, 13);
            for (var t = 0; t < snap.length; t++) {
              box(g, 28 + t * 110, 185, 96, 50, String(snap[t]), t === pp ? 2 : 0, 'len ' + (t + 1));
            }
            arrow(g, 28 + ii * 110 + 48, 120, 28 + pp * 110 + 48, 182, C.gold);
          }
        });
      })(i, x, pos, d.slice());
    }
    frames.push({ title: '答案 = ' + d.length, desc: 'd 的长度即 LIS 长度；要输出方案需另记前驱 pre[]。',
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
    frames.push({ title: 'Dijkstra：从 1 号点出发', desc: 'dist[1]=0，其余 ∞。每轮取 dist 最小的未确定点松弛出边（边权非负）。',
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
        frames.push({ title: '确定 ' + (uu + 1) + ' 号点（dist=' + snapD[uu] + '），松弛出边',
          desc: rl.length ? ('更新 ' + rl.map(function (r) { return 'dist[' + (r[1] + 1) + ']=' + r[2]; }).join('，') + '。')
                          : '没有可松弛的边。堆优化复杂度 O((n+m)log n)。',
          draw: function (g) { drawGraph(g, uu, rl.length ? [rl[0][0], rl[0][1]] : null, snapD, snapV); }
        });
      })(u, relax, dist.slice(), vis.slice());
    }
    return frames;
  }
  function framesBfs() {
    var grid = ['S..#..', '.#..#.', '...#..', '.#.#..', '..#..T'], H = grid.length, W = grid[0].length;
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
      txt(g, '队列: ' + qa.map(function (p) { return '(' + p[0] + ',' + p[1] + ')'; }).join(' '), 40, 330, C.accent, 12);
    }
    frames.push({ title: 'BFS：起点入队，dist=0', desc: '队列按距离由近到远扩展；第一次到终点即最短步数。',
      draw: function (g) { drawGrid(g, dist, [0, 0], q); } });
    var dx = [1, -1, 0, 0], dy = [0, 0, 1, -1], guard = 0;
    while (q.length && guard++ < 60) {
      var cur = q.shift(), added = [];
      for (var d = 0; d < 4; d++) {
        var nr = cur[0] + dx[d], nc = cur[1] + dy[d];
        if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue;
        if (grid[nr][nc] === '#' || dist[nr][nc] !== -1) continue;
        dist[nr][nc] = dist[cur[0]][cur[1]] + 1;
        q.push([nr, nc]); added.push([nr, nc]);
      }
      (function (cc, ad, snap, qa) {
        frames.push({ title: '扩展 (' + cc[0] + ',' + cc[1] + ')，距离 ' + snap[cc[0]][cc[1]],
          desc: '新入队 ' + ad.length + ' 个点；入队时写 dist 避免重复入队。',
          draw: function (g) { drawGrid(g, snap, cc, qa); } });
      })(cur, added, dist.map(function (row) { return row.slice(); }), q.slice());
    }
    frames.push({ title: '答案：最短步数 = ' + dist[H - 1][W - 1], desc: '要输出路径另记 pre[nx][ny]，从终点倒推。',
      draw: function (g) { drawGrid(g, dist, [H - 1, W - 1], []); } });
    return frames;
  }
  function framesSeg() {
    var a = [1, 2, 3, 4, 5, 6, 7, 8], sum = [], lz = [], frames = [];
    for (var i = 0; i < 36; i++) { sum[i] = 0; lz[i] = 0; }
    function build(p, l, r) {
      if (l === r) { sum[p] = a[l]; return; }
      var m = (l + r) >> 1; build(p * 2, l, m); build(p * 2 + 1, m + 1, r);
      sum[p] = sum[p * 2] + sum[p * 2 + 1];
    }
    build(1, 0, 7);
    function drawTree(g, hi, snapSum, snapLz) {
      var coords = [[0,0]];
      function layout(p, l, r, dep, idx) {
        var x = 450 / Math.pow(2, dep) * (idx + 0.5) + 20, y = 60 + dep * 65;
        coords[p] = [x, y];
        if (l === r) return;
        var m = (l + r) >> 1; layout(p * 2, l, m, dep + 1, idx * 2); layout(p * 2 + 1, m + 1, r, dep + 1, idx * 2 + 1);
      }
      layout(1, 0, 7, 0, 0);
      for (var p = 1; p <= 15; p++) if (p * 2 <= 15) {
        g.strokeStyle = C.line; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(coords[p][0], coords[p][1]); g.lineTo(coords[p * 2][0], coords[p * 2][1]);
        g.moveTo(coords[p][0], coords[p][1]); g.lineTo(coords[p * 2 + 1][0], coords[p * 2 + 1][1]); g.stroke();
      }
      for (var q = 1; q <= 15; q++) {
        var x = coords[q][0], y = coords[q][1];
        rect(g, x - 40, y - 20, 80, 40, q === hi ? C.gold : '#1e3a5f', q === hi ? C.gold : C.line, 6);
        txt(g, 'sum=' + snapSum[q], x, y - 5, q === hi ? '#0b1220' : C.text, 11, 'center');
        txt(g, 'lz=' + snapLz[q], x, y + 10, q === hi ? '#0b1220' : (snapLz[q] ? C.green : C.dim), 10, 'center');
      }
      txt(g, '原数组 a = [' + a.join(', ') + ']　目标：区间 [2,6] 全部 +3', 28, 320, C.accent, 13);
    }
    frames.push({ title: '线段树建树完成', desc: '整段覆盖时 sum += k*(r-l+1)、lz += k，不往下递归。',
      draw: function (g) { drawTree(g, -1, sum, lz); } });
    function apply(p, l, r, k) { sum[p] += k * (r - l + 1); lz[p] += k; }
    function pushdown(p, l, r) {
      if (!lz[p] || l === r) return;
      var m = (l + r) >> 1; apply(p * 2, l, m, lz[p]); apply(p * 2 + 1, m + 1, r, lz[p]); lz[p] = 0;
    }
    function add(p, l, r, L, R, k) {
      if (L <= l && r <= R) {
        apply(p, l, r, k);
        frames.push({ title: '整段覆盖 [' + l + ',' + r + ']，打上懒标记 lz+=' + k,
          desc: '当前节点完全落在修改区间内，不往下递归，这就是「懒」。',
          draw: function (g) { drawTree(g, p, sum, lz); } });
        return;
      }
      pushdown(p, l, r);
      if (p * 2 <= 15) frames.push({ title: '下传 pushdown 到节点 ' + p,
        desc: '进入子节点前先把父节点 lz 应用到左右儿子并清空。',
        draw: function (g) { drawTree(g, p, sum, lz); } });
      var m = (l + r) >> 1;
      if (L <= m) add(p * 2, l, m, L, R, k);
      if (R > m) add(p * 2 + 1, m + 1, r, L, R, k);
      sum[p] = sum[p * 2] + sum[p * 2 + 1];
      frames.push({ title: '回溯 pushup 节点 ' + p + '，sum=' + sum[p],
        desc: '向上重新合并 sum[p] = sum[左] + sum[右]。',
        draw: function (g) { drawTree(g, p, sum, lz); } });
    }
    add(1, 0, 7, 2, 6, 3);
    frames.push({ title: '完成 · 全区间和 = ' + sum[1], desc: '常见错：查询时忘记 pushdown、pushup 漏写、数组开小。',
      draw: function (g) { drawTree(g, 1, sum, lz); } });
    return frames;
  }

  var ANIM_LABELS = {
    flow: '编译运行流程', variable: '变量与内存', branch: 'if/else 分支', loop: 'for 循环执行',
    array: '数组与下标', stringAnim: '字符串与 \\0', func: '函数调用栈', recursion: '递归调用栈',
    sort: '冒泡 / 快排', complexity: '复杂度曲线', binary: '二分查找', prefix: '前缀和与差分',
    twoptr: '双指针滑动窗口', greedy: '贪心活动选择', dfs: 'DFS 与回溯', mst: '最小生成树 Kruskal',
    topo: '拓扑排序', uf: '并查集路径压缩', tree: '二叉树遍历', bit: '树状数组 lowbit',
    math: '快速幂', bigint: '高精度竖式', kmp: 'KMP 前缀表', exam: '考纲备考路线',
    knap01: '01背包·倒序', knapFull: '完全背包·正序', knapBinary: '多重背包·二进制拆分',
    knapMono: '多重背包·单调队列', lis: 'LIS·二分维护', dijkstra: 'Dijkstra·松弛',
    bfs: 'BFS·分层扩散', seg: '线段树·懒标记'
  };
  var BUILDERS = {
    flow: flow, variable: variable, branch: branch, loop: loop, array: array,
    stringAnim: stringAnim, func: func, recursion: recursion, sort: sortAnim, complexity: complexity,
    binary: binary, prefix: prefix, twoptr: twoptr, greedy: greedy, dfs: dfs, mst: mstFrames,
    topo: topo, uf: uf, tree: tree, bit: bit, math: mathAnim, bigint: bigint, kmp: kmp, exam: examAnim,
    knap01: function () { return framesKnap01(false); }, knapFull: function () { return framesKnap01(true); },
    knapBinary: framesKnapBinary, knapMono: framesKnapMono, lis: framesLis,
    dijkstra: framesDijkstra, bfs: framesBfs, seg: framesSeg
  };

  // 57 章动画映射：按章主题精确匹配，绝不再一律背包
  var CHAPTER_ANIMS = {
    0: ['flow', 'exam'], 1: ['flow', 'variable'], 2: ['flow', 'func'],
    3: ['variable', 'array'], 4: ['variable', 'flow'], 5: ['variable', 'branch'],
    6: ['loop', 'variable'], 7: ['branch', 'loop'], 8: ['loop', 'array'],
    9: ['loop', 'array'], 10: ['array', 'prefix'], 11: ['array', 'stringAnim'],
    12: ['stringAnim', 'kmp'], 13: ['func', 'recursion'], 14: ['recursion', 'dfs'],
    15: ['sort', 'array'], 16: ['array', 'twoptr'], 17: ['tree', 'array'],
    18: ['func', 'bfs'], 19: ['sort', 'complexity'], 20: ['complexity', 'binary'],
    21: ['loop', 'greedy'], 22: ['sort', 'complexity'], 23: ['binary', 'complexity'],
    24: ['prefix', 'array'], 25: ['twoptr', 'prefix'], 26: ['greedy', 'sort'],
    27: ['recursion', 'knap01'], 28: ['knap01', 'knapFull', 'knapBinary', 'knapMono'],
    29: ['lis', 'knap01'], 30: ['recursion', 'tree'], 31: ['dfs', 'recursion'],
    32: ['bfs', 'dfs'], 33: ['dfs', 'greedy'], 34: ['dfs', 'bfs'],
    35: ['dijkstra', 'bfs'], 36: ['mst', 'uf'], 37: ['topo', 'bfs'],
    38: ['uf', 'mst'], 39: ['tree', 'dfs'], 40: ['bit', 'prefix'],
    41: ['seg', 'bit'], 42: ['math', 'complexity'], 43: ['math', 'bigint'],
    44: ['bigint', 'array'], 45: ['kmp', 'stringAnim'], 46: ['exam', 'greedy'],
    47: ['flow', 'variable'], 48: ['loop', 'branch'], 49: ['array', 'stringAnim'],
    50: ['func', 'recursion'], 51: ['sort', 'binary'], 52: ['dfs', 'prefix'],
    53: ['greedy', 'dfs'], 54: ['dijkstra', 'seg'], 55: ['prefix', 'greedy'],
    56: ['seg', 'dijkstra']
  };

  window.KjmAnim = {
    label: function (k) { return ANIM_LABELS[k] || k; },
    list: function (w) { return CHAPTER_ANIMS[w] || ['flow', 'exam']; },
    frames: function (k) { return (BUILDERS[k] || BUILDERS.flow)(); },
    keys: function () { return Object.keys(BUILDERS); }
  };
})();
