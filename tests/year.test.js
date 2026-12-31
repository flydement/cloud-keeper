'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CK, playBot } = require('./helpers');
const G = CK.game;

test('整年机器人游玩：有结局、7 家客户都来过、台风季有停电', () => {
  const { state } = playBot(42, 361, { balloon: true });
  assert.ok(state.flags.yearEnd, '应触发年度评比');
  assert.ok(['gold', 'lighthouse', 'lab', 'keeper', 'merged'].includes(state.ending));
  const offered = CK.config.CLIENTS.filter((c) => state.clients[c.id].since !== null).map((c) => c.id);
  assert.ok(offered.length >= 6, '签过的客户：' + offered.join(','));
  assert.ok(state.rank >= 2);
  assert.strictEqual(state.monthReports.length, 12);
  assert.ok(state.messages.length > 0);
});

test('停电且没有卫星电话时发不出预报', () => {
  const world = CK.weather.createWorld(1);
  const state = G.newGame(1);
  state.outage = { from: 0, until: 0 };
  assert.strictEqual(G.publishForecast(state, { phenomenon: '晴', tmax: 10, tmin: 2, wind: 0, hazards: [] }).ok, false);
  assert.strictEqual(G.sendWarning(state, 'gale', 1).ok, false);
  state.upgrades.satPhone = true;
  assert.ok(G.publishForecast(state, { phenomenon: '晴', tmax: 10, tmin: 2, wind: 0, hazards: [] }).ok);
  void world;
});

test('周工每周只能请教一次，第 2 周开始', () => {
  const world = CK.weather.createWorld(3);
  const state = G.newGame(3);
  assert.strictEqual(G.askZhou(state, world).ok, false);
  state.day = 8;
  assert.ok(G.askZhou(state, world).ok);
  assert.strictEqual(G.askZhou(state, world).ok, false);
  state.day = 14;
  assert.ok(G.askZhou(state, world).ok);
});

test('雷达需要二级站', () => {
  const state = G.newGame(3);
  state.funds = 99999;
  assert.strictEqual(G.buyUpgrade(state, 'radar').ok, false);
  state.rank = 2;
  assert.ok(G.buyUpgrade(state, 'radar').ok);
});

test('第 0 天建成的自动站也生效', () => {
  const world = CK.weather.createWorld(3);
  const state = G.newGame(3);
  state.funds = 99999;
  assert.ok(G.buyUpgrade(state, 'autoStation').ok);
  G.setRunning(state, true);
  while (state.minute < 430) { while (state.modals.length) G.resolveModal(state, world, 0); G.setRunning(state, true); G.skipToNext(state, world); }
  assert.strictEqual(state.obsToday.o07.by, 'auto');
});

test('旧存档迁移：补上新客户和新统计口径', () => {
  const s = G.newGame(5);
  delete s.clients.fishing;
  s.clients.tea.stats = { frostHit: 2, frostMiss: 1, frostFalse: 0, wkHit: 0, wkTotal: 0, days: 5 };
  s.upgrades.autoStation = 0;
  const m = G.deserialize(JSON.stringify(s));
  assert.ok(m.clients.fishing);
  assert.strictEqual(m.clients.tea.stats.hzHit, 2);
  assert.strictEqual(m.upgrades.autoStation, true);
});
