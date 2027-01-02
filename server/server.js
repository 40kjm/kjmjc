'use strict';
const aiGen = require('./ai_gen');
const ideRunner = require('./ide_runner');
const exam = require('./exam');
const examCustom = require('./exam_custom');
const audit = require('./audit');
/*
 * kjm教程 学习总结托管后端  V3.0
 * ------------------------------------------------------------
 * 零依赖：只用 Node 自带模块，不需要 npm install。
 *
 * 流程：
 *   程序 POST /api/progress   只传进度（姓名、已读章节、已做题号）
 *   服务端按姓名找旧记录，合并（并集 = 哪个高用哪个）
 *   服务端用 content.json 渲染速查总结页，存盘
 *   返回永久链接，程序自己打开
 *
 * 公开接口（不需要密码，只能看到名字和进度，看不到 IP / UA / 上传记录）：
 *   GET  /                 首页：排行榜（排名 + 姓名 + 已读 + 已做）
 *   GET  /changelog        更新日志
 *   GET  /favicon.ico      网站图标（/favicon.jpg 同）
 *   GET  /healthz          健康检查
 *   POST /api/progress     上传进度，服务端合并 + 生成页面
 *   GET  /api/progress     查某人进度（?name=xxx），只返回已读/已做
 *   GET  /s/<uid>          某人的速查页（永久链接，姓名不变链接不变）
 *   GET  /api/raw/<uid>    下载该页
 *   GET  /api/list         排行榜数据（不含 IP / UA / 时间 / 版本）
 *   GET  /api/version      客户端版本号和升级包大小（自动升级用）
 *   GET  /api/download     下载最新客户端 exe
 *   GET  /api/tk/total     题库一共多少题
 *   GET  /api/tk/count     某章有几道题（?w=章节号）
 *   GET  /api/tk/list      某章题目清单（?w=章节号&offset=&limit=）
 *   GET  /api/tk/get       某章第 i 题是哪道（?w=章节号&i=第几题），返回题目地址
 *
 * 管理员（要密码）：
 *   GET  /admin                管理后台页面
 *   POST /api/admin/login      登录
 *   GET  /api/admin/overview   学员进度 + IP + 上传记录
 *   GET  /api/admin/content    章节 + 题库
 *   POST /api/admin/chapter    增 / 改 / 删章节
 *   POST /api/admin/problem    增 / 删题目
 *   GET  /api/admin/bank       在线题库状态（?list=1&offset=&limit=&kw= 列出题目）
 *   POST /api/admin/bank       拉取 / 自动分章 / 安排到章节 / 清空
 *   POST /api/admin/student    删学员记录
 *   POST /api/admin/rebuild    重新生成全部页面
 *
 * 存储：
 *   content/seed.json      初始内容（只读，跟代码一起发布）
 *   data/content.json      可编辑内容（管理员改的存这里，优先于 seed）
 *   data/u_<uid>.json      学员进度（含 IP、UA、每次上传记录）
 *   data/u_<uid>.html      服务端生成的页面
 *   data/index.json        列表索引，坏了能按 data 目录重建
 *   public/kjm.exe         最新客户端（客户端自动升级下载它）
 *   data/bank.json         在线题库（从洛谷 / 一本通拉来的题）
 *   data/assign.json       在线题库的题 → 章节号
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const social = require('./social');
const accounts = require('./accounts');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const SEED_FILE = path.join(__dirname, 'content', 'seed.json');
const CONTENT_FILE = path.join(DATA_DIR, 'content.json');
const INDEX_FILE = path.join(DATA_DIR, 'index.json');
const MAX_BODY = 4 * 1024 * 1024;
const VERSION = 'V3.11.1';
// 聊天附件：允许的扩展名→MIME 白名单（防上传脚本/可执行文件）
const FILE_ALLOW = { txt:'text/plain', md:'text/plain', json:'application/json',
  pdf:'application/pdf', doc:'application/msword',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt:'application/vnd.ms-powerpoint', pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv:'text/csv', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp',
  zip:'application/zip', rar:'application/x-rar-compressed', '7z':'application/x-7z-compressed',
  cpp:'text/plain', c:'text/plain', h:'text/plain', py:'text/plain', java:'text/plain',
  js:'text/plain', html:'text/html', css:'text/css', sql:'text/plain', log:'text/plain' };
// 从消息的 file 字段还原安全下载信息，防伪造 URL 指向别处
function parseFileField(f) {
  if (!f || typeof f !== 'object') return null;
  const fn = String(f.name || '').slice(0, 120);
  const ext = String(f.ext || '').toLowerCase();
  const id = String(f.id || '');
  if (!fn || !FILE_ALLOW[ext] || !/^[A-Za-z0-9]{12,20}$/.test(id)) return null;
  const fp = path.join(__dirname, 'data', 'files', id + '.' + ext);
  if (!fs.existsSync(fp)) return null;
  let size = Number(f.size);
  if (!isFinite(size) || size < 0) size = fs.statSync(fp).size;
  return { id: id, name: fn, ext: ext, size: size, url: '/file/' + id + '.' + ext };
}
// 发布专用密钥：只用于 data 备份导出/灌回，固定不变，与管理员密码完全独立。
// 发布流程用它保护快照接口；普通访客和管理员密码都无法访问这些数据接口。
const DEPLOY_KEY = process.env.KJM_DEPLOY_KEY || 'CHANGE_ME_DEPLOY_KEY';

// 管理员密码：存 data/admin_secret.json，可由作者在线修改；文件不存在时用环境变量或默认值
const ADMIN_SECRET_FILE = path.join(__dirname, 'data', 'admin_secret.json');
const DEFAULT_ADMIN_PASS = process.env.ADMIN_PASS || 'kjm2026';
function readAdminPass() {
  try {
    const o = JSON.parse(fs.readFileSync(ADMIN_SECRET_FILE, 'utf8'));
    if (o && typeof o.pass === 'string' && o.pass) return o.pass;
  } catch (e) {}
  return DEFAULT_ADMIN_PASS;
}
function writeAdminPass(p) {
  try {
    fs.mkdirSync(path.dirname(ADMIN_SECRET_FILE), { recursive: true });
    const tmp = ADMIN_SECRET_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ pass: String(p) }, null, 1), 'utf8');
    fs.renameSync(tmp, ADMIN_SECRET_FILE);
    return true;
  } catch (e) { return false; }
}

fs.mkdirSync(DATA_DIR, { recursive: true });

// 网站图标：启动时读进内存，/favicon.ico 和 /favicon.jpg 都返回它
const FAVICON_FILE = path.join(__dirname, 'public', 'favicon.jpg');
// 客户端自动升级：把最新 exe 放到 public/kjm.exe，服务端只报版本号和文件大小
const CLIENT_FILE = path.join(__dirname, 'public', 'kjm.exe');
const DESKTOP_FILE = path.join(__dirname, 'public', 'kjm-ide.zip');
const SETUP_FILE = path.join(__dirname, 'public', 'kjm-setup.exe');
const DESKTOP_VER = process.env.DESKTOP_VER || 'V12.5.0';
const CLIENT_VER = process.env.CLIENT_VER || 'V8.4.1';
let FAVICON_BUF = null;
try {
  FAVICON_BUF = fs.readFileSync(FAVICON_FILE);
} catch (e) {
  FAVICON_BUF = null;
}

// 页面 head 里统一插这段
const FAVICON_LINK =
  '<link rel="icon" type="image/jpeg" href="/favicon.jpg">' +
  '<link rel="apple-touch-icon" href="/favicon.jpg">';

/* ------------------------------ 工具 ------------------------------ */

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function fmtTime(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso || '';
  return (
    d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
    ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  );
}

function uidOf(name) {
  return crypto
    .createHash('sha1')
    .update('kjm|' + name, 'utf8')
    .digest('hex')
    .slice(0, 12);
}

function cleanName(s) {
  let n = String(s == null ? '' : s).trim();
  n = n.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 40);
  return n || '同学';
}

// 真实网络出口 IP：只用于 IP 封禁、限流、作者白名单
function realIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) {
    const first = String(xff).split(',')[0].trim();
    if (first) return first;
  }
  const xr = req.headers['x-real-ip'];
  if (xr) return String(xr).trim();
  const a = req.socket && req.socket.remoteAddress;
  return a ? String(a).replace(/^::ffff:/, '') : '';
}

// 设备凭证：客户端本地持久化的 32 位随机 token，用于替代「IP 即账号」。
// 同一局域网 / 同一出口代理的不同设备不再串号；老客户端没有 token 时仍按 IP 兼容。
const DEV_FILE = path.join(__dirname, 'data', 'devices.json');
function readDevices() {
  try {
    const o = JSON.parse(fs.readFileSync(DEV_FILE, 'utf8'));
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}
function writeDevices(m) {
  const tmp = DEV_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(m, null, 1), 'utf8');
  fs.renameSync(tmp, DEV_FILE);
}
function deviceToken(req) {
  const h = req.headers['x-kjm-device'] || (req.url && new URL(req.url, 'http://x').searchParams.get('device'));
  const s = String(h || '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(s) ? s : '';
}
// 业务身份键：作者设备凭证（dev:<token>）优先，其次设备绑定身份，最后退回真实 IP
function clientIp(req) {
  if (req && req.__kjmIdent) return req.__kjmIdent;
  let out = '';
  const dv = deviceToken(req);
  const rip = realIp(req);
  const devIdent = dv ? 'dev:' + dv : '';
  // 特权统一认设备凭证：只要该 dev:<token> 在作者白名单里，出口 IP 怎么变都是作者身份
  if (devIdent && (social.isGoldIp(devIdent) || social.isAuthorIdent(devIdent))) {
    out = devIdent;
  } else if (dv) {
    const m = readDevices();
    if (m[dv]) out = String(m[dv]);
    else out = devIdent;
  } else out = rip;
  if (req) req.__kjmIdent = out;
  return out;
}

function shortUa(ua) {
  const s = String(ua || '').trim();
  return s.length > 120 ? s.slice(0, 120) + '…' : s;
}

/* ------------------------------ 内容 ------------------------------ */

function normContent(c) {
  const chapters = Array.isArray(c && c.chapters) ? c.chapters : [];
  const problems = Array.isArray(c && c.problems) ? c.problems : [];
  const outCh = [];
  for (const ch of chapters) {
    const w = Number(ch && ch.w);
    if (!Number.isFinite(w)) continue;
    outCh.push({
      w: Math.floor(w),
      name: String((ch && ch.name) || '').slice(0, 80),
      secs: (Array.isArray(ch && ch.secs) ? ch.secs : [])
        .map((x) => String(x || '').slice(0, 60))
        .filter((x) => x),
      keys: (Array.isArray(ch && ch.keys) ? ch.keys : [])
        .map((x) => String(x || '').slice(0, 200))
        .filter((x) => x),
      code: (Array.isArray(ch && ch.code) ? ch.code : [])
        .map((x) => String(x || '').slice(0, 200))
        .filter((x) => x),
    });
  }
  outCh.sort((a, b) => a.w - b.w);
  const outPr = [];
  for (const p of problems) {
    const w = Number(p && p.w);
    if (!Number.isFinite(w)) continue;
    const id = String((p && p.id) || '').trim().slice(0, 30);
    if (!id) continue;
    outPr.push({
      w: Math.floor(w),
      id,
      title: String((p && p.title) || '').slice(0, 80),
      dif: String((p && p.dif) || '').slice(0, 20),
    });
  }
  return { chapters: outCh, problems: outPr };
}

function loadContent() {
  try {
    return normContent(JSON.parse(fs.readFileSync(CONTENT_FILE, 'utf8')));
  } catch (e) {
    // 没有可编辑副本，往下读 seed
  }
  try {
    const seed = normContent(JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')));
    saveContent(seed);
    return seed;
  } catch (e) {
    console.error('读取 content/seed.json 失败：', e.message);
    return { chapters: [], problems: [] };
  }
}

function saveContent(c) {
  const tmp = CONTENT_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(c, null, 1), 'utf8');
  fs.renameSync(tmp, CONTENT_FILE);
}

let CONTENT = loadContent();

// AI 模拟题（服务端参数化生成 + 离线精编题库，与正常题一样计费/发奖）
const AI_FILE = path.join(__dirname, 'content', 'ai_exams.json');
const AI_GEN_FILE = path.join(DATA_DIR, 'ai_generated.json'); // 即时生成的题持久化，随 deploy 快照备份
let AI_BANK = {};
let AI_BANK_LIST = [];
try {
  AI_BANK_LIST = JSON.parse(fs.readFileSync(AI_FILE, 'utf8')).problems || [];
  for (const q of AI_BANK_LIST) AI_BANK[String(q.id).toUpperCase()] = q;
} catch (e) { AI_BANK_LIST = []; }
let AI_GEN = {};
let AI_GEN_LIST = [];
try {
  AI_GEN_LIST = JSON.parse(fs.readFileSync(AI_GEN_FILE, 'utf8')).problems || [];
  for (const q of AI_GEN_LIST) AI_GEN[String(q.id).toUpperCase()] = q;
} catch (e) { AI_GEN_LIST = []; }
function aiSaveGenerated() {
  try {
    const tmp = AI_GEN_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ problems: AI_GEN_LIST }));
    fs.renameSync(tmp, AI_GEN_FILE);
  } catch (e) {}
}
function aiAll() { return Object.assign({}, AI_GEN, AI_BANK); }
const AI_SESSION = new Map(); // 即时生成的题内存索引，供 /api/problem 与样例测试取题面
function aiRemember(list, persist) {
  for (const q of list || []) {
    const k = String(q.id).toUpperCase();
    AI_SESSION.set(k, q);
    if (q && q.dif != null) { EXTRA_DIF[k] = q.dif; EXTRA_DIF[k.toUpperCase()] = q.dif; }
    if (!AI_BANK[k] && !AI_GEN[k]) {
      AI_GEN[k] = q;
      AI_GEN_LIST.push(q);
      if (AI_GEN_LIST.length > 500) {
        const drop = AI_GEN_LIST.shift();
        const dk = String(drop.id).toUpperCase();
        delete AI_GEN[dk]; AI_SESSION.delete(dk);
      }
    }
  }
  if (persist) aiSaveGenerated();
}
// 外部 GESP 题库（从「登神长阶」导入，落盘到服务端 content/gesp_bank.json）
const GESP_FILE = path.join(__dirname, 'content', 'gesp_bank.json');
let GESP_BANK = {};
let GESP_LIST = [];
let GESP_CHAPTERS = [];
let GESP_LEVELS = [];
try {
  const gb = JSON.parse(fs.readFileSync(GESP_FILE, 'utf8'));
  GESP_LEVELS = gb.levels || [];
  GESP_CHAPTERS = gb.chapters || [];
  GESP_LIST = (gb.problems || []).map((q) => ({
    id: q.id, title: q.title, cat: 'GESP题库', levelId: q.levelId, chapterId: q.chapterId,
    paperId: q.paperId, exam: q.exam, dif: q.dif, tags: q.tags || [], gesp: true
  }));
  for (const q of gb.problems || []) GESP_BANK[String(q.id)] = q;
} catch (e) { GESP_LIST = []; }
// 动态题难度表：新生成的 AI 题即时加入，不受基础 DIFF_MAP 缓存影响
const EXTRA_DIF = {};
for (const k of Object.keys(GESP_BANK)) EXTRA_DIF[k] = GESP_BANK[k].dif;
for (const k of Object.keys(aiAll())) if (aiAll()[k] && aiAll()[k].dif != null) {
  EXTRA_DIF[k] = aiAll()[k].dif;
  EXTRA_DIF[k.toUpperCase()] = aiAll()[k].dif;
}
function isAiPid(pid) {
  const k = String(pid || '').toUpperCase();
  return !!(AI_BANK[k] || AI_GEN[k] || AI_SESSION.has(k));
}
function isGespPid(pid) { return !!GESP_BANK[String(pid || '')]; }
const AI_HITS = new Map();
function aiRateLimit(ip) {
  const now = Date.now();
  const arr = (AI_HITS.get(ip) || []).filter((t) => now - t < 10000);
  if (arr.length >= 30) return false;
  arr.push(now); AI_HITS.set(ip, arr);
  return true;
}
// 统一清洗题面里的 LaTeX 行内公式（$8$、$x_i$、$\le$ 等），服务端直接下发可读文本
function cleanMath(s) {
  if (typeof s !== 'string' || s.indexOf('$') < 0) return s;
  function tex(x) {
    return x.replace(/\\text\{([^{}]*)\}/g, '$1')
      .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
      .replace(/\\(?:d?frac)\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
      .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
      .replace(/\\sum/g, '∑').replace(/\\prod/g, '∏')
      .replace(/\\begin\{array\}\{[^}]*\}/g, '').replace(/\\end\{array\}/g, '')
      .replace(/\\hline/g, '')
      .replace(/\\xrightarrow\{([^{}]*)\}/g, ' → $1 ')
      .replace(/\\(?:le|leq)/g, '≤').replace(/\\(?:ge|geq)/g, '≥')
      .replace(/\\times/g, '×').replace(/\\div/g, '÷')
      .replace(/\\cdots/g, '⋯').replace(/\\ldots/g, '…')
      .replace(/\\neq/g, '≠').replace(/\\approx/g, '≈').replace(/\\infty/g, '∞')
      .replace(/\\(?:to|rightarrow|Rightarrow)/g, '→')
      .replace(/\\(?:left|right|displaystyle|big|Big)/g, '')
      .replace(/\\(?:,|;|!|:)/g, ' ')
      .replace(/\\\\/g, '\n')
      .replace(/\\&/g, '&')
      .replace(/_\{([^{}]+)\}/g, '$1').replace(/\^\{([^{}]+)\}/g, '$1')
      .replace(/_([A-Za-z0-9]|\{[^{}]*\})/g, (_, a) => a.replace(/[{}]/g, ''))
      .replace(/\^([A-Za-z0-9]|\{[^{}]*\})/g, (_, a) => a.replace(/[{}]/g, ''))
      .replace(/\\([A-Za-z]+)/g, '$1').trim();
  }
  const looksMath = (a) => {
    const t = String(a || '').trim();
    return !!t && t.length <= 60 && !/[，。；：、！？（）【】]/.test(t) && !/[\u4e00-\u9fa5]{3,}/.test(t);
  };
  return s.replace(/\$\$([\s\S]+?)\$\$/g, (_, a) => tex(a))
    .replace(/(^|[^\\A-Za-z0-9])\$([^$\n]+?)\$(?!\d)/g, (all, pre, a) => looksMath(a) ? pre + tex(a) : all);
}
function aiAsStatement(q) {
  return {
    ok: true, pid: q.id, title: q.title, dif: q.dif, samples: q.samples || [],
    desc: cleanMath((q.desc || '') + '\n\n【输入格式】' + (q.inputSpec || '') + '\n【输出格式】' + (q.outputSpec || '')),
    input: '', output: '', hint: cleanMath(q.hint || ''), guide: q.guide || [], ai: true, url: ''
  };
}
function gespAsStatement(q) {
  const hint = cleanMath(q.hint || '');
  return {
    ok: true, pid: q.id, title: q.title, dif: q.dif, samples: q.samples || [],
    desc: cleanMath(q.desc || ''), input: '', output: '', hint,
    guide: [
      hint || '先读懂输入格式与输出要求，找出题目给的量与要算的量。',
      '把处理过程拆成读入 → 核心计算/模拟 → 输出三步，先确定每一步需要哪些变量。',
      '自查边界数据（最小值、最大值、空输入、重复值），核对复杂度是否落在时限内；不直接给答案代码。'
    ],
    gesp: true, ai: false, url: '', levelId: q.levelId, chapterId: q.chapterId, paperId: q.paperId
  };
}

// 真题难度表（服务端权威，防客户端伪造难度少扣币）
const EXAM_FILE = path.join(__dirname, 'content', 'exams.json');
let EXAM_DIF = {};
try {
  const ex = JSON.parse(fs.readFileSync(EXAM_FILE, 'utf8'));
  for (const q of ex.exams || []) if (q && q.id) EXAM_DIF[String(q.id)] = q.dif;
} catch (e) { EXAM_DIF = {}; }

// 章节与题目的难度映射：章节取该章题目平均难度，无题章节按章节阶段估算
let DIFF_MAP = null;
function difficultyMap() {
  if (DIFF_MAP) return { chapters: DIFF_MAP.chapters, problems: Object.assign({}, DIFF_MAP.problems, EXTRA_DIF) };
  const chapters = {};
  const problems = {};
  for (const p of allProblemsCached()) {
    if (p && p.id) problems[String(p.id)] = p.dif;
  }
  for (const q of Object.keys(EXAM_DIF)) problems[q] = EXAM_DIF[q];
  for (const c of (CONTENT.chapters || [])) {
    const ps = problemsOfChapter(c.w);
    if (ps.length) {
      let sum = 0;
      for (const p of ps) sum += social.difLevel(p.dif);
      chapters[c.w] = Math.max(1, Math.min(7, Math.round(sum / ps.length)));
    } else {
      chapters[c.w] = c.w <= 12 ? 1 : c.w <= 26 ? 2 : c.w <= 36 ? 3 : c.w <= 46 ? 4 : 5;
    }
  }
  DIFF_MAP = { chapters, problems };
  return { chapters, problems: Object.assign({}, problems, EXTRA_DIF) };
}
function authoritativeDif(pid) {
  const k = String(pid || '').toUpperCase().replace(/^W/, 'B');
  const pmap = difficultyMap().problems;
  const direct = pmap[k] || pmap[String(pid || '')];
  if (direct != null) return direct;
  return 2; // 未收录题按普及-
}

/* ------------------------------ 聊天室 ------------------------------ */

const CHAT_FILE = path.join(DATA_DIR, 'chat.json');
const CHAT_MAX = 500;
const CHAT_LAST = new Map(); // key = name|ip，用于简单限频

function loadChat() {
  try {
    const j = JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8'));
    return Array.isArray(j) ? j.slice(-CHAT_MAX) : [];
  } catch (e) {
    return [];
  }
}

function saveChat(list) {
  const tmp = CHAT_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(list.slice(-CHAT_MAX)), 'utf8');
  fs.renameSync(tmp, CHAT_FILE);
}

// 聊天实时推送：服务端主动把新消息推给已连接的客户端，浏览器端不会卡在轮询上
const CHAT_SSE = new Set(); // { res }
const GROUP_SSE = new Map(); // gid -> Set({ res, name })

function sseStart(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 1500\n\n');
}

function sseSend(res, event, obj) {
  try {
    res.write('event: ' + event + '\ndata: ' + JSON.stringify(obj) + '\n\n');
  } catch (e) {
    // 连接已断开，交给 close 事件清理
  }
}

function keepSseAlive(res) {
  const t = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (e) { clearInterval(t); }
  }, 15000);
  return t;
}

function broadcastChat(msg) {
  const all = loadChat();
  const last = all.length ? all[all.length - 1].id : 0;
  for (const c of CHAT_SSE) sseSend(c.res, 'chat', { ok: true, msgs: [msg], last });
}

function broadcastGroup(gid, msg) {
  const set = GROUP_SSE.get(String(gid));
  if (!set) return;
  for (const c of set) sseSend(c.res, 'group', { ok: true, msgs: [msg], last: msg.id });
}

/* ------------------------------ IP 封禁 ------------------------------ */

const BAN_FILE = path.join(DATA_DIR, 'banned.json');

function loadBans() {
  try {
    const j = JSON.parse(fs.readFileSync(BAN_FILE, 'utf8'));
    return new Set(Array.isArray(j) ? j.map((x) => String(x || '').trim()).filter((x) => x) : []);
  } catch (e) {
    return new Set();
  }
}

let BANS = loadBans();

function saveBans() {
  const tmp = BAN_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(Array.from(BANS)), 'utf8');
  fs.renameSync(tmp, BAN_FILE);
}

/* ------------------------------ 在线题库（洛谷 / 一本通） ------------------------------ */

const https = require('https');
const BANK_FILE = path.join(DATA_DIR, 'bank.json');
const ASSIGN_FILE = path.join(DATA_DIR, 'assign.json');

// 来源：luogu = 洛谷题库(P 系列)，yiben = 信息学奥赛一本通(B 系列)
const LUOGU_TYPES = { luogu: 'P', yiben: 'B' };
const SOURCE_NAMES = { luogu: '洛谷题库', yiben: '信息学奥赛一本通' };
const DIFF_NAMES = {
  1: '入门',
  2: '普及-',
  3: '普及/提高-',
  4: '普及+/提高-',
  5: '提高+/省选-',
  6: '省选/NOI-',
  7: 'NOI/NOI+/CTSC',
};
const LUOGU_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  'X-Requested-With': 'XMLHttpRequest',
  Accept: 'text/html,application/xhtml+xml',
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpsGetText(url, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      return reject(new Error('网址不对'));
    }
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        headers: headers || {},
        timeout: timeoutMs || 15000,
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          let next;
          try {
            next = new URL(res.headers.location, url).toString();
          } catch (e) {
            return reject(new Error('重定向地址不对'));
          }
          return resolve(httpsGetText(next, headers, timeoutMs));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode));
        }
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size > 8 * 1024 * 1024) {
            req.destroy();
            reject(new Error('响应太大'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('请求超时'));
    });
    req.on('error', reject);
    req.end();
  });
}

function luoguListUrl(type, page) {
  return (
    'https://www.luogu.com.cn/problem/list?type=' +
    encodeURIComponent(type) +
    '&page=' +
    encodeURIComponent(String(page)) +
    '&_contentOnly=1'
  );
}

function parseLuoguList(html) {
  const m = /<script id="lentille-context" type="application\/json">([\s\S]*?)<\/script>/.exec(
    html
  );
  if (!m) throw new Error('页面里没有题单数据');
  let j;
  try {
    j = JSON.parse(m[1]);
  } catch (e) {
    throw new Error('题单数据不是合法 JSON');
  }
  const pr = j && j.data && j.data.problems;
  if (!pr || !Array.isArray(pr.result)) throw new Error('题单数据结构不对');
  return {
    count: Number(pr.count) || 0,
    perPage: Number(pr.perPage) || 50,
    result: pr.result,
  };
}

function loadBank() {
  try {
    const j = JSON.parse(fs.readFileSync(BANK_FILE, 'utf8'));
    const list = Array.isArray(j && j.list) ? j.list : [];
    const out = [];
    for (const p of list) {
      const id = String((p && p.id) || '').trim().slice(0, 30);
      if (!id) continue;
      const d = Number(p && p.d) || 0;
      out.push({
        id,
        title: String((p && p.title) || '').slice(0, 80),
        d,
        dif: String((p && p.dif) || DIFF_NAMES[d] || '未定级').slice(0, 20),
      });
    }
    return {
      source: LUOGU_TYPES[j && j.source] ? j.source : '',
      pulledAt: String((j && j.pulledAt) || ''),
      list: out,
    };
  } catch (e) {
    return { source: '', pulledAt: '', list: [] };
  }
}

function saveBank(b) {
  const tmp = BANK_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(b), 'utf8');
  fs.renameSync(tmp, BANK_FILE);
}

function loadAssign() {
  try {
    const j = JSON.parse(fs.readFileSync(ASSIGN_FILE, 'utf8'));
    const out = {};
    if (j && typeof j === 'object') {
      for (const k of Object.keys(j)) {
        const w = normW(j[k]);
        if (w !== null) out[String(k).slice(0, 30)] = w;
      }
    }
    return out;
  } catch (e) {
    return {};
  }
}

function saveAssign(a) {
  const tmp = ASSIGN_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a), 'utf8');
  fs.renameSync(tmp, ASSIGN_FILE);
}

let BANK = loadBank();
let ASSIGN = loadAssign();

// 拉取进度（后台任务，前端轮询）
let PULL = { running: false, source: '', page: 0, pages: 0, got: 0, error: '' };

/*
 * 全部题目 = 教程自带的 230 题 + 在线题库里已安排章节的题。
 * 顺序固定：先自带题，再在线题，所以「第几题」是稳定的。
 */
function allProblems() {
  const out = CONTENT.problems.map((p) => ({
    w: p.w,
    id: p.id,
    title: p.title,
    dif: p.dif,
    src: 'seed',
  }));
  for (const p of BANK.list) {
    const w = ASSIGN[p.id];
    if (w === undefined) continue;
    out.push({ w, id: p.id, title: p.title, dif: p.dif, src: BANK.source || 'bank' });
  }
  return out;
}

let ALL_CACHE = null;
let BY_W_CACHE = null;
let KNOWN_CACHE = null;

function invalidateBankCache() {
  ALL_CACHE = null;
  BY_W_CACHE = null;
  KNOWN_CACHE = null;
}

function allProblemsCached() {
  if (!ALL_CACHE) ALL_CACHE = allProblems();
  return ALL_CACHE;
}

function problemsOfChapter(w) {
  if (!BY_W_CACHE) {
    BY_W_CACHE = {};
    for (const p of allProblemsCached()) {
      if (!BY_W_CACHE[p.w]) BY_W_CACHE[p.w] = [];
      BY_W_CACHE[p.w].push(p);
    }
  }
  return BY_W_CACHE[w] || [];
}

function knownPidSet() {
  if (!KNOWN_CACHE) {
    KNOWN_CACHE = new Set(allProblemsCached().map((p) => p.w + '|' + p.id));
  }
  return KNOWN_CACHE;
}

// 难度 → 章节区间。0、1 章不做题，所以从 2 开始。
function bandOf(d) {
  const ws = CONTENT.chapters.map((c) => c.w).filter((w) => w >= 2);
  const pick = (lo, hi) => ws.filter((w) => w >= lo && w <= hi);
  if (d <= 1) return pick(2, 12);
  if (d === 2) return pick(13, 26);
  if (d === 3) return pick(27, 46);
  return pick(47, 56);
}

async function pullBank(source) {
  const type = LUOGU_TYPES[source];
  if (!type) throw new Error('来源不对');
  if (PULL.running) throw new Error('已经在拉取了');
  PULL = { running: true, source, page: 0, pages: 0, got: 0, error: '' };
  try {
    const first = parseLuoguList(await httpsGetText(luoguListUrl(type, 1), LUOGU_HEADERS));
    const per = first.perPage || 50;
    const pages = Math.max(1, Math.ceil(first.count / per));
    PULL.pages = pages;

    const seen = new Map();
    const add = (arr) => {
      for (const p of arr) {
        const id = String((p && p.pid) || '').trim().slice(0, 30);
        if (!id || seen.has(id)) continue;
        const d = Number(p && p.difficulty) || 0;
        seen.set(id, {
          id,
          title: String((p && p.name) || '').slice(0, 80),
          d,
          dif: DIFF_NAMES[d] || '未定级',
        });
      }
    };

    add(first.result);
    PULL.page = 1;
    PULL.got = seen.size;

    let next = 2;
    const worker = async () => {
      while (next <= pages) {
        const pg = next++;
        try {
          const d = parseLuoguList(await httpsGetText(luoguListUrl(type, pg), LUOGU_HEADERS));
          add(d.result);
        } catch (e) {
          // 单页失败就跳过，不让整次拉取失败
        }
        if (pg > PULL.page) PULL.page = pg;
        PULL.got = seen.size;
        await sleep(120);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);

    const list = Array.from(seen.values());
    BANK = { source, pulledAt: new Date().toISOString(), list };
    saveBank(BANK);
    invalidateBankCache();
    PULL.running = false;
    return list.length;
  } catch (e) {
    PULL.running = false;
    PULL.error = e.message;
    throw e;
  }
}

// 按难度把题库里还没安排的题自动分到章节，每章不超过 perChapter 道
function autoAssign(perChapter) {
  const per = Math.max(1, Math.min(500, Number(perChapter) || 20));
  const used = {};
  for (const p of CONTENT.problems) used[p.w] = (used[p.w] || 0) + 1;
  for (const id of Object.keys(ASSIGN)) {
    const w = ASSIGN[id];
    used[w] = (used[w] || 0) + 1;
  }
  const round = {};
  let n = 0;
  for (const p of BANK.list) {
    if (ASSIGN[p.id] !== undefined) continue;
    const band = bandOf(p.d);
    if (!band.length) continue;
    const start = round[p.d] || 0;
    let placed = false;
    for (let k = 0; k < band.length; k++) {
      const idx = (start + k) % band.length;
      const w = band[idx];
      if ((used[w] || 0) < per) {
        ASSIGN[p.id] = w;
        used[w] = (used[w] || 0) + 1;
        round[p.d] = idx + 1;
        placed = true;
        n++;
        break;
      }
    }
    if (!placed) continue;
  }
  saveAssign(ASSIGN);
  invalidateBankCache();
  return n;
}

function stageOf(w) {
  if (w <= 12) return '入门阶段';
  if (w <= 26) return '普及阶段';
  if (w <= 46) return '提高阶段（CSP-S）';
  return '专项阶段';
}

/* ------------------------------ 进度存储 ------------------------------ */

function recPath(uid) {
  return path.join(DATA_DIR, 'u_' + uid + '.json');
}

function normW(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  if (i < 0 || i > 999) return null;
  return i;
}

// 题号统一成 "章|题号"，跨章同题号不会串
function normPid(s) {
  let t = String(s == null ? '' : s).trim();
  if (!t) return null;
  // AI 题 / 导入的 GESP 题：统一以题号去重记录进度，不做章节拼接
  if (/^0\|/i.test(t)) t = t.slice(2).trim();
  if (isAiPid(t)) return String(t).toUpperCase();
  if (isGespPid(t)) return String(t);
  const known = knownPidSet();
  if (t.indexOf('|') >= 0) {
    const a = t.split('|');
    const w = Number(a[0]);
    if (!Number.isFinite(w)) return null;
    const id = a.slice(1).join('|').trim();
    if (!id) return null;
    const key = Math.floor(w) + '|' + id;
    return known.has(key) ? key : null;
  }
  const hit = allProblemsCached().filter((p) => p.id === t);
  if (hit.length === 1) return hit[0].w + '|' + hit[0].id;
  return null;
}

function readRecord(uid) {
  try {
    const r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
    if (r && typeof r === 'object') {
      return {
        uid,
        name: cleanName(r.name),
        read: Array.isArray(r.read) ? r.read : [],
        done: Array.isArray(r.done) ? r.done : [],
        time: r.time || new Date().toISOString(),
        ver: String(r.ver || ''),
        pushes: Number(r.pushes) || 0,
        ip: String(r.ip || ''),
        ua: String(r.ua || ''),
        logs: Array.isArray(r.logs) ? r.logs.slice(-50) : [],
        // 社交字段：进度写入时必须原样带回，否则会把小白币/好友/好友码/改名卡/题解解锁冲掉
        coins: Number(r.coins) || 0,
        fcode: String(r.fcode || ''),
        renameCards: Number(r.renameCards) || 0,
        friends: Array.isArray(r.friends) ? r.friends : [],
        owned: Array.isArray(r.owned) ? r.owned : [],
        equipped: r.equipped && typeof r.equipped === 'object' ? r.equipped : {},
        earned: r.earned && typeof r.earned === 'object' ? r.earned : {},
        guidePaid: r.guidePaid && typeof r.guidePaid === 'object' && !Array.isArray(r.guidePaid) ? r.guidePaid : {},
        guideSpent: Math.max(0, Number(r.guideSpent) || 0),
        aiSpent: Math.max(0, Number(r.aiSpent) || 0),
        checkin: String(r.checkin || ''),
      };
    }
  } catch (e) {
    // 没有记录
  }
  return null;
}

function writeRecord(rec) {
  const tmp = recPath(rec.uid) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 1), 'utf8');
  fs.renameSync(tmp, recPath(rec.uid));
}

// 老数据迁移：以前按昵称建档的记录，改成按 IP uid 建档；以后所有用户数据都只认 IP。
function migrateRecordsToIp() {
  let files = [];
  try { files = fs.readdirSync(DATA_DIR); } catch (e) { return 0; }
  let changed = 0;
  for (const f of files) {
    const m = f.match(/^u_([0-9a-f]{12})\.json$/);
    if (!m) continue;
    const uid = m[1];
    const rec = readRecord(uid);
    if (!rec || !rec.ip) continue;
    const ipUid = social.uidOfIp(rec.ip);
    if (ipUid === uid) continue;
    const target = readRecord(ipUid);
    const merged = Object.assign({}, target || rec, {
      uid: ipUid,
      read: Array.from(new Set((target ? target.read : []).concat(rec.read))),
      done: Array.from(new Set((target ? target.done : []).concat(rec.done))),
      coins: Math.max(target ? target.coins || 0 : 0, rec.coins || 0),
    });
    writeRecord(merged);
    try { fs.unlinkSync(recPath(uid)); } catch (e) {}
    try { fs.unlinkSync(path.join(DATA_DIR, 'u_' + uid + '.html')); } catch (e) {}
    changed++;
  }
  if (changed) rebuildIndex();
  return changed;
}

// 作者（镀金 IP）全解锁：直接写进真实进度记录，后台 / 排行榜 / 客户端看到的都是同一份数据。
// 这里直接改记录，不走合并逻辑，避免给作者重复发小白币。
function syncGoldAuthorProgress() {
  const fullRead = CONTENT.chapters.map((c) => c.w);
  const fullDone = allProblemsCached().map((p) => p.w + '|' + p.id);
  if (!fullRead.length && !fullDone.length) return 0;
  let files = [];
  try { files = fs.readdirSync(DATA_DIR); } catch (e) { return 0; }
  let changed = 0;
  for (const f of files) {
    const m = f.match(/^u_([0-9a-f]{12})\.json$/);
    if (!m) continue;
    const rec = readRecord(m[1]);
    if (!rec || !social.isGold(rec.ip, rec.name)) continue;
    const same = rec.read.length === fullRead.length &&
      rec.read.every((x, i) => x === fullRead[i]) &&
      rec.done.length === fullDone.length &&
      rec.done.every((x, i) => x === fullDone[i]);
    if (same) continue;
    const nr = Object.assign({}, rec, {
      read: fullRead.slice(),
      done: fullDone.slice(),
      time: new Date().toISOString(),
    });
    writeRecord(nr);
    changed++;
  }
  return changed;
}

/*
 * 合并：并集 = 哪个高用哪个。
 * 读过的章、做过的题只增不减，服务端不会把进度覆盖回去。
 */
function mergeRecord(old, incoming) {
  const base = old || {
    uid: incoming.uid,
    name: incoming.name,
    read: [],
    done: [],
    time: null,
    ver: '',
    pushes: 0,
    ip: '',
    ua: '',
    logs: [],
    coins: 0,
    fcode: '',
    renameCards: 0,
    friends: [],
    owned: [],
    equipped: {},
    earned: {},
    guidePaid: {},
    guideSpent: 0,
    checkin: '',
  };
  const readSet = new Set(base.read);
  const doneSet = new Set(base.done);
  let addRead = 0;
  let addDone = 0;
  for (const w of incoming.read) {
    if (!readSet.has(w)) {
      readSet.add(w);
      addRead++;
    }
  }
  for (const p of incoming.done) {
    if (!doneSet.has(p)) {
      doneSet.add(p);
      addDone++;
    }
  }
  const now = new Date().toISOString();
  const logs = (base.logs || []).slice(-49);
  logs.push({
    t: now,
    ip: incoming.ip,
    read: incoming.read.length,
    done: incoming.done.length,
    addRead,
    addDone,
    ver: incoming.ver,
  });
  return {
    merged: {
      uid: base.uid,
      name: incoming.name && incoming.name !== '同学' ? incoming.name : base.name,
      read: Array.from(readSet).sort((a, b) => a - b),
      done: Array.from(doneSet).sort(),
      time: now,
      ver: incoming.ver || base.ver,
      pushes: (base.pushes || 0) + 1,
      ip: incoming.ip || base.ip,
      ua: incoming.ua || base.ua,
      logs,
      // 社交字段原样带回
      coins: base.coins || 0,
      fcode: base.fcode || '',
      renameCards: Number(base.renameCards) || 0,
      friends: base.friends || [],
      owned: base.owned || [],
      equipped: base.equipped || {},
      earned: base.earned || {},
      guidePaid: base.guidePaid || {},
      guideSpent: Number(base.guideSpent) || 0,
      checkin: base.checkin || '',
    },
    addRead,
    addDone,
  };
}

/* ------------------------------ 索引 ------------------------------ */

function readIndex() {
  try {
    const arr = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    if (Array.isArray(arr)) return arr;
  } catch (e) {
    // 坏了就重建
  }
  return rebuildIndex();
}

function rebuildIndex() {
  let files = [];
  try {
    files = fs.readdirSync(DATA_DIR);
  } catch (e) {
    return [];
  }
  const list = [];
  for (const f of files) {
    const m = f.match(/^u_([0-9a-f]{12})\.json$/);
    if (!m) continue;
    const rec = readRecord(m[1]);
    if (!rec) continue;
    let size = 0;
    try {
      size = fs.statSync(path.join(DATA_DIR, 'u_' + rec.uid + '.html')).size;
    } catch (e) {
      // 页面还没生成
    }
    list.push({
      uid: rec.uid,
      name: rec.name,
      read: rec.read.length,
      done: rec.done.length,
      size,
      time: rec.time,
      ver: rec.ver,
      ip: rec.ip || '',
    });
  }
  list.sort((a, b) => (a.time < b.time ? 1 : -1));
  writeIndex(list);
  return list;
}

function writeIndex(list) {
  const tmp = INDEX_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(list, null, 1), 'utf8');
    fs.renameSync(tmp, INDEX_FILE);
  } catch (e) {
    console.error('写索引失败：', e.message);
  }
}

function refreshIndexOne(rec, size) {
  const list = readIndex().filter((x) => x.uid !== rec.uid);
  list.unshift({
    uid: rec.uid,
    name: rec.name,
    read: rec.read.length,
    done: rec.done.length,
    size,
    time: rec.time,
    ver: rec.ver,
    ip: rec.ip || '',
  });
  writeIndex(list);
}

/* ------------------------------ 排行榜（公开数据） ------------------------------ */

// 综合完成度：已读章节占比和已做题占比各占一半
function scoreOf(read, done) {
  const tCh = CONTENT.chapters.length || 1;
  const tPr = allProblemsCached().length || 1;
  return (read / tCh + done / tPr) / 2;
}

/*
 * 公开排行榜：只有 排名 / 姓名 / 已读 / 已做 / 链接。
 * IP、UA、上传时间、上传次数、版本号一律不往外给 —— 那些只有管理员登录后能看。
 */
function publicBoard() {
  // 排行榜直接按当前学员记录重建，避免 index.json 旧缓存导致和实际进度不一致
  const list = audit.filterForBoard(rebuildIndex()).map((it) => {
    const gold = social.isGold(it.ip || '', it.name);
    const read = gold ? CONTENT.chapters.length : (Number(it.read) || 0);
    const done = gold ? allProblemsCached().length : (Number(it.done) || 0);
    return {
      uid: it.uid,
      name: cleanName(it.name),
      read,
      done,
      score: scoreOf(read, done),
    };
  });
  list.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.done !== a.done) return b.done - a.done;
    if (b.read !== a.read) return b.read - a.read;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  list.forEach((it, i) => {
    it.rank = i + 1;
  });
  return list;
}

/* ------------------------------ 总结页渲染 ------------------------------ */

const ANALYTICS =
  '<script async src="https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-analytics@latest/lib/analytics.global.js"></script>';

// 顶部导航条：所有页面共用一套，避免出现浏览器默认的蓝色下划线链接
const NAV_CSS =
  '.top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0 0 20px;' +
  'padding:8px 10px 8px 16px;background:#fff;border:1px solid #d8dee4;border-radius:12px;' +
  'box-shadow:0 1px 3px rgba(31,35,40,.05)}' +
  '.top .brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:14px;' +
  'color:#1f2328;margin-right:auto;letter-spacing:.2px}' +
  '.top .brand i{width:9px;height:9px;border-radius:50%;background:#0969da;' +
  'box-shadow:0 0 0 3px #d3e5ff}' +
  '.top a{font-size:13px;color:#57606a;text-decoration:none;padding:5px 13px;' +
  'border-radius:999px;border:1px solid transparent;white-space:nowrap}' +
  '.top a:hover{background:#f6f8fa;color:#1f2328}' +
  '.top a.on{background:#f0f7ff;color:#0969da;border-color:#d3e5ff;font-weight:600}' +
  '.top .feedback{font-size:12px;color:#57606a;text-decoration:none;white-space:nowrap}' +
  '.top .feedback:hover{color:#0969da}';

function navHtml(active) {
  const item = (href, key, label) =>
    '<a href="' + href + '"' + (active === key ? ' class="on"' : '') + '>' + label + '</a>';
  return (
    '<nav class="top"><span class="brand"><i></i>kjm教程</span>' +
    item('/', 'home', '排行榜') +
    item('/changelog', 'log', '更新日志') +
    item('/admin', 'admin', '管理员') +
    '<a class="feedback" href="mailto:you@example.com">反馈邮箱：you@example.com</a>' +
    '</nav>'
  );
}

// 速查卡：一章 = 骨架 + 几条关键点 + 一段模板。不复述教程。
function renderSummary(rec) {
  const readSet = new Set(rec.read);
  const doneSet = new Set(rec.done);
  const totalCh = CONTENT.chapters.length;
  const totalPr = allProblemsCached().length;
  const rd = rec.read.length;
  const dn = rec.done.length;
  const pct = totalCh ? Math.round((rd * 100) / totalCh) : 0;
  const dpct = totalPr ? Math.round((dn * 100) / totalPr) : 0;

  const probByW = {};
  for (const p of allProblemsCached()) {
    if (!probByW[p.w]) probByW[p.w] = [];
    probByW[p.w].push(p);
  }
  const doneByW = {};
  for (const key of rec.done) {
    const w = Number(key.split('|')[0]);
    doneByW[w] = (doneByW[w] || 0) + 1;
  }

  let side = '';
  let lastg = '';
  for (const ch of CONTENT.chapters) {
    const g = stageOf(ch.w);
    if (g !== lastg) {
      side += '<div class="grp">' + esc(g) + '</div>\n';
      lastg = g;
    }
    const cls = readSet.has(ch.w) ? ' class="on"' : '';
    side +=
      '<a href="#c' + ch.w + '"' + cls + '><span class="n">' + pad2(ch.w) +
      '</span>' + esc(ch.name) + '</a>\n';
  }

  let body = '';
  let secCount = 0;
  for (const ch of CONTENT.chapters) {
    const plist = probByW[ch.w] || [];
    const dcount = doneByW[ch.w] || 0;
    body += '<h2 id="c' + ch.w + '">' + esc(ch.name);
    if (plist.length) {
      body += '<span class="tag">题 ' + dcount + '/' + plist.length + '</span>';
    }
    body += readSet.has(ch.w)
      ? '<span class="tag ok">已读</span>'
      : '<span class="tag no">未读</span>';
    body += '</h2>\n';

    body += '<div class="card">\n';
    if (ch.secs.length) {
      body += '<div class="row"><span class="lb">骨架</span><span class="chips">';
      for (const s of ch.secs) {
        body += '<i>' + esc(s) + '</i>';
      }
      body += '</span></div>\n';
      secCount += ch.secs.length;
    }
    if (ch.keys.length) {
      body += '<div class="row"><span class="lb">关键</span><ul class="keys">\n';
      for (const k of ch.keys) {
        body += '<li>' + esc(k) + '</li>\n';
      }
      body += '</ul></div>\n';
    }
    if (ch.code.length) {
      body += '<div class="row"><span class="lb">模板</span><pre>' +
        esc(ch.code.join('\n')) + '</pre></div>\n';
    }
    body += '</div>\n';

    if (plist.length) {
      // 章节题目太多时只列一部分：先列做过的，再列靠前的
      const SHOW = 60;
      const shown = plist.slice(0, SHOW);
      body += '<div class="plist">';
      for (const p of shown) {
        const key = p.w + '|' + p.id;
        const done = doneSet.has(key);
        body += '<span class="p' + (done ? ' d' : '') + '">' +
          (done ? '&#10003; ' : '') + esc(p.id) + '</span>';
      }
      body += '</div>\n';
      if (plist.length > SHOW) {
        body += '<div class="more">本章共 ' + plist.length +
          ' 题，这里只列了前 ' + SHOW + ' 道。</div>\n';
      }
    }
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>kjm教程 速查总结 · ${esc(rec.name)}</title>
${FAVICON_LINK}
${ANALYTICS}
<style>
*{box-sizing:border-box}
body{margin:0;padding:0;background:#f6f7f9;color:#1f2328;font-family:"Microsoft YaHei",system-ui,sans-serif;line-height:1.7}
.side{position:fixed;top:0;left:0;bottom:0;width:250px;background:#fff;border-right:1px solid #d8dee4;overflow-y:auto;padding:20px 0}
.side h1{font-size:17px;margin:0 20px 4px}
.side .sub{font-size:12px;color:#656d76;margin:0 20px 16px}
.side .grp{font-size:12px;color:#8c959f;padding:12px 20px 4px;letter-spacing:.5px}
.side a{display:block;padding:5px 20px;font-size:13px;color:#1f2328;text-decoration:none;border-left:3px solid transparent}
.side a:hover{background:#f6f8fa}
.side a.on{border-left-color:#0969da;background:#f0f7ff;color:#0969da;font-weight:600}
.side a .n{color:#8c959f;margin-right:6px}
.main{margin-left:250px;padding:26px 32px 60px;max-width:940px}
.me{background:#fff;border:1px solid #d8dee4;border-radius:10px;padding:10px 16px;margin-bottom:14px;font-size:13px;color:#57606a;display:flex;gap:16px;flex-wrap:wrap;align-items:center}
.me b{color:#0969da;font-size:15px}
.me .bar{flex:1 1 120px;height:6px;background:#eaeef2;border-radius:3px;overflow:hidden;min-width:90px}
.me .bar i{display:block;height:100%;background:#0969da}
.me .bar2 i{background:#1a7f37}
.tip{font-size:12px;color:#8c959f;margin:0 0 20px}
h2{font-size:18px;margin:26px 0 8px;padding-bottom:6px;border-bottom:2px solid #0969da}
h2:first-of-type{margin-top:0}
h2 .tag{font-size:12px;font-weight:400;color:#656d76;border:1px solid #d8dee4;border-radius:20px;padding:1px 10px;margin-left:8px;vertical-align:middle}
h2 .tag.ok{color:#1a7f37;border-color:#aceebb;background:#f0fff4}
h2 .tag.no{color:#8c959f;background:#f6f8fa}
.card{background:#fff;border:1px solid #d8dee4;border-radius:10px;padding:12px 16px}
.row{display:flex;gap:12px;align-items:flex-start;padding:5px 0}
.row+.row{border-top:1px dashed #eaeef2}
.lb{flex:0 0 34px;font-size:12px;color:#8c959f;padding-top:3px}
.chips{flex:1;display:flex;flex-wrap:wrap;gap:6px}
.chips i{font-style:normal;font-size:12px;background:#f0f7ff;color:#0969da;border:1px solid #d3e5ff;border-radius:14px;padding:1px 10px}
.keys{flex:1;margin:0;padding-left:18px}
.keys li{font-size:13px;margin:2px 0}
.row pre{flex:1;margin:0;background:#f6f8fa;border:1px solid #eaeef2;border-radius:6px;padding:8px 10px;font-family:Consolas,"Courier New",monospace;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-all}
.plist{margin-top:6px;display:flex;flex-wrap:wrap;gap:5px}
.plist .p{font-size:11px;color:#656d76;background:#fff;border:1px solid #d8dee4;border-radius:4px;padding:0 6px}
.plist .p.d{color:#1a7f37;border-color:#aceebb;background:#f0fff4}
.more{margin-top:6px;font-size:12px;color:#8c959f}
.foot{margin-top:36px;color:#8c959f;font-size:12px;text-align:center}
.side .lnk{display:flex;gap:6px;margin:0 20px 14px}
.side .lnk a{flex:1;text-align:center;font-size:12px;color:#57606a;text-decoration:none;
border:1px solid #d8dee4;border-radius:999px;padding:3px 0;background:#fff;border-left-width:1px}
.side .lnk a:hover{background:#f6f8fa;color:#1f2328}
@media(max-width:820px){.side{position:static;width:auto;border-right:none;border-bottom:1px solid #d8dee4}.main{margin-left:0;padding:18px 14px}}
</style>
</head>
<body>
<nav class="side">
<h1>速查总结</h1>
<div class="sub">kjm教程 · ${totalCh} 章 · ${totalPr} 题</div>
<div class="lnk"><a href="/">排行榜</a><a href="/changelog">更新日志</a></div>
${side}</nav>
<div class="main">
<div class="me">
<span>${esc(rec.name)}</span>
<span>已读 <b>${rd}</b>/${totalCh} 章</span>
<span>已做 <b>${dn}</b>/${totalPr} 题</span>
<span class="bar"><i style="width:${pct}%"></i></span>
<span class="bar bar2"><i style="width:${dpct}%"></i></span>
</div>
<div class="tip">本页是速查卡，只列骨架和关键点。详细讲解回教程看。</div>
${body}
<div class="foot">kjm教程 速查总结 · ${secCount} 个小节 · 进度由程序上传，服务端合并</div>
</div>
</body>
</html>`;
}

function buildAndSave(rec) {
  const html = renderSummary(rec);
  const tmp = path.join(DATA_DIR, 'u_' + rec.uid + '.html.tmp');
  fs.writeFileSync(tmp, html, 'utf8');
  fs.renameSync(tmp, path.join(DATA_DIR, 'u_' + rec.uid + '.html'));
  return Buffer.byteLength(html);
}

function rebuildAll() {
  let files = [];
  try {
    files = fs.readdirSync(DATA_DIR);
  } catch (e) {
    return 0;
  }
  let n = 0;
  for (const f of files) {
    const m = f.match(/^u_([0-9a-f]{12})\.json$/);
    if (!m) continue;
    const rec = readRecord(m[1]);
    if (!rec) continue;
    const size = buildAndSave(rec);
    refreshIndexOne(rec, size);
    n++;
  }
  return n;
}

/* ------------------------------ 更新日志 ------------------------------ */

// 一个版本一条，严格按版本号从新到旧。客户端和服务端分开，避免版本号混在一起。
// 只写「改了什么功能」，不写实现方式、校验机制、隐私字段清单——
// 公开页任何人都能看，写太细等于把绕过和探测的路子直接告诉别人。
const CHANGELOG = [
  {
    group: '客户端（c++教程）',
    list: [
      {
        ver: 'V12.5.0',
        date: '2027-01-02',
        name: '等级闯关系统 / 题库按集合原序排列 / 测试页改为题库入口',
        items: [
          '「测试」页改为等级闯关地图：L1~L8 八级 + 57 个章节进度，点章节或等级直接进入题库对应题目做题，不再跳转旧测试答题界面',
          '题库按原集合顺序分组排列：原真题、AI 模拟题、GESP 题库各自保持原始顺序，新增 AI 题追加到本集合末尾，列表加集合与章节分组标题，不再混排',
          '等级考核：本级完成至少 3 题后领取 3 题考核卷，样例全通过提交即可升级并解锁下一级（30~240 币奖励，作者设备全解锁）',
          '所有题面、教程文章与解题引导统一接入离线 Markdown 渲染器（标题、加粗、斜体、行内/块代码、列表、表格、引用、链接与 LaTeX 行内公式），服务端同步清洗题面公式；$8$ 等源码符号不再裸露，密码中的真实 $ 字符保留',
        ],
      },
      {
        ver: 'V12.4.0',
        date: '2027-01-02',
        name: '服务端导入 GESP 题库 / AI 出题与正常题同规则计币',
        items: [
          '服务端新增「GESP 题库」分类：导入 57 个章节知识点、1512 道章节编程题与 114 套真题卷的 228 道编程题，共 1740 道题，含完整题面、提示、样例与测试用例，落盘服务端使用，不依赖外部站点在线',
          'AI 出题改为与正常题同规则：按级别与数量先扣小白币（GESP 1~8 级每道 25/25/25/35/55/85/130/190 币），生成的题持久化保存、可样例测试；样例全通过即算做对，按难度发 3 倍奖励（36/36/36/54/84/126/195/285 币），同一题只发一次，防止刷币',
          'AI 题的三级解题引导与真题一样按难度扣币解锁（作者设备免扣）；生成失败或限频自动退币；客户端出题面板显示当前余额、各级价格与做对奖励，扣币前明确确认',
        ],
      },
      {
        ver: 'V12.3.0',
        date: '2027-01-02',
        name: '服务端 AI 出题（不依赖外接模型）+ AI 模拟题分类',
        items: [
          '服务端新增参数化 AI 出题引擎 ai_gen.js：按 GESP 1~8 级考纲提供 16 个考点模板，按级别/考点/数量实时合成题面与样例；样例输出由同参数参考解法计算并自检，640 组暴力对拍全部通过，参考代码只留服务端校验、绝不下发客户端',
          '新增 /api/ai/topics、/api/ai/bank、/api/ai/generate 接口，生成题临时缓存供题面与样例测试使用；离线精编 16 道 AI 模拟题单独分类，与 CCF 真题严格分开',
          '真题页新增「✦ AI 出题」入口与「AI 模拟题」分类，生成即载入中间 IDE，可直接运行与样例测试；AI 模拟题免费练习，不扣也不加小白币，防止刷币',
        ],
      },
      {
        ver: 'V12.2.1',
        date: '2027-01-02',
        name: '各区域可像 Windows 一样拖拽调整大小',
        items: [
          '新增真题列表/中间 IDE、中间 IDE/分级引导、题面/代码编辑器、输入/输出区四条可拖拽分隔条；连同原有左侧栏与运行框高度分隔条，所有区域均可自由调整大小',
          '拖动结果自动保存到本地（kjmLayout），重启后保持；拖动时实时刷新 Monaco 编辑器尺寸',
        ],
      },
      {
        ver: 'V12.2.0',
        date: '2026-12-30',
        name: 'GESP 2026年12月新题收录 / 视频动画按需穿插正文',
        items: [
          '收录 CCF GESP 2026 年 12 月（第 16 次认证）C++ 一级至八级全部 16 道编程真题（B4621~B4628、P18508~P18515），按洛谷难度、标签与通过率入库，真题库由 335 题扩充到 351 题',
          '教程正文的视频与动画改为按段落主题匹配插入，不再套固定「视频→动画→视频→动画」规则；练习、易错、总结、完整代码等段落不插入媒体，避免打断阅读和做题',
        ],
      },
      {
        ver: 'V12.1.3',
        date: '2026-12-30',
        name: '真题页集成 IDE + 题面 / 排版修复',
        items: [
          '修复真题页筛选栏与题目/引导分栏被横向并排、筛选栏跑到页面中部的问题，恢复为「顶部筛选栏 + 下方三栏」布局',
          '真题页改为「左侧真题列表 + 中间题面与 IDE 编辑器/运行框 + 右侧分级解题引导」，选中题目即自动载入题面与代码，可直接运行、样例测试与提交；「进入做题」仍可切到全屏代码页',
        ],
      },
      {
        ver: 'V12.1.2',
        date: '2026-12-29',
        name: '视频与动画穿插进教程正文 / 每章专属讲解视频',
        items: [
          '视频讲解与算法动画穿插到章节正文里，边读边看，按「视频 → 动画 → 视频 → 动画」交替出现；进入章节即自动加载，切离教程页自动释放',
          '57 章全部配上与本章知识点对应的 B 站讲解视频，每章 2 个不同视频，可在正文里直接换源播放',
          '动画演示扩充到 32 种，按章节主题精确匹配（递归、排序、二分、贪心、图论、树形结构、数论、字符串、考纲路线等），不再各章共用同一套动画',
        ],
      },
      {
        ver: 'V12.1.1',
        date: '2026-12-29',
        name: '启动与运行流畅度优化 / 视频与可视化网页按需加载',
        items: [
          'B 站视频与内嵌可视化网页改为按需加载，启动和切页不再自动打开外部页面；离开教程页自动暂停释放，需要时可在媒体区开启自动加载',
          '聊天刷新与资料同步降频，消息列表只在真正有新消息时更新，长时间挂着不再越来越卡',
          '网络请求增加超时并改为后台处理，弱网或服务器波动时界面不再卡住等待',
        ],
      },
      {
        ver: 'V12.1.0',
        date: '2026-12-29',
        name: '教程全量补强 / 入门与考纲章节深度对齐',
        items: [
          '入门 00~26 章与 GESP/CSP 专项 47~56 章共 37 章整体重写，统一到「为什么这么想 → 完整可编译代码 → 复杂度/执行分析 → 易错清单 → 配套练习」结构',
          '教程总量从约 9.8 万字扩到约 16.2 万字，入门与提高阶段详细度拉齐，新增大量可编译示例、边界推导与洛谷配套练习，保留原有指令与交互提示',
        ],
      },
      {
        ver: 'V12.0.0',
        date: '2026-12-28',
        name: '分级引导式题解 / 看题解按难度扣小白币 / 做题按难度加币',
        items: [
          '题解改为三级阶梯引导（方向提示 → 关键步骤 → 完整引导），只讲思路不直接给答案代码，另附洛谷题解、讨论、B 站与搜索等站外来源',
          '查看引导明确提示扣币额与做完本题/本章可得的币；扣币按难度远高于奖励，同一题同一级只扣一次，禁止光看题解不做题',
          '做完题、学完章的小白币奖励改为按难度发放，难度越高 reward 越高；作者设备免扣',
        ],
      },
      {
        ver: 'V11.9.0',
        date: '2026-12-28',
        name: 'GESP/CSP 全真题库 / 逐题解题指导 / 更多可内嵌可视化站点',
        items: [
          '新增「真题」标签，收录洛谷已收录的 GESP 全部 216 题、CSP-J 40 题、CSP-S 39 题、CSP-X 40 题，可按类别/年份/级别/关键词筛选，点开直接看题面并写代码提交',
          '每一道题（含原有题库 155 道）新增详细解题指导：洛谷真实考点标签、分步算法思路、配套教程跳转、易错自检与洛谷题解/讨论直达；只给思路不直接给答案代码',
          '内嵌可视化网页扩至 15 个：新增 Sort Visualizer、Algorithm Visualizer、labuladong、Python Tutor、Big-O 复杂度速查等，按章节自动匹配',
        ],
      },
      {
        ver: 'V11.8.8',
        date: '2026-12-28',
        name: '内嵌交互可视化网页 / 特权改认设备凭证',
        items: [
          '教程页新增交互可视化网页区，按章节自动打开 Visualgo 对应专题（排序、链表、堆、二叉搜索树、图、最小生成树等），支持自定义网址内嵌与新窗口打开',
          '作者特权识别改为绑定设备凭证 dev:<token>，换网络、换 IP 都不再丢镀金、全装扮与默认全通过',
          '原作者账号的币、进度、装扮与好友码自动迁移到设备凭证',
        ],
      },
      {
        ver: 'V11.8.7',
        date: '2026-12-26',
        name: '教程大扩容 / 视频与动画 / 作者权限修复',
        items: [
          '提高阶段（第 27~46 章）教程全面重写，多重背包补齐朴素拆分、二进制拆分、单调队列优化完整推导与代码',
          '教程新增 B 站视频播放器（可换 BV 号）与本地算法动画演示（可播放、单步、调速）',
          '刷新或重启后停留在当前页面，不再跳回教程',
          '修复作者身份因设备凭证与白名单脱钩导致镀金、全装扮、全通过权限丢失的问题',
        ],
      },
      {
        ver: 'V11.8.5',
        date: '2026-12-26',
        name: '账号登录注册 / 管理员消息修复',
        items: [
          '新增用户名+密码的账号系统：换电脑登录同一账号即可同步进度、小白币、装扮、好友和头像',
          '注册时自动把当前设备的学习数据带入新账号，不会白学',
          '修复管理员在管理后台发消息后客户端轮询被缓存、偶尔看不见的问题',
        ],
      },
      {
        ver: 'V11.8.4',
        date: '2026-12-24',
        name: '设备身份隔离 / 红包退款 / 提交提示',
        items: [
          '身份改为按设备区分：同一 WiFi、同一网络下的多人不再串号、共用昵称和币',
          '昵称不可抢注或重名，头像与账号一一对应',
          '红包 7 天未领完自动把剩余小白币退回发包者',
          '洛谷提交前先检查登录态与安全验证，失败原因更明确',
        ],
      },
      {
        ver: 'V11.8.3',
        date: '2026-12-22',
        name: '聊天增强：撤回 / 链接 / 红包',
        items: [
          '消息可撤回：发出后 2 分钟内可撤回自己的消息，公共群和群聊都支持',
          '链接自动识别：聊天里的网址变成可点击链接，直接打开',
          '🧧 虚拟币红包：用小白币发红包，支持拼手气，可抢红包，防重复领取',
          '安装包修复：更新时自动关闭旧客户端，不再因文件占用导致安装失败',
        ],
      },
      {
        ver: 'V11.8.2',
        date: '2026-12-21',
        name: '聊天发文件',
        items: [
          '公共群和群聊都能发文件：点输入框旁「📎 文件」选择即可发送',
          '支持文档/图片/压缩包/代码等常见格式，单个文件最大 2 MB',
          '文件消息显示为可点击的下载卡片，文件名和大小一目了然',
        ],
      },
      {
        ver: 'V11.8.1',
        date: '2026-12-19',
        name: 'GESP 真题扩充至八级',
        items: [
          '新增 GESP 六级、七级、八级历年真题，GESP 真题覆盖一至八级',
          '修复安装包版本显示：客户端版本号与服务端对齐，不再反复提示更新',
        ],
      },
      {
        ver: 'V11.8.0',
        date: '2026-12-19',
        name: '提交反馈修复',
        items: [
          '修复提交后看不到结果的问题：提交成功会立即显示记录号，评测完成后自动回传结果',
          '提交失败时给出明确原因和重新登录指引，不再只显示笼统的失败提示',
        ],
      },
      {
        ver: 'V11.7.9',
        date: '2026-12-19',
        name: '测试体验修复与真题扩充',
        items: [
          '修复 GESP/CSP 真题点开后看不到题目、无法作答的问题',
          '修复章节目录和题目列表混在一起的问题，进章节只看题目、返回才看目录',
          '修复编程题做对了却显示未通过的问题',
          '作者做测试题默认全部通过',
          '历年真题从 5 套扩充到 13 套，覆盖 GESP 一至五级、CSP-J/S 多个年份',
        ],
      },
      {
        ver: 'V11.7.8',
        date: '2026-12-19',
        name: '商城分类与商品保存',
        items: [
          '商城提升为顶部独立分类，找装扮和会员更直接',
          '会员并入商城页，作为商城内的一个分类，和装扮一起看',
          '商城侧栏补上自己的头像和昵称，买装扮时也能看到当前形象',
          '修复管理员新增的自定义商品在服务端更新后丢失的问题，商品和运行时数据会随更新保留',
          '修复客户端编译提示文字里的乱码',
        ],
      },
      {
        ver: 'V11.7.7',
        date: '2026-12-19',
        name: '界面布局整理',
        items: [
          '界面分区重排：教程页看教程、IDE 页写代码，各部分按使用顺序聚拢，更好找',
          '题目列表在教程页和 IDE 页均可查看，切换题目更方便',
          '运行结果框只在 IDE 页出现，其它页面不再被运行框占用空间；上方标签页可占满整块',
          '在其它页面点「运行 / 样例测试」会自动切回 IDE 页显示结果',
        ],
      },
      {
        ver: 'V11.7.6',
        date: '2026-12-19',
        name: '测试中心升级',
        items: [
          '测试页重构：新增分类导航（全部/分级闯关/历年真题/我的测试）与卡片式入口，找测试更快',
          '题库扩容：分级测试每级 5 题，共 30 题',
          '新增 5 套默认真题：GESP 一级/二级/三级、CSP-J、CSP-S，作者默认全部已通过',
          '管理员可创建测试、出题（单选/判断/编程）、设定开放时间与答题限时，支持公共/私有与密码',
          '管理员可删除自建测试（内置分级与真题不可删）；作者可在管理后台修改管理员密码',
        ],
      },
      {
        ver: 'V11.7.5',
        date: '2026-12-19',
        name: '分级测试',
        items: [
          '新增「测试」页：L1~L6 六个等级，逐级解锁、难度递增',
          '题型含单选、判断和编程；编程题由服务端编译、多组用例自动判分',
          '每级 3 题，题量精简；客观题全对 + 编程题全过即可过关',
          '作者默认全部等级已通过、已解锁',
        ],
      },
      {
        ver: 'V11.7.4',
        date: '2026-12-19',
        name: '主题保持修复',
        items: [
          '修复换主题/装扮后过一会又变回原样的问题',
          '商城商品大幅扩充：主题/气泡/头像框/称号/名片背景新增 31 款，共 64 款可选',
          '管理员可在学员列表「已兑换」里查看并收回已拥有的装扮（收回后自动回退默认款）',
          '管理员可删除已被领取的兑换码；兑换码可选装扮同步扩充到新商品',
        ],
      },
      {
        ver: 'V11.7.3',
        date: '2026-12-18',
        name: '主题色与命名修复',
        items: [
          '主题皮肤现在会改变整个界面色调，不再只影响按钮',
          '修复换网络后每次刷新都反复弹出命名框',
        ],
      },
      {
        ver: 'V11.7.2',
        date: '2026-12-18',
        name: '头像显示修复与全量刷新',
        items: [
          '修复头像/装扮图片显示不出来：图片请求补上 sharecode',
          '上传头像、改名成功后也自动刷新页面',
        ],
      },
      {
        ver: 'V11.7.1',
        date: '2026-12-18',
        name: '群头像与群主、商城刷新',
        items: [
          '群聊支持上传群头像，群主/管理员可设置',
          '公共聊天群主设为作者，作者可发公告并显示群主标识',
          '购买/装备成功后自动软刷新页面，装扮状态即时生效（无需重启）',
        ],
      },
      {
        ver: 'V11.7.0',
        date: '2026-12-18',
        name: '头像系统与作者身份修复',
        items: [
          '头像框改为真正的边框渲染，不再覆盖头像图片',
          '支持上传自己的头像，图片保存在服务器，换设备不丢',
          '聊天/好友/私聊/资料卡所有头像统一显示上传的图片',
          '作者身份改按昵称兜底，换网络/IP后依然镀金',
          'VIP 会员说明文字从金色改为蓝色，与会员名字配色一致',
        ],
      },
      {
        ver: 'V11.6.9',
        date: '2026-12-18',
        name: '在线 IDE 与本地编译器修复',
        items: [
          '运行代码改为服务端在线编译，结果实时回传，无需本地编译器',
          '在线 IDE 按 IP 隔离并带回请求编号，多人同时使用不会串结果',
          '在线服务连不上时自动回退本地编译并提示',
          '修复本地编译器无法读取输入(in.txt)导致需要输入的程序全部失败的问题',
          '修复程序输出中文乱码的问题',
          '提交判题、样例测试功能保持不变',
        ],
      },
      {
        ver: 'V11.6.8',
        date: '2026-12-18',
        name: '界面资源与名字配色修复',
        items: [
          '修复程序图标丢失的问题，客户端封面恢复正常',
          '修复装扮换皮肤需要重启才生效的问题，点装备立即换装',
          '修复界面资源被缓存导致改动看不到的问题，升级后立即显示最新界面',
          '统一名字配色：作者金色、管理员银色、会员蓝色',
        ],
      },
      {
        ver: 'V11.6.7',
        date: '2026-12-18',
        name: '提交评测结果回传修复',
        items: [
          '修复提交题目后不显示评测结果的问题：现在提交后会自动回到学习环境，显示通过 AC / 答案错误 WA 等真实结果',
          '只有评测通过才会把题目标记为已完成',
          '同步修复安装包版本过旧问题，新装学员直接拿到最新版',
        ],
      },
      {
        ver: 'V11.6.6',
        date: '2026-12-18',
        name: '编译报错与装扮即时生效修复',
        items: [
          '修复编译失败时错误信息和耗时不显示的问题，报错现在完整显示在运行结果区',
          '修复点运行时弹出黑框的问题',
          '修复换皮肤要点两次才生效、装扮只闪一下的问题，点装备立即换装',
          '修复作者商城显示已拥有但换不了的问题，全购买真正保存',
          '提交题目后显示洛谷真实评测结果，通过才计入已完成',
        ],
      },
      {
        ver: 'V11.6.5',
        date: '2026-12-18',
        name: 'IDE 内输入输出与装扮修复',
        items: [
          '运行结果区新增程序输入框，点运行后输入直接喂给程序，输出显示在旁边',
          '去掉独立黑框，编译运行全程在 IDE 内完成',
          '装扮改为服务端随资料返回样式详情，启动时立即生效，不再依赖商城目录加载',
        ],
      },
      {
        ver: 'V11.6.4',
        date: '2026-12-17',
        name: '编译运行改为独立进程',
        items: [
          '点“运行”后编译出的程序在完全独立的控制台窗口里执行，与 IDE 进程无关',
          '可正常输入数据、查看输出，不再因后台管道无输入而看不到运行结果',
          '编译失败时仍把错误信息显示在运行结果区',
        ],
      },
      {
        ver: 'V11.6.3',
        date: '2026-12-17',
        name: '题目列表与题面修复',
        items: [
          '修复点开题目没反应、题面不显示的问题（消息 id 与题号冲突导致回调丢失）',
          '题目清单改为随客户端本地分发，列表打开即显示，不再等网络',
        ],
      },
      {
        ver: 'V11.6.2',
        date: '2026-12-17',
        name: '装扮显示修复',
        items: [
          '修复装扮换上后只闪一下就消失：商城目录加载完会重新应用装扮，效果稳定保持',
        ],
      },
      {
        ver: 'V11.6.1',
        date: '2026-12-17',
        name: '题目列表与商城同步修复',
        items: [
          '修复章节题目列表偶发不显示：题库清单请求失败时自动用题数兜底',
          '修复作者商城装扮显示已拥有却换不了的问题，装备后立即生效',
          '购买改名卡后币数和卡片数量立即与服务器对账，不再显示回旧值',
        ],
      },
      {
        ver: 'V11.6.0',
        date: '2026-12-17',
        name: '全部数据以 IP 为准',
        items: [
          '用户身份、是否注册、进度、小白币、好友、聊天、群聊等全部按 IP 存在服务器，昵称只作显示',
          '客户端不再用本地缓存决定注册状态或解锁状态，只负责输入和显示',
          '老昵称档案自动迁移到 IP 档案，数据不会丢',
        ],
      },
      {
        ver: 'V11.5.5',
        date: '2026-12-17',
        name: '章节按做题解锁',
        items: [
          '现在必须做完上一章全部题目才能进入下一章，作者镀金账号不受限制',
          '提交题目成功后自动记录完成状态，并同步到云端，重装不丢',
          '修复排行榜与后台进度不一致，作者全解锁写入真实记录',
        ],
      },
      {
        ver: 'V11.5.4',
        date: '2026-12-17',
        name: '聊天即时推送、排行榜校正',
        items: [
          '公共聊天与群聊改为服务端主动推送，别人发消息立刻显示，不再等轮询',
          '排行榜按最新学习记录实时统计，作者全解锁写入真实进度，后台与排行榜显示一致',
          '清理测试学员与测试记录，线上只保留真实学员数据',
        ],
      },
      {
        ver: 'V11.5.3',
        date: '2026-12-16',
        name: '聊天与数据实时刷新',
        items: [
          '公共聊天与群聊轮询加快到1.2秒，消息近乎实时显示',
          '小白币、昵称等资料每几秒自动刷新，管理员改币立即显示',
          '修复重装后可能重复要求命名的问题，本地缓存兜底',
        ],
      },
      {
        ver: 'V11.5.2',
        date: '2026-12-16',
        name: 'IDE 编译无结果修复',
        items: [
          '修复内置 IDE 点“运行”后结果区无输出的bug：编译报错含单引号(如 In function ‘main’)时会破坏回传脚本，导致结果一直为空',
          '现在编译错误、运行输出、耗时都能正确显示在结果区',
        ],
      },
      {
        ver: 'V11.5.1',
        date: '2026-12-16',
        name: '登录修复与官网网址更新',
        items: [
          '修复管理后台登录无反应：修复后台脚本语法错误，登录功能恢复正常加载',
          '官网端口网址更新为最新分享地址',
          '“打开官网”按钮同步打开新官网',
        ],
      },

      {
        ver: 'V11.5',
        date: '2026-12-16',
        name: '数据上云与自动更新',
        items: [
          '学习进度与个人数据改为以云端为准，重装或升级客户端后自动恢复，不再丢失',
          '新增自动更新：启动后检测官网新版本，可一键下载安装，数据全程保留',
          '首次命名写入云端，以 IP 身份为准，更换设备也能认回原来的你',
        ],
      },

      {
        ver: 'V11.4.0',
        date: '2026-12-16',
        name: '打开官网与装扮升级',
        items: [
          '顶栏新增「官网」按钮，点击即可用浏览器打开官网',
          '商城新增背景类装扮和改名卡道具；改名改为消耗改名卡，不再直接扣小白币',
          '新增 VIP 会员页：可开通 7/15/30 天会员，名字镀蓝、每天多领小白币、专属会员称号',
          '专属 IP 昵称显示金色特效，管理员昵称显示银色特效，VIP 会员昵称显示蓝色特效',
        ],
      },

      {
        ver: 'V11.2.1',
        date: '2026-12-16',
        name: '修复编译输出乱码',
        items: [
          '修复编译和运行输出的中文变成乱码的问题，报错信息现在能正常看懂',
        ],
      },
      {
        ver: 'V11.2.0',
        date: '2026-12-16',
        name: '向外兑换码与体验优化',
        items: [
          '新增「向外兑换码」：花小白币换管理员录入的外部作品码，复制码文本去别的作品使用',
          '修复点击「代码」标签时编辑器空白的问题',
          '修复洛谷登录后没有自动返回学习环境的问题',
          '启动更快：代码编辑器改为打开代码页时才加载；启动不再白屏闪烁',
        ],
      },
      {
        ver: 'V11.1.0',
        date: '2026-12-16',
        name: '聊天增强',
        items: [
          '聊天支持 @ 昵称，点到的人会收到醒目提示',
          '管理员可以发布高亮公告，普通成员的公告按钮不会出现',
          '修复安装包默认路径显示不正的问题',
        ],
      },
      {
        ver: 'V11.0.1',
        date: '2026-12-16',
        name: '修复启动问题',
        items: [
          '新增 Windows 安装包：单个 exe 发给朋友即可安装，自动建桌面快捷方式、可卸载',
          '修复：部分情况下程序打不开（图标加载导致卡死），改用更稳的方式加载',
          '移除会弹命令框的旧测试程序，只保留正式版',
        ],
      },
      {
        ver: 'V11.0.0',
        date: '2026-12-16',
        name: '标签框布局 + 可拖拽面板',
        items: [
          '教程页放进大标签框，教程 / 代码 / 聊天 / 我的自由切换，标签可拖动排序',
          '侧栏宽度、底部高度都能拖动调整，位置自动记住',
          '修复：面包屑顺序、启动弹出命令框、洛谷登录自动返回',
          '窗口图标换成航天图片，背景改为黑蓝向上渐变；我的页补齐昵称输入和商城',
        ],
      },
      {
        ver: 'V10.0.0',
        date: '2026-12-15',
        name: '小白币 + 好友 + 私聊 + 装扮商城',
        items: [
          '学习、签到、聊天都能获得小白币，同一内容只奖励一次',
          '加好友（好友码或昵称搜索）、私聊、互相转账小白币',
          '商城可兑换主题皮肤、气泡、头像框、称号、名片背景，还有兑换码',
        ],
      },
      {
        ver: 'V9.1.0',
        date: '2026-12-15',
        name: '界面美化 + 教程解锁 + 聊天',
        items: [
          '界面重新设计：顶栏、章节列表、滚动条、输出区都更清爽',
          '教程按顺序解锁，学完一章才开下一章，进度一目了然',
          '新增学习交流群，像微信一样聊天，消息存在服务器上',
        ],
      },
      {
        ver: 'V9.0.0',
        date: '2026-12-15',
        name: '桌面学习环境',
        items: [
          '新的桌面程序：一个窗口里看教程、写代码、跑程序、做题',
          '内置代码编辑器，有语法高亮、自动缩进和补全',
          '一键编译运行，还能用题目自带样例自动判对错',
          '内置洛谷登录与提交，登录一次就能在应用里直接交题',
          '原来的命令行版进度会自动接过来，不用重新学',
        ],
      },
      {
        ver: 'V8.4.1',
        date: '2026-12-15',
        name: '联网题库 + 自动升级',
        items: [
          '题目改为从服务器获取，题库更新不用重装程序',
          '启动时自动检查新版本，有新版自己下载并重启',
          '新增 bank 指令：切换「题目从服务器获取 / 用本地题库」，断网自动回落本地题库',
          '新增 update 指令：开关自动升级',
          '做过的题按「章节 + 题号」记录，联网才有的题也能存进度',
        ],
      },
      {
        ver: 'V8.3.0',
        date: '2026-12-14',
        name: '启动设置向导 + 关闭前自动存档',
        items: [
          '启动时先问一遍设置：停顿间隔、是否自动打开题目、题目显示方式、是否打开网站',
          '关闭程序前自动保存进度，直接关窗口也不会丢',
          '中途仍然可以用 speed / autoti / url / site 改',
        ],
      },
      {
        ver: 'V8.2.0',
        date: '2026-12-14',
        name: '进度文件加密',
        items: [
          '本地进度文件改成加密存储，看不出内容，也无法手动修改',
        ],
      },
      {
        ver: 'V8.1.0',
        date: '2026-12-14',
        name: '题目网址开关 + 启动自动打开网站',
        items: [
          '新增 url 指令：切换「题目只显示网址 / 直接打开网页」',
          '新增 site 指令：开关「启动时自动打开学习网站」',
        ],
      },
      {
        ver: 'V8.0.0',
        date: '2026-12-14',
        name: '进度存档，断点续读',
        items: [
          '进度写进本地文件，下次打开自动从上次读到的地方继续',
          '进度文件带完整性校验，被改动会被程序拒绝',
          '全部教程读完后进度文件自动重置',
        ],
      },
      {
        ver: 'V7.9.0',
        date: '2026-12-14',
        name: '架构反转：只传进度，服务端生成页面',
        items: [
          '程序只上传进度，由服务端生成网页',
          '进度只增不减',
          '总结页改成简短速查卡，不再二次教学',
          '未联网时只在控制台显示进度，不报错',
        ],
      },
      {
        ver: 'V7.8.0',
        date: '2026-12-13',
        name: '联网上传',
        items: ['新增联网上传，服务端返回永久链接后自动打开'],
      },
      {
        ver: 'V7.7.0',
        date: '2026-12-13',
        name: '学习总结',
        items: ['新增 sum 指令，教程读完自动生成并打开总结页'],
      },
      {
        ver: 'V7.6.8',
        date: '2026-12-13',
        name: '认识章章末补停顿',
        items: ['第 0、1 章不做题，但仍然等回车再进下一章'],
      },
      {
        ver: 'V7.6.7',
        date: '2026-12-13',
        name: '导读章也不做题',
        items: ['第 0 章不做题，改为提示先把账号注册好'],
      },
      {
        ver: 'V7.6.6',
        date: '2026-12-13',
        name: '认识章不做题',
        items: ['第 1 章只讲概念不配题'],
      },
      {
        ver: 'V7.6.5',
        date: '2026-12-13',
        name: '旧编译器兼容',
        items: ['兼容旧版 Dev-C++，老编译器也能编译'],
      },
      {
        ver: 'V7.6.4',
        date: '2026-12-13',
        name: '连读模式也自动开题',
        items: ['连读时也会自动打开题目，关掉自动打开时给出提示'],
      },
      {
        ver: 'V7.6.3',
        date: '2026-12-13',
        name: '修掉「每章第一题不打开」',
        items: ['跨章配了同一道题时，各章都能正常打开'],
      },
      {
        ver: 'V7.6.2',
        date: '2026-12-13',
        name: 'skip 指令 + 做完打钩',
        items: ['新增 skip（不做了）直接结束本章', '做过的题在列表里打钩'],
      },
      {
        ver: 'V7.6.1',
        date: '2026-12-13',
        name: '做题循环进门补开第一题',
        items: ['每章进入做题环节时保证第一题已经打开，不重复弹'],
      },
      {
        ver: 'V7.6.0',
        date: '2026-12-13',
        name: '做题循环',
        items: ['列完题目后停住等指令，直接回车才进下一章'],
      },
      {
        ver: 'V7.5.2',
        date: '2026-12-13',
        name: '修掉「没等输入就往后走」',
        items: ['之前攒下的按键不会被立刻取走'],
      },
      {
        ver: 'V7.5.1',
        date: '2026-12-13',
        name: '第 1、2 章补章节横幅',
        items: ['章节开头格式和其他章节对齐'],
      },
      {
        ver: 'V7.5.0',
        date: '2026-12-13',
        name: '内容勘误',
        items: ['第 1 章补【主框架】段', '修正多处悬空文案'],
      },
      {
        ver: 'V7.4.3',
        date: '2026-12-13',
        name: '等待回车重写',
        items: ['读取按键的方式重写，更稳'],
      },
      {
        ver: 'V7.4.2',
        date: '2026-12-13',
        name: '报错精简',
        items: ['错误码一律只输出两行', '致命错误改为等回车再退出'],
      },
      {
        ver: 'V7.4.1',
        date: '2026-12-13',
        name: '报错文案统一',
        items: ['四个错误码的输出格式统一'],
      },
      {
        ver: 'V7.4.0',
        date: '2026-12-13',
        name: '题库勘误 + 题目总目录重做',
        items: ['删掉章内重复的题目', '题目总目录重做：分阶段、带章节名、标题和难度'],
      },
      {
        ver: 'V7.3.0',
        date: '2026-12-13',
        name: '逐句停顿',
        items: ['讲解每句后有停顿', '新增 speed 指令调整停顿，0 为关闭'],
      },
      {
        ver: 'V7.2.0',
        date: '2026-12-13',
        name: '编码兼容',
        items: ['题库文件改用 UTF-8，同时兼容老的 GBK 文件'],
      },
      {
        ver: 'V7.1.0',
        date: '2026-12-13',
        name: '错误码扩展',
        items: ['错误码扩展到 4 个'],
      },
      {
        ver: 'V7.0.0',
        date: '2026-12-13',
        name: '考级专项',
        items: [
          '新增第 47~56 章：GESP 一级到八级、CSP-J、CSP-S，共 57 章',
          '章节结束只自动开题，不再自动开教程页',
        ],
      },
      {
        ver: 'V6.0.0',
        date: '2026-12-13',
        name: '题库系统',
        items: [
          '新增题库文件，覆盖全部章节',
          '题库文件缺失或损坏时自动重建，只发一个 exe 也能用',
          '新增 ti / next / done / tkall / autoti 指令',
        ],
      },
      {
        ver: 'V5.1.0',
        date: '2026-12-13',
        name: '动手练',
        items: ['每章末尾加具体任务', '新增 try 指令，打开当前章的知识点讲解页'],
      },
      {
        ver: 'V4.0.1',
        date: '2026-12-13',
        name: '起点：教程主体扩充',
        items: [
          '原版只有 3 篇教程，扩充到 47 篇，分入门、普及、提高三个阶段',
          '每章统一结构：概念讲解 + 代码模板 + 常见坑 + 练习建议',
          '新增 cls 指令、reads 顺序校验',
        ],
      },
    ],
  },
  {
    group: '服务端（托管后端）',
    list: [
      {
        ver: 'V3.13.0',
        date: '2027-01-02',
        name: 'GESP 等级闯关接口',
        items: [
          '新增 /api/level/state、/api/level/exam、/api/level/pass：按用户做题进度统计 8 级与 57 章完成度，考核卷按章节均匀抽题并持久化，通过后发放等级奖励并解锁下一级',
        ],
      },
      {
        ver: 'V3.12.0',
        date: '2027-01-02',
        name: 'GESP 题库服务端落盘 / AI 出题计费与 3 倍做对奖励',
        items: [
          '新增 content/gesp_bank.json 与 /api/gesp/list、/api/gesp/problem 接口；/api/problem 同时支持 AI 题与导入题库的题面/样例，样例测试无需依赖外部站点',
          'AI 生成题持久化到 data/ai_generated.json 并纳入发布快照；/api/ai/generate 先扣币再生成，失败或限频自动退币；/api/progress 对 AI 题按难度发 3 倍奖励，按题号去重防刷',
          'AI 题与导入题库的题目一并纳入服务端权威难度表，分级解题引导按正常规则扣币解锁',
        ],
      },
      {
        ver: 'V3.11.1',
        date: '2026-12-16',
        name: '商品与价格显示修复',
        items: [
          '修复管理后台商品管理和价格设置标签页无内容的问题',
        ],
      },

      {
        ver: 'V3.11',
        date: '2026-12-16',
        name: '登录彻底修复与作者进度',
        items: [
          '彻底修复管理后台登录：请求确实携带分享码，裸地址/新浏览器/旧收藏夹均可登录',
          '更新日志彻新，增强分享码兜底，避免点登录无反应',
          '作者（专属镀金 IP）自动解锁全部章节，进度直接显示 100%',
        ],
      },

      {
        ver: 'V3.9',
        date: '2026-12-16',
        name: '自定义商品与时长会员',
        items: [
          '管理后台可上传图片新增装扮商品，支持背景、头像框、名片背景，学员购买后即可佩戴',
          '新增时长 VIP 会员（7/15/30 天），名字镀蓝、每天额外小白币、专属称号；专属 IP 永久金色并自动拥有全部装扮',
          '改名改为消耗改名卡（商城可购买），所有价格（含改名卡、VIP、每日奖励）后台均可设置',
          '管理后台支持对封禁 IP 一键解除封禁',
        ],
      },

      {
        ver: 'V3.8',
        date: '2026-12-16',
        name: '向外兑换码',
        items: [
          '管理后台可录入外部作品兑换码，学员花小白币兑换，码内容兑换前保密',
          '新增向外兑换码的录入、列表、删除、兑换接口',
        ],
      },
      {
        ver: 'V3.7',
        date: '2026-12-16',
        name: '聊天与管理工具',
        items: [
          '聊天消息支持 @ 提及和公告高亮',
          '管理后台可直接说话、封禁或解封 IP、修改学员小白币',
          '被封禁的 IP 无法打开网站和接口',
        ],
      },
      {
        ver: 'V3.6',
        date: '2026-12-15',
        name: '社交与小白币系统',
        items: [
          '新增小白币：学习、签到、聊天获得，服务端防重复发放',
          '新增好友、私聊、转账、商城、兑换码接口与后台管理',
        ],
      },
      {
        ver: 'V3.5',
        date: '2026-12-15',
        name: '学习交流群',
        items: [
          '新增聊天消息的收发与保存接口',
        ],
      },
      {
        ver: 'V3.4',
        date: '2026-12-15',
        name: '桌面学习环境适配',
        items: [
          '新增桌面版的版本查询与下载接口',
          '新增题面代理接口，桌面程序不用自己访问洛谷也能看题和样例',
          '更新日志加入桌面版记录',
        ],
      },
      {
        ver: 'V3.3',
        date: '2026-12-15',
        name: '在线题库 + 客户端自动升级',
        items: [
          '管理后台新增「在线题库」：可从洛谷题库或信息学奥赛一本通拉题',
          '拉来的题按难度自动分章，也可以在后台手动指定每道题放在哪一章',
          '客户端改成按章节问题目数量、再取具体题目，题库更新即时生效',
          '新增客户端升级接口，程序启动时自动获取新版本',
        ],
      },
      {
        ver: 'V3.2',
        date: '2026-12-14',
        name: '更新日志页',
        items: ['新增本页，按版本顺序记录全部改动'],
      },
      {
        ver: 'V3.1',
        date: '2026-12-14',
        name: '公开页改排行榜',
        items: [
          '首页改成排行榜：排名、姓名、已读章节、已做题数、完成度',
          '学员的隐私信息只有管理员登录后能看',
          '个人速查页去掉时间信息',
        ],
      },
      {
        ver: 'V3.0',
        date: '2026-12-14',
        name: '管理员后台',
        items: [
          '新增管理后台，密码登录',
          '可查看每个学员的详细记录',
          '可直接新增、修改、删除章节和题目，改完自动重新生成所有人的页面',
        ],
      },
      {
        ver: 'V1.0 ~ V2.0',
        date: '2026-12-13',
        name: '早期版本',
        items: ['上传整份网页托管', '后来改成只传进度、由服务端生成页面'],
      },
    ],
  },
  {
    group: '其他',
    list: [
      {
        ver: '编译环境',
        date: '2026-12-14',
        name: '链接参数',
        items: ['编译配置补上联网所需的链接参数，首次完整编译通过'],
      },
    ],
  },
];

function pageChangelog() {
  const groups = CHANGELOG.map((g) => {
    const entries = g.list
      .map((e) => {
        const items = e.items.map((t) => '<li>' + esc(t) + '</li>').join('');
        return (
          '<div class="it"><div class="hd"><span class="v">' + esc(e.ver) +
          '</span><span class="n">' + esc(e.name) +
          '</span><span class="d">' + esc(e.date) + '</span></div><ul>' + items + '</ul></div>'
        );
      })
      .join('\n');
    return '<h2>' + esc(g.group) + '</h2>\n' + entries;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>kjm教程 更新日志</title>
${FAVICON_LINK}
${ANALYTICS}
<style>
*{box-sizing:border-box}
body{margin:0;padding:32px 16px;background:#f6f7f9;color:#1f2328;font-family:"Microsoft YaHei",system-ui,sans-serif;line-height:1.7}
.wrap{max-width:820px;margin:0 auto}
h1{font-size:24px;margin:0 0 4px;padding-left:12px;border-left:4px solid #0969da;line-height:1.3}
.meta{color:#57606a;font-size:13px;margin:0 0 8px 16px}
h2{font-size:16px;margin:26px 0 10px;padding-left:10px;border-left:4px solid #0969da}
.it{background:#fff;border:1px solid #d8dee4;border-radius:10px;padding:12px 16px;margin-bottom:8px}
.hd{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.v{font-family:Consolas,monospace;font-size:12px;background:#f0f7ff;color:#0969da;border:1px solid #d3e5ff;border-radius:12px;padding:1px 10px;min-width:64px;text-align:center}
.n{font-weight:600;font-size:14px;flex:1 1 auto}
.d{font-size:12px;color:#8c959f;font-family:Consolas,monospace}
ul{margin:8px 0 0;padding-left:20px}
li{font-size:13px;color:#3d444d;margin:3px 0}
${NAV_CSS}
.foot{margin-top:26px;color:#8c959f;font-size:12px;text-align:center}
a{color:#0969da;text-decoration:none}
a:hover{text-decoration:underline}
</style>
</head>
<body>
<div class="wrap">
${navHtml('log')}
<h1>kjm教程 · 更新日志</h1>
<div class="meta">按版本号从新到旧，一个版本一条</div>
${groups}
<div class="foot">kjm教程 · ${VERSION}</div>
</div>
</body>
</html>`;
}

/* ------------------------------ 首页 ------------------------------ */

function pageIndex(board) {
  const totalCh = CONTENT.chapters.length;
  const totalPr = allProblemsCached().length;
  const rows = board.length
    ? board
        .map((it) => {
          const pc = Math.round(it.score * 100);
          const cls = it.rank <= 3 ? ' class="top' + it.rank + '"' : '';
          return `<tr${cls}>
<td class="rk">${it.rank}</td>
<td>${esc(it.name)}</td>
<td>${it.read}/${totalCh}</td>
<td>${it.done}/${totalPr}</td>
<td><div class="bar"><i style="width:${pc}%"></i></div><span class="pc">${pc}%</span></td>
</tr>`;
        })
        .join('\n')
    : '<tr><td colspan="5" class="empty">还没有人上传</td></tr>';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>kjm教程 排行榜</title>
${FAVICON_LINK}
${ANALYTICS}
<style>
*{box-sizing:border-box}
body{margin:0;padding:32px 16px;background:#f6f7f9;color:#1f2328;font-family:"Microsoft YaHei",system-ui,sans-serif;line-height:1.6}
.wrap{max-width:720px;margin:0 auto}
h1{font-size:24px;margin:0 0 4px;padding-left:12px;border-left:4px solid #0969da;line-height:1.3}
.meta{color:#57606a;font-size:13px;margin:0 0 18px 16px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d8dee4;border-radius:10px;overflow:hidden;font-size:14px}
th,td{padding:9px 12px;border-bottom:1px solid #eaeef2;text-align:left}
th{background:#f6f8fa;font-weight:600}
tr:last-child td{border-bottom:none}
td.rk{width:56px;font-weight:700;color:#57606a}
tr.top1 td.rk{color:#bf8700}
tr.top2 td.rk{color:#6e7781}
tr.top3 td.rk{color:#9a6700}
.bar{display:inline-block;vertical-align:middle;width:110px;height:6px;background:#eaeef2;border-radius:3px;overflow:hidden}
.bar i{display:block;height:100%;background:#0969da}
.pc{display:inline-block;vertical-align:middle;margin-left:8px;font-size:12px;color:#57606a}
.empty{color:#8c959f;text-align:center}
${NAV_CSS}
.foot{margin-top:26px;color:#8c959f;font-size:12px;text-align:center}
a{color:#0969da;text-decoration:none}
a:hover{text-decoration:underline}
</style>
</head>
<body>
<div class="wrap">
${navHtml('home')}
<h1>kjm教程 · 排行榜</h1>
<div class="meta">共 ${board.length} 人 · 按完成度排名</div>
<table>
<tr><th>排名</th><th>姓名</th><th>已读</th><th>已做</th><th>完成度</th></tr>
${rows}
</table>
<div class="foot">kjm教程 · ${VERSION}</div>
</div>
</body>
</html>`;
}

/* ------------------------------ 管理后台 ------------------------------ */

function pageAdmin() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>kjm教程 管理后台</title>
${FAVICON_LINK}
<style>
*{box-sizing:border-box}
body{margin:0;padding:24px 16px;background:#f6f7f9;color:#1f2328;font-family:"Microsoft YaHei",system-ui,sans-serif;line-height:1.6;font-size:14px}
.wrap{max-width:1180px;margin:0 auto}
h1{font-size:22px;margin:0 0 4px;padding-left:12px;border-left:4px solid #0969da;line-height:1.3}
h2{font-size:16px;margin:0 0 12px}
.meta{color:#57606a;font-size:13px;margin:0 0 18px 16px}
${NAV_CSS}
a{color:#0969da;text-decoration:none}
a:hover{text-decoration:underline}
.panel{background:#fff;border:1px solid #d8dee4;border-radius:10px;padding:16px 18px;margin-bottom:16px}
.btn{background:#0969da;color:#fff;border:none;border-radius:6px;padding:6px 14px;font-size:13px;cursor:pointer}
.btn:hover{background:#0860c4}
.btn.g{background:#fff;color:#1f2328;border:1px solid #d8dee4}
.btn.g:hover{background:#f6f8fa}
.btn.r{background:#cf222e}
.btn.r:hover{background:#b31d28}
.btn:disabled{opacity:.5;cursor:not-allowed}
input,textarea,select{font-family:inherit;font-size:13px;padding:6px 8px;border:1px solid #d8dee4;border-radius:6px;width:100%}
textarea{resize:vertical;min-height:70px;font-family:Consolas,monospace}
label{display:block;font-size:12px;color:#57606a;margin:8px 0 3px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{padding:6px 8px;border-bottom:1px solid #eaeef2;text-align:left;vertical-align:top}
th{background:#f6f8fa;font-weight:600;white-space:nowrap}
tr:last-child td{border-bottom:none}
.tabs{display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap}
.tab{background:#fff;border:1px solid #d8dee4;border-radius:6px;padding:6px 14px;font-size:13px;cursor:pointer}
.tab.on{background:#0969da;color:#fff;border-color:#0969da}
.hide{display:none}
.msg{font-size:13px;min-height:20px;margin:8px 0}
.msg.ok{color:#1a7f37}
.msg.err{color:#cf222e}
.ip{font-family:Consolas,monospace;font-size:12px;color:#0969da}
.rk{font-weight:700;color:#57606a}
.muted{color:#8c959f;font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
.stat{background:#f6f8fa;border:1px solid #eaeef2;border-radius:8px;padding:10px 12px}
.stat b{display:block;font-size:20px;color:#0969da}
.logs{font-family:Consolas,monospace;font-size:12px;color:#57606a;white-space:pre-wrap}
.chap{border:1px solid #eaeef2;border-radius:8px;padding:10px 12px;margin-bottom:8px}
.chap h3{margin:0 0 6px;font-size:14px}
.pill{display:inline-block;font-size:11px;background:#f0f7ff;color:#0969da;border:1px solid #d3e5ff;border-radius:12px;padding:0 8px;margin:2px 3px 0 0}
</style>
</head>
<body>
<div class="wrap">
${navHtml('admin')}
<h1>kjm教程 · 管理后台</h1>
<div class="meta">服务端 ${VERSION}</div>

<div id="login" class="panel">
<h2>管理员登录</h2>
<label>密码</label>
<input type="password" id="pw" placeholder="输入管理员密码" style="max-width:280px">
<div class="msg" id="lmsg"></div>
<button class="btn" id="lbtn">登录</button>
</div>

<div id="app" class="hide">
<div class="tabs">
<div class="tab on" data-t="stu">学员进度</div>
<div class="tab" data-t="chat">聊天管理</div>
<div class="tab" data-t="chap">章节管理</div>
<div class="tab" data-t="prob">题库管理</div>
<div class="tab" data-t="bank">在线题库</div>
<div class="tab" data-t="code">兑换码</div>
<div class="tab" data-t="outcode">向外兑换码</div>
<div class="tab" data-t="exam">测试管理</div>
<div class="tab" data-t="goods">商品管理</div>
<div class="tab" data-t="price">价格设置</div>
<div class="tab" data-t="sys">系统</div>
</div>

<div class="panel" id="p-stu">
<h2>学员进度</h2>
<div class="grid" id="stats"></div>
<div class="msg" id="smsg"></div>
<div style="overflow-x:auto"><table id="stu"></table></div>
</div>

<div class="panel hide" id="p-chat">
<h2>聊天管理</h2>
<div class="muted">在这里说话会直接发到公共聊天，并以高亮消息显示。@昵称 可以提醒某个人。</div>
<div class="grid" style="margin-top:12px">
<div style="grid-column:1/-1"><label>发言内容</label><textarea id="adminSay" style="min-height:60px" placeholder="输入要发到公共聊天的内容"></textarea></div>
</div>
<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
<button class="btn" id="adminSayBtn">发布到公共聊天</button>
<span class="msg" id="chatmsg"></span>
</div>
<h2 style="margin-top:18px">最近消息</h2>
<div id="adminChatList" class="logs" style="max-height:220px;overflow:auto"></div>
<h2 style="margin-top:18px">IP 封禁</h2>
<div class="muted">封禁后这个 IP 打不开网站和接口；不能封禁自己。</div>
<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
<input id="banIp" placeholder="输入 IP，如 1.2.3.4" style="max-width:260px">
<button class="btn r" id="banBtn">封禁</button>
<button class="btn g" id="banRefresh">刷新</button>
</div>
<div style="overflow-x:auto;margin-top:10px"><table id="bantab"></table></div>
</div>

<div class="panel hide" id="p-chap">
<h2>章节管理</h2>
<div class="muted">改完立刻重新生成所有人的总结页。</div>
<div class="msg" id="cmsg"></div>
<div id="chaps"></div>
<h2 style="margin-top:18px">新增章节</h2>
<div class="grid">
<div><label>章节号</label><input id="nw" type="number" min="0" placeholder="如 57"></div>
<div><label>章节名</label><input id="nname" placeholder="如 第五十七章：XXX"></div>
</div>
<label>骨架（每行一个小节标题）</label>
<textarea id="nsecs" placeholder="小节一&#10;小节二"></textarea>
<label>关键点（每行一条）</label>
<textarea id="nkeys" placeholder="要点一&#10;要点二"></textarea>
<label>模板代码（每行一行代码，可留空）</label>
<textarea id="ncode"></textarea>
<div style="margin-top:10px"><button class="btn" id="addchap">添加章节</button></div>
</div>

<div class="panel hide" id="p-prob">
<h2>题库管理</h2>
<div class="msg" id="pmsg"></div>
<label>按章节筛选</label>
<select id="pfilter" style="max-width:260px"></select>
<div style="overflow-x:auto;margin-top:10px"><table id="probs"></table></div>
<h2 style="margin-top:18px">新增题目</h2>
<div class="grid">
<div><label>章节号</label><input id="pw2" type="number" min="0" placeholder="如 3"></div>
<div><label>题号</label><input id="pid" placeholder="如 P1001"></div>
<div><label>标题</label><input id="ptitle" placeholder="如 A+B Problem"></div>
<div><label>难度</label><input id="pdif" placeholder="如 入门"></div>
</div>
<div style="margin-top:10px"><button class="btn" id="addprob">添加题目</button></div>
</div>

<div class="panel hide" id="p-bank">
<h2>在线题库</h2>
<div class="muted">从洛谷拉题。拉来的题要安排到章节才会出现在题库里；没安排的题不会给学员。</div>
<div class="grid" style="margin-top:10px">
<div><label>题库来源</label><select id="bsrc"></select></div>
<div><label>每章最多安排几题（0 = 不限）</label><input id="bper" type="number" min="0" value="0"></div>
</div>
<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn" id="bpull">拉取题库</button>
<button class="btn g" id="bauto">按难度自动分章</button>
<button class="btn r" id="bclear">清空在线题库</button>
</div>
<div class="msg" id="bmsg"></div>
<div class="muted" id="binfo"></div>
<h2 style="margin-top:18px">安排题目到章节</h2>
<div class="grid">
<div><label>搜索题号或标题</label><input id="bkw" placeholder="如 P1001"></div>
</div>
<div style="margin-top:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
<button class="btn g" id="bsearch">搜索</button>
<button class="btn g" id="bprev">上一页</button>
<button class="btn g" id="bnext">下一页</button>
<span class="muted" id="bpage"></span>
</div>
<div style="overflow-x:auto;margin-top:10px"><table id="btab"></table></div>
</div>

<div class="panel hide" id="p-exam">
<h2>测试管理</h2>
<div class="muted">创建测试、出题、设定开放时间与密码。内置的分级测试与 GESP/CSP 真题不可删除、不可修改。</div>
<div class="msg" id="exmsg"></div>
<h3 style="margin-top:14px">测试列表</h3>
<div style="overflow-x:auto"><table id="exTable"></table></div>
<h3 style="margin-top:16px">新建 / 编辑测试</h3>
<div class="grid">
<div><label>测试名称</label><input id="exName" maxlength="80" placeholder="如：期末模拟测"></div>
<div><label>说明</label><input id="exDesc" maxlength="300" placeholder="一句话介绍"></div>
<div><label>可见性</label><select id="exVis"><option value="public">公共（所有人可见）</option><option value="private">私有（需密码）</option></select></div>
<div><label>密码（仅私有）</label><input id="exPw" maxlength="32" placeholder="私有测试密码"></div>
<div><label>开放时间（留空=不限）</label><input id="exStart" type="datetime-local"></div>
<div><label>截止时间（留空=不限）</label><input id="exEnd" type="datetime-local"></div>
<div><label>答题限时（分钟，0=不限）</label><input id="exDur" type="number" min="0" max="600" value="0"></div>
</div>
<h3 style="margin-top:14px">题目</h3>
<div class="muted">题型：选择题（options 用 | 分隔，answer 填正确选项序号从 0 开始）、判断题（answer 填 true/false）、编程题（cases 每行一组「输入=&gt;输出」，输入中的换行用 \\n）。</div>
<div id="exQuestions" style="margin-top:10px"></div>
<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn g" id="exAddQ">+ 添加题目</button>
<button class="btn b" id="exSave">保存测试</button>
<button class="btn" id="exReset">清空表单</button>
</div>
</div>

<div class="panel hide" id="p-code">
<h2>兑换码</h2>
<div class="muted">生成兑换码，学员在桌面版「商城—兑换码」里输入即可领取小白币或装扮。每个码只能领一次。</div>
<div class="grid" style="margin-top:12px">
<div><label>小白币数量</label><input id="codeCoins" type="number" min="0" max="10000" placeholder="如 100"></div>
<div><label>送装扮（可选）</label><select id="codeItem"><option value="">不送装扮</option></select></div>
<div><label>指定码（留空自动生成）</label><input id="codeText" maxlength="16" placeholder="如 KJM66666"></div>
</div>
<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn b" id="codeAdd">生成兑换码</button>
<button class="btn g" id="codeRefresh">刷新</button>
</div>
<div class="msg" id="codemsg"></div>
<div style="overflow-x:auto;margin-top:10px"><table id="codetab"></table></div>
</div>

<div class="panel hide" id="p-outcode">
<h2>向外兑换码</h2>
<div class="muted">录入别的作品的兑换码，学员在桌面版「我的—兑换码—向外兑换码」里花小白币换走，拿到码文本去别的作品使用。可一次粘贴多行批量录入。码内容对学员保密，兑换后才可见。</div>
<div class="grid" style="margin-top:12px">
<div><label>名称 / 说明</label><input id="ocTitle" maxlength="30" placeholder="如 某作品 7 天会员"></div>
<div><label>需要小白币</label><input id="ocPrice" type="number" min="0" placeholder="如 100"></div>
<div style="grid-column:1/-1"><label>兑换码（多行 / 逗号 / 空格分隔，可一次录入多个）</label><textarea id="ocCodes" style="min-height:80px" placeholder="ABC12345&#10;XYZ98765"></textarea></div>
</div>
<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn b" id="ocAdd">录入兑换码</button>
<button class="btn g" id="ocRefresh">刷新</button>
</div>
<div class="msg" id="ocmsg"></div>
<div style="overflow-x:auto;margin-top:10px"><table id="octab"></table></div>
</div>

<div class="panel hide" id="p-goods">
<h2>装扮商品管理</h2>
<div class="muted">上传图片新增装扮商品，学员购买后可佩戴。图片会显示在商城里，支持背景、头像框、名片背景三类。</div>
<div class="grid" style="margin-top:12px">
<div><label>商品名称</label><input id="gdName" maxlength="20" placeholder="如 星空背景"></div>
<div><label>装扮类型</label><select id="gdType"><option value="bg">背景</option><option value="frame">头像框</option><option value="cardbg">名片背景</option></select></div>
<div><label>价格（小白币）</label><input id="gdPrice" type="number" min="0" value="100"></div>
<div style="grid-column:1/-1"><label>图片（png/jpg/gif/webp，3MB 以内）</label><input id="gdImg" type="file" accept="image/*"></div>
</div>
<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn b" id="gdAdd">上传并上架</button>
<button class="btn g" id="gdRefresh">刷新</button>
</div>
<div class="msg" id="gdmsg"></div>
<div style="overflow-x:auto;margin-top:10px"><table id="gdtab"></table></div>
</div>
<div class="panel hide" id="p-price">
<h2>价格设置</h2>
<div class="muted">所有价格都可在这里调整，改完学员端立即生效。 VIP 权益：名字镀蓝、每天额外小白币、专属称号。镀金 IP 永久享受金色名字并自动拥有全部装扮。</div>
<div class="grid" style="margin-top:12px">
<div><label>改名卡价格（小白币）</label><input id="prRename" type="number" min="0" placeholder="20"></div>
<div><label>VIP 每日额外币</label><input id="prVipBonus" type="number" min="0" placeholder="30"></div>
<div><label>VIP 7天 价格</label><input id="prVip7" type="number" min="0" placeholder="300"></div>
<div><label>VIP 15天 价格</label><input id="prVip15" type="number" min="0" placeholder="500"></div>
<div><label>VIP 30天 价格</label><input id="prVip30" type="number" min="0" placeholder="800"></div>
<div style="grid-column:1/-1"><label>特权身份（每行一个：dev:设备凭证或 IP，永久金色+全部装扮+默认全通过）</label><textarea id="prGoldIps" style="min-height:70px" placeholder="每行一个，例如 dev:你的32位设备凭证"></textarea></div>
</div>
<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn b" id="prSave">保存价格</button>
<button class="btn g" id="prRefresh">刷新</button>
</div>
<div class="msg" id="prmsg"></div>
</div>
<div class="panel hide" id="p-sys">
<h2>系统</h2>
<div class="muted" id="sysinfo"></div>
<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
<button class="btn g" id="rebuild">重新生成全部页面</button>
<button class="btn g" id="logout">退出登录</button>
</div>
<div class="msg" id="ymsg"></div>
<h3 style="margin-top:18px">修改管理员密码（仅作者）</h3>
<div class="muted">只有作者可修改。特权身份以 dev:设备凭证为准，已绑定设备无需填写昵称。</div>
<div class="grid" style="margin-top:10px">
<div><label>作者昵称（备用）</label><input id="apAuthor" placeholder="可留空"></div>
<div><label>当前管理员密码</label><input id="apOld" type="password" placeholder="当前密码"></div>
<div><label>新密码</label><input id="apNew" type="password" placeholder="至少 4 位"></div>
</div>
<div style="margin-top:10px"><button class="btn b" id="apSave">修改密码</button> <span class="msg" id="apmsg"></span></div>
</div>
</div>
</div>

<script>
var TOKEN = sessionStorage.getItem('kjm_admin') || '';
var CONTENT = null;
var STUDENTS = [];
var PROBS = [];

function $(id){ return document.getElementById(id); }
function say(id, t, ok){ var e=$(id); e.textContent=t; e.className='msg '+(ok?'ok':'err'); }
function pad(n){ return (n<10?'0':'')+n; }

function esc(s){
  return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function api(path, opt){
  opt = opt || {};
  opt.headers = opt.headers || {};
  if (TOKEN) opt.headers['X-Admin-Token'] = TOKEN;
  if (opt.body && !opt.headers['Content-Type']) opt.headers['Content-Type']='application/json';
  return fetch(path, opt).then(function(r){
    return r.text().then(function(t){
      var j; try { j = JSON.parse(t); } catch(e){ j = {ok:false, error:t.slice(0,200)}; }
      if (!r.ok || j.ok === false) throw new Error(j.error || ('HTTP '+r.status));
      return j;
    });
  });
}

function fmt(iso){
  var d = new Date(iso); if (isNaN(d.getTime())) return iso||'';
  var p=function(n){return (n<10?'0':'')+n;};
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+' '+p(d.getHours())+':'+p(d.getMinutes());
}

function splitPipe(s){
  return String(s||'').split('|').map(function(x){return x.trim();}).filter(function(x){return x;});
}

function splitLines(id){
  return $(id).value.split('\\n').map(function(x){return x.trim();}).filter(function(x){return x;});
}

/* ---------- 登录 ---------- */
function login(){
  var pw = $('pw').value;
  if (!pw){ say('lmsg','请输入密码',false); return; }
  $('lbtn').disabled = true;
  api('/api/admin/login', {method:'POST', body: JSON.stringify({password: pw})})
    .then(function(j){
      TOKEN = j.token; sessionStorage.setItem('kjm_admin', TOKEN);
      say('lmsg','登录成功',true); enter();
    })
    .catch(function(e){ say('lmsg','登录失败：'+e.message,false); })
    .then(function(){ $('lbtn').disabled=false; });
}

function logout(){
  TOKEN=''; sessionStorage.removeItem('kjm_admin');
  $('app').classList.add('hide'); $('login').classList.remove('hide');
  $('pw').value='';
}

function enter(){
  $('login').classList.add('hide'); $('app').classList.remove('hide');
  loadStudents(); loadContent(); loadBank(); loadBankList();
  initCodeItems(); loadCodes(); loadOutCodes(); loadBans(); loadAdminChat(); loadGoods(); loadPrices(); loadExamAdmin();
}

/* ---------- 学员 ---------- */
function loadStudents(){
  api('/api/admin/overview').then(function(j){
    var list = j.list || [];
    STUDENTS = list;
    var tCh = j.totalChapters, tPr = j.totalProblems;
    $('stats').innerHTML =
      '<div class="stat"><b>'+list.length+'</b>学员</div>' +
      '<div class="stat"><b>'+tCh+'</b>章节</div>' +
      '<div class="stat"><b>'+tPr+'</b>题目</div>' +
      '<div class="stat"><b>'+j.pushes+'</b>累计上传</div>';
    var h = '<tr><th>排名</th><th>姓名</th><th>已读</th><th>已做</th><th>小白币</th><th>IP</th><th>最后上传</th><th>次数</th><th>操作</th></tr>';
    if (!list.length) h += '<tr><td colspan="9" class="muted">还没有学员上传过进度</td></tr>';
    list.forEach(function(s, i){
      var logs = (s.logs||[]).slice(-8).reverse().map(function(l){
        return fmt(l.t)+'  '+l.ip+'  读'+l.read+' 做'+l.done+'  新增'+l.addRead+'/'+l.addDone+'  '+(l.ver||'');
      }).join('\\n');
      h += '<tr>' +
        '<td class="rk">'+(s.rank||'—')+'</td>' +
        '<td><a href="/s/'+esc(s.uid)+'" target="_blank">'+esc(s.name)+'</a><div class="muted">'+esc(s.ua||'')+'</div></td>' +
        '<td>'+s.read+'/'+tCh+'</td>' +
        '<td>'+s.done+'/'+tPr+'</td>' +
        '<td><b style="color:#bf8700">'+Number(s.coins||0)+'</b></td>' +
        '<td class="ip">'+esc(s.ip||'—')+(s.banned?' <span style="color:#cf222e">已封</span>':'')+'</td>' +
        '<td>'+esc(fmt(s.time))+'</td>' +
        '<td>'+s.pushes+'</td>' +
        '<td><button class="btn g" onclick="toggleLogs('+i+')">记录</button> ' +
        '<button class="btn g" onclick="setCoins('+i+')">改币</button> ' +
        '<button class="btn g" onclick="toggleOwned('+i+')">已兑换</button> ' +
        (s.ip && !s.banned ? '<button class="btn r" onclick="banIpOf('+i+')">封IP</button> ' : '') +
        '<button class="btn r" onclick="delStu('+i+')">删除</button></td>' +
        '</tr>' +
        '<tr class="hide" id="lg-'+i+'"><td colspan="9"><div class="logs">'+
        esc(logs||'无记录')+'</div></td></tr>' +
        '<tr class="hide" id="ow-'+i+'"><td colspan="9"><div class="logs" id="owc-'+i+'">加载中…</div></td></tr>';
    });
    $('stu').innerHTML = h;
  }).catch(function(e){
    if (String(e.message).indexOf('未登录')>=0) { logout(); return; }
    say('smsg','读取失败：'+e.message,false);
  });
}

function toggleLogs(i){
  var e = $('lg-'+i); if (e) e.classList.toggle('hide');
}

function toggleOwned(i){
  var e = $('ow-'+i); if (!e) return;
  var opening = e.classList.contains('hide');
  e.classList.toggle('hide');
  if (opening) loadOwned(i);
}

function loadOwned(i){
  var s = STUDENTS[i]; if (!s) return;
  var box = $('owc-'+i); if (box) box.textContent = '加载中…';
  api('/api/admin/owned?uid='+encodeURIComponent(s.uid)).then(function(j){
    var box = $('owc-'+i); if (!box) return;
    var items = j.items || [];
    if (!items.length) { box.textContent = '该学员没有已兑换的商品'; return; }
    var h = '<div style="display:flex;flex-wrap:wrap;gap:8px">';
    items.forEach(function(it){
      var tag = it.free ? '<span class="muted">免费</span>'
        : (it.using ? '<span style="color:#1a7f37">使用中</span>' : '<span class="muted">'+it.price+'币</span>');
      h += '<span style="display:inline-flex;align-items:center;gap:6px;border:1px solid #d0d7de;border-radius:6px;padding:4px 8px">'+
        esc(it.name)+' <small class="muted">'+esc(it.type||'')+'</small> '+tag+
        (it.free ? '' : '<button class="btn r" style="padding:2px 8px" onclick="delOwned('+i+','+JSON.stringify(it.id)+')">收回</button>')+
        '</span>';
    });
    box.innerHTML = h + '</div>';
  }).catch(function(e){ var b=$('owc-'+i); if(b) b.textContent='读取失败：'+e.message; });
}

function delOwned(i, id){
  var s = STUDENTS[i]; if (!s) return;
  if (!confirm('确定收回「'+s.name+'」的这件商品吗？不可恢复。')) return;
  api('/api/admin/owned/delete', {method:'POST', body: JSON.stringify({uid:s.uid, item:id})})
    .then(function(){ say('smsg','已收回商品', true); loadOwned(i); loadStudents(); })
    .catch(function(e){ say('smsg','收回失败：'+e.message,false); });
}

function delStu(i){
  var s = STUDENTS[i];
  if (!s) return;
  if (!confirm('删除学员「'+s.name+'」的全部记录？不可恢复。')) return;
  api('/api/admin/student', {method:'POST', body: JSON.stringify({uid: s.uid})})
    .then(function(){ say('smsg','已删除 '+s.name, true); loadStudents(); })
    .catch(function(e){ say('smsg','删除失败：'+e.message,false); });
}

function setCoins(i){
  var s = STUDENTS[i]; if (!s) return;
  var v = prompt('把「'+s.name+'」的小白币改成多少？', s.coins||0);
  if (v === null) return;
  api('/api/admin/coin', {method:'POST', body: JSON.stringify({uid:s.uid, coins:Number(v)})})
    .then(function(){ say('smsg','已把 '+s.name+' 的小白币改为 '+v, true); loadStudents(); })
    .catch(function(e){ say('smsg','修改失败：'+e.message,false); });
}

function banIpOf(i){
  var s = STUDENTS[i]; if (!s || !s.ip) return;
  if (!confirm('封禁 IP '+s.ip+'？该 IP 将无法打开网站和桌面应用接口。')) return;
  api('/api/admin/ban', {method:'POST', body: JSON.stringify({ip:s.ip})})
    .then(function(){ say('smsg','已封禁 '+s.ip, true); loadStudents(); loadBans(); })
    .catch(function(e){ say('smsg','封禁失败：'+e.message,false); });
}

/* ---------- 聊天管理 ---------- */
function loadBans(){
  api('/api/admin/bans').then(function(j){
    var rows = (j.list||[]).map(function(ip){
      return '<tr><td class="ip">'+esc(ip)+'</td><td><button class="btn g" onclick="unbanIp(&quot;'+esc(ip)+'&quot;)">解封</button></td></tr>';
    }).join('');
    $('bantab').innerHTML = '<tr><th>IP</th><th>操作</th></tr>'+(rows||'<tr><td colspan="2" class="muted">还没有封禁</td></tr>');
  }).catch(function(e){ say('chatmsg','封禁列表读取失败：'+e.message,false); });
}

function unbanIp(ip){
  api('/api/admin/unban', {method:'POST', body:JSON.stringify({ip:ip})})
    .then(function(){ say('chatmsg','已解封 '+ip, true); loadBans(); loadStudents(); })
    .catch(function(e){ say('chatmsg','解封失败：'+e.message,false); });
}

function banIp(){
  var ip = $('banIp').value.trim();
  if (!ip){ say('chatmsg','先输入 IP', false); return; }
  api('/api/admin/ban', {method:'POST', body:JSON.stringify({ip:ip})})
    .then(function(){ say('chatmsg','已封禁 '+ip, true); $('banIp').value=''; loadBans(); loadStudents(); })
    .catch(function(e){ say('chatmsg','封禁失败：'+e.message,false); });
}

function adminSay(){
  var t = $('adminSay').value.trim();
  if (!t){ say('chatmsg','先输入内容', false); return; }
  api('/api/admin/chat/say', {method:'POST', body:JSON.stringify({text:t})})
    .then(function(){ say('chatmsg','已发到公共聊天', true); $('adminSay').value=''; loadAdminChat(); })
    .catch(function(e){ say('chatmsg','发送失败：'+e.message,false); });
}

function loadAdminChat(){
  api('/api/chat?limit=30').then(function(j){
    $('adminChatList').innerHTML = (j.msgs||[]).map(function(m){
      var tag = m.type==='admin' ? '<b style="color:#d29922">[管理员]</b> '
              : m.type==='notice' ? '<b style="color:#a371f7">[公告]</b> ' : '';
      return '['+fmt(m.time)+'] '+tag+esc(m.name)+'：'+esc(m.text);
    }).join('\\n') || '暂无消息';
  }).catch(function(e){ $('adminChatList').textContent='读取失败：'+e.message; });
}

/* ---------- 内容 ---------- */
function loadContent(){
  api('/api/admin/content').then(function(j){
    CONTENT = j;
    renderChaps(); renderFilter(); renderProbs();
    $('sysinfo').textContent = '章节 '+j.chapters.length+' · 题目 '+j.problems.length;
  }).catch(function(e){ say('cmsg','读取失败：'+e.message,false); });
}

function renderChaps(){
  var h='';
  CONTENT.chapters.forEach(function(c, i){
    h += '<div class="chap">' +
      '<h3>'+pad(c.w)+' '+esc(c.name)+
      ' <button class="btn g" onclick="editChap('+i+')">编辑</button> ' +
      '<button class="btn r" onclick="delChap('+c.w+')">删除</button></h3>' +
      '<div>'+(c.secs||[]).map(function(s){return '<span class="pill">'+esc(s)+'</span>';}).join('')+'</div>' +
      '<ul style="margin:6px 0 0;padding-left:18px">'+(c.keys||[]).map(function(k){return '<li>'+esc(k)+'</li>';}).join('')+'</ul>' +
      (c.code&&c.code.length ? '<pre style="background:#f6f8fa;border:1px solid #eaeef2;border-radius:6px;padding:6px 8px;font-size:12px;margin:6px 0 0;white-space:pre-wrap">'+esc(c.code.join('\\n'))+'</pre>' : '')+
      '</div>';
  });
  $('chaps').innerHTML = h || '<div class="muted">没有章节</div>';
}

function editChap(i){
  var c = CONTENT.chapters[i];
  var name = prompt('章节名', c.name);
  if (name === null) return;
  var secs = prompt('骨架（用 | 分隔）', (c.secs||[]).join(' | '));
  if (secs === null) return;
  var keys = prompt('关键点（用 | 分隔）', (c.keys||[]).join(' | '));
  if (keys === null) return;
  var code = prompt('模板代码（用 | 分隔行，留空则无）', (c.code||[]).join(' | '));
  if (code === null) return;
  api('/api/admin/chapter', {method:'POST', body: JSON.stringify({
    action:'update', w:c.w, name:name,
    secs: splitPipe(secs), keys: splitPipe(keys), code: splitPipe(code)
  })}).then(function(){
    say('cmsg','已保存 '+name, true); loadContent();
  }).catch(function(e){ say('cmsg','保存失败：'+e.message,false); });
}

function delChap(w){
  if (!confirm('删除第 '+w+' 章？该章的题目也会一起删掉。')) return;
  api('/api/admin/chapter', {method:'POST', body: JSON.stringify({action:'delete', w:w})})
    .then(function(){ say('cmsg','已删除第 '+w+' 章', true); loadContent(); })
    .catch(function(e){ say('cmsg','删除失败：'+e.message,false); });
}

function addChap(){
  var w = parseInt($('nw').value, 10);
  if (isNaN(w) || w < 0){ say('cmsg','章节号要是非负整数',false); return; }
  var name = $('nname').value.trim();
  if (!name){ say('cmsg','章节名不能为空',false); return; }
  api('/api/admin/chapter', {method:'POST', body: JSON.stringify({
    action:'add', w:w, name:name,
    secs: splitLines('nsecs'), keys: splitLines('nkeys'), code: splitLines('ncode')
  })}).then(function(){
    say('cmsg','已添加第 '+w+' 章', true);
    $('nw').value=''; $('nname').value=''; $('nsecs').value=''; $('nkeys').value=''; $('ncode').value='';
    loadContent();
  }).catch(function(e){ say('cmsg','添加失败：'+e.message,false); });
}

function renderFilter(){
  var h = '<option value="">全部章节</option>';
  CONTENT.chapters.forEach(function(c){
    h += '<option value="'+c.w+'">'+pad(c.w)+' '+esc(c.name)+'</option>';
  });
  $('pfilter').innerHTML = h;
}

function renderProbs(){
  var f = $('pfilter').value;
  PROBS = CONTENT.problems.filter(function(p){
    return f === '' || String(p.w) === String(f);
  });
  var h = '<tr><th>章</th><th>题号</th><th>标题</th><th>难度</th><th>操作</th></tr>';
  if (!PROBS.length) h += '<tr><td colspan="5" class="muted">没有题目</td></tr>';
  PROBS.forEach(function(p, i){
    h += '<tr><td>'+pad(p.w)+'</td><td>'+esc(p.id)+'</td><td>'+esc(p.title)+'</td>' +
      '<td>'+esc(p.dif)+'</td>' +
      '<td><button class="btn r" onclick="delProb('+i+')">删除</button></td></tr>';
  });
  $('probs').innerHTML = h;
}

function delProb(i){
  var p = PROBS[i];
  if (!p) return;
  if (!confirm('删除第 '+p.w+' 章的题目 '+p.id+'？')) return;
  api('/api/admin/problem', {method:'POST', body: JSON.stringify({action:'delete', w:p.w, id:p.id})})
    .then(function(){ say('pmsg','已删除 '+p.id, true); loadContent(); })
    .catch(function(e){ say('pmsg','删除失败：'+e.message,false); });
}

function addProb(){
  var w = parseInt($('pw2').value, 10);
  var id = $('pid').value.trim();
  if (isNaN(w) || w < 0){ say('pmsg','章节号要是非负整数',false); return; }
  if (!id){ say('pmsg','题号不能为空',false); return; }
  api('/api/admin/problem', {method:'POST', body: JSON.stringify({
    action:'add', w:w, id:id, title:$('ptitle').value.trim(), dif:$('pdif').value.trim()
  })}).then(function(){
    say('pmsg','已添加 '+id, true);
    $('pid').value=''; $('ptitle').value=''; $('pdif').value='';
    loadContent();
  }).catch(function(e){ say('pmsg','添加失败：'+e.message,false); });
}

/* ---------- 在线题库 ---------- */
var BOFF = 0;
var BLIM = 50;

function loadBank(){
  api('/api/admin/bank').then(function(j){
    var h = '';
    j.sources.forEach(function(x){
      h += '<option value="'+esc(x.key)+'"'+(x.key===j.source?' selected':'')+'>'+esc(x.name)+'</option>';
    });
    $('bsrc').innerHTML = h;
    var t = '题库来源：'+(j.sourceName||'还没拉过')+' · 共 '+j.total+' 题 · 已安排 '+j.assigned+' 题';
    if (j.pulledAt) t += ' · 拉取于 '+fmt(j.pulledAt);
    $('binfo').textContent = t;
    if (j.pull && j.pull.running){
      say('bmsg','正在拉取 '+esc(j.pull.source)+'：第 '+j.pull.page+'/'+j.pull.pages+' 页，已拿到 '+j.pull.got+' 题', true);
      setTimeout(loadBank, 1500);
    } else if (j.pull && j.pull.error){
      say('bmsg','上次拉取失败：'+j.pull.error, false);
    }
  }).catch(function(e){ say('bmsg','读取失败：'+e.message, false); });
}

function loadBankList(){
  var kw = $('bkw').value.trim();
  api('/api/admin/bank?list=1&offset='+BOFF+'&limit='+BLIM+'&kw='+encodeURIComponent(kw))
    .then(function(j){
      var h = '<tr><th>题号</th><th>标题</th><th>难度</th><th>安排到第几章</th><th>操作</th></tr>';
      if (!j.items.length) h += '<tr><td colspan="5" class="muted">没有题目</td></tr>';
      j.items.forEach(function(q){
        h += '<tr><td>'+esc(q.id)+'</td><td>'+esc(q.title)+'</td><td>'+esc(q.dif)+'</td>' +
          '<td><input type="number" min="0" id="bw-'+esc(q.id)+'" value="'+(q.w===null?'':q.w)+'" placeholder="未安排" style="max-width:110px"></td>' +
          '<td><button class="btn g" onclick="setBank(&quot;'+esc(q.id)+'&quot;)">保存</button> ' +
          '<button class="btn r" onclick="unsetBank(&quot;'+esc(q.id)+'&quot;)">移出</button></td></tr>';
      });
      $('btab').innerHTML = h;
      var end = Math.min(BOFF + BLIM, j.filtered);
      $('bpage').textContent = j.filtered ? (BOFF+1)+' - '+end+' / 共 '+j.filtered+' 题' : '';
    })
    .catch(function(e){ say('bmsg','读取失败：'+e.message, false); });
}

function setBank(id){
  var v = $('bw-'+id).value.trim();
  if (v === ''){ say('bmsg','先填章节号', false); return; }
  api('/api/admin/bank', {method:'POST', body: JSON.stringify({action:'set', id:id, w: parseInt(v,10)})})
    .then(function(){ say('bmsg','已把 '+id+' 安排到第 '+v+' 章', true); loadBank(); loadBankList(); })
    .catch(function(e){ say('bmsg','失败：'+e.message, false); });
}

function unsetBank(id){
  if (!confirm('把 '+id+' 从题库里移出？')) return;
  api('/api/admin/bank', {method:'POST', body: JSON.stringify({action:'set', id:id, w:null})})
    .then(function(){ say('bmsg','已移出 '+id, true); loadBank(); loadBankList(); })
    .catch(function(e){ say('bmsg','失败：'+e.message, false); });
}

function pullBank(){
  var src = $('bsrc').value;
  if (!src){ say('bmsg','先选题库来源', false); return; }
  if (!confirm('从「'+src+'」拉取全部题目？题多的来源要等一会儿。')) return;
  api('/api/admin/bank', {method:'POST', body: JSON.stringify({action:'pull', source: src})})
    .then(function(){ say('bmsg','开始拉取，请稍等…', true); setTimeout(loadBank, 1000); })
    .catch(function(e){ say('bmsg','失败：'+e.message, false); });
}

function autoBank(){
  var per = parseInt($('bper').value, 10);
  if (isNaN(per) || per < 0){ say('bmsg','每章题数要是非负整数', false); return; }
  api('/api/admin/bank', {method:'POST', body: JSON.stringify({action:'auto', per: per})})
    .then(function(j){ say('bmsg','已安排 '+j.assigned+' 题，现在共 '+j.total+' 题在题库里', true); loadBank(); loadBankList(); })
    .catch(function(e){ say('bmsg','失败：'+e.message, false); });
}

function clearBank(){
  if (!confirm('清空在线题库和所有章节安排？教程自带的题不受影响。')) return;
  api('/api/admin/bank', {method:'POST', body: JSON.stringify({action:'clear'})})
    .then(function(){ say('bmsg','已清空', true); BOFF=0; loadBank(); loadBankList(); })
    .catch(function(e){ say('bmsg','失败：'+e.message, false); });
}

/* ---------- 测试管理 ---------- */
var EX_EDIT = null;
function exDateToLocal(ms){
  if(!ms) return '';
  var d=new Date(ms), p=function(n){return (n<10?'0':'')+n;};
  return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes());
}
function exParseCaseLines(s){
  var out=[];
  String(s||'').split('\\n').forEach(function(line){
    line=line.trim(); if(!line) return;
    var i=line.indexOf('=>'); if(i<0) return;
    var inRaw=line.slice(0,i).trim(), outRaw=line.slice(i+2).trim();
    out.push({in:inRaw.replace(/\\\\n/g,'\\n'), out:outRaw.replace(/\\\\n/g,'\\n')});
  });
  return out;
}
function exCaseLines(t){
  return (t.cases||[]).map(function(c){
    return String(c.in).replace(/\\n/g,'\\\\n')+' => '+String(c.out).replace(/\\n/g,'\\\\n');
  }).join('\\n');
}
function loadExamAdmin(){
  api('/api/admin/exam/tests').then(function(j){
    var rows='';
    (j.tests||[]).forEach(function(t){
      var tag=t.builtin?'<span style="color:var(--muted)">内置</span>':(t.visibility==='private'?'私有':'公共');
      var can=t.canDelete?'<button class="btn r" data-exdel="'+esc(t.id)+'">删除</button> <button class="btn g" data-exedit="'+esc(t.id)+'">编辑</button>':'<span class="muted">不可改</span>';
      rows+='<tr><td>'+esc(t.name)+'</td><td>'+tag+'</td><td>'+t.qcount+' 题</td><td>'+esc(t.desc||'')+'</td><td>'+can+'</td></tr>';
    });
    $('exTable').innerHTML='<tr><th>测试</th><th>可见性</th><th>题数</th><th>说明</th><th>操作</th></tr>'+(rows||'<tr><td colspan="5" class="muted">暂无测试</td></tr>');
    var dels=$('exTable').querySelectorAll('button[data-exdel]');
    Array.prototype.forEach.call(dels,function(b){ b.onclick=function(){
      var id=b.getAttribute('data-exdel');
      if(!confirm('确定删除这个测试？学员在该测试上的答题记录也会清除，且不可恢复。')) return;
      api('/api/admin/exam/delete',{method:'POST',body:JSON.stringify({id:id})})
        .then(function(){ say('exmsg','已删除',true); loadExamAdmin(); })
        .catch(function(e){ say('exmsg','失败：'+e.message,false); });
    };});
    var edits=$('exTable').querySelectorAll('button[data-exedit]');
    Array.prototype.forEach.call(edits,function(b){ b.onclick=function(){
      var id=b.getAttribute('data-exedit');
      var t=(j.tests||[]).filter(function(x){return x.id===id;})[0];
      EX_EDIT=t;
      $('exName').value=t.name; $('exDesc').value=t.desc||'';
      $('exVis').value=t.visibility; $('exPw').value=t.password||'';
      $('exStart').value=exDateToLocal(t.startAt); $('exEnd').value=exDateToLocal(t.endAt);
      $('exDur').value=t.duration||0;
      renderExQuestions(t.questions||[]);
      say('exmsg','正在编辑：'+t.name,true);
      $('exName').scrollIntoView({behavior:'smooth'});
    };});
  }).catch(function(e){ say('exmsg','加载失败：'+e.message,false); });
}
function renderExQuestions(qs){
  var box=$('exQuestions'); box.innerHTML='';
  (qs||[]).forEach(function(q){ exAddQ(q); });
}
function exAddQ(q){
  q=q||{};
  var box=$('exQuestions');
  var d=document.createElement('div');
  d.className='ex-q-editor';
  d.style.cssText='border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:8px;background:var(--panel-2)';
  var opts=(q.options||[]).join('|');
  d.innerHTML='<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">'+
    '<select class="ex-q-type" style="max-width:90px">'+
      '<option value="choice"'+(q.type==='choice'?' selected':'')+'>单选</option>'+
      '<option value="judge"'+(q.type==='judge'?' selected':'')+'>判断</option>'+
      '<option value="program"'+(q.type==='program'?' selected':'')+'>编程</option>'+
    '</select>'+
    '<input class="ex-q-text" placeholder="题面" style="flex:1;min-width:180px" value="'+esc(q.q||'')+'">'+
    '<button class="btn r ex-q-del" style="padding:4px 8px">删</button>'+
  '</div>'+
  '<div class="ex-q-extra" style="margin-top:8px"></div>';
  var typeSel=d.querySelector('.ex-q-type');
  var extra=d.querySelector('.ex-q-extra');
  function drawExtra(){
    var ty=typeSel.value;
    if(ty==='choice'){
      extra.innerHTML='<input class="ex-q-opts" placeholder="选项，用 | 分隔" style="width:100%" value="'+esc(opts)+'">'+
        '<input class="ex-q-answer" placeholder="正确答案序号(0开始)" style="width:200px;margin-top:6px" value="'+esc(q.answer!==undefined?q.answer:'')+'">';
    }else if(ty==='judge'){
      extra.innerHTML='<select class="ex-q-answer" style="max-width:140px">'+
        '<option value="true"'+(String(q.answer)==='true'?' selected':'')+'>正确</option>'+
        '<option value="false"'+(String(q.answer)==='false'?' selected':'')+'>错误</option></select>';
    }else{
      extra.innerHTML='<textarea class="ex-q-cases" style="width:100%;min-height:70px" placeholder="每行：输入 => 输出&#10;如：1 2 => 3">'+esc(exCaseLines(q))+'</textarea>';
    }
  }
  typeSel.onchange=drawExtra; drawExtra();
  d.querySelector('.ex-q-del').onclick=function(){ box.removeChild(d); };
  box.appendChild(d);
  d._getType=function(){ return typeSel.value; };
  d._getId=function(){ return q.id||''; };
}
function exCollectQuestions(){
  var out=[];
  var eds=$('exQuestions').querySelectorAll('.ex-q-editor');
  Array.prototype.forEach.call(eds,function(d){
    var type=d._getType();
    var q={ id:d._getId(), type:type, q:d.querySelector('.ex-q-text').value.trim() };
    if(type==='choice'){
      q.options=d.querySelector('.ex-q-opts').value.split('|').map(function(x){return x.trim();}).filter(function(x){return x;});
      q.answer=Number(d.querySelector('.ex-q-answer').value)||0;
    }else if(type==='judge'){
      q.answer=d.querySelector('.ex-q-answer').value==='true';
    }else{
      q.cases=exParseCaseLines(d.querySelector('.ex-q-cases').value);
    }
    out.push(q);
  });
  return out;
}
function exResetForm(){
  EX_EDIT=null;
  $('exName').value=''; $('exDesc').value=''; $('exVis').value='public'; $('exPw').value='';
  $('exStart').value=''; $('exEnd').value=''; $('exDur').value='0';
  $('exQuestions').innerHTML='';
}
function toMs(local){ return local?new Date(local).getTime():0; }
function initExamAdmin(){
  $('exAddQ').onclick=function(){ exAddQ(null); };
  $('exReset').onclick=function(){ exResetForm(); say('exmsg','已清空',true); };
  $('exSave').onclick=function(){
    var body={
      name:$('exName').value.trim(), desc:$('exDesc').value.trim(),
      visibility:$('exVis').value, password:$('exPw').value,
      startAt:toMs($('exStart').value), endAt:toMs($('exEnd').value),
      duration:Number($('exDur').value)||0,
      questions:exCollectQuestions()
    };
    if(EX_EDIT) body.id=EX_EDIT.id;
    if(!body.name){ say('exmsg','请填测试名称',false); return; }
    if(!body.questions.length){ say('exmsg','至少添加一道题',false); return; }
    api('/api/admin/exam/save',{method:'POST',body:JSON.stringify(body)})
      .then(function(){ say('exmsg','保存成功',true); exResetForm(); loadExamAdmin(); })
      .catch(function(e){ say('exmsg','失败：'+e.message,false); });
  };
}
initExamAdmin();

/* ---------- 作者改管理员密码 ---------- */
$('apSave').onclick=function(){
  var old=$('apOld').value, np=$('apNew').value, author=$('apAuthor').value.trim();
  if(!old||!np){ say('apmsg','请填当前密码和新密码',false); return; }
  api('/api/admin/password',{method:'POST',body:JSON.stringify({name:author,old:old,password:np})})
    .then(function(){ say('apmsg','密码已修改，请用新密码重新登录',true); $('apOld').value=''; $('apNew').value=''; })
    .catch(function(e){ say('apmsg','失败：'+e.message,false); });
};

/* ---------- 兑换码 ---------- */
var CODE_ITEMS = [
  ['theme_mint','薄荷绿主题'],['theme_sakura','樱花粉主题'],['theme_cyber','赛博紫主题'],
  ['theme_gold','土豪金主题'],['theme_forest','森林绿主题'],['theme_ocean','深海蓝主题'],['theme_lavender','薰衣草紫主题'],['theme_rose','玫瑰红主题'],['theme_sky','天青主题'],['theme_lemon','柠檬黄主题'],
  ['bubble_mint','薄荷气泡'],['bubble_pink','粉红气泡'],['bubble_purple','梦幻紫气泡'],['bubble_red','热情红气泡'],['bubble_teal','青碧气泡'],
  ['frame_gold','金边头像'],['frame_neon','霓虹头像框'],['frame_rainbow','彩虹框'],['frame_blue','天蓝框'],['frame_purple','梦幻紫框'],
  ['title_coder','代码能手称号'],['title_master','算法大师称号'],['title_hero','学习达人称号'],['title_king','卷王之王称号'],['title_legend','传说大佬称号'],
  ['card_star','星空名片'],['card_sunset','晚霞名片'],['card_gold','尊贵名片'],['card_rainbow','幻彩名片']
];
function initCodeItems(){
  var sel = $('codeItem');
  CODE_ITEMS.forEach(function(it){
    var o = document.createElement('option'); o.value=it[0]; o.textContent=it[1]; sel.appendChild(o);
  });
}
function loadCodes(){
  api('/api/admin/codes').then(function(j){
    var rows = j.list.map(function(c){
      return '<tr><td><b>'+esc(c.code)+'</b></td><td>'+(c.coins||0)+'</td><td>'+esc(c.item||'—')+
        '</td><td>'+(c.usedBy?esc(c.usedBy):'<span style="color:#5a7">未使用</span>')+
        '</td><td>'+fmt(c.created)+'</td><td><button class="btn r" data-code="'+esc(c.code)+'">删除</button></td></tr>';
    }).join('');
    $('codetab').innerHTML = '<tr><th>兑换码</th><th>小白币</th><th>装扮</th><th>领取人</th><th>创建时间</th><th></th></tr>'+(rows||'<tr><td colspan="6" class="muted">还没有兑换码</td></tr>');
    Array.prototype.forEach.call($('codetab').querySelectorAll('button[data-code]'), function(b){
      b.onclick = function(){
        if (!confirm('确定删除兑换码「'+b.getAttribute('data-code')+'」？已被领取的码删除后不会退回对方已获得的东西。')) return;
        api('/api/admin/codes/delete',{method:'POST',body:JSON.stringify({code:b.getAttribute('data-code')})})
          .then(function(){ loadCodes(); }).catch(function(e){ say('codemsg','失败：'+e.message,false); });
      };
    });
  }).catch(function(e){ say('codemsg','加载失败：'+e.message,false); });
}
function addCode(){
  var body = { coins: Number($('codeCoins').value)||0, item: $('codeItem').value, code: $('codeText').value.trim() };
  api('/api/admin/codes/add',{method:'POST',body:JSON.stringify(body)})
    .then(function(j){ say('codemsg','已生成：'+j.code, true); $('codeText').value=''; loadCodes(); })
    .catch(function(e){ say('codemsg','失败：'+e.message,false); });
}

/* ---------- 向外兑换码 ---------- */
function loadOutCodes(){
  api('/api/admin/outcodes').then(function(j){
    var rows = (j.list||[]).map(function(c){
      return '<tr><td><b>'+esc(c.title||'外部作品码')+'</b></td><td>'+c.price+'</td>'+
        '<td>'+esc(c.code)+'</td><td>'+(c.usedBy?esc(c.usedBy):'<span style="color:#2a7">未被换走</span>')+'</td>'+
        '<td>'+fmt(c.created)+'</td><td><button class="btn r" data-oc="'+esc(c.id)+'">删除</button></td></tr>';
    }).join('');
    $('octab').innerHTML = '<tr><th>名称</th><th>需要币</th><th>码内容</th><th>兑换人</th><th>录入时间</th><th></th></tr>'+
      (rows||'<tr><td colspan="6" class="muted">还没有录入外部兑换码</td></tr>');
    Array.prototype.forEach.call($('octab').querySelectorAll('button[data-oc]'), function(b){
      b.onclick = function(){
        if (!confirm('确定删除这个外部兑换码？已被换走的码删除后不会退回对方已支付的小白币。')) return;
        api('/api/admin/outcodes/delete',{method:'POST',body:JSON.stringify({id:b.getAttribute('data-oc')})})
          .then(function(){ loadOutCodes(); }).catch(function(e){ say('ocmsg','失败：'+e.message,false); });
      };
    });
  }).catch(function(e){ say('ocmsg','加载失败：'+e.message,false); });
}
function addOutCode(){
  var body = { title: $('ocTitle').value.trim(), price: Number($('ocPrice').value)||0, codes: $('ocCodes').value };
  if (!body.codes.trim()) { say('ocmsg','请填写兑换码',false); return; }
  api('/api/admin/outcodes/add',{method:'POST',body:JSON.stringify(body)})
    .then(function(j){ say('ocmsg','已录入 '+j.added+' 个码'+(j.added<j.total?'（'+ (j.total-j.added) +' 个重复已跳过）':''),true); $('ocCodes').value=''; loadOutCodes(); })
    .catch(function(e){ say('ocmsg','失败：'+e.message,false); });
}

/* ---------- 装扮商品管理 ---------- */
var GD_TYPE_NAME = { bg:'背景', frame:'头像框', cardbg:'名片背景' };
function loadGoods(){
  api('/api/admin/goods').then(function(j){
    var rows = (j.list||[]).map(function(g){
      return '<tr><td><img src="'+esc(g.img)+'" style="width:46px;height:46px;object-fit:cover;border-radius:8px;vertical-align:middle;margin-right:8px">'+esc(g.name)+'</td>'+
        '<td>'+(GD_TYPE_NAME[g.type]||g.type)+'</td><td>'+g.price+'</td>'+
        '<td><button class="btn r" data-gd="'+esc(g.id)+'">下架</button></td></tr>';
    }).join('');
    $('gdtab').innerHTML = '<tr><th>商品</th><th>类型</th><th>价格</th><th></th></tr>'+
      (rows||'<tr><td colspan="4" class="muted">还没有自定义商品</td></tr>');
    Array.prototype.forEach.call($('gdtab').querySelectorAll('button[data-gd]'), function(b){
      b.onclick = function(){
        api('/api/admin/goods/delete',{method:'POST',body:JSON.stringify({id:b.getAttribute('data-gd')})})
          .then(function(){ loadGoods(); }).catch(function(e){ say('gdmsg','失败：'+e.message,false); });
      };
    });
  }).catch(function(e){ say('gdmsg','加载失败：'+e.message,false); });
}
function addGoods(){
  var f = $('gdImg').files && $('gdImg').files[0];
  if (!f) { say('gdmsg','请先选择图片',false); return; }
  var name = $('gdName').value.trim();
  if (!name) { say('gdmsg','请填商品名称',false); return; }
  say('gdmsg','正在上传...',true);
  var reader = new FileReader();
  reader.onload = function(){
    var body = { name:name, type:$('gdType').value,
      price:Number($('gdPrice').value)||0, img:reader.result };
    api('/api/admin/goods/add',{method:'POST',body:JSON.stringify(body)})
      .then(function(j){ if(!j.ok){ say('gdmsg','失败：'+(j.error||''),false); return; }
        say('gdmsg','已上架：'+name,true); $('gdName').value='';
        $('gdImg').value=''; loadGoods(); })
      .catch(function(e){ say('gdmsg','失败：'+e.message,false); });
  };
  reader.onerror = function(){ say('gdmsg','图片读取失败',false); };
  reader.readAsDataURL(f);
}
/* ---------- 价格设置 ---------- */
function loadPrices(){
  api('/api/admin/prices').then(function(j){
    var p = j.prices || {};
    $('prRename').value = p.rename;
    $('prVipBonus').value = p.vipDailyBonus;
    var v = p.vip || {};
    $('prVip7').value = (v.vip_7d||{}).price;
    $('prVip15').value = (v.vip_15d||{}).price;
    $('prVip30').value = (v.vip_30d||{}).price;
  }).catch(function(e){ say('prmsg','加载失败：'+e.message,false); });
  api('/api/admin/vipinfo').then(function(j){
    if ($('prGoldIps')) $('prGoldIps').value = (j.goldIps||[]).join('\\n');
  }).catch(function(e){});
}
function savePrices(){
  var body = {
    rename: Number($('prRename').value)||0,
    vipDailyBonus: Number($('prVipBonus').value)||0,
    vip: {
      vip_7d: { price: Number($('prVip7').value)||0 },
      vip_15d: { price: Number($('prVip15').value)||0 },
      vip_30d: { price: Number($('prVip30').value)||0 },
    },
  };
  api('/api/admin/prices',{method:'POST',body:JSON.stringify(body)})
    .then(function(){ say('prmsg','价格已保存',true); })
    .catch(function(e){ say('prmsg','失败：'+e.message,false); });
  var ips = ($('prGoldIps').value||'').split(/\\r?\\n/).map(function(x){return x.trim();}).filter(function(x){return x;});
  api('/api/admin/goldips',{method:'POST',body:JSON.stringify({ips:ips})})
    .then(function(){ say('prmsg','价格与镀金名单已保存',true); })
    .catch(function(e){ say('prmsg','失败：'+e.message,false); });
}
/* ---------- 系统 ---------- */
function rebuild(){
  if (!confirm('重新生成所有学员的总结页？')) return;
  api('/api/admin/rebuild', {method:'POST', body:'{}'})
    .then(function(j){ say('ymsg','已重新生成 '+j.count+' 份页面', true); })
    .catch(function(e){ say('ymsg','失败：'+e.message,false); });
}

/* ---------- 事件 ---------- */
$('lbtn').onclick = login;
$('pw').addEventListener('keydown', function(e){ if (e.key==='Enter') login(); });
$('codeAdd').onclick = addCode;
$('codeRefresh').onclick = loadCodes;
$('ocAdd').onclick = addOutCode;
$('gdAdd').onclick = addGoods;
$('gdRefresh').onclick = loadGoods;
$('prSave').onclick = savePrices;
$('prRefresh').onclick = loadPrices;
$('ocRefresh').onclick = loadOutCodes;
$('addchap').onclick = addChap;
$('addprob').onclick = addProb;
$('pfilter').onchange = renderProbs;
$('rebuild').onclick = rebuild;
$('bpull').onclick = pullBank;
$('bauto').onclick = autoBank;
$('bclear').onclick = clearBank;
$('bsearch').onclick = function(){ BOFF = 0; loadBankList(); };
$('bprev').onclick = function(){ BOFF = Math.max(0, BOFF - BLIM); loadBankList(); };
$('bnext').onclick = function(){ BOFF = BOFF + BLIM; loadBankList(); };
$('logout').onclick = logout;
$('adminSayBtn').onclick = adminSay;
$('banBtn').onclick = banIp;
$('banRefresh').onclick = loadBans;
Array.prototype.forEach.call(document.querySelectorAll('.tab'), function(t){
  t.onclick = function(){
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function(x){x.classList.remove('on');});
    t.classList.add('on');
    ['stu','chat','chap','prob','bank','code','outcode','goods','price','sys'].forEach(function(id){
      $('p-'+id).classList.toggle('hide', id !== t.getAttribute('data-t'));
    });
  };
});

if (TOKEN) { enter(); }
</script>
</body>
</html>`;
}

/* ------------------------------ 管理员会话 ------------------------------ */

const SESSIONS = new Map(); // token -> 过期时间
const SESSION_TTL = 8 * 3600 * 1000;

function newSession() {
  const token = crypto.randomBytes(24).toString('hex');
  SESSIONS.set(token, Date.now() + SESSION_TTL);
  for (const [k, v] of SESSIONS) {
    if (v < Date.now()) SESSIONS.delete(k);
  }
  return token;
}

function adminOk(req) {
  const t = req.headers['x-admin-token'];
  if (!t) return false;
  const exp = SESSIONS.get(String(t));
  if (!exp) return false;
  if (exp < Date.now()) {
    SESSIONS.delete(String(t));
    return false;
  }
  return true;
}

function safeEq(a, b) {
  const x = Buffer.from(String(a), 'utf8');
  const y = Buffer.from(String(b), 'utf8');
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

/* ------------------------------ HTTP ------------------------------ */

// 线上平台网关要求每个请求带 sharecode；页面脚本自动传播，避免管理后台登录被 403
const SHARE_PATCH = '<script>(function(){' +
  'var m=location.search.match(/[?&]sharecode=([^&]+)/),sc="";' +
  'if(m){sc=decodeURIComponent(m[1]);try{localStorage.setItem("kjm_sharecode",sc);}catch(e){}}' +
  'else{try{sc=localStorage.getItem("kjm_sharecode")||"";}catch(e){}}' +
  'if(!sc)sc="YOUR_SHARE_CODE";' +
  'var f=window.fetch;if(f)window.fetch=function(u,o){' +
  'if(typeof u==="string"&&u.charAt(0)==="/"&&u.indexOf("sharecode=")<0)' +
  'u+=(u.indexOf("?")>=0?"&":"?")+"sharecode="+encodeURIComponent(sc);' +
  'arguments[0]=u;return f.apply(window,arguments);};' +
  'function links(){var a=document.querySelectorAll("a[href]");for(var i=0;i<a.length;i++){' +
  'var h=a[i].getAttribute("href");if(h&&h.charAt(0)==="/"&&h.indexOf("sharecode=")<0)' +
  'a[i].setAttribute("href",h+(h.indexOf("?")>=0?"&":"?")+"sharecode="+encodeURIComponent(sc));}}' +
  'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",links);else links();' +
  '})();</script>';

function send(res, code, type, body, extra) {
  let out = body;
  if (String(type).indexOf('text/html') >= 0) {
    let txt = Buffer.isBuffer(body) ? body.toString('utf8') : String(body);
    txt = txt.indexOf('</head>') >= 0
      ? txt.replace('</head>', SHARE_PATCH + '</head>')
      : (SHARE_PATCH + txt);
    out = txt;
  }
  const headers = Object.assign(
    { 'Content-Type': type, 'Content-Length': Buffer.byteLength(out) },
    String(type).indexOf('text/html') >= 0 ? { 'Cache-Control': 'no-store, must-revalidate' } : {},
    extra || {}
  );
  res.writeHead(code, headers);
  res.end(out);
}

function sendJson(res, code, obj) {
  // API 结果必须实时：WinINet/网关缓存会让装备/改名后定时刷新拉到旧资料，
  // 表现为"改完主题一小会又变回去"。强制不缓存，配合客户端 cache-buster 双保险。
  send(res, code, 'application/json; charset=utf-8', JSON.stringify(obj), { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0', 'Pragma': 'no-cache' });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体超过 4 MB'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function needAdmin(req, res) {
  if (!adminOk(req)) {
    sendJson(res, 401, { ok: false, error: '未登录或登录已过期' });
    return false;
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://x');
  } catch (e) {
    return sendJson(res, 400, { ok: false, error: 'bad url' });
  }
  const p = url.pathname;

  // 被封禁的 IP 打不开任何页面和接口；已经登录的管理员不受影响，方便解封
  if ((BANS.has(realIp(req)) || BANS.has(clientIp(req))) && !adminOk(req)) {
    return send(
      res,
      403,
      'text/html; charset=utf-8',
      '<meta charset="utf-8"><h2 style="font:16px Microsoft YaHei;padding:40px">访问已被管理员禁止</h2>'
    );
  }

  try {
    /* ---------- 公开 ---------- */

    if (req.method === 'GET' && (p === '/favicon.ico' || p === '/favicon.jpg')) {
      if (!FAVICON_BUF) return send(res, 404, 'text/plain; charset=utf-8', 'no favicon');
      return send(res, 200, 'image/jpeg', FAVICON_BUF, {
        'Cache-Control': 'public, max-age=86400',
      });
    }

    // 客户端启动时问：服务器上的版本是不是比我新
    if (req.method === 'GET' && p === '/api/version') {
      let size = 0;
      try {
        size = fs.statSync(CLIENT_FILE).size;
      } catch (e) {
        return sendJson(res, 200, { ok: true, ver: CLIENT_VER, size: 0, available: false });
      }
      return sendJson(res, 200, { ok: true, ver: CLIENT_VER, size, available: true });
    }

    // 在线 IDE 环境探测：线上容器能否编译运行 C++（只读探测，无副作用）
    if (req.method === 'GET' && p === '/api/ide/env') {
      const cp = require('child_process');
      const out = { ok: true, platform: process.platform, arch: process.arch, node: process.version };
      const probe = (cmd) => { try { return cp.execSync(cmd, { encoding: 'utf8', timeout: 8000, stdio: ['ignore','pipe','ignore'] }).trim(); } catch (e) { return ''; } };
      out.uname = probe('uname -a');
      out.whichGpp = probe('which g++ 2>/dev/null || command -v g++ 2>/dev/null');
      out.gppVer = out.whichGpp ? probe('g++ --version 2>&1 | head -1') : '';
      out.whichCc = probe('which cc gcc 2>/dev/null');
      out.canWriteTmp = (() => { try { const t = require('os').tmpdir() + '/kjm_probe_' + process.pid; require('fs').writeFileSync(t, 'x'); require('fs').unlinkSync(t); return true; } catch (e) { return false; } })();
      return sendJson(res, 200, out);
    }

    // 在线 IDE：服务端编译运行 C++，结果回传客户端
    if (req.method === 'POST' && p === '/api/ide/run') {
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const r = await ideRunner.runOnce(j.code, j.stdin != null ? j.stdin : j.input, clientIp(req), j.rid);
      return sendJson(res, 200, r);
    }

    // ---- 分级测试 L1~L6 ----
    // 题库 + 我的解锁/通过状态；作者全部解锁通过
    if (req.method === 'GET' && p === '/api/exam') {
      const ip = clientIp(req);
      const reqName = cleanName(url.searchParams.get('name') || (req.headers['x-name'] || ''));
      const uid = social.uidOfName(reqName) || social.uidOfIp(ip);
      const gold = social.isGold(ip, reqName);
      const st = exam.statusFor(uid, gold);
      return sendJson(res, 200, { ok: true, gold, levels: st.levels, questions: exam.publicLevels() });
    }
    // 交选择题/判断题答案；通过则该级解锁下一级
    if (req.method === 'POST' && p === '/api/exam/answer') {
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const ip = clientIp(req);
      const reqName = cleanName(j.name || '');
      const uid = social.uidOfName(reqName) || social.uidOfIp(ip);
      if (social.isGold(ip, reqName)) return sendJson(res, 200, { ok: true, gold: true, passed: true, all: true });
      const lv = Number(j.lv);
      if (!exam.levelOf(lv)) return sendJson(res, 400, { ok: false, error: '没有这个等级' });
      const grade = exam.gradeObjective(lv, j.answers || {});
      const saved = exam.saveObjective(uid, lv, grade);
      return sendJson(res, 200, Object.assign({ ok: true }, grade, saved));
    }
    // 编程题：服务端多用例判题
    if (req.method === 'POST' && p === '/api/exam/program') {
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const ip = clientIp(req);
      const reqName = cleanName(j.name || '');
      const uid = social.uidOfName(reqName) || social.uidOfIp(ip);
      if (social.isGold(ip, reqName)) return sendJson(res, 200, { ok: true, gold: true, passed: true });
      const lv = Number(j.lv);
      if (!exam.levelOf(lv)) return sendJson(res, 400, { ok: false, error: '没有这个等级' });
      const r = await exam.judgeProgram(lv, j.qid, j.code, uid);
      if (!r.ok) return sendJson(res, 200, r);
      const saved = exam.saveProgram(uid, lv, j.qid, r.passed);
      // saved.passed 表示整份测试是否全部完成，不能覆盖单题判题结果 r.passed
      return sendJson(res, 200, Object.assign({ ok: true }, r, {
        objAll: saved.objAll, progAll: saved.progAll, examPassed: saved.passed
      }));
    }

    // ---- 测试中心：可选测试列表（分级 + GESP/CSP 真题 + 管理员自建）----
    if (req.method === 'GET' && p === '/api/exam/list') {
      const ip = clientIp(req);
      const reqName = cleanName(url.searchParams.get('name') || (req.headers['x-name'] || ''));
      const gold = social.isGold(ip, reqName);
      const unlocked = url.searchParams.get('unlocked') || '';
      const list = examCustom.publicList(unlocked);
      // 附学员通过状态；作者全部视为已通过
      const uid = social.uidOfName(reqName) || social.uidOfIp(ip);
      for (const t of list.tests) {
        if (gold) { t.passed = true; t.locked = false; continue; }
        const r = examCustom.userResult(uid, t.id);
        t.passed = !!(r && r.passed);
      }
      return sendJson(res, 200, Object.assign({ ok: true, gold }, list));
    }
    // 取某份测试的题面（私有需密码，未到时间/已结束拒绝）
    if (req.method === 'GET' && p === '/api/exam/detail') {
      const d = examCustom.detail(url.searchParams.get('id'), url.searchParams.get('pw'));
      return sendJson(res, d.ok ? 200 : 403, d);
    }
    // 交客观题（支持分级 L1~L6 与自定义测试）
    if (req.method === 'POST' && p === '/api/exam/submit') {
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const ip = clientIp(req);
      const reqName = cleanName(j.name || '');
      const uid = social.uidOfName(reqName) || social.uidOfIp(ip);
      if (social.isGold(ip, reqName)) return sendJson(res, 200, { ok: true, gold: true, passed: true, all: true });
      const id = String(j.id || '');
      if (/^L[1-6]$/.test(id)) {
        const lv = Number(id.slice(1));
        const grade = exam.gradeObjective(lv, j.answers || {});
        const saved = exam.saveObjective(uid, lv, grade);
        return sendJson(res, 200, Object.assign({ ok: true }, grade, saved));
      }
      const d = examCustom.detail(id, j.pw);
      if (!d.ok) return sendJson(res, 403, d);
      const grade = examCustom.gradeObjective(id, j.answers || {});
      const saved = examCustom.saveProgress(uid, id, grade.res, null);
      return sendJson(res, 200, Object.assign({ ok: true }, grade, saved));
    }
    // 编程题判题（支持分级 L1~L6 与自定义测试）
    if (req.method === 'POST' && p === '/api/exam/judge') {
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const ip = clientIp(req);
      const reqName = cleanName(j.name || '');
      const uid = social.uidOfName(reqName) || social.uidOfIp(ip);
      if (social.isGold(ip, reqName)) return sendJson(res, 200, { ok: true, gold: true, passed: true, qid: String(j.qid || '') });
      const id = String(j.id || '');
      if (/^L[1-6]$/.test(id)) {
        const lv = Number(id.slice(1));
        const r = await exam.judgeProgram(lv, j.qid, j.code, uid);
        if (!r.ok) return sendJson(res, 200, r);
        const saved = exam.saveProgram(uid, lv, j.qid, r.passed);
        // saved.passed 表示整份测试是否全部完成，不能覆盖单题判题结果 r.passed
      return sendJson(res, 200, Object.assign({ ok: true }, r, {
        objAll: saved.objAll, progAll: saved.progAll, examPassed: saved.passed
      }));
      }
      const d = examCustom.detail(id, j.pw);
      if (!d.ok) return sendJson(res, 403, d);
      const r = await examCustom.judgeProgram(id, j.qid, j.code, uid);
      if (!r.ok) return sendJson(res, 200, r);
      const saved = examCustom.saveProgress(uid, id, null, { qid: j.qid, ok: r.passed });
      // saved.passed 表示整份测试是否全部完成，不能覆盖单题判题结果 r.passed
      return sendJson(res, 200, Object.assign({ ok: true }, r, {
        objAll: saved.objAll, progAll: saved.progAll, examPassed: saved.passed
      }));
    }

    // ---- 管理员：测试管理 ----
    if (p === '/api/admin/exam/tests' && req.method === 'GET') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, examCustom.adminList());
    }
    if (p === '/api/admin/exam/save' && req.method === 'POST') {
      if (!needAdmin(req, res)) return;
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const r = j.id ? examCustom.updateTest(j.id, j) : examCustom.createTest(j);
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    if (p === '/api/admin/exam/delete' && req.method === 'POST') {
      if (!needAdmin(req, res)) return;
      let j = {};
      try { j = JSON.parse((await readBody(req)).toString('utf8')); } catch (e) {}
      const r = examCustom.deleteTest(j.id);
      return sendJson(res, r.ok ? 200 : 400, r);
    }

    // 客户端下载新版本
    if (req.method === 'GET' && p === '/api/download') {
      let buf;
      try {
        buf = fs.readFileSync(CLIENT_FILE);
      } catch (e) {
        return sendJson(res, 404, { ok: false, error: '服务器上没有新版本' });
      }
      return send(res, 200, 'application/octet-stream', buf, {
        'Cache-Control': 'no-store',
      });
    }

    // 桌面学习环境：查版本 / 下载整个应用包（exe + 界面 + 编辑器）
    if (req.method === 'GET' && p === '/api/desktop/version') {
      let size = 0;
      try {
        size = fs.statSync(DESKTOP_FILE).size;
      } catch (e) {
        return sendJson(res, 200, { ok: true, ver: DESKTOP_VER, size: 0, available: false });
      }
      return sendJson(res, 200, { ok: true, ver: DESKTOP_VER, size, available: true });
    }
    if (req.method === 'GET' && p === '/api/desktop/download') {
      let buf;
      try {
        buf = fs.readFileSync(DESKTOP_FILE);
      } catch (e) {
        return sendJson(res, 404, { ok: false, error: '服务器上没有桌面版安装包' });
      }
      return send(res, 200, 'application/zip', buf, {
        'Cache-Control': 'no-store',
      });
    }

    // Windows 安装包（exe 安装向导，含快捷方式和卸载）
    if (req.method === 'GET' && p === '/api/desktop/setup') {
      let buf;
      try {
        buf = fs.readFileSync(SETUP_FILE);
      } catch (e) {
        return sendJson(res, 404, { ok: false, error: '服务器上没有安装包' });
      }
      res.setHeader('Content-Disposition', 'attachment; filename="kjm-setup.exe"');
      return send(res, 200, 'application/octet-stream', buf, {
        'Cache-Control': 'no-store',
      });
    }

    // AI 出题（服务端参数化引擎，不依赖外接大模型；与正常题一样出题扣币、做对加 3 倍币）
    if (req.method === 'GET' && p === '/api/ai/topics') {
      const aiIp = clientIp(req);
      const aiName = social.ipName(aiIp, cleanName(url.searchParams.get('name') || (req.headers['x-name'] || '')));
      const prices = {};
      for (let lv = 1; lv <= 8; lv++) prices[lv] = { cost: social.aiGenCost(lv), reward: social.aiReward(lv) };
      return sendJson(res, 200, {
        ok: true, topics: aiGen.topics(), bankCount: AI_BANK_LIST.length,
        prices, coins: social.profile(aiName, aiIp).coins,
        free: social.isGold(aiIp, aiName)
      });
    }
    if (req.method === 'GET' && p === '/api/ai/bank') {
      // 精编 16 题在前、已生成题按生成顺序追加，保持集合原始顺序
      return sendJson(res, 200, { ok: true, problems: AI_BANK_LIST.concat(AI_GEN_LIST || []) });
    }
    if (req.method === 'POST' && p === '/api/ai/generate') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const aiIp = clientIp(req);
      const aiName = social.ipName(aiIp, cleanName(j.name || req.headers['x-name'] || ''));
      const free = social.isGold(aiIp, aiName);
      const level = Math.max(1, Math.min(8, Math.round(Number(j.level) || 1)));
      const count = Math.max(1, Math.min(3, Math.round(Number(j.count) || 1)));
      const cost = social.aiGenCost(level) * count;
      const reward = social.aiReward(level) * count;
      const paid = free
        ? { ok: true, cost: 0, coins: social.profile(aiName, aiIp).coins }
        : social.chargeCoins(aiName, cost, 'ai_gen');
      if (!paid.ok) return sendJson(res, 200, {
        ok: false, error: paid.error, need: paid.need, coins: paid.coins, cost, reward
      });
      if (!aiRateLimit(aiIp)) {
        if (!free) social.refundCoins(aiName, cost, 'ai_gen');
        return sendJson(res, 429, { ok: false, error: '生成太频繁，请稍后再试，小白币已退回' });
      }
      try {
        const problems = aiGen.generate({ level, topic: j.topic, count, seed: j.seed });
        aiRemember(problems, true);
        return sendJson(res, 200, {
          ok: true, problems, cost: paid.cost, coins: paid.coins, reward, free, level
        });
      } catch (e) {
        if (!free) social.refundCoins(aiName, cost, 'ai_gen');
        return sendJson(res, 500, { ok: false, error: '生成失败：' + e.message + '，小白币已退回' });
      }
    }

    // 外部导入的 GESP 题库：章节目录、题面与样例（服务端落盘，不依赖对方在线）
    if (req.method === 'GET' && p === '/api/gesp/list') {
      return sendJson(res, 200, { ok: true, chapters: GESP_CHAPTERS, problems: GESP_LIST, total: GESP_LIST.length });
    }
    if (req.method === 'GET' && p === '/api/gesp/problem') {
      const id = String(url.searchParams.get('id') || '').slice(0, 80);
      const gq = GESP_BANK[id];
      if (!gq) return sendJson(res, 404, { ok: false, error: '题目不存在' });
      return sendJson(res, 200, gespAsStatement(gq));
    }

    // 等级闯关系统：借鉴「登神长阶」的 8 级 + 章节进度 + 等级考核解锁
    function levelIdentity(rq, extraName) {
      const ip = clientIp(rq);
      const nm = social.ipName(ip, cleanName(extraName || rq.headers['x-name'] || ''));
      return { ip, name: nm, free: social.isGold(ip, nm) };
    }
    function levelDoneSet(name, ip) {
      // profile() 的 done 是数量，必须用原始档案记录（含 0|pid 与 earned.problems）
      const rec = social.touch(name);
      const s = new Set();
      const push = (k) => {
        const t = String(k || '');
        if (!t) return;
        s.add(t);
        const i = t.lastIndexOf('|');
        if (i >= 0) s.add(t.slice(i + 1));
      };
      for (const k of (rec.earned && rec.earned.problems) || []) push(k);
      for (const k of rec.done || []) push(k);
      return s;
    }
    function levelStats(done) {
      const st = {};
      for (const q of GESP_LIST || []) {
        const cid = String(q.chapterId || '');
        if (!cid) continue;
        if (!st[cid]) st[cid] = { total: 0, done: 0 };
        st[cid].total++;
        if (done.has(String(q.id))) st[cid].done++;
      }
      return st;
    }
    if (req.method === 'GET' && p === '/api/level/state') {
      const id = levelIdentity(req, url.searchParams.get('name') || '');
      const passed = social.levelPassedOf(id.name);
      const done = levelDoneSet(id.name, id.ip);
      const st = levelStats(done);
      let current = 1;
      const levels = (GESP_LEVELS.length ? GESP_LEVELS : Array.from({ length: 8 }, (_, i) => ({
        id: i + 1, name: 'GESP ' + (i + 1) + ' 级', tag: '', desc: ''
      }))).map((L) => {
        const unlocked = id.free || L.id === 1 || !!passed[String(L.id - 1)];
        const examPassed = !!passed[String(L.id)];
        if (unlocked) current = Math.max(current, L.id);
        const chs = (GESP_CHAPTERS || []).filter((c) => c.levelId === L.id).map((c) => {
          const s = st[c.id] || { total: 0, done: 0 };
          return Object.assign({}, c, { total: s.total, done: s.done });
        });
        const total = chs.reduce((a, c) => a + c.total, 0);
        const doneCnt = chs.reduce((a, c) => a + c.done, 0);
        const ex = social.levelExamOf(id.name, L.id);
        const exDone = ex.filter((pid) => done.has(pid)).length;
        return {
          id: L.id, name: L.name, tag: L.tag, desc: L.desc,
          unlocked, examPassed, locked: !unlocked,
          unlockRule: unlocked ? '' : ('通过 L' + (L.id - 1) + ' 等级考核后解锁'),
          chapters: chs, total, done: doneCnt,
          reward: social.levelBonus(L.id),
          canExam: unlocked && !examPassed && doneCnt >= 3,
          exam: ex.length ? { pids: ex, doneCount: exDone, donePids: ex.filter((pid) => done.has(pid)), canSubmit: exDone === ex.length } : null
        };
      });
      return sendJson(res, 200, {
        ok: true, levels, currentLevel: current, free: id.free,
        passedCount: Object.keys(passed).filter((k) => passed[k]).length
      });
    }
    if (req.method === 'POST' && p === '/api/level/exam') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const id = levelIdentity(req, j.name || '');
      const lv = Math.max(1, Math.min(8, Math.round(Number(j.level) || 1)));
      const passed = social.levelPassedOf(id.name);
      if (!id.free && lv > 1 && !passed[String(lv - 1)]) {
        return sendJson(res, 200, { ok: false, error: '先通过 L' + (lv - 1) + ' 等级考核' });
      }
      const done = levelDoneSet(id.name, id.ip);
      const pool = (GESP_LIST || []).filter((q) => q.levelId === lv).map((q) => String(q.id));
      if (pool.length < 3) return sendJson(res, 200, { ok: false, error: '本级题量不足，无法生成考核' });
      // 按章节均匀抽 3 题，避免三题全集中在同一章
      const byCh = {};
      for (const q of GESP_LIST || []) {
        if (q.levelId !== lv) continue;
        (byCh[String(q.chapterId || '')] = byCh[String(q.chapterId || '')] || []).push(String(q.id));
      }
      const chKeys = Object.keys(byCh).filter((k) => byCh[k].length > 0);
      const pick = [];
      for (let i = 0; i < 3 && chKeys.length; i++) {
        const k = chKeys[Math.floor(i * chKeys.length / 3)];
        const arr = byCh[k].filter((x) => pick.indexOf(x) < 0);
        if (arr.length) pick.push(arr[0]);
      }
      for (let i = 0; pick.length < 3 && i < pool.length; i++) {
        if (pick.indexOf(pool[i]) < 0) pick.push(pool[i]);
      }
      const pids = social.levelExamStart(id.name, lv, pick.slice(0, 3));
      const exDone = pids.filter((pid) => done.has(pid)).length;
      return sendJson(res, 200, {
        ok: true, level: lv, pids, doneCount: exDone, canSubmit: exDone === pids.length,
        reward: social.levelBonus(lv), free: id.free
      });
    }
    if (req.method === 'POST' && p === '/api/level/pass') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const id = levelIdentity(req, j.name || '');
      const lv = Math.max(1, Math.min(8, Math.round(Number(j.level) || 1)));
      const pids = social.levelExamOf(id.name, lv);
      if (!pids.length) return sendJson(res, 200, { ok: false, error: '请先领取本级考核题' });
      const done = levelDoneSet(id.name, id.ip);
      const miss = pids.filter((pid) => !done.has(pid));
      if (miss.length) {
        return sendJson(res, 200, {
          ok: false, error: '还有 ' + miss.length + ' 道考核题未做对', missing: miss,
          doneCount: pids.length - miss.length, total: pids.length
        });
      }
      const r = social.levelExamSubmit(id.name, lv, id.free ? 0 : social.levelBonus(lv));
      return sendJson(res, 200, {
        ok: true, passed: true, level: lv, gain: r.gain, coins: r.coins,
        nextLevel: lv < 8 ? lv + 1 : 0,
        message: lv < 8 ? ('通过 L' + lv + ' 等级考核，L' + (lv + 1) + ' 已解锁') : '恭喜通过全部 8 级考核'
      });
    }

    // 题面代理：桌面应用不用自己访问洛谷，由服务器抓题面与样例
    if (req.method === 'GET' && p === '/api/problem') {
      const pid = String(url.searchParams.get('pid') || '').trim();
      const aq = AI_BANK[pid.toUpperCase()] || AI_GEN[pid.toUpperCase()] || AI_SESSION.get(pid.toUpperCase());
      if (aq) return sendJson(res, 200, aiAsStatement(aq));
      const gq = GESP_BANK[pid];
      if (gq) return sendJson(res, 200, gespAsStatement(gq));
      if (!/^[A-Z]{1,3}[0-9]{1,6}$/i.test(pid)) {
        return sendJson(res, 400, { ok: false, error: '题号不对' });
      }
      try {
        const html = await httpsGetText('https://www.luogu.com.cn/problem/' + pid, LUOGU_HEADERS, 12000);
        const m = html.match(/<script id="lentille-context" type="application\/json">([\s\S]*?)<\/script>/);
        if (!m) return sendJson(res, 502, { ok: false, error: '没有抓到题面' });
        const ctx = JSON.parse(m[1]);
        const prob = (ctx.data && ctx.data.problem) || {};
        const content = prob.content || {};
        return sendJson(res, 200, {
          ok: true,
          pid,
          title: prob.name || '',
          dif: prob.difficulty || 0,
          samples: prob.samples || [],
          desc: cleanMath(content.description || ''),
          input: cleanMath(content.input || ''),
          output: cleanMath(content.output || ''),
          hint: cleanMath(content.hint || ''),
          url: 'https://www.luogu.com.cn/problem/' + pid,
        });
      } catch (e) {
        return sendJson(res, 502, { ok: false, error: '抓题面失败：' + e.message });
      }
    }

    if (req.method === 'GET' && p === '/healthz') {
      return send(res, 200, 'text/plain; charset=utf-8', 'ok');
    }

    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return send(res, 200, 'text/html; charset=utf-8', pageIndex(publicBoard()));
    }

    if (req.method === 'GET' && (p === '/changelog' || p === '/changelog.html')) {
      return send(res, 200, 'text/html; charset=utf-8', pageChangelog());
    }

    // 公开排行榜：只有排名 / 姓名 / 已读 / 已做，没有 IP、UA、时间、版本
    if (req.method === 'GET' && p === '/api/list') {
      return sendJson(res, 200, {
        ok: true,
        list: publicBoard().map((it) => ({
          rank: it.rank,
          name: it.name,
          read: it.read,
          done: it.done,
          percent: Math.round(it.score * 100),
        })),
        totalChapters: CONTENT.chapters.length,
        totalProblems: allProblemsCached().length,
      });
    }

    // 客户端问：这一章有几道题
    if (req.method === 'GET' && p === '/api/tk/count') {
      const w = normW(url.searchParams.get('w'));
      if (w === null) return sendJson(res, 400, { ok: false, error: '章节号不对' });
      return sendJson(res, 200, { ok: true, w, count: problemsOfChapter(w).length });
    }

    // 客户端问：题库一共多少题
    if (req.method === 'GET' && p === '/api/tk/total') {
      return sendJson(res, 200, { ok: true, total: allProblemsCached().length });
    }

    // 客户端问：这一章的题目清单（一次拿一批，列题目用）
    if (req.method === 'GET' && p === '/api/tk/list') {
      const w = normW(url.searchParams.get('w'));
      if (w === null) return sendJson(res, 400, { ok: false, error: '章节号不对' });
      const off = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
      const lim = Math.max(1, Math.min(200, Math.floor(Number(url.searchParams.get('limit')) || 50)));
      const all = problemsOfChapter(w);
      return sendJson(res, 200, {
        ok: true,
        w,
        count: all.length,
        offset: off,
        items: all.slice(off, off + lim).map((q) => ({
          id: q.id,
          title: q.title,
          dif: q.dif,
        })),
      });
    }

    // 客户端问：这一章第 i 题是哪道，服务端返回地址
    if (req.method === 'GET' && p === '/api/tk/get') {
      const w = normW(url.searchParams.get('w'));
      const i = Number(url.searchParams.get('i'));
      if (w === null || !Number.isFinite(i)) {
        return sendJson(res, 400, { ok: false, error: '参数不对' });
      }
      const list = problemsOfChapter(w);
      const k = Math.floor(i);
      if (k < 0 || k >= list.length) {
        return sendJson(res, 404, { ok: false, error: '没有这一题' });
      }
      const q = list[k];
      return sendJson(res, 200, {
        ok: true,
        w,
        i: k,
        id: q.id,
        title: q.title,
        dif: q.dif,
        url: 'https://www.luogu.com.cn/problem/' + q.id,
      });
    }

    // 聊天：实时推送（SSE）。浏览器保持一条连接，新消息立刻到达，不依赖轮询
    if (req.method === 'GET' && p === '/api/chat/stream') {
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      sseStart(res);
      const client = { res };
      CHAT_SSE.add(client);
      const keep = keepSseAlive(res);
      const all = loadChat();
      const pending = all.filter((m) => m.id > since);
      if (pending.length) {
        sseSend(res, 'chat', {
          ok: true, msgs: pending,
          last: all.length ? all[all.length - 1].id : 0,
        });
      }
      req.on('close', () => {
        clearInterval(keep);
        CHAT_SSE.delete(client);
      });
      return;
    }

    // 聊天：拉取消息（since = 已读到的最后 id）
    if (req.method === 'GET' && p === '/api/chat') {
      try { social.rpSweep(); } catch (e) {}
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 80));
      const all = loadChat();
      const list = since > 0 ? all.filter((m) => m.id > since) : all.slice(-limit);
      return sendJson(res, 200, {
        ok: true,
        msgs: list,
        last: all.length ? all[all.length - 1].id : 0,
      });
    }

    // 聊天：发消息
    if (req.method === 'POST' && p === '/api/chat') {
      const buf = await readBody(req);
      let j;
      try { j = JSON.parse(buf.toString('utf8')); } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      const name = social.ipName(clientIp(req), cleanName(j && j.name)).slice(0, 20);
      const text = String((j && j.text) || '')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 500);
      const file = parseFileField(j && j.file);
      if (!text && !file) return sendJson(res, 400, { ok: false, error: '消息是空的' });

      // 管理员昵称 或 作者（公共聊天群主）能发公告，防止普通人冒充
      const notice = !!j.notice && (name === '管理员' || social.isGold(clientIp(req), name));
      const mentions = social.mentionNames(text, name);

      const key = name + '|' + clientIp(req);
      const now = Date.now();
      if (!notice && now - (CHAT_LAST.get(key) || 0) < 1200) {
        return sendJson(res, 429, { ok: false, error: '发太快了，等一下' });
      }
      CHAT_LAST.set(key, now);

      const all = loadChat();
      const id = all.length ? all[all.length - 1].id + 1 : 1;
      const goldBadge = social.isGold(clientIp(req), name);
      const msg = {
        id, name, ip: clientIp(req), text, time: new Date().toISOString(),
        type: notice ? 'notice' : 'normal',
        mentions,
        highlight: notice,
        badge: goldBadge ? 'gold' : (name === '管理员' ? 'silver' : (social.vipInfo(name).active ? 'vip' : '')),
      };
      if (file) msg.file = file;
      all.push(msg);
      saveChat(all);
      broadcastChat(msg);
      // 聊天发言赚币：每天有上限，公告不参与
      let coinGain = 0;
      try { if (!notice) coinGain = social.earnChat(name); } catch (e) {}
      return sendJson(res, 200, { ok: true, msg, coinGain });
    }

    // 撤回公共聊天消息（仅本人、2 分钟内）
    if (req.method === 'POST' && p === '/api/chat/recall') {
      const buf = await readBody(req);
      let j; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' }); }
      const ip = clientIp(req);
      const name = social.ipName(ip, cleanName(j && j.name)).slice(0, 20);
      const all = loadChat();
      const m = all.filter((x) => String(x.id) === String(j && j.id))[0];
      if (!m) return sendJson(res, 404, { ok: false, error: '消息不存在' });
      if (m.name !== name || (m.ip && m.ip !== ip)) return sendJson(res, 403, { ok: false, error: '只能撤回自己的消息' });
      if ((Date.now() - new Date(m.time).getTime()) > 2 * 60 * 1000) return sendJson(res, 403, { ok: false, error: '只能撤回 2 分钟内的消息' });
      m.type = 'recalled'; m.text = ''; delete m.file; delete m.rp;
      saveChat(all);
      for (const c of CHAT_SSE) sseSend(c.res, 'chatReload', { ok: true });
      return sendJson(res, 200, { ok: true, id: m.id });
    }

    // 发虚拟币红包（小白币），同时在公共聊天插一条红包消息
    if (req.method === 'POST' && p === '/api/rp/send') {
      const buf = await readBody(req);
      let j; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' }); }
      const ip = clientIp(req);
      const name = social.ipName(ip, cleanName(j && j.name)).slice(0, 20);
      const r = social.rpSend(name, j && j.scope ? j.scope : 'public', j && j.total, j && j.count, j && j.wish);
      if (!r.ok) return sendJson(res, 400, r);
      const rp = r.rp;
      if (String(rp.scope || 'public') === 'public') {
        const all = loadChat();
        const id = all.length ? all[all.length - 1].id + 1 : 1;
        const msg = { id, name, ip, text: '', time: new Date().toISOString(),
          type: 'redpacket', rp: rp, badge: social.isGold(ip, name) ? 'gold' : (name === '管理员' ? 'silver' : '') };
        all.push(msg); saveChat(all); broadcastChat(msg);
      } else {
        // 群红包：插一条带 rp 的群消息（绕过 groupSend 的 text 校验）
        const sent = social.groupSend(name, rp.scope, '', false, null, rp);
        if (sent && sent.ok && sent.msg) {
          const set = GROUP_SSE.get(String(rp.scope));
          if (set) for (const c of set) sseSend(c.res, 'group', { ok: true, msgs: [sent.msg], last: sent.msg.id });
        }
      }
      return sendJson(res, 200, r);
    }

    // 查红包状态 / 抢红包
    if (req.method === 'GET' && p === '/api/rp/status') {
      const id = String((url.searchParams && url.searchParams.get('id')) || '');
      const name = social.ipName(clientIp(req), cleanName(url.searchParams && url.searchParams.get('name'))).slice(0, 20);
      const r = social.rpStatus(id, name);
      return sendJson(res, r.ok ? 200 : 404, r);
    }
    if (req.method === 'POST' && p === '/api/rp/grab') {
      const buf = await readBody(req);
      let j; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' }); }
      const ip = clientIp(req);
      const name = social.ipName(ip, cleanName(j && j.name)).slice(0, 20);
      const r = social.rpGrab(String(j && j.id || ''), name);
      return sendJson(res, r.ok ? 200 : 400, r);
    }

    // 撤回群聊消息（仅本人、2 分钟内）
    if (req.method === 'POST' && p === '/api/group/recall') {
      const buf = await readBody(req);
      let j; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' }); }
      const name = social.ipName(clientIp(req), cleanName(j && j.name)).slice(0, 20);
      const r = social.groupRecall(name, j && j.gid, j && j.id);
      if (!r.ok) return sendJson(res, 403, r);
      const set = GROUP_SSE.get(String(j.gid));
      if (set) for (const c of set) sseSend(c.res, 'groupReload', { ok: true });
      return sendJson(res, 200, r);
    }

    // 装扮详情里的图片地址转完整网址：虚拟域名 https://kjm/ 下 /shopimg/... 会当成客户端本地文件而 404
    function absEquipLook(look) {
      if (!look) return look;
      Object.keys(look).forEach(function (k) {
        var it = look[k];
        if (it && typeof it.img === 'string' && it.img.charAt(0) === '/') {
          it.img = 'https://your-domain.example.com' + it.img;
        }
      });
      return look;
    }

    /* ---------- 设备身份 ---------- */
    // 查当前设备的身份绑定情况
    if (req.method === 'GET' && p === '/api/device') {
      const dv = deviceToken(req);
      const m = readDevices();
      const ident = clientIp(req);
      return sendJson(res, 200, {
        ok: true, device: dv, bound: dv ? (m[dv] || '') : '',
        ident, name: social.ipName(ident, cleanName(url.searchParams.get('name'))),
        legacy: !dv,
      });
    }
    // 管理员把当前设备绑定到指定旧身份（继承原账号的币/进度/装扮/镀金）
    if (req.method === 'POST' && p === '/api/device/claim') {
      const dv = deviceToken(req);
      if (!dv) return sendJson(res, 200, { ok: false, error: '客户端没有设备凭证' });
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      if (!adminOk(req) && !safeEq(String(j.adminPass || ''), readAdminPass())) {
        return sendJson(res, 200, { ok: false, error: '需要管理员密码' });
      }
      const key = String(j.key || '').trim();
      const byName = social.ipOfName(key);
      const target = byName || (/^[0-9A-Za-z:._-]{1,60}$/.test(key) ? key : '');
      if (!target) return sendJson(res, 200, { ok: false, error: '找不到要绑定的旧身份' });
      const m = readDevices();
      m[dv] = target; writeDevices(m);
      // 绑定到作者身份时写入作者白名单，换网络后仍保留镀金与全部装扮
      if (j.author === true || social.isGold(target) || social.isAuthorIdent(target)) {
        social.adminAddAuthorIdent(target);
      }
      req.__kjmIdent = target;
      return sendJson(res, 200, { ok: true, ident: target, name: social.ipName(target, cleanName(j.name)) });
    }

    /* ---------- 账号：用户名 + 密码（换电脑同步进度） ---------- */
    // 查当前设备的账号绑定状态
    if (req.method === 'GET' && p === '/api/account/status') {
      return sendJson(res, 200, {
        ok: true, account: accounts.accountOfIdent(clientIp(req)),
        device: deviceToken(req) || '',
      });
    }
    function bindDeviceTo(dv, ident) {
      if (!dv) return;
      const m = readDevices();
      m[dv] = ident; writeDevices(m);
    }
    // 注册：把当前设备已有的进度/币/装扮/头像/好友码迁入新账号
    if (req.method === 'POST' && p === '/api/account/register') {
      const dv = deviceToken(req);
      const oldIdent = clientIp(req);
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const isAdmin = adminOk(req) || safeEq(String(j.adminPass || ''), readAdminPass());
      const r = accounts.register(j.user, j.pass, isAdmin);
      if (!r.ok) return sendJson(res, 200, r);
      accounts.migrate(oldIdent, r.ident, r.name);
      accounts.ensureIdentity(r.ident, r.name);
      if (social.isAuthorName(r.name)) social.adminAddAuthorIdent(r.ident);
      bindDeviceTo(dv, r.ident);
      req.__kjmIdent = r.ident;
      return sendJson(res, 200, { ok: true, user: r.user, name: r.name, ident: r.ident });
    }
    // 登录：把当前设备绑定到账号身份，拉到该账号的全部数据
    if (req.method === 'POST' && p === '/api/account/login') {
      const dv = deviceToken(req);
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const r = accounts.login(j.user, j.pass);
      if (!r.ok) return sendJson(res, 200, r);
      accounts.ensureIdentity(r.ident, r.name);
      if (social.isAuthorName(r.name)) social.adminAddAuthorIdent(r.ident);
      bindDeviceTo(dv, r.ident);
      req.__kjmIdent = r.ident;
      return sendJson(res, 200, { ok: true, user: r.user, name: r.name, ident: r.ident });
    }
    // 退出登录：解绑设备，回到本机独立身份（本机数据不丢，重新登录可恢复）
    if (req.method === 'POST' && p === '/api/account/logout') {
      const dv = deviceToken(req);
      if (dv) {
        const m = readDevices();
        delete m[dv]; writeDevices(m);
      }
      req.__kjmIdent = dv ? ('dev:' + dv) : realIp(req);
      return sendJson(res, 200, { ok: true, name: social.ipName(req.__kjmIdent, '同学') });
    }

    /* ---------- 社交：小白币 / 好友 / 私聊 / 商城 ---------- */
    // 身份优先设备凭证，老客户端无凭证时退回 IP；客户端传来的名字只在首次建档时采用
    const reqName = cleanName(url.searchParams.get('name') || (req.headers['x-name'] || ''));
    const socIp = clientIp(req);
    const socName = social.ipName(socIp, reqName);

    // 我的资料（顺带做每日签到）
    if (req.method === 'GET' && p === '/api/user') {
      syncGoldAuthorProgress();
      let check = { gain: 0, checked: true };
      try { check = social.dailyCheckin(socName); } catch (e) {}
      const prof = social.profile(socName, clientIp(req));
      absEquipLook(prof.equippedLook);
      if (social.isGold(clientIp(req), socName)) {
        prof.read = CONTENT.chapters.length;
        prof.done = allProblemsCached().length;
      }
      prof.checkinGain = check.gain;
      prof.checkedToday = check.checked;
      prof.account = accounts.accountOfIdent(clientIp(req));
      // 附带我的头像文件名（按 IP uid）
      try {
        const au = crypto.createHash('sha1').update('kjm|ip|' + String(clientIp(req)), 'utf8').digest('hex').slice(0, 12);
        const adir = path.join(__dirname, 'data', 'avatars');
        for (const e of ['png','jpg','gif','webp']) {
          if (fs.existsSync(path.join(adir, au + '.' + e))) { prof.avatar = 'https://your-domain.example.com/avatar/' + au + '.' + e; break; }
        }
        if (!prof.avatar) prof.avatar = '';
      } catch (e) { prof.avatar = ''; }
      return sendJson(res, 200, prof);
    }

    // 题解分级引导的价格表与当前用户解锁状态
    if (req.method === 'GET' && p === '/api/guide/rules') {
      const table = {};
      for (let lv = 1; lv <= 7; lv++) table[lv] = social.guideRule(lv);
      return sendJson(res, 200, { ok: true, table, rule: social.guideRule(2) });
    }
    if (req.method === 'GET' && p === '/api/guide/state') {
      const pid = String(url.searchParams.get('pid') || '').slice(0, 80);
      const dif = authoritativeDif(pid);
      const st = social.guideState(socName, pid);
      return sendJson(res, 200, {
        ok: true, pid, dif: social.guideRule(dif),
        paidLevel: st.paidLevel, coins: st.coins,
        guideSpent: st.guideSpent, free: social.isGold(socIp, socName)
      });
    }
    // 花小白币解锁一级题解引导：价格只由服务端按题目难度算，客户端传的 dif 不参与计费
    if (req.method === 'POST' && p === '/api/guide/unlock') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const pid = String(j.pid || '').slice(0, 80);
      const level = Math.max(1, Math.min(3, Math.round(Number(j.level) || 1)));
      if (!pid) return sendJson(res, 400, { ok: false, error: '缺少题目标识' });
      if (social.isGold(socIp, socName)) {
        return sendJson(res, 200, { ok: true, free: true, paid: false, cost: 0, paidLevel: 3 });
      }
      const dif = authoritativeDif(pid);
      const r = social.unlockGuide(socName, pid, level, dif);
      if (r.ok) r.rule = social.guideRule(dif);
      return sendJson(res, 200, r);
    }

    // 搜索用户（好友码精确 / 昵称模糊）
    // 改名（花小白币，完整迁移进度/好友/私聊/群聊身份）
    // 云端设置昵称（首次免费，以 IP 为身份权威，写入 ipname 映射）
    if (req.method === 'POST' && p === '/api/setname') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString("utf8")); } catch (e) {}
      const nn = social.cleanName(j.name || "");
      if (!nn) return sendJson(res, 200, { ok: false, error: '名字不能为空' });
      const r = social.cloudSetName(socIp, socName, nn);
      return sendJson(res, 200, r);
    }
    if (req.method === 'POST' && p === '/api/rename') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const r = social.rename(socName, j.name || j.newName);
      if (r.ok) social.setIpName(socIp, r.name);
      return sendJson(res, 200, r);
    }
    // 时长 VIP：套餐 / 我的会员 / 购买
    if (req.method === 'GET' && p === '/api/vip/plans') {
      return sendJson(res, 200, { ok: true, plans: social.readPrices().vip, dailyBonus: social.readPrices().vipDailyBonus });
    }
    if (req.method === 'GET' && p === '/api/vip/status') {
      return sendJson(res, 200, { ok: true, vip: social.vipInfo(socName), gold: social.isGold(socIp, socName) });
    }
    if (req.method === 'POST' && p === '/api/vip/buy') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.buyVip(socName, j.plan));
    }
    // 价格配置（公开读，供客户端展示）
    if (req.method === 'GET' && p === '/api/prices') {
      return sendJson(res, 200, social.getPrices());
    }
    // 管理员：价格与会员设置
    if (req.method === 'GET' && p === '/api/admin/prices') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, social.getPrices());
    }
    if (req.method === 'POST' && p === '/api/admin/prices') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminSetPrices(j));
    }
    if (req.method === 'GET' && p === '/api/admin/vipinfo') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, { ok: true, goldIps: social.readGoldIps() });
    }
    if (req.method === 'POST' && p === '/api/admin/goldips') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminSetGoldIps(j.ips));
    }

    if (req.method === 'GET' && p === '/api/user/search') {
      return sendJson(res, 200, social.searchUsers(url.searchParams.get('kw')));
    }

    // 加好友
    if (req.method === 'POST' && p === '/api/friend/add') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.addFriend(socName, j.code || j.kw || j.name));
    }
    // 好友列表
    if (req.method === 'GET' && p === '/api/friend/list') {
      return sendJson(res, 200, social.friendList(socName));
    }
    // 删好友
    if (req.method === 'POST' && p === '/api/friend/remove') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.removeFriend(socName, j.code));
    }

    // 私聊：会话列表
    if (req.method === 'GET' && p === '/api/pm/inbox') {
      return sendJson(res, 200, social.pmInbox(socName));
    }
    // 私聊：拉取与某人的对话
    if (req.method === 'GET' && p === '/api/pm/list') {
      return sendJson(res, 200, social.listPm(socName, url.searchParams.get('code'), url.searchParams.get('since')));
    }
    // 私聊：发消息
    if (req.method === 'POST' && p === '/api/pm/send') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.sendPm(socName, j.code, j.text));
    }

    // 群聊：建群 / 我的群列表
    if (req.method === 'POST' && p === '/api/group/create') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.groupCreate(socName, j.name || j.title));
    }
    if (req.method === 'GET' && p === '/api/group/list') {
      return sendJson(res, 200, social.groupList(socName));
    }
    // 群详情（成员/角色）
    if (req.method === 'GET' && p === '/api/group/info') {
      return sendJson(res, 200, social.groupInfo(socName, url.searchParams.get('gid')));
    }
    // 拉人 / 踢人 / 设管理员（发消息单独走 send）
    if (req.method === 'POST' && p === '/api/group/invite') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.groupInvite(socName, j.gid, j.code));
    }
    if (req.method === 'POST' && p === '/api/group/kick') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.groupKick(socName, j.gid, j.code));
    }
    if (req.method === 'POST' && p === '/api/group/admin') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.groupSetAdmin(socName, j.gid, j.code, j.on));
    }
    // 群消息：发送（notice=true 为公告，仅管理员）/ 拉取
    if (req.method === 'POST' && p === '/api/group/send') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const sent = social.groupSend(socName, j.gid, j.text, j.notice, parseFileField(j && j.file));
      if (sent.ok && sent.msg) broadcastGroup(j.gid, sent.msg);
      return sendJson(res, 200, sent);
    }
    // 群聊：实时推送（SSE），群内任何人发言都立刻推给其他成员
    if (req.method === 'GET' && p === '/api/group/stream') {
      const gid = String(url.searchParams.get('gid') || '');
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const first = social.groupMessages(socName, gid, since);
      sseStart(res);
      const key = String(gid);
      if (!GROUP_SSE.has(key)) GROUP_SSE.set(key, new Set());
      const set = GROUP_SSE.get(key);
      const client = { res, name: socName };
      set.add(client);
      const keep = keepSseAlive(res);
      if (first.ok && first.msgs && first.msgs.length) {
        sseSend(res, 'group', Object.assign({}, first, { msgs: first.msgs }));
      }
      req.on('close', () => {
        clearInterval(keep);
        set.delete(client);
        if (!set.size) GROUP_SSE.delete(key);
      });
      return;
    }

    if (req.method === 'GET' && p === '/api/group/messages') {
      try { social.rpSweep(); } catch (e) {}
      return sendJson(res, 200, social.groupMessages(socName,
        url.searchParams.get('gid'), url.searchParams.get('since')));
    }
    // 退群 / 解散
    if (req.method === 'POST' && p === '/api/group/leave') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.groupLeave(socName, j.gid));
    }
    if (req.method === 'POST' && p === '/api/group/dissolve') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.groupDissolve(socName, j.gid));
    }

    // 转账
    if (req.method === 'POST' && p === '/api/coin/transfer') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.transfer(socName, j.code, j.amount));
    }

    // 商城：目录 + 我的币/拥有/装备
    if (req.method === 'GET' && p === '/api/shop') {
      const shop = social.shopList(socName, socIp);
      // 图片转成完整网址，桌面端虚拟域名下也能显示
      (shop.catalog || []).forEach(function(it) {
        if (it.img && it.img.indexOf('/') === 0) it.img = 'https://your-domain.example.com' + it.img;
      });
      return sendJson(res, 200, shop);
    }
    if (req.method === 'POST' && p === '/api/shop/buy') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.buy(socName, j.item));
    }
    if (req.method === 'POST' && p === '/api/shop/equip') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      const eqr = social.equip(socName, j.item, socIp);
      absEquipLook(eqr.equippedLook);
      return sendJson(res, 200, eqr);
    }
    // 用户头像：按 IP uid 命名，改名不丢。GET /avatar/<uid>.png
    if (req.method === 'GET' && p.indexOf('/avatar/') === 0) {
      const fn = path.basename(p.slice('/avatar/'.length));
      // 用户头像 uid.png，或群头像 group_<gid>.png；支持常见图片格式
      if (!/^(?:[A-Za-z0-9]{8,16}|group_[A-Za-z0-9_-]{4,32})\.(png|jpg|jpeg|gif|webp)$/.test(fn)) return send(res, 404, 'text/plain', 'not found');
      const fp = path.join(__dirname, 'data', 'avatars', fn);
      try {
        const buf = fs.readFileSync(fp);
        const ct = /\.gif$/.test(fn) ? 'image/gif' : /\.webp$/.test(fn) ? 'image/webp' : /\.jpe?g$/.test(fn) ? 'image/jpeg' : 'image/png';
        return send(res, 200, ct, buf, { 'Cache-Control': 'public, max-age=3600' });
      } catch (e) { return send(res, 404, 'text/plain', 'not found'); }
    }
    // 上传头像：body {data: dataURL}。当前身份按 IP，存 data/avatars/<uid>.png
    if (req.method === 'POST' && p === '/api/avatar/upload') {
      try {
        const buf = await readBody(req);
        const j = JSON.parse(buf.toString('utf8'));
        let raw = String(j.data || '');
        const comma = raw.indexOf(',');
        if (raw.indexOf('data:image/') === 0 && comma > 0) raw = raw.slice(comma + 1);
        const img = Buffer.from(raw, 'base64');
        if (!img.length || img.length > 1024 * 1024) return sendJson(res, 200, { ok: false, error: '图片不能超过 1 MB' });
        // 只接受常见图片魔数，防止上传任意文件
        const png = img.slice(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
        const jpg = img[0] === 0xff && img[1] === 0xd8 && img[2] === 0xff;
        const gif = img.slice(0, 3).toString('ascii') === 'GIF';
        const webp = img.slice(0, 4).toString('ascii') === 'RIFF' && img.slice(8, 12).toString('ascii') === 'WEBP';
        if (!png && !jpg && !gif && !webp) return sendJson(res, 200, { ok: false, error: '只支持 png/jpg/gif/webp 图片' });
        const uid = crypto.createHash('sha1').update('kjm|ip|' + String(clientIp(req)), 'utf8').digest('hex').slice(0, 12);
        const dir = path.join(__dirname, 'data', 'avatars');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        // 统一存成 .png 文件名路径，但按实际格式写扩展名，读接口需要匹配
        const ext = png ? 'png' : jpg ? 'jpg' : gif ? 'gif' : 'webp';
        // 清掉该 uid 的旧头像（任意格式）
        ['png','jpg','gif','webp'].forEach(function (e) { try { fs.unlinkSync(path.join(dir, uid + '.' + e)); } catch (_) {} });
        const fn = uid + '.' + ext;
        fs.writeFileSync(path.join(dir, fn), img);
        return sendJson(res, 200, { ok: true, avatar: fn, url: 'https://your-domain.example.com/avatar/' + fn });
      } catch (e) {
        return sendJson(res, 200, { ok: false, error: '上传失败：' + e.message });
      }
    }
    // 上传群头像：body {gid, data}，仅群主/管理员；存 data/avatars/group_<gid>.png
    if (req.method === 'POST' && p === '/api/group/avatar') {
      try {
        const buf = await readBody(req);
        const j = JSON.parse(buf.toString('utf8'));
        const gid = String(j.gid || '');
        if (!/^[A-Za-z0-9_-]{4,32}$/.test(gid)) return sendJson(res, 200, { ok: false, error: '群号不合法' });
        let raw = String(j.data || '');
        const comma = raw.indexOf(',');
        if (raw.indexOf('data:image/') === 0 && comma > 0) raw = raw.slice(comma + 1);
        const img = Buffer.from(raw, 'base64');
        if (!img.length || img.length > 1024 * 1024) return sendJson(res, 200, { ok: false, error: '图片不能超过 1 MB' });
        const png = img.slice(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
        const jpg = img[0] === 0xff && img[1] === 0xd8 && img[2] === 0xff;
        const gif = img.slice(0, 3).toString('ascii') === 'GIF';
        const webp = img.slice(0, 4).toString('ascii') === 'RIFF' && img.slice(8, 12).toString('ascii') === 'WEBP';
        if (!png && !jpg && !gif && !webp) return sendJson(res, 200, { ok: false, error: '只支持 png/jpg/gif/webp 图片' });
        const ext = png ? 'png' : jpg ? 'jpg' : gif ? 'gif' : 'webp';
        const dir = path.join(__dirname, 'data', 'avatars');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        ['png','jpg','gif','webp'].forEach(function (e) { try { fs.unlinkSync(path.join(dir, 'group_' + gid + '.' + e)); } catch (_) {} });
        const fn = 'group_' + gid + '.' + ext;
        fs.writeFileSync(path.join(dir, fn), img);
        const r = social.groupSetAvatar(socName, gid, fn);
        if (!r.ok) { try { fs.unlinkSync(path.join(dir, fn)); } catch (_) {} }
        return sendJson(res, 200, r);
      } catch (e) {
        return sendJson(res, 200, { ok: false, error: '上传失败：' + e.message });
      }
    }
    // 聊天发文件：通用附件。存 data/files/<随机>.<ext>，2MB 上限，扩展名白名单防脚本。
    // 前端把文件读成 dataURL(base64) 传来；下载走 GET /file/<id>.<ext>。
    if (req.method === 'POST' && p === '/api/file/upload') {
      try {
        const buf = await readBody(req);
        const j = JSON.parse(buf.toString('utf8'));
        let raw = String(j.data || '');
        const comma = raw.indexOf(',');
        if (raw.indexOf('data:') === 0 && comma > 0) raw = raw.slice(comma + 1);
        const bin = Buffer.from(raw, 'base64');
        if (!bin.length) return sendJson(res, 200, { ok: false, error: '文件是空的' });
        if (bin.length > 2 * 1024 * 1024) return sendJson(res, 200, { ok: false, error: '文件不能超过 2 MB' });
        const name = String(j.name || 'file').replace(/[\\/\r\n\x00-\x1f]/g, '_').slice(0, 120) || 'file';
        const ext = String(j.ext || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!FILE_ALLOW[ext]) return sendJson(res, 200, { ok: false, error: '不支持的文件类型（.' + ext + '）' });
        const id = crypto.randomBytes(9).toString('hex'); // 18 位
        const dir = path.join(__dirname, 'data', 'files');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, id + '.' + ext), bin);
        return sendJson(res, 200, { ok: true, id: id, name: name, ext: ext, size: bin.length, url: '/file/' + id + '.' + ext });
      } catch (e) {
        return sendJson(res, 200, { ok: false, error: '上传失败：' + e.message });
      }
    }
    // 下载聊天附件。文件名用 RFC5987 filename*，中文名也能正确保存
    if (req.method === 'GET' && p.indexOf('/file/') === 0) {
      const fn = path.basename(p.slice('/file/'.length));
      if (!/^[A-Za-z0-9]{12,20}\.[A-Za-z0-9]{1,8}$/.test(fn)) return send(res, 404, 'text/plain', 'not found');
      const fp = path.join(__dirname, 'data', 'files', fn);
      const ext = fn.slice(fn.lastIndexOf('.') + 1).toLowerCase();
      try {
        const bin = fs.readFileSync(fp);
        // 原始文件名由查询参数 filename 提供，做白名单清洗
        const orig = String(url.searchParams.get('filename') || fn).replace(/[\\/\r\n\x00-\x1f]/g, '_').slice(0, 120);
        const disp = "attachment; filename=\"" + encodeURIComponent(orig).replace(/%/g, '') + "\"; filename*=UTF-8''" + encodeURIComponent(orig);
        return send(res, 200, FILE_ALLOW[ext] || 'application/octet-stream', bin,
          { 'Content-Disposition': disp, 'Cache-Control': 'public, max-age=86400' });
      } catch (e) { return send(res, 404, 'text/plain', 'not found'); }
    }
    // 读取我的头像文件名（供客户端渲染）
    if (req.method === 'GET' && p === '/api/avatar') {
      const uid = crypto.createHash('sha1').update('kjm|ip|' + String(clientIp(req)), 'utf8').digest('hex').slice(0, 12);
      const dir = path.join(__dirname, 'data', 'avatars');
      let fn = '';
      for (const e of ['png','jpg','gif','webp']) { if (fs.existsSync(path.join(dir, uid + '.' + e))) { fn = uid + '.' + e; break; } }
      return sendJson(res, 200, { ok: true, avatar: fn, url: fn ? 'https://your-domain.example.com/avatar/' + fn : '' });
    }
    // 批量查头像：GET /api/avatars?names=a,b,c -> { a: '/avatar/xxx.png', ... }
    if (req.method === 'GET' && p === '/api/avatars') {
      const names = String(url.searchParams.get('names') || '').split(',').filter(Boolean).slice(0, 100);
      const dir = path.join(__dirname, 'data', 'avatars');
      const out = {};
      names.forEach(function (nm) {
        const ip = social.ipOfName(nm);
        if (!ip) return;
        const uid = social.uidOfIp(ip);
        for (const e of ['png','jpg','gif','webp']) {
          if (fs.existsSync(path.join(dir, uid + '.' + e))) {
            out[nm] = 'https://your-domain.example.com/avatar/' + uid + '.' + e;
            break;
          }
        }
      });
      return sendJson(res, 200, { ok: true, avatars: out });
    }

    // 管理员自定义商品图片（公开读取）
    if (req.method === 'GET' && p.indexOf('/shopimg/') === 0) {
      const fn = path.basename(p.slice("/shopimg/".length));
      if (!/^[A-Za-z0-9_-]+\.(png|jpg|jpeg|gif|webp)$/.test(fn)) return send(res, 404, 'text/plain', 'not found');
      const fp = path.join(__dirname, 'data', 'shopimg', fn);
      try {
        const buf = fs.readFileSync(fp);
        const ct = fn.match(/\.png$/) ? 'image/png' : fn.match(/\.gif$/) ? 'image/gif' : fn.match(/\.webp$/) ? 'image/webp' : 'image/jpeg';
        return send(res, 200, ct, buf, { 'Cache-Control': 'public, max-age=86400' });
      } catch (e) { return send(res, 404, 'text/plain', 'not found'); }
    }
    // 管理员：自定义商品管理
    if (req.method === 'GET' && p === '/api/admin/goods') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, social.adminListGoods());
    }
    if (req.method === 'POST' && p === '/api/admin/goods/add') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminAddGoods(j));
    }
    if (req.method === 'POST' && p === '/api/admin/goods/delete') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminDelGoods(j.id));
    }

    // 兑换码：用户兑换
    if (req.method === 'POST' && p === '/api/redeem') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.redeem(socName, j.code));
    }

    // 管理员：兑换码管理
    if (req.method === 'GET' && p === '/api/admin/codes') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, social.adminListCodes());
    }
    if (req.method === 'POST' && p === '/api/admin/codes/add') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminAddCode(j));
    }
    if (req.method === 'POST' && p === '/api/admin/codes/delete') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminDelCode(j.code));
    }

    // 向外兑换码：学员花小白币换管理员录入的外部作品码
    if (req.method === 'GET' && p === '/api/outcodes') {
      return sendJson(res, 200, social.listOutCodes(socName));
    }
    if (req.method === 'POST' && p === '/api/outcodes/exchange') {
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.exchangeOutCode(socName, j.id));
    }
    if (req.method === 'GET' && p === '/api/admin/outcodes') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, social.adminListOutCodes());
    }
    if (req.method === 'POST' && p === '/api/admin/outcodes/add') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminAddOutCodes(j));
    }
    if (req.method === 'POST' && p === '/api/admin/outcodes/delete') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8')); } catch (e) {}
      return sendJson(res, 200, social.adminDelOutCode(j.id));
    }

    // 上传进度：服务端合并 + 生成页面
    if (req.method === 'POST' && p === '/api/progress') {
      const buf = await readBody(req);
      const txt = buf.toString('utf8').trim();
      if (!txt) return sendJson(res, 400, { ok: false, error: '内容是空的' });
      let j;
      try {
        j = JSON.parse(txt);
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      if (!j || typeof j !== 'object' || Array.isArray(j)) {
        return sendJson(res, 400, { ok: false, error: 'JSON 必须是一个对象' });
      }
      const ip = clientIp(req);
      // 身份只认 IP：名字仅用于首次建档，之后一律用服务端 IP→名字映射
      const name = social.ipName(ip, cleanName(j.name));
      const uid = social.uidOfIp(ip);
      const incoming = {
        uid,
        name,
        read: (Array.isArray(j.read) ? j.read : [])
          .map(normW)
          .filter((x) => x !== null),
        done: (Array.isArray(j.done) ? j.done : [])
          .map(normPid)
          .filter((x) => x !== null),
        ver: String(j.ver || '').slice(0, 20),
        ip: clientIp(req),
        ua: shortUa(req.headers['user-agent']),
      };
      const old = readRecord(uid);
      const { merged, addRead, addDone } = mergeRecord(old, incoming);
      writeRecord(merged);
      const size = buildAndSave(merged);
      refreshIndexOne(merged, size);

      // 学习赚币：只给本次真正新增的章/题，按各自难度发币，重复上传不重复发
      let coinGain = 0;
      if (!social.isGold(incoming.ip, name)) {
        try {
          const oldRead = new Set(old ? old.read : []);
          const oldDone = new Set(old ? old.done : []);
          const newCh = incoming.read.filter((w) => !oldRead.has(w));
          const newPr = incoming.done.filter((pid) => !oldDone.has(pid));
          const aiSet = new Set(newPr.filter(isAiPid));
          coinGain = social.earnProgress(name, newCh, newPr, difficultyMap(), aiSet);
        } catch (e) {}
      }

      return sendJson(res, 200, {
        ok: true,
        uid,
        url: '/s/' + uid,
        name: merged.name,
        read: merged.read.length,
        done: merged.done.length,
        totalChapters: CONTENT.chapters.length,
        totalProblems: allProblemsCached().length,
        addRead,
        addDone,
        coinGain,
        firstTime: !old,
      });
    }

    if (req.method === 'GET' && p === '/api/progress') {
      const ip = clientIp(req);
      const name = social.ipName(ip, cleanName(url.searchParams.get('name')));
      const rec = readRecord(social.uidOfIp(ip));
      // 作者（专属镀金身份）自动解锁全部章节，进度视为 100%
      const isAuthor = social.isGold(ip, name);
      if (!rec && !isAuthor) return sendJson(res, 404, { ok: false, error: '没有这个人的记录' });
      const allW = CONTENT.chapters.map((c) => c.w);
      const allP = allProblemsCached().map((p) => p.w + '|' + p.id);
      // 公开接口只给名字和进度：没有 IP、UA、上传时间、上传次数、版本号
      return sendJson(res, 200, {
        ok: true,
        record: {
          name: rec ? rec.name : name,
          read: isAuthor ? allW : (rec ? rec.read : []),
          done: isAuthor ? allP : (rec ? rec.done : []),
        },
      });
    }

    const mOpen = p.match(/^\/s\/([0-9a-f]{12})$/);
    const mRaw = p.match(/^\/api\/raw\/([0-9a-f]{12})$/);
    if (req.method === 'GET' && (mOpen || mRaw)) {
      const uid = (mOpen || mRaw)[1];
      let b;
      try {
        b = fs.readFileSync(path.join(DATA_DIR, 'u_' + uid + '.html'));
      } catch (e) {
        return send(res, 404, 'text/plain; charset=utf-8', '还没有这个人的总结页');
      }
      const extra = mRaw
        ? { 'Content-Disposition': 'attachment; filename="kjm-' + uid + '.html"' }
        : {};
      return send(res, 200, 'text/html; charset=utf-8', b, extra);
    }

    /* ---------- 管理员 ---------- */

    if (req.method === 'GET' && p === '/admin') {
      return send(res, 200, 'text/html; charset=utf-8', pageAdmin());
    }

    if (req.method === 'POST' && p === '/api/admin/login') {
      const buf = await readBody(req);
      let j = {};
      try {
        j = JSON.parse(buf.toString('utf8') || '{}');
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      if (!safeEq(j.password || '', readAdminPass())) {
        return sendJson(res, 401, { ok: false, error: '密码不对' });
      }
      return sendJson(res, 200, { ok: true, token: newSession() });
    }

    // 作者在线修改管理员密码：需已登录 + 作者身份（镀金 IP 或作者名白名单）
    if (req.method === 'POST' && p === '/api/admin/password') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {};
      try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const ip = clientIp(req);
      const who = cleanName(j.name || j.author || '');
      if (!social.isGold(ip, who)) {
        return sendJson(res, 403, { ok: false, error: '只有作者可以修改管理员密码' });
      }
      const np = String(j.password || '').trim();
      if (np.length < 4) return sendJson(res, 400, { ok: false, error: '新密码至少 4 位' });
      if (!safeEq(j.old || '', readAdminPass())) {
        return sendJson(res, 400, { ok: false, error: '当前密码不对' });
      }
      if (!writeAdminPass(np)) return sendJson(res, 500, { ok: false, error: '保存失败' });
      return sendJson(res, 200, { ok: true });
    }

    // 数据备份：发布会重建沙箱并覆盖 data 目录，发布前导出、发布后灌回，保住自定义商品/币/好友等运行时数据。
    // 只认发布专用密钥，和管理员密码彻底隔离；普通访客、拿到管理员密码的人都访问不了。
    function needDeployKey(req, res) {
      if (!safeEq(String(req.headers['x-deploy-key'] || ''), DEPLOY_KEY)) {
        sendJson(res, 403, { ok: false, error: '无权访问' });
        return false;
      }
      return true;
    }
    if (req.method === 'GET' && p === '/api/deploy/export') {
      if (!needDeployKey(req, res)) return;
      const files = {};
      try {
        for (const fn of fs.readdirSync(DATA_DIR)) {
          if (!/\.json$/i.test(fn)) continue;
          if (fn === 'admin_secret.json') continue;   // 密码单独处理，不在快照里
          files[fn] = fs.readFileSync(path.join(DATA_DIR, fn), 'utf8');
        }
      } catch (e) {}
      // 聊天附件：data/files/ 里的二进制文件也纳入快照（base64），否则发布后文件全丢
      const binFiles = {};
      let binTotal = 0;
      try {
        const fdir = path.join(DATA_DIR, 'files');
        if (fs.existsSync(fdir)) {
          for (const fn of fs.readdirSync(fdir)) {
            if (!/^[A-Za-z0-9]{12,20}\.[A-Za-z0-9]{1,8}$/i.test(fn)) continue;
            const fbuf = fs.readFileSync(path.join(fdir, fn));
            binTotal += fbuf.length;
            if (binTotal > 20 * 1024 * 1024) break;   // 快照上限 20MB，防过大
            binFiles[fn] = fbuf.toString('base64');
          }
        }
      } catch (e) {}
      return sendJson(res, 200, { ok: true, files: files, binFiles: binFiles });
    }
    if (req.method === 'POST' && p === '/api/deploy/import') {
      if (!needDeployKey(req, res)) return;
      const buf = await readBody(req);
      let j = {}; try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const files = (j && j.files) || {};
      let n = 0;
      Object.keys(files).forEach(function (fn) {
        if (!/^[\w.-]+\.json$/i.test(fn)) return;      // 防目录穿越
        if (fn === 'admin_secret.json') return;
        if (typeof files[fn] !== 'string') return;
        try {
          try { JSON.parse(files[fn]); } catch (e) { return; } // 只接受合法 JSON
          const fp = path.join(DATA_DIR, fn), tmp = fp + '.tmp';
          fs.writeFileSync(tmp, files[fn], 'utf8');
          fs.renameSync(tmp, fp);
          n++;
        } catch (e) {}
      });
      // 恢复聊天附件 binFiles
      const binFiles = (j && j.binFiles) || {};
      let bn = 0;
      const fdir = path.join(DATA_DIR, 'files');
      Object.keys(binFiles).forEach(function (fn) {
        if (!/^[A-Za-z0-9]{12,20}\.[A-Za-z0-9]{1,8}$/i.test(fn)) return;  // 防目录穿越
        if (typeof binFiles[fn] !== 'string') return;
        try {
          const fbuf = Buffer.from(binFiles[fn], 'base64');
          if (!fbuf.length || fbuf.length > 2 * 1024 * 1024) return;
          if (!fs.existsSync(fdir)) fs.mkdirSync(fdir, { recursive: true });
          fs.writeFileSync(path.join(fdir, fn), fbuf);
          bn++;
        } catch (e) {}
      });
      return sendJson(res, 200, { ok: true, written: n, binWritten: bn });
    }

    // 管理员在公共聊天说话（高亮显示，不计聊天币）
    if (req.method === 'POST' && p === '/api/admin/chat/say') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {};
      try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const text = String(j.text || '')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 500);
      if (!text) return sendJson(res, 400, { ok: false, error: '消息是空的' });
      const all = loadChat();
      const id = all.length ? all[all.length - 1].id + 1 : 1;
      const msg = {
        id, name: '管理员', text, time: new Date().toISOString(),
        type: 'admin', mentions: social.mentionNames(text, '管理员'), highlight: true,
      };
      all.push(msg);
      saveChat(all);
      broadcastChat(msg);
      // 兜底：让所有在线客户端重新拉一遍公共聊天，防止 SSE 断开或轮询缓存导致漏看管理员消息
      for (const c of CHAT_SSE) sseSend(c.res, 'chatReload', { ok: true });
      return sendJson(res, 200, { ok: true, msg });
    }

    // IP 封禁列表
    if (req.method === 'GET' && p === '/api/admin/bans') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, { ok: true, list: Array.from(BANS) });
    }

    if (req.method === 'POST' && p === '/api/admin/ban') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {};
      try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const ip = String(j.ip || '').trim().slice(0, 100);
      if (!ip) return sendJson(res, 400, { ok: false, error: 'IP 不能为空' });
      if (ip === realIp(req) || ip === clientIp(req)) return sendJson(res, 400, { ok: false, error: '不能封禁自己' });
      BANS.add(ip);
      saveBans();
      return sendJson(res, 200, { ok: true, ip });
    }

    if (req.method === 'POST' && p === '/api/admin/unban') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {};
      try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const ip = String(j.ip || '').trim().slice(0, 100);
      if (!ip) return sendJson(res, 400, { ok: false, error: 'IP 不能为空' });
      BANS.delete(ip);
      saveBans();
      return sendJson(res, 200, { ok: true, ip });
    }

    // 管理员改学员小白币
    if (req.method === 'POST' && p === '/api/admin/coin') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {};
      try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const uid = String(j.uid || '').trim();
      const r = social.adminSetCoins(uid, j.coins);
      if (!r.ok) return sendJson(res, 400, r);
      // 同步进度记录里的币，避免下次上传被旧值覆盖
      try {
        const rec = readRecord(uid);
        if (rec) { rec.coins = r.coins; writeRecord(rec); }
      } catch (e) {}
      return sendJson(res, 200, r);
    }

    // 管理员：查看某学员已兑换（已拥有）的商品
    if (req.method === 'GET' && p === '/api/admin/owned') {
      if (!needAdmin(req, res)) return;
      const uid = String(url.searchParams.get('uid') || '').trim();
      const r = social.adminListOwned(uid);
      return sendJson(res, r.ok ? 200 : 400, r);
    }

    // 管理员：收回某学员已兑换的一件商品
    if (req.method === 'POST' && p === '/api/admin/owned/delete') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j = {};
      try { j = JSON.parse(buf.toString('utf8') || '{}'); } catch (e) {}
      const r = social.adminDelOwned(j.uid, j.item);
      return sendJson(res, r.ok ? 200 : 400, r);
    }

    // 管理员：自动审计有问题的学员记录（重复名 / 空壳 / 测试号），只读不改数据
    if (req.method === 'GET' && p === '/api/admin/audit') {
      if (!needAdmin(req, res)) return;
      const r = audit.scan(rebuildIndex());
      return sendJson(res, 200, {
        ok: true,
        total: r.list.length,
        problemCount: r.issues.length,
        issues: r.issues,
      });
    }

    if (req.method === 'GET' && p === '/api/admin/overview') {
      if (!needAdmin(req, res)) return;
      const list = [];
      let pushes = 0;
      let files = [];
      try {
        files = fs.readdirSync(DATA_DIR);
      } catch (e) {
        files = [];
      }
      for (const f of files) {
        const m = f.match(/^u_([0-9a-f]{12})\.json$/);
        if (!m) continue;
        const rec = readRecord(m[1]);
        if (!rec) continue;
        pushes += rec.pushes;
        list.push({
          uid: rec.uid,
          name: rec.name,
          read: rec.read.length,
          done: rec.done.length,
          ip: rec.ip,
          ua: rec.ua,
          time: rec.time,
          ver: rec.ver,
          pushes: rec.pushes,
          coins: rec.coins || 0,
          banned: BANS.has(rec.ip || ''),
          logs: rec.logs,
        });
      }
      const rankMap = {};
      publicBoard().forEach((it) => {
        rankMap[it.uid] = it.rank;
      });
      list.sort((a, b) => (a.time < b.time ? 1 : -1));
      list.forEach((it) => {
        it.rank = rankMap[it.uid] || 0;
      });
      return sendJson(res, 200, {
        ok: true,
        list,
        pushes,
        totalChapters: CONTENT.chapters.length,
        totalProblems: allProblemsCached().length,
      });
    }

    if (req.method === 'GET' && p === '/api/admin/content') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, {
        ok: true,
        chapters: CONTENT.chapters,
        problems: CONTENT.problems,
      });
    }

    if (req.method === 'GET' && p === '/api/admin/bank') {
      if (!needAdmin(req, res)) return;
      const base = {
        ok: true,
        source: BANK.source,
        sourceName: BANK.source ? SOURCE_NAMES[BANK.source] : '',
        pulledAt: BANK.pulledAt,
        total: BANK.list.length,
        assigned: Object.keys(ASSIGN).length,
        pull: PULL,
        sources: Object.keys(LUOGU_TYPES).map((k) => ({ key: k, name: SOURCE_NAMES[k] })),
      };
      if (url.searchParams.get('list') !== '1') return sendJson(res, 200, base);
      const off = Math.max(0, Math.floor(Number(url.searchParams.get('offset')) || 0));
      const lim = Math.max(1, Math.min(200, Math.floor(Number(url.searchParams.get('limit')) || 50)));
      const kw = String(url.searchParams.get('kw') || '').trim().toLowerCase();
      let rows = BANK.list;
      if (kw) {
        rows = rows.filter(
          (q) => q.id.toLowerCase().indexOf(kw) >= 0 || q.title.toLowerCase().indexOf(kw) >= 0
        );
      }
      base.items = rows.slice(off, off + lim).map((q) => ({
        id: q.id,
        title: q.title,
        dif: q.dif,
        w: ASSIGN[q.id] === undefined ? null : ASSIGN[q.id],
      }));
      base.filtered = rows.length;
      return sendJson(res, 200, base);
    }

    if (req.method === 'POST' && p === '/api/admin/bank') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j;
      try {
        j = JSON.parse(buf.toString('utf8') || '{}');
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      const act = String(j.action || '');

      if (act === 'pull') {
        const src = String(j.source || '');
        if (!LUOGU_TYPES[src]) return sendJson(res, 400, { ok: false, error: '来源不对' });
        if (PULL.running) return sendJson(res, 409, { ok: false, error: '已经在拉取了' });
        pullBank(src).catch(() => {});
        return sendJson(res, 200, { ok: true, started: true });
      }

      if (act === 'auto') {
        const per = Number(j.per);
        const n = autoAssign(per === 0 ? 99999 : per);
        rebuildAll();
        return sendJson(res, 200, { ok: true, assigned: n, total: Object.keys(ASSIGN).length });
      }

      if (act === 'set') {
        const id = String(j.id || '').trim().slice(0, 30);
        if (!id) return sendJson(res, 400, { ok: false, error: '题号不能为空' });
        if (!BANK.list.some((q) => q.id === id)) {
          return sendJson(res, 404, { ok: false, error: '题库里没有这道题' });
        }
        if (j.w === null || j.w === '') {
          delete ASSIGN[id];
        } else {
          const w = normW(j.w);
          if (w === null) return sendJson(res, 400, { ok: false, error: '章节号不对' });
          ASSIGN[id] = w;
        }
        saveAssign(ASSIGN);
        invalidateBankCache();
        rebuildAll();
        return sendJson(res, 200, {
          ok: true,
          id,
          w: ASSIGN[id] === undefined ? null : ASSIGN[id],
        });
      }

      if (act === 'clear') {
        BANK = { source: '', pulledAt: '', list: [] };
        ASSIGN = {};
        saveBank(BANK);
        saveAssign(ASSIGN);
        invalidateBankCache();
        rebuildAll();
        return sendJson(res, 200, { ok: true });
      }

      return sendJson(res, 400, { ok: false, error: 'action 只能是 pull/auto/set/clear' });
    }

    if (req.method === 'POST' && p === '/api/admin/chapter') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j;
      try {
        j = JSON.parse(buf.toString('utf8') || '{}');
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      const w = normW(j.w);
      if (w === null) return sendJson(res, 400, { ok: false, error: '章节号不对' });
      const act = String(j.action || '');
      const arr = (x) =>
        (Array.isArray(x) ? x : []).map((s) => String(s || '').trim()).filter((s) => s);

      if (act === 'delete') {
        const before = CONTENT.chapters.length;
        CONTENT.chapters = CONTENT.chapters.filter((c) => c.w !== w);
        CONTENT.problems = CONTENT.problems.filter((q) => q.w !== w);
        if (CONTENT.chapters.length === before) {
          return sendJson(res, 404, { ok: false, error: '没有这一章' });
        }
      } else if (act === 'add' || act === 'update') {
        const name = String(j.name || '').trim().slice(0, 80);
        if (!name) return sendJson(res, 400, { ok: false, error: '章节名不能为空' });
        const ch = { w, name, secs: arr(j.secs), keys: arr(j.keys), code: arr(j.code) };
        const idx = CONTENT.chapters.findIndex((c) => c.w === w);
        if (act === 'add' && idx >= 0) {
          return sendJson(res, 409, { ok: false, error: '这一章已经存在，用编辑' });
        }
        if (act === 'update' && idx < 0) {
          return sendJson(res, 404, { ok: false, error: '没有这一章' });
        }
        if (idx >= 0) CONTENT.chapters[idx] = ch;
        else CONTENT.chapters.push(ch);
        CONTENT.chapters.sort((a, b) => a.w - b.w);
      } else {
        return sendJson(res, 400, { ok: false, error: 'action 只能是 add/update/delete' });
      }

      saveContent(CONTENT);
      const n = rebuildAll();
      return sendJson(res, 200, { ok: true, rebuilt: n, chapters: CONTENT.chapters.length });
    }

    if (req.method === 'POST' && p === '/api/admin/problem') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j;
      try {
        j = JSON.parse(buf.toString('utf8') || '{}');
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      const w = normW(j.w);
      if (w === null) return sendJson(res, 400, { ok: false, error: '章节号不对' });
      const id = String(j.id || '').trim().slice(0, 30);
      if (!id) return sendJson(res, 400, { ok: false, error: '题号不能为空' });
      const act = String(j.action || '');

      if (act === 'delete') {
        const before = CONTENT.problems.length;
        CONTENT.problems = CONTENT.problems.filter((q) => !(q.w === w && q.id === id));
        if (CONTENT.problems.length === before) {
          return sendJson(res, 404, { ok: false, error: '没有这道题' });
        }
      } else if (act === 'add') {
        if (CONTENT.problems.some((q) => q.w === w && q.id === id)) {
          return sendJson(res, 409, { ok: false, error: '这道题已经存在' });
        }
        CONTENT.problems.push({
          w,
          id,
          title: String(j.title || '').slice(0, 80),
          dif: String(j.dif || '').slice(0, 20),
        });
      } else {
        return sendJson(res, 400, { ok: false, error: 'action 只能是 add/delete' });
      }

      saveContent(CONTENT);
      const n = rebuildAll();
      return sendJson(res, 200, { ok: true, rebuilt: n, problems: CONTENT.problems.length });
    }

    if (req.method === 'POST' && p === '/api/admin/student') {
      if (!needAdmin(req, res)) return;
      const buf = await readBody(req);
      let j;
      try {
        j = JSON.parse(buf.toString('utf8') || '{}');
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: '不是合法的 JSON' });
      }
      const uid = String(j.uid || '');
      if (!/^[0-9a-f]{12}$/.test(uid)) {
        return sendJson(res, 400, { ok: false, error: 'uid 不对' });
      }
      for (const ext of ['.json', '.html']) {
        try {
          fs.unlinkSync(path.join(DATA_DIR, 'u_' + uid + ext));
        } catch (e) {
          // 没有就算了
        }
      }
      writeIndex(readIndex().filter((x) => x.uid !== uid));
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && p === '/api/admin/rebuild') {
      if (!needAdmin(req, res)) return;
      return sendJson(res, 200, { ok: true, count: rebuildAll() });
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,X-Admin-Token',
      });
      return res.end();
    }

    return send(res, 404, 'text/plain; charset=utf-8', '404');
  } catch (e) {
    console.error('请求出错：', p, e.message);
    return sendJson(res, 500, { ok: false, error: e.message });
  }
});

// 启动时先把老记录迁到 IP 身份，再补齐作者真实进度
migrateRecordsToIp();
syncGoldAuthorProgress();
// 启动时自动审计一次，把有问题的学员记录打到日志里，管理员可查 /api/admin/audit
try {
  const ar = audit.scan(rebuildIndex());
  if (ar.issues.length) {
    console.warn('[自动审计] 发现 ' + ar.issues.length + ' 条问题记录：' +
      ar.issues.map((x) => x.name + '(' + x.problems.join('/') + ')').join('、'));
  } else console.log('[自动审计] 学员记录正常，无问题记录');
} catch (e) { console.warn('[自动审计] 扫描失败：' + e.message); }

server.listen(PORT, HOST, () => {
  console.log('kjm总结托管后端 ' + VERSION + ' 已启动 http://' + HOST + ':' + PORT);
});
