/* 守云人 · 确定性天气模拟器
 * 简化的“锋面 + 水汽 + 地形抬升”模型：按种子生成天气系统序列，逐小时推算
 * 气压、温度、湿度、风、云量、降水。游戏化表达，不构成真实天气预报。 */
(function (CK) {
  'use strict';
  const U = CK.util;
  const C = CK.config;

  const MAP = { w: 640, h: 420, sx: 380, sy: 220, pxPerHour: 7, typhoonPxPerHour: 5 };

  // ---------------- 季节插值 ----------------
  function monthFromIndex(i) { return ((C.START.startMonth - 1 + i) % 12 + 12) % 12 + 1; }
  function lerp(a, b, f) { return a + (b - a) * f; }
  function lerpAngle(a, b, f) {
    const d = ((b - a + 540) % 360) - 180;
    return (a + d * f + 360) % 360;
  }
  function seasonAt(dayFloat) {
    const pos = dayFloat / C.START.daysPerMonth - 0.5;
    const i0 = Math.floor(pos), f = pos - i0;
    const a = C.SEASONS[monthFromIndex(i0)], b = C.SEASONS[monthFromIndex(i0 + 1)];
    return {
      t: lerp(a.t, b.t, f), range: lerp(a.range, b.range, f), rh: lerp(a.rh, b.rh, f),
      pOff: lerp(a.pOff, b.pOff, f), wind: lerp(a.wind, b.wind, f), wdir: lerpAngle(a.wdir, b.wdir, f),
    };
  }

  // ---------------- 天气系统 ----------------
  function makeSystem(type, t0, rng, month) {
    const s = { type, t0, amp: 1, dur: 12, heading: 90 };
    if (type === 'cold_front') {
      s.amp = 0.5 + rng() * 0.8; s.dur = 10 + rng() * 8; s.heading = 105 + (rng() - 0.5) * 40;
    } else if (type === 'low') {
      const wet = month >= 5 && month <= 9 ? 0.45 : 0;
      s.amp = 0.45 + rng() * (0.8 + wet); s.dur = 8 + rng() * 10; s.heading = 70 + rng() * 35;
    } else if (type === 'high') {
      s.amp = 0.6 + rng() * 0.6; s.dur = 18 + rng() * 16; s.heading = 100 + (rng() - 0.5) * 30;
    } else if (type === 'typhoon') {
      s.amp = 0.6 + rng() * 0.6; s.dur = 14 + rng() * 10; s.heading = 300 + rng() * 30;
      s.name = ['海鸥', '白鹭', '山竹', '云雀', '海燕', '杜鹃'][Math.floor(rng() * 6)];
    }
    return s;
  }

  const SCRIPTED = [
    { type: 'high', t0: 1 * 24 + 12, amp: 0.45, dur: 30, heading: 100, scripted: 'calmStart' },
    { type: 'low', t0: 5 * 24 + 13, amp: 0.6, dur: 7, heading: 80, scripted: 'tutorialRain' },
    { type: 'cold_front', t0: 8 * 24 + 2, amp: 1.05, dur: 12, heading: 120, scripted: 'lateSpringCold' },
    { type: 'high', t0: 9 * 24 + 20, amp: 1.0, dur: 22, heading: 100, scripted: 'frostHigh' },
    { type: 'low', t0: 20 * 24 + 6, amp: 1.9, dur: 15, heading: 70, scripted: 'rainstorm' },
  ];

  function generateSystems(seed, days) {
    const rng = U.rngFor(seed, 'systems');
    const list = [];
    let t = -40 + rng() * 20;
    while (t < days * 24 + 150) {
      const m = U.calMonth(Math.max(0, Math.floor(t / 24)));
      const sea = C.SEASONS[m];
      const type = U.weightedPick(rng, sea.sys);
      list.push(makeSystem(type, t, rng, m));
      t += sea.gap * (0.55 + rng() * 0.9);
    }
    const kept = list.filter((s) => {
      if (s.t0 < 4.5 * 24) return false; // 新手前几天保持平稳
      return !SCRIPTED.some((x) => Math.abs(x.t0 - s.t0) < 42);
    });
    SCRIPTED.forEach((x) => kept.push(Object.assign({}, x)));
    kept.sort((a, b) => a.t0 - b.t0);
    kept.forEach((s, i) => { s.id = i + 1; });
    return kept;
  }

  function createWorld(seed, days) {
    days = days || 380;
    return { seed, days, systems: generateSystems(seed, days), hourCache: new Map(), dayCache: new Map() };
  }

  function worldWithSystems(base, systems) {
    return { seed: base.seed, days: base.days, systems, hourCache: new Map(), dayCache: new Map(), perturbed: true };
  }

  // ---------------- 平滑噪声 ----------------
  function smoothNoise(seed, ch, H, period) {
    const k = Math.floor(H / period), f = H / period - k;
    const a = U.rand01(seed, ch, k) * 2 - 1, b = U.rand01(seed, ch, k + 1) * 2 - 1;
    const sm = f * f * (3 - 2 * f);
    return a + (b - a) * sm;
  }

  function diurnalShape(h) {
    // 14 时最高、05 时最低
    const ph = ((h - 14) % 24 + 24) % 24;
    return ph <= 15 ? Math.cos(Math.PI * ph / 15) : -Math.cos(Math.PI * (ph - 15) / 9);
  }

  // ---------------- 逐小时状态 ----------------
  function hourState(world, H) {
    const cached = world.hourCache.get(H);
    if (cached) return cached;
    const seed = world.seed;
    const d = Math.floor(H / 24), h = ((H % 24) + 24) % 24;
    const s = seasonAt(H / 24);
    let P = 1013 + s.pOff, Tan = 0, RH = s.rh, W = s.wind, lift = 0, rangeMul = 1, typW = 0, cool = 0;
    // 风向（来向）向量合成
    let vx = Math.sin(s.wdir * Math.PI / 180), vy = Math.cos(s.wdir * Math.PI / 180);
    const addDir = (deg, wgt) => { vx += Math.sin(deg * Math.PI / 180) * wgt; vy += Math.cos(deg * Math.PI / 180) * wgt; };
    const night = h < 7 || h >= 20;

    for (const sys of world.systems) {
      const x = H - sys.t0;
      if (x < -sys.dur * 4 - 30 || x > sys.dur * 4 + 100) continue;
      const w = Math.exp(-Math.pow(x / sys.dur, 2));
      switch (sys.type) {
        case 'low':
          P -= 12 * sys.amp * w;
          RH += 22 * w * Math.min(1.1, sys.amp);
          lift += sys.amp * w;
          W += 4 * sys.amp * w;
          Tan += 1 * w;
          rangeMul -= 0.6 * w;
          addDir(x < 0 ? 140 : 230, 2.5 * w);
          break;
        case 'high':
          P += 9 * sys.amp * w;
          RH -= 15 * w;
          W -= 1.6 * w;
          rangeMul += 0.5 * w;
          lift -= 0.5 * w;
          cool += 1.5 * sys.amp * w;
          addDir(x < 0 ? 330 : 90, 1.2 * w);
          break;
        case 'cold_front': {
          const pre = x < 0 ? Math.exp(-Math.pow(x / (sys.dur * 2), 2)) : 0;
          const band = Math.exp(-Math.pow(x / 4, 2));
          const tail = x > 0 ? (1 - Math.exp(-x / 3)) * Math.exp(-x / 60) : 0;
          P += sys.amp * (-5 * pre + 9 * tail);
          Tan += sys.amp * (1.5 * pre - 8 * tail);
          RH += 12 * pre + 15 * band - 25 * tail;
          lift += sys.amp * 1.4 * band;
          W += sys.amp * (2 * pre + 8 * band + 3 * tail);
          rangeMul += 0.4 * tail;
          cool += 0.8 * tail * sys.amp;
          addDir(200, 2 * pre);
          addDir(355, 3 * tail + band);
          break;
        }
        case 'typhoon':
          P -= 45 * sys.amp * w;
          RH += 30 * w;
          lift += 2.2 * sys.amp * w;
          W += 26 * sys.amp * w;
          Tan -= 1.5 * w;
          rangeMul -= 0.7 * w;
          typW = Math.max(typW, w);
          addDir(x < 0 ? 50 : 190, 4 * w);
          break;
        default: break;
      }
    }

    const nRH = smoothNoise(seed, 'rh', H, 6);
    const nW = smoothNoise(seed, 'w', H, 4);
    const nT = smoothNoise(seed, 't', H, 8);
    const nP = smoothNoise(seed, 'p', H, 10);
    const nR = smoothNoise(seed, 'r', H, 3);

    let rhBase = RH + nRH * 5;
    const cloud = U.clamp((rhBase - 55) / 4.5 + Math.max(0, lift) * 3, 0, 10);
    const rangeEff = s.range * U.clamp(rangeMul, 0.3, 1.8) * (1 - 0.06 * cloud);
    let T = s.t + Tan + nT * 0.8 + (rangeEff / 2) * diurnalShape(h);
    if (night && cloud < 4 && W < 4.5) T -= cool;
    RH = U.clamp(rhBase - 9 * diurnalShape(h), 20, 100);

    let rain = 0;
    if (lift > 0.25 && RH > 82) rain = (lift - 0.25) * ((RH - 80) / 20) * 4.5 * (1 + nR * 0.35);
    // 午后对流
    let thunder = false;
    const convP = C.SEASONS[U.calMonth(Math.max(0, d))].conv;
    if (convP > 0 && U.rand01(seed, 'conv', d) < convP && h >= 14 && h <= 19 && RH > 68) {
      const peak = 3 + U.rand01(seed, 'convI', d) * 14;
      const add = peak * Math.exp(-Math.pow((h - 16.5) / 1.6, 2));
      if (add > 0.8) thunder = true;
      rain += add;
    }
    rain = Math.max(0, rain);
    if (rain < 0.05) rain = 0;
    W = Math.max(0.3, W + nW * 1.1 + (thunder ? 4 : 0));
    const fog = RH >= 96 && W < 3.8 && rain < 0.2;
    const wd = (Math.atan2(vx, vy) * 180 / Math.PI + 360) % 360;
    const sunny = h >= 6 && h <= 18 && cloud < 5 && rain === 0;
    const TG = T + (h >= 9 && h <= 16 ? (10 - cloud) * 0.5 : (night && cloud < 4 ? -2.5 : -0.5));

    const st = {
      H, day: d, hour: h,
      P: P + nP * 0.6, T, RH, W, WD: wd, cloud, rain, lift, typW, thunder, fog,
      sun: sunny ? 1 : (h >= 6 && h <= 18 && cloud < 8 && rain === 0 ? 0.4 : 0), TG,
    };
    world.hourCache.set(H, st);
    return st;
  }

  function windBucket(ms) {
    if (ms < 5.5) return 0;
    if (ms < 10.8) return 1;
    if (ms < 17.2) return 2;
    return 3;
  }
  function beaufort(ms) {
    const th = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
    let lv = 0;
    while (lv < th.length && ms >= th[lv]) lv++;
    return lv;
  }

  function classify(sum) {
    if (sum.typMax >= 0.3) return '台风外围';
    if (sum.rain >= 50) return '暴雨';
    if (sum.thunder && sum.rain >= 1) return '雷阵雨';
    if (sum.rain >= 10) return '中到大雨';
    if (sum.rain >= 0.5) return '小雨';
    if (sum.cloudDay >= 7.5) return '阴';
    if (sum.cloudDay >= 3.5) return '多云';
    return '晴';
  }

  function summarizeHours(hours, ctx) {
    let rain = 0, tmax = -99, tmin = 99, windMax = 0, typMax = 0, thunder = false, cloudSum = 0, cloudN = 0, sun = 0;
    let mRain = 0, mWind = 0, mFog = false, fog = false;
    for (const st of hours) {
      rain += st.rain;
      tmax = Math.max(tmax, st.T);
      tmin = Math.min(tmin, st.T);
      windMax = Math.max(windMax, st.W);
      typMax = Math.max(typMax, st.typW);
      if (st.thunder) thunder = true;
      if (st.hour >= 8 && st.hour <= 18) { cloudSum += st.cloud; cloudN++; }
      sun += st.sun;
      if (st.hour >= 6 && st.hour <= 9) { mRain += st.rain; mWind += st.W / 4; if (st.fog) mFog = true; }
      if (st.fog && st.hour >= 5 && st.hour <= 10) fog = true;
    }
    const sum = {
      rain: U.round(rain, 1), tmax: U.round(tmax, 1), tmin: U.round(tmin, 1), windMax: U.round(windMax, 1),
      typMax, thunder, cloudDay: cloudN ? cloudSum / cloudN : 0, sun: U.round(sun, 1), fog,
    };
    sum.phenomenon = classify(sum);
    sum.wind = windBucket(windMax);
    sum.beaufort = beaufort(windMax);
    const hz = [];
    if (C.FROST_MONTHS.indexOf(ctx.month) >= 0 && tmin <= 0.5) hz.push('frost');
    if (windMax >= 10.8 && typMax < 0.3) hz.push('gale');
    if (rain >= 50) hz.push('rainstorm');
    if (ctx.prevTmins.length && Math.max.apply(null, ctx.prevTmins) - tmin >= 8 && tmin <= 4) hz.push('coldwave');
    if (typMax >= 0.3) hz.push('typhoon');
    sum.hazards = hz;
    sum.cloudSea = ctx.prevRain >= 1 && mRain < 0.1 && mWind < 4.5 && !mFog && sum.cloudDay < 8;
    return sum;
  }

  function dayHours(world, d) {
    const arr = [];
    for (let h = 0; h < 24; h++) arr.push(hourState(world, d * 24 + h));
    return arr;
  }

  function daySummary(world, d) {
    const c = world.dayCache.get(d);
    if (c) return c;
    const prev1 = dayRaw(world, d - 1), prev2 = dayRaw(world, d - 2);
    const sum = summarizeHours(dayHours(world, d), {
      month: U.calMonth(Math.max(0, d)), prevTmins: [prev1.tmin, prev2.tmin], prevRain: prev1.rain,
    });
    sum.day = d;
    world.dayCache.set(d, sum);
    return sum;
  }
  function dayRaw(world, d) {
    let tmin = 99, rain = 0;
    for (let h = 0; h < 24; h++) { const st = hourState(world, d * 24 + h); tmin = Math.min(tmin, st.T); rain += st.rain; }
    return { tmin, rain };
  }

  function rainBetween(world, H0, H1) {
    let r = 0;
    for (let H = H0; H < H1; H++) r += hourState(world, H).rain;
    return r;
  }
  function sunBetween(world, H0, H1) {
    let s = 0;
    for (let H = H0; H < H1; H++) s += hourState(world, H).sun;
    return s;
  }

  // ---------------- 天气图快照 ----------------
  function centerPressure(world, sys) {
    const base = 1013 + seasonAt(sys.t0 / 24).pOff;
    if (sys.type === 'low') return base - 12 * sys.amp;
    if (sys.type === 'high') return base + 9 * sys.amp;
    if (sys.type === 'typhoon') return base - 45 * sys.amp;
    return null;
  }

  function mapSnapshot(world, H, horizon) {
    const items = [];
    for (const sys of world.systems) {
      const eta = sys.t0 - H;
      const back = sys.type === 'cold_front' ? -20 : -sys.dur * 1.6;
      if (eta > horizon || eta < back) continue;
      const ppm = sys.type === 'typhoon' ? MAP.typhoonPxPerHour : MAP.pxPerHour;
      const rad = sys.heading * Math.PI / 180;
      const vx = Math.sin(rad), vy = -Math.cos(rad);
      const fuzzy = eta > 24;
      const jr = U.rngFor(world.seed, 'mapj', sys.id, Math.floor(H / 12));
      const jx = fuzzy ? (jr() - 0.5) * 30 : 0, jy = fuzzy ? (jr() - 0.5) * 30 : 0;
      const x = MAP.sx - vx * eta * ppm + jx;
      const y = MAP.sy - vy * eta * ppm + jy;
      if (x < -120 || x > MAP.w + 120 || y < -120 || y > MAP.h + 120) continue;
      let cp = centerPressure(world, sys);
      if (cp !== null && fuzzy) cp += Math.round((jr() - 0.5) * 6);
      items.push({
        id: sys.id, type: sys.type, x, y, heading: sys.heading, eta, fuzzy,
        centerP: cp === null ? null : Math.round(cp), amp: sys.amp, dur: sys.dur, name: sys.name || '',
      });
    }
    return { H, horizon, items, stationP: Math.round(hourState(world, H).P), station: { x: MAP.sx, y: MAP.sy } };
  }

  // ---------------- 辅助判断（集合预报） ----------------
  function ensemble(world, d, opts) {
    opts = opts || {};
    const members = opts.members || 24;
    const spread = opts.spread || 7;
    const rng = U.rngFor(world.seed, 'ens', d, spread, opts.ampNoise || 0.2);
    const center = d * 24 + 12;
    const tally = {}, wind = [0, 0, 0, 0], hazards = {};
    let tmaxS = 0, tminS = 0, tmaxs = [], tmins = [];
    for (let i = 0; i < members; i++) {
      const sys = world.systems.filter((s) => Math.abs(s.t0 - center) < 150).map((s) => Object.assign({}, s, {
        t0: s.t0 + U.gauss(rng) * spread,
        amp: Math.max(0.2, s.amp * (1 + U.gauss(rng) * (opts.ampNoise || 0.2))),
        dur: s.dur * (1 + U.gauss(rng) * 0.1),
      }));
      const w2 = worldWithSystems(world, sys);
      const sum = daySummary(w2, d);
      tally[sum.phenomenon] = (tally[sum.phenomenon] || 0) + 1;
      wind[sum.wind]++;
      sum.hazards.forEach((h) => { hazards[h] = (hazards[h] || 0) + 1; });
      tmaxS += sum.tmax; tminS += sum.tmin; tmaxs.push(sum.tmax); tmins.push(sum.tmin);
    }
    const options = Object.keys(tally).map((k) => ({ phenomenon: k, p: tally[k] / members }))
      .sort((a, b) => b.p - a.p).slice(0, 3);
    tmaxs.sort((a, b) => a - b); tmins.sort((a, b) => a - b);
    const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(arr.length * f))];
    return {
      day: d, members, options,
      tmax: { lo: U.round(q(tmaxs, 0.2), 0), hi: U.round(q(tmaxs, 0.8), 0) },
      tmin: { lo: U.round(q(tmins, 0.2), 0), hi: U.round(q(tmins, 0.8), 0) },
      wind: wind.map((n) => n / members),
      hazards: Object.keys(hazards).map((k) => ({ id: k, p: hazards[k] / members })).filter((x) => x.p >= 0.15),
    };
  }

  // ---------------- 县台指导预报（约 65%—75% 准确） ----------------
  function guidance(world, d) {
    const act = daySummary(world, d);
    const rng = U.rngFor(world.seed, 'guide', d);
    let ph = act.phenomenon;
    if (rng() > 0.7) { const nb = C.PHENO_NEIGHBORS[ph]; ph = nb[Math.floor(rng() * nb.length)]; }
    const tmax = Math.round(act.tmax + U.gauss(rng) * 1.6);
    const tmin = Math.round(act.tmin + U.gauss(rng) * 1.6);
    let wind = act.wind;
    if (rng() > 0.72) wind = U.clamp(wind + (rng() < 0.5 ? -1 : 1), 0, 3);
    const hz = act.hazards.filter(() => rng() < 0.72);
    const month = U.calMonth(d);
    C.HAZARDS.forEach((h) => {
      if (hz.indexOf(h.id) >= 0 || act.hazards.indexOf(h.id) >= 0) return;
      if (h.id === 'typhoon' && C.SEASONS[month].sys.typhoon === 0) return;
      if (h.id === 'frost' && C.FROST_MONTHS.indexOf(month) < 0) return;
      if (rng() < 0.05) hz.push(h.id);
    });
    return { day: d, phenomenon: ph, tmax: Math.max(tmax, tmin + 1), tmin, wind, hazards: hz };
  }

  // ---------------- 周一县局过程提示（模糊趋势） ----------------
  function weeklyOutlook(world, d) {
    const tips = [];
    const names = { cold_front: '冷空气', low: '降水', typhoon: '台风' };
    for (const sys of world.systems) {
      const dd = sys.t0 / 24 - d;
      if (dd < 0 || dd >= 7) continue;
      if (sys.type === 'high') continue;
      if (sys.type !== 'typhoon' && sys.amp < 0.95) continue;
      const when = dd < 2.3 ? '前期' : dd < 4.6 ? '中期' : '后期';
      const strong = sys.type === 'low' && sys.amp > 1.3 ? '较强' : '';
      tips.push('本周' + when + '可能有一次' + strong + names[sys.type] + '过程');
    }
    return tips.length ? tips : ['本周暂无明显天气过程，注意日常观测'];
  }

  CK.weather = {
    MAP, seasonAt, generateSystems, createWorld, worldWithSystems, hourState, dayHours, daySummary,
    summarizeHours, rainBetween, sunBetween, mapSnapshot, ensemble, guidance, weeklyOutlook,
    windBucket, beaufort, classify, centerPressure,
  };
})(globalThis.CK = globalThis.CK || {});
