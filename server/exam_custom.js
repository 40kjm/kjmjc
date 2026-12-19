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
