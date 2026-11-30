/* 효과음: 외부 음원 없이 Web Audio API로 직접 합성한다 (라이선스 문제 없음).
   브라우저 정책상 사용자의 첫 조작 이후에만 소리가 난다. */
(function () {
  let ctx = null;
  let muted = localStorage.getItem("pba-muted") === "1";
  let unlocked = false;

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone({ freq = 440, type = "square", dur = 0.08, vol = 0.08, slide = 0, delay = 0 }) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.15, vol = 0.2, filter = 1200, type = "lowpass", delay = 0, decay = true }) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + delay;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (decay ? 1 - i / len : 1);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = type; f.frequency.value = filter;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
  }

  const sounds = {
    click() { tone({ freq: 1800, dur: 0.025, vol: 0.05 }); noise({ dur: 0.03, vol: 0.08, filter: 3000, type: "highpass" }); },
    type() { noise({ dur: 0.025, vol: 0.06, filter: 2500, type: "bandpass" }); },
    paper() { noise({ dur: 0.35, vol: 0.12, filter: 1800, type: "bandpass" }); },
    drop() { noise({ dur: 0.2, vol: 0.18, filter: 600 }); tone({ freq: 120, type: "sine", dur: 0.15, vol: 0.12, slide: -60 }); },
    stamp() {
      tone({ freq: 90, type: "sine", dur: 0.25, vol: 0.35, slide: -50 });
      noise({ dur: 0.12, vol: 0.35, filter: 400 });
      noise({ dur: 0.06, vol: 0.12, filter: 2000, type: "highpass", delay: 0.01 });
    },
    stampHeavy() { sounds.stamp(); tone({ freq: 60, type: "sine", dur: 0.4, vol: 0.3, slide: -30, delay: 0.02 }); },
    beep() { tone({ freq: 880, dur: 0.05, vol: 0.05 }); },
    tick() { tone({ freq: 1200 + Math.random() * 200, dur: 0.02, vol: 0.03 }); },
    hum() { tone({ freq: 120, type: "sawtooth", dur: 0.6, vol: 0.025 }); tone({ freq: 60, type: "sine", dur: 0.6, vol: 0.03 }); },
    done() { tone({ freq: 660, dur: 0.08, vol: 0.06 }); tone({ freq: 990, dur: 0.12, vol: 0.06, delay: 0.09 }); },
    sigh() { noise({ dur: 0.9, vol: 0.08, filter: 700, type: "bandpass" }); },
    warn() { tone({ freq: 220, dur: 0.12, vol: 0.08 }); tone({ freq: 180, dur: 0.18, vol: 0.08, delay: 0.14 }); },
    grade(g) {
      const seq = {
        S: [523, 659, 784, 1046], A: [523, 659, 784], B: [440, 554, 659],
        C: [392, 349], F: [220, 185, 147], E: [392, 494],
      }[g] || [440];
      seq.forEach((f, i) => tone({ freq: f, dur: 0.14, vol: 0.07, delay: i * 0.12, type: g === "E" ? "triangle" : "square" }));
    },
    seal() { noise({ dur: 0.18, vol: 0.15, filter: 1500, type: "bandpass" }); tone({ freq: 300, dur: 0.06, vol: 0.05, delay: 0.1 }); },
    // ----- v4 연출용 -----
    crack() { noise({ dur: 0.08, vol: 0.25, filter: 3500, type: "highpass" }); tone({ freq: 2400, dur: 0.05, vol: 0.04, slide: -900 }); },
    shatter() {
      noise({ dur: 0.5, vol: 0.32, filter: 4200, type: "highpass" });
      noise({ dur: 0.25, vol: 0.25, filter: 900 });
      for (let i = 0; i < 9; i++) tone({ freq: 2200 + Math.random() * 3800, type: "triangle", dur: 0.09, vol: 0.035, delay: 0.04 + Math.random() * 0.45 });
    },
    glitch() {
      for (let i = 0; i < 5; i++) tone({ freq: 120 + Math.random() * 1600, type: "square", dur: 0.03, vol: 0.04, delay: i * 0.035 });
      noise({ dur: 0.12, vol: 0.08, filter: 2500, type: "bandpass" });
    },
    whoosh() { noise({ dur: 0.45, vol: 0.18, filter: 900, type: "bandpass" }); tone({ freq: 180, type: "sine", dur: 0.4, vol: 0.06, slide: 420 }); },
    heartbeat() {
      tone({ freq: 62, type: "sine", dur: 0.16, vol: 0.45, slide: -20 });
      tone({ freq: 55, type: "sine", dur: 0.2, vol: 0.38, slide: -18, delay: 0.19 });
    },
    boom(kind) {
      tone({ freq: kind === "deny" ? 48 : 70, type: "sine", dur: 0.9, vol: 0.55, slide: -35 });
      noise({ dur: 0.35, vol: 0.45, filter: 500 });
      noise({ dur: 0.12, vol: 0.2, filter: 3000, type: "highpass", delay: 0.01 });
      if (kind !== "deny") [523, 784, 1046].forEach((f, i) => tone({ freq: f, type: "triangle", dur: 0.25, vol: 0.05, delay: 0.25 + i * 0.07 }));
      else [196, 147].forEach((f, i) => tone({ freq: f, type: "sawtooth", dur: 0.3, vol: 0.05, delay: 0.25 + i * 0.16 }));
    },
    // ----- v5 첫 페이지·우편 수령 -----
    thud() { tone({ freq: 70, type: "sine", dur: 0.35, vol: 0.5, slide: -30 }); noise({ dur: 0.2, vol: 0.3, filter: 350 }); },
    riser() { tone({ freq: 220, type: "sawtooth", dur: 0.55, vol: 0.04, slide: 1400 }); noise({ dur: 0.55, vol: 0.06, filter: 2500, type: "bandpass", decay: false }); },
    pop() { noise({ dur: 0.18, vol: 0.4, filter: 1800 }); tone({ freq: 140, type: "sine", dur: 0.3, vol: 0.4, slide: -80 }); tone({ freq: 1600, type: "triangle", dur: 0.12, vol: 0.05, slide: 900 }); },
    clang() {
      tone({ freq: 110, type: "square", dur: 0.5, vol: 0.12, slide: -40 });
      [430, 690, 1130].forEach((f) => tone({ freq: f, type: "triangle", dur: 0.7, vol: 0.05 }));
      noise({ dur: 0.25, vol: 0.35, filter: 700 });
    },
    siren() { // 오르내리는 경보음 2회
      for (let i = 0; i < 2; i++) {
        tone({ freq: 520, type: "sawtooth", dur: 0.55, vol: 0.05, slide: 380, delay: i * 1.1 });
        tone({ freq: 900, type: "sawtooth", dur: 0.55, vol: 0.05, slide: -380, delay: i * 1.1 + 0.55 });
      }
    },
    fire() { // 불길이 확 번지는 소리
      noise({ dur: 0.9, vol: 0.28, filter: 600, decay: true });
      noise({ dur: 0.5, vol: 0.12, filter: 2200, type: "bandpass" });
      tone({ freq: 90, type: "sawtooth", dur: 0.6, vol: 0.05, slide: -40 });
    },
    hiss() { noise({ dur: 0.9, vol: 0.12, filter: 4500, type: "highpass" }); },
    snap() { noise({ dur: 0.06, vol: 0.35, filter: 3000, type: "highpass" }); tone({ freq: 900, type: "square", dur: 0.04, vol: 0.05 }); },
  };

  // ----- 음원 파일 연결 구조 -----
  // static/sounds/manifest.json 에 {"boom": "boom.mp3", "shatter": "glass.mp3"} 처럼 적고
  // 같은 폴더에 파일을 넣으면, 같은 이름의 합성음 대신 그 파일이 재생된다.
  const files = {};
  async function loadFiles() {
    const c = ac(); if (!c) return;
    try {
      const res = await fetch("sounds/manifest.json", { cache: "no-cache" });
      if (!res.ok) return;
      const map = await res.json();
      await Promise.all(Object.entries(map).map(async ([name, file]) => {
        try {
          const r = await fetch(`sounds/${file}`);
          if (r.ok) files[name] = await c.decodeAudioData(await r.arrayBuffer());
        } catch (e) { /* 파일이 없거나 깨지면 합성음 사용 */ }
      }));
    } catch (e) { /* manifest 없음 → 합성음만 사용 */ }
  }
  function playFile(name) {
    const c = ac(); const buf = files[name];
    if (!c || !buf) return false;
    const src = c.createBufferSource(); const g = c.createGain();
    src.buffer = buf; g.gain.value = 0.9;
    src.connect(g).connect(c.destination); src.start();
    return true;
  }

  window.SFX = {
    play(name, arg) {
      if (muted || !unlocked) return;
      try { if (!playFile(name) && sounds[name]) sounds[name](arg); } catch (e) { /* 소리 실패는 무시 */ }
    },
    unlock() { if (unlocked) return; unlocked = true; ac(); loadFiles(); },
    get muted() { return muted; },
    setMuted(v) { muted = v; localStorage.setItem("pba-muted", v ? "1" : "0"); },
  };

  // 첫 조작 이후에만 재생
  ["pointerdown", "keydown"].forEach((ev) =>
    window.addEventListener(ev, () => window.SFX.unlock(), { once: true, capture: true }));
})();
