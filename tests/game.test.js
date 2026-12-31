'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CK, playBot } = require('./helpers');
const G = CK.game, O = CK.observe;

test('30 天机器人游玩：不中断、首周签到客户、不因资金失败', () => {
  for (const seed of [1, 42, 7]) {
    const { state } = playBot(seed, 30);
    assert.strictEqual(state.day, 30);
    assert.ok(state.clients.wedding.since <= 6, '首周应签下婚庆');
    assert.ok(state.results.length >= 28);
    assert.ok(state.funds > 0, 'seed ' + seed + ' 资金 ' + state.funds);
    assert.strictEqual(state.monthReports.length, 1);
    assert.ok(state.weekReports.length >= 4);
  }
});

test('参考县台指导的准确率明显低于完全命中，完全命中为 100%', () => {
  const a = playBot(3, 30).state, b = playBot(3, 30, { cheat: true }).state;
  const wa = G.windowStats(a, 30).forecastAcc, wb = G.windowStats(b, 30).forecastAcc;
  assert.ok(wb > 0.99);
  assert.ok(wa < 0.9 && wa > 0.4, '县台指导准确率 ' + wa);
});

test('同一种子、同样操作，结果可复现', () => {
  const a = playBot(11, 20).state, b = playBot(11, 20).state;
  assert.strictEqual(G.serialize(a), G.serialize(b));
});

test('存档可往返', () => {
  const { state } = playBot(5, 8);
  const s2 = G.deserialize(G.serialize(state));
  assert.strictEqual(s2.day, state.day);
  assert.deepStrictEqual(s2.results, state.results);
  assert.strictEqual(s2.paused, true);
});

test('观测窗口外不能记录；同一节点不能重复记录', () => {
  const world = CK.weather.createWorld(9);
  const state = G.newGame(9);
  state.minute = 400;
  assert.strictEqual(G.recordObs(state, world, 'o07').ok, false);
  state.minute = 430;
  assert.strictEqual(G.recordObs(state, world, 'o07').ok, true);
  assert.strictEqual(G.recordObs(state, world, 'o07').ok, false);
});

test('每个时段只能安排一件耗时的事', () => {
  const state = G.newGame(9);
  state.minute = 800;
  assert.ok(G.inspect(state).ok);
  assert.strictEqual(G.calibrate(state, 'thermo').ok, false);
  state.minute = 1300;
  assert.ok(G.calibrate(state, 'thermo').ok);
});

test('未校准导致漂移，校准后恢复准确', () => {
  const world = CK.weather.createWorld(9);
  const state = G.newGame(9);
  state.day = 60;
  const inst = state.instruments.baro;
  inst.health = 'ok'; inst.lastCal = 0;
  const node = CK.config.OBS_NODES[0];
  state.minute = 430;
  const r1 = O.takeObservation(state, world, node, 'player');
  assert.strictEqual(r1.correct.P, false);
  O.calibrate(inst, 60);
  const r2 = O.takeObservation(state, world, node, 'player');
  assert.strictEqual(r2.correct.P, true);
});

test('卡死的仪器会被质控提示', () => {
  const world = CK.weather.createWorld(9);
  const state = G.newGame(9);
  state.instruments.thermo.health = 'stuck';
  const bot = (k, m) => { state.minute = m; const r = G.recordObs(state, world, k); assert.ok(r.ok, r.msg); return r.data; };
  bot('o07', 430); bot('o14', 850);
  const r = bot('o20', 1210);
  assert.ok(r.flags.some((f) => f.msg.includes('卡死')));
});

test('暴雨漏报扣分并安排复盘会，报对有奖励', () => {
  const run = (warn) => {
    const world = CK.weather.createWorld(42);
    const state = G.newGame(42);
    G.setRunning(state, true);
    while (state.day < 22) {
      while (state.modals.length) {
        const m = state.modals[0];
        if (m.id === 'review') state.reviewSeen = m.choices[0].fx;
        G.resolveModal(state, world, 0);
      }
      if (state.minute >= 1230 && !state.forecasts[state.day + 1]) {
        const g = CK.weather.guidance(world, state.day + 1);
        if (state.day + 1 === 20) g.hazards = warn ? ['rainstorm'] : [];
        G.publishForecast(state, g);
      }
      G.setRunning(state, true);
      G.skipToNext(state, world);
    }
    return state;
  };
  const good = run(true), bad = run(false);
  assert.strictEqual(good.reviewSeen, 'reviewGood');
  assert.strictEqual(bad.reviewSeen, 'reviewBad');
  assert.ok(good.funds > bad.funds);
});

test('专项预警只能针对未来 1—3 天', () => {
  const state = G.newGame(1);
  assert.strictEqual(G.sendWarning(state, 'frost', 0).ok, false);
  assert.strictEqual(G.sendWarning(state, 'frost', 4).ok, false);
  assert.ok(G.sendWarning(state, 'frost', 2).ok);
  assert.strictEqual(G.sendWarning(state, 'frost', 2).ok, false);
});
