/* 守云人 · 观测：仪器状态机、读数误差模型、数据质控 */
(function (CK) {
  'use strict';
  const U = CK.util;
  const C = CK.config;
  const W = CK.weather;

  function instrumentDef(id) { return C.INSTRUMENTS.find((x) => x.id === id); }

  function newInstrument(def, rng, day, aged) {
    return {
      id: def.id,
      health: 'ok', // ok | stuck | bias | dead
      faultBias: 0,
      stuck: null,
      known: false, // 故障是否已被巡检发现
      lastCal: day - Math.floor(rng() * 12),
      aged: !!aged,
      driftSign: rng() < 0.5 ? -1 : 1,
      failedDay: null,
    };
  }

  function createInstruments(seed) {
    const rng = U.rngFor(seed, 'instruments');
    const agedIdx = Math.floor(rng() * 4); // 前 4 台之一随机老化
    const out = {};
    C.INSTRUMENTS.forEach((def, i) => {
      const inst = newInstrument(def, rng, 0, i === agedIdx);
      if (i === agedIdx) inst.lastCal = -def.calDays + 3; // 第 4 天到期，用于校准教学
      out[def.id] = inst;
    });
    return out;
  }

  function overdueDays(inst, day) {
    const def = instrumentDef(inst.id);
    return Math.max(0, day - inst.lastCal - def.calDays);
  }

  /** 每日故障判定；返回故障描述或 null */
  function rollFailure(inst, day, seed, extra) {
    if (inst.health !== 'ok') return null;
    const def = instrumentDef(inst.id);
    let p = def.failRate / 30;
    if (inst.aged) p *= 2;
    if (overdueDays(inst, day) > 0) p *= 1.5;
    p *= extra || 1;
    const r = U.rngFor(seed, 'fail', inst.id, day);
    if (r() >= p) return null;
    const k = r();
    breakInstrument(inst, k < 0.4 ? 'bias' : k < 0.75 ? 'stuck' : 'dead', r, day);
    return inst.health;
  }

  function breakInstrument(inst, mode, rng, day) {
    inst.health = mode;
    inst.known = false;
    inst.failedDay = day;
    inst.stuck = null;
    inst.faultBias = (rng() < 0.5 ? -1 : 1) * (0.12 + rng() * 0.12);
  }

  function trueValues(world, day, node) {
    const H = day * 24 + node.hour;
    const st = W.hourState(world, H);
    const v = {
      T: st.T, RH: st.RH, P: st.P, W: st.W, WD: st.WD, TG: st.TG,
      R: W.rainBetween(world, day * 24 + node.rainFrom, H),
    };
    if (node.key === 'o14') v.S = W.sunBetween(world, day * 24 + 6, H);
    if (node.key === 'o20') v.S = W.sunBetween(world, day * 24 + 6, day * 24 + 19);
    return v;
  }

  function applyError(varKey, val, inst, day, noise) {
    const vd = C.VARS[varKey];
    if (inst.health === 'dead') return null;
    if (inst.health === 'stuck') {
      if (!inst.stuck) inst.stuck = {};
      if (inst.stuck[varKey] === undefined) inst.stuck[varKey] = val;
      return inst.stuck[varKey];
    }
    let out = val;
    const od = overdueDays(inst, day);
    const drift = od * 0.006 * inst.driftSign; // 超期每天约 0.6% 漂移
    const scale = { T: 12, RH: 60, P: 120, WD: 0, TG: 12, S: 0 }[varKey];
    if (vd.kind === 'add') out += drift * (scale || 0) + noise * vd.tol * 0.25;
    else out *= 1 + drift + noise * 0.02;
    if (inst.health === 'bias') {
      const fb = inst.faultBias;
      if (vd.kind === 'add') out += fb * ({ T: 25, RH: 80, P: 60, WD: 300, TG: 25, S: 10 }[varKey] || 0);
      else out *= 1 + fb * 3;
    }
    if (varKey === 'RH') out = U.clamp(out, 0, 100);
    if (varKey === 'WD') out = (out + 360) % 360;
    if (vd.kind === 'rel') out = Math.max(0, out);
    return out;
  }

  function varInstrument(varKey) {
    return C.INSTRUMENTS.find((d) => d.vars.indexOf(varKey) >= 0).id;
  }

  function isAccurate(varKey, reading, truth) {
    if (reading === null || reading === undefined) return false;
    const vd = C.VARS[varKey];
    if (varKey === 'WD') {
      const diff = Math.abs(((reading - truth + 540) % 360) - 180);
      return diff <= vd.tol;
    }
    if (vd.kind === 'add') return Math.abs(reading - truth) <= vd.tol;
    return Math.abs(reading - truth) <= Math.max(vd.min || 0, Math.abs(truth) * vd.tol);
  }

  /**
   * 生成一次观测记录。
   * by: player | assistant | auto；assistantErr 为助手录入错误概率
   */
  function takeObservation(state, world, node, by, opts) {
    opts = opts || {};
    const day = state.day;
    const truth = trueValues(world, day, node);
    const rng = U.rngFor(state.seed, 'obs', day, node.key, by);
    const values = {}, correct = {};
    Object.keys(truth).forEach((k) => {
      let v;
      if (by === 'auto') {
        v = truth[k] * (C.VARS[k].kind === 'rel' ? 1 + (rng() - 0.5) * 0.02 : 1) + (C.VARS[k].kind === 'add' ? (rng() - 0.5) * C.VARS[k].tol * 0.4 : 0);
      } else {
        const inst = state.instruments[varInstrument(k)];
        v = applyError(k, truth[k], inst, day, U.gauss(rng) * 0.5);
      }
      values[k] = v === null ? null : U.round(v, C.VARS[k].digits);
    });
    let typo = null;
    if (by === 'assistant' && rng() < (opts.assistantErr || 0)) {
      const keys = Object.keys(values).filter((k) => values[k] !== null && k !== 'WD');
      if (keys.length) {
        typo = keys[Math.floor(rng() * keys.length)];
        const v = values[typo];
        values[typo] = U.round(C.VARS[typo].kind === 'add' ? v + (rng() < 0.5 ? -1 : 1) * C.VARS[typo].tol * 4 : v * 1.6 + 1, C.VARS[typo].digits);
      }
    }
    Object.keys(values).forEach((k) => { correct[k] = isAccurate(k, values[k], truth[k]); });
    return {
      day, node: node.key, by, values, correct, typo,
      minute: Math.floor(state.minute), onTime: true,
      flags: qcFlags(state, node, values),
    };
  }

  /** 数据质控提示：卡死、与周边站差异大、缺测 */
  function qcFlags(state, node, values) {
    const flags = [];
    const neighbor = state.neighborToday && state.neighborToday[node.key];
    const prev = state.lastValues || {};
    Object.keys(values).forEach((k) => {
      const v = values[k];
      if (v === null) { flags.push({ k, msg: C.VARS[k].name + '无读数' }); return; }
      if (prev[k] && prev[k].length >= 2 && prev[k].slice(-2).every((x) => x === v) && k !== 'R' && k !== 'S') {
        flags.push({ k, msg: C.VARS[k].name + '连续三次读数完全相同，疑似卡死' });
      }
      if (neighbor && neighbor[k] !== undefined) {
        const exp = expectedFromNeighbor(k, neighbor[k]);
        const th = { T: 3, P: 4, W: 6, RH: 18 }[k];
        if (th && Math.abs(v - exp) > th) flags.push({ k, msg: C.VARS[k].name + '与县城站推算值差异偏大' });
      }
    });
    return flags;
  }

  // 县城站海拔约 200 米：气温高约 7℃，风速约为山顶 0.6 倍；气压为海平面订正值
  function neighborValues(world, day, node, seed) {
    const st = W.hourState(world, day * 24 + node.hour);
    const r = U.rngFor(seed, 'nb', day, node.key);
    return {
      T: U.round(st.T + 7.2 + (r() - 0.5) * 1.6, 1),
      P: U.round(st.P + (r() - 0.5) * 1.8, 1),
      W: U.round(Math.max(0.2, st.W * 0.6 * (0.8 + r() * 0.4)), 1),
      RH: U.round(U.clamp(st.RH - 8 + (r() - 0.5) * 10, 10, 100), 0),
    };
  }
  function expectedFromNeighbor(k, v) {
    if (k === 'T') return v - 7.2;
    if (k === 'W') return v / 0.6;
    if (k === 'RH') return v + 8;
    return v;
  }

  function calibrate(inst, day) {
    inst.lastCal = day;
    if (inst.health === 'bias') { inst.health = 'ok'; inst.faultBias = 0; inst.known = false; return 'fixed'; }
    return 'ok';
  }

  function repair(inst, day) {
    inst.health = 'ok';
    inst.faultBias = 0;
    inst.stuck = null;
    inst.known = false;
    inst.lastCal = day;
  }

  CK.observe = {
    instrumentDef, createInstruments, newInstrument, overdueDays, rollFailure, breakInstrument, trueValues,
    applyError, varInstrument, isAccurate, takeObservation, qcFlags, neighborValues, expectedFromNeighbor,
    calibrate, repair,
  };
})(globalThis.CK = globalThis.CK || {});
