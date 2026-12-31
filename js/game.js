/* 守云人 · 游戏状态、时间推进、结算与事件（纯逻辑，不依赖 DOM） */
(function (CK) {
  'use strict';
  const U = CK.util;
  const C = CK.config;
  const W = CK.weather;
  const O = CK.observe;
  const F = CK.forecast;

  const CHECKPOINTS = [390, 420, 480, 720, 840, 960, 1080, 1140, 1200, 1230, 1440];
  const SAVE_VERSION = 1;
  const CLIENT_CARES = {};
  C.CLIENTS.forEach((c) => { CLIENT_CARES[c.id] = c.cares; });
  const YEAR_DAYS = 360;
  // 扩展模块（员工、道路、随机事件等）通过钩子接入
  const hooks = { morning: [], checkpoint: [], verify: [], endOfDay: [], monthly: [], fx: {}, newGame: [] };
  function runHooks(name) { const args = Array.prototype.slice.call(arguments, 1); hooks[name].forEach((f) => f.apply(null, args)); }

  // ---------------- 创建 ----------------
  function newGame(seed) {
    if (seed === undefined || seed === null) seed = Math.floor(Math.random() * 1e9);
    const clients = {};
    C.CLIENTS.forEach((c) => {
      clients[c.id] = { status: 'none', trust: 50, since: null, offeredDay: null, visitedWeek: -1, stats: emptyClientStats(), lights: [] };
    });
    return {
      version: SAVE_VERSION, seed, day: 0, minute: 360, paused: true, speed: 1, autoPause: true,
      funds: C.START.funds, reputation: 0, rank: 1,
      instruments: O.createInstruments(seed),
      upgrades: {},
      assistant: { name: '小陆', hired: true, salary: 3000, skill: 1, exp: 0, morale: 80, awayUntil: -1, delegate: { o07: false, o14: false, o20: false, balloon: false } },
      obsToday: {}, neighborToday: {}, lastValues: {}, obsLog: [], dataDaily: [],
      balloonsToday: {}, lastBalloonH: -999, balloonLostToday: false,
      map: null, slots: {}, forecasts: {}, results: [], warnings: [], guidance: null, assist: null,
      clients, messages: [], ledger: { month: 0, income: {}, expense: {} }, monthReports: [], weekReports: [],
      modals: [], flags: {}, countyAllocMonth: -1, pendingRepairs: [], tips: [], drainageChecked: false, powerSafe: false,
      stats: { balloons: 0, warningsHit: 0, warningsFalse: 0, majorWarned: 0, majorMissed: 0 },
      seenTabs: {},
    };
  }
  function newGameWithHooks(seed) {
    const s = newGame(seed);
    runHooks('newGame', s);
    return s;
  }

  function emptyClientStats() {
    return { hzHit: 0, hzMiss: 0, hzFalse: 0, wkHit: 0, wkTotal: 0, days: 0 };
  }

  // ---------------- 工具 ----------------
  function hourNow(state) { return state.day * 24 + Math.floor(state.minute / 60); }
  function phaseIdx(minute) { const h = minute / 60; return h < 13 ? 0 : h < 19 ? 1 : 2; }
  function msg(state, text, kind, who) {
    state.messages.push({ day: state.day, minute: Math.floor(state.minute), text, kind: kind || 'info', who: who || '' });
    if (state.messages.length > 160) state.messages.splice(0, state.messages.length - 160);
  }
  function addIncome(state, key, amt) {
    state.funds += amt;
    state.ledger.income[key] = (state.ledger.income[key] || 0) + amt;
  }
  function addExpense(state, key, amt) {
    state.funds -= amt;
    state.ledger.expense[key] = (state.ledger.expense[key] || 0) + amt;
  }
  function repLevel(state) {
    let lv = 0;
    C.REP_LEVELS.forEach((th, i) => { if (state.reputation >= th) lv = i; });
    return lv;
  }
  function addRep(state, v) { state.reputation = U.clamp(state.reputation + v, 0, 120); }
  function assistantAvailable(state) { const a = state.assistant; return a.hired && a.awayUntil < state.day; }
  function assistantErr(state) {
    const a = state.assistant;
    return Math.max(0.03, 0.11 - a.skill * 0.015) + (a.morale < 30 ? 0.05 : 0);
  }
  function outageToday(state) { return state.outage && state.outage.from <= state.day && state.outage.until >= state.day; }
  function powerDown(state) { return outageToday(state) && !state.upgrades.generator; }
  function commsDown(state) { return outageToday(state) && !state.upgrades.satPhone; }

  function startOutage(state, world, d) {
    if (outageToday(state)) return;
    const sum = W.daySummary(world, d);
    let p = 0;
    if (sum.hazards.indexOf('typhoon') >= 0) p = 0.8;
    else if (sum.hazards.indexOf('rainstorm') >= 0 && sum.windMax >= 13.9) p = 0.45;
    else if (sum.windMax >= 17.2) p = 0.3;
    if (!p || U.rand01(state.seed, 'outage', d) >= p) return;
    state.outage = { from: d, until: d + (sum.hazards.indexOf('typhoon') >= 0 ? 1 : 0) };
    const notes = [];
    notes.push(state.upgrades.generator ? '备用发电机已启动，自动站和上报照常' : '自动站停摆，读数只能手抄，上报会延迟');
    notes.push(state.upgrades.satPhone ? '卫星电话可用，预报和预警照常发出' : '通信中断，今天发不出预报和预警');
    msg(state, '风雨打断了山上的电线，市电中断。' + notes.join('；') + '。', 'warn', '站务');
  }

  function roadBlocked(state) { return (state.roadBlockedUntil === undefined ? -1 : state.roadBlockedUntil) >= state.day; }

  function activeClients(state) { return C.CLIENTS.filter((c) => state.clients[c.id].status === 'active'); }
  function pushModal(state, m) { state.modals.push(m); }
  function nodeByKey(k) { return C.OBS_NODES.find((n) => n.key === k); }
  function nodeOpen(state, node) { return state.minute >= node.hour * 60 && state.minute < node.close * 60; }
  function balloonWindow(state, slot) { return state.minute >= slot.from * 60 && state.minute < slot.to * 60; }

  // ---------------- 时间推进 ----------------
  function advance(state, world, minutes) {
    let remaining = minutes;
    let guard = 0;
    while (remaining > 1e-9 && !state.paused && !state.modals.length && guard++ < 200) {
      const next = CHECKPOINTS.find((c) => c > state.minute + 1e-9);
      const step = Math.min(remaining, next - state.minute);
      state.minute += step;
      remaining -= step;
      if (state.minute >= next - 1e-9) {
        state.minute = next;
        runCheckpoint(state, world, next);
      }
    }
  }

  /** 快进到下一个检查点（用于“跳过”按钮与测试） */
  function skipToNext(state, world) {
    const next = CHECKPOINTS.find((c) => c > state.minute + 1e-9);
    state.minute = next;
    runCheckpoint(state, world, next);
  }

  function runCheckpoint(state, world, cp) {
    switch (cp) {
      case 390: morningBroadcast(state, world); break;
      case 420: openNode(state, world, 'o07'); autoBalloon(state, world, 'am'); break;
      case 480: updateMap(state, world); break;
      case 720: closeNode(state, 'o07'); break;
      case 840: openNode(state, world, 'o14'); break;
      case 960: issueGuidance(state, world); break;
      case 1080: closeNode(state, 'o14'); break;
      case 1140: autoBalloon(state, world, 'pm'); break;
      case 1200: openNode(state, world, 'o20'); updateMap(state, world); break;
      case 1230: verifyDay(state, world, state.day); forecastDue(state); break;
      case 1440: closeNode(state, 'o20'); endOfDay(state, world); break;
      default: break;
    }
    runHooks('checkpoint', state, world, cp);
  }

  // ---------------- 06:30 ----------------
  function morningBroadcast(state, world) {
    const d = state.day;
    if (d === 0 && !state.flags.intro) {
      state.flags.intro = true;
      pushModal(state, {
        id: 'intro', title: '欢迎来到望海岭气象站',
        body: '赵科长：小同志，望海岭站交给你了。海拔 1,400 米，1 间旧站房，6 台老仪器，还有观测员小陆。\n每天 07、14、20 时记录观测，20:30 前发布明天的预报。第二天同一时刻，天会告诉你报得准不准。\n山下的茶农、婚庆、景区会慢慢找上门。报准一次，他们就多信你一分。',
        choices: [{ label: '开始守站', fx: 'none' }],
      });
    }
    const card = state.forecasts[d];
    if (card && activeClients(state).length) {
      msg(state, '06:30 广播已推送：' + describeCard(card) + (card.advice ? '（附农事/出行建议）' : ''), 'broadcast', '站务');
    }
    if (U.weekday(d) === 0) {
      W.weeklyOutlook(world, d).forEach((t) => msg(state, '县局周一提示：' + t + '。', 'county', '赵科长'));
    }
    if (U.weekday(d) === 2) msg(state, '今天是设备巡检日，县局可能远程抽查数据完整率。', 'county', '赵科长');
    if (U.weekday(d) === 4 && (state.clients.wedding.status === 'active' || state.clients.scenic.status === 'active')) {
      msg(state, '周五了：今晚发布的是周六预报，婚庆和景区都在等。', 'tip', '小陆');
    }
    startOutage(state, world, d);
    runHooks('morning', state, world, d);
    // 客户签约机会
    C.CLIENTS.forEach((c) => {
      const cs = state.clients[c.id];
      const reOffer = cs.status === 'declined' && d - cs.offeredDay >= 3;
      const repOk = !c.needRep || repLevel(state) >= c.needRep || d >= c.offerDay + 5;
      const rankOk = !c.needRank || state.rank >= c.needRank;
      if ((cs.status === 'none' && d >= c.offerDay && repOk && rankOk) || reOffer) {
        cs.status = 'offered';
        cs.offeredDay = d;
        pushModal(state, {
          id: 'offer', client: c.id, title: c.name + ' · ' + c.contact + '来电',
          body: c.lines.offer + '\n\n需求：' + c.need + '\n月服务费：' + U.money(c.fee) + '\n续约门槛：' + c.metricName + ' ≥' + Math.round(c.threshold * 100) + '%',
          choices: [{ label: '签约', fx: 'sign' }, { label: '再考虑几天', fx: 'decline' }],
        });
      }
    });
    // 大过程前县局通知：强降水提前 2 天、台风提前 3 天
    world.systems.forEach((sys) => {
      const sd = Math.floor(sys.t0 / 24);
      if (sys.type === 'typhoon' && d === sd - 3 && !state.flags['prep' + sys.id]) {
        state.flags['prep' + sys.id] = true;
        pushModal(state, {
          id: 'typhoonPrep', sys: sys.id, title: '县局通知：台风“' + sys.name + '”',
          body: '赵科长：台风“' + sys.name + '”正在东南洋面向西北移动，3 天后前后可能影响我县。\n台风夜最怕三件事：断电、断网、仪器被吹坏。\n预警发得早、发得准是底线。',
          choices: [{ label: '加固风杆、备好油料（占用今天午时段，¥300）', fx: 'prepTyphoon' }, { label: '先盯着天气图，回头再说', fx: 'none' }],
        });
      }
    });
    const storm = world.systems.find((s) => s.type === 'low' && s.amp >= 1.5 && Math.floor(s.t0 / 24) - 2 === d);
    if (storm && !state.flags['prep' + storm.id]) {
      state.flags['prep' + storm.id] = true;
      state.flags.stormPrep = true;
      pushModal(state, {
        id: 'stormPrep', title: '县局通知：强降水过程',
        body: '赵科长：后天前后可能有一次较强降水，望海岭在迎风坡，雨量可能偏大。观测场排水沟去年就堵过，仪器电源也要注意。\n预警发得早、发得准，县里记你一功。',
        choices: [{ label: '检查排水、断开非必要电源（占用今天午时段）', fx: 'prepStorm' }, { label: '先观察，回头再说', fx: 'none' }],
      });
    }
    if (d >= 10 && !state.flags.notebook && U.rand01(state.seed, 'notebook', d) < 0.12) {
      state.flags.notebook = true;
      pushModal(state, {
        id: 'notebook', title: '旧档案里的手绘天气图',
        body: '整理旧档案时，小陆翻出一本 30 年前的观测记录本，扉页写着“周工”。里面有一张手绘天气图，铅笔圈着一行字：“冷锋过后转晴无风，夜半必霜。”',
        choices: [{ label: '仔细翻看，记下经验', fx: 'notebook' }],
      });
    }
    if (state.assistant.hired && state.assistant.morale < 25 && !state.flags['lonely' + U.monthIndex(d)]) {
      state.flags['lonely' + U.monthIndex(d)] = true;
      pushModal(state, {
        id: 'lonely', title: '小陆想下山',
        body: '小陆：站长，山上一个多月了，夜班连着熬，手机信号还时有时无……我有点想家。',
        choices: [{ label: '放他下山休两天', fx: 'leave' }, { label: '每月加薪 ¥500', fx: 'raise' }, { label: '陪他聊聊，一起看晚霞', fx: 'chat' }],
      });
    }
  }

  function describeCard(card) {
    const hz = (card.hazards || []).map((h) => C.HAZARDS.find((x) => x.id === h).name);
    return card.phenomenon + ' ' + card.tmin + '～' + card.tmax + '℃ 风力' + C.WIND_BUCKETS[card.wind] + (hz.length ? ' ⚠' + hz.join('、') : '');
  }

  // ---------------- 观测节点 ----------------
  function openNode(state, world, key) {
    const node = nodeByKey(key);
    state.neighborToday[key] = O.neighborValues(world, state.day, node, state.seed);
    if (state.upgrades.autoStation && !powerDown(state)) {
      commitRecord(state, O.takeObservation(state, world, node, 'auto'));
      return;
    }
    if (state.assistant.delegate[key] && assistantAvailable(state)) {
      const rec = O.takeObservation(state, world, node, 'assistant', { assistantErr: assistantErr(state) });
      commitRecord(state, rec);
      gainAssistantExp(state);
      return;
    }
    msg(state, node.label + '时间到，请到观测场记录读数。', 'task', '提醒');
    autoPauseNow(state);
  }

  function commitRecord(state, rec) {
    const node = nodeByKey(rec.node);
    rec.onTime = rec.minute < node.hour * 60 + 120 && !commsDown(state);
    state.obsToday[rec.node] = rec;
    Object.keys(rec.values).forEach((k) => {
      if (!state.lastValues[k]) state.lastValues[k] = [];
      state.lastValues[k].push(rec.values[k]);
      if (state.lastValues[k].length > 4) state.lastValues[k].shift();
    });
    state.obsLog.push(rec);
    if (state.obsLog.length > 45) state.obsLog.shift();
  }

  function gainAssistantExp(state) {
    const a = state.assistant;
    a.exp++;
    a.morale = U.clamp(a.morale - 0.6, 0, 100);
    if (a.skill < 5 && a.exp >= a.skill * 15) {
      a.exp = 0;
      a.skill++;
      msg(state, '小陆观测技能提升到 ' + a.skill + ' 级，录入错误更少了。', 'staff', '小陆');
    }
  }

  function closeNode(state, key) {
    if (!state.obsToday[key]) {
      const node = nodeByKey(key);
      state.obsToday[key] = { day: state.day, node: key, missing: true, values: {}, correct: {}, flags: [] };
      msg(state, node.label + '未记录，数据缺测，完整率下降。', 'warn', '质控');
    }
  }

  function recordObs(state, world, key) {
    const node = nodeByKey(key);
    if (!node) return fail('没有这个观测节点');
    if (state.obsToday[key]) return fail('本节点已记录');
    if (!nodeOpen(state, node)) return fail(node.label + '的记录窗口为 ' + node.hour + ':00—' + node.close + ':00');
    const rec = O.takeObservation(state, world, node, 'player');
    commitRecord(state, rec);
    state.flags['rec_' + key] = true;
    autoResume(state);
    return ok(node.label + '已记录并上报' + (rec.onTime ? '' : '（超过 2 小时，记为迟报）'), rec);
  }

  function autoPauseNow(state) {
    if (!state.autoPause) return;
    state.paused = true;
    state.autoPaused = true;
  }
  function autoResume(state) {
    if (state.autoPaused) { state.paused = false; state.autoPaused = false; }
  }
  function setRunning(state, run) {
    state.paused = !run;
    state.autoPaused = false;
  }

  function ok(text, data) { return { ok: true, msg: text, data }; }
  function fail(text) { return { ok: false, msg: text }; }

  // ---------------- 探空气球 ----------------
  function launchBalloon(state, world, slotKey, by) {
    const slot = C.BALLOON.slots.find((s) => s.key === slotKey);
    if (!slot) return fail('没有这个放球时次');
    if (state.balloonsToday[slotKey]) return fail('本时次已放球');
    if (!balloonWindow(state, slot)) return fail(slot.label + '窗口为 ' + slot.from + ':00—' + slot.to + ':00');
    if (state.funds < C.BALLOON.cost) return fail('资金不足，买不起气球和氦气');
    addExpense(state, 'balloon', C.BALLOON.cost);
    state.stats.balloons++;
    const H = hourNow(state);
    const st = W.hourState(world, H);
    const lost = st.W >= 9 && U.rand01(state.seed, 'blost', state.day, slotKey) < 0.5;
    state.balloonsToday[slotKey] = { lost, by: by || 'player' };
    if (lost) {
      pushModal(state, {
        id: 'balloonLost', slot: slotKey, title: '探空气球失踪',
        body: '风太大，气球刚出放球房就被吹偏，信号很快断了。要不要沿着山脊追一追？',
        choices: [{ label: '追！（占用当前时段，约六成找回数据）', fx: 'chaseBalloon' }, { label: '认损，这次高空数据缺失', fx: 'none' }],
      });
      return ok('气球升空后信号中断');
    }
    state.lastBalloonH = H;
    updateMap(state, world, H);
    state.flags.balloon = true;
    return ok('探空气球升空，高空温湿压风已纳入天气图（视野延伸到 48 小时）');
  }

  function autoBalloon(state, world, slotKey) {
    if (state.assistant.delegate.balloon && assistantAvailable(state) && state.funds >= C.BALLOON.cost) {
      const r = launchBalloon(state, world, slotKey, 'assistant');
      if (r.ok) msg(state, '小陆放了探空气球：' + r.msg, 'staff', '小陆');
    }
  }

  function updateMap(state, world, H) {
    H = H === undefined ? hourNow(state) : H;
    const horizon = H - state.lastBalloonH <= 13 ? 48 : 24;
    state.map = { H, horizon };
  }

  // ---------------- 时段行动 ----------------
  function useSlot(state, label, requirePhase) {
    if (state.minute < 360) return fail('天还没亮');
    const p = phaseIdx(state.minute);
    if (requirePhase !== undefined && p !== requirePhase) return fail('这件事需要在' + C.PHASES[requirePhase].name + '时段做');
    if (state.slots[p]) return fail('本时段已安排：' + state.slots[p]);
    state.slots[p] = label;
    return ok('');
  }

  function calibrate(state, id) {
    const inst = state.instruments[id];
    const def = O.instrumentDef(id);
    if (!inst) return fail('没有这台仪器');
    if (inst.health === 'dead' || inst.health === 'stuck') return fail('仪器故障，需要先维修');
    if (state.funds < def.calCost) return fail('资金不足');
    const s = useSlot(state, '校准' + def.name);
    if (!s.ok) return s;
    addExpense(state, 'calibration', def.calCost);
    const r = O.calibrate(inst, state.day);
    state.flags.calibrated = true;
    return ok(def.name + '校准完成' + (r === 'fixed' ? '，发现并修正了明显偏差' : ''));
  }

  function inspect(state) {
    const s = useSlot(state, '巡检全部仪器');
    if (!s.ok) return s;
    const found = [];
    Object.values(state.instruments).forEach((inst) => {
      if (inst.health !== 'ok') { inst.known = true; found.push(O.instrumentDef(inst.id).name + healthName(inst.health)); }
    });
    state.flags.inspected = true;
    return ok(found.length ? '巡检发现：' + found.join('；') : '巡检完毕，所有仪器工作正常');
  }

  function healthName(h) { return { ok: '正常', stuck: '读数卡死', bias: '读数偏差', dead: '无读数' }[h]; }

  function repairHire(state, id) {
    const inst = state.instruments[id];
    if (!inst || inst.health === 'ok') return fail('这台仪器不需要维修');
    if (roadBlocked(state)) return fail('山路断了，师傅上不来');
    if (state.funds < 300) return fail('资金不足');
    addExpense(state, 'repair', 300);
    O.repair(inst, state.day);
    return ok('山下师傅上山修好了' + O.instrumentDef(id).name);
  }

  function repairCounty(state, id) {
    const inst = state.instruments[id];
    if (!inst || inst.health === 'ok') return fail('这台仪器不需要维修');
    const m = U.monthIndex(state.day);
    if (state.countyAllocMonth === m) return fail('本月县局调拨次数已用完');
    state.countyAllocMonth = m;
    state.pendingRepairs.push(id);
    return ok('县局同意调拨一台旧设备，明天早上送到');
  }

  function repairSelf(state, id) {
    const inst = state.instruments[id];
    if (!inst || inst.health === 'ok') return fail('这台仪器不需要维修');
    const s = useSlot(state, '自修' + O.instrumentDef(id).name);
    if (!s.ok) return s;
    const p = 0.55 + (state.assistant.skill >= 3 ? 0.1 : 0);
    if (U.rand01(state.seed, 'selfrep', id, state.day, state.minute) < p) {
      O.repair(inst, state.day);
      return ok('拆开清理、换了根线，' + O.instrumentDef(id).name + '恢复正常');
    }
    inst.known = true;
    return ok('折腾了半天没修好，看来得请师傅或申请调拨');
  }

  function buyInstrument(state, id) {
    const def = O.instrumentDef(id);
    if (state.funds < def.price) return fail('资金不足');
    addExpense(state, 'equipment', def.price);
    state.instruments[id] = O.newInstrument(def, () => 0.5, state.day, false);
    state.instruments[id].lastCal = state.day;
    return ok('新的' + def.name + '已安装，出厂已校准');
  }

  function buyUpgrade(state, id) {
    const up = C.UPGRADES.find((u) => u.id === id);
    if (!up) return fail('没有这个升级项');
    if (!up.mvp) return fail('该升级在后续版本开放');
    if (state.upgrades[id]) return fail('已建成');
    if (up.needRank && state.rank < up.needRank) return fail('需要先升到' + C.RANKS[up.needRank - 1].name);
    if (state.funds < up.price) return fail('资金不足');
    addExpense(state, 'upgrade', up.price);
    state.upgrades[id] = true;
    msg(state, up.name + '建成：' + up.desc, 'good', '站务');
    return ok(up.name + '建成');
  }

  function assistJudgment(state, world) {
    const s = useSlot(state, '辅助判断');
    if (!s.ok) return s;
    const target = state.day + 1;
    const balloon = state.day * 24 + 24 - state.lastBalloonH <= 30;
    const spread = (balloon ? 4 : 7) * (state.upgrades.satellite !== undefined ? 0.7 : 1) * (state.upgrades.midStation ? 0.85 : 1) * (state.flags.expert ? 0.85 : 1);
    const ampNoise = state.upgrades.radar !== undefined ? 0.1 : 0.2;
    state.assist = { day: target, spread, balloon, data: W.ensemble(world, target, { spread, ampNoise }) };
    state.flags.assist = true;
    return ok('辅助判断完成：给出了明天的几种可能');
  }

  /** 周工电话顾问：每周 1 次，只讲趋势，约 80% 准确 */
  function askZhou(state, world) {
    if (state.day < 7) return fail('周工下周才有空接电话');
    const wk = Math.floor(state.day / 7);
    if (state.zhouWeek === wk) return fail('这周已经请教过周工了');
    state.zhouWeek = wk;
    const d = state.day + 1;
    const a = W.daySummary(world, d), b = W.daySummary(world, state.day);
    const rng = U.rngFor(state.seed, 'zhou', d);
    let rain = F.isRainy(a.phenomenon);
    if (rng() > 0.8) rain = !rain;
    let warmer = a.tmax >= b.tmax;
    if (rng() > 0.8) warmer = !warmer;
    const windy = a.wind >= 2;
    const parts = [rain ? '明天要下雨，伞别收' : '明天落不了雨', warmer ? '比今天暖和些' : '要降温'];
    if (windy && rng() < 0.85) parts.push('山头风会大');
    if (a.hazards.length && rng() < 0.75) parts.push('有' + a.hazards.map((h) => C.HAZARDS.find((x) => x.id === h).name).join('、') + '的苗头，留神');
    state.zhou = { day: d, text: '周工：' + parts.join('，') + '。我看了几十年云，大概错不了，你自己再对对天气图。' };
    msg(state, state.zhou.text, 'tip', '周工');
    return ok('周工在电话里讲了明天的趋势');
  }

  function issueGuidance(state, world) {
    state.guidance = W.guidance(world, state.day + 1);
    msg(state, '县台指导预报（明天）已到，仅供参考。', 'county', '县台');
  }

  // ---------------- 预报发布 ----------------
  function validateCard(card) {
    if (C.PHENOMENA.indexOf(card.phenomenon) < 0) return '请选择天气现象';
    if (!isFinite(card.tmax) || !isFinite(card.tmin)) return '请填写最高、最低气温';
    if (card.tmax < card.tmin) return '最高气温不能低于最低气温';
    if (card.tmax - card.tmin > 25) return '气温区间不合理';
    if (!(card.wind >= 0 && card.wind <= 3)) return '请选择风力';
    if ((card.hazards || []).some((h) => !C.HAZARDS.find((x) => x.id === h))) return '预警类型不正确';
    return null;
  }

  function publishForecast(state, card) {
    const target = state.day + 1;
    if (state.forecasts[target]) return fail('明天的预报已经盖章发布');
    if (commsDown(state)) return fail('通信中断，预报发不出去（卫星电话可以解决）');
    const c = {
      phenomenon: card.phenomenon, tmax: Math.round(Number(card.tmax)), tmin: Math.round(Number(card.tmin)),
      wind: Number(card.wind), hazards: (card.hazards || []).slice(), cloudSea: !!card.cloudSea, advice: !!card.advice,
    };
    const err = validateCard(c);
    if (err) return fail(err);
    c.publishedDay = state.day;
    c.publishedMinute = Math.floor(state.minute);
    c.late = state.minute > 1230;
    state.forecasts[target] = c;
    state.flags.published = true;
    if (Array.isArray(card.trend)) {
      state.trends = state.trends || {};
      card.trend.forEach((v, i) => {
        const day = target + 1 + i;
        if ((v === true || v === false) && !state.trends[day]) state.trends[day] = { rain: v, issued: state.day };
      });
    }
    if (state.minute >= 1230) autoResume(state);
    if (c.hazards.length) {
      activeClients(state).forEach((cl) => {
        if (c.hazards.some((h) => CLIENT_CARES[cl.id].indexOf(h) >= 0)) state.clients[cl.id].lights.push({ day: target, level: 'yellow' });
      });
    }
    return ok('预报已盖章发布：' + describeCard(c));
  }

  function sendWarning(state, hazard, target) {
    target = Number(target);
    if (!C.HAZARDS.find((h) => h.id === hazard)) return fail('请选择预警类型');
    if (commsDown(state)) return fail('通信中断，预警发不出去（卫星电话可以解决）');
    if (!(target >= state.day + 1 && target <= state.day + 3)) return fail('专项预警只能针对未来 1—3 天');
    if (state.warnings.some((w) => w.hazard === hazard && w.target === target)) return fail('已对该日发过同类预警');
    state.warnings.push({ hazard, target, issued: state.day, issuedMinute: Math.floor(state.minute), resolved: null });
    const name = C.HAZARDS.find((h) => h.id === hazard).name;
    const lead = target - state.day;
    activeClients(state).forEach((cl) => {
      if (CLIENT_CARES[cl.id].indexOf(hazard) >= 0) state.clients[cl.id].lights.push({ day: target, level: F.hazardWeight(hazard) > 1 ? 'red' : 'yellow' });
    });
    state.flags.warning = true;
    return ok('已点对点通知客户：' + U.dateLabel(target) + '（' + lead + ' 天后）可能出现' + name);
  }

  function forecastDue(state) {
    if (!state.forecasts[state.day + 1] && commsDown(state)) {
      msg(state, '通信中断，今晚的预报发不出去了。', 'warn', '站务');
      return;
    }
    if (!state.forecasts[state.day + 1]) {
      msg(state, '20:30 了，明天（' + U.dateLabel(state.day + 1) + '）的预报还没发布。', 'task', '提醒');
      autoPauseNow(state);
    }
  }

  // ---------------- 20:30 验证 ----------------
  function effectiveHazards(state, d, card) {
    const set = {};
    (card ? card.hazards : []).forEach((h) => { set[h] = true; });
    state.warnings.forEach((w) => { if (w.target === d) set[w.hazard] = true; });
    return Object.keys(set);
  }

  function verifyDay(state, world, d) {
    if (d < 1) return;
    if (state.results.some((r) => r.day === d)) return;
    const act = W.daySummary(world, d);
    const card = state.forecasts[d];
    if (!card && d <= 1) return; // 新手宽限
    const hz = effectiveHazards(state, d, card);
    const sc = card ? F.scoreCard(Object.assign({}, card, { hazards: hz }), act) : F.missingScore(act);
    const actual = { phenomenon: act.phenomenon, tmax: act.tmax, tmin: act.tmin, wind: act.wind, hazards: act.hazards.slice(), rain: act.rain, cloudSea: act.cloudSea, windMax: act.windMax };
    state.results.push({ day: d, card: card || null, hz, actual, score: { total: sc.total, max: sc.max, acc: sc.acc, ph: sc.phenomenon.grade, temp: sc.temp.grade, wind: sc.wind.grade, hazards: sc.hazards.items } });
    if (sc.acc >= 0.8) addRep(state, 0.6);
    else if (sc.acc < 0.3) addRep(state, -0.4);
    sc.hazards.items.forEach((it) => {
      if (it.grade === 'missed') { addRep(state, -1.5 * F.hazardWeight(it.id)); if (F.hazardWeight(it.id) > 1) state.stats.majorMissed++; }
      if (it.grade === 'hit' && F.hazardWeight(it.id) > 1) state.stats.majorWarned++;
    });
    const pct = Math.round(sc.acc * 100);
    msg(state, U.dateLabel(d) + '预报验证：' + (card ? describeCard(card) : '未发布') + ' → 实况 ' + act.phenomenon + ' ' + act.tmin + '～' + act.tmax + '℃ · 得分 ' + sc.total + '/' + sc.max + '（' + pct + '%）', pct >= 70 ? 'good' : pct >= 40 ? 'info' : 'warn', '验证');
    clientsDaily(state, d, card, act, hz);
    verifyWarnings(state, d, act);
    if (act.hazards.some((h) => F.hazardWeight(h) > 1)) scheduleReview(state, d, act, hz);
    runHooks('verify', state, world, d, act, card);
  }

  function changeTrust(state, id, v) {
    const cs = state.clients[id];
    cs.trust = U.clamp(cs.trust + v, 0, 100);
  }

  function clientsDaily(state, d, card, act, hz) {
    const wk = U.isWeekend(d);
    activeClients(state).forEach((c) => {
      const cs = state.clients[c.id];
      cs.stats.days++;
      const rainOk = card && F.isRainy(card.phenomenon) === F.isRainy(act.phenomenon);
      const phHit = card && card.phenomenon === act.phenomenon;
      if (!card) { changeTrust(state, c.id, -2); return; }
      if (card.advice && phHit) changeTrust(state, c.id, 0.5);
      if (c.metric === 'hazard' || c.metric === 'zeroMiss') {
        const a = c.hz.some((h) => act.hazards.indexOf(h) >= 0);
        const f = c.hz.some((h) => hz.indexOf(h) >= 0 && act.hazards.indexOf(h) < 0);
        const missed = c.hz.some((h) => act.hazards.indexOf(h) >= 0 && hz.indexOf(h) < 0);
        if (a && !missed) { cs.stats.hzHit++; changeTrust(state, c.id, 8); msg(state, pickLine(state, c, 'hit', d), 'client', c.contact); }
        else if (missed) { cs.stats.hzMiss++; changeTrust(state, c.id, c.metric === 'zeroMiss' ? -30 : -20); msg(state, pickLine(state, c, 'miss', d), 'client', c.contact); }
        else if (f) { cs.stats.hzFalse++; changeTrust(state, c.id, c.metric === 'zeroMiss' ? -2 : -5); if (c.id === 'tea' && hz.indexOf('frost') >= 0) msg(state, '说要打霜，我们熬夜烧了一晚的熏烟，结果啥也没有。', 'client', c.contact); }
        else changeTrust(state, c.id, rainOk ? 1 : -1);
        return;
      }
      const isDay = c.metric === 'weekend' ? wk : c.days.indexOf(U.weekday(d)) >= 0;
      if (isDay) {
        cs.stats.wkTotal++;
        if (rainOk) { cs.stats.wkHit++; changeTrust(state, c.id, phHit ? 3 : 1.5); if (phHit) msg(state, pickLine(state, c, 'hit', d), 'client', c.contact); }
        else { changeTrust(state, c.id, -6); msg(state, pickLine(state, c, 'miss', d), 'client', c.contact); if (!state.flags['complain_' + c.id + '_' + d]) queueComplaint(state, c, d); }
      }
      if (c.scenic) {
        const a = act.hazards.indexOf('rainstorm') >= 0, f = hz.indexOf('rainstorm') >= 0;
        if (a && f) changeTrust(state, c.id, 8);
        else if (a) { changeTrust(state, c.id, -15); msg(state, '暴雨没预警，游客被困在索道站，投诉电话打爆了。', 'client', c.contact); }
        if (card.cloudSea && act.cloudSea) { changeTrust(state, c.id, 3); msg(state, '云海真的来了！摄影团拍疯了。', 'client', c.contact); }
        else if (card.cloudSea) changeTrust(state, c.id, -2);
        else if (act.cloudSea && wk) changeTrust(state, c.id, -1);
      }
    });
  }

  function pickLine(state, c, key, d) {
    const v = c.lines[key];
    if (!Array.isArray(v)) return v;
    return v[Math.floor(U.rand01(state.seed, 'line', c.id, key, d) * v.length)];
  }

  function queueComplaint(state, c, d) {
    state.flags['complain_' + c.id + '_' + d] = true;
    state.pendingComplaint = { client: c.id, day: d };
  }

  function verifyWarnings(state, d, act) {
    state.warnings.filter((w) => w.target === d && !w.resolved).forEach((w) => {
      const hit = act.hazards.indexOf(w.hazard) >= 0;
      const lead = w.target - w.issued;
      w.resolved = hit ? 'hit' : 'false';
      const name = C.HAZARDS.find((h) => h.id === w.hazard).name;
      if (hit) {
        state.stats.warningsHit++;
        addRep(state, 1.5 + lead * 0.5);
        activeClients(state).forEach((c) => { if (CLIENT_CARES[c.id].indexOf(w.hazard) >= 0) changeTrust(state, c.id, 5 + 2 * lead); });
        msg(state, name + '专项预警成功，提前 ' + lead + ' 天。', 'good', '验证');
      } else {
        state.stats.warningsFalse++;
        addRep(state, -0.5);
        activeClients(state).forEach((c) => { if (CLIENT_CARES[c.id].indexOf(w.hazard) >= 0) changeTrust(state, c.id, -4); });
        msg(state, name + '专项预警空报。', 'warn', '验证');
      }
    });
  }

  function scheduleReview(state, d, act, hz) {
    const majors = act.hazards.filter((h) => F.hazardWeight(h) > 1);
    const warned = majors.filter((h) => hz.indexOf(h) >= 0);
    const leads = state.warnings.filter((w) => w.target === d && majors.indexOf(w.hazard) >= 0).map((w) => w.target - w.issued);
    const card = state.forecasts[d];
    const cardLead = card && majors.some((h) => card.hazards.indexOf(h) >= 0) ? 1 : 0;
    const lead = Math.max(cardLead, leads.length ? Math.max.apply(null, leads) : 0);
    state.pendingReview = { day: d, majors, warned, lead, rain: act.rain, windMax: act.windMax };
  }

  function showReview(state) {
    const r = state.pendingReview;
    state.pendingReview = null;
    const names = r.majors.map((h) => C.HAZARDS.find((x) => x.id === h).name).join('、');
    const ok2 = r.warned.length === r.majors.length;
    const recent = state.dataDaily.slice(-2);
    const comp = recent.length ? recent.reduce((s, x) => s + x.recorded, 0) / recent.reduce((s, x) => s + x.due, 0) : 1;
    let reward = 0;
    if (ok2) reward = 1000 + (r.lead >= 2 ? 500 : 0);
    const body = U.dateLabel(r.day) + '出现' + names + '（降水 ' + r.rain + ' mm，最大风速 ' + r.windMax + ' m/s）。\n' +
      '预警：' + (ok2 ? '已发布，提前 ' + r.lead + ' 天' : '漏报') + '\n过程期间数据完整率：' + Math.round(comp * 100) + '%\n' +
      (ok2 ? '县局表彰：奖励 ' + U.money(reward) + '，口碑上升。' : '赵科长：重大过程漏报，这次要写检查。下次盯紧天气图上的低压和锋面。');
    pushModal(state, { id: 'review', title: '过程复盘会', body, choices: [{ label: '记下这次的经验', fx: ok2 ? 'reviewGood' : 'reviewBad', reward }] });
  }

  // ---------------- 一天结束 ----------------
  function endOfDay(state, world) {
    const d = state.day;
    let recorded = 0, onTime = 0, varsOk = 0, varsTotal = 0;
    C.OBS_NODES.forEach((n) => {
      const r = state.obsToday[n.key];
      if (r && !r.missing) {
        recorded++;
        if (r.onTime) onTime++;
        Object.keys(r.correct).forEach((k) => { varsTotal++; if (r.correct[k]) varsOk++; });
      }
    });
    state.dataDaily.push({ day: d, due: 3, recorded, onTime, varsOk, varsTotal });

    // 雷击
    const sum = W.daySummary(world, d);
    if (sum.thunder && !state.powerSafe && U.rand01(state.seed, 'lightning', d) < 0.35) {
      const id = U.rand01(state.seed, 'lightningI', d) < 0.5 ? 'wind' : 'baro';
      const inst = state.instruments[id];
      if (inst.health === 'ok') {
        O.breakInstrument(inst, 'dead', U.rngFor(state.seed, 'lt', d), d);
        inst.known = true;
        pushModal(state, {
          id: 'lightning', inst: id, title: '仪器被雷击',
          body: '傍晚一声炸雷，观测场冒了股青烟。' + O.instrumentDef(id).name + '没了读数。',
          choices: [{ label: '请山下师傅上山（¥300，立即修好）', fx: 'hireRepair' }, { label: '先记下，回头在站务处理', fx: 'none' }],
        });
      }
    }
    // 暴雨未做排水：雨量筒被淹
    if (sum.hazards.indexOf('rainstorm') >= 0 && !state.drainageChecked && state.instruments.rain.health === 'ok') {
      O.breakInstrument(state.instruments.rain, 'bias', U.rngFor(state.seed, 'flood', d), d);
      state.instruments.rain.faultBias = -0.25;
      msg(state, '观测场积水，雨量筒进了泥沙。', 'warn', '小陆');
    }
    // 台风、狂风损毁风杆
    const brace = (state.upgrades.fieldBrace !== undefined ? 0.4 : 1) * ((state.typhoonPrepUntil || -1) >= d ? 0.5 : 1);
    const dmgP = (sum.hazards.indexOf('typhoon') >= 0 ? 0.6 : sum.windMax >= 17.2 ? 0.2 : 0) * brace;
    if (dmgP && state.instruments.wind.health === 'ok' && U.rand01(state.seed, 'gust', d) < dmgP) {
      O.breakInstrument(state.instruments.wind, 'dead', U.rngFor(state.seed, 'gustI', d), d);
      state.instruments.wind.known = true;
      msg(state, '狂风把风杆吹弯了，风向风速仪没了读数。', 'warn', '小陆');
    }
    if (state.outage && state.outage.until === d) {
      msg(state, '山下抢修队接通了线路，明天恢复供电和通信。', 'good', '站务');
      state.outage = null;
    }
    // 日常故障
    Object.values(state.instruments).forEach((inst) => { O.rollFailure(inst, d, state.seed); });

    // 员工
    const a = state.assistant;
    if (a.hired) {
      if (a.awayUntil >= d) a.morale = U.clamp(a.morale + 6, 0, 100);
      else a.morale = U.clamp(a.morale - 0.9, 0, 100);
      if (a.awayUntil === d) msg(state, '小陆明天回站。', 'staff', '小陆');
    }

    runHooks('endOfDay', state, world, d, sum);
    // 周、月结算
    if (U.weekday(d) === 6) weeklyAssessment(state);
    if ((d + 1) % C.START.daysPerMonth === 0) monthlySettlement(state);
    if (d + 1 === YEAR_DAYS && !state.flags.yearEnd) { state.flags.yearEnd = true; yearEnd(state); }

    // 本地经验
    C.LOCAL_TIPS.forEach((t) => {
      if (state.tips.indexOf(t.id) < 0 && state.results.length >= t.minDays) {
        state.tips.push(t.id);
        msg(state, '数据积累解锁 · ' + t.text, 'tip', '档案');
      }
    });

    // 进入下一天
    state.day = d + 1;
    state.minute = 360;
    state.obsToday = {};
    state.neighborToday = {};
    state.slots = {};
    state.balloonsToday = {};
    state.drainageChecked = state.drainageChecked && sum.hazards.indexOf('rainstorm') < 0;
    state.powerSafe = false;
    if (state.assist && state.assist.day < state.day) state.assist = null;
    if (state.guidance && state.guidance.day < state.day) state.guidance = null;
    state.pendingRepairs.forEach((id) => { O.repair(state.instruments[id], state.day); msg(state, '县局调拨的' + O.instrumentDef(id).name + '已送到并装好。', 'good', '县局'); });
    state.pendingRepairs = [];
    Object.values(state.clients).forEach((cs) => { cs.lights = cs.lights.filter((l) => l.day >= state.day); });

    if (state.pendingReview) showReview(state);
    if (state.pendingComplaint) {
      const pc = state.pendingComplaint;
      state.pendingComplaint = null;
      const c = C.CLIENTS.find((x) => x.id === pc.client);
      pushModal(state, {
        id: 'complaint', client: c.id, title: c.contact + '的投诉',
        body: c.contact + '：' + pickLine(state, c, 'miss', pc.day) + '\n这事你得给个说法。',
        choices: [{ label: '下午上门解释（占用今天午时段）', fx: 'explain' }, { label: '公开道歉', fx: 'apologize' }, { label: '天有不测风云，硬扛', fx: 'shrug' }],
      });
    }
    if (state.day === C.START.mvpDays && !state.flags.mvpEnd) {
      state.flags.mvpEnd = true;
      pushModal(state, { id: 'mvpEnd', title: '守站第一个月', body: mvpSummary(state), choices: [{ label: '继续守站', fx: 'none' }] });
    }
    state.needsSave = true;
  }

  function windowStats(state, n) {
    const dd = state.dataDaily.slice(-n);
    const due = dd.reduce((s, x) => s + x.due, 0) || 1;
    const rec = dd.reduce((s, x) => s + x.recorded, 0);
    const vt = dd.reduce((s, x) => s + x.varsTotal, 0);
    const vo = dd.reduce((s, x) => s + x.varsOk, 0);
    const ot = dd.reduce((s, x) => s + x.onTime, 0);
    const res = state.results.slice(-n);
    const facc = res.length ? res.reduce((s, r) => s + r.score.acc, 0) / res.length : 0;
    return { completeness: rec / due, dataAcc: vt ? vo / vt : 0, timeliness: rec ? ot / rec : 0, forecastAcc: facc, days: dd.length };
  }

  function weeklyAssessment(state) {
    const w = windowStats(state, 7);
    const score = 0.35 * w.completeness + 0.25 * w.dataAcc + 0.15 * w.timeliness + 0.25 * w.forecastAcc;
    const rep = Object.assign({ week: state.weekReports.length + 1, day: state.day, score }, w);
    state.weekReports.push(rep);
    const p = (x) => Math.round(x * 100) + '%';
    msg(state, '第 ' + rep.week + ' 周县局考核：完整率 ' + p(w.completeness) + '，读数准确率 ' + p(w.dataAcc) + '，上报及时率 ' + p(w.timeliness) + '，预报准确率 ' + p(w.forecastAcc) + '，综合 ' + p(score) + '。', score >= 0.7 ? 'good' : 'county', '赵科长');
    if (rep.week === 1) {
      pushModal(state, {
        id: 'week1', title: '第一周结算',
        body: '完整率 ' + p(w.completeness) + ' · 读数准确率 ' + p(w.dataAcc) + ' · 及时率 ' + p(w.timeliness) + ' · 预报准确率 ' + p(w.forecastAcc) + '\n综合得分 ' + p(score) + '，月底按综合分计算县局经费（¥4,000 × 0.7—1.3）。\n\n台风季倒计时：距 7 月还有 ' + (120 - state.day - 1) + ' 天。\n下一步可以攒钱建自动气象站（¥8,000）：三个观测节点自动采集，不再缺测。',
        choices: [{ label: '继续', fx: 'none' }],
      });
    }
  }

  function clientMetric(state, id) {
    const s = state.clients[id].stats;
    const c = C.CLIENTS.find((x) => x.id === id);
    if (c.metric === 'zeroMiss') return s.hzHit + s.hzMiss ? (s.hzMiss ? 0 : 1) : null;
    if (c.metric === 'hazard') {
      const n = s.hzHit + s.hzMiss + s.hzFalse;
      return n ? s.hzHit / n : null;
    }
    return s.wkTotal ? s.wkHit / s.wkTotal : null;
  }

  function monthlySettlement(state) {
    const m = U.monthIndex(state.day);
    const weeks = state.weekReports.filter((w) => U.monthIndex(w.day) === m);
    const avg = weeks.length ? weeks.reduce((s, w) => s + w.score, 0) / weeks.length : 0.5;
    const coef = U.clamp(0.7 + 0.6 * avg, 0.7, 1.3);
    const funding = Math.round(C.START.countyBase * coef / 10) * 10;
    addIncome(state, 'county', funding);
    const clientLines = [];
    activeClients(state).forEach((c) => {
      const cs = state.clients[c.id];
      const monthStart = m * C.START.daysPerMonth;
      const activeDays = Math.min(C.START.daysPerMonth, state.day - Math.max(cs.since, monthStart) + 1);
      const fee = Math.round(c.fee * activeDays / C.START.daysPerMonth / 10) * 10;
      if (cs.trust >= 30) { addIncome(state, 'client_' + c.id, fee); clientLines.push(c.name + ' +' + U.money(fee) + (activeDays < C.START.daysPerMonth ? '（按 ' + activeDays + ' 天）' : '')); }
      else clientLines.push(c.name + ' 信任不足，暂停付费');
    });
    if (state.assistant.hired) addExpense(state, 'wages', state.assistant.salary);
    addExpense(state, 'power', 300 + (state.upgrades.autoStation ? 100 : 0));
    addExpense(state, 'supply', state.staffSupplyDiscount ? 600 - state.staffSupplyDiscount : 600);
    runHooks('monthly', state);
    addExpense(state, 'maintenance', 300);

    // 续约与流失
    activeClients(state).forEach((c) => {
      const cs = state.clients[c.id];
      const metric = clientMetric(state, c.id);
      const days = cs.stats.days;
      if (days >= 7 && ((metric !== null && metric < c.threshold && cs.trust < 60) || cs.trust < 20)) {
        cs.status = 'lost';
        msg(state, c.lines.lost, 'warn', c.contact);
        clientLines.push(c.name + ' 不再续约');
      } else if (cs.trust >= 80) {
        addRep(state, 3);
        msg(state, c.contact + '逢人便夸望海岭站，口碑上升。', 'good', c.contact);
      }
      cs.stats = emptyClientStats();
    });

    const comp = windowStats(state, 30).completeness;
    if (state.rank === 1 && comp >= 0.9 && activeClients(state).length >= 3) {
      state.rank = 2;
      pushModal(state, { id: 'rankUp', title: '升级为二级气象站', body: '数据完整率 ' + Math.round(comp * 100) + '%，签约客户 ' + activeClients(state).length + ' 家。县局批复：望海岭站升为二级气象站，解锁专项预警服务与雷达终端购买资格（后续版本）。', choices: [{ label: '好！', fx: 'none' }] });
    }

    const allAcc = state.results.length ? state.results.reduce((x, r) => x + r.score.acc, 0) / state.results.length : 0;
    if (state.rank === 2 && state.results.length >= 60 && allAcc >= 0.75 && state.stats.majorWarned >= 2) {
      state.rank = 3;
      pushModal(state, { id: 'rankUp', title: '升级为一级气象站', body: '累计预报准确率 ' + Math.round(allAcc * 100) + '%，成功预警重大过程 ' + state.stats.majorWarned + ' 次。望海岭站升为一级气象站。', choices: [{ label: '继续守好这座山', fx: 'none' }] });
    }
    const income = state.ledger.income, expense = state.ledger.expense;
    const tin = Object.values(income).reduce((s, x) => s + x, 0), tex = Object.values(expense).reduce((s, x) => s + x, 0);
    const report = { month: m, calMonth: U.calMonth(state.day), income: Object.assign({}, income), expense: Object.assign({}, expense), totalIn: tin, totalOut: tex, net: tin - tex, coef, funds: state.funds, clients: clientLines };
    state.monthReports.push(report);
    state.ledger = { month: m + 1, income: {}, expense: {} };
    pushModal(state, {
      id: 'month', title: report.calMonth + ' 月结算',
      body: '县局经费 ' + U.money(funding) + '（考核系数 ' + coef.toFixed(2) + '）\n客户：' + (clientLines.join('；') || '暂无') + '\n本月收入 ' + U.money(tin) + ' · 支出 ' + U.money(tex) + ' · 净额 ' + U.money(tin - tex) + '\n当前资金 ' + U.money(state.funds) + (state.funds < 0 ? '\n账上赤字：县局不会因此关站，但买不了新东西。' : ''),
      choices: [{ label: '继续', fx: 'none' }],
    });
  }

  function yearReport(state) {
    const n = state.results.length || 1;
    const acc = state.results.reduce((x, r) => x + r.score.acc, 0) / n;
    const w = windowStats(state, YEAR_DAYS);
    const weeks = state.weekReports;
    const avgWeek = weeks.length ? weeks.reduce((x, r) => x + r.score, 0) / weeks.length : 0;
    const ever = C.CLIENTS.filter((c) => state.clients[c.id].since !== null).length;
    const kept = activeClients(state).length;
    const built = Object.keys(state.upgrades).length;
    let ending;
    if (avgWeek < 0.5) ending = { id: 'merged', name: '撤并下山', text: '考核连续垫底，县局决定把望海岭站并入县城站。下山那天，小陆回头看了很久。' };
    else if (acc >= 0.78 && repLevel(state) >= 4) ending = { id: 'gold', name: '金牌守云人', text: '山下人说起天气，第一句总是“望海岭怎么说”。你成了县里最被信任的那个人。' };
    else if (state.stats.majorMissed === 0 && state.stats.majorWarned >= 3) ending = { id: 'lighthouse', name: '台风夜灯塔', text: '每一次大风大雨，望海岭的预警都比风雨先到。渔民说，站房那盏灯就是灯塔。' };
    else if (built >= 5) ending = { id: 'lab', name: '山巅科研站', text: '雷达、云图、自动站一应俱全，大学团队带着课题上了山。' };
    else ending = { id: 'keeper', name: '守站人', text: '平平常常的一年，云来云去，你一天也没落下。' };
    return { acc, completeness: w.completeness, avgWeek, ever, kept, built, ending };
  }

  function yearEnd(state) {
    const y = yearReport(state);
    state.ending = y.ending.id;
    const p = (x) => Math.round(x * 100) + '%';
    pushModal(state, {
      id: 'yearEnd', title: '年度评比 · 结局：' + y.ending.name,
      body: y.ending.text + '\n\n年度预报准确率 ' + p(y.acc) + ' · 数据完整率 ' + p(y.completeness) + '\n重大过程预警成功 ' + state.stats.majorWarned + ' 次 · 漏报 ' + state.stats.majorMissed + ' 次\n客户续约 ' + y.kept + '/' + y.ever + ' 家 · 站务建设 ' + y.built + ' 项 · 站级 ' + C.RANKS[state.rank - 1].name,
      choices: [{ label: '再守一年', fx: 'none' }],
    });
  }

  function mvpSummary(state) {
    const w = windowStats(state, 30);
    const p = (x) => Math.round(x * 100) + '%';
    const n = activeClients(state).length;
    return '30 天过去了。\n预报准确率 ' + p(w.forecastAcc) + ' · 数据完整率 ' + p(w.completeness) + ' · 签约客户 ' + n + ' 家\n专项预警成功 ' + state.stats.warningsHit + ' 次 · 空报 ' + state.stats.warningsFalse + ' 次 · 重大过程漏报 ' + state.stats.majorMissed + ' 次\n资金 ' + U.money(state.funds) + ' · 口碑 ' + repLevel(state) + ' 星\n\n这是首版可玩原型的全部内容。你可以继续守站，天气会按季节一直推进。';
  }

  // ---------------- 客户与员工 ----------------
  function visitClient(state, id) {
    const cs = state.clients[id];
    const c = C.CLIENTS.find((x) => x.id === id);
    if (!cs || cs.status !== 'active') return fail('还没有签约');
    const wk = Math.floor(state.day / 7);
    if (cs.visitedWeek === wk) return fail('本周已经上门过了');
    if (roadBlocked(state)) return fail('山路断了，下不了山');
    const s = useSlot(state, '上门服务：' + c.name, 1);
    if (!s.ok) return s;
    cs.visitedWeek = wk;
    changeTrust(state, id, 6);
    addRep(state, 1);
    msg(state, c.lines.visit, 'client', c.contact);
    return ok('下午去了' + c.name + '，信任 +6');
  }

  function setDelegate(state, key, on) {
    if (!(key in state.assistant.delegate)) return fail('无效设置');
    state.assistant.delegate[key] = !!on;
    return ok(on ? '已交给小陆' : '改为自己做');
  }

  function giveLeave(state) {
    const a = state.assistant;
    if (a.awayUntil >= state.day) return fail('小陆正在休假');
    a.awayUntil = state.day + 1;
    a.morale = U.clamp(a.morale + 40, 0, 100);
    return ok('小陆下山休两天，期间观测要你自己来');
  }

  // ---------------- 弹窗选择 ----------------
  function resolveModal(state, world, idx) {
    const m = state.modals[0];
    if (!m) return fail('没有待处理事项');
    const ch = m.choices[idx] || m.choices[0];
    state.modals.shift();
    const c = m.client ? C.CLIENTS.find((x) => x.id === m.client) : null;
    let r = ok('');
    switch (ch.fx) {
      case 'sign':
        state.clients[c.id].status = 'active';
        state.clients[c.id].since = state.day;
        state.clients[c.id].trust = 50;
        msg(state, '与' + c.name + '签约，月服务费 ' + U.money(c.fee) + '。', 'good', c.contact);
        break;
      case 'decline':
        state.clients[c.id].status = 'declined';
        break;
      case 'prepStorm': {
        const s = useSlotAt(state, 1, '排水检查与断电');
        state.drainageChecked = true;
        state.powerSafe = true;
        state.flags.stormPrepDone = true;
        r = ok(s ? '下午清了排水沟、拔掉了非必要电源' : '午时段原有安排被替换为排水检查');
        break;
      }
      case 'prepTyphoon':
        useSlotAt(state, 1, '台风加固');
        addExpense(state, 'repair', 300);
        state.typhoonPrepUntil = state.day + 4;
        r = ok('风杆加了拉索，柴油、米面都备足了');
        break;
      case 'notebook':
        if (state.tips.indexOf('oldMap') < 0) state.tips.push('oldMap');
        addRep(state, 1);
        msg(state, '周工的老笔记：冷锋过后转晴无风，夜半必霜。', 'tip', '档案');
        break;
      case 'leave': giveLeave(state); break;
      case 'raise': state.assistant.salary += 500; state.assistant.morale = U.clamp(state.assistant.morale + 25, 0, 100); break;
      case 'chat': state.assistant.morale = U.clamp(state.assistant.morale + 12, 0, 100); break;
      case 'chaseBalloon': {
        const s = useSlot(state, '追气球');
        if (s.ok && U.rand01(state.seed, 'chase', state.day, m.slot) < 0.6) {
          state.lastBalloonH = hourNow(state);
          updateMap(state, world);
          r = ok('在山脊另一侧找到了探空仪，数据保住了');
        } else r = ok(s.ok ? '翻了两道山梁也没找到，认了' : s.msg);
        break;
      }
      case 'hireRepair': r = repairHire(state, m.inst); break;
      case 'reviewGood': addIncome(state, 'award', ch.reward || 0); addRep(state, 3); break;
      case 'reviewBad': addRep(state, -3); break;
      case 'explain':
        useSlotAt(state, 1, '上门解释：' + c.name);
        changeTrust(state, c.id, 6);
        r = ok('当面讲清了那天的天气过程，' + c.contact + '气消了不少');
        break;
      case 'apologize': changeTrust(state, c.id, 3); addRep(state, -0.5); break;
      case 'shrug': changeTrust(state, c.id, -3); break;
      default:
        if (hooks.fx[ch.fx]) r = hooks.fx[ch.fx](state, world, m, ch) || r;
        break;
    }
    return r;
  }

  function useSlotAt(state, p, label) {
    const free = !state.slots[p];
    state.slots[p] = label;
    return free;
  }

  // ---------------- 新手引导 ----------------
  function tutorialTasks(state) {
    const d = state.day;
    const f = state.flags;
    const T = [
      { day: 0, title: '第 1 天 · 晨起观测', items: [
        ['记录 07 时读数', !!f.rec_o07], ['记录 14 时读数', !!f.rec_o14], ['记录 20 时读数', !!f.rec_o20]] },
      { day: 1, title: '第 2 天 · 第一份预报', items: [
        ['打开天气图，找低压和锋面', !!state.seenTabs.map], ['20:30 前在预报台发布明天预报', !!f.published]] },
      { day: 2, title: '第 3 天 · 第一位客户', items: [
        ['签下囍事婚庆苏小姐', state.clients.wedding.status === 'active'], ['周五晚发布周六预报', !!state.forecasts[5]]] },
      { day: 3, title: '第 4 天 · 仪器校准', items: [
        ['在站务里校准到期的仪器', !!f.calibrated]] },
      { day: 4, title: '第 5 天 · 探空气球', items: [
        ['放一次探空气球', !!f.balloon], ['看天气图视野从 24 小时变成 48 小时', !!f.balloon && !!state.seenTabs.map]] },
      { day: 5, title: '第 6 天 · 小雨过程', items: [
        ['用辅助判断看看明天的几种可能', !!f.assist], ['试着发一次专项预警或带预警的预报', !!f.warning || Object.values(state.forecasts).some((c) => c.hazards.length)]] },
      { day: 6, title: '第 7 天 · 周结算', items: [
        ['熬过第一周，查看县局考核', state.weekReports.length > 0]] },
    ];
    return T.filter((t) => t.day <= d && d <= 6).slice(-2);
  }

  // ---------------- 存档 ----------------
  function serialize(state) {
    const copy = Object.assign({}, state);
    delete copy.needsSave;
    return JSON.stringify(copy);
  }
  /** 旧存档补字段：新客户、新统计口径 */
  function migrate(s) {
    C.CLIENTS.forEach((c) => {
      if (!s.clients[c.id]) s.clients[c.id] = { status: 'none', trust: 50, since: null, offeredDay: null, visitedWeek: -1, stats: emptyClientStats(), lights: [] };
      const st = s.clients[c.id].stats;
      if (st.hzHit === undefined) {
        st.hzHit = st.frostHit || 0; st.hzMiss = st.frostMiss || 0; st.hzFalse = st.frostFalse || 0;
        delete st.frostHit; delete st.frostMiss; delete st.frostFalse;
      }
    });
    Object.keys(s.upgrades || {}).forEach((k) => { s.upgrades[k] = true; });
    if (!s.stats) s.stats = { balloons: 0, warningsHit: 0, warningsFalse: 0, majorWarned: 0, majorMissed: 0 };
    return s;
  }

  function deserialize(json) {
    const s = JSON.parse(json);
    if (!s || s.version !== SAVE_VERSION) throw new Error('存档版本不兼容');
    migrate(s);
    s.paused = true;
    return s;
  }

  CK.game = {
    hooks, api: { msg, addIncome, addExpense, addRep, pushModal, useSlot, useSlotAt, changeTrust, ok, fail, repLevel, activeClients, windowStats, assistantAvailable },
    CHECKPOINTS, CLIENT_CARES, newGame: newGameWithHooks, advance, skipToNext, setRunning, hourNow, phaseIdx, repLevel, activeClients,
    recordObs, launchBalloon, calibrate, inspect, repairHire, repairCounty, repairSelf, buyInstrument, buyUpgrade,
    assistJudgment, publishForecast, sendWarning, visitClient, setDelegate, giveLeave, resolveModal,
    tutorialTasks, windowStats, askZhou, roadBlocked, yearReport, outageToday, powerDown, commsDown, YEAR_DAYS, clientMetric, describeCard, healthName, assistantAvailable, nodeOpen, balloonWindow,
    serialize, deserialize, validateCard, migrate,
  };
})(globalThis.CK = globalThis.CK || {});
