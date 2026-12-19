'use strict';
/*
 * 在线 IDE：把学员的 C++ 代码在服务端编译运行，结果回传客户端。
 * 每次请求独立临时目录（含调用方 IP 哈希前缀），编译/运行都有超时和输出上限，结束即清理。
 * rid 原样回传，前端核对，防止并发时结果串给别的请求。
 * 零依赖：只用 Node 自带模块 + 系统 g++。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const COMPILE_TIMEOUT = 15000;   // 编译超时 15 秒
const RUN_TIMEOUT = 5000;        // 运行超时 5 秒
const MAX_OUT = 64 * 1024;       // 输出上限 64 KB
const MAX_CODE = 200 * 1024;     // 代码上限 200 KB
const MAX_STDIN = 100 * 1024;    // 输入上限 100 KB
const GPP = process.env.GPP_BIN || 'g++';
const EXE = process.platform === 'win32' ? 'main.exe' : 'main';  // Windows 需显式 .exe
const FLAGS = ['-std=c++11', '-O2', '-pipe', '-o', EXE, 'main.cpp'];

function trunc(s) {
  s = String(s == null ? '' : s).replace(/\0/g, '');
  return s.length > MAX_OUT ? s.slice(0, MAX_OUT) + '\n[输出超过 64KB 已截断]' : s;
}

function runOnce(code, stdin, tag, rid) {
  code = String(code == null ? '' : code);
  stdin = String(stdin == null ? '' : stdin);
  const echo = { rid: rid == null ? null : rid };
  const ipTag = crypto.createHash('sha1').update(String(tag || 'unknown'), 'utf8').digest('hex').slice(0, 8);
  if (!code.trim()) return Promise.resolve(Object.assign({ ok: false, stage: 'compile', out: '[空代码]' }, echo));
  if (code.length > MAX_CODE) return Promise.resolve(Object.assign({ ok: false, stage: 'compile', out: '[代码超过 200KB]' }, echo));
  if (stdin.length > MAX_STDIN) return Promise.resolve(Object.assign({ ok: false, stage: 'run', out: '[输入超过 100KB]' }, echo));

  const dir = path.join(os.tmpdir(), 'kjm_ide_' + ipTag + '_' + crypto.randomBytes(8).toString('hex'));
  const cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} };
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {
    return Promise.resolve(Object.assign({ ok: false, stage: 'compile', out: '[无法创建临时目录: ' + e.message + ']' }, echo));
  }
  fs.writeFileSync(path.join(dir, 'main.cpp'), code);

  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (done) return; done = true; cleanup(); resolve(Object.assign({}, r, echo)); };

    // ---- 编译 ----
    execFile(GPP, FLAGS, {
      cwd: dir, timeout: COMPILE_TIMEOUT, maxBuffer: MAX_OUT * 2,
      env: { ...process.env, LC_ALL: 'C.UTF-8' }
    }, (cErr, cOut, cStderr) => {
      if (cErr && (cErr.killed || /timed out/i.test(cErr.message))) {
        return finish({ ok: false, stage: 'compile', out: '[编译超时，已终止]' });
      }
      if (cErr || !fs.existsSync(path.join(dir, EXE))) {
        const msg = trunc((cStderr || '') + (cOut || '') + (cErr ? '\n' + cErr.message : ''));
        return finish({ ok: false, stage: 'compile', out: '[编译失败]\n' + (msg || '未知编译错误') });
      }

      // ---- 运行：spawn + 手动喂 stdin，最可靠 ----
      const ms0 = Date.now();
      const child = spawn(path.join(dir, EXE), [], {
        cwd: dir, env: { ...process.env, LC_ALL: 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'pipe']
      });
      let out = '', err = '', timedOut = false, size = 0;
      const timer = setTimeout(() => {
        timedOut = true;
        try { child.kill('SIGKILL'); } catch (e) {}
      }, RUN_TIMEOUT);
      const take = (buf, isErr) => {
        size += buf.length;
        if (size > MAX_OUT * 2) { try { child.kill('SIGKILL'); } catch (e) {} return; }
        const t = buf.toString('utf8');
        if (isErr) err += t; else out += t;
      };
      child.stdout.on('data', (b) => take(b, false));
      child.stderr.on('data', (b) => take(b, true));
      child.stdin.on('error', () => {});  // 程序不读输入时 end 可能 EPIPE，忽略
      child.on('error', (e) => {
        clearTimeout(timer);
        finish({ ok: true, stage: 'run', out: '[无法启动程序: ' + e.message + ']', ms: Date.now() - ms0, exit: -1 });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        const ms = Date.now() - ms0;
        let text = trunc(out);
        const e2 = trunc(err);
        if (e2) text += (text ? '\n' : '') + e2;
        if (size > MAX_OUT * 2) text += '\n[输出超过上限，已终止]';
        if (timedOut) text += '\n[运行超时，已终止]';
        finish({ ok: true, stage: 'run', out: text || '[运行完成，无输出]', ms,
                 exit: timedOut ? -1 : (code == null ? -1 : code) });
      });
      try { child.stdin.end(stdin); } catch (e) {}
    });
  });
}

// 判题：编译一次，跑多组测试用例，逐例比对输出。像做题网站一样按用例给分。
// cases: [{ in: '输入', out: '期望输出' }]
function normOut(s) {
  return String(s == null ? '' : s)
    .replace(/\r\n/g, '\n')
    .split('\n').map(function (line) { return line.replace(/[ \t]+$/, ''); }).join('\n')
    .replace(/\n+$/, '');
}
function judgeOnce(code, cases, tag, rid) {
  code = String(code == null ? '' : code);
  cases = Array.isArray(cases) ? cases : [];
  const echo = { rid: rid == null ? null : rid };
  if (!code.trim()) return Promise.resolve(Object.assign({ ok: false, stage: 'compile', out: '[空代码]' }, echo));
  if (code.length > MAX_CODE) return Promise.resolve(Object.assign({ ok: false, stage: 'compile', out: '[代码超过 200KB]' }, echo));
  if (!cases.length) return Promise.resolve(Object.assign({ ok: false, stage: 'judge', out: '[没有测试用例]' }, echo));

  const ipTag = crypto.createHash('sha1').update(String(tag || 'unknown'), 'utf8').digest('hex').slice(0, 8);
  const dir = path.join(os.tmpdir(), 'kjm_judge_' + ipTag + '_' + crypto.randomBytes(8).toString('hex'));
  const cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} };
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {
    return Promise.resolve(Object.assign({ ok: false, stage: 'compile', out: '[无法创建临时目录]' }, echo));
  }
  fs.writeFileSync(path.join(dir, 'main.cpp'), code);

  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (done) return; done = true; cleanup(); resolve(Object.assign({}, r, echo)); };
    // 编译一次
    execFile(GPP, FLAGS, {
      cwd: dir, timeout: COMPILE_TIMEOUT, maxBuffer: MAX_OUT * 2,
      env: { ...process.env, LC_ALL: 'C.UTF-8' }
    }, (cErr, cOut, cStderr) => {
      if (cErr && (cErr.killed || /timed out/i.test(cErr.message))) {
        return finish({ ok: false, stage: 'compile', out: '[编译超时，已终止]' });
      }
      if (cErr || !fs.existsSync(path.join(dir, EXE))) {
        const msg = trunc((cStderr || '') + (cOut || '') + (cErr ? '\n' + cErr.message : ''));
        return finish({ ok: false, stage: 'compile', out: '[编译失败]\n' + (msg || '未知编译错误') });
      }
      // 逐例运行
      const idxs = cases.map((_, i) => i);
      const results = [];
      const runCase = (i) => {
        if (i >= idxs.length) {
          const passed = results.every((r) => r.pass);
          return finish({ ok: true, stage: 'judge', passed, cases: results });
        }
        const c = cases[i] || {};
        const stdin = String(c.in == null ? '' : c.in);
        const expect = normOut(c.out);
        const child = spawn(path.join(dir, EXE), [], {
          cwd: dir, env: { ...process.env, LC_ALL: 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'pipe']
        });
        let out = '', err = '', size = 0, timedOut = false;
        const timer = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL'); } catch (e) {} }, RUN_TIMEOUT);
        const take = (buf, isErr) => {
          size += buf.length;
          if (size > MAX_OUT * 2) { try { child.kill('SIGKILL'); } catch (e) {} return; }
          const t = buf.toString('utf8');
          if (isErr) err += t; else out += t;
        };
        child.stdout.on('data', (b) => take(b, false));
        child.stderr.on('data', (b) => take(b, true));
        child.stdin.on('error', () => {});
        const settle = (exit) => {
          clearTimeout(timer);
          const got = normOut(out);
          let reason = '';
          if (timedOut) reason = '运行超时';
          else if (size > MAX_OUT * 2) reason = '输出超过上限';
          else if (err && !got) reason = '运行出错';
          results.push({
            index: i, in: stdin, expect, got,
            pass: !reason && got === expect,
            reason,
          });
          runCase(i + 1);
        };
        child.on('error', () => settle(-1));
        child.on('close', (code) => settle(code == null ? -1 : code));
        try { child.stdin.end(stdin); } catch (e) {}
      };
      runCase(0);
    });
  });
}

module.exports = { runOnce, judgeOnce, available: () => {
  try { execFile(GPP, ['--version'], { timeout: 5000 }, () => {}); return true; } catch (e) { return false; }
} };
