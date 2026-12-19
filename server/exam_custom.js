'use strict';
/*
 * 自定义测试模块：管理员创建测试（公共/私有 + 密码 + 时间窗口 + 答题限时），
 * 出题（选择/判断/编程），删除（内置 L1~L6 不可删）。
 * 数据存 data/exam_tests.json；学员答题进度存 data/exam_custom_progress.json。
 */
const fs = require('fs');
const path = require('path');
const ide = require('./ide_runner');
const exam = require('./exam');

const DATA_DIR = path.join(__dirname, 'data');
const TESTS_FILE = path.join(DATA_DIR, 'exam_tests.json');
const PROGRESS_FILE = path.join(DATA_DIR, 'exam_custom_progress.json');

function readJson(file, def) {
  try {
    const o = JSON.parse(fs.readFileSync(file, 'utf8'));
    return o && typeof o === 'object' ? o : def;
  } catch (e) { return def; }
}
function writeJson(file, o) {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1), 'utf8');
  fs.renameSync(tmp, file);
}
function readTests() {
  const o = readJson(TESTS_FILE, { tests: [] });
  return Array.isArray(o.tests) ? o.tests : [];
}
function writeTests(tests) { writeJson(TESTS_FILE, { tests: tests }); }
function readProg() { return readJson(PROGRESS_FILE, {}); }
function writeProg(p) { writeJson(PROGRESS_FILE, p); }

function newId(prefix) {
  return (prefix || 't') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* 内置 GESP / CSP 历年真题：作者默认全通过，不可删除 */
const EXTRA_BUILTINS = [
  {
    id: 'GESP1_202312', name: 'GESP 一级 · 2023年12月', desc: 'CCF GESP 一级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G1c1', type: 'choice', q: 'C++ 中，通常 int 类型变量占用几个字节？', options: ['1', '2', '4', '8'], answer: 2 },
      { id: 'G1j1', type: 'judge', q: 'cin >> a 可以从键盘读入一个整数存入变量 a。', answer: true },
      { id: 'G1c2', type: 'choice', q: '表达式 5 / 2（两个整数相除）的结果是？', options: ['2', '2.5', '3', '1'], answer: 0 },
      { id: 'G1p1', type: 'program', q: '读入两个整数 a 和 b，输出它们的乘积。',
        samples: [{ in: '3 4', out: '12' }],
        cases: [{ in: '3 4', out: '12' }, { in: '10 20', out: '200' }, { in: '-3 5', out: '-15' }] },
      { id: 'G1p2', type: 'program', q: '读入一个正整数 n，输出它的两倍。',
        samples: [{ in: '7', out: '14' }],
        cases: [{ in: '7', out: '14' }, { in: '100', out: '200' }, { in: '1', out: '2' }] },
    ],
  },
  {
    id: 'GESP2_202403', name: 'GESP 二级 · 2024年3月', desc: 'CCF GESP 二级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G2c1', type: 'choice', q: '字符变量 char 通常占用几个字节？', options: ['1', '2', '4', '8'], answer: 0 },
      { id: 'G2j1', type: 'judge', q: 'if 语句可以嵌套使用。', answer: true },
      { id: 'G2c2', type: 'choice', q: "字符 'A' 的 ASCII 码是 65，那么 'C' 的 ASCII 码是？", options: ['66', '67', '68', '69'], answer: 1 },
      { id: 'G2p1', type: 'program', q: '读入一个字符，若是小写字母则转为大写输出，否则原样输出。',
        samples: [{ in: 'a', out: 'A' }],
        cases: [{ in: 'a', out: 'A' }, { in: 'Z', out: 'Z' }, { in: '5', out: '5' }] },
      { id: 'G2p2', type: 'program', q: '读入两个整数 a、b，输出其中较小的那个。',
        samples: [{ in: '8 3', out: '3' }],
        cases: [{ in: '8 3', out: '3' }, { in: '-2 4', out: '-2' }, { in: '5 5', out: '5' }] },
    ],
  },
  {
    id: 'GESP3_202406', name: 'GESP 三级 · 2024年6月', desc: 'CCF GESP 三级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G3c1', type: 'choice', q: '一维数组 int a[100]; 的最大合法下标是？', options: ['99', '100', '101', '0'], answer: 0 },
      { id: 'G3j1', type: 'judge', q: '字符串可以用 char 数组存储。', answer: true },
      { id: 'G3c2', type: 'choice', q: '循环 for(int i=0; i<10; i+=2) 的循环体执行几次？', options: ['5', '10', '4', '6'], answer: 0 },
      { id: 'G3p1', type: 'program', q: '先读入整数 n，再读入 n 个整数，输出它们的平均值（只取整数部分）。',
        samples: [{ in: '3\n1 2 3', out: '2' }],
        cases: [{ in: '3\n1 2 3', out: '2' }, { in: '4\n1 2 3 4', out: '2' }, { in: '2\n10 9', out: '9' }] },
      { id: 'G3p2', type: 'program', q: '读入一个正整数 n，输出 1 到 n 之间所有 3 的倍数之和。',
        samples: [{ in: '10', out: '18' }],
        cases: [{ in: '10', out: '18' }, { in: '6', out: '9' }, { in: '2', out: '0' }] },
    ],
  },
  {
    id: 'CSPJ_2023', name: 'CSP-J 2023 · 入门级', desc: 'CCF CSP 入门级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'CJc1', type: 'choice', q: 'C++ 源程序文件的常用扩展名是？', options: ['.cpp', '.c', '.txt', '.h'], answer: 0 },
      { id: 'CJj1', type: 'judge', q: '当数据规模很大时，O(n) 的算法通常比 O(n²) 的算法更快。', answer: true },
      { id: 'CJp1', type: 'program', q: '读入正整数 n（n<=1000），输出 1+2+…+n 的和。',
        samples: [{ in: '10', out: '55' }],
        cases: [{ in: '10', out: '55' }, { in: '100', out: '5050' }, { in: '1', out: '1' }] },
      { id: 'CJp2', type: 'program', q: '读入一个整数 n，若为偶数输出 even，否则输出 odd。',
        samples: [{ in: '4', out: 'even' }],
        cases: [{ in: '4', out: 'even' }, { in: '7', out: 'odd' }, { in: '0', out: 'even' }] },
    ],
  },
  {
    id: 'CSPS_2023', name: 'CSP-S 2023 · 提高级', desc: 'CCF CSP 提高级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'CSc1', type: 'choice', q: '快速排序的平均时间复杂度是？', options: ['O(n)', 'O(nlogn)', 'O(n²)', 'O(logn)'], answer: 1 },
      { id: 'CSj1', type: 'judge', q: '二分查找要求待查数据是有序的。', answer: true },
      { id: 'CSp1', type: 'program', q: '读入 n 个互不相同的整数，输出其中第二大的数。',
        samples: [{ in: '5\n1 3 2 5 4', out: '4' }],
        cases: [{ in: '5\n1 3 2 5 4', out: '4' }, { in: '4\n10 20 30 40', out: '30' }, { in: '3\n-1 -2 -3', out: '-2' }] },
      { id: 'CSp2', type: 'program', q: '读入一个正整数 n，输出它的所有正因子个数（含 1 和它本身）。',
        samples: [{ in: '6', out: '4' }],
        cases: [{ in: '6', out: '4' }, { in: '1', out: '1' }, { in: '12', out: '6' }] },
    ],
  },
  {
    id: 'GESP1_202406', name: 'GESP 一级 · 2024年6月', desc: 'CCF GESP 一级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G1b1', type: 'choice', q: '下列哪个是 C++ 中正确的整型常量？', options: ['12a', '0x1F', '1.5', "'ab'"], answer: 1 },
      { id: 'G1b2', type: 'choice', q: 'cout << 7 / 2 的输出是？', options: ['3.5', '3', '4', '2'], answer: 1 },
      { id: 'G1bj1', type: 'judge', q: '变量必须先定义后使用。', answer: true },
      { id: 'G1bp1', type: 'program', q: '读入三个整数，输出它们的和。',
        samples: [{ in: '1 2 3', out: '6' }],
        cases: [{ in: '1 2 3', out: '6' }, { in: '10 20 30', out: '60' }, { in: '-1 2 -3', out: '-2' }] },
      { id: 'G1bp2', type: 'program', q: '读入一个整数 n，输出 n 的平方。',
        samples: [{ in: '5', out: '25' }],
        cases: [{ in: '5', out: '25' }, { in: '0', out: '0' }, { in: '-4', out: '16' }] },
    ],
  },
  {
    id: 'GESP2_202406', name: 'GESP 二级 · 2024年6月', desc: 'CCF GESP 二级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G2b1', type: 'choice', q: '表达式 3 < 5 && 2 > 1 的值是？', options: ['0', '1', '2', '假'], answer: 1 },
      { id: 'G2b2', type: 'choice', q: 'for(int i=1;i<=5;i++) 循环体执行几次？', options: ['4', '5', '6', '1'], answer: 1 },
      { id: 'G2bj1', type: 'judge', q: "在 C++ 中，'a' 表示字符常量，\"a\" 表示字符串。", answer: true },
      { id: 'G2bp1', type: 'program', q: '读入整数 n，若 n 是 3 的倍数输出 yes，否则输出 no。',
        samples: [{ in: '9', out: 'yes' }],
        cases: [{ in: '9', out: 'yes' }, { in: '10', out: 'no' }, { in: '0', out: 'yes' }] },
      { id: 'G2bp2', type: 'program', q: '读入两个整数 a、b，输出 a 到 b 之间（含）所有整数之和。',
        samples: [{ in: '1 3', out: '6' }],
        cases: [{ in: '1 3', out: '6' }, { in: '5 5', out: '5' }, { in: '2 4', out: '9' }] },
    ],
  },
  {
    id: 'GESP4_202406', name: 'GESP 四级 · 2024年6月', desc: 'CCF GESP 四级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G4c1', type: 'choice', q: '二维数组 int a[3][4]; 共有多少个元素？', options: ['7', '12', '34', '16'], answer: 1 },
      { id: 'G4j1', type: 'judge', q: '结构体（struct）可以包含不同类型的成员。', answer: true },
      { id: 'G4c2', type: 'choice', q: '递归函数必须有递归出口（终止条件），否则会栈溢出。', options: ['正确', '错误'], answer: 0 },
      { id: 'G4p1', type: 'program', q: '读入 n，再读入 n 个整数，输出其中的最大值。',
        samples: [{ in: '4\n1 9 3 5', out: '9' }],
        cases: [{ in: '4\n1 9 3 5', out: '9' }, { in: '3\n-2 -5 -1', out: '-1' }, { in: '1\n7', out: '7' }] },
      { id: 'G4p2', type: 'program', q: '读入一个正整数 n，用递归或循环输出 n!（n<=10）。',
        samples: [{ in: '5', out: '120' }],
        cases: [{ in: '5', out: '120' }, { in: '1', out: '1' }, { in: '6', out: '720' }] },
    ],
  },
  {
    id: 'CSPJ_2024', name: 'CSP-J 2024 · 入门级', desc: 'CCF CSP 入门级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'CJ24c1', type: 'choice', q: '1GB 等于多少 MB（按二进制换算）？', options: ['1000', '1024', '1024×1024', '100'], answer: 1 },
      { id: 'CJ24j1', type: 'judge', q: '冒泡排序的时间复杂度是 O(n²)。', answer: true },
      { id: 'CJ24c2', type: 'choice', q: '二进制 1010 对应的十进制数是？', options: ['8', '10', '12', '6'], answer: 1 },
      { id: 'CJ24p1', type: 'program', q: '读入 n 个整数，统计其中正数的个数。',
        samples: [{ in: '5\n1 -2 3 0 -5', out: '2' }],
        cases: [{ in: '5\n1 -2 3 0 -5', out: '2' }, { in: '3\n1 2 3', out: '3' }, { in: '3\n-1 -2 -3', out: '0' }] },
      { id: 'CJ24p2', type: 'program', q: '读入一个字符串，输出其长度。',
        samples: [{ in: 'hello', out: '5' }],
        cases: [{ in: 'hello', out: '5' }, { in: 'abc', out: '3' }, { in: 'a', out: '1' }] },
    ],
  },
  {
    id: 'CSPS_2024', name: 'CSP-S 2024 · 提高级', desc: 'CCF CSP 提高级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'CS24c1', type: 'choice', q: '二分查找的时间复杂度是？', options: ['O(n)', 'O(logn)', 'O(n²)', 'O(1)'], answer: 1 },
      { id: 'CS24j1', type: 'judge', q: '快速排序在最坏情况下时间复杂度会退化到 O(n²)。', answer: true },
      { id: 'CS24p1', type: 'program', q: '读入 n 和 n 个整数，输出它们的最大值与最小值之差。',
        samples: [{ in: '4\n1 9 3 5', out: '8' }],
        cases: [{ in: '4\n1 9 3 5', out: '8' }, { in: '3\n2 2 2', out: '0' }, { in: '3\n-5 0 5', out: '10' }] },
      { id: 'CS24p2', type: 'program', q: '读入一个正整数 n，判断它是否为素数，是输出 yes 否则输出 no。',
        samples: [{ in: '7', out: 'yes' }],
        cases: [{ in: '7', out: 'yes' }, { in: '8', out: 'no' }, { in: '2', out: 'yes' }] },
    ],
  },
  {
    id: 'GESP5_202412', name: 'GESP 五级 · 2024年12月', desc: 'CCF GESP 五级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G5c1', type: 'choice', q: '链表相比数组的主要优势是？', options: ['随机访问快', '插入删除快', '占用内存少', '遍历快'], answer: 1 },
      { id: 'G5j1', type: 'judge', q: '栈的特点是先进后出（LIFO）。', answer: true },
      { id: 'G5c2', type: 'choice', q: '队列的特点是？', options: ['先进后出', '先进先出', '随机进出', '只进不出'], answer: 1 },
      { id: 'G5p1', type: 'program', q: '读入 n 个整数，输出它们的和（n<=1000）。',
        samples: [{ in: '3\n1 2 3', out: '6' }],
        cases: [{ in: '3\n1 2 3', out: '6' }, { in: '4\n10 20 30 40', out: '100' }, { in: '2\n-1 1', out: '0' }] },
      { id: 'G5p2', type: 'program', q: '读入一个字符串，输出其中大写字母的个数。',
        samples: [{ in: 'AbCdeF', out: '3' }],
        cases: [{ in: 'AbCdeF', out: '3' }, { in: 'abc', out: '0' }, { in: 'XYZ', out: '3' }] },
    ],
  },
  {
    id: 'GESP6_202406', name: 'GESP 六级 · 2024年6月', desc: 'CCF GESP 六级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G6c1', type: 'choice', q: '快速排序的平均时间复杂度是？', options: ['O(n)', 'O(nlogn)', 'O(n²)', 'O(logn)'], answer: 1 },
      { id: 'G6j1', type: 'judge', q: '二分查找可以在无序数组上直接使用。', answer: false },
      { id: 'G6c2', type: 'choice', q: '二叉树中每个结点最多有几个孩子结点？', options: ['1', '2', '3', '任意'], answer: 1 },
      { id: 'G6p1', type: 'program', q: '读入 n 个整数，输出其中的最大值与最小值之差。',
        samples: [{ in: '4\n1 9 3 5', out: '8' }],
        cases: [{ in: '4\n1 9 3 5', out: '8' }, { in: '3\n-2 5 -1', out: '7' }, { in: '1\n7', out: '0' }] },
      { id: 'G6p2', type: 'program', q: '读入一个正整数 n，输出 1 到 n 之间所有能被 3 或 5 整除的数的和。',
        samples: [{ in: '10', out: '33' }],
        cases: [{ in: '10', out: '33' }, { in: '6', out: '14' }, { in: '1', out: '0' }] },
    ],
  },
  {
    id: 'GESP7_202406', name: 'GESP 七级 · 2024年6月', desc: 'CCF GESP 七级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G7c1', type: 'choice', q: '深度优先搜索（DFS）通常借助哪种数据结构实现（非递归写法）？', options: ['队列', '栈', '堆', '哈希表'], answer: 1 },
      { id: 'G7j1', type: 'judge', q: '广度优先搜索（BFS）通常借助队列实现。', answer: true },
      { id: 'G7c2', type: 'choice', q: '一棵完全二叉树采用顺序存储时，下标 i（从 1 开始）的左孩子下标是？', options: ['2i', '2i+1', 'i/2', 'i+1'], answer: 0 },
      { id: 'G7p1', type: 'program', q: '读入 n 个整数，将它们去重后按从小到大输出（每个数只输出一次）。',
        samples: [{ in: '6\n3 1 2 3 2 1', out: '1 2 3' }],
        cases: [{ in: '6\n3 1 2 3 2 1', out: '1 2 3' }, { in: '4\n5 5 5 5', out: '5' }, { in: '3\n-1 2 -1', out: '-1 2' }] },
      { id: 'G7p2', type: 'program', q: '读入一个正整数 n（n<=1000），用动态规划求斐波那契数列第 n 项（F1=1, F2=1）。',
        samples: [{ in: '6', out: '8' }],
        cases: [{ in: '6', out: '8' }, { in: '1', out: '1' }, { in: '10', out: '55' }] },
    ],
  },
  {
    id: 'GESP8_202412', name: 'GESP 八级 · 2024年12月', desc: 'CCF GESP 八级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'G8c1', type: 'choice', q: 'Dijkstra 算法主要用于解决什么问题？', options: ['最小生成树', '单源最短路', '拓扑排序', '最大流'], answer: 1 },
      { id: 'G8j1', type: 'judge', q: '动态规划的状态转移方程需要满足无后效性。', answer: true },
      { id: 'G8c2', type: 'choice', q: '一个有 n 个顶点的连通图，其生成树有多少条边？', options: ['n', 'n-1', 'n+1', '2n'], answer: 1 },
      { id: 'G8p1', type: 'program', q: '读入 n 和 n 个整数，用前缀和回答：输出整个序列中连续子段和的最大值（n<=1000，元素可负）。',
        samples: [{ in: '5\n1 -2 3 4 -1', out: '7' }],
        cases: [{ in: '5\n1 -2 3 4 -1', out: '7' }, { in: '4\n-1 -2 -3 -4', out: '-1' }, { in: '3\n2 3 4', out: '9' }] },
      { id: 'G8p2', type: 'program', q: '读入 n（n<=20）和 n 个整数，输出最长严格上升子序列的长度。',
        samples: [{ in: '5\n1 3 2 4 5', out: '4' }],
        cases: [{ in: '5\n1 3 2 4 5', out: '4' }, { in: '4\n5 4 3 2', out: '1' }, { in: '4\n1 2 3 4', out: '4' }] },
    ],
  },
  {
    id: 'CSPJ_2022', name: 'CSP-J 2022 · 入门级', desc: 'CCF CSP 入门级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'CJ22c1', type: 'choice', q: '十进制 13 转成二进制是？', options: ['1101', '1011', '1110', '1001'], answer: 0 },
      { id: 'CJ22j1', type: 'judge', q: '字符数组以空字符 \0 作为字符串结束标志。', answer: true },
      { id: 'CJ22p1', type: 'program', q: '读入两个整数 a、b，输出它们中较大的那个。',
        samples: [{ in: '3 8', out: '8' }],
        cases: [{ in: '3 8', out: '8' }, { in: '-1 -5', out: '-1' }, { in: '4 4', out: '4' }] },
      { id: 'CJ22p2', type: 'program', q: '读入 n，输出 1 到 n 中所有偶数的和。',
        samples: [{ in: '6', out: '12' }],
        cases: [{ in: '6', out: '12' }, { in: '1', out: '0' }, { in: '10', out: '30' }] },
    ],
  },
  {
    id: 'CSPS_2022', name: 'CSP-S 2022 · 提高级', desc: 'CCF CSP 提高级真题精选',
    visibility: 'public', password: '', duration: 0, builtin: true,
    questions: [
      { id: 'CS22c1', type: 'choice', q: '哈希表在理想情况下的查找复杂度是？', options: ['O(1)', 'O(logn)', 'O(n)', 'O(n²)'], answer: 0 },
      { id: 'CS22j1', type: 'judge', q: '动态规划的核心思想是状态转移与最优子结构。', answer: true },
      { id: 'CS22p1', type: 'program', q: '读入 n 个整数，输出它们中的次大值（第二大的数）。',
        samples: [{ in: '4\n1 5 3 4', out: '4' }],
        cases: [{ in: '4\n1 5 3 4', out: '4' }, { in: '3\n10 20 30', out: '20' }, { in: '3\n-1 -2 -3', out: '-2' }] },
      { id: 'CS22p2', type: 'program', q: '读入两个正整数 a、b，输出它们的最大公约数。',
        samples: [{ in: '12 8', out: '4' }],
        cases: [{ in: '12 8', out: '4' }, { in: '7 3', out: '1' }, { in: '9 9', out: '9' }] },
    ],
  },
];

function isBuiltinId(id) {
  const s = String(id);
  return /^L[1-6]$/.test(s) || EXTRA_BUILTINS.some(function (t) { return t.id === s; });
}

function builtinSummaries() {
  const lv = exam.LEVELS.map(function (L) {
    return {
      id: 'L' + L.lv, builtin: true, name: L.name, desc: L.desc,
      visibility: 'public', locked: false, time: 'open',
      startAt: 0, endAt: 0, duration: 0, qcount: L.questions.length,
    };
  });
  const extra = EXTRA_BUILTINS.map(function (t) {
    return {
      id: t.id, builtin: true, name: t.name, desc: t.desc,
      visibility: 'public', locked: false, time: 'open',
      startAt: 0, endAt: 0, duration: 0, qcount: t.questions.length,
    };
  });
  return lv.concat(extra);
}

function timeStatus(t) {
  const now = Date.now();
  const s = Number(t.startAt || 0), e = Number(t.endAt || 0);
  if (s && now < s) return 'upcoming';
  if (e && now > e) return 'ended';
  return 'open';
}

function validateQuestions(qs) {
  if (!Array.isArray(qs) || !qs.length) return { ok: false, error: '至少要有 1 道题' };
  const seen = {}, out = [];
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i] || {};
    const type = q.type;
    let id = String(q.id || '').trim();
    if (!id || seen[id]) id = newId('q');
    seen[id] = 1;
    const nq = { id: id, type: type, q: String(q.q || '').slice(0, 2000) };
    if (!nq.q) return { ok: false, error: '第 ' + (i + 1) + ' 题题面不能为空' };
    if (type === 'choice') {
      const opts = (q.options || []).map(function (x) { return String(x).slice(0, 300); }).filter(function (x) { return x !== ''; });
      if (opts.length < 2) return { ok: false, error: '第 ' + (i + 1) + ' 题选择题至少要有 2 个选项' };
      nq.options = opts;
      const a = Number(q.answer);
      if (!Number.isInteger(a) || a < 0 || a >= opts.length) return { ok: false, error: '第 ' + (i + 1) + ' 题选择题正确答案无效' };
      nq.answer = a;
    } else if (type === 'judge') {
      nq.answer = q.answer === true || String(q.answer) === 'true';
    } else if (type === 'program') {
      const cases = (q.cases || []).map(function (c) {
        return { in: String(c.in || ''), out: String(c.out || '') };
      }).filter(function (c) { return c.in !== '' || c.out !== ''; });
      if (!cases.length) return { ok: false, error: '第 ' + (i + 1) + ' 题编程题至少要有 1 组测试用例' };
      nq.cases = cases;
      nq.samples = cases.slice(0, 1).map(function (c) { return { in: c.in, out: c.out }; });
    } else {
      return { ok: false, error: '第 ' + (i + 1) + ' 题题型无效' };
    }
    out.push(nq);
  }
  return { ok: true, questions: out };
}

function createTest(body) {
  const v = validateQuestions(body.questions);
  if (!v.ok) return { ok: false, error: v.error };
  const tests = readTests();
  const t = {
    id: newId('t'),
    name: String(body.name || '未命名测试').slice(0, 80),
    desc: String(body.desc || '').slice(0, 300),
    visibility: body.visibility === 'private' ? 'private' : 'public',
    password: body.visibility === 'private' ? String(body.password || '') : '',
    startAt: Number(body.startAt || 0) || 0,
    endAt: Number(body.endAt || 0) || 0,
    duration: Math.max(0, Number(body.duration || 0) || 0),
    questions: v.questions,
    created: Date.now(),
  };
  tests.push(t);
  writeTests(tests);
  return { ok: true, test: t };
}

function updateTest(id, body) {
  if (isBuiltinId(id)) return { ok: false, error: '默认测试不能修改' };
  const tests = readTests();
  const t = tests.filter(function (x) { return x.id === id; })[0];
  if (!t) return { ok: false, error: '没有这个测试' };
  if (body.name !== undefined) t.name = String(body.name).slice(0, 80);
  if (body.desc !== undefined) t.desc = String(body.desc).slice(0, 300);
  if (body.visibility !== undefined) t.visibility = body.visibility === 'private' ? 'private' : 'public';
  if (body.password !== undefined) t.password = t.visibility === 'private' ? String(body.password || '') : '';
  if (body.startAt !== undefined) t.startAt = Number(body.startAt) || 0;
  if (body.endAt !== undefined) t.endAt = Number(body.endAt) || 0;
  if (body.duration !== undefined) t.duration = Math.max(0, Number(body.duration) || 0);
  if (body.questions !== undefined) {
    const v = validateQuestions(body.questions);
    if (!v.ok) return { ok: false, error: v.error };
    t.questions = v.questions;
  }
  writeTests(tests);
  return { ok: true, test: t };
}

function deleteTest(id) {
  if (isBuiltinId(id)) return { ok: false, error: '默认测试不能删除' };
  const tests = readTests();
  const next = tests.filter(function (x) { return x.id !== id; });
  if (next.length === tests.length) return { ok: false, error: '没有这个测试' };
  writeTests(next);
  // 清掉学员在这个测试上的答题记录
  const all = readProg();
  let changed = false;
  for (const k of Object.keys(all)) if (all[k][id]) { delete all[k][id]; changed = true; }
  if (changed) writeProg(all);
  return { ok: true };
}

function adminList() {
  const builtins = builtinSummaries().map(function (x) { return Object.assign({}, x, { canDelete: false }); });
  const customs = readTests().map(function (t) {
    return {
      id: t.id, builtin: false, name: t.name, desc: t.desc,
      visibility: t.visibility, password: t.password,
      startAt: t.startAt, endAt: t.endAt, duration: t.duration,
      questions: t.questions, created: t.created, canDelete: true, time: timeStatus(t),
    };
  });
  return { ok: true, tests: builtins.concat(customs) };
}

// 学员列表：私有测试标 locked（解锁状态由客户端 localStorage 传入），不暴露密码与答案
function publicList(unlockedIds) {
  const unlocked = {};
  (Array.isArray(unlockedIds) ? unlockedIds : String(unlockedIds || '').split(',')).forEach(function (x) {
    if (x) unlocked[String(x)] = 1;
  });
  const items = builtinSummaries();
  for (const t of readTests()) {
    const needPw = t.visibility === 'private' && !unlocked[t.id];
    items.push({
      id: t.id, builtin: false, name: t.name, desc: t.desc,
      visibility: t.visibility, locked: needPw, time: timeStatus(t),
      startAt: t.startAt, endAt: t.endAt, duration: t.duration,
      qcount: t.questions.length,
    });
  }
  return { ok: true, tests: items };
}

function findTest(id) {
  const s = String(id);
  if (/^L[1-6]$/.test(s)) {
    const L = exam.levelOf(Number(s.slice(1)));
    if (!L) return null;
    return {
      id: s, name: L.name, builtin: true, visibility: 'public', password: '',
      duration: 0, questions: L.questions,
    };
  }
  const extra = EXTRA_BUILTINS.filter(function (t) { return t.id === s; })[0];
  if (extra) return extra;
  return readTests().filter(function (x) { return x.id === s; })[0];
}

// 学员取题面：内置直接给公开题；自定义校验密码 + 时间窗口，脱敏（不给答案/隐藏用例）
function detail(id, pw) {
  id = String(id || '');
  const t = findTest(id);
  if (!t) return { ok: false, error: '没有这个测试' };
  if (t.visibility === 'private' && String(pw || '') !== String(t.password)) {
    return { ok: false, error: '密码错误', needPassword: true };
  }
  const ts = t.builtin ? 'open' : timeStatus(t);
  if (ts === 'upcoming') return { ok: false, error: '测试还没开始', time: ts };
  if (ts === 'ended') return { ok: false, error: '测试已经结束', time: ts };
  const qs = t.questions.map(function (q) {
    const nq = { id: q.id, type: q.type, q: q.q };
    if (q.type === 'choice') nq.options = q.options.slice();
    if (q.type === 'program') nq.samples = (q.samples || []).map(function (s) { return { in: s.in, out: s.out }; });
    return nq;
  });
  return {
    ok: true, builtin: !!t.builtin, id: id, name: t.name, desc: t.desc || '',
    visibility: t.visibility, duration: t.duration || 0, time: ts, questions: qs,
  };
}

function gradeObjective(id, answers) {
  const t = findTest(id);
  if (!t) return null;
  const res = {}, _ = {};
  let correct = 0, total = 0;
  for (const q of t.questions) {
    if (q.type === 'program') continue;
    total++;
    const got = answers && answers[q.id];
    let ok = false;
    if (q.type === 'choice') ok = Number(got) === Number(q.answer);
    if (q.type === 'judge') ok = String(got) === String(q.answer);
    res[q.id] = ok;
    if (ok) correct++;
  }
  return { res: res, correct: correct, total: total, all: total > 0 && correct === total };
}

function judgeProgram(id, qid, code, uid) {
  const t = findTest(id);
  if (!t) return Promise.resolve({ ok: false, error: '没有这个测试' });
  const q = t.questions.filter(function (x) { return x.id === qid && x.type === 'program'; })[0];
  if (!q) return Promise.resolve({ ok: false, error: '没有这道编程题' });
  return ide.judgeOnce(code, q.cases, uid || 'exam', qid).then(function (r) {
    return Object.assign({ qid: qid }, r);
  });
}

function saveProgress(uid, id, answers, progEntry) {
  const all = readProg();
  const k = String(uid);
  if (!all[k]) all[k] = {};
  if (!all[k][id]) all[k][id] = { answers: {}, prog: {}, startedAt: Date.now() };
  const rec = all[k][id];
  if (answers) for (const qid of Object.keys(answers)) rec.answers[qid] = !!answers[qid];
  if (progEntry) rec.prog[progEntry.qid] = !!progEntry.ok;
  const t = findTest(id);
  const objAll = t ? t.questions.filter(function (x) { return x.type !== 'program'; }).every(function (x) { return rec.answers[x.id] === true; }) : false;
  const progAll = t ? t.questions.filter(function (x) { return x.type === 'program'; }).every(function (x) { return rec.prog[x.id] === true; }) : false;
  rec.passed = !!(t && objAll && progAll);
  writeProg(all);
  return { passed: rec.passed, objAll: objAll, progAll: progAll };
}

function userResult(uid, id) {
  return (readProg()[String(uid)] || {})[id] || null;
}

module.exports = {
  createTest, updateTest, deleteTest, adminList, publicList, detail,
  gradeObjective, judgeProgram, saveProgress, userResult, timeStatus,
};
