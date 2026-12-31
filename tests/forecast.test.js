'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CK } = require('./helpers');
const F = CK.forecast;

const act = { phenomenon: '小雨', tmax: 12, tmin: 6, wind: 1, hazards: [] };

test('全中得 75 分', () => {
  const s = F.scoreCard({ phenomenon: '小雨', tmax: 13, tmin: 5, wind: 1, hazards: [] }, act);
  assert.strictEqual(s.total, 75);
  assert.strictEqual(s.acc, 1);
});

test('现象偏一类 15，气温偏差 10，风力差一级 5', () => {
  const s = F.scoreCard({ phenomenon: '阴', tmax: 15, tmin: 6, wind: 2, hazards: [] }, act);
  assert.strictEqual(s.phenomenon.pts, 15);
  assert.strictEqual(s.temp.pts, 10);
  assert.strictEqual(s.wind.pts, 5);
});

test('气温误差 >4℃ 算失误', () => {
  assert.strictEqual(F.scoreTemp({ tmax: 17, tmin: 6 }, act).pts, 0);
});

test('预警：报对 +25×权重，漏报 −30×权重，空报 −15×权重', () => {
  const storm = { phenomenon: '暴雨', tmax: 10, tmin: 7, wind: 2, hazards: ['rainstorm'] };
  assert.strictEqual(F.scoreHazards(['rainstorm'], storm.hazards).pts, 50);
  assert.strictEqual(F.scoreHazards([], storm.hazards).pts, -60);
  assert.strictEqual(F.scoreHazards(['gale'], []).pts, -15);
  assert.strictEqual(F.scoreHazards(['typhoon'], []).pts, -30);
});

test('准确率按当天最高可得分归一化并截断到 0', () => {
  const storm = { phenomenon: '暴雨', tmax: 10, tmin: 7, wind: 2, hazards: ['rainstorm'] };
  const s = F.scoreCard({ phenomenon: '晴', tmax: 20, tmin: 15, wind: 0, hazards: [] }, storm);
  assert.strictEqual(s.max, 125);
  assert.strictEqual(s.acc, 0);
});
