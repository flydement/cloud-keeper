'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CK } = require('./helpers');
const W = CK.weather;

test('同一种子天气完全一致，不同种子不同', () => {
  const a = W.createWorld(123), b = W.createWorld(123), c = W.createWorld(456);
  const sa = [], sb = [], sc = [];
  for (let d = 0; d < 60; d++) { sa.push(JSON.stringify(W.daySummary(a, d))); sb.push(JSON.stringify(W.daySummary(b, d))); sc.push(JSON.stringify(W.daySummary(c, d))); }
  assert.deepStrictEqual(sa, sb);
  assert.notDeepStrictEqual(sa, sc);
});

test('首月脚本过程：第 6 天小雨、倒春寒霜冻、第 21 天暴雨', () => {
  for (const seed of [1, 2, 3, 42, 99, 2027]) {
    const w = W.createWorld(seed);
    assert.ok(CK.config.RAINY.includes(W.daySummary(w, 5).phenomenon), 'seed ' + seed + ' 第 6 天应有雨');
    const frost = [8, 9, 10].some((d) => W.daySummary(w, d).hazards.includes('frost'));
    assert.ok(frost, 'seed ' + seed + ' 倒春寒应带来霜冻');
    assert.ok(W.daySummary(w, 20).hazards.includes('rainstorm'), 'seed ' + seed + ' 第 21 天应为暴雨');
  }
});

test('前 3 天平稳，便于新手', () => {
  for (const seed of [1, 7, 42]) {
    const w = W.createWorld(seed);
    for (let d = 0; d < 3; d++) {
      const s = W.daySummary(w, d);
      assert.ok(!CK.config.RAINY.includes(s.phenomenon));
      assert.ok(!s.hazards.some((h) => CK.forecast.hazardWeight(h) > 1));
    }
  }
});

test('季节合理：夏季比冬季暖，台风只出现在夏秋', () => {
  const w = W.createWorld(42);
  const mean = (from, n) => { let s = 0; for (let d = from; d < from + n; d++) s += W.daySummary(w, d).tmax; return s / n; };
  assert.ok(mean(120, 60) > mean(300, 60) + 10);
  for (let d = 0; d < 360; d++) {
    if (W.daySummary(w, d).hazards.includes('typhoon')) {
      const m = CK.util.calMonth(d);
      assert.ok(m >= 6 && m <= 10, '台风出现在 ' + m + ' 月');
    }
  }
});

test('天气图：放球后视野更远', () => {
  const w = W.createWorld(42);
  let more = 0;
  for (let d = 3; d < 40; d++) {
    const a = W.mapSnapshot(w, d * 24 + 8, 24).items.length;
    const b = W.mapSnapshot(w, d * 24 + 8, 48).items.length;
    assert.ok(b >= a);
    if (b > a) more++;
  }
  assert.ok(more > 5);
});

test('县台指导预报准确率约 65%—75%', () => {
  const w = W.createWorld(77);
  let hit = 0, n = 0;
  for (let d = 1; d < 361; d++) { n++; if (W.guidance(w, d).phenomenon === W.daySummary(w, d).phenomenon) hit++; }
  const r = hit / n;
  assert.ok(r > 0.6 && r < 0.8, '命中率 ' + r);
});

test('辅助判断给出 1—3 个结果并带概率', () => {
  const w = W.createWorld(5);
  const e = W.ensemble(w, 20);
  assert.ok(e.options.length >= 1 && e.options.length <= 3);
  const s = e.options.reduce((x, o) => x + o.p, 0);
  assert.ok(s <= 1.0001 && s > 0.5);
});
