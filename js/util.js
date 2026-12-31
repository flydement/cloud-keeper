/* 守云人 · 工具：确定性随机数与游戏历法 */
(function (CK) {
  'use strict';

  function hashSeed() {
    let h = 2166136261 >>> 0;
    for (let a = 0; a < arguments.length; a++) {
      const s = String(arguments[a]);
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      h ^= 0x9e3779b9;
      h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rngFor(seed) {
    return mulberry32(hashSeed.apply(null, arguments));
  }

  /** 单次确定性随机值 [0,1) */
  function rand01() {
    return mulberry32(hashSeed.apply(null, arguments))();
  }

  function gauss(rng) {
    const u = Math.max(1e-9, rng());
    const v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function round(v, d) { const k = Math.pow(10, d || 0); return Math.round(v * k) / k; }

  function weightedPick(rng, weights) {
    let total = 0;
    for (const k in weights) total += weights[k];
    let r = rng() * total;
    for (const k in weights) {
      r -= weights[k];
      if (r <= 0) return k;
    }
    return Object.keys(weights)[0];
  }

  // ---------- 游戏历：day=0 为 3 月 1 日（周一），每月 30 天 ----------
  function calMonth(day) {
    const cfg = CK.config.START;
    return ((cfg.startMonth - 1 + Math.floor(day / cfg.daysPerMonth)) % 12 + 12) % 12 + 1;
  }
  function dayOfMonth(day) { return (day % CK.config.START.daysPerMonth) + 1; }
  function monthIndex(day) { return Math.floor(day / CK.config.START.daysPerMonth); }
  function weekday(day) { return ((day % 7) + 7) % 7; }
  function isWeekend(day) { const w = weekday(day); return w === 5 || w === 6; }
  function solarTerm(day) {
    const m = calMonth(day), d = dayOfMonth(day);
    const t = CK.config.SOLAR_TERMS.find((x) => x[0] === m && x[1] === d);
    return t ? t[2] : '';
  }
  function dateLabel(day) {
    return calMonth(day) + ' 月 ' + dayOfMonth(day) + ' 日';
  }
  function fullDateLabel(day) {
    const st = solarTerm(day);
    return dateLabel(day) + ' ' + CK.config.WEEKDAYS[weekday(day)] + (st ? ' · ' + st : '');
  }
  function clockLabel(minute) {
    const h = Math.floor(minute / 60), m = Math.floor(minute % 60);
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }
  function money(v) {
    const s = Math.round(Math.abs(v)).toLocaleString('en-US');
    return (v < 0 ? '−¥' : '¥') + s;
  }

  CK.util = {
    hashSeed, mulberry32, rngFor, rand01, gauss, clamp, round, weightedPick,
    calMonth, dayOfMonth, monthIndex, weekday, isWeekend, solarTerm, dateLabel, fullDateLabel, clockLabel, money,
  };
})(globalThis.CK = globalThis.CK || {});
