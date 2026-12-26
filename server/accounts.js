/*
 * kjm 账号系统：用户名 + 密码注册/登录，解决换电脑同步进度/小白币/装扮的问题。
 * 身份键固定为 acct:<小写用户名>，与设备凭证解耦；同一账号在任何设备上都解析到同一个 uid。
 * 密码用 PBKDF2-SHA256 + 随机盐存储，绝不落明文。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');
const ACC_FILE = path.join(DATA_DIR, 'accounts.json');
const IPNAME_FILE = path.join(DATA_DIR, 'ipname.json');
const NAMED_FILE = path.join(DATA_DIR, 'named.json');
const VIP_FILE = path.join(DATA_DIR, 'vip.json');
const EXAM_PROG_FILE = path.join(DATA_DIR, 'exam_custom_progress.json');
const RESERVED = ['40kjm', '管理员', 'admin', '系统', '匿名'];

function readJson(p, def) {
  try {
    const o = JSON.parse(fs.readFileSync(p, 'utf8'));
    return o && typeof o === 'object' ? o : def;
  } catch (e) { return def; }
}
function writeJson(p, o) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(o, null, 1), 'utf8');
  fs.renameSync(tmp, p);
}
function normUser(s) {
  return String(s == null ? '' : s).trim().replace(/\s+/g, '').slice(0, 20);
}
function validUser(u) {
  return /^[\u4e00-\u9fa5A-Za-z0-9_]{2,20}$/.test(u);
}
function accKey(u) { return normUser(u).toLowerCase(); }
function identOf(u) { return 'acct:' + accKey(u); }
function uidOfIdent(ident) {
  return crypto.createHash('sha1').update('kjm|ip|' + String(ident || 'unknown'), 'utf8').digest('hex').slice(0, 12);
}
function hashPass(pass, salt) {
  return crypto.pbkdf2Sync(String(pass), String(salt), 100000, 32, 'sha256').toString('hex');
}
function readAccs() { return readJson(ACC_FILE, {}); }
function writeAccs(o) { writeJson(ACC_FILE, o); }

function register(user, pass, allowReserved) {
  const u = normUser(user);
  const p = String(pass == null ? '' : pass);
  if (!validUser(u)) return { ok: false, error: '用户名需 2~20 位，支持中文、字母、数字、下划线' };
  if (p.length < 6 || p.length > 64) return { ok: false, error: '密码需 6~64 位' };
  const key = accKey(u);
  const accs = readAccs();
  if (accs[key]) return { ok: false, error: '这个用户名已经注册过了' };
  if (!allowReserved && RESERVED.indexOf(u) >= 0) {
    return { ok: false, error: '这个名字是保留名，不能注册' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  accs[key] = { key, name: u, salt, hash: hashPass(p, salt), created: Date.now() };
  writeAccs(accs);
  return { ok: true, user: key, name: u, ident: identOf(u) };
}

function login(user, pass) {
  const key = accKey(user);
  const accs = readAccs();
  const a = accs[key];
  if (!a) return { ok: false, error: '用户名或密码错误' };
  const h = hashPass(pass == null ? '' : pass, a.salt);
  const x = Buffer.from(h, 'utf8'), y = Buffer.from(String(a.hash), 'utf8');
  if (x.length !== y.length || !crypto.timingSafeEqual(x, y)) {
    return { ok: false, error: '用户名或密码错误' };
  }
  return { ok: true, user: key, name: a.name, ident: identOf(a.name) };
}

// 把当前设备/旧身份的进度、币、装扮、头像、好友码、考试进度、VIP 迁到新账号
function migrate(oldIdent, newIdent, newName) {
  if (!oldIdent || oldIdent === newIdent) return;
  const oldUid = uidOfIdent(oldIdent), newUid = uidOfIdent(newIdent);
  const ipname = readJson(IPNAME_FILE, {});
  const oldName = ipname[oldIdent] || '';

  if (oldUid !== newUid) {
    // 1. 用户主记录（进度 / 小白币 / 装扮 / 好友 / 好友码）
    const oldRec = path.join(DATA_DIR, 'u_' + oldUid + '.json');
    const newRec = path.join(DATA_DIR, 'u_' + newUid + '.json');
    if (fs.existsSync(oldRec)) {
      const o = readJson(oldRec, null);
      if (o) {
        const cur = readJson(newRec, null);
        // 同账号重复注册时合并，取进度并集、币数取较大值
        const merged = cur || o;
        merged.uid = newUid;
        merged.name = newName;
        merged.ip = newIdent;
        if (cur) {
          merged.read = Array.from(new Set((o.read || []).concat(cur.read || [])));
          merged.done = Array.from(new Set((o.done || []).concat(cur.done || [])));
          merged.coins = Math.max(Number(o.coins) || 0, Number(cur.coins) || 0);
          merged.owned = Array.from(new Set((o.owned || []).concat(cur.owned || [])));
          merged.friends = Array.from(new Set((o.friends || []).concat(cur.friends || [])));
          merged.fcode = o.fcode || cur.fcode;
          merged.equipped = Object.assign({}, o.equipped, cur.equipped);
        }
        writeJson(newRec, merged);
      }
    }
    // 2. 头像文件
    const adir = path.join(DATA_DIR, 'avatars');
    for (const ext of ['png', 'jpg', 'gif', 'webp']) {
      const src = path.join(adir, oldUid + '.' + ext);
      if (fs.existsSync(src)) {
        for (const e2 of ['png', 'jpg', 'gif', 'webp']) {
          try { fs.unlinkSync(path.join(adir, newUid + '.' + e2)); } catch (_) {}
        }
        fs.copyFileSync(src, path.join(adir, newUid + '.' + ext));
        break;
      }
    }
    // 3. 自定义测试答题进度
    const ep = readJson(EXAM_PROG_FILE, {});
    if (ep[oldUid]) {
      ep[newUid] = Object.assign({}, ep[oldUid], ep[newUid] || {});
      delete ep[oldUid];
      writeJson(EXAM_PROG_FILE, ep);
    }
  }

  // 4. VIP 按显示名存，改名时同步转移
  const vip = readJson(VIP_FILE, { vipUsers: {} });
  if (oldName && oldName !== newName && vip.vipUsers && vip.vipUsers[oldName]) {
    vip.vipUsers[newName] = Math.max(Number(vip.vipUsers[newName]) || 0, Number(vip.vipUsers[oldName]) || 0);
    writeJson(VIP_FILE, vip);
  }

  // 5. 权威显示名映射 + 已命名标记
  ipname[newIdent] = newName;
  writeJson(IPNAME_FILE, ipname);
  const named = readJson(NAMED_FILE, {});
  named[newIdent] = true;
  writeJson(NAMED_FILE, named);
}

function ensureIdentity(ident, name) {
  const ipname = readJson(IPNAME_FILE, {});
  ipname[ident] = name;
  writeJson(IPNAME_FILE, ipname);
  const named = readJson(NAMED_FILE, {});
  named[ident] = true;
  writeJson(NAMED_FILE, named);
}

function accountOfIdent(ident) {
  const s = String(ident || '');
  if (s.indexOf('acct:') !== 0) return null;
  const key = s.slice(5);
  const a = readAccs()[key];
  return a ? { user: a.key, name: a.name } : null;
}

module.exports = {
  normUser, validUser, accKey, identOf, uidOfIdent,
  register, login, migrate, ensureIdentity, accountOfIdent, RESERVED,
};
