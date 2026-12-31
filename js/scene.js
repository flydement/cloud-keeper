/* 守云人 · 山顶观测场场景（SVG），随时间与实况天气变化 */
(function (CK) {
  'use strict';
  const U = CK.util;
  const NS = 'http://www.w3.org/2000/svg';
  let root = null;
  const el = {};
  let rainDrops = [];
  let lastFlash = 0;

  function mk(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function cloudShape(parent, x, y, s, cls) {
    const g = mk('g', { class: cls || 'cloud', transform: 'translate(' + x + ' ' + y + ') scale(' + s + ')' }, parent);
    mk('ellipse', { cx: 0, cy: 0, rx: 46, ry: 18 }, g);
    mk('ellipse', { cx: -26, cy: 4, rx: 30, ry: 14 }, g);
    mk('ellipse', { cx: 24, cy: -8, rx: 30, ry: 20 }, g);
    mk('ellipse', { cx: 2, cy: -16, rx: 24, ry: 16 }, g);
    return g;
  }

  function build(svg) {
    root = svg;
    svg.setAttribute('viewBox', '0 0 800 450');
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    const defs = mk('defs', {}, svg);
    const sky = mk('linearGradient', { id: 'skyGrad', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el.sky0 = mk('stop', { offset: '0%', 'stop-color': '#8BA8B7' }, sky);
    el.sky1 = mk('stop', { offset: '100%', 'stop-color': '#dfe9ee' }, sky);
    const glow = mk('radialGradient', { id: 'winGlow' }, defs);
    mk('stop', { offset: '0%', 'stop-color': '#E9C46A', 'stop-opacity': 0.9 }, glow);
    mk('stop', { offset: '100%', 'stop-color': '#E9C46A', 'stop-opacity': 0 }, glow);
    const blur = mk('filter', { id: 'soft', x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
    mk('feGaussianBlur', { stdDeviation: 3 }, blur);

    mk('rect', { x: 0, y: 0, width: 800, height: 450, fill: 'url(#skyGrad)' }, svg);
    el.stars = mk('g', { class: 'stars' }, svg);
    for (let i = 0; i < 40; i++) {
      mk('circle', { cx: (i * 137) % 800, cy: (i * 61) % 200, r: i % 5 === 0 ? 1.4 : 0.8, fill: '#fff' }, el.stars);
    }
    el.sun = mk('circle', { cx: 100, cy: 100, r: 22, fill: '#f6d98a' }, svg);
    el.moon = mk('circle', { cx: 650, cy: 80, r: 14, fill: '#eef2f3' }, svg);

    // 远山与云海
    mk('path', { d: 'M0 300 L80 250 L160 280 L250 230 L340 275 L430 240 L520 270 L610 225 L700 262 L800 240 L800 450 L0 450 Z', fill: '#9fb6c1', opacity: 0.8 }, svg);
    el.sea = mk('g', { class: 'cloudsea', filter: 'url(#soft)' }, svg);
    for (let i = 0; i < 9; i++) mk('ellipse', { cx: i * 100, cy: 300 + (i % 2) * 8, rx: 90, ry: 26, fill: '#f4f7f8' }, el.sea);
    mk('path', { d: 'M0 340 L120 300 L210 320 L300 290 L380 315 L470 300 L560 330 L800 310 L800 450 L0 450 Z', fill: '#6f8f8a' }, svg);
    // 主峰
    mk('path', { d: 'M150 450 L330 330 L420 312 L560 325 L760 450 Z', fill: '#52796F' }, svg);
    mk('path', { d: 'M330 330 L420 312 L560 325 L540 334 L420 322 L345 338 Z', fill: '#3f6158' }, svg);

    // 站房
    const house = mk('g', { transform: 'translate(372 262)' }, svg);
    mk('rect', { x: 0, y: 20, width: 92, height: 52, fill: '#9C6B4E' }, house);
    mk('path', { d: 'M-8 22 L46 -4 L100 22 Z', fill: '#6d4a37' }, house);
    el.winGlow = mk('circle', { cx: 30, cy: 44, r: 30, fill: 'url(#winGlow)', opacity: 0 }, house);
    el.win = mk('rect', { x: 20, y: 34, width: 20, height: 18, fill: '#3b3027' }, house);
    mk('rect', { x: 58, y: 40, width: 18, height: 32, fill: '#5a3d2d' }, house);
    mk('line', { x1: 80, y1: -4, x2: 80, y2: -40, stroke: '#555', 'stroke-width': 2 }, house);
    mk('line', { x1: 72, y1: -32, x2: 88, y2: -32, stroke: '#555', 'stroke-width': 2 }, house);
    mk('text', { x: 46, y: 84, 'text-anchor': 'middle', class: 'scene-label' }, house).textContent = '望海岭气象站';

    // 观测场
    const field = mk('g', { transform: 'translate(488 280)' }, svg);
    mk('rect', { x: 0, y: 40, width: 120, height: 4, fill: '#d8d2c4' }, field);
    for (let i = 0; i <= 6; i++) mk('rect', { x: i * 20, y: 28, width: 2, height: 16, fill: '#d8d2c4' }, field);
    // 百叶箱
    mk('rect', { x: 10, y: 6, width: 22, height: 20, fill: '#f7f5ef', stroke: '#bbb' }, field);
    for (let i = 0; i < 4; i++) mk('line', { x1: 12, y1: 10 + i * 4, x2: 30, y2: 10 + i * 4, stroke: '#ccc' }, field);
    mk('rect', { x: 18, y: 26, width: 4, height: 16, fill: '#ddd' }, field);
    // 雨量筒
    mk('rect', { x: 44, y: 24, width: 10, height: 18, fill: '#c9d1d4', stroke: '#8c979b' }, field);
    // 风杆
    mk('line', { x1: 86, y1: 42, x2: 86, y2: -30, stroke: '#888', 'stroke-width': 2 }, field);
    el.vane = mk('g', { transform: 'translate(86 -30)' }, field);
    mk('path', { d: 'M-14 0 L10 0 M10 0 L4 -4 M10 0 L4 4 M-14 0 L-18 -5 L-18 5 Z', stroke: '#444', fill: '#444', 'stroke-width': 1.6 }, el.vane);
    el.cups = mk('g', { transform: 'translate(86 -18)' }, field);
    el.cupsSpin = mk('g', { class: 'spin' }, el.cups);
    for (let i = 0; i < 3; i++) {
      const a = i * 120 * Math.PI / 180;
      mk('line', { x1: 0, y1: 0, x2: Math.cos(a) * 9, y2: Math.sin(a) * 9, stroke: '#555' }, el.cupsSpin);
      mk('circle', { cx: Math.cos(a) * 9, cy: Math.sin(a) * 9, r: 2.4, fill: '#555' }, el.cupsSpin);
    }
    el.balloon = mk('g', { class: 'balloon', transform: 'translate(560 300)', opacity: 0 }, svg);
    mk('ellipse', { cx: 0, cy: 0, rx: 9, ry: 11, fill: '#f2f2f2', stroke: '#bbb' }, el.balloon);
    mk('line', { x1: 0, y1: 11, x2: 0, y2: 28, stroke: '#999' }, el.balloon);
    mk('rect', { x: -3, y: 28, width: 6, height: 5, fill: '#E9C46A' }, el.balloon);

    // 云层
    el.clouds = mk('g', { class: 'clouds' }, svg);
    el.cloudList = [];
    const pos = [[80, 70, 1.1], [260, 50, 0.9], [440, 85, 1.3], [620, 60, 1], [740, 110, 0.8], [180, 130, 1.2], [520, 140, 1.1], [360, 30, 1.4], [680, 160, 1.2], [40, 160, 1]];
    pos.forEach((p, i) => {
      const wrap = mk('g', { class: 'drift d' + (i % 3) }, el.clouds);
      el.cloudList.push(cloudShape(wrap, p[0], p[1], p[2]));
    });
    // 雨
    el.rain = mk('g', { class: 'rain' }, svg);
    for (let i = 0; i < 120; i++) {
      const x = (i * 53) % 820, y = (i * 97) % 450;
      const l = mk('line', { x1: x, y1: y, x2: x - 5, y2: y + 14, class: 'drop r' + (i % 4) }, el.rain);
      rainDrops.push(l);
    }
    el.fog = mk('rect', { x: 0, y: 0, width: 800, height: 450, fill: '#e9eef0', opacity: 0 }, svg);
    el.flash = mk('rect', { x: 0, y: 0, width: 800, height: 450, fill: '#fff', opacity: 0 }, svg);
  }

  function skyColors(h, cloud, rain) {
    let top, bottom;
    if (h < 5 || h >= 21) { top = '#121a2a'; bottom = '#2b3a52'; }
    else if (h < 7) { top = '#3d4f6e'; bottom = '#e3a77c'; }
    else if (h < 17) { top = '#6f9bb5'; bottom = '#dcebf1'; }
    else if (h < 19) { top = '#59708f'; bottom = '#efb07a'; }
    else { top = '#26334b'; bottom = '#6b5b6e'; }
    const grey = U.clamp(cloud / 10 * 0.75 + (rain > 0 ? 0.2 : 0), 0, 0.85);
    return [mix(top, '#7d878d', grey), mix(bottom, '#a8b0b4', grey)];
  }
  function mix(a, b, f) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((pa >> s) & 255) * (1 - f) + ((pb >> s) & 255) * f);
    return '#' + ((1 << 24) + (ch(16) << 16) + (ch(8) << 8) + ch(0)).toString(16).slice(1);
  }

  /** st: 当前小时的真实天气（窗外所见）；extra: {cloudSea, balloonAt} */
  function update(st, minute, extra) {
    if (!root) return;
    const h = minute / 60;
    const [top, bottom] = skyColors(h, st.cloud, st.rain);
    el.sky0.setAttribute('stop-color', top);
    el.sky1.setAttribute('stop-color', bottom);
    const night = h < 6 || h >= 19.5;
    el.stars.setAttribute('opacity', night ? U.clamp(1 - st.cloud / 8, 0, 1) : 0);
    // 太阳 6—18 时划过
    const f = (h - 6) / 12;
    el.sun.setAttribute('cx', 60 + f * 680);
    el.sun.setAttribute('cy', 220 - Math.sin(Math.PI * U.clamp(f, 0, 1)) * 170);
    el.sun.setAttribute('opacity', h >= 6 && h <= 18.5 ? U.clamp(1 - st.cloud / 9, 0.05, 1) : 0);
    el.moon.setAttribute('opacity', night ? U.clamp(1 - st.cloud / 9, 0, 0.9) : 0);
    el.winGlow.setAttribute('opacity', h >= 18 || h < 6.5 ? 1 : 0);
    el.win.setAttribute('fill', h >= 18 || h < 6.5 ? '#E9C46A' : '#3b3027');
    el.vane.setAttribute('transform', 'translate(86 -30) rotate(' + (st.WD + 90) + ')');
    el.cupsSpin.style.animationDuration = Math.max(0.15, 3 / Math.max(0.4, st.W)) + 's';
    const n = Math.round(st.cloud);
    el.cloudList.forEach((c, i) => {
      c.setAttribute('opacity', i < n ? 0.92 : 0);
      c.setAttribute('class', st.rain > 0.5 || st.cloud > 8 ? 'cloud dark' : 'cloud');
    });
    const drops = Math.round(U.clamp(st.rain * 14, 0, 120));
    rainDrops.forEach((d, i) => { d.style.display = i < drops ? '' : 'none'; });
    el.rain.setAttribute('class', 'rain' + (st.W > 10 ? ' windy' : ''));
    el.fog.setAttribute('opacity', st.fog ? 0.7 : st.RH > 92 ? 0.25 : 0);
    el.sea.setAttribute('opacity', extra.cloudSea && h >= 5.5 && h < 10.5 ? 0.95 : st.RH > 88 && h < 9 ? 0.35 : 0);
    if (st.thunder && Date.now() - lastFlash > 2600 && Math.random() < 0.05) {
      lastFlash = Date.now();
      el.flash.animate([{ opacity: 0.8 }, { opacity: 0 }, { opacity: 0.5 }, { opacity: 0 }], { duration: 500 });
    }
    if (extra.balloonAt && Date.now() - extra.balloonAt < 6000) {
      const t = (Date.now() - extra.balloonAt) / 6000;
      el.balloon.setAttribute('opacity', 1 - t * 0.6);
      el.balloon.setAttribute('transform', 'translate(' + (560 + t * 90) + ' ' + (300 - t * 290) + ') scale(' + (1 - t * 0.5) + ')');
    } else el.balloon.setAttribute('opacity', 0);
  }

  function describeNow(st) {
    let sky;
    if (st.fog) sky = '浓雾';
    else if (st.thunder) sky = '雷雨';
    else if (st.rain >= 8) sky = '大雨';
    else if (st.rain >= 2) sky = '中雨';
    else if (st.rain > 0) sky = '小雨';
    else if (st.cloud >= 8) sky = '阴';
    else if (st.cloud >= 4) sky = '多云';
    else sky = '晴';
    const bf = CK.weather.beaufort(st.W);
    return sky + ' · 风 ' + bf + ' 级';
  }

  CK.scene = { build, update, describeNow };
})(globalThis.CK = globalThis.CK || {});
