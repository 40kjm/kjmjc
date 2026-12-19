'use strict';
/*
 * 分级测试题库：L1~L6，逐级解锁，难度递增。
 * 题型：choice(单选) / judge(判断) / program(编程，服务端多用例判题)。
 * 题量刻意少：每级 3 题，防止刷屏。作者（镀金）默认全部通过。
 * 进度存 data/exam_progress.json，按 uid 记录每级通过情况。
 */
const fs = require('fs');
const path = require('path');
const ide = require('./ide_runner');

const DATA_DIR = path.join(__dirname, 'data');
const PROGRESS_FILE = path.join(DATA_DIR, 'exam_progress.json');

/* 题库：answer 为选择题选项下标 / 判断题 true=对 false=错；程序题带 cases */
const LEVELS = [
  {
    lv: 1, name: 'L1 · 语法入门', desc: '变量、输入输出、最简单的一行代码',
    questions: [
      { id: 'L1c1', type: 'choice', q: 'C++ 程序从哪里开始执行？', options: ['main 函数', '第一行代码', 'include 语句', '文件末尾'], answer: 0 },
      { id: 'L1j1', type: 'judge', q: 'cout << "hello" 可以把文字输出到屏幕。', answer: true },
      { id: 'L1c2', type: 'choice', q: '在 C++ 中，用哪个语句把文字输出到屏幕？', options: ['printf()', 'cout <<', 'print()', 'echo'], answer: 1 },
      { id: 'L1p1', type: 'program', q: '读入两个整数 a 和 b，输出它们的和。',
        samples: [{ in: '1 2', out: '3' }],
        cases: [{ in: '1 2', out: '3' }, { in: '10 20', out: '30' }, { in: '-5 8', out: '3' }] },
      { id: 'L1p2', type: 'program', q: '读入一个整数 n，原样输出它。',
        samples: [{ in: '42', out: '42' }],
        cases: [{ in: '42', out: '42' }, { in: '-7', out: '-7' }, { in: '0', out: '0' }] },
    ],
  },
  {
    lv: 2, name: 'L2 · 顺序结构', desc: '算术运算、赋值、取整与取余',
    questions: [
      { id: 'L2c1', type: 'choice', q: '两个整数 7 和 2，表达式 7 / 2 的结果是？', options: ['3', '3.5', '4', '2'], answer: 0 },
      { id: 'L2c2', type: 'choice', q: '表达式 7 % 2 的结果是？', options: ['0', '1', '2', '3'], answer: 1 },
      { id: 'L2j2', type: 'judge', q: '赋值语句 a = a + 1 的作用是让 a 的值增加 1。', answer: true },
      { id: 'L2p1', type: 'program', q: '读入一个整数 n，输出它的平方（n×n）。',
        samples: [{ in: '5', out: '25' }],
        cases: [{ in: '5', out: '25' }, { in: '12', out: '144' }, { in: '0', out: '0' }] },
      { id: 'L2p2', type: 'program', q: '读入三个整数，输出它们的和。',
        samples: [{ in: '1 2 3', out: '6' }],
        cases: [{ in: '1 2 3', out: '6' }, { in: '10 20 30', out: '60' }, { in: '-1 2 -3', out: '-2' }] },
    ],
  },
  {
    lv: 3, name: 'L3 · 分支判断', desc: 'if / else，比较大小',
    questions: [
      { id: 'L3j1', type: 'judge', q: 'if (a > b) 中，当 a 等于 b 时条件成立。', answer: false },
      { id: 'L3c1', type: 'choice', q: '想判断 a 是否等于 b，应该写？', options: ['a = b', 'a == b', 'a === b', 'a eq b'], answer: 1 },
      { id: 'L3c2', type: 'choice', q: 'if (a < b) ... else ... 当 a >= b 时执行哪一段？', options: ['if 后面的语句', 'else 后面的语句', '两段都执行', '两段都不执行'], answer: 1 },
      { id: 'L3p1', type: 'program', q: '读入两个整数，输出其中较大的那个。',
        samples: [{ in: '3 7', out: '7' }],
        cases: [{ in: '3 7', out: '7' }, { in: '9 2', out: '9' }, { in: '-1 -5', out: '-1' }] },
      { id: 'L3p2', type: 'program', q: '读入一个整数 n：若 n>0 输出 POS，n<0 输出 NEG，否则输出 ZERO。',
        samples: [{ in: '5', out: 'POS' }],
        cases: [{ in: '5', out: 'POS' }, { in: '-3', out: 'NEG' }, { in: '0', out: 'ZERO' }] },
    ],
  },
  {
    lv: 4, name: 'L4 · 循环累加', desc: 'for / while，求和',
    questions: [
      { id: 'L4c1', type: 'choice', q: 'for (int i=1; i<=5; i++) 循环体执行几次？', options: ['4', '5', '6', '无限次'], answer: 1 },
      { id: 'L4j1', type: 'judge', q: 'while (循环条件为假) 时，循环体一次都不执行。', answer: true },
      { id: 'L4c2', type: 'choice', q: '循环 for (int i=2; i<=6; i++) 的循环体执行几次？', options: ['4', '5', '6', '7'], answer: 1 },
      { id: 'L4p1', type: 'program', q: '读入一个正整数 n，输出 1+2+…+n 的和。',
        samples: [{ in: '5', out: '15' }],
        cases: [{ in: '5', out: '15' }, { in: '10', out: '55' }, { in: '1', out: '1' }] },
      { id: 'L4p2', type: 'program', q: '读入正整数 n，输出 1 到 n 之间所有偶数的和。',
        samples: [{ in: '6', out: '12' }],
        cases: [{ in: '6', out: '12' }, { in: '10', out: '30' }, { in: '1', out: '0' }] },
    ],
  },
  {
    lv: 5, name: 'L5 · 数组与找最值', desc: '数组、遍历、最大值',
    questions: [
      { id: 'L5c1', type: 'choice', q: 'int a[5]; 数组的下标范围是？', options: ['1~5', '0~4', '0~5', '1~4'], answer: 1 },
      { id: 'L5j1', type: 'judge', q: '数组 a[5] 一共有 5 个元素。', answer: true },
      { id: 'L5c2', type: 'choice', q: 'int a[10]; 可以存放多少个整数？', options: ['9', '10', '11', '不确定'], answer: 1 },
      { id: 'L5p1', type: 'program', q: '先读入整数 n，再读入 n 个整数，输出其中最大的一个。',
        samples: [{ in: '5\n3 9 1 7 4', out: '9' }],
        cases: [{ in: '5\n3 9 1 7 4', out: '9' }, { in: '3\n-2 -8 -1', out: '-1' }, { in: '1\n42', out: '42' }] },
      { id: 'L5p2', type: 'program', q: '先读入整数 n，再读入 n 个整数，输出其中最小的一个。',
        samples: [{ in: '4\n8 3 9 1', out: '1' }],
        cases: [{ in: '4\n8 3 9 1', out: '1' }, { in: '3\n-2 -8 -1', out: '-8' }, { in: '1\n42', out: '42' }] },
    ],
  },
  {
    lv: 6, name: 'L6 · 函数与综合', desc: '函数、简单算法综合',
    questions: [
      { id: 'L6c1', type: 'choice', q: '函数返回值类型写成 void 表示？', options: ['返回 0', '不返回值', '返回空字符串', '随便返回'], answer: 1 },
      { id: 'L6j1', type: 'judge', q: '把功能写成函数，可以让代码复用、更好维护。', answer: true },
      { id: 'L6j2', type: 'judge', q: '函数可以有参数，也可以没有参数。', answer: true },
      { id: 'L6p1', type: 'program', q: '读入一个整数 n，判断它是不是质数：是输出 YES，否则输出 NO。',
        samples: [{ in: '7', out: 'YES' }],
        cases: [{ in: '7', out: 'YES' }, { in: '8', out: 'NO' }, { in: '1', out: 'NO' }, { in: '13', out: 'YES' }] },
      { id: 'L6p2', type: 'program', q: '读入整数 n（1<=n<=10），输出 n 的阶乘。',
        samples: [{ in: '5', out: '120' }],
        cases: [{ in: '5', out: '120' }, { in: '3', out: '6' }, { in: '10', out: '3628800' }, { in: '1', out: '1' }] },
    ],
  },
];

function readProgress() {
  try {
    const o = JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8'));
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}
function writeProgress(o) {
  const tmp = PROGRESS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1), 'utf8');
  fs.renameSync(tmp, PROGRESS_FILE);
}

// 学员看到的题库：选择题/判断题不暴露答案，程序题只给样例不给隐藏用例
function publicLevels() {
  return LEVELS.map((L) => ({
    lv: L.lv, name: L.name, desc: L.desc,
    questions: L.questions.map((q) => {
      const base = { id: q.id, type: q.type, q: q.q };
      if (q.type === 'choice') base.options = q.options.slice();
      if (q.type === 'program') base.samples = (q.samples || []).map((s) => ({ in: s.in, out: s.out }));
      return base;
    }),
  }));
}

function levelOf(lv) { return LEVELS.filter((x) => x.lv === Number(lv))[0]; }

// 汇总某学员的解锁/通过状态。gold 作者全部解锁通过。
function statusFor(uid, gold) {
  const prog = readProgress()[String(uid)] || {};
  const passed = prog.passed || {};
  const answers = prog.answers || {};
  const levels = LEVELS.map((L) => {
    const isPassed = gold ? true : !!passed[L.lv];
    return {
      lv: L.lv, name: L.name, desc: L.desc,
      unlocked: gold || L.lv === 1 || !!passed[L.lv - 1],
      passed: isPassed,
      answers: gold ? {} : (answers[L.lv] || {}),
    };
  });
  return { levels };
}

// 判客观题（选择/判断），返回每题对错。程序题不在这里判。
function gradeObjective(lv, answers) {
  const L = levelOf(lv);
  if (!L) return null;
  const res = {};
  let correct = 0, total = 0;
  for (const q of L.questions) {
    if (q.type === 'program') continue;
    total++;
    const got = answers && answers[q.id];
    let ok = false;
    if (q.type === 'choice') ok = Number(got) === Number(q.answer);
    if (q.type === 'judge') ok = String(got) === String(q.answer);
    res[q.id] = ok;
    if (ok) correct++;
  }
  return { res, correct, total, all: total > 0 && correct === total };
}

// 程序题判题：编译一次跑全部用例
function judgeProgram(lv, qid, code, uid) {
  const L = levelOf(lv);
  if (!L) return Promise.resolve({ ok: false, error: '没有这个等级' });
  const q = L.questions.filter((x) => x.id === qid && x.type === 'program')[0];
  if (!q) return Promise.resolve({ ok: false, error: '没有这道编程题' });
  return ide.judgeOnce(code, q.cases, uid || 'exam', qid).then((r) => Object.assign({ qid }, r));
}

// 保存客观题成绩；若该级全部题（客观+程序）都过则标记通过
function saveObjective(uid, lv, grade, progPassedMap) {
  const all = readProgress();
  const key = String(uid);
  if (!all[key]) all[key] = { passed: {}, answers: {}, prog: {} };
  const rec = all[key];
  if (!rec.passed) rec.passed = {};
  if (!rec.answers) rec.answers = {};
  if (!rec.prog) rec.prog = {};
  rec.answers[lv] = Object.assign({}, rec.answers[lv] || {}, grade.res);
  if (progPassedMap) for (const pid of Object.keys(progPassedMap)) rec.prog[pid] = !!progPassedMap[pid];
  const L = levelOf(lv);
  const progAll = L.questions.filter((x) => x.type === 'program').every((x) => rec.prog[x.id]);
  const objAll = L.questions.filter((x) => x.type !== 'program').every((x) => rec.answers[lv] && rec.answers[lv][x.id]);
  const isPassed = progAll && objAll;
  if (isPassed) rec.passed[lv] = true;
  writeProgress(all);
  return { passed: isPassed, progAll, objAll };
}

// 保存程序题通过状态（客观题另存），并判断是否整级通过
function saveProgram(uid, lv, qid, ok) {
  const all = readProgress();
  const key = String(uid);
  if (!all[key]) all[key] = { passed: {}, answers: {}, prog: {} };
  const rec = all[key];
  if (!rec.passed) rec.passed = {};
  if (!rec.answers) rec.answers = {};
  if (!rec.prog) rec.prog = {};
  rec.prog[qid] = !!ok;
  const L = levelOf(lv);
  const progAll = L.questions.filter((x) => x.type === 'program').every((x) => rec.prog[x.id]);
  const objAll = L.questions.filter((x) => x.type !== 'program').every((x) => rec.answers[lv] && rec.answers[lv][x.id]);
  const isPassed = progAll && objAll;
  if (isPassed) rec.passed[lv] = true;
  writeProgress(all);
  return { passed: isPassed, progAll, objAll };
}

module.exports = {
  LEVELS, publicLevels, statusFor, gradeObjective, judgeProgram,
  saveObjective, saveProgram, levelOf,
};
