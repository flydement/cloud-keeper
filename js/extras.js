/* 守云人 · 扩展玩法：员工招聘、山路塌方、大雾封山、随机事件、长期报告、区域中心 */
(function (CK) {
  'use strict';
  const U = CK.util, C = CK.config, W = CK.weather, O = CK.observe, F = CK.forecast, G = CK.game;
  const H = G.hooks, A = G.api;

  function staffDef(id) { return C.STAFF.find((s) => s.id === id); }
  function hasRole(state, role) { return !!(state.staff && state.staff[role]); }

  // ---------------- 员工 ----------------
  function hire(state, id) {
    const def = staffDef(id);
    if (!def) return A.fail('没有这个人');
    state.staff = state.staff || {};
    if (state.staff[def.role]) return A.fail(def.roleName + '已经有人了');
    if (def.needRank && state.rank < def.needRank) return A.fail('需要先升到' + C.RANKS[def.needRank - 1].name);
    if (def.fromDay && state.day < def.fromDay) return A.fail(def.name + '第 ' + (def.fromDay + 1) + ' 天后才有空');
    state.staff[def.role] = { id: def.id, since: state.day, exp: 0 };
    if (def.role === 'logistics') state.staffSupplyDiscount = 300;
    A.msg(state, def.name + '上山报到了：' + def.desc + '。', 'staff', def.name);
    return A.ok('聘用了' + def.roleName + def.name + '，月薪 ' + U.money(def.salary));
  }

  function dismiss(state, role) {
    if (!hasRole(state, role)) return A.fail('这个岗位没有人');
    const def = staffDef(state.staff[role].id);
    delete state.staff[role];
    if (role === 'logistics') state.staffSupplyDiscount = 0;
    return A.ok(def.name + '下山了');
  }

  /** 小雅的参考预报：集合推演的最可能结果，再带一点人为误差 */
  function referenceForecast(state, world) {
    const st = state.staff.forecaster;
    const d = state.day + 1;
    const e = W.ensemble(world, d, { spread: 9, members: 16, ampNoise: 0.3 });
    const rng = U.rngFor(state.seed, 'xiaoya', d);
    const errP = Math.max(0.2, 0.38 - st.exp * 0.002);
    let ph = e.options[0].phenomenon;
    if (rng() < errP) { const nb = C.PHENO_NEIGHBORS[ph]; ph = nb[Math.floor(rng() * nb.length)]; }
    const tmax = Math.round((e.tmax.lo + e.tmax.hi) / 2 + (rng() - 0.5) * 5);
    const tmin = Math.round((e.tmin.lo + e.tmin.hi) / 2 + (rng() - 0.5) * 5);
    let wind = e.wind.indexOf(Math.max.apply(null, e.wind));
    const hazards = e.hazards.filter((h) => h.p >= 0.4).map((h) => h.id);
    st.exp++;
    state.reference = { day: d, phenomenon: ph, tmax: Math.max(tmax, tmin + 1), tmin, wind, hazards };
    A.msg(state, '小雅交来了明天的参考预报。', 'staff', '小雅');
  }

  /** 阿勇：早上自动巡检、修一台、校准一台 */
  function maintRound(state) {
    const found = [];
    Object.values(state.instruments).forEach((inst) => {
      if (inst.health !== 'ok' && !inst.known) { inst.known = true; found.push(O.instrumentDef(inst.id).name + G.healthName(inst.health)); }
    });
    if (found.length) A.msg(state, '阿勇巡检发现：' + found.join('；') + '。', 'staff', '阿勇');
    const broken = Object.values(state.instruments).find((i) => i.health !== 'ok' && i.known);
    if (broken && state.funds >= 50) {
      A.addExpense(state, 'repair', 50);
      if (U.rand01(state.seed, 'ayong', broken.id, state.day) < 0.85) {
        O.repair(broken, state.day);
        A.msg(state, '阿勇换了零件，' + O.instrumentDef(broken.id).name + '修好了。', 'staff', '阿勇');
      }
      return;
    }
    let best = null, left = 99;
    C.INSTRUMENTS.forEach((def) => {
      const inst = state.instruments[def.id];
      const l = def.calDays - (state.day - inst.lastCal);
      if (inst.health === 'ok' && l <= 2 && l < left) { left = l; best = def; }
    });
    if (best && state.funds >= best.calCost) {
      A.addExpense(state, 'calibration', best.calCost);
      O.calibrate(state.instruments[best.id], state.day);
      A.msg(state, '阿勇校准了' + best.name + '。', 'staff', '阿勇');
    }
  }

  // ---------------- 钩子 ----------------
  H.checkpoint.push((state, world, cp) => {
    if (cp === 390 && hasRole(state, 'maint')) maintRound(state);
    if (cp === 960 && hasRole(state, 'forecaster')) referenceForecast(state, world);
  });

  H.morning.push((state, world, d) => {
    const lv = A.repLevel(state);
    const today = W.daySummary(world, d);
    const m = U.calMonth(d);
    const r = (tag) => U.rand01(state.seed, tag, d);
    if (state.reference && state.reference.day < d) state.reference = null;
    // 大雾封山
    if ([11, 12, 1, 2, 3, 4].indexOf(m) >= 0 && today.fog && !state.flags['fog' + U.monthIndex(d)] && r('fogseal') < 0.5 && d > 6) {
      state.flags['fog' + U.monthIndex(d)] = true;
      if (hasRole(state, 'logistics')) A.msg(state, '大雾封山，老马早备好了一周的米面菜。', 'staff', '老马');
      else A.pushModal(state, {
        id: 'fogSeal', title: '大雾封山', body: '浓雾锁了山路，补给车下不来。冰箱里只剩两棵白菜和半袋米。',
        choices: [{ label: '精打细算撑几天（小陆心情 −10）', fx: 'fogTight' }, { label: '请县局用无人机送菜（¥200）', fx: 'fogDrone' }],
      });
    }
    // 记者采访
    if (lv >= 3 && !state.flags.reporter && r('reporter') < 0.15) {
      state.flags.reporter = true;
      A.pushModal(state, {
        id: 'reporter', title: '记者上山', body: '市电视台想拍一期“守云人”：山顶守站的日常。也许会问一句：“报不准怎么办？”',
        choices: [{ label: '欣然接受，带他们看观测场', fx: 'reporterYes' }, { label: '婉拒，专心守站', fx: 'none' }],
      });
    }
    // 观测技能竞赛
    if (m === 9 && U.dayOfMonth(d) === 10 && state.assistant.hired && !state.flags['contest' + Math.floor(d / 360)]) {
      state.flags['contest' + Math.floor(d / 360)] = true;
      A.pushModal(state, {
        id: 'contest', title: '县局观测技能竞赛', body: '县局举办观测技能竞赛，各站派一人参加，要下山两天。小陆现在 ' + state.assistant.skill + ' 级。',
        choices: [{ label: '派小陆去比赛', fx: 'contestGo' }, { label: '站里离不开人，不去了', fx: 'none' }],
      });
    }
    // 研学团（周六，有科普教室）
    if (state.upgrades.classroom && U.weekday(d) === 5 && r('school') < 0.45) {
      A.pushModal(state, {
        id: 'schoolGroup', title: '研学团上山', body: '30 名小学生想下午来参观观测场，收费 ¥800。今天的天气你心里有数吗？',
        choices: [{ label: '下午接待（占用午时段）', fx: 'schoolYes' }, { label: '天气不稳，改天再来', fx: 'none' }],
      });
    }
    // 专家驻站
    if (state.rank >= 3 && !state.flags.expertAsked) {
      state.flags.expertAsked = true;
      A.pushModal(state, {
        id: 'expert', title: '大学气象团队想驻站', body: '省城大学的气象团队想在望海岭做课题，带来 ¥5,000 经费和新算法，条件是数据共享。',
        choices: [{ label: '欢迎！数据大家一起用', fx: 'expertYes' }, { label: '数据要自己管，谢绝', fx: 'none' }],
      });
    }
    // 保险数据证明
    if (d >= 30 && r('insure') < 0.035) {
      const cand = [];
      for (let k = d - 20; k < d - 1; k++) if (k >= 0 && W.daySummary(world, k).rain >= 10) cand.push(k);
      if (cand.length) {
        const k = cand[Math.floor(r('insureK') * cand.length)];
        const rec = state.dataDaily.find((x) => x.day === k);
        const fee = 500 + Math.round(r('insureF') * 15) * 100;
        A.pushModal(state, {
          id: 'insurance', day: k, fee, title: '保险公司来函', body: '山下一户茶园 ' + U.dateLabel(k) + ' 遭了雨灾，保险公司想请你出具当天的降水数据证明，报酬 ' + U.money(fee) + '。' +
            (rec && rec.recorded === 3 ? '\n当天三次观测都在。' : '\n当天的观测有缺测。'),
          choices: rec && rec.recorded === 3 ? [{ label: '出具数据证明', fx: 'insureYes' }, { label: '不接', fx: 'none' }] : [{ label: '数据不全，只能婉拒', fx: 'none' }],
        });
      }
    }
  });

  H.endOfDay.push((state, world, d, sum) => {
    const storm = sum.hazards.indexOf('rainstorm') >= 0 || sum.hazards.indexOf('typhoon') >= 0;
    if (storm && !G.roadBlocked(state) && U.rand01(state.seed, 'slide', d) < 0.5 * (state.upgrades.roadGuard ? 0.3 : 1)) {
      const fast = hasRole(state, 'logistics');
      state.roadBlockedUntil = d + (fast ? 1 : 3);
      A.pushModal(state, {
        id: 'landslide', title: '山路塌方', body: '半山腰塌了一段，补给车、师傅和客户都上不来，' + (fast ? '老马说明天就能清通。' : '自然清通要等 3 天。'),
        choices: fast ? [{ label: '交给老马', fx: 'none' }] : [{ label: '请挖机清障（¥800，今天就通）', fx: 'clearRoad' }, { label: '等着吧', fx: 'none' }],
      });
    }
    if (state.roadBlockedUntil === d) A.msg(state, '山路清通了。', 'good', '站务');
  });

  H.verify.push((state, world, d, act) => {
    const t = state.trends && state.trends[d];
    if (!t) return;
    const hit = t.rain === F.isRainy(act.phenomenon);
    state.stats.trendHit = (state.stats.trendHit || 0) + (hit ? 1 : 0);
    state.stats.trendTotal = (state.stats.trendTotal || 0) + 1;
    if (U.isWeekend(d)) {
      ['wedding', 'scenic'].forEach((id) => { if (state.clients[id].status === 'active') A.changeTrust(state, id, hit ? 1.5 : -1); });
    }
    delete state.trends[d];
  });

  H.monthly.push((state) => {
    // 员工工资
    Object.keys(state.staff || {}).forEach((role) => A.addExpense(state, 'staff', staffDef(state.staff[role].id).salary));
    // 长期报告：数据完整的月份，给每家客户卖一份月报
    const comp = A.windowStats(state, 30).completeness;
    const n = A.activeClients(state).length;
    if (comp >= 0.85 && n) {
      A.addIncome(state, 'reports', 150 * n);
      A.msg(state, '本月数据完整，向 ' + n + ' 家客户出售月报，收入 ' + U.money(150 * n) + '。', 'good', '站务');
    }
    if (state.upgrades.classroom) A.addRep(state, 1);
    // 区域气象中心
    const weeks = state.weekReports.slice(-4);
    const avg = weeks.length ? weeks.reduce((x, w) => x + w.score, 0) / weeks.length : 0;
    if (state.rank === 3 && state.upgrades.autoStation && state.upgrades.midStation && weeks.length >= 4 && avg >= 0.8) {
      state.rank = 4;
      A.pushModal(state, { id: 'rankUp', title: '升级为区域气象中心', body: '主站与山腰站双站运行，近 4 周考核均分 ' + Math.round(avg * 100) + '%。望海岭成为区域气象中心。', choices: [{ label: '守好这片山', fx: 'none' }] });
    }
  });

  // ---------------- 弹窗效果 ----------------
  Object.assign(H.fx, {
    fogTight: (state) => { state.assistant.morale = U.clamp(state.assistant.morale - 10, 0, 100); return A.ok('白菜炖白菜，撑过去了'); },
    fogDrone: (state) => { A.addExpense(state, 'supply', 200); return A.ok('无人机穿过雾送来了蔬菜和鸡蛋'); },
    reporterYes: (state) => {
      const acc = A.windowStats(state, 7).forecastAcc;
      if (acc >= 0.6) { A.addRep(state, 4); return A.ok('节目播出，山下人都认得望海岭站了'); }
      A.addRep(state, 1);
      return A.ok('被问到“报不准怎么办”，你老实说了这周的失误。观众觉得挺真实');
    },
    contestGo: (state) => {
      const a = state.assistant;
      a.awayUntil = state.day + 1;
      const p = 0.2 + a.skill * 0.15;
      if (U.rand01(state.seed, 'contest', state.day) < p) { A.addIncome(state, 'award', 2000); A.addRep(state, 3); a.morale = U.clamp(a.morale + 20, 0, 100); return A.ok('小陆拿了一等奖！奖金 ¥2,000'); }
      a.morale = U.clamp(a.morale + 8, 0, 100);
      return A.ok('小陆没拿到名次，但学了不少');
    },
    schoolYes: (state, world) => {
      A.useSlotAt(state, 1, '接待研学团');
      A.addIncome(state, 'classroom', 800);
      if (F.isRainy(W.daySummary(world, state.day).phenomenon)) { A.addRep(state, -1); A.msg(state, '下午下起了雨，孩子们挤在站房里，家长有些抱怨。', 'warn', '研学团'); }
      else A.addRep(state, 0.5);
      return A.ok('下午接待了研学团，收入 ¥800');
    },
    expertYes: (state) => { state.flags.expert = true; A.addIncome(state, 'award', 5000); return A.ok('专家团队驻站，辅助判断更集中了'); },
    insureYes: (state, world, m) => { A.addIncome(state, 'reports', m.fee); return A.ok('出具了数据证明，收入 ' + U.money(m.fee)); },
    clearRoad: (state) => {
      if (state.funds < 800) return A.fail('资金不足，只能等');
      A.addExpense(state, 'repair', 800);
      state.roadBlockedUntil = state.day - 1;
      return A.ok('挖机连夜清障，山路通了');
    },
  });

  G.hire = hire;
  G.dismiss = dismiss;
  G.hasRole = hasRole;
})(globalThis.CK = globalThis.CK || {});
