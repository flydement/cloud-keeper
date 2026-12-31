'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CK, playBot } = require('./helpers');
const G = CK.game;

test('招聘有门槛，工资月底结算', () => {
  const world = CK.weather.createWorld(4);
  const state = G.newGame(4);
  assert.strictEqual(G.hire(state, 'xiaoya').ok, false, '预报员需要二级站');
  assert.strictEqual(G.hire(state, 'ayong').ok, false, '阿勇第 15 天后才有空');
  assert.ok(G.hire(state, 'laoma').ok);
  assert.strictEqual(G.hire(state, 'laoma').ok, false);
  G.setRunning(state, true);
  while (state.day < 30) { while (state.modals.length) G.resolveModal(state, world, 0); G.setRunning(state, true); G.skipToNext(state, world); }
  const m = state.monthReports[0];
  assert.strictEqual(m.expense.staff, 3000);
  assert.strictEqual(m.expense.supply, 300);
});

test('山路塌方时不能上门、请不了师傅；清障后恢复', () => {
  const state = G.newGame(4);
  state.clients.wedding.status = 'active';
  state.day = 10; state.minute = 800;
  state.roadBlockedUntil = 12;
  assert.strictEqual(G.visitClient(state, 'wedding').ok, false);
  state.instruments.rain.health = 'dead'; state.instruments.rain.known = true;
  assert.strictEqual(G.repairHire(state, 'rain').ok, false);
  G.hooks.fx.clearRoad(state);
  assert.strictEqual(G.roadBlocked(state), false);
  assert.ok(G.visitClient(state, 'wedding').ok);
});

test('3 天趋势在当天验证并计入统计', () => {
  const { state } = playBot(8, 12);
  const world = CK.weather.createWorld(8);
  state.minute = 1000;
  const g = CK.weather.guidance(world, state.day + 1);
  const r = G.publishForecast(state, Object.assign({}, g, { trend: [true, false] }));
  assert.ok(r.ok, r.msg);
  assert.ok(state.trends[state.day + 2] && state.trends[state.day + 3]);
  G.setRunning(state, true);
  const end = state.day + 4;
  while (state.day < end) { while (state.modals.length) G.resolveModal(state, world, 0); if (state.minute >= 1230 && !state.forecasts[state.day + 1]) G.publishForecast(state, CK.weather.guidance(world, state.day + 1)); G.setRunning(state, true); G.skipToNext(state, world); }
  assert.strictEqual(state.stats.trendTotal, 2);
});

test('小雅的参考预报比县台指导更准', () => {
  const a = playBot(21, 300, { manage: true, useRef: true }).state;
  const b = playBot(21, 300, { manage: true }).state;
  assert.ok(a.staff && a.staff.forecaster, '应该已聘用小雅');
  const since = a.staff.forecaster.since + 2;
  const acc = (st) => { const r = st.results.filter((x) => x.day >= since); return r.reduce((s, x) => s + x.score.acc, 0) / r.length; };
  assert.ok(acc(a) > acc(b), acc(a) + ' vs ' + acc(b));
});

test('经营型机器人整年：建设、招人、事件都能跑通', () => {
  for (const seed of [42, 7]) {
    const { state } = playBot(seed, 361, { manage: true, balloon: true, useRef: true });
    assert.ok(state.flags.yearEnd);
    assert.ok(Object.keys(state.upgrades).length >= 5, '建设 ' + Object.keys(state.upgrades).join(','));
    assert.ok(Object.keys(state.staff || {}).length >= 1);
    assert.ok(state.rank >= 2);
  }
});

test('客户台词有多条，且每家每类至少 3 条', () => {
  CK.config.CLIENTS.forEach((c) => {
    ['hit', 'miss'].forEach((k) => assert.ok(Array.isArray(c.lines[k]) && c.lines[k].length >= 3, c.id + ' ' + k));
  });
  const { state } = playBot(42, 60);
  const lines = new Set(state.messages.filter((m) => m.kind === 'client').map((m) => m.text));
  assert.ok(lines.size >= 4);
});
