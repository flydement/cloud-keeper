/* 守云人 · 启动、主循环、输入与存档 */
(function (CK) {
  'use strict';
  const G = CK.game, W = CK.weather, C = CK.config, UI = CK.ui;
  const SAVE_KEY = 'shouyunren.save.v1';

  let state = null, world = null;
  let lastT = 0, renderKey = '', balloonAt = 0, helpOpen = false, seenResults = -1;

  function start(s) {
    state = s;
    world = W.createWorld(state.seed);
    document.getElementById('start').hidden = true;
    document.getElementById('app').hidden = false;
    CK.scene.build(document.getElementById('scene'));
    UI.ui.draft = null;
    renderKey = '';
    seenResults = -1;
    renderAll(true);
  }

  function newGame(seed) {
    const s = G.newGame(seed);
    G.setRunning(s, true);
    start(s);
  }

  function save(silent) {
    try {
      localStorage.setItem(SAVE_KEY, G.serialize(state));
      state.needsSave = false;
      if (!silent) UI.toast('已保存');
    } catch (e) {
      UI.toast('保存失败：' + e.message, true);
    }
  }

  function loadSaved() {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    try { return G.deserialize(raw); } catch (e) { return null; }
  }

  function renderAll(force) {
    UI.renderTop(state);
    if (seenResults < 0) seenResults = state.results.length;
    if (state.results.length > seenResults) { seenResults = state.results.length; UI.showReveal(state.results[seenResults - 1]); }
    const key = [state.day, G.CHECKPOINTS.findIndex((c) => c > state.minute), G.phaseIdx(state.minute), state.modals.length, state.messages.length, UI.ui.tab].join('|');
    if (force || key !== renderKey) {
      if (UI.renderTab(state, world)) renderKey = key;
      UI.renderSide(state);
      UI.renderModal(state);
    }
    const H = state.day * 24 + Math.floor(state.minute / 60);
    const st = W.hourState(world, H);
    const today = W.daySummary(world, state.day);
    CK.scene.update(st, state.minute, { cloudSea: today.cloudSea, balloonAt });
    if (CK.audio) CK.audio.update(st);
    document.getElementById('nowcast').textContent = '窗外：' + CK.scene.describeNow(st) + (G.outageToday(state) ? ' · ⚡ 停电' : '');
  }

  function frame(t) {
    const dt = lastT ? Math.min(0.25, (t - lastT) / 1000) : 0;
    lastT = t;
    if (state) {
      if (!state.paused && !state.modals.length && !helpOpen) {
        G.advance(state, world, dt * C.SPEED_MIN_PER_SEC[state.speed]);
      }
      if (state.needsSave) save(true);
      renderAll(false);
    }
    requestAnimationFrame(frame);
  }

  function act(result) {
    if (result && result.msg) UI.toast(result.msg, !result.ok);
    renderAll(true);
    return result;
  }

  function onMapClick(e) {
    const svg = e.target.closest('svg.wxmap');
    if (!svg || !state.map) return false;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    if (!state.mapNotes || state.mapNotes.H !== state.map.H) state.mapNotes = { H: state.map.H, items: [] };
    if (state.mapNotes.items.length >= 20) state.mapNotes.items.shift();
    state.mapNotes.items.push({ x: Math.round(p.x), y: Math.round(p.y), k: UI.ui.mapTool || 'circle' });
    renderAll(true);
    return true;
  }

  function onClick(e) {
    if (e.target.closest('#reveal')) { document.getElementById('reveal').hidden = true; return; }
    if (onMapClick(e)) return;
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const a = b.dataset.action;
    if (b.dataset.tab) { UI.ui.tab = b.dataset.tab; renderAll(true); return; }
    if (b.dataset.speed) { state.speed = Number(b.dataset.speed); G.setRunning(state, true); renderAll(true); return; }
    if (!a) return;
    const d = UI.ui.draft;
    switch (a) {
      case 'toggle': G.setRunning(state, state.paused); renderAll(true); break;
      case 'skip':
        if (state.modals.length) break;
        G.skipToNext(state, world); renderAll(true); break;
      case 'record': act(G.recordObs(state, world, b.dataset.node)); break;
      case 'balloon': {
        const r = act(G.launchBalloon(state, world, b.dataset.slot));
        if (r.ok) balloonAt = Date.now();
        break;
      }
      case 'assist': act(G.assistJudgment(state, world)); break;
      case 'zhou': act(G.askZhou(state, world)); break;
      case 'mapTool': UI.ui.mapTool = b.dataset.v; renderAll(true); break;
      case 'mapClear': state.mapNotes = null; renderAll(true); break;
      case 'adoptRef': {
        const rf = state.reference;
        Object.assign(d, { phenomenon: rf.phenomenon, tmax: rf.tmax, tmin: rf.tmin, wind: rf.wind, hazards: rf.hazards.slice() });
        renderAll(true); break;
      }
      case 'trend': {
        const i = Number(b.dataset.i), v = b.dataset.v === 'true';
        d.trend[i] = d.trend[i] === v ? null : v;
        renderAll(true); break;
      }
      case 'hire': act(G.hire(state, b.dataset.staff)); break;
      case 'dismiss': if (confirm('确定解聘？')) act(G.dismiss(state, b.dataset.role)); break;
      case 'help': helpOpen = true; UI.renderHelp(true); break;
      case 'closeHelp': helpOpen = false; UI.renderHelp(false); break;
      case 'sound': CK.audio.toggle(); b.textContent = CK.audio.on ? '🔊' : '🔈'; break;
      case 'draft':
        d[b.dataset.k] = b.dataset.k === 'wind' ? Number(b.dataset.v) : b.dataset.v;
        renderAll(true); break;
      case 'draftHz': {
        const i = d.hazards.indexOf(b.dataset.v);
        if (i >= 0) d.hazards.splice(i, 1); else d.hazards.push(b.dataset.v);
        renderAll(true); break;
      }
      case 'publish': {
        if (d.tmax === '' || d.tmin === '') { UI.toast('请填写最高、最低气温', true); break; }
        const r = act(G.publishForecast(state, { phenomenon: d.phenomenon, tmax: Number(d.tmax), tmin: Number(d.tmin), wind: d.wind, hazards: d.hazards, cloudSea: d.cloudSea, advice: d.advice, trend: d.trend }));
        if (r.ok) document.body.classList.add('stamped'), setTimeout(() => document.body.classList.remove('stamped'), 700);
        break;
      }
      case 'warn': act(G.sendWarning(state, UI.ui.warn.hazard, UI.ui.warn.target)); break;
      case 'visit': act(G.visitClient(state, b.dataset.client)); break;
      case 'inspect': act(G.inspect(state)); break;
      case 'calibrate': act(G.calibrate(state, b.dataset.inst)); break;
      case 'repairSelf': act(G.repairSelf(state, b.dataset.inst)); break;
      case 'repairHire': act(G.repairHire(state, b.dataset.inst)); break;
      case 'repairCounty': act(G.repairCounty(state, b.dataset.inst)); break;
      case 'buyInst':
        if (confirm('花 ' + CK.util.money(CK.observe.instrumentDef(b.dataset.inst).price) + ' 换一台新的？')) act(G.buyInstrument(state, b.dataset.inst));
        break;
      case 'upgrade': act(G.buyUpgrade(state, b.dataset.up)); break;
      case 'leave': act(G.giveLeave(state)); break;
      case 'choose': {
        const r = G.resolveModal(state, world, Number(b.dataset.i));
        act(r);
        break;
      }
      case 'save': save(false); break;
      case 'load': {
        const s = loadSaved();
        if (s) { start(s); UI.toast('已读取存档'); } else UI.toast('没有可用的存档', true);
        break;
      }
      case 'export': {
        const blob = new Blob([G.serialize(state)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = '守云人存档-' + CK.util.dateLabel(state.day).replace(/\s/g, '') + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        break;
      }
      case 'newGame':
        if (confirm('开始新的守站？当前进度会被新存档覆盖。')) { newGame(); save(true); }
        break;
      default: break;
    }
  }

  function onInput(e) {
    const t = e.target;
    const d = UI.ui.draft;
    if (t.dataset.draft && d) {
      d[t.dataset.draft] = t.type === 'checkbox' ? t.checked : t.value;
      if (t.type === 'checkbox') renderAll(true);
    }
    if (t.dataset.warn) UI.ui.warn[t.dataset.warn] = t.dataset.warn === 'target' ? Number(t.value) : t.value;
    if (t.dataset.delegate) { act(G.setDelegate(state, t.dataset.delegate, t.checked)); }
    if (t.dataset.setting === 'autoPause') { state.autoPause = t.checked; renderAll(true); }
  }

  function onKey(e) {
    if (!state || document.getElementById('app').hidden) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'h' || e.key === 'H') { helpOpen = !helpOpen; UI.renderHelp(helpOpen); return; }
    if (e.key === 'Escape' && helpOpen) { helpOpen = false; UI.renderHelp(false); return; }
    if (e.code === 'Space') { e.preventDefault(); G.setRunning(state, state.paused); renderAll(true); }
    if (['Digit1', 'Digit2', 'Digit4'].indexOf(e.code) >= 0) { state.speed = Number(e.code.slice(-1)); G.setRunning(state, true); renderAll(true); }
    const tabs = ['obs', 'map', 'forecast', 'clients', 'station', 'archive'];
    if (e.key === 'q' || e.key === 'e') {
      const i = tabs.indexOf(UI.ui.tab);
      UI.ui.tab = tabs[(i + (e.key === 'e' ? 1 : tabs.length - 1)) % tabs.length];
      renderAll(true);
    }
  }

  function init() {
    document.addEventListener('click', onClick);
    document.addEventListener('change', onInput);
    document.addEventListener('input', (e) => { if (e.target.dataset.draft && e.target.type === 'number') onInput(e); });
    document.addEventListener('keydown', onKey);
    const saved = loadSaved();
    const cont = document.getElementById('btnContinue');
    if (saved) {
      cont.hidden = false;
      cont.textContent = '继续守站（' + CK.util.dateLabel(saved.day) + '）';
      cont.onclick = () => start(saved);
    }
    document.getElementById('btnNew').onclick = () => {
      const v = document.getElementById('seedInput').value.trim();
      newGame(v ? CK.util.hashSeed(v) % 1e9 : undefined);
      save(true);
    };
    window.addEventListener('beforeunload', () => { if (state) save(true); });
    if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) navigator.serviceWorker.register('./sw.js').catch(() => {});
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(globalThis.CK = globalThis.CK || {});
