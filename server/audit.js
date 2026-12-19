'use strict';
/*
 * 学员记录自动审计：找出"有问题的人"，让排行榜只显示真实有效的学员。
 * 判定规则（非破坏性，只标记/过滤，绝不自动删数据）：
 *   - duplicate : 同名多条记录，保留进度最高的一条，其余标记 duplicate
 *   - empty     : 已读=0 且 已做=0 的空壳记录（测试号 / 只注册没学过）
 *   - invalid   : 名字是明显测试词（test/tester/测试/aaa 等）且 0 进度
 * 提供 filterForBoard() 给排行榜过滤，scan() 给管理员查看问题名单。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TEST_NAME_RE = /^(test|tester|test\d*|测试|测试\d*|aaa|abc|asdf|xxx|demo|sample|临时|随便|123|admin\d*)$/i;

function ipTag(ip) {
  return crypto.createHash('sha1').update(String(ip || 'unknown'), 'utf8').digest('hex').slice(0, 6);
}

// list: rebuildIndex() 的结果数组。返回 { list: 打标后的数组, issues: 问题记录数组 }
function scan(list) {
  const arr = Array.isArray(list) ? list.slice() : [];
  for (const it of arr) {
    it.readN = Number(it.read) || 0;
    it.doneN = Number(it.done) || 0;
    it.problems = [];
  }
  // 1) 空壳 / 测试号
  for (const it of arr) {
    if (it.readN === 0 && it.doneN === 0) {
      it.problems.push(TEST_NAME_RE.test(String(it.name || '').trim()) ? 'invalid' : 'empty');
    }
  }
  // 2) 重复名字：同名保留进度最高（再按 time 新的一条），其余标记 duplicate
  const byName = {};
  for (const it of arr) {
    const key = String(it.name || '').trim();
    (byName[key] || (byName[key] = [])).push(it);
  }
  for (const key of Object.keys(byName)) {
    const group = byName[key];
    if (group.length < 2) continue;
    group.sort((a, b) =>
      (b.doneN - a.doneN) || (b.readN - a.readN) ||
      (String(b.time || '') < String(a.time || '') ? -1 : 1));
    for (let i = 1; i < group.length; i++) group[i].problems.push('duplicate');
  }
  const issues = arr.filter((it) => it.problems.length > 0).map((it) => ({
    uid: it.uid,
    name: it.name,
    read: it.readN,
    done: it.doneN,
    ipTag: ipTag(it.ip || ''),
    time: it.time || '',
    problems: it.problems.slice(),
  }));
  return { list: arr, issues };
}

// 排行榜用：过滤掉有问题的人（空壳、测试号、重复名的多余记录）
function filterForBoard(list) {
  return scan(list).list.filter((it) => it.problems.length === 0);
}

module.exports = { scan, filterForBoard, ipTag, TEST_NAME_RE };
