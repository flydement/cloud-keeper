/* 守云人 · 环境音：山顶风声、雨声、白天偶尔的鸟叫（WebAudio 合成，无音频文件） */
(function (CK) {
  'use strict';
  const A = { on: false };
  let ctx = null, windGain, rainGain, windFilter, master, lastBird = 0;

  function noiseSource() {
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02; // 棕噪声，听感更像风
      data[i] = last * 3.5 * 0.6 + w * 0.4 * 0.15;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    return src;
  }

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
    const w = noiseSource();
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 400;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    w.connect(windFilter).connect(windGain).connect(master);
    w.start();
    const r = noiseSource();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    r.connect(hp).connect(rainGain).connect(master);
    r.start();
  }

  function bird() {
    const o = ctx.createOscillator(), g = ctx.createGain();
    const t = ctx.currentTime;
    o.type = 'sine';
    o.frequency.setValueAtTime(2600 + Math.random() * 800, t);
    o.frequency.exponentialRampToValueAtTime(3800 + Math.random() * 600, t + 0.08);
    o.frequency.exponentialRampToValueAtTime(2400, t + 0.16);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.02);
    g.gain.linearRampToValueAtTime(0, t + 0.18);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.2);
  }

  A.toggle = function () {
    if (!ctx) build();
    A.on = !A.on;
    if (A.on) ctx.resume(); else ctx.suspend();
  };

  A.update = function (st) {
    if (!A.on || !ctx) return;
    const t = ctx.currentTime;
    windGain.gain.setTargetAtTime(Math.min(0.55, 0.04 + st.W / 30), t, 0.8);
    windFilter.frequency.setTargetAtTime(250 + st.W * 40, t, 0.8);
    rainGain.gain.setTargetAtTime(Math.min(0.45, st.rain / 12), t, 0.8);
    const day = st.hour >= 6 && st.hour <= 17;
    if (day && st.rain === 0 && st.W < 6 && Date.now() - lastBird > 4000 && Math.random() < 0.01) {
      lastBird = Date.now();
      bird();
      if (Math.random() < 0.6) setTimeout(bird, 220);
    }
  };

  CK.audio = A;
})(globalThis.CK = globalThis.CK || {});
