/*
 * kjm 社交模块：小白币 / 好友 / 私聊 / 商城 / 兑换码
 * 零依赖，自己读写 data 目录里的 json，兼容原进度文件 u_<uid>.json 的字段。
 * 身份沿用 uidOf(name)：昵称即账号，改昵称等于换人（和聊天一致）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');
const PM_FILE = path.join(DATA_DIR, 'pm.json');
const CODE_FILE = path.join(DATA_DIR, 'codes.json');
const OUTCODE_FILE = path.join(DATA_DIR, 'outcodes.json');
const GROUP_FILE = path.join(DATA_DIR, 'groups.json');
const IPNAME_FILE = path.join(DATA_DIR, 'ipname.json');
const NAMED_FILE = path.join(DATA_DIR, 'named.json');
const GOODS_FILE = path.join(DATA_DIR, 'shopgoods.json');
const GOODS_IMG_DIR = path.join(DATA_DIR, 'shopimg');
const VIP_FILE = path.join(DATA_DIR, 'vip.json');
const PRICE_FILE = path.join(DATA_DIR, 'prices.json');
fs.mkdirSync(GOODS_IMG_DIR, { recursive: true });
const PM_MAX = 1000;
const GROUP_MSG_MAX = 600;

fs.mkdirSync(DATA_DIR, { recursive: true });

function cleanName(s) {
  let n = String(s == null ? '' : s).trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 20);
  return n || '同学';
}
function uidOf(name) {
  return crypto.createHash('sha1').update('kjm|' + name, 'utf8').digest('hex').slice(0, 12);
}
// 按 IP 生成稳定 uid：同一个 IP 永远是同一个身份，改名不改 uid、数据不丢。
function uidOfIp(ip) {
  const s = String(ip || 'unknown');
  return crypto.createHash('sha1').update('kjm|ip|' + s, 'utf8').digest('hex').slice(0, 12);
}
// 用户身份只认 IP：名字只是显示名，反查到 IP 后一律用 IP uid。
// 客户端传来的名字只用于首次建档，之后服务端映射是权威。
function ipOfName(name) {
  const n = cleanName(name);
  const m = readIpName();
  const hits = Object.keys(m).filter(function (ip) { return cleanName(m[ip]) === n; });
  // 同名有多个身份时绝不反查到第一个，避免头像/私聊串到别人身上
  return hits.length === 1 ? hits[0] : '';
}
function uidOfName(name) {
  const ip = ipOfName(name);
  return ip ? uidOfIp(ip) : uidOf(name);
}

// IP/设备 -> 权威名字映射。身份由设备凭证或 IP 决定，名字只是显示名；
// 客户端传来的名字只在首次建档时采用，之后一律以这里的名字为准。
const RESERVED_NAMES = ['40kjm', '管理员', 'admin', '系统', '匿名'];
function readIpName() {
  try {
    const o = JSON.parse(fs.readFileSync(IPNAME_FILE, 'utf8'));
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}
function writeIpName(m) {
  const tmp = IPNAME_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(m, null, 1), 'utf8');
  fs.renameSync(tmp, IPNAME_FILE);
}
function ipName(ip, requested) {
  const m = readIpName();
  const key = String(ip || 'unknown');
  if (m[key]) return cleanName(m[key]);
  let nm = cleanName(requested) || '同学';
  // 防止任意新设备抢注作者/管理员名字，造成镀金、权限和头像串号
  if (RESERVED_NAMES.indexOf(nm) >= 0) {
    nm = '同学' + Math.floor(1000 + Math.random() * 9000);
  } else if (Object.keys(m).some(function (k) { return cleanName(m[k]) === nm; })) {
    // 重名也不允许静默合并，追加后缀保证每个身份的名字唯一
    nm = nm + Math.floor(100 + Math.random() * 900);
  }
  m[key] = nm.slice(0, 20);
  writeIpName(m);
  return m[key];
}
function setIpName(ip, name) {
  const m = readIpName();
  const key = String(ip || 'unknown');
  const nn = cleanName(name);
  // 改名同样不能撞到别人已占用的名字
  if (RESERVED_NAMES.indexOf(nn) < 0 &&
      Object.keys(m).some(function (k) { return k !== key && cleanName(m[k]) === nn; })) {
    return { ok: false, error: '这个名字已被占用，换一个' };
  }
  m[key] = nn;
  writeIpName(m);
  return { ok: true, name: nn };
}
// 该 IP 是否已完成首次命名（云端权威）：独立 named.json，不受 /api/user 自动建档影响
function readNamed() {
  try {
    const o = JSON.parse(fs.readFileSync(NAMED_FILE, 'utf8'));
    return (o && typeof o === 'object') ? o : {};
  } catch (e) { return {}; }
}
function writeNamed(o) {
  const tmp = NAMED_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1), 'utf8');
  fs.renameSync(tmp, NAMED_FILE);
}
function markNamed(ip) {
  const o = readNamed();
  o[String(ip || 'unknown')] = true;
  writeNamed(o);
}
function isNamed(ip) {
  const key = String(ip || 'unknown');
  const o = readNamed();
  return o[key] === true;
}
// 一次性迁移：模块加载时把 ipname 里已有的真实名字标记为已命名（仅老数据兼容）
(function migrateNamedOnce() {
  try {
    if (fs.existsSync(NAMED_FILE)) return;   // 已初始化过，不再迁移
    const o = {};
    const m = readIpName();
    Object.keys(m).forEach(function (ip) {
      const v = m[ip];
      if (v && v !== '同学' && v !== '匿名') o[ip] = true;
    });
    writeNamed(o);
  } catch (e) {}
})();
// 云端首次/再次设置昵称：写入 IP 映射，并把用户记录里的 name 一并更新
function cloudSetName(ip, oldName, newName) {
  const nn = cleanName(newName);
  if (!nn) return { ok: false, error: '名字不能为空' };
  // 先按旧名字取出档案，再改 IP 映射；身份始终是设备/IP uid，改名只改显示名
  const r = cleanName(oldName) ? readRec(oldName) : null;
  const sr = setIpName(ip, nn);
  if (sr && sr.ok === false) return sr;
  markNamed(ip);
  const uid = uidOfIp(ip);
  const target = readRec(nn) || r || blankRec(uid, nn);
  target.uid = uid;
  target.name = nn;
  target.ip = ip;
  writeRec(target);
  return { ok: true, name: nn };
}

function recPath(uid) { return path.join(DATA_DIR, 'u_' + uid + '.json'); }

// 好友码 = 加密后的 IP（SHA256 取 8 位），首次生成后写进记录固定下来。
// 同一出口 IP 的多个人会撞码，生成时自动混入昵称再 hash，保证唯一。
// 存下来之后即使换网络，码也不变。
function makeCode(ip, name, taken) {
  const base = String(ip || 'unknown');
  let c = crypto.createHash('sha256').update('kjm|ip|' + base).digest('hex').slice(0, 8).toUpperCase();
  if (taken && taken.has(c)) {
    c = crypto.createHash('sha256')
      .update('kjm|ip|' + base + '|' + name).digest('hex').slice(0, 8).toUpperCase();
  }
  return c;
}
function usedCodes() {
  const set = new Set();
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (!/^u_[0-9a-f]{12}\.json$/.test(f)) continue;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
      if (r && r.fcode) set.add(r.fcode);
    } catch (e) {}
  }
  return set;
}
function codeOf(uid) {
  try {
    const r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
    if (r && r.fcode) return r.fcode;
  } catch (e) {}
  return String(uid).slice(0, 8).toUpperCase();
}
function uidOfCode(code) {
  const c = String(code || '').trim().toUpperCase().replace(/[^0-9A-F]/g, '');
  if (c.length !== 8) return null;
  for (const f of fs.readdirSync(DATA_DIR)) {
    if (!/^u_[0-9a-f]{12}\.json$/.test(f)) continue;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
      if (r && r.fcode === c) return f.slice(2, 14);
    } catch (e) {}
  }
  return null;
}

/* ---------- 用户记录（在进度字段基础上扩展） ---------- */
function blankRec(uid, name) {
  const owned = CATALOG.filter((x) => x.price === 0).map((x) => x.id);
  return {
    uid, name,
    fcode: '',
    read: [], done: [],
    time: new Date().toISOString(),
    ver: '', pushes: 0, ip: '', ua: '', logs: [],
    coins: 0,
    renameCards: 1,
    friends: [],
    owned,
    equipped: {
      theme: 'theme_dark',
      bubble: 'bubble_blue',
      frame: 'frame_none',
      title: 'title_newbie',
      cardbg: 'card_default',
    },
    earned: { chapters: [], problems: [], chatDays: {} },
    guidePaid: {},
    guideSpent: 0,
    aiSpent: 0,
    levelPassed: {},
    levelExam: {},
    checkin: '',
  };
}

function readRec(name) {
  const uid = uidOfName(name);
  try {
    const r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
    if (!r || typeof r !== 'object') return null;
    const base = blankRec(uid, cleanName(r.name));
    const owned = Array.isArray(r.owned) ? r.owned.slice() : base.owned;
    for (const it of CATALOG) if (it.price === 0 && owned.indexOf(it.id) < 0) owned.push(it.id);
    const eq = Object.assign({}, base.equipped, r.equipped && typeof r.equipped === 'object' ? r.equipped : {});
    const earned = Object.assign({}, base.earned, r.earned && typeof r.earned === 'object' ? r.earned : {});
    if (!Array.isArray(earned.chapters)) earned.chapters = [];
    if (!Array.isArray(earned.problems)) earned.problems = [];
    if (!earned.chatDays || typeof earned.chatDays !== 'object') earned.chatDays = {};
    const guidePaid = r.guidePaid && typeof r.guidePaid === 'object' && !Array.isArray(r.guidePaid) ? r.guidePaid : {};
    return {
      uid,
      name: cleanName(r.name),
      fcode: String(r.fcode || ''),
      read: Array.isArray(r.read) ? r.read : [],
      done: Array.isArray(r.done) ? r.done : [],
      time: r.time || base.time,
      ver: String(r.ver || ''),
      pushes: Number(r.pushes) || 0,
      ip: String(r.ip || ''),
      ua: String(r.ua || ''),
      logs: Array.isArray(r.logs) ? r.logs.slice(-50) : [],
      coins: Math.max(0, Number(r.coins) || 0),
      renameCards: Math.max(0, Number(r.renameCards) || 0),
      friends: Array.isArray(r.friends) ? r.friends.filter((x) => typeof x === 'string') : [],
      owned,
      equipped: eq,
      earned,
      guidePaid,
      guideSpent: Math.max(0, Number(r.guideSpent) || 0),
      aiSpent: Math.max(0, Number(r.aiSpent) || 0),
      levelPassed: r.levelPassed && typeof r.levelPassed === 'object' && !Array.isArray(r.levelPassed) ? r.levelPassed : {},
      levelExam: r.levelExam && typeof r.levelExam === 'object' && !Array.isArray(r.levelExam) ? r.levelExam : {},
      checkin: String(r.checkin || ''),
    };
  } catch (e) {
    return null;
  }
}

function writeRec(rec) {
  const tmp = recPath(rec.uid) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 1), 'utf8');
  fs.renameSync(tmp, recPath(rec.uid));
}
function touch(name) { return readRec(name) || blankRec(uidOfName(name), cleanName(name)); }

// 首次拿到 IP 时确定好友码，之后固定不再变
function ensureCode(name, ip) {
  const r = touch(name);
  if (!r.fcode) {
    r.fcode = makeCode(ip, r.name, usedCodes());
    writeRec(r);
  }
  return r.fcode;
}

/* ---------- 商城目录 ---------- */
const CATALOG = [
  // 主题皮肤（css: 主色,辅色）
  { id: 'theme_dark',   type: 'theme',  name: '暗夜蓝',   price: 0,   css: '#5aa9ff,#7c6cff' },
  { id: 'theme_mint',   type: 'theme',  name: '薄荷绿',   price: 60,  css: '#3ecf8e,#2aa9a0' },
  { id: 'theme_sakura', type: 'theme',  name: '樱花粉',   price: 80,  css: '#ff8fb1,#ff6f91' },
  { id: 'theme_cyber',  type: 'theme',  name: '赛博紫',   price: 120, css: '#a06bff,#5aa9ff' },
  { id: 'theme_gold',   type: 'theme',  name: '土豪金',   price: 200, css: '#e0b341,#ff8c42' },
  { id: 'theme_forest', type: 'theme',  name: '森林绿',   price: 150, css: '#4caf50,#1b5e20' },
  { id: 'theme_ocean',  type: 'theme',  name: '深海蓝',   price: 180, css: '#2196f3,#0d47a1' },
  { id: 'theme_sunset', type: 'theme',  name: '落日橙',   price: 140, css: '#ff7043,#ffca28' },
  { id: 'theme_lavender',type: 'theme', name: '薰衣草紫', price: 100, css: '#b388ff,#7c4dff' },
  { id: 'theme_teal',   type: 'theme',  name: '青碧',     price: 110, css: '#26a69a,#00897b' },
  { id: 'theme_rose',   type: 'theme',  name: '玫瑰红',   price: 130, css: '#f06292,#c2185b' },
  { id: 'theme_sky',    type: 'theme',  name: '天青',     price: 90,  css: '#4fc3f7,#0288d1' },
  { id: 'theme_lemon',  type: 'theme',  name: '柠檬黄',   price: 100, css: '#ffd54f,#ffa726' },
  { id: 'theme_midnight',type:'theme',  name: '午夜蓝',   price: 160, css: '#5c6bc0,#283593' },
  { id: 'theme_coral',  type: 'theme',  name: '珊瑚橘',   price: 120, css: '#ff8a65,#e64a19' },
  { id: 'theme_ice',    type: 'theme',  name: '冰川蓝',   price: 140, css: '#80deea,#0097a7' },
  // 聊天气泡
  { id: 'bubble_blue',  type: 'bubble', name: '海蓝气泡', price: 0,   css: '#2f6fd0' },
  { id: 'bubble_mint',  type: 'bubble', name: '薄荷气泡', price: 35,  css: '#238b6a' },
  { id: 'bubble_pink',  type: 'bubble', name: '粉红气泡', price: 35,  css: '#c2477a' },
  { id: 'bubble_purple',type: 'bubble', name: '梦幻紫',   price: 45,  css: '#7b4fc9' },
  { id: 'bubble_orange',type: 'bubble', name: '活力橙',   price: 45,  css: '#d2691e' },
  { id: 'bubble_grass', type: 'bubble', name: '青草绿',   price: 40,  css: '#3f8f4a' },
  { id: 'bubble_red',   type: 'bubble', name: '热情红',   price: 50,  css: '#d32f2f' },
  { id: 'bubble_yellow',type: 'bubble', name: '柠檬黄',   price: 50,  css: '#f9a825' },
  { id: 'bubble_teal',  type: 'bubble', name: '青碧',     price: 55,  css: '#00897b' },
  { id: 'bubble_navy',  type: 'bubble', name: '深海军蓝', price: 60,  css: '#1e3a8a' },
  { id: 'bubble_rose',  type: 'bubble', name: '玫瑰粉',   price: 55,  css: '#ad1457' },
  { id: 'bubble_gray',  type: 'bubble', name: '高级灰',   price: 40,  css: '#546e7a' },
  // 头像框
  { id: 'frame_none',   type: 'frame',  name: '无边框',   price: 0,   css: 'none' },
  { id: 'frame_gold',   type: 'frame',  name: '金边头像', price: 60,  css: '#ffd166' },
  { id: 'frame_neon',   type: 'frame',  name: '霓虹头像框', price: 90, css: '#a06bff' },
  { id: 'frame_red',    type: 'frame',  name: '烈焰红框', price: 100, css: '#ff5252' },
  { id: 'frame_cyan',   type: 'frame',  name: '赛博青框', price: 110, css: '#18ffff' },
  { id: 'frame_rainbow',type: 'frame',  name: '彩虹框',   price: 160, css: 'linear-gradient(135deg,#ff5252,#ffd166,#3ecf8e,#5aa9ff,#a06bff)' },
  { id: 'frame_silver', type: 'frame',  name: '银霜框',   price: 70,  css: '#e8e8e8' },
  { id: 'frame_pink',   type: 'frame',  name: '樱粉框',   price: 75,  css: '#ff80ab' },
  { id: 'frame_green',  type: 'frame',  name: '青草框',   price: 80,  css: '#69f0ae' },
  { id: 'frame_blue',   type: 'frame',  name: '天蓝框',   price: 85,  css: '#40c4ff' },
  { id: 'frame_purple', type: 'frame',  name: '梦幻紫框', price: 95,  css: '#b388ff' },
  { id: 'frame_orange', type: 'frame',  name: '暖橙框',   price: 90,  css: '#ffab40' },
  // 称号
  { id: 'title_newbie', type: 'title',  name: '小学徒',   price: 0 },
  { id: 'title_coder',  type: 'title',  name: '代码能手', price: 50 },
  { id: 'title_master', type: 'title',  name: '算法大师', price: 150 },
  { id: 'title_hero',   type: 'title',  name: '学习达人', price: 80 },
  { id: 'title_king',   type: 'title',  name: '卷王之王', price: 300 },
  { id: 'title_star',   type: 'title',  name: '闪耀新星', price: 120 },
  { id: 'title_explorer',type: 'title', name: '探索者',   price: 60 },
  { id: 'title_builder', type: 'title', name: '代码工匠', price: 100 },
  { id: 'title_genius',  type: 'title', name: '天才少年', price: 180 },
  { id: 'title_ninja',   type: 'title', name: '代码忍者', price: 140 },
  { id: 'title_legend',  type: 'title', name: '传说大佬', price: 250 },
  { id: 'title_guardian',type: 'title', name: '守护者',   price: 110 },
  // 名片背景
  { id: 'card_default', type: 'cardbg', name: '深色名片', price: 0,   css: '#222837' },
  { id: 'card_star',    type: 'cardbg', name: '星空名片', price: 70,  css: 'linear-gradient(135deg,#1b2a4a,#0d1b2a)' },
  { id: 'card_sunset',  type: 'cardbg', name: '晚霞名片', price: 70,  css: 'linear-gradient(135deg,#4a2b3d,#2b1b3d)' },
  { id: 'card_mint',    type: 'cardbg', name: '清新名片', price: 90,  css: 'linear-gradient(135deg,#1b4a3a,#122a22)' },
  { id: 'card_gold',    type: 'cardbg', name: '尊贵名片', price: 180, css: 'linear-gradient(135deg,#4a3a1b,#2b2212)' },
  { id: 'card_cyber',   type: 'cardbg', name: '赛博名片', price: 130, css: 'linear-gradient(135deg,#2b1b4a,#1b1230)' },
  { id: 'card_forest',  type: 'cardbg', name: '森林名片', price: 100, css: 'linear-gradient(135deg,#1b4a2a,#12301c)' },
  { id: 'card_sky',     type: 'cardbg', name: '晴空名片', price: 100, css: 'linear-gradient(135deg,#1b3a5c,#0d2036)' },
  { id: 'card_rose',    type: 'cardbg', name: '蔷薇名片', price: 120, css: 'linear-gradient(135deg,#5c1b3a,#301026)' },
  { id: 'card_lavender',type: 'cardbg', name: '紫雾名片', price: 130, css: 'linear-gradient(135deg,#3d2a5c,#1d1230)' },
  { id: 'card_rainbow', type: 'cardbg', name: '幻彩名片', price: 220, css: 'linear-gradient(135deg,#ff5252,#ffd166,#3ecf8e,#5aa9ff,#a06bff)' },
  // 功能道具：改名卡（购买后增加改名次数，不进入装扮 owned）
  { id: 'item_rename',  type: 'item',   name: '改名卡',   price: 20,  desc: '改名一次，不扣小白币' },
];

/* ---------- 管理员上传的自定义图片商品 ---------- */
function readCustomGoods() {
  try {
    const a = JSON.parse(fs.readFileSync(GOODS_FILE, 'utf8'));
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}
function writeCustomGoods(a) {
  const tmp = GOODS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a, null, 1), 'utf8');
  fs.renameSync(tmp, GOODS_FILE);
}
function allCatalog() {
  return CATALOG.concat(readCustomGoods());
}

/* ---------- 小白币规则：按难度发奖 / 按难度高价扣题解 ---------- */
const RULE = { chapter: 10, problem: 5, checkin: 20, chat: 1, chatDailyMax: 20 };

// 难度 1..7。关键：看题解的代价远高于做完一题的奖励（约 8~10 倍），
// 只有真正把题做出来、把章学完才能把花掉的币赚回来，杜绝「光看题解不做题」。
const DIF_TABLE = {
  1: { name: '入门', reward: 12, guide: 90 },
  2: { name: '普及-', reward: 18, guide: 140 },
  3: { name: '普及/提高-', reward: 28, guide: 220 },
  4: { name: '普及+/提高', reward: 42, guide: 320 },
  5: { name: '提高+/省选-', reward: 65, guide: 480 },
  6: { name: '省选/NOI-', reward: 95, guide: 700 },
  7: { name: 'NOI/NOI+/CTSC', reward: 140, guide: 1000 }
};
const STR_DIF = [
  [/noi\/noi\+|ctsc|noi\+/i, 7],
  [/省选.*noi|noi.*省选/i, 6],
  [/提高\+|省选/i, 5],
  [/普及\+\/提高|提高\+\//i, 4],
  [/普及\/提高|提高-/i, 3],
  [/普及-/i, 2],
  [/入门/i, 1]
];
function difLevel(d) {
  if (typeof d === 'number' && isFinite(d)) return Math.max(1, Math.min(7, Math.round(d)));
  const s = String(d == null ? '' : d).trim();
  if (/^[0-8]$/.test(s)) return Math.max(1, Math.min(7, Number(s)));
  for (const [re, lv] of STR_DIF) if (re.test(s)) return lv;
  return 2; // 未定级按普及-处理
}
function difInfo(d) { return DIF_TABLE[difLevel(d)] || DIF_TABLE[2]; }
function round5(n) { return Math.max(5, Math.round(n / 5) * 5); }
// 三级阶梯引导：方向 35% / 关键步骤 35% / 完整引导 50%，越往后越贵
const GUIDE_STEP_RATIO = { 1: 0.35, 2: 0.35, 3: 0.5 };
function guideCost(level, dif) {
  const lv = Math.max(1, Math.min(3, Math.round(Number(level) || 1)));
  return round5(difInfo(dif).guide * GUIDE_STEP_RATIO[lv]);
}
function guideRule(dif) {
  const info = difInfo(dif);
  const costs = [guideCost(1, dif), guideCost(2, dif), guideCost(3, dif)];
  return {
    level: difLevel(dif), name: info.name, reward: info.reward,
    baseGuide: info.guide, totalGuide: costs[0] + costs[1] + costs[2],
    costs,
    ratios: [GUIDE_STEP_RATIO[1], GUIDE_STEP_RATIO[2], GUIDE_STEP_RATIO[3]]
  };
}
function rewardFor(kind, dif, chapterW) {
  let d = dif;
  if (kind === 'chapter' && (d == null || d === '')) {
    const w = Number(chapterW) || 0;
    d = w <= 12 ? 1 : w <= 26 ? 2 : w <= 36 ? 3 : w <= 46 ? 4 : 5;
  }
  return difInfo(d).reward;
}
function guideState(name, key) {
  const r = touch(name);
  return {
    coins: r.coins,
    guideSpent: r.guideSpent || 0,
    paidLevel: Math.max(0, Number(r.guidePaid && r.guidePaid[String(key || '')]) || 0)
  };
}
// 解锁一级引导：服务端按题目难度算价并扣币，同一题同一级只扣一次，重复查看免费
function unlockGuide(name, key, level, dif) {
  const k = String(key || '').slice(0, 80);
  if (!k) return { ok: false, error: '缺少题目标识' };
  const lv = Math.max(1, Math.min(3, Math.round(Number(level) || 1)));
  const r = touch(name);
  if (!r.guidePaid || typeof r.guidePaid !== 'object') r.guidePaid = {};
  const paidLevel = Math.max(0, Number(r.guidePaid[k]) || 0);
  if (paidLevel >= lv) return { ok: true, paid: false, cost: 0, coins: r.coins, paidLevel };
  const cost = guideCost(lv, dif);
  if (r.coins < cost) {
    return {
      ok: false, need: cost, coins: r.coins, paidLevel,
      error: '小白币不够：本级题解需要 ' + cost + ' 币，你只有 ' + r.coins +
        ' 币。做完题目/章节按难度加币，或每日签到领取；别光看题解。'
    };
  }
  r.coins -= cost;
  r.guidePaid[k] = lv;
  r.guideSpent = (Number(r.guideSpent) || 0) + cost;
  writeRec(r);
  return { ok: true, paid: true, cost, coins: r.coins, paidLevel: lv, spent: r.guideSpent };
}

function today() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* ---------- AI 出题：出题按等级扣币，做对发 3 倍奖励 ---------- */
// 出题价 = 同难度正常题奖励 ×2；做对奖 = 同难度正常题奖励 ×3
// 例：1级 出题-25 / 做对+36；4级 -85 / +126；8级 -280 / +420
function aiGenCost(level) { return round5(difInfo(level).reward * 2); }
function aiReward(dif) { return difInfo(dif).reward * 3; }
function chargeCoins(name, cost, kind) {
  const c = Math.max(0, Math.round(Number(cost) || 0));
  if (!c) return { ok: true, cost: 0, coins: touch(name).coins };
  const r = touch(name);
  if (r.coins < c) {
    return {
      ok: false, need: c, coins: r.coins,
      error: '小白币不够：本次需要 ' + c + ' 币，你只有 ' + r.coins +
        ' 币。做完题目/学完章按难度加币，或每日签到领取。'
    };
  }
  r.coins -= c;
  if (kind === 'ai_gen') r.aiSpent = (Number(r.aiSpent) || 0) + c;
  else r.guideSpent = (Number(r.guideSpent) || 0) + c;
  writeRec(r);
  return { ok: true, cost: c, coins: r.coins, spent: kind === 'ai_gen' ? r.aiSpent : r.guideSpent };
}
function refundCoins(name, cost, kind) {
  const c = Math.max(0, Math.round(Number(cost) || 0));
  if (!c) return 0;
  const r = touch(name);
  r.coins += c;
  if (kind === 'ai_gen') r.aiSpent = Math.max(0, (Number(r.aiSpent) || 0) - c);
  writeRec(r);
  return r.coins;
}

// progress 上传后调用：addRead/addDone 是本次新增的具体章/题（已由主服务校验过）
// difMap: { chapters: { w: dif }, problems: { pid: dif } }，由主服务按题库/真题难度提供
// aiSet: Set，标记哪些 pid 属于 AI 题（做对发 3 倍奖励）
function earnProgress(name, addedRead, addedDone, difMap, aiSet) {
  const r = touch(name);
  const cmap = difMap && difMap.chapters ? difMap.chapters : {};
  const pmap = difMap && difMap.problems ? difMap.problems : {};
  let gain = 0;
  for (const w of addedRead) {
    if (r.earned.chapters.indexOf(w) < 0) {
      r.earned.chapters.push(w);
      gain += rewardFor('chapter', cmap[w], w);
    }
  }
  for (const pid of addedDone) {
    if (r.earned.problems.indexOf(pid) < 0) {
      r.earned.problems.push(pid);
      gain += (aiSet && aiSet.has(pid)) ? aiReward(pmap[pid]) : rewardFor('problem', pmap[pid]);
    }
  }
  if (gain) { r.coins += gain; writeRec(r); }
  return gain;
}

/* ---------- GESP 等级闯关（借鉴登神长阶：8 级 + 章节进度 + 等级考核） ----------
 * 独立落盘 level_state.json：progress 的 writeRecord 只写 u_*.json，
 * 若把考核卷塞进用户档案会被 progress 覆盖丢失。 */
const LEVEL_BONUS = { 1: 30, 2: 40, 3: 60, 4: 80, 5: 110, 6: 140, 7: 180, 8: 240 };
const LEVEL_FILE = path.join(DATA_DIR, 'level_state.json');
function levelBonus(lv) { return LEVEL_BONUS[Math.max(1, Math.min(8, Math.round(Number(lv) || 1)))] || 30; }
function readLevelState() {
  try { const d = JSON.parse(fs.readFileSync(LEVEL_FILE, 'utf8')); return d && typeof d === 'object' ? d : {}; }
  catch (e) { return {}; }
}
function writeLevelState(d) {
  const tmp = LEVEL_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1), 'utf8');
  fs.renameSync(tmp, LEVEL_FILE);
}
function levelRec(name, create) {
  const d = readLevelState(), k = uidOfName(name);
  if (!d[k] && create) { d[k] = { passed: {}, exam: {} }; writeLevelState(d); }
  return d[k] || { passed: {}, exam: {} };
}
function levelPassedOf(name) {
  const r = levelRec(name, false);
  return r.passed && typeof r.passed === 'object' ? r.passed : {};
}
// 同一级固定一套 3 题考核卷，完成前不换题；通过后清除
function levelExamStart(name, lv, pids) {
  const d = readLevelState(), k = uidOfName(name);
  const rec = d[k] || (d[k] = { passed: {}, exam: {} });
  if (!rec.exam || typeof rec.exam !== 'object') rec.exam = {};
  const lk = String(lv);
  if (!Array.isArray(rec.exam[lk]) || !rec.exam[lk].length) {
    rec.exam[lk] = (pids || []).slice(0, 3);
    writeLevelState(d);
  }
  return rec.exam[lk].slice();
}
function levelExamOf(name, lv) {
  const r = levelRec(name, false);
  const list = r.exam && r.exam[String(lv)];
  return Array.isArray(list) ? list.slice() : [];
}
function levelExamSubmit(name, lv, reward) {
  const d = readLevelState(), k = uidOfName(name);
  const rec = d[k] || (d[k] = { passed: {}, exam: {} });
  if (!rec.passed || typeof rec.passed !== 'object') rec.passed = {};
  const lk = String(lv);
  const first = !rec.passed[lk];
  const gain = first ? Math.max(0, Number(reward) || 0) : 0;
  rec.passed[lk] = true;
  if (rec.exam) delete rec.exam[lk];
  writeLevelState(d);
  const r = touch(name);
  if (gain) { r.coins += gain; writeRec(r); }
  return { ok: true, passed: true, gain, coins: r.coins };
}

// 每天首次打开 +20
function dailyCheckin(name) {
  const r = touch(name);
  const t = today();
  if (r.checkin === t) return { gain: 0, checked: true };
  const vipBonus = vipInfo(name).active ? readPrices().vipDailyBonus : 0;
  const gain = RULE.checkin + vipBonus;
  r.checkin = t;
  r.coins += gain;
  writeRec(r);
  return { gain: gain, checked: false, vipBonus: vipBonus };
}

// 聊天发言 +1，每天上限 20
function earnChat(name) {
  const r = touch(name);
  const t = today();
  const n = Number(r.earned.chatDays[t]) || 0;
  if (n >= RULE.chatDailyMax) return 0;
  r.earned.chatDays[t] = n + 1;
  r.coins += RULE.chat;
  writeRec(r);
  return RULE.chat;
}

/* ---------- 资料 ---------- */
// 把当前装备项连同样式详情一起返回，客户端无需先拉商城目录即可应用装扮
function equippedLookOf(equipped) {
  const look = {};
  const allItems = allCatalog();
  for (const key of Object.keys(equipped || {})) {
    const iid = equipped[key];
    if (!iid) continue;
    const it = allItems.filter((x) => x.id === iid)[0];
    if (!it) continue;
    const detail = { id: it.id, type: it.type, name: it.name, css: it.css || '', img: it.img || '' };
    // 两套 key 都给：按装备类型（theme/bubble/...）和按商品 id（theme_gold/...）。
    // 客户端 applyLook 按商品 id 查，缺了就只能退回商城目录，时序一乱皮肤就不生效。
    look[key] = detail;
    look[it.id] = detail;
  }
  return look;
}
function profile(name, ip) {
  syncGoldOwned(name, ip);
  const code = ensureCode(name, ip);
  const r = touch(name);
  let owned = r.owned.slice();
  if (isGold(ip, name)) for (const it of CATALOG.concat(readCustomGoods())) if (owned.indexOf(it.id) < 0) owned.push(it.id);
  const equippedLook = equippedLookOf(r.equipped);
  return {
    ok: true,
    name: r.name,
    // 换网络/IP 后 named.json 里没有新 IP 记录；只要已有真实昵称就算已命名，避免反复弹命名框
    named: isNamed(ip) || (!!name && name !== '同学' && name !== '匿名'),
    code,
      coins: r.coins,
      renameCards: r.renameCards,
      friends: r.friends.length,
    owned: owned,
    equipped: r.equipped,
    equippedLook: equippedLook,
    gold: isGold(ip, name),
    vip: vipInfo(name),
    prices: readPrices(),
    read: r.read.length,
    done: r.done.length,
    rule: RULE,
  };
}

/* ---------- 好友 ---------- */
function allUsers() {
  const out = [];
  for (const f of fs.readdirSync(DATA_DIR)) {
    const m = f.match(/^u_([0-9a-f]{12})\.json$/);
    if (!m) continue;
    try {
      const r = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
      if (r && r.name) out.push({ uid: m[1], name: cleanName(r.name), coins: Number(r.coins) || 0,
        read: (r.read || []).length, done: (r.done || []).length,
        equipped: r.equipped || {}, code: codeOf(m[1]) });
    } catch (e) {}
  }
  return out;
}

function addFriend(name, keyword) {
  const me = touch(name);
  const kw = String(keyword || '').trim();
  if (!kw) return { ok: false, error: '请输入好友码或昵称' };
  let target = uidOfCode(kw);
  if (!target) {
    const hits = allUsers().filter((u) => u.name === kw || u.name.indexOf(kw) >= 0 && kw.length >= 1);
    if (hits.length === 1) target = hits[0].uid;
    else if (hits.length > 1) return { ok: false, error: '找到多个人，请用好友码精确添加', hits };
  }
  if (!target) return { ok: false, error: '没找到这个人' };
  if (target === me.uid) return { ok: false, error: '不能加自己' };
  if (me.friends.indexOf(target) >= 0) return { ok: false, error: '已经是好友了' };
  me.friends.push(target);
  writeRec(me);
  const other = readRec(allUsers().filter((u) => u.uid === target)[0]?.name || '');
  return { ok: true, code: codeOf(target), name: other ? other.name : kw };
}

function friendList(name) {
  const me = touch(name);
  const users = allUsers();
  const list = [];
  for (const uid of me.friends) {
    const u = users.filter((x) => x.uid === uid)[0];
    if (u) list.push(u);
  }
  return { ok: true, list };
}

function removeFriend(name, code) {
  const me = touch(name);
  const uid = uidOfCode(code);
  if (!uid) return { ok: false, error: '好友码不对' };
  const i = me.friends.indexOf(uid);
  if (i < 0) return { ok: false, error: '不是你的好友' };
  me.friends.splice(i, 1);
  writeRec(me);
  return { ok: true };
}

function searchUsers(kw) {
  const k = String(kw || '').trim();
  if (!k) return { ok: true, list: [] };
  const c = uidOfCode(k);
  let list;
  if (c) list = allUsers().filter((u) => u.uid === c);
  else list = allUsers().filter((u) => u.name.indexOf(k) >= 0).slice(0, 20);
  return { ok: true, list };
}

/* ---------- 私聊 ---------- */
function readPm() {
  try {
    const a = JSON.parse(fs.readFileSync(PM_FILE, 'utf8'));
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}
function writePm(a) {
  const tmp = PM_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a.slice(-PM_MAX)), 'utf8');
  fs.renameSync(tmp, PM_FILE);
}
function pmKey(a, b) { return [a, b].sort().join('|'); }

function sendPm(fromName, toCode, text) {
  const from = touch(fromName);
  const toUid = uidOfCode(toCode);
  if (!toUid) return { ok: false, error: '好友码不对' };
  if (toUid === from.uid) return { ok: false, error: '不能给自己发消息' };
  if (from.friends.indexOf(toUid) < 0) return { ok: false, error: '先加为好友才能私聊' };
  const t = String(text || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 500);
  if (!t) return { ok: false, error: '消息是空的' };
  const a = readPm();
  const msg = {
    id: a.length ? a[a.length - 1].id + 1 : 1,
    key: pmKey(from.uid, toUid),
    from: from.uid, fromName: from.name,
    to: toUid, text: t, time: new Date().toISOString(),
  };
  a.push(msg);
  writePm(a);
  return { ok: true, msg };
}

function listPm(name, otherCode, since) {
  const me = touch(name);
  const other = otherCode ? uidOfCode(otherCode) : null;
  if (otherCode && !other) return { ok: false, error: '好友码不对' };
  let a = readPm();
  if (other) a = a.filter((m) => m.key === pmKey(me.uid, other));
  else a = a.filter((m) => m.from === me.uid || m.to === me.uid).slice(-80);
  const s = Number(since) || 0;
  if (s) a = a.filter((m) => m.id > s);
  // 只回给客户端需要的字段，带个 mine 标记方便渲染
  const mine = me.uid;
  return { ok: true, msgs: a.map((m) => ({ id: m.id, fromName: m.fromName, text: m.text,
    time: m.time, mine: m.from === mine })), last: a.length ? a[a.length - 1].id : 0 };
}

// 私聊里和自己有关的未读（给红点用）：按每个会话最后一条是不是自己发的判断，轻量不做已读回执
function pmInbox(name) {
  const me = touch(name);
  const a = readPm().filter((m) => m.from === me.uid || m.to === me.uid);
  const seen = {};
  const out = [];
  for (const m of a) {
    const other = m.from === me.uid ? m.to : m.from;
    if (!seen[other]) {
      seen[other] = true;
      out.push({ code: codeOf(other), name: m.from === me.uid ? '' : m.fromName,
        last: m.text, time: m.time, unread: m.to === me.uid ? 1 : 0 });
    }
  }
  out.reverse();
  return { ok: true, list: out };
}

/* ---------- 转账 ---------- */
function transfer(fromName, toCode, amount) {
  const from = touch(fromName);
  const toUid = uidOfCode(toCode);
  if (!toUid) return { ok: false, error: '好友码不对' };
  if (toUid === from.uid) return { ok: false, error: '不能转给自己' };
  if (from.friends.indexOf(toUid) < 0) return { ok: false, error: '先加为好友才能转账' };
  const n = Math.floor(Number(amount));
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: '金额不对' };
  if (from.coins < n) return { ok: false, error: '小白币不够' };
  const targetName = allUsers().filter((u) => u.uid === toUid)[0]?.name;
  const to = targetName ? touch(targetName) : null;
  if (!to) return { ok: false, error: '找不到对方' };
  from.coins -= n;
  to.coins += n;
  writeRec(from); writeRec(to);
  return { ok: true, coins: from.coins, to: to.name, amount: n };
}

/* ---------- 虚拟币红包（小白币，不涉及真钱） ---------- */
const RP_FILE = path.join(DATA_DIR, 'redpackets.json');
const RP_TTL = 7 * 24 * 3600 * 1000;
function readRps() { try { return JSON.parse(fs.readFileSync(RP_FILE, 'utf8')) || {}; } catch (e) { return {}; } }
function writeRps(a) { const tmp = RP_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(a), 'utf8'); fs.renameSync(tmp, RP_FILE); }
function readRecByUid(uid) {
  try {
    const r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
    return r && typeof r === 'object' ? r : null;
  } catch (e) { return null; }
}
// 过期红包把未领完的币原路退回发包者；幂等，refunded 标记后绝不重复退
function refundOne(rp, rps) {
  if (!rp || rp.refunded || (Date.now() - rp.time) <= RP_TTL) return false;
  const used = (rp.taken || []).reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const left = Math.max(0, Number(rp.total) - used);
  if (left > 0) {
    const from = readRecByUid(rp.from);
    if (from) { from.coins = (Number(from.coins) || 0) + left; writeRec(from); }
  }
  rp.refunded = true;
  rp.refundAmount = left;
  rp.refundTime = Date.now();
  writeRps(rps);
  return true;
}
// 扫一遍所有过期红包；在消息/状态/领取接口调用，保证无人点击也能自动退款
function rpSweep() {
  const rps = readRps();
  let changed = false;
  for (const id of Object.keys(rps)) if (refundOne(rps[id], rps)) changed = true;
  return changed;
}
// 定时兜底扫描（10 分钟一次；沙箱休眠时也会在任意接口访问时补扫）
setInterval(function () { try { rpSweep(); } catch (e) {} }, 10 * 60 * 1000).unref();

// scope: 'public' 公共聊天 | 群 id。发红包=按 uid 扣币，抢红包=按 uid 得币，防重复、过期自动退还
function rpSend(name, scope, total, count, wish) {
  rpSweep();
  const me = touch(name);
  const n = Math.floor(Number(total));
  const c = Math.floor(Number(count));
  if (!Number.isFinite(n) || n < 1) return { ok: false, error: '金额不对' };
  if (!Number.isFinite(c) || c < 1 || c > 20) return { ok: false, error: '份数要在 1~20 之间' };
  if (n < c) return { ok: false, error: '每份至少 1 币' };
  if (me.coins < n) return { ok: false, error: '小白币不够，还差 ' + (n - me.coins) + ' 币' };
  // 拼手气：每份至少 1，随机分配
  const parts = [];
  let left = n;
  for (let i = 0; i < c - 1; i++) {
    const maxGive = Math.max(1, left - (c - 1 - i));
    const give = 1 + Math.floor(Math.random() * maxGive);
    parts.push(give); left -= give;
  }
  parts.push(left);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const rps = readRps();
  rps[id] = {
    id, from: me.uid, fromName: me.name, scope: String(scope || 'public'),
    total: n, count: c, parts, taken: [], wish: String(wish || '恭喜发财').slice(0, 40),
    time: Date.now(),
  };
  me.coins -= n; writeRec(me); writeRps(rps);
  const rp = { id, total: n, count: c, scope: String(scope || 'public'), from: me.uid, fromName: me.name, wish: rps[id].wish };
  return { ok: true, rp };
}

function rpStatus(id, name) {
  rpSweep();
  const rps = readRps(); const rp = rps[id];
  if (!rp) return { ok: false, error: '红包不存在' };
  const me = name ? touch(name) : null;
  const myUid = me ? me.uid : '';
  return {
    ok: true,
    rp: { id: rp.id, fromName: rp.fromName, total: rp.total, count: rp.count, wish: rp.wish,
      taken: rp.taken.length, mine: rp.taken.map((t) => t.uid),
      got: myUid ? (rp.taken.filter((t) => t.uid === myUid).reduce((a, b) => a + b.amount, 0)) : 0,
      expired: !!rp.refunded || (Date.now() - rp.time) > RP_TTL,
      refunded: !!rp.refunded, refundAmount: rp.refundAmount || 0 },
  };
}

function rpGrab(id, name) {
  rpSweep();
  const rps = readRps(); const rp = rps[id];
  if (!rp) return { ok: false, error: '红包不存在' };
  const me = touch(name);
  if (rp.from === me.uid) return { ok: false, error: '不能抢自己发的红包' };
  if (rp.taken.some((t) => t.uid === me.uid)) return { ok: false, error: '已经领过了' };
  if (rp.refunded || (Date.now() - rp.time) > RP_TTL) {
    return { ok: false, error: '红包已过期，剩余 ' + (rp.refundAmount || 0) + ' 币已退回发包者' };
  }
  if (rp.taken.length >= rp.count) return { ok: false, error: '红包已抢完' };
  const amount = rp.parts[rp.taken.length];
  rp.taken.push({ uid: me.uid, name: me.name, amount, time: Date.now() });
  me.coins += amount; writeRec(me); writeRps(rps);
  return { ok: true, amount, coins: me.coins, left: rp.count - rp.taken.length };
}

/* ---------- 商城 ---------- */
// 作者（镀金 IP）的「全购买」必须真正写进记录，不能只在接口返回时临时补全，
// 否则界面显示已拥有、换装或重启后又变回去。
function syncGoldOwned(name, ip) {
  if (!isGold(ip, name)) return false;
  const r = touch(name);
  const ids = allCatalog().map((x) => x.id);
  let changed = false;
  for (const id of ids) {
    if (r.owned.indexOf(id) < 0) { r.owned.push(id); changed = true; }
  }
  if (changed) writeRec(r);
  return changed;
}
function shopList(name, ip) {
  syncGoldOwned(name, ip);
  const r = touch(name);
  const cat = allCatalog().map((x) => x.id === "item_rename" ? Object.assign({}, x, { price: readPrices().rename }) : x);
  let owned = r.owned.slice();
  if (isGold(ip, name)) {
    for (const it of cat) if (owned.indexOf(it.id) < 0) owned.push(it.id);
  }
  return { ok: true, catalog: cat, coins: r.coins, owned: owned, equipped: r.equipped, gold: isGold(ip, name) };
}
function buy(name, itemId) {
  const r = touch(name);
  const item = allCatalog().filter((x) => x.id === itemId)[0];
  if (!item) return { ok: false, error: '没有这个商品' };
  if (r.owned.indexOf(itemId) >= 0) return { ok: false, error: '已经拥有了' };
  const pay = (itemId === "item_rename") ? readPrices().rename : item.price;
  if (r.coins < pay) return { ok: false, error: '小白币不够，还差 ' + (pay - r.coins) };
  r.coins -= pay;
  if (item.type === "item" && itemId === "item_rename") {
    r.renameCards = (Number(r.renameCards) || 0) + 1;
  } else {
    r.owned.push(itemId);
  }
  writeRec(r);
  return { ok: true, coins: r.coins, item: itemId, renameCards: r.renameCards };
}
function equip(name, itemId, ip) {
  const r = touch(name);
  const item = allCatalog().filter((x) => x.id === itemId)[0];
  if (!item) return { ok: false, error: '没有这个商品' };
  // 作者（镀金 IP）在商城显示全部装扮为「已拥有」，这里必须同样放开并真正写进记录，
  // 否则列表显示已拥有、点装备却报「还没拥有」。
  if (isGold(ip, name)) {
    if (r.owned.indexOf(itemId) < 0) r.owned.push(itemId);
  } else if (r.owned.indexOf(itemId) < 0) {
    return { ok: false, error: '还没拥有，先买' };
  }
  r.equipped[item.type] = itemId;
  writeRec(r);
  return { ok: true, equipped: r.equipped, equippedLook: equippedLookOf(r.equipped) };
}

/* ---------- 特权身份：名字镀金 + 自动拥有全部装扮（认 IP 或 dev:设备凭证） ---------- */
const DEFAULT_GOLD_IPS = [];
function readGoldIps() { return readVipFile().goldIps; }
function adminSetGoldIps(list) {
  const o = readVipFile();
  o.goldIps = Array.isArray(list) ? list.map((x) => String(x).trim()).filter((x) => x) : [];
  writeVipFile(o);
  return { ok: true, goldIps: o.goldIps };
}
function isGoldIp(ip) {
  const list = readGoldIps().map((x) => String(x).trim());
  return list.indexOf(String(ip || '')) >= 0;
}
// 作者名白名单：默认关闭，特权统一由 vip.json 的 goldIps / authorIdents（如 dev:<token>）认定
const DEFAULT_AUTHOR_NAMES = [];
function readAuthorNames() {
  try {
    const o = JSON.parse(fs.readFileSync(VIP_FILE, 'utf8'));
    return Array.isArray(o.authorNames) ? o.authorNames.map((x) => String(x).trim()).filter(Boolean) : DEFAULT_AUTHOR_NAMES.slice();
  } catch (e) { return DEFAULT_AUTHOR_NAMES.slice(); }
}
// 作者身份白名单（设备 ident / 账号 ident）：换网络、换出口 IP 后仍保留镀金与全部装扮
function readAuthorIdents() {
  try {
    const o = JSON.parse(fs.readFileSync(VIP_FILE, 'utf8'));
    return Array.isArray(o.authorIdents) ? o.authorIdents.map((x) => String(x).trim()).filter(Boolean) : [];
  } catch (e) { return []; }
}
function isAuthorIdent(ident) {
  const s = String(ident || '').trim();
  if (!s) return false;
  return readAuthorIdents().indexOf(s) >= 0;
}
function adminAddAuthorIdent(ident) {
  const s = String(ident || '').trim();
  if (!/^[0-9A-Za-z:._-]{1,60}$/.test(s)) return { ok: false, error: '身份格式不对' };
  const o = readVipFile();
  const list = Array.isArray(o.authorIdents) ? o.authorIdents : [];
  if (list.indexOf(s) < 0) list.push(s);
  o.authorIdents = list;
  writeVipFile(o);
  return { ok: true, authorIdents: list };
}
function isAuthorName(name) {
  const n = cleanName(name);
  return !!n && readAuthorNames().indexOf(n) >= 0;
}
function isGold(ip, name) {
  if (isGoldIp(ip) || isAuthorIdent(ip)) return true;
  return isAuthorName(name);
}

/* ---------- 价格配置（管理员后台可改） ---------- */
function readPrices() {
  const def = { rename: 20, vipDailyBonus: 30,
    vip: {
      vip_7d: { days: 7, price: 300, name: 'VIP 会员 · 7天' },
      vip_15d: { days: 15, price: 500, name: 'VIP 会员 · 15天' },
      vip_30d: { days: 30, price: 800, name: 'VIP 会员 · 30天' },
    },
  };
  try {
    const o = JSON.parse(fs.readFileSync(PRICE_FILE, 'utf8'));
    return {
      rename: Math.max(0, Number(o.rename) || 0),
      vipDailyBonus: Math.max(0, Number(o.vipDailyBonus) || 0),
      vip: (o.vip && typeof o.vip === "object") ? o.vip : def.vip,
    };
  } catch (e) { return def; }
}
function writePrices(p) {
  const tmp = PRICE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(p, null, 1), 'utf8');
  fs.renameSync(tmp, PRICE_FILE);
}
function adminSetPrices(p) {
  const cur = readPrices();
  if (p && typeof p.rename !== "undefined") cur.rename = Math.max(0, Math.floor(Number(p.rename) || 0));
  if (p && typeof p.vipDailyBonus !== "undefined") cur.vipDailyBonus = Math.max(0, Math.floor(Number(p.vipDailyBonus) || 0));
  if (p && p.vip && typeof p.vip === "object") {
    for (const k of Object.keys(cur.vip)) {
      if (!p.vip[k]) continue;
      cur.vip[k].price = Math.max(0, Math.floor(Number(p.vip[k].price) || 0));
    }
  }
  writePrices(cur);
  return { ok: true, prices: cur };
}
function getPrices() { return { ok: true, prices: readPrices() }; }

/* ---------- 时长 VIP ---------- */
function readVipFile() {
  try {
    const o = JSON.parse(fs.readFileSync(VIP_FILE, 'utf8'));
    return { goldIps: Array.isArray(o.goldIps) ? o.goldIps : DEFAULT_GOLD_IPS.slice(),
             vipUsers: (o.vipUsers && typeof o.vipUsers === 'object') ? o.vipUsers : {},
             authorIdents: Array.isArray(o.authorIdents) ? o.authorIdents : [],
             authorNames: Array.isArray(o.authorNames) ? o.authorNames : DEFAULT_AUTHOR_NAMES.slice() };
  } catch (e) { return { goldIps: DEFAULT_GOLD_IPS.slice(), vipUsers: {}, authorIdents: [], authorNames: DEFAULT_AUTHOR_NAMES.slice() }; }
}
function writeVipFile(o) {
  const tmp = VIP_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1), 'utf8');
  fs.renameSync(tmp, VIP_FILE);
}
function vipInfo(name) {
  const o = readVipFile();
  const until = Number(o.vipUsers[name] || 0);
  const now = Date.now();
  return { active: until > now, until: until, daysLeft: until > now ? Math.ceil((until - now) / 86400000) : 0 };
}
function buyVip(name, planId) {
  const prices = readPrices();
  const plan = prices.vip[planId];
  if (!plan) return { ok: false, error: "没有这个会员套餐" };
  const r = touch(name);
  const price = Math.max(0, Number(plan.price) || 0);
  if (r.coins < price) return { ok: false, error: "小白币不够，还差 " + (price - r.coins) };
  r.coins -= price;
  writeRec(r);
  const o = readVipFile();
  const cur = Number(o.vipUsers[name] || 0);
  const base = cur > Date.now() ? cur : Date.now();
  const until = base + Math.max(1, Number(plan.days) || 0) * 86400000;
  o.vipUsers[name] = until;
  writeVipFile(o);
  return { ok: true, coins: r.coins, until: until, daysLeft: Math.ceil((until - Date.now()) / 86400000) };
}

/* ---------- 管理员自定义商品（图片装扮） ---------- */
const GOOD_TYPES = { bg: '背景', frame: '头像框', cardbg: '名片背景' };
function adminAddGoods(j) {
  const type = String((j && j.type) || '');
  const name = cleanName((j && j.name) || '').slice(0, 20);
  const price = Math.max(0, Math.min(100000, Number((j && j.price) || 0) || 0));
  const dataUrl = String((j && j.img) || '');
  const m = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!GOOD_TYPES[type]) return { ok: false, error: '装扮类型只能是背景/头像框/名片背景' };
  if (!m) return { ok: false, error: '图片格式不对，请上传 png/jpg/gif/webp' };
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3 * 1024 * 1024) return { ok: false, error: '图片太大，请压缩到 3MB 以内' };
  const list = readCustomGoods();
  const id = 'g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const file = id + '.' + ext;
  fs.writeFileSync(path.join(GOODS_IMG_DIR, file), buf);
  list.push({ id, type, name, price, img: '/shopimg/' + file, custom: true });
  writeCustomGoods(list);
  return { ok: true, item: list[list.length - 1] };
}
function adminListGoods() { return { ok: true, list: readCustomGoods() }; }
function adminDelGoods(id) {
  const list = readCustomGoods();
  const item = list.filter((x) => x.id === id)[0];
  if (!item) return { ok: false, error: '没有这个商品' };
  writeCustomGoods(list.filter((x) => x.id !== id));
  try { fs.unlinkSync(path.join(GOODS_IMG_DIR, path.basename(item.img))); } catch (e) {}
  return { ok: true };
}

/* ---------- 兑换码（管理员在网站后台设置） ---------- */
function readCodes() {
  try {
    const a = JSON.parse(fs.readFileSync(CODE_FILE, 'utf8'));
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}
function writeCodes(a) {
  const tmp = CODE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a, null, 1), 'utf8');
  fs.renameSync(tmp, CODE_FILE);
}
function genCode() {
  const s = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 8; i++) c += s[crypto.randomInt(s.length)];
  return c;
}
function adminAddCode(payload) {
  const a = readCodes();
  const code = String(payload.code || genCode()).trim().toUpperCase().slice(0, 16);
  if (a.some((x) => x.code === code)) return { ok: false, error: '这个码已存在' };
  const coins = Math.max(0, Math.min(10000, Math.floor(Number(payload.coins) || 0)));
  const item = CATALOG.some((x) => x.id === payload.item) ? payload.item : '';
  if (!coins && !item) return { ok: false, error: '得设置币数或装扮' };
  const rec = { code, coins, item, usedBy: '', created: new Date().toISOString() };
  a.push(rec);
  writeCodes(a);
  return { ok: true, code };
}
function adminListCodes() { return { ok: true, list: readCodes() }; }
function adminDelCode(code) {
  const a = readCodes().filter((x) => x.code !== String(code || '').toUpperCase());
  writeCodes(a);
  return { ok: true };
}
function redeem(name, code) {
  const r = touch(name);
  const c = String(code || '').trim().toUpperCase();
  const a = readCodes();
  const hit = a.filter((x) => x.code === c && !x.usedBy)[0];
  if (!hit) return { ok: false, error: '兑换码不存在或已被用过' };
  hit.usedBy = r.name;
  writeCodes(a);
  let gained = 0;
  if (hit.coins) { r.coins += hit.coins; gained = hit.coins; }
  if (hit.item && r.owned.indexOf(hit.item) < 0) r.owned.push(hit.item);
  writeRec(r);
  return { ok: true, coins: gained, item: hit.item, coinsNow: r.coins };
}

/* ---------- 向外兑换码：学员花小白币换管理员录入的「外部作品码」 ---------- */
// 和上面的「向内兑换码」相反：这里码是管理员从别的作品拿来的，学员用自己的币换走，拿到码文本去别的作品用。
function readOutCodes() {
  try {
    const a = JSON.parse(fs.readFileSync(OUTCODE_FILE, 'utf8'));
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}
function writeOutCodes(a) {
  const tmp = OUTCODE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a, null, 1), 'utf8');
  fs.renameSync(tmp, OUTCODE_FILE);
}
function genOutId() { return crypto.randomBytes(4).toString('hex'); }

// 管理员录入：支持一次粘贴多个码（换行 / 逗号 / 空格分隔），统一标题和价格
function adminAddOutCodes(payload) {
  const title = cleanName(payload && payload.title).slice(0, 30);
  const price = Math.max(0, Math.min(10000000, Math.floor(Number(payload && payload.price) || 0)));
  const raw = String((payload && (payload.codes || payload.code)) || '');
  const codes = raw.split(/[\r\n,，\s]+/).map(function (x) { return x.trim().toUpperCase(); })
    .filter(function (x) { return x && x.length <= 40; }).slice(0, 200);
  if (!codes.length) return { ok: false, error: '请填写至少一个兑换码' };

  const a = readOutCodes();
  const seen = {};
  a.forEach(function (x) { seen[x.code] = 1; });
  let added = 0;
  for (const code of codes) {
    if (seen[code]) continue;
    seen[code] = 1;
    a.push({ id: genOutId(), title: title, code: code, price: price, usedBy: '', created: new Date().toISOString() });
    added++;
  }
  writeOutCodes(a);
  return { ok: true, added: added, total: codes.length };
}
function adminListOutCodes() { return { ok: true, list: readOutCodes() }; }
function adminDelOutCode(id) {
  const a = readOutCodes().filter(function (x) { return x.id !== String(id || ''); });
  writeOutCodes(a);
  return { ok: true };
}
// 学员看到的列表：没被自己换走的码不暴露码文本，防止白嫖
function listOutCodes(name) {
  const r = touch(name);
  const list = readOutCodes().map(function (x) {
    const mine = x.usedBy === r.name;
    return {
      id: x.id, title: x.title, price: x.price,
      taken: !!x.usedBy, mine: mine,
      code: mine ? x.code : '',
      created: x.created,
    };
  });
  return { ok: true, list: list, coins: r.coins };
}
function exchangeOutCode(name, id) {
  const r = touch(name);
  const a = readOutCodes();
  const hit = a.filter(function (x) { return x.id === String(id || ''); })[0];
  if (!hit) return { ok: false, error: '没有这个兑换码' };
  if (hit.usedBy) return { ok: false, error: '这个码已经被换走了' };
  if (r.coins < hit.price) return { ok: false, error: '小白币不够，还差 ' + (hit.price - r.coins) + ' 币' };
  r.coins -= hit.price;
  hit.usedBy = r.name;
  writeOutCodes(a);
  writeRec(r);
  return { ok: true, code: hit.code, title: hit.title, coinsNow: r.coins };
}

/* ---------- 群聊 ---------- */
// 群模型：{ id, name, owner, admins:[uid], members:[uid], msgs:[...] }
// 权限：所有人都能建群、拉人；只有群主/管理员能发公告、踢人、任命管理员。
function readGroups() {
  try {
    const a = JSON.parse(fs.readFileSync(GROUP_FILE, 'utf8'));
    return Array.isArray(a) ? a : [];
  } catch (e) { return []; }
}
function writeGroups(a) {
  const tmp = GROUP_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(a, null, 1), 'utf8');
  fs.renameSync(tmp, GROUP_FILE);
}
function genGroupId() {
  return 'g' + crypto.randomBytes(5).toString('hex');
}
function uidToName(uid) {
  if (uid === 'admin') return '管理员';
  const r = readRec(uid);
  return r ? cleanName(r.name) : String(uid).slice(0, 6);
}
function findGroup(a, gid) { return a.filter((g) => g.id === String(gid || ''))[0] || null; }
function isAdmin(g, uid) {
  return g.owner === uid || (g.admins || []).indexOf(uid) >= 0;
}
function groupBrief(g, meUid) {
  const msgs = g.msgs || [];
  const last = msgs.length ? msgs[msgs.length - 1] : null;
  return {
    id: g.id, name: g.name,
    members: (g.members || []).length,
    mine: (g.members || []).indexOf(meUid) >= 0,
    role: g.owner === meUid ? 'owner' : (isAdmin(g, meUid) ? 'admin' : 'member'),
    last: last ? (last.text || (last.file ? '[文件] ' + last.file.name : '')) : '', lastTime: last ? last.time : '',
    lastFrom: last ? last.fromName : '', lastType: last ? (last.type || 'chat') : '',
    created: g.created,
    avatar: g.avatar ? ('https://your-domain.example.com/avatar/' + g.avatar) : '',
  };
}
function groupCreate(name, title) {
  const me = touch(name);
  const nm = cleanName(title).slice(0, 24) || (me.name + '的群');
  const a = readGroups();
  const g = {
    id: genGroupId(), name: nm, owner: me.uid,
    admins: [], members: [me.uid], msgs: [], created: new Date().toISOString(),
  };
  a.push(g);
  writeGroups(a);
  return { ok: true, group: groupBrief(g, me.uid) };
}
// 设置群头像：仅群主/管理员；存 data/avatars/group_<gid>.<ext>
function groupSetAvatar(name, gid, filename) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if ((g.members || []).indexOf(me.uid) < 0) return { ok: false, error: '你还不是这个群的成员' };
  if (g.owner !== me.uid && !(g.admins || []).indexOf(me.uid) >= 0) return { ok: false, error: '只有群主或管理员能设置群头像' };
  if (!/^group_[A-Za-z0-9_-]{4,32}\.(png|jpg|gif|webp)$/.test(filename)) return { ok: false, error: '头像文件名不合法' };
  g.avatar = filename;
  writeGroups(a);
  return { ok: true, avatar: 'https://your-domain.example.com/avatar/' + filename };
}
function groupList(name) {
  const me = touch(name);
  const list = readGroups().filter((g) => (g.members || []).indexOf(me.uid) >= 0)
    .map((g) => groupBrief(g, me.uid));
  return { ok: true, list };
}
// 群详情：成员带昵称/好友码/角色，方便管理面板渲染
function groupInfo(name, gid) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if ((g.members || []).indexOf(me.uid) < 0) return { ok: false, error: '你还不是这个群的成员' };
  const members = (g.members || []).map((uid) => ({
    uid: uid, name: uidToName(uid), code: codeOf(uid),
    role: g.owner === uid ? 'owner' : (isAdmin(g, uid) ? 'admin' : 'member'),
  }));
  return {
    ok: true,
    group: groupBrief(g, me.uid),
    members: members,
    me: { uid: me.uid, role: g.owner === me.uid ? 'owner' : (isAdmin(g, me.uid) ? 'admin' : 'member') },
  };
}
// 拉人进群：任何成员都能拉（建群人之外也能拉）
function groupInvite(name, gid, code) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if ((g.members || []).indexOf(me.uid) < 0) return { ok: false, error: '你还不是这个群的成员' };
  const uid = uidOfCode(code);
  if (!uid) return { ok: false, error: '好友码不对' };
  if ((g.members || []).indexOf(uid) >= 0) return { ok: false, error: '这个人已经在群里了' };
  g.members.push(uid);
  g.msgs.push({ id: (g.msgs[g.msgs.length - 1] || {}).id + 1 || 1,
    from: me.uid, fromName: me.name, text: uidToName(uid) + ' 加入了群聊',
    type: 'sys', time: new Date().toISOString() });
  g.msgs = g.msgs.slice(-GROUP_MSG_MAX);
  writeGroups(a);
  return { ok: true, name: uidToName(uid) };
}
// 踢人：仅群主/管理员，且不能踢群主和自己以外的管理员（保护）
function groupKick(name, gid, code) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if (!isAdmin(g, me.uid)) return { ok: false, error: '只有群管理员才能踢人' };
  const uid = uidOfCode(code);
  if (!uid) return { ok: false, error: '好友码不对' };
  if (uid === g.owner) return { ok: false, error: '不能踢群主' };
  if (uid === me.uid) return { ok: false, error: '不能踢自己' };
  if (isAdmin(g, uid) && g.owner !== me.uid) return { ok: false, error: '只有群主能踢管理员' };
  const i = (g.members || []).indexOf(uid);
  if (i < 0) return { ok: false, error: '这个人不在群里' };
  g.members.splice(i, 1);
  const ai = (g.admins || []).indexOf(uid);
  if (ai >= 0) g.admins.splice(ai, 1);
  const nm = uidToName(uid);
  g.msgs.push({ id: (g.msgs[g.msgs.length - 1] || {}).id + 1 || 1,
    from: me.uid, fromName: me.name, text: nm + ' 被移出了群聊',
    type: 'sys', time: new Date().toISOString() });
  g.msgs = g.msgs.slice(-GROUP_MSG_MAX);
  writeGroups(a);
  return { ok: true, name: nm };
}
// 任命/撤销管理员：仅群主；群主始终是自己
function groupSetAdmin(name, gid, code, on) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if (g.owner !== me.uid) return { ok: false, error: '只有群主能设置管理员' };
  const uid = uidOfCode(code);
  if (!uid) return { ok: false, error: '好友码不对' };
  if (uid === g.owner) return { ok: false, error: '群主本来就是管理员' };
  if ((g.members || []).indexOf(uid) < 0) return { ok: false, error: '这个人不在群里' };
  g.admins = g.admins || [];
  const i = g.admins.indexOf(uid);
  if (on) { if (i < 0) g.admins.push(uid); }
  else if (i >= 0) g.admins.splice(i, 1);
  writeGroups(a);
  return { ok: true, name: uidToName(uid), admin: !!on };
}
// 撤回消息：仅本人、发出后 2 分钟内。recall 后 type=recalled，text 清空
function canRecall(fromUid, fromName, time, me) {
  if (fromUid && fromUid !== me.uid) return false;
  if (!fromUid && fromName !== me.name) return false;
  return (Date.now() - new Date(time).getTime()) <= 2 * 60 * 1000;
}
function groupRecall(name, gid, id) {
  const me = touch(name); const a = readGroups(); const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  const m = (g.msgs || []).filter((x) => String(x.id) === String(id))[0];
  if (!m) return { ok: false, error: '消息不存在' };
  if (!canRecall(m.from, m.fromName, m.time, me)) return { ok: false, error: '只能撤回自己 2 分钟内的消息' };
  m.type = 'recalled'; m.text = ''; delete m.file; delete m.rp;
  writeGroups(a);
  return { ok: true, id: m.id };
}

function groupSend(name, gid, text, isNotice, file, rp) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if ((g.members || []).indexOf(me.uid) < 0) return { ok: false, error: '你还不是这个群的成员' };
  const t = String(text || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 500);
  if (!t && !file && !rp) return { ok: false, error: '消息是空的' };
  let type = 'chat';
  if (isNotice) {
    if (!isAdmin(g, me.uid)) return { ok: false, error: '只有群管理员才能发公告' };
    type = 'notice';
  }
  g.msgs = g.msgs || [];
  const msg = {
    id: (g.msgs[g.msgs.length - 1] || {}).id + 1 || 1,
    from: me.uid, fromName: me.name, text: t, type: type, time: new Date().toISOString(),
  };
  if (file && typeof file === 'object') msg.file = file;
  if (rp && typeof rp === 'object') { msg.type = 'redpacket'; msg.rp = rp; msg.text = ''; }
  g.msgs.push(msg);
  g.msgs = g.msgs.slice(-GROUP_MSG_MAX);
  writeGroups(a);
  return { ok: true, msg: msg };
}
function groupMessages(name, gid, since) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if ((g.members || []).indexOf(me.uid) < 0) return { ok: false, error: '你还不是这个群的成员' };
  const s = Number(since) || 0;
  const msgs = (g.msgs || []).filter((m) => !s || m.id > s).map((m) => {
    const out = {
      id: m.id, name: m.fromName, text: m.text, type: m.type || 'chat',
      time: m.time, mine: m.from === me.uid,
    };
    if (m.file) out.file = m.file;
    if (m.rp) out.rp = m.rp;
    return out;
  });
  return { ok: true, msgs: msgs, last: (g.msgs[g.msgs.length - 1] || {}).id || 0 };
}
function groupLeave(name, gid) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if (g.owner === me.uid) return { ok: false, error: '群主不能退群，可以先解散' };
  const i = (g.members || []).indexOf(me.uid);
  if (i < 0) return { ok: false, error: '你不在这个群里' };
  g.members.splice(i, 1);
  const ai = (g.admins || []).indexOf(me.uid);
  if (ai >= 0) g.admins.splice(ai, 1);
  writeGroups(a);
  return { ok: true };
}
function groupDissolve(name, gid) {
  const me = touch(name);
  const a = readGroups();
  const g = findGroup(a, gid);
  if (!g) return { ok: false, error: '没有这个群' };
  if (g.owner !== me.uid) return { ok: false, error: '只有群主能解散群' };
  writeGroups(a.filter((x) => x.id !== g.id));
  return { ok: true };
}

/* ---------- @ 提及 ---------- */
// 从文本里找出 @ 到的人。支持全名和唯一前缀，避免 @ 一半就误伤。
function mentionNames(text, excludeName) {
  const names = ['管理员'].concat(allUsers().map((u) => u.name));
  const hits = [];
  const re = /@([^\s@#，。！？,.!?、；;：:]{1,20})/g;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const kw = m[1];
    let cand = names.filter((n) => n === kw && n !== excludeName);
    if (!cand.length) cand = names.filter((n) => n.indexOf(kw) === 0 && n !== excludeName);
    if (cand.length === 1 && hits.indexOf(cand[0]) < 0) hits.push(cand[0]);
  }
  return hits;
}

/* ---------- 改名（花小白币，完整迁移身份） ---------- */
// 身份是 sha1(昵称)，改名 = 换 uid。这里把所有对旧 uid 的引用迁移到新 uid。
function rename(oldName, newName) {
  const oldNameC = cleanName(oldName);
  const newNameC = cleanName(newName);
  if (!newNameC || newNameC === oldNameC) return { ok: false, error: '请输入不同的新名字' };
  const r = readRec(oldNameC);
  if (!r || !r.name) return { ok: false, error: '还没有你的资料' };
  const ip = ipOfName(oldNameC) || String(r.ip || '');
  if (!ip) return { ok: false, error: '没有找到你的 IP 身份' };
  const occupied = ipOfName(newNameC);
  if (occupied && occupied !== ip) return { ok: false, error: '这个名字已经有人用了' };
  if ((Number(r.renameCards) || 0) < 1) return { ok: false, error: "没有改名卡了，请先到商城买一张改名卡" };

  // 身份是 IP uid，改名只改显示名和 IP→名字映射，记录文件不用换
  const uid = uidOfIp(ip);
  const nr = Object.assign({}, r);
  nr.uid = uid;
  nr.ip = ip;
  nr.name = newNameC;
  nr.renameCards = (Number(r.renameCards) || 0) - 1;
  nr.time = new Date().toISOString();
  writeRec(nr);
  setIpName(ip, newNameC);

  // 私聊 / 群聊里的显示名同步更新（uid 不变）
  try {
    const pm = JSON.parse(fs.readFileSync(PM_FILE, 'utf8'));
    if (Array.isArray(pm)) {
      pm.forEach((m) => { if (m.from === uid || m.fromName === oldNameC) m.fromName = newNameC; });
      writePm(pm);
    }
  } catch (e) {}
  try {
    const gs = readGroups();
    gs.forEach((g) => {
      if (!Array.isArray(g.msgs)) return;
      g.msgs.forEach((m) => { if (m.from === uid || m.fromName === oldNameC) m.fromName = newNameC; });
    });
    writeGroups(gs);
  } catch (e) {}

  return { ok: true, name: newNameC, uid, coins: nr.coins, renameCards: nr.renameCards };
}

/* ---------- 管理员改小白币 ---------- *//* ---------- 管理员改小白币 ---------- */
function adminSetCoins(uid, coins) {
  if (!/^[0-9a-f]{12}$/.test(String(uid || ''))) return { ok: false, error: 'uid 不对' };
  const n = Math.floor(Number(coins));
  if (!Number.isFinite(n) || n < 0 || n > 100000000) return { ok: false, error: '小白币数量不对' };
  try {
    const r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
    if (!r || typeof r !== 'object') return { ok: false, error: '没有这个学员' };
    r.coins = n;
    writeRec(r);
    return { ok: true, uid, name: cleanName(r.name), coins: n };
  } catch (e) {
    return { ok: false, error: '没有这个学员' };
  }
}

/* ---------- 管理员：查看 / 收回学员已兑换（已拥有）的商品 ---------- */
// 返回学员拥有的商品明细，带商品名、类型、是否正在装备
function adminListOwned(uid) {
  if (!/^[0-9a-f]{12}$/.test(String(uid || ''))) return { ok: false, error: 'uid 不对' };
  let r;
  try {
    r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
  } catch (e) { return { ok: false, error: '没有这个学员' }; }
  if (!r || typeof r !== 'object') return { ok: false, error: '没有这个学员' };
  const cat = allCatalog();
  const byId = {};
  cat.forEach((x) => { byId[x.id] = x; });
  const owned = Array.isArray(r.owned) ? r.owned.slice() : [];
  const equipped = r.equipped && typeof r.equipped === 'object' ? r.equipped : {};
  const items = owned.map((id) => {
    const it = byId[id] || {};
    let using = false;
    for (const k of Object.keys(equipped)) if (equipped[k] === id) using = true;
    return {
      id,
      name: it.name || id,
      type: it.type || '',
      price: typeof it.price === 'number' ? it.price : 0,
      using,
      free: (typeof it.price === 'number' && it.price === 0),
    };
  });
  return { ok: true, uid, name: cleanName(r.name), coins: Number(r.coins) || 0, items };
}

// 收回一件已拥有的商品：从 owned 移除；若正装备该件，回退到同类型的免费默认款
function adminDelOwned(uid, itemId) {
  if (!/^[0-9a-f]{12}$/.test(String(uid || ''))) return { ok: false, error: 'uid 不对' };
  const id = String(itemId || '');
  if (!id) return { ok: false, error: '商品不对' };
  let r;
  try {
    r = JSON.parse(fs.readFileSync(recPath(uid), 'utf8'));
  } catch (e) { return { ok: false, error: '没有这个学员' }; }
  if (!r || typeof r !== 'object') return { ok: false, error: '没有这个学员' };
  const owned = Array.isArray(r.owned) ? r.owned.slice() : [];
  if (owned.indexOf(id) < 0) return { ok: false, error: '该学员没有这件商品' };
  const it = allCatalog().filter((x) => x.id === id)[0];
  if (it && it.price === 0) return { ok: false, error: '免费默认商品不能收回' };
  r.owned = owned.filter((x) => x !== id);
  // 装备中的同款回退到默认，避免 equipped 指向已删除的商品
  const defaults = { theme: 'theme_dark', bubble: 'bubble_blue', frame: 'frame_none', title: 'title_newbie', cardbg: 'card_default' };
  if (r.equipped && typeof r.equipped === 'object') {
    for (const k of Object.keys(r.equipped)) {
      if (r.equipped[k] === id && defaults[k]) r.equipped[k] = defaults[k];
    }
  }
  writeRec(r);
  return { ok: true, uid, item: id, name: cleanName(r.name) };
}

module.exports = {
  CATALOG, RULE, DIF_TABLE, difLevel, difInfo, guideCost, guideRule, guideState, unlockGuide,
  aiGenCost, aiReward, chargeCoins, refundCoins,
  levelBonus, levelPassedOf, levelExamStart, levelExamOf, levelExamSubmit,
  cleanName, uidOf, uidOfIp, ipName, setIpName, isNamed, cloudSetName, codeOf, ensureCode,
  earnProgress, dailyCheckin, earnChat, touch,
  profile, addFriend, friendList, removeFriend, searchUsers,
  sendPm, listPm, pmInbox, transfer,
  shopList, buy, equip, syncGoldOwned, allCatalog, adminAddGoods, adminListGoods, adminDelGoods, isGoldIp, readGoldIps,
  ipOfName, uidOfIp, uidOfName, isGold, isAuthorIdent, isAuthorName, readAuthorIdents, adminAddAuthorIdent, groupSetAvatar,
  readPrices, writePrices, getPrices, adminSetPrices, vipInfo, buyVip, adminSetGoldIps,
  adminAddCode, adminListCodes, adminDelCode, redeem,
  adminAddOutCodes, adminListOutCodes, adminDelOutCode, listOutCodes, exchangeOutCode,
  mentionNames, adminSetCoins, adminListOwned, adminDelOwned,
  groupCreate, groupList, groupInfo, groupInvite, groupKick, groupSetAdmin,
  groupSend, groupMessages, groupLeave, groupDissolve,
  rpSend, rpStatus, rpGrab, rpSweep, groupRecall,
  rename,
};
