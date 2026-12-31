/* 守云人 · 预报评分器（按设计文档 5.2） */
(function (CK) {
  'use strict';
  const C = CK.config;
  const U = CK.util;

  function hazardWeight(id) {
    const h = C.HAZARDS.find((x) => x.id === id);
    return h ? h.w : 1;
  }

  function scorePhenomenon(fc, act) {
    if (fc === act) return { pts: 40, grade: 'hit' };
    if ((C.PHENO_NEIGHBORS[act] || []).indexOf(fc) >= 0) return { pts: 15, grade: 'near' };
    return { pts: 0, grade: 'miss' };
  }

  function scoreTemp(card, act) {
    const err = Math.max(Math.abs(card.tmax - act.tmax), Math.abs(card.tmin - act.tmin));
    if (err <= 2) return { pts: 20, grade: 'hit', err };
    if (err <= 4) return { pts: 10, grade: 'near', err };
    return { pts: 0, grade: 'miss', err };
  }

  function scoreWind(fc, act) {
    if (fc === act) return { pts: 15, grade: 'hit' };
    if (Math.abs(fc - act) === 1) return { pts: 5, grade: 'near' };
    return { pts: 0, grade: 'miss' };
  }

  function scoreHazards(list, actual) {
    const out = [];
    let pts = 0;
    const all = {};
    list.forEach((h) => { all[h] = true; });
    actual.forEach((h) => { all[h] = true; });
    Object.keys(all).forEach((h) => {
      const w = hazardWeight(h);
      const f = list.indexOf(h) >= 0, a = actual.indexOf(h) >= 0;
      let p = 0, grade;
      if (f && a) { p = 25 * w; grade = 'hit'; } else if (a) { p = -30 * w; grade = 'missed'; } else { p = -15 * w; grade = 'false'; }
      pts += p;
      out.push({ id: h, pts: p, grade });
    });
    return { pts, items: out };
  }

  /** 单日评分；返回分项、总分与 0—1 准确率 */
  function scoreCard(card, act) {
    const ph = scorePhenomenon(card.phenomenon, act.phenomenon);
    const tp = scoreTemp(card, act);
    const wd = scoreWind(card.wind, act.wind);
    const hz = scoreHazards(card.hazards || [], act.hazards || []);
    const total = ph.pts + tp.pts + wd.pts + hz.pts;
    const max = 75 + (act.hazards || []).reduce((s, h) => s + 25 * hazardWeight(h), 0);
    const acc = U.clamp(total / max, 0, 1);
    return { phenomenon: ph, temp: tp, wind: wd, hazards: hz, total, max, acc };
  }

  function isRainy(ph) { return C.RAINY.indexOf(ph) >= 0; }

  /** 空白预报（未发布）按 0 分计 */
  function missingScore(act) {
    const max = 75 + (act.hazards || []).reduce((s, h) => s + 25 * hazardWeight(h), 0);
    const missedPts = (act.hazards || []).reduce((s, h) => s - 30 * hazardWeight(h), 0);
    return { missing: true, total: missedPts, max, acc: 0, phenomenon: { pts: 0, grade: 'miss' }, temp: { pts: 0, grade: 'miss' }, wind: { pts: 0, grade: 'miss' }, hazards: { pts: missedPts, items: (act.hazards || []).map((h) => ({ id: h, pts: -30 * hazardWeight(h), grade: 'missed' })) } };
  }

  CK.forecast = { hazardWeight, scorePhenomenon, scoreTemp, scoreWind, scoreHazards, scoreCard, isRainy, missingScore };
})(globalThis.CK = globalThis.CK || {});
