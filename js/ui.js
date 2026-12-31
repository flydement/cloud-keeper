/* 守云人 · 界面渲染（面板、天气图、预报台、客户、站务、档案、弹窗） */
(function (CK) {
  'use strict';
  const U = CK.util, C = CK.config, W = CK.weather, G = CK.game, O = CK.observe;

  const ui = { tab: 'obs', draft: null, warn: { hazard: 'rainstorm', target: null } };

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function pct(x) { return x === null || x === undefined ? '—' : Math.round(x * 100) + '%'; }
  function fmt(k, v) {
    if (v === null || v === undefined) return '<span class="bad">--</span>';
    const vd = C.VARS[k];
    if (k === 'WD') return windDirName(v) + '（' + Math.round(v) + '°）';
    return v.toFixed(vd.digits) + ' ' + vd.unit;
  }
  function windDirName(deg) {
    const n = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
    return n[Math.round(((deg % 360) + 360) % 360 / 45) % 8] + '风';
  }
  function hz(id) { return C.HAZARDS.find((h) => h.id === id).name; }

  // ---------------- 顶栏 ----------------
  function renderTop(state) {
    const $ = (id) => document.getElementById(id);
    $('date').textContent = U.fullDateLabel(state.day);
    $('time').textContent = U.clockLabel(state.minute);
    $('phase').textContent = C.PHASES[G.phaseIdx(state.minute)].name + '时段';
    $('funds').textContent = U.money(state.funds);
    $('funds').classList.toggle('bad', state.funds < 0);
    const lv = G.repLevel(state);
    $('rep').textContent = '口碑 ' + '★'.repeat(lv) + '☆'.repeat(5 - lv);
    $('rank').textContent = C.RANKS[state.rank - 1].name;
    const w = G.windowStats(state, 7);
    $('acc7').textContent = '7 日准确率 ' + (state.results.length ? pct(w.forecastAcc) : '—');
    document.querySelectorAll('[data-speed]').forEach((b) => b.classList.toggle('on', !state.paused && Number(b.dataset.speed) === state.speed));
    const pb = document.querySelector('[data-action="toggle"]');
    pb.textContent = state.paused ? '▶ 继续' : '⏸ 暂停';
    pb.classList.toggle('on', state.paused);
  }

  // ---------------- 侧栏 ----------------
  function renderSide(state) {
    const items = [
      [390, '06:30', '广播推送今日预报'],
      [420, '07:00', '早观 · 放球', state.obsToday.o07],
      [480, '08:00', '天气图更新'],
      [840, '14:00', '午观', state.obsToday.o14],
      [960, '16:00', '县台指导预报'],
      [1140, '19:00', '晚间放球'],
      [1200, '20:00', '晚观 · 天气图更新', state.obsToday.o20],
      [1230, '20:30', '验证今日 · 发布明日', state.forecasts[state.day + 1]],
    ];
    let html = '<h3>今日日程</h3><ol class="sched">';
    items.forEach((it) => {
      const past = state.minute >= it[0];
      const done = it[3] && !it[3].missing;
      const missed = it[3] && it[3].missing;
      html += '<li class="' + (past ? 'past ' : '') + (done ? 'done' : missed ? 'missed' : '') + '"><b>' + it[1] + '</b> ' + it[2] + (done ? ' ✓' : missed ? ' ✗' : '') + '</li>';
    });
    html += '</ol>';
    const tasks = G.tutorialTasks(state);
    if (tasks.length) {
      html += '<h3>新手引导</h3>';
      tasks.forEach((t) => {
        html += '<div class="tut"><b>' + esc(t.title) + '</b><ul>' + t.items.map((i) => '<li class="' + (i[1] ? 'done' : '') + '">' + (i[1] ? '☑ ' : '☐ ') + esc(i[0]) + '</li>').join('') + '</ul></div>';
      });
    }
    document.getElementById('schedule').innerHTML = html;
    const msgs = state.messages.slice(-40).reverse();
    document.getElementById('messages').innerHTML = '<h3>消息</h3>' + msgs.map((m) =>
      '<div class="msg ' + m.kind + '"><span class="mt">' + esc(U.dateLabel(m.day).replace(' 月 ', '/').replace(' 日', '')) + ' ' + U.clockLabel(m.minute) + (m.who ? ' · ' + esc(m.who) : '') + '</span>' + esc(m.text) + '</div>').join('');
  }

  // ---------------- 观测场 ----------------
  function renderObs(state, world) {
    let html = '<div class="grid3">';
    C.OBS_NODES.forEach((n) => {
      const rec = state.obsToday[n.key];
      const open = G.nodeOpen(state, n);
      let status, cls;
      if (rec && rec.missing) { status = '缺测'; cls = 'missed'; }
      else if (rec) { status = { player: '已记录', assistant: '小陆已记录', auto: '自动站已采集' }[rec.by] + (rec.onTime ? '' : ' · 迟报'); cls = 'done'; }
      else if (open) { status = '记录窗口开放中'; cls = 'open'; }
      else if (state.minute < n.hour * 60) { status = n.hour + ':00 开始'; cls = ''; }
      else { status = '已关闭'; cls = 'missed'; }
      html += '<div class="card node ' + cls + '"><div class="card-h"><b>' + n.label + '</b><span>' + status + '</span></div>';
      if (rec && !rec.missing) {
        html += '<table class="vals">' + Object.keys(rec.values).map((k) => '<tr><td>' + C.VARS[k].name + '</td><td>' + fmt(k, rec.values[k]) + '</td></tr>').join('') + '</table>';
        if (rec.flags.length) html += '<div class="qc">' + rec.flags.map((f) => '⚠ ' + esc(f.msg)).join('<br>') + '</div>';
      } else if (open && !rec) {
        html += '<p class="muted">读百叶箱、雨量筒、风杆和气压计，2 小时内上报算及时。</p><button class="primary" data-action="record" data-node="' + n.key + '">记录并上报</button>';
      }
      const nb = state.neighborToday[n.key];
      if (nb) html += '<div class="nb">县城站（海拔 200 米）参考：' + nb.T + '℃ · ' + nb.P + ' hPa · ' + nb.W + ' m/s · ' + nb.RH + '%<br><span class="muted">山顶通常比县城低约 7℃、风大约 1.7 倍、湿度高约 8%</span></div>';
      html += '</div>';
    });
    html += '</div>';

    // 探空气球
    html += '<div class="card"><div class="card-h"><b>探空气球</b><span>¥' + C.BALLOON.cost + '/次 · 今日 ' + Object.keys(state.balloonsToday).length + '/2</span></div><p class="muted">高空温湿压风数据让天气图视野从 24 小时延伸到 48 小时，辅助判断也更集中。大风天气球容易丢。</p><div class="row">';
    C.BALLOON.slots.forEach((s) => {
      const b = state.balloonsToday[s.key];
      const open = G.balloonWindow(state, s);
      html += b ? '<span class="pill ' + (b.lost ? 'bad' : 'good') + '">' + s.label + (b.lost ? ' · 丢失' : ' · 已升空') + '</span>'
        : '<button ' + (open ? '' : 'disabled') + ' data-action="balloon" data-slot="' + s.key + '">' + s.label + (open ? '' : '（' + s.from + ':00—' + s.to + ':00）') + '</button>';
    });
    html += '</div></div>';

    // 趋势
    const recs = state.obsLog.filter((r) => !r.missing && r.values.P !== null && r.values.P !== undefined).slice(-9);
    if (recs.length >= 2) {
      html += '<div class="card"><div class="card-h"><b>本站记录趋势</b><span>最近 ' + recs.length + ' 次</span></div>' + sparkline(recs.map((r) => r.values.P), '气压 hPa') + sparkline(recs.map((r) => r.values.T), '气温 ℃') + sparkline(recs.map((r) => r.values.RH), '湿度 %') + '</div>';
    }
    return html;
  }

  function sparkline(vals, label) {
    const v = vals.filter((x) => x !== null && x !== undefined);
    if (v.length < 2) return '';
    const lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
    const span = hi - lo || 1;
    const pts = v.map((x, i) => (i / (v.length - 1) * 200).toFixed(1) + ',' + (34 - (x - lo) / span * 28).toFixed(1)).join(' ');
    const d = v[v.length - 1] - v[0];
    return '<div class="spark"><span>' + label + '</span><svg viewBox="0 0 200 38" preserveAspectRatio="none"><polyline points="' + pts + '"/></svg><span class="' + (d < 0 ? 'down' : 'up') + '">' + v[v.length - 1] + '（' + (d >= 0 ? '+' : '') + d.toFixed(1) + '）</span></div>';
  }

  // ---------------- 天气图 ----------------
  function renderMap(state, world) {
    if (!state.map) return '<div class="card"><p>天气图每天 08:00 和 20:00 更新，放球后会立即刷新。</p></div>';
    const snap = W.mapSnapshot(world, state.map.H, state.map.horizon);
    const M = W.MAP;
    let s = '<svg class="wxmap" viewBox="0 0 ' + M.w + ' ' + M.h + '" role="img" aria-label="地面天气图">';
    s += '<rect width="' + M.w + '" height="' + M.h + '" class="paper"/>';
    for (let x = 40; x < M.w; x += 80) s += '<line x1="' + x + '" y1="0" x2="' + x + '" y2="' + M.h + '" class="grid"/>';
    for (let y = 30; y < M.h; y += 80) s += '<line x1="0" y1="' + y + '" x2="' + M.w + '" y2="' + y + '" class="grid"/>';
    s += '<path d="M470 0 C 450 80, 520 120, 480 200 S 540 300, 520 420 L640 420 L640 0 Z" class="sea"/>';
    s += '<text x="580" y="380" class="sea-t">东 海</text>';
    s += '<defs><filter id="mblur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter>' +
      '<clipPath id="radarClip"><circle cx="' + snap.station.x + '" cy="' + snap.station.y + '" r="150"/></clipPath></defs>';
    if (state.upgrades.satellite) s += satelliteLayer(snap);
    if (state.upgrades.radar) s += radarLayer(snap);
    snap.items.forEach((it) => { s += drawSystem(it); });
    s += '<circle cx="' + snap.station.x + '" cy="' + snap.station.y + '" r="5" class="stn"/><text x="' + (snap.station.x - 8) + '" y="' + (snap.station.y + 20) + '" text-anchor="end" class="stn-t">望海岭 ' + snap.stationP + '</text>';
    const L = 24 * M.pxPerHour;
    s += '<g transform="translate(20 ' + (M.h - 24) + ')"><line x1="0" y1="0" x2="' + L + '" y2="0" class="scale"/><line x1="0" y1="-4" x2="0" y2="4" class="scale"/><line x1="' + L + '" y1="-4" x2="' + L + '" y2="4" class="scale"/><text x="' + (L / 2) + '" y="-6" text-anchor="middle" class="lbl">系统约 24 小时移动距离</text></g>';
    const notes = state.mapNotes && state.mapNotes.H === state.map.H ? state.mapNotes.items : [];
    notes.forEach((n) => {
      if (n.k === 'circle') s += '<ellipse cx="' + n.x + '" cy="' + n.y + '" rx="34" ry="26" class="pencil"/>';
      else if (n.k === 'cross') s += '<path d="M' + (n.x - 9) + ' ' + (n.y - 9) + ' L' + (n.x + 9) + ' ' + (n.y + 9) + ' M' + (n.x + 9) + ' ' + (n.y - 9) + ' L' + (n.x - 9) + ' ' + (n.y + 9) + '" class="pencil"/>';
      else s += '<text x="' + n.x + '" y="' + n.y + '" class="pencil-t" text-anchor="middle">' + esc(n.k) + '</text>';
    });
    s += '</svg>';
    const hh = (state.map.H % 24 + 24) % 24;
    const fresh = state.lastBalloonH >= state.map.H - 13;
    const tool = ui.mapTool || 'circle';
    const tools = [['circle', '○ 圈注'], ['cross', '✕ 标记'], ['雨?', '写“雨?”'], ['霜?', '写“霜?”'], ['风!', '写“风!”']];
    const bar = '<div class="row maptools"><span class="muted">分析板：点图上做铅笔标注</span>' + tools.map((t) => '<button class="chip ' + (tool === t[0] ? 'on' : '') + '" data-action="mapTool" data-v="' + t[0] + '">' + t[1] + '</button>').join('') +
      (notes.length ? '<button class="ghost" data-action="mapClear">擦掉</button>' : '') + '</div>';
    return '<div class="card"><div class="card-h"><b>' + U.dateLabel(Math.floor(state.map.H / 24)) + ' ' + String(hh).padStart(2, '0') + ':00 地面天气图</b><span>视野 ' + state.map.horizon + ' 小时' + (fresh ? ' · 含探空数据' : ' · 放球可延伸到 48 小时') + '</span></div>' + s +
      bar + '<div class="legend">' + (state.upgrades.satellite ? '<span><i class="lg-sat">☁</i>卫星云图</span>' : '') + (state.upgrades.radar ? '<span><i class="lg-radar">◉</i>雷达回波（绿/黄/红 = 弱/中/强）</span>' : '') + '<span><i class="lg-low">低</i>低压：气压低、湿度大，靠近时多云雨</span><span><i class="lg-high">高</i>高压：晴好少风，春秋夜里易降温</span><span><i class="lg-cf">▲</i>冷锋：过境时风雨，之后转北风、降温</span><span><i class="lg-ty">୭</i>台风</span><span>虚线：远处系统，位置和强度不确定</span><span>箭头：移动方向</span></div></div>';
  }

  function frontPoints(it, n) {
    const rad = it.heading * Math.PI / 180, vx = Math.sin(rad), vy = -Math.cos(rad);
    const px = -vy, py = vx, L = 150;
    const x1 = it.x - px * L, y1 = it.y - py * L, x2 = it.x + px * L, y2 = it.y + py * L;
    const cx = it.x - vx * 25, cy = it.y - vy * 25;
    const pts = [];
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      pts.push([(1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2, (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2]);
    }
    return pts;
  }

  /** 卫星云图：低压、冷锋、台风附近的云团 */
  function satelliteLayer(snap) {
    let s = '<g class="sat" filter="url(#mblur)">';
    snap.items.forEach((it) => {
      if (it.type === 'low') s += '<ellipse cx="' + (it.x + 20) + '" cy="' + (it.y - 10) + '" rx="' + (60 + it.amp * 40) + '" ry="' + (40 + it.amp * 25) + '"/>';
      else if (it.type === 'typhoon') s += '<circle cx="' + it.x + '" cy="' + it.y + '" r="' + (55 + it.amp * 30) + '"/>';
      else if (it.type === 'cold_front') frontPoints(it, 6).forEach((p) => { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (18 + it.amp * 10) + '"/>'; });
    });
    return s + '</g>';
  }

  /** 雷达回波：站点 150 像素范围内的降水强度 */
  function radarLayer(snap) {
    const col = (a) => a < 0.8 ? '#5cb85c' : a < 1.3 ? '#e7b416' : '#d9534f';
    let s = '<circle cx="' + snap.station.x + '" cy="' + snap.station.y + '" r="150" class="radar-ring"/><g clip-path="url(#radarClip)" class="radar" filter="url(#mblur)">';
    snap.items.forEach((it) => {
      if (it.type === 'low' || it.type === 'typhoon') s += '<circle cx="' + it.x + '" cy="' + it.y + '" r="' + (25 + it.amp * 25) + '" fill="' + col(it.type === 'typhoon' ? 1.6 : it.amp) + '"/>';
      else if (it.type === 'cold_front') frontPoints(it, 7).forEach((p) => { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="12" fill="' + col(it.amp) + '"/>'; });
    });
    return s + '</g>';
  }

  function drawSystem(it) {
    const cls = it.fuzzy ? ' fuzzy' : '';
    let s = '<g class="sys ' + it.type + cls + '">';
    const rad = it.heading * Math.PI / 180, vx = Math.sin(rad), vy = -Math.cos(rad);
    const arrow = (len) => '<line x1="' + it.x + '" y1="' + it.y + '" x2="' + (it.x + vx * len) + '" y2="' + (it.y + vy * len) + '" class="mv"/>' +
      '<path d="M' + (it.x + vx * len) + ' ' + (it.y + vy * len) + ' l' + (-vx * 8 - vy * 5) + ' ' + (-vy * 8 + vx * 5) + ' M' + (it.x + vx * len) + ' ' + (it.y + vy * len) + ' l' + (-vx * 8 + vy * 5) + ' ' + (-vy * 8 - vx * 5) + '" class="mv"/>';
    if (it.type === 'low' || it.type === 'high' || it.type === 'typhoon') {
      const step = it.type === 'typhoon' ? 18 : 26;
      const rings = it.type === 'typhoon' ? 5 : Math.max(2, Math.round(it.amp * 3));
      for (let k = 1; k <= rings; k++) {
        const r = k * step;
        const p = it.centerP + (it.type === 'high' ? -4 : 4) * k * (it.type === 'typhoon' ? 2 : 1);
        s += '<ellipse cx="' + it.x + '" cy="' + it.y + '" rx="' + (r * 1.25) + '" ry="' + r + '" class="iso"/>';
        if (k <= 3) s += '<text x="' + (it.x + r * 1.25 * 0.72) + '" y="' + (it.y - r * 0.7) + '" class="iso-t">' + Math.round(p) + '</text>';
      }
      if (it.type === 'typhoon') {
        s += '<path d="M' + it.x + ' ' + (it.y - 14) + ' a14 14 0 1 1 -10 24 M' + it.x + ' ' + (it.y + 14) + ' a14 14 0 1 1 10 -24" class="ty"/>';
        s += '<text x="' + it.x + '" y="' + (it.y + 34) + '" text-anchor="middle" class="sys-t ty-t">台风' + esc(it.name) + ' ' + it.centerP + '</text>';
      } else {
        s += '<text x="' + it.x + '" y="' + (it.y + 8) + '" text-anchor="middle" class="sys-c ' + (it.type === 'low' ? 'c-low' : 'c-high') + '">' + (it.type === 'low' ? '低' : '高') + '</text>';
        s += '<text x="' + it.x + '" y="' + (it.y + 26) + '" text-anchor="middle" class="sys-t">' + it.centerP + (it.fuzzy ? '?' : '') + '</text>';
      }
      s += arrow(38);
    } else if (it.type === 'cold_front') {
      const px = -vy, py = vx; // 垂直于移动方向
      const L = 150;
      const x1 = it.x - px * L, y1 = it.y - py * L, x2 = it.x + px * L, y2 = it.y + py * L;
      const cx = it.x - vx * 25, cy = it.y - vy * 25;
      s += '<path d="M' + x1 + ' ' + y1 + ' Q ' + cx + ' ' + cy + ' ' + x2 + ' ' + y2 + '" class="cf"/>';
      for (let k = -3; k <= 3; k++) {
        const t = (k + 3.5) / 7;
        const bx = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2;
        const by = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2;
        s += '<path d="M' + (bx - px * 7) + ' ' + (by - py * 7) + ' L' + (bx + vx * 10) + ' ' + (by + vy * 10) + ' L' + (bx + px * 7) + ' ' + (by + py * 7) + ' Z" class="cf-t"/>';
      }
      s += arrow(34);
    }
    return s + '</g>';
  }

  // ---------------- 预报台 ----------------
  function ensureDraft(state) {
    const target = state.day + 1;
    if (!ui.draft || ui.draft.target !== target) {
      ui.draft = { target, phenomenon: '', tmax: '', tmin: '', wind: -1, hazards: [], cloudSea: false, advice: true, trend: [null, null] };
    }
    if (!ui.warn.target || ui.warn.target <= state.day) ui.warn.target = state.day + 1;
    return ui.draft;
  }

  function renderForecast(state, world) {
    const target = state.day + 1;
    const dr = ensureDraft(state);
    let left = '';
    // 实况摘要
    const recs = state.obsLog.filter((r) => !r.missing);
    const last = recs[recs.length - 1];
    if (last) {
      const dayAgo = recs.filter((r) => r.day === last.day - 1 && r.node === last.node)[0];
      const dp = dayAgo && last.values.P !== null && dayAgo.values.P !== null ? last.values.P - dayAgo.values.P : null;
      left += '<div class="card"><div class="card-h"><b>本站实况</b><span>' + U.dateLabel(last.day) + ' ' + C.OBS_NODES.find((n) => n.key === last.node).label + '</span></div>' +
        '<p>' + fmt('T', last.values.T) + ' · 湿度 ' + fmt('RH', last.values.RH) + ' · ' + fmt('P', last.values.P) + (dp !== null ? '（24 小时 ' + (dp >= 0 ? '+' : '') + dp.toFixed(1) + '）' : '') + '<br>' + fmt('WD', last.values.WD) + ' ' + fmt('W', last.values.W) + ' · 降水 ' + fmt('R', last.values.R) + '</p>' +
        (last.flags.length ? '<p class="qc">质控提示：' + last.flags.map((f) => esc(f.msg)).join('；') + '</p>' : '') + '</div>';
    }
    // 县台指导
    if (state.guidance && state.guidance.day === target) {
      const g = state.guidance;
      left += '<div class="card"><div class="card-h"><b>县台指导预报</b><span>准确率约 65%—75%</span></div><p>' + g.phenomenon + ' ' + g.tmin + '～' + g.tmax + '℃ · ' + C.WIND_BUCKETS[g.wind] + (g.hazards.length ? ' · ⚠ ' + g.hazards.map(hz).join('、') : '') + '</p></div>';
    } else left += '<div class="card muted">县台指导预报 16:00 到。</div>';
    // 辅助判断
    if (state.assist && state.assist.day === target) {
      const a = state.assist.data;
      left += '<div class="card"><div class="card-h"><b>辅助判断</b><span>' + a.members + ' 组推演' + (state.assist.spread < 7 ? ' · 含探空' : '') + '</span></div>' +
        a.options.map((o) => '<div class="bar"><span>' + o.phenomenon + '</span><i style="width:' + Math.round(o.p * 100) + '%"></i><em>' + pct(o.p) + '</em></div>').join('') +
        '<p class="muted">最高 ' + a.tmax.lo + '～' + a.tmax.hi + '℃ · 最低 ' + a.tmin.lo + '～' + a.tmin.hi + '℃ · 风力 ' + a.wind.map((p, i) => p >= 0.2 ? C.WIND_BUCKETS[i] + ' ' + pct(p) : '').filter(Boolean).join(' / ') +
        (a.hazards.length ? '<br>可能的灾害：' + a.hazards.map((x) => hz(x.id) + ' ' + pct(x.p)).join('、') : '') + '</p></div>';
    } else {
      left += '<div class="card"><div class="card-h"><b>辅助判断</b><span>占用 1 个时段</span></div><p class="muted">把天气图上的系统前后挪一挪、强弱调一调，推演 24 组可能，只给概率不给答案。</p><button data-action="assist">做一次辅助判断</button></div>';
    }
    if (state.zhou && state.zhou.day === target) left += '<div class="card"><div class="card-h"><b>周工的经验判断</b><span>约八成准</span></div><p class="tip">' + esc(state.zhou.text) + '</p></div>';
    else if (state.day >= 7) left += '<div class="card"><div class="card-h"><b>请教周工</b><span>每周 1 次 · 不占时段</span></div><p class="muted">退休老站长只讲趋势，不给具体数字。</p><button data-action="zhou" ' + (state.zhouWeek === Math.floor(state.day / 7) ? 'disabled' : '') + '>打电话问问周工</button></div>';
    if (state.reference && state.reference.day === target) {
      const rf = state.reference;
      left = '<div class="card"><div class="card-h"><b>小雅的参考预报</b><span>带误差，可对照</span></div><p>' + rf.phenomenon + ' ' + rf.tmin + '～' + rf.tmax + '℃ · ' + C.WIND_BUCKETS[rf.wind] + (rf.hazards.length ? ' · ⚠ ' + rf.hazards.map(hz).join('、') : '') + '</p>' +
        (state.forecasts[target] ? '' : '<button data-action="adoptRef">填入预报单</button>') + '</div>' + left;
    }
    if (G.commsDown(state)) left = '<div class="card alert">通信中断：今天发不出预报和预警。卫星电话可以解决。</div>' + left;
    const tips = state.tips.map((id) => id === 'oldMap' ? '周工老笔记：冷锋过后转晴无风，夜半必霜。' : (C.LOCAL_TIPS.find((t) => t.id === id) || {}).text).filter(Boolean);
    if (tips.length) left += '<div class="card"><div class="card-h"><b>本地经验</b></div>' + tips.map((t) => '<p class="tip">' + esc(t) + '</p>').join('') + '</div>';

    // 预报单
    let right = '';
    const pub = state.forecasts[target];
    const wkTag = U.isWeekend(target) ? '<span class="pill warn">周末</span>' : '';
    if (pub) {
      right += '<div class="card paper-card"><div class="card-h"><b>次日预报单 · ' + U.dateLabel(target) + ' ' + C.WEEKDAYS[U.weekday(target)] + '</b>' + wkTag + '</div>' +
        '<p class="big">' + esc(G.describeCard(pub)) + '</p>' + (pub.cloudSea ? '<p>专项：明晨可能出现云海</p>' : '') + '<div class="stamp">已发布</div><p class="muted">' + U.clockLabel(pub.publishedMinute) + ' 盖章发布，明晚 20:30 揭晓。</p></div>';
    } else {
      right += '<div class="card paper-card"><div class="card-h"><b>次日预报单 · ' + U.dateLabel(target) + ' ' + C.WEEKDAYS[U.weekday(target)] + '</b>' + wkTag + '</div>';
      right += '<label class="lbl">天气现象</label><div class="chips">' + C.PHENOMENA.map((p) => '<button class="chip ' + (dr.phenomenon === p ? 'on' : '') + '" data-action="draft" data-k="phenomenon" data-v="' + p + '">' + p + '</button>').join('') + '</div>';
      right += '<label class="lbl">气温（误差 ≤2℃ 算命中）</label><div class="row temps">最低 <input type="number" step="1" data-draft="tmin" value="' + esc(dr.tmin) + '"> ℃ · 最高 <input type="number" step="1" data-draft="tmax" value="' + esc(dr.tmax) + '"> ℃</div>';
      right += '<label class="lbl">风力</label><div class="chips">' + C.WIND_BUCKETS.map((b, i) => '<button class="chip ' + (dr.wind === i ? 'on' : '') + '" data-action="draft" data-k="wind" data-v="' + i + '">' + b + '</button>').join('') + '</div>';
      right += '<label class="lbl">灾害预警（报对加分，漏报重罚，空报扣分；暴雨/寒潮/台风权重 ×2）</label><div class="chips">' + C.HAZARDS.map((h) => '<button class="chip warn ' + (dr.hazards.indexOf(h.id) >= 0 ? 'on' : '') + '" data-action="draftHz" data-v="' + h.id + '">' + h.name + '</button>').join('') + '</div>';
      if (state.clients.scenic.status === 'active') right += '<label class="check"><input type="checkbox" data-draft="cloudSea" ' + (dr.cloudSea ? 'checked' : '') + '> 专项：明晨云海（景区）</label>';
      right += '<label class="lbl">3 天趋势（可选，婚庆和景区看重周末趋势）</label><div class="row">' + [0, 1].map((i) => {
        const day = target + 1 + i;
        const tag = U.dateLabel(day) + (U.isWeekend(day) ? '（周末）' : '');
        return '<span class="trend">' + tag + ' ' + [[true, '有雨'], [false, '无雨']].map((o) => '<button class="chip ' + (dr.trend[i] === o[0] ? 'on' : '') + '" data-action="trend" data-i="' + i + '" data-v="' + o[0] + '">' + o[1] + '</button>').join('') + '</span>';
      }).join('') + '</div>';
      right += '<label class="check"><input type="checkbox" data-draft="advice" ' + (dr.advice ? 'checked' : '') + '> 附一句农事/出行建议</label>';
      right += '<button class="primary big" data-action="publish">盖章发布</button></div>';
    }
    // 专项预警
    const wt = ui.warn;
    right += '<div class="card"><div class="card-h"><b>专项预警</b><span>点对点通知，提前 1—3 天</span></div><div class="row">' +
      '<select data-warn="hazard">' + C.HAZARDS.map((h) => '<option value="' + h.id + '" ' + (wt.hazard === h.id ? 'selected' : '') + '>' + h.name + '</option>').join('') + '</select>' +
      '<select data-warn="target">' + [1, 2, 3].map((k) => '<option value="' + (state.day + k) + '" ' + (wt.target === state.day + k ? 'selected' : '') + '>' + U.dateLabel(state.day + k) + '（' + k + ' 天后）</option>').join('') + '</select>' +
      '<button data-action="warn">发送预警</button></div>';
    const active = state.warnings.filter((w) => w.target > state.day || (w.target === state.day && !w.resolved));
    if (active.length) right += '<ul class="warns">' + active.map((w) => '<li><i class="light ' + (CK.forecast.hazardWeight(w.hazard) > 1 ? 'red' : 'yellow') + '"></i>' + hz(w.hazard) + ' → ' + U.dateLabel(w.target) + '</li>').join('') + '</ul>';
    right += '<p class="muted">发得早又准，客户信任大涨；空报会被埋怨。专项预警也计入当天的预警得分。</p></div>';

    // 昨日验证
    const r = state.results[state.results.length - 1];
    if (r) right += resultCard(r);

    return '<div class="split"><div>' + left + '</div><div>' + right + '</div></div>';
  }

  function resultCard(r) {
    const g = { hit: '命中', near: '偏差', miss: '失误' };
    const hzs = r.score.hazards.map((x) => hz(x.id) + { hit: ' 报对', missed: ' 漏报', false: ' 空报' }[x.grade] + '（' + (x.pts > 0 ? '+' : '') + x.pts + '）').join('、');
    return '<div class="card result"><div class="card-h"><b>' + U.dateLabel(r.day) + ' 验证</b><span class="' + (r.score.acc >= 0.7 ? 'good' : r.score.acc < 0.4 ? 'bad' : '') + '">' + r.score.total + '/' + r.score.max + ' · ' + pct(r.score.acc) + '</span></div>' +
      '<table class="vals"><tr><th></th><th>预报</th><th>实况</th><th></th></tr>' +
      '<tr><td>现象</td><td>' + (r.card ? r.card.phenomenon : '未发布') + '</td><td>' + r.actual.phenomenon + '</td><td>' + g[r.score.ph] + '</td></tr>' +
      '<tr><td>气温</td><td>' + (r.card ? r.card.tmin + '～' + r.card.tmax : '—') + '</td><td>' + r.actual.tmin + '～' + r.actual.tmax + '</td><td>' + g[r.score.temp] + '</td></tr>' +
      '<tr><td>风力</td><td>' + (r.card ? C.WIND_BUCKETS[r.card.wind] : '—') + '</td><td>' + C.WIND_BUCKETS[r.actual.wind] + '</td><td>' + g[r.score.wind] + '</td></tr>' +
      '<tr><td>降水</td><td></td><td>' + r.actual.rain + ' mm</td><td></td></tr></table>' +
      (hzs ? '<p>预警：' + hzs + '</p>' : '') + '</div>';
  }

  // ---------------- 客户 ----------------
  function renderClients(state) {
    let html = G.roadBlocked(state) ? '<div class="card alert">山路塌方中，暂时不能上门服务。</div>' : '';
    html += '<div class="grid2">';
    C.CLIENTS.forEach((c) => {
      const cs = state.clients[c.id];
      const st = { none: '尚未合作', offered: '洽谈中', declined: '再考虑中', active: '合作中', lost: '已流失' }[cs.status];
      html += '<div class="card client ' + cs.status + '"><div class="card-h"><b>' + c.name + ' · ' + c.contact + '</b><span>' + st + '</span></div>';
      html += '<p>需求：' + c.need + '<br>月服务费 ' + U.money(c.fee) + ' · 续约门槛 ' + c.metricName + ' ≥' + pct(c.threshold) + '</p>';
      if (cs.status === 'active' || cs.status === 'lost') {
        const m = G.clientMetric(state, c.id);
        html += '<div class="trust"><span>信任</span><i style="width:' + cs.trust + '%" class="' + (cs.trust >= 80 ? 'hi' : cs.trust < 30 ? 'lo' : '') + '"></i><em>' + Math.round(cs.trust) + '</em></div>';
        html += '<p class="muted">本月' + c.metricName + '：' + (m === null ? '暂无样本' : pct(m)) + ' · 信任 ≥80 会转介绍，<30 暂停付费</p>';
        const lights = cs.lights.slice(-4);
        if (lights.length) html += '<p>预警信号：' + lights.map((l) => '<i class="light ' + l.level + '"></i>' + U.dateLabel(l.day)).join(' ') + '</p>';
        if (cs.status === 'active') html += '<button data-action="visit" data-client="' + c.id + '">下午上门服务（信任 +6，每周 1 次）</button>';
      } else if (cs.status === 'none') {
        html += '<p class="muted">' + (c.needRank ? '升到' + C.RANKS[c.needRank - 1].name + '后会主动联系' : c.needRep ? '第 ' + (c.offerDay + 1) + ' 天后，口碑到 ' + c.needRep + ' 星会主动联系' : '预计第 ' + (c.offerDay + 1) + ' 天来电') + '</p>';
      }
      html += '</div>';
    });
    html += '</div>';
    return html;
  }

  // ---------------- 站务 ----------------
  function renderStation(state) {
    let html = G.roadBlocked(state) ? '<div class="card alert">山路塌方中：师傅、补给和上门服务都过不去。</div>' : '';
    html += G.outageToday(state) ? '<div class="card alert">市电中断中：' + (state.upgrades.generator ? '发电机供电' : '自动站停摆') + ' · ' + (state.upgrades.satPhone ? '卫星电话可用' : '通信中断') + '</div>' : '';
    html += '<div class="card"><div class="card-h"><b>今日时段安排</b><span>每个时段可做 1 件需要花时间的事</span></div><div class="row">' +
      C.PHASES.map((p, i) => '<span class="pill ' + (state.slots[i] ? 'used' : '') + (G.phaseIdx(state.minute) === i ? ' now' : '') + '">' + p.name + '：' + esc(state.slots[i] || '空闲') + '</span>').join('') + '</div></div>';
    html += '<div class="card"><div class="card-h"><b>仪器</b><button data-action="inspect">巡检全部（占用时段）</button></div><table class="inst"><tr><th>仪器</th><th>状态</th><th>校准</th><th>操作</th></tr>';
    C.INSTRUMENTS.forEach((def) => {
      const inst = state.instruments[def.id];
      const od = O.overdueDays(inst, state.day);
      const left = def.calDays - (state.day - inst.lastCal);
      const status = inst.health === 'ok' ? '<span class="good">正常</span>' : inst.known ? '<span class="bad">' + G.healthName(inst.health) + '</span>' : '<span class="muted">正常？</span>';
      html += '<tr><td>' + def.name + (inst.aged ? ' <span class="pill warn">老化</span>' : '') + '</td><td>' + status + '</td><td>' + (od > 0 ? '<span class="bad">超期 ' + od + ' 天</span>' : left <= 3 ? '<span class="warn-t">' + left + ' 天后到期</span>' : '剩 ' + left + ' 天') + '</td><td class="ops">' +
        '<button data-action="calibrate" data-inst="' + def.id + '">校准 ¥' + def.calCost + '</button>' +
        (inst.health !== 'ok' && inst.known ? '<button data-action="repairSelf" data-inst="' + def.id + '">自修</button><button data-action="repairHire" data-inst="' + def.id + '">请师傅 ¥300</button><button data-action="repairCounty" data-inst="' + def.id + '">县局调拨</button>' : '') +
        '<button class="ghost" data-action="buyInst" data-inst="' + def.id + '">换新 ¥' + def.price + '</button></td></tr>';
    });
    html += '</table><p class="muted">故障不会自己报出来：留意读数卡死、与县城站差异过大，或者做一次巡检。超期未校准读数会慢慢漂移。</p></div>';

    const a = state.assistant;
    const away = a.awayUntil >= state.day;
    html += '<div class="grid2"><div class="card"><div class="card-h"><b>观测员 · 小陆</b><span>' + (away ? '休假中' : '在岗') + ' · 月薪 ' + U.money(a.salary) + '</span></div>' +
      '<p>技能 ' + a.skill + ' 级 · 录入错误率约 ' + pct(Math.max(0.03, 0.11 - a.skill * 0.015) + (a.morale < 30 ? 0.05 : 0)) + '</p>' +
      '<div class="trust"><span>心情</span><i style="width:' + a.morale + '%" class="' + (a.morale < 30 ? 'lo' : '') + '"></i><em>' + Math.round(a.morale) + '</em></div>' +
      '<p class="lbl">交给小陆代做</p><div class="row">' + [['o07', '07 时'], ['o14', '14 时'], ['o20', '20 时'], ['balloon', '放球']].map((k) =>
        '<label class="check"><input type="checkbox" data-delegate="' + k[0] + '" ' + (a.delegate[k[0]] ? 'checked' : '') + '> ' + k[1] + '</label>').join('') + '</div>' +
      '<button data-action="leave" ' + (away ? 'disabled' : '') + '>放他下山休两天</button></div>';

    html += '<div class="card"><div class="card-h"><b>招聘</b><span>月底随工资结算</span></div><div class="grid3">' + C.STAFF.map((d) => {
      const cur = state.staff && state.staff[d.role];
      const mine = cur && cur.id === d.id;
      const lock = d.needRank && state.rank < d.needRank ? '需' + C.RANKS[d.needRank - 1].name : d.fromDay && state.day < d.fromDay ? '第 ' + (d.fromDay + 1) + ' 天后' : '';
      return '<div class="up ' + (mine ? 'built' : '') + '"><b>' + d.roleName + ' · ' + d.name + '</b><span>月薪 ' + U.money(d.salary) + '</span><p>' + d.desc + '</p>' +
        (mine ? '<button class="ghost" data-action="dismiss" data-role="' + d.role + '">解聘</button>' : lock ? '<span class="pill">' + lock + '</span>' : '<button data-action="hire" data-staff="' + d.id + '">聘用</button>') + '</div>';
    }).join('') + '</div></div>';
    const rk = C.RANKS[state.rank - 1], nx = C.RANKS[state.rank];
    const w30 = G.windowStats(state, 30);
    html += '<div class="card"><div class="card-h"><b>站级 · ' + rk.name + '</b></div>' + (nx ? '<p>下一级：' + nx.name + '<br>要求：' + nx.req + '</p>' : '') +
      '<p class="muted">近 30 天完整率 ' + pct(w30.completeness) + ' · 签约客户 ' + G.activeClients(state).length + ' 家</p></div></div>';

    html += '<div class="card"><div class="card-h"><b>站点升级</b></div><div class="grid3">' + C.UPGRADES.map((u) =>
      '<div class="up ' + (state.upgrades[u.id] !== undefined ? 'built' : '') + (u.mvp ? '' : ' locked') + '"><b>' + u.name + '</b><span>' + U.money(u.price) + '</span><p>' + u.desc + '</p>' +
      (state.upgrades[u.id] !== undefined ? '<span class="pill good">已建成</span>' : u.mvp ? (u.needRank && state.rank < u.needRank ? '<span class="pill">需' + C.RANKS[u.needRank - 1].name + '</span>' : '<button data-action="upgrade" data-up="' + u.id + '">建设</button>') : '<span class="pill">后续版本</span>') + '</div>').join('') + '</div></div>';

    const L = state.ledger;
    const names = { balloon: '探空气球', calibration: '校准耗材', repair: '维修', equipment: '设备购置', upgrade: '升级建设', wages: '工资', power: '电费', supply: '上山补给', maintenance: '维护', county: '县局经费', award: '表彰奖励', staff: '员工工资', reports: '报告与数据证明', classroom: '研学接待' };
    const line = (o) => Object.keys(o).map((k) => '<li>' + (names[k] || (k.indexOf('client_') === 0 ? C.CLIENTS.find((c) => 'client_' + c.id === k).name : k)) + ' ' + U.money(o[k]) + '</li>').join('') || '<li class="muted">暂无</li>';
    html += '<div class="grid2"><div class="card"><div class="card-h"><b>本月账本</b><span>资金 ' + U.money(state.funds) + '</span></div><div class="grid2"><div><p class="lbl">收入</p><ul>' + line(L.income) + '</ul></div><div><p class="lbl">支出</p><ul>' + line(L.expense) + '</ul></div></div><p class="muted">月底结算：县局经费 ¥4,000 × 考核系数、客户服务费、工资 ' + U.money(a.salary) + '、电费、补给、维护。</p></div>';
    html += '<div class="card"><div class="card-h"><b>设置与存档</b></div><label class="check"><input type="checkbox" data-setting="autoPause" ' + (state.autoPause ? 'checked' : '') + '> 观测、发布等关键节点自动暂停</label>' +
      '<div class="row"><button data-action="save">保存</button><button data-action="load">读取存档</button><button data-action="export">导出存档</button><button class="ghost" data-action="newGame">新的守站</button></div><p class="muted">种子 ' + state.seed + ' · 每天 00:00 自动存档</p></div></div>';
    return html;
  }

  // ---------------- 档案 ----------------
  function renderArchive(state) {
    const res = state.results.slice(-30).reverse();
    let html = '<div class="card"><div class="card-h"><b>预报档案</b><span>' + state.results.length + ' 天</span></div>';
    if (state.results.length >= 2) html += sparkline(state.results.slice(-30).map((r) => Math.round(r.score.acc * 100)), '每日准确率 %');
    html += '<table class="vals hist"><tr><th>日期</th><th>预报</th><th>实况</th><th>降水</th><th>得分</th></tr>' + res.map((r) =>
      '<tr><td>' + U.dateLabel(r.day) + '</td><td>' + (r.card ? esc(G.describeCard(r.card)) : '未发布') + '</td><td>' + r.actual.phenomenon + ' ' + r.actual.tmin + '～' + r.actual.tmax + '℃ ' + C.WIND_BUCKETS[r.actual.wind] + (r.actual.hazards.length ? ' ⚠' + r.actual.hazards.map(hz).join('、') : '') + '</td><td>' + r.actual.rain + '</td><td class="' + (r.score.acc >= 0.7 ? 'good' : r.score.acc < 0.4 ? 'bad' : '') + '">' + pct(r.score.acc) + '</td></tr>').join('') + '</table></div>';
    const months = {};
    state.results.forEach((r) => { const m = U.monthIndex(r.day); (months[m] = months[m] || { n: 0, acc: 0, hit: 0, miss: 0 }); const o = months[m]; o.n++; o.acc += r.score.acc; r.score.hazards.forEach((h) => { if (h.grade === 'hit') o.hit++; if (h.grade === 'missed') o.miss++; }); });
    const mk = Object.keys(months);
    if (mk.length) {
      html += '<div class="card"><div class="card-h"><b>月度准确率</b></div><div class="mbars">' + mk.map((m) => {
        const o = months[m], a = o.acc / o.n;
        return '<div class="mbar"><i style="height:' + Math.round(a * 100) + '%" class="' + (a >= 0.75 ? 'hi' : a < 0.5 ? 'lo' : '') + '"></i><b>' + pct(a) + '</b><span>' + U.calMonth(Number(m) * 30) + ' 月</span><em>预警 ' + o.hit + ' 中 · ' + o.miss + ' 漏</em></div>';
      }).join('') + '</div></div>';
    }
    if (state.weekReports.length) {
      html += '<div class="card"><div class="card-h"><b>县局周考核</b></div><table class="vals"><tr><th>周</th><th>完整率</th><th>读数准确</th><th>及时率</th><th>预报</th><th>综合</th></tr>' +
        state.weekReports.slice().reverse().map((w) => '<tr><td>第 ' + w.week + ' 周</td><td>' + pct(w.completeness) + '</td><td>' + pct(w.dataAcc) + '</td><td>' + pct(w.timeliness) + '</td><td>' + pct(w.forecastAcc) + '</td><td><b>' + pct(w.score) + '</b></td></tr>').join('') + '</table></div>';
    }
    if (state.monthReports.length) {
      html += '<div class="card"><div class="card-h"><b>月度结算</b></div><table class="vals"><tr><th>月</th><th>收入</th><th>支出</th><th>净额</th><th>系数</th></tr>' +
        state.monthReports.slice().reverse().map((m) => '<tr><td>' + m.calMonth + ' 月</td><td>' + U.money(m.totalIn) + '</td><td>' + U.money(m.totalOut) + '</td><td class="' + (m.net < 0 ? 'bad' : 'good') + '">' + U.money(m.net) + '</td><td>' + m.coef.toFixed(2) + '</td></tr>').join('') + '</table></div>';
    }
    return html;
  }

  // ---------------- 主渲染 ----------------
  function renderTab(state, world) {
    const box = document.getElementById('tab');
    const active = document.activeElement;
    if (active && box.contains(active) && (active.tagName === 'INPUT' && active.type === 'number')) return false;
    let html = '';
    if (ui.tab === 'obs') html = renderObs(state, world);
    else if (ui.tab === 'map') { html = renderMap(state, world); state.seenTabs.map = true; }
    else if (ui.tab === 'forecast') html = renderForecast(state, world);
    else if (ui.tab === 'clients') html = renderClients(state);
    else if (ui.tab === 'station') html = renderStation(state);
    else if (ui.tab === 'archive') html = renderArchive(state);
    box.innerHTML = html;
    document.querySelectorAll('.tabs button').forEach((b) => {
      b.classList.toggle('on', b.dataset.tab === ui.tab);
      const badge = b.querySelector('.badge');
      if (badge) badge.remove();
    });
    badges(state);
    return true;
  }

  function badges(state) {
    const add = (tab, txt) => {
      const b = document.querySelector('.tabs button[data-tab="' + tab + '"]');
      if (b && tab !== ui.tab) b.insertAdjacentHTML('beforeend', '<i class="badge">' + txt + '</i>');
    };
    if (C.OBS_NODES.some((n) => G.nodeOpen(state, n) && !state.obsToday[n.key])) add('obs', '!');
    if (state.minute >= 960 && !state.forecasts[state.day + 1]) add('forecast', '!');
    if (Object.values(state.instruments).some((i) => i.health !== 'ok' && i.known) || C.INSTRUMENTS.some((d) => O.overdueDays(state.instruments[d.id], state.day) > 0)) add('station', '!');
  }

  function renderModal(state) {
    const box = document.getElementById('modal');
    const m = state.modals[0];
    if (!m) { box.hidden = true; box.innerHTML = ''; return; }
    if (box.dataset.key === m.id + state.modals.length + state.day && !box.hidden) return;
    box.dataset.key = m.id + state.modals.length + state.day;
    box.hidden = false;
    box.innerHTML = '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="mtitle"><h2 id="mtitle">' + esc(m.title) + '</h2><p class="body">' + esc(m.body) + '</p><div class="choices">' +
      m.choices.map((c, i) => '<button class="' + (i === 0 ? 'primary' : '') + '" data-action="choose" data-i="' + i + '">' + esc(c.label) + '</button>').join('') + '</div></div>';
    const b = box.querySelector('button');
    if (b) b.focus();
  }

  /** 20:30 揭晓卡：不暂停游戏，几秒后自动收起 */
  function showReveal(r) {
    const box = document.getElementById('reveal');
    if (!box || !r) return;
    const g = { hit: ['准', 'good'], near: ['偏', 'mid'], miss: ['错', 'bad'] };
    const row = (name, fc, act, grade) => '<tr><td>' + name + '</td><td>' + fc + '</td><td>' + act + '</td><td><i class="seal ' + g[grade][1] + '">' + g[grade][0] + '</i></td></tr>';
    const c = r.card;
    const p = Math.round(r.score.acc * 100);
    const hz = r.score.hazards.map((x) => hz2(x.id) + { hit: ' 报对', missed: ' 漏报', false: ' 空报' }[x.grade]).join('、');
    box.innerHTML = '<div class="reveal-card ' + (p >= 70 ? 'r-good' : p < 40 ? 'r-bad' : '') + '"><div class="reveal-h"><b>' + U.dateLabel(r.day) + ' 揭晓</b><span class="big-p">' + p + '<small>%</small></span></div>' +
      '<table>' + row('现象', c ? c.phenomenon : '未发布', r.actual.phenomenon, r.score.ph) + row('气温', c ? c.tmin + '～' + c.tmax : '—', Math.round(r.actual.tmin) + '～' + Math.round(r.actual.tmax), r.score.temp) + row('风力', c ? C.WIND_BUCKETS[c.wind] : '—', C.WIND_BUCKETS[r.actual.wind], r.score.wind) + '</table>' +
      (hz ? '<p>' + hz + '</p>' : '') + '</div>';
    box.hidden = false;
    box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
    clearTimeout(showReveal.t);
    showReveal.t = setTimeout(() => { box.hidden = true; }, 7000);
  }
  function hz2(id) { return hz(id); }

  function renderHelp(open) {
    const box = document.getElementById('help');
    if (!open) { box.hidden = true; return; }
    box.hidden = false;
    const hzRows = C.HAZARDS.map((h) => '<tr><td>' + h.name + '</td><td>+' + 25 * h.w + '</td><td>−' + 30 * h.w + '</td><td>−' + 15 * h.w + '</td></tr>').join('');
    box.innerHTML = '<div class="dialog wide" role="dialog" aria-modal="true" aria-labelledby="htitle" tabindex="-1"><h2 id="htitle">守站手册</h2>' +
      '<h3>一天怎么过</h3><p>07、14、20 时记录观测（2 小时内算及时）→ 看天气图 → 20:30 前发布明天预报 → 次日 20:30 揭晓。每个时段只能做一件耗时的事：校准、巡检、辅助判断、上门服务。</p>' +
      '<h3>预报怎么计分</h3><table class="vals"><tr><th>项目</th><th>命中</th><th>偏一点</th><th>错</th></tr><tr><td>天气现象</td><td>+40</td><td>+15</td><td>0</td></tr><tr><td>气温（≤2℃ / ≤4℃）</td><td>+20</td><td>+10</td><td>0</td></tr><tr><td>风力</td><td>+15</td><td>+5</td><td>0</td></tr></table>' +
      '<table class="vals"><tr><th>预警</th><th>报对</th><th>漏报</th><th>空报</th></tr>' + hzRows + '</table>' +
      '<h3>看天气图</h3><p>低压靠近：气压降、湿度升，多半下雨。冷锋过境：一阵风雨，转北风降温，之后转晴，春秋夜里易打霜。高压控制：晴、风小。台风：大风暴雨。图上 24 小时移动距离有比例尺，自己估到站时间。</p>' +
      '<h3>仪器会骗人</h3><p>读数连续不变可能卡死；和县城站推算值差太多可能偏了；超期不校准会慢慢漂移。巡检能确认故障。</p>' +
      '<h3>钱从哪来</h3><p>县局经费 ¥4,000 × 考核系数（0.7—1.3）+ 客户服务费 + 月报 + 奖励。支出：工资、电费、补给、维护、气球。</p>' +
      '<p class="muted">快捷键：空格暂停/继续，1/2/4 调速，Q/E 切换面板，H 打开本手册。</p>' +
      '<div class="choices"><button class="primary" data-action="closeHelp">知道了</button></div></div>';
    const dlg = box.querySelector('.dialog');
    dlg.focus({ preventScroll: true });
    dlg.scrollTop = 0;
  }

  function toast(text, bad) {
    if (!text) return;
    const t = document.getElementById('toast');
    const n = document.createElement('div');
    n.className = 'toast' + (bad ? ' bad' : '');
    n.textContent = text;
    t.appendChild(n);
    setTimeout(() => n.remove(), 3600);
  }

  CK.ui = { ui, renderTop, renderSide, renderTab, renderModal, renderHelp, showReveal, toast, ensureDraft, esc };
})(globalThis.CK = globalThis.CK || {});
