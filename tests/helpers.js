'use strict';
const path = require('path');
['config', 'util', 'weather', 'observe', 'forecast', 'game'].forEach((f) => require(path.join(__dirname, '..', 'js', f + '.js')));
const CK = globalThis.CK;

/** 简单机器人：按时观测、参考县台指导发布预报、签下所有客户 */
function playBot(seed, days, opts) {
  opts = opts || {};
  const G = CK.game;
  const world = CK.weather.createWorld(seed);
  const state = G.newGame(seed);
  G.setRunning(state, true);
  let guard = 0;
  while (state.day < days && guard++ < days * 200) {
    while (state.modals.length) {
      const m = state.modals[0];
      G.resolveModal(state, world, m.id === 'offer' ? 0 : 0);
    }
    ['o07', 'o14', 'o20'].forEach((k) => {
      const node = CK.config.OBS_NODES.find((n) => n.key === k);
      if (!state.obsToday[k] && G.nodeOpen(state, node)) G.recordObs(state, world, k);
    });
    if (opts.balloon && state.minute >= 420 && state.minute < 720 && !state.balloonsToday.am) G.launchBalloon(state, world, 'am');
    if (state.minute >= 1230 && !state.forecasts[state.day + 1]) {
      const g = state.guidance || CK.weather.guidance(world, state.day + 1);
      G.publishForecast(state, opts.cheat ? Object.assign({}, CK.weather.daySummary(world, state.day + 1)) : g);
    }
    G.setRunning(state, true);
    G.skipToNext(state, world);
  }
  return { state, world };
}

module.exports = { CK, playBot };
