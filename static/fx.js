/* =====================================================================
   약속 파괴자 협회 — 연출 엔진 (FX)
   외부 라이브러리 없이 CSS 애니메이션 + Web Animations API + 캔버스 2개로 동작한다.

   ▶ 효과의 강도·색·시간은 아래 FX.config 한 곳에서 조절한다.
   ▶ prefers-reduced-motion 이 켜져 있거나 상단 '연출 OFF' 이면
     번쩍임·흔들림·유리 깨짐·카운트다운을 끄고 짧은 페이드만 쓴다.
   ▶ 깜빡임은 초당 3회 미만 (플래시는 한 번에 1회, 최소 400ms 간격).
   ===================================================================== */
(function () {
  "use strict";

  const config = {
    colors: {
      deny: "#ff2a3d",       // 거절·반려 (네온 레드)
      approve: "#f2ff3b",    // 승인 (형광 옐로)
      emergency: "#36e2c8",  // 긴급 승인 (차분한 청록)
      gold: "#ffcf4a",
      ink: "#07070a",
    },
    intensity: 1,            // 전체 강도 배율 (0.5 = 절반, 0 = 효과 끔)
    shatter: { rings: 3, wedges: 9, duration: 950, spread: 1 },   // 유리 깨짐 파편 수·시간·퍼짐
    glitch: { duration: 420 },                                    // 글리치 전환 시간
    flash: { opacity: 0.85, duration: 380, minGap: 420 },         // 플래시 밝기·시간 (minGap: 광과민성 보호 간격)
    shake: { px: 14, duration: 520 },                             // 화면 흔들림 세기·시간
    countdown: { from: 3, beat: 620 },                            // 판정 전 카운트다운 숫자·박자(ms)
    particles: { burst: 90, confetti: 160, ambient: 46 },         // 파티클 개수 (저사양이면 자동 절반)
    glass: { use: true, volume: 0.6 },                            // 제공된 붉은 유리 VFX(glass_vfx_red/) 사용 여부·소리 크기
    door: { volume: 0.55 },                                       // 입장 양문 VFX(door_vfx/) 소리 크기
    intro: { full: 5200, short: 1300 },                           // 첫 페이지 연출 길이(첫 방문 / 재방문, ms)
    envelope: { spin: 900, heatPulse: 1100 },                     // 봉투 회전 낙하 시간, 봉인 달아오름 맥박 주기
  };

  const lowEnd = (navigator.hardwareConcurrency || 8) <= 4 || /Mobi|Android/i.test(navigator.userAgent);
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const reduced = () => mq.matches || document.body.classList.contains("no-anim") || config.intensity <= 0;
  const k = (n) => Math.max(1, Math.round(n * config.intensity * (lowEnd ? 0.5 : 1)));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sfx = (n, a) => window.SFX && window.SFX.play(n, a);

  // 마지막 클릭 위치 (유리 깨짐의 충격점)
  let lastPoint = { x: innerWidth / 2, y: innerHeight / 2 };
  addEventListener("pointerdown", (e) => { lastPoint = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

  function layer(cls) {
    const el = document.createElement("div");
    el.className = `fx-layer ${cls}`;
    document.body.appendChild(el);
    return el;
  }

  // ---------- 플래시 · 광선 · 스포트라이트 ----------
  let lastFlash = 0;
  function flash(color = "#fff", strength = 1) {
    if (reduced()) return;
    const now = performance.now();
    if (now - lastFlash < config.flash.minGap) return; // 초당 3회 미만 보장
    lastFlash = now;
    const el = layer("fx-flash");
    el.style.background = color;
    el.animate([{ opacity: config.flash.opacity * strength * config.intensity }, { opacity: 0 }],
      { duration: config.flash.duration, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = () => el.remove();
  }

  function rays(target, color = config.colors.approve, ms = 2600) {
    if (reduced()) return;
    const r = target.getBoundingClientRect();
    const el = layer("fx-rays");
    el.style.setProperty("--x", `${r.left + r.width / 2}px`);
    el.style.setProperty("--y", `${r.top + r.height / 2}px`);
    el.style.setProperty("--c", color);
    el.animate([{ opacity: 0, transform: "rotate(0deg) scale(.6)" }, { opacity: .9, offset: .15 },
      { opacity: 0, transform: "rotate(40deg) scale(1.25)" }], { duration: ms, easing: "ease-out" }).onfinish = () => el.remove();
  }

  function spotlight(target, ms = 1800) {
    const el = layer("fx-spot");
    const place = () => {
      const r = target.getBoundingClientRect();
      el.style.setProperty("--x", `${r.left + r.width / 2}px`);
      el.style.setProperty("--y", `${r.top + r.height / 2}px`);
    };
    place();
    el.animate([{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1, offset: .75 }, { opacity: 0 }],
      { duration: reduced() ? 600 : ms, easing: "ease-in-out" }).onfinish = () => el.remove();
  }

  // ---------- 흔들림 · 충격파 ----------
  function shake(el = document.querySelector("main"), power = 1) {
    if (reduced() || !el) return;
    const p = config.shake.px * power * config.intensity;
    const frames = [];
    for (let i = 0; i < 9; i++) {
      const f = 1 - i / 9;
      frames.push({ transform: `translate(${rnd(-p, p) * f}px, ${rnd(-p, p) * f}px) rotate(${rnd(-1, 1) * f * power}deg)` });
    }
    frames.push({ transform: "none" });
    el.animate(frames, { duration: config.shake.duration, easing: "linear" });
  }

  function shockwave(x, y, color = "#fff", size = 1) {
    if (reduced()) return;
    const el = layer("fx-shock");
    el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.borderColor = color;
    el.animate([{ transform: "translate(-50%,-50%) scale(.1)", opacity: .95 },
      { transform: `translate(-50%,-50%) scale(${6 * size})`, opacity: 0 }],
      { duration: 700, easing: "cubic-bezier(.1,.8,.3,1)" }).onfinish = () => el.remove();
  }

  // ---------- 파티클 (불꽃·종이 조각·콘페티) ----------
  const pc = document.createElement("canvas");
  pc.className = "fx-canvas fx-canvas-top";
  const pctx = pc.getContext("2d");
  let parts = [], running = false;
  function fit(c) { const d = Math.min(devicePixelRatio || 1, 2); c.width = innerWidth * d; c.height = innerHeight * d; c.getContext("2d").setTransform(d, 0, 0, d, 0, 0); }

  function tick() {
    pctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.life -= 1; p.vx *= p.drag; p.vy = p.vy * p.drag + p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      const a = Math.min(1, p.life / 30);
      pctx.save(); pctx.globalAlpha = a; pctx.translate(p.x, p.y); pctx.rotate(p.rot);
      if (p.kind === "flame") {            // 불꽃: 위로 솟으며 커지고 붉게 식는다
        const k2 = p.life / p.max;
        const r = p.s * (1.6 - k2);
        pctx.globalCompositeOperation = "lighter";
        const gr = pctx.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, k2 > .6 ? p.c[0] : k2 > .3 ? p.c[1] : p.c[2]);
        gr.addColorStop(1, "rgba(0,0,0,0)");
        pctx.globalAlpha = Math.min(1, k2 * 1.4) * .9;
        pctx.fillStyle = gr; pctx.beginPath(); pctx.arc(0, 0, r, 0, Math.PI * 2); pctx.fill();
      } else if (p.kind === "smoke") {
        const k2 = p.life / p.max;
        pctx.globalAlpha = Math.min(.35, k2 * .5);
        pctx.fillStyle = p.c; pctx.beginPath(); pctx.arc(0, 0, p.s * (2 - k2), 0, Math.PI * 2); pctx.fill();
      } else if (p.kind === "spark") {
        pctx.globalCompositeOperation = "lighter";
        pctx.strokeStyle = p.c; pctx.lineWidth = p.s; pctx.beginPath(); pctx.moveTo(0, 0); pctx.lineTo(-p.vx * 3, -p.vy * 3); pctx.stroke();
      } else if (p.kind === "paper") {
        pctx.fillStyle = p.c; pctx.fillRect(-p.s, -p.s * .6 * Math.abs(Math.cos(p.rot * 2)), p.s * 2, p.s * 1.2 * Math.abs(Math.cos(p.rot * 2)) + .5);
      } else {
        pctx.fillStyle = p.c; pctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s);
      }
      pctx.restore();
    }
    if (parts.length) requestAnimationFrame(tick); else { running = false; pctx.clearRect(0, 0, innerWidth, innerHeight); }
  }
  function emit(list) {
    if (!pc.isConnected) { document.body.appendChild(pc); fit(pc); }
    parts.push(...list);
    if (parts.length > 900) parts.splice(0, parts.length - 900);
    if (!running) { running = true; requestAnimationFrame(tick); }
  }

  function sparks(x, y, color = config.colors.approve, n = 14) {
    if (reduced()) return;
    const list = [];
    for (let i = 0; i < k(n); i++) {
      const a = rnd(0, Math.PI * 2), v = rnd(2, 7);
      list.push({ kind: "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: .12, drag: .94, life: rnd(18, 34), rot: 0, vr: 0, s: rnd(1, 2.4), c: color });
    }
    emit(list);
  }

  function burst(x, y, palette, n = config.particles.burst) {
    if (reduced()) return;
    const list = [];
    for (let i = 0; i < k(n); i++) {
      const a = rnd(0, Math.PI * 2), v = rnd(3, 13);
      list.push({ kind: Math.random() < .55 ? "spark" : "bit", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, g: .22, drag: .955,
        life: rnd(30, 70), rot: rnd(0, 6), vr: rnd(-.3, .3), s: rnd(2, 5), c: palette[i % palette.length] });
    }
    emit(list);
  }

  function confetti(palette, n = config.particles.confetti) {
    if (reduced()) return;
    const list = [];
    for (let i = 0; i < k(n); i++) {
      const fromLeft = i % 2 === 0;
      list.push({ kind: "paper", x: fromLeft ? -10 : innerWidth + 10, y: rnd(innerHeight * .35, innerHeight * .9),
        vx: (fromLeft ? 1 : -1) * rnd(6, 16), vy: rnd(-17, -8), g: .3, drag: .985, life: rnd(90, 150),
        rot: rnd(0, 6), vr: rnd(-.25, .25), s: rnd(4, 8), c: palette[i % palette.length] });
    }
    emit(list);
  }

  function embers(n = 60) { // 화면 아래에서 솟구치는 붉은 불씨 (반려용)
    if (reduced()) return;
    const list = [];
    for (let i = 0; i < k(n); i++) {
      list.push({ kind: "spark", x: rnd(0, innerWidth), y: innerHeight + 10, vx: rnd(-1.5, 1.5), vy: rnd(-12, -5), g: .05, drag: .99,
        life: rnd(50, 100), rot: 0, vr: 0, s: rnd(1.5, 3), c: [config.colors.deny, "#ff7a2a", "#ffd0c0"][i % 3] });
    }
    emit(list);
  }

  // ---------- 살아 있는 배경 (떠다니는 먼지·불씨) ----------
  const bg = document.createElement("canvas");
  bg.className = "fx-canvas fx-canvas-bg";
  const bctx = bg.getContext("2d");
  let dust = [], bgOn = false;
  function bgLoop() {
    if (!bgOn) return;
    bctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const d of dust) {
      d.x += d.vx; d.y += d.vy; d.t += .02;
      if (d.y < -10) { d.y = innerHeight + 10; d.x = rnd(0, innerWidth); }
      if (d.x < -10) d.x = innerWidth + 10; if (d.x > innerWidth + 10) d.x = -10;
      bctx.globalAlpha = d.a * (0.6 + 0.4 * Math.sin(d.t));
      bctx.fillStyle = d.c; bctx.fillRect(d.x, d.y, d.s, d.s);
    }
    requestAnimationFrame(bgLoop);
  }
  function startBackground() {
    if (!bg.isConnected) document.body.prepend(bg);
    fit(bg);
    const n = k(config.particles.ambient);
    dust = Array.from({ length: n }, (_, i) => ({ x: rnd(0, innerWidth), y: rnd(0, innerHeight), vx: rnd(-.15, .15), vy: rnd(-.5, -.12),
      s: rnd(1, 3), a: rnd(.15, .55), t: rnd(0, 6), c: i % 5 === 0 ? config.colors.deny : i % 7 === 0 ? config.colors.approve : "#cfc8ff" }));
    if (reduced()) { bgOn = false; bctx.clearRect(0, 0, innerWidth, innerHeight); return; }
    if (!bgOn) { bgOn = true; requestAnimationFrame(bgLoop); }
  }
  document.addEventListener("visibilitychange", () => { bgOn = false; if (!document.hidden) startBackground(); });
  addEventListener("resize", () => { fit(bg); if (pc.isConnected) fit(pc); });

  // ---------- 유리 깨짐 전환 ----------
  function cloneScreen(section) {
    const r = section.getBoundingClientRect();
    const c = section.cloneNode(true);
    c.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    c.removeAttribute("id");
    c.classList.add("fx-clone");
    Object.assign(c.style, { position: "absolute", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, margin: "0" });
    return c;
  }

  function shardPolygons(cx, cy) {
    const { rings, wedges } = config.shatter;
    const R = Math.hypot(innerWidth, innerHeight) * 1.05;
    const radii = [0];
    for (let i = 1; i <= rings; i++) radii.push(R * Math.pow(i / rings, 1.6) * rnd(.85, 1.1));
    radii[rings] = R * 1.2;
    const n = Math.max(5, Math.round(wedges * (lowEnd ? .7 : 1)));
    const angles = Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2 + rnd(-.18, .18));
    const pt = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    const polys = [];
    for (let i = 0; i < n; i++) {
      const a0 = angles[i], a1 = angles[(i + 1) % n] + (i === n - 1 ? Math.PI * 2 : 0);
      for (let j = 0; j < rings; j++) {
        const r0 = radii[j] * rnd(.95, 1.05), r1 = radii[j + 1];
        const pts = j === 0 ? [[cx, cy], pt(a0, r1), pt(a1, r1)] : [pt(a0, r0), pt(a0, r1), pt(a1, r1), pt(a1, r0)];
        polys.push({ pts, mid: (a0 + a1) / 2, ring: j });
      }
    }
    return polys;
  }

  function cracks(cx, cy) { // 충격점에서 뻗는 금
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "fx-layer fx-cracks");
    svg.setAttribute("viewBox", `0 0 ${innerWidth} ${innerHeight}`);
    let d = "";
    for (let i = 0; i < 14; i++) {
      let a = (i / 14) * Math.PI * 2 + rnd(-.2, .2), x = cx, y = cy;
      d += `M${x},${y}`;
      for (let s = 0; s < 6; s++) { a += rnd(-.35, .35); const len = rnd(30, 120); x += Math.cos(a) * len; y += Math.sin(a) * len; d += ` L${x.toFixed(1)},${y.toFixed(1)}`; }
    }
    for (let ring = 1; ring <= 2; ring++) {
      const r = 50 * ring * rnd(.8, 1.3);
      d += ` M${cx + r},${cy}`;
      for (let a = 0; a <= Math.PI * 2 + .01; a += Math.PI / 7) d += ` L${(cx + Math.cos(a) * r * rnd(.85, 1.15)).toFixed(1)},${(cy + Math.sin(a) * r * rnd(.85, 1.15)).toFixed(1)}`;
    }
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    document.body.appendChild(svg);
    return svg;
  }

  /* 붉은 유리 깨짐 전환 — 제공된 glass_vfx_red(스프라이트 16프레임 + 파편 PNG 24종 + glass_break.wav)를 그대로 쓴다.
     유리가 터지는 프레임에 충격과 다음 화면 공개를 맞춘다. */
  let glassBusy = false;
  function redGlass({ onReveal, onImpact, target } = {}) {
    let revealed = false;
    const reveal = () => { if (!revealed) { revealed = true; try { onReveal && onReveal(); } catch (e) { console.error(e); } } };
    if (glassBusy) return Promise.resolve(false);
    if (!config.glass.use || !window.RedGlassVFX || reduced()) { reveal(); return Promise.resolve(false); }
    glassBusy = true;
    const run = window.RedGlassVFX.play({
      target: target || document.querySelector("main") || document.body,
      sound: !(window.SFX && window.SFX.muted), volume: config.glass.volume, reducedMotion: reduced(),
      onReveal: reveal, onImpact,
    }).then((ok) => { if (ok === false) reveal(); return ok; }).catch(() => { reveal(); return false; });
    // 탭이 백그라운드로 가서 rAF 가 멈춰도 화면이 넘어가도록 최대 2.5초만 기다린다
    return Promise.race([run, sleep(2500).then(() => { reveal(); return false; })]).finally(() => { run.finally(() => { glassBusy = false; }); });
  }

  async function shatter(oldSection, swap, opts = {}) {
    await redGlass({ onReveal: swap });
  }

  /** (이전 푸른 유리 균열 자국은 쓰지 않는다 — 호출은 남겨 두되 아무것도 그리지 않음) */
  function crackMark() {}

  // ---------- 먼지 구름 (착지·낙하 충격) ----------
  function dustCloud(x, y, n = 40, color = "rgba(200,190,170,.9)") {
    if (reduced()) return;
    const list = [];
    for (let i = 0; i < k(n); i++) {
      const dir = Math.random() < .5 ? -1 : 1;
      list.push({ kind: "bit", x: x + rnd(-40, 40), y: y + rnd(-6, 6), vx: dir * rnd(2, 11), vy: rnd(-3.5, -.2), g: .04, drag: .93,
        life: rnd(35, 70), rot: rnd(0, 6), vr: rnd(-.05, .05), s: rnd(3, 9), c: color });
    }
    emit(list);
  }

  // ---------- 오래 켜 두는 스포트라이트 ----------
  function holdSpot(target) {
    const el = layer("fx-spot fx-spot-hold");
    let alive = true;
    const place = () => {
      if (!alive) return;
      const r = target.getBoundingClientRect();
      el.style.setProperty("--x", `${r.left + r.width / 2}px`);
      el.style.setProperty("--y", `${r.top + r.height / 2}px`);
      requestAnimationFrame(place);
    };
    place();
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: "forwards" });
    return () => { alive = false; el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" }).onfinish = () => el.remove(); };
  }

  // ---------- 상호작용 잠금 (연출 중 중복 클릭·제출 방지) ----------
  let locks = 0;
  let lockTimer = null;
  function lock() {
    locks++; document.body.classList.add("fx-busy");
    // 안전장치: 연출이 어떤 이유로 끝나지 않아도 8초 뒤에는 반드시 다시 누를 수 있게 한다
    clearTimeout(lockTimer); lockTimer = setTimeout(() => { locks = 0; document.body.classList.remove("fx-busy"); }, 8000);
  }
  function unlock() { locks = Math.max(0, locks - 1); if (!locks) document.body.classList.remove("fx-busy"); }

  // ---------- 거대한 양문 전환 (입장 → 신청서) ----------
  /* 제공된 door_vfx(픽셀 아트 스프라이트 12프레임 + door_open.wav)를 그대로 쓴다.
     문이 열리고 카메라가 안으로 들어간 순간(onReveal) 다음 화면으로 교체 → 문 레이어가 걷힌다.
     소리는 스프라이트 첫 프레임과 함께 시작(패키지 동기화 그대로), 음소거면 끈다. 연출 중에는 다른 효과를 겹치지 않는다. */
  let gateBusy = false;
  async function gate(swap) {
    let swapped = false;
    const doSwap = () => { if (!swapped) { swapped = true; swap(); } };
    if (gateBusy) return;
    if (!window.DoorVFX) { doSwap(); return; }
    gateBusy = true; lock();
    try {
      const run = window.DoorVFX.play({
        onReveal: doSwap,
        sound: !(window.SFX && window.SFX.muted),
        volume: config.door.volume,
        reducedMotion: reduced(),
      });
      // 탭이 백그라운드로 가서 rAF 가 멈춰도 화면이 넘어가도록 최대 4초만 기다린다
      await Promise.race([run, sleep(4000)]);
    } catch (e) { /* 이미지 로드 실패 등 → 바로 전환 */ }
    finally { doSwap(); gateBusy = false; unlock(); }
  }

  // ---------- 첫 페이지 연출 ----------
  let introRun = 0;
  async function intro({ stage, cover, sub, emblem, title, rest, button, short = false, lines = [] }) {
    const run = ++introRun;
    const alive = () => run === introRun;
    const finalState = () => {
      cover.style.opacity = "0"; cover.hidden = true;
      emblem.style.opacity = "1"; emblem.style.transform = "";
      [...title.children].forEach((w) => { w.style.opacity = "1"; w.querySelectorAll(".fx-letter").forEach((c) => { c.style.transform = ""; c.style.opacity = "1"; }); });
      rest.forEach((el) => { el.style.opacity = "1"; el.style.transform = ""; });
      title.classList.add("neon-on");
      button.classList.add("btn-pulse");
      stage.classList.add("intro-ready");
    };
    // 글자 단위로 쪼개 두기
    [...title.children].forEach((w) => {
      const text = w.dataset.fxText ?? w.textContent; w.dataset.fxText = text;
      w.innerHTML = [...text].map((ch) => `<span class="fx-letter fly">${ch}</span>`).join("");
    });
    if (reduced()) { finalState(); return; }
    lock();
    stage.classList.remove("intro-ready");
    title.classList.remove("neon-on"); button.classList.remove("btn-pulse");
    cover.hidden = false; cover.style.opacity = "1";
    emblem.style.opacity = "0";
    [...title.querySelectorAll(".fx-letter")].forEach((c) => { c.style.opacity = "0"; });
    rest.forEach((el) => { el.style.opacity = "0"; });
    try {
      // 1) 암전 속 자막 (첫 방문만)
      if (!short) {
        for (const line of lines) {
          if (!alive()) return;
          sub.textContent = "";
          for (const ch of line) { if (!alive()) return; sub.textContent += ch; if (ch !== " ") sfx("type"); await sleep(55); }
          await sleep(520);
        }
        sub.textContent = "";
      }
      if (!alive()) return;
      // 2) 형광등이 깜빡이며 켜짐 (초당 3회 미만)
      sfx("hum");
      await cover.animate(short
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ opacity: 1 }, { opacity: .45, offset: .2 }, { opacity: .95, offset: .38 }, { opacity: .25, offset: .62 }, { opacity: .8, offset: .78 }, { opacity: 0 }],
        { duration: short ? 260 : 1500, easing: "steps(1, end)", fill: "forwards" }).finished.catch(() => {});
      cover.hidden = true;
      if (!alive()) return;
      // 3) 협회 문장이 내려찍힘 → 충격파·먼지·흔들림
      emblem.style.opacity = "1";
      sfx("whoosh");
      await emblem.animate([{ transform: "translateY(-90vh) scale(2.6) rotate(-28deg)", filter: "blur(8px)" },
        { transform: "translateY(0) scale(1) rotate(0)", filter: "blur(0)" }],
        { duration: short ? 280 : 420, easing: "cubic-bezier(.7,0,.95,.6)" }).finished.catch(() => {});
      const er = emblem.getBoundingClientRect();
      sfx("boom", "approve");
      shake(stage, 1.2); shockwave(er.left + er.width / 2, er.top + er.height / 2, config.colors.deny, 1.6);
      dustCloud(er.left + er.width / 2, er.bottom, 46); sparks(er.left + er.width / 2, er.top + er.height / 2, config.colors.gold, 30);
      emblem.animate([{ transform: "scale(1.15, .85)" }, { transform: "scale(.95, 1.05)" }, { transform: "scale(1)" }], { duration: 260 });
      // 4) 타이틀 글자가 사방에서 날아와 박힘
      const words = [...title.children];
      for (const [wi, w] of words.entries()) {
        if (!alive()) return;
        const letters = [...w.querySelectorAll(".fx-letter")];
        await Promise.all(letters.map((c, i) => {
          c.style.opacity = "1";
          const fx = rnd(-60, 60), fy = rnd(-55, 55);
          return c.animate([{ transform: `translate(${fx}vw, ${fy}vh) rotate(${rnd(-540, 540)}deg) scale(${rnd(2, 4)})`, opacity: 0, filter: "blur(6px)" },
            { transform: "translate(0,0) rotate(0) scale(1)", opacity: 1, filter: "blur(0)" }],
            { duration: short ? 260 : 420, delay: i * (short ? 25 : 55), easing: "cubic-bezier(.75,0,.95,.55)" }).finished.catch(() => {});
        }));
        sfx(wi === 1 ? "stampHeavy" : "stamp");
        shake(title, .7 + wi * .25);
        const wr = w.getBoundingClientRect();
        sparks(wr.left + wr.width / 2, wr.bottom - 10, wi === 1 ? config.colors.deny : "#ffffff", 18);
        dustCloud(wr.left + wr.width / 2, wr.bottom, 14, "rgba(255,255,255,.6)");
      }
      // 5) 네온 점등
      title.classList.add("neon-on");
      sfx("glitch");
      // 6) 나머지 문구와 버튼
      for (const [i, el] of rest.entries()) {
        el.animate([{ opacity: 0, transform: "translateY(24px) skewY(3deg)" }, { opacity: 1, transform: "none" }],
          { duration: 420, delay: i * (short ? 60 : 110), easing: "cubic-bezier(.2,.9,.3,1.2)", fill: "forwards" });
      }
      await sleep(rest.length * (short ? 60 : 110) + 300);
      button.classList.add("btn-pulse");
      stage.classList.add("intro-ready");
    } finally {
      if (alive()) { finalState(); }
      unlock();
    }
  }
  function skipIntro(parts) { introRun++; /* 진행 중인 연출 중단 */ intro({ ...parts, short: true }).catch(() => {}); }
  function finishIntro(parts) {
    introRun++;
    const { stage, cover, emblem, title, rest, button } = parts;
    cover.hidden = true; emblem.style.opacity = "1";
    title.querySelectorAll(".fx-letter").forEach((c) => { c.style.opacity = "1"; c.getAnimations().forEach((a) => a.finish()); });
    rest.forEach((el) => { el.getAnimations().forEach((a) => a.cancel()); el.style.opacity = "1"; });
    title.classList.add("neon-on"); button.classList.add("btn-pulse"); stage.classList.add("intro-ready");
    while (locks) unlock();
  }

  // 3D 패럴랙스: 마우스 / 기기 기울기
  function parallax(stage) {
    if (!stage) return;
    const set = (x, y) => { // -1 ~ 1
      if (reduced()) { x = 0; y = 0; }
      stage.style.setProperty("--px", x.toFixed(3));
      stage.style.setProperty("--py", y.toFixed(3));
    };
    addEventListener("pointermove", (e) => set(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1), { passive: true });
    addEventListener("deviceorientation", (e) => {
      if (e.gamma == null) return;
      set(Math.max(-1, Math.min(1, e.gamma / 30)), Math.max(-1, Math.min(1, (e.beta - 40) / 30)));
    }, { passive: true });
  }

  // ---------- 판결 선고: 지옥불 판사봉 ----------
  // 영화 톤: 레터박스 → 조명 → 쇠사슬·낙인 문양의 철제 판사봉이 불길에 휘감겨 떠오름 →
  // 3연타(칠수록 화염 폭발·불길 고리·흔들림이 커지고, 불탄 자국이 쌓이며, 심장박동이 빨라짐) →
  // 세 번째에 붉은 유리 깨짐(glass_vfx_red). 긴급 승인은 불 없이 청록 조명에 한 번 조용히.
  const FIRE = {
    S: ["#fffbe0", "#ffd24a", "#ff8a00"], A: ["#fff3c0", "#ffb02a", "#ff5a0a"], B: ["#fff3c0", "#ffb02a", "#ff5a0a"],
    C: ["#ffd0a0", "#ff4a10", "#a00a05"], F: ["#ffc090", "#ff3008", "#8a0603"],
  };
  function flames(x, y, pal, n, spread = 30, power = 1) {
    if (reduced()) return;
    const list = [];
    for (let i = 0; i < k(n); i++) {
      const a = rnd(-Math.PI, 0), v = rnd(.5, 4) * power;
      const max = rnd(28, 60);
      list.push({ kind: "flame", x: x + rnd(-spread, spread), y: y + rnd(-6, 6), vx: Math.cos(a) * v * .6, vy: -Math.abs(Math.sin(a) * v) - rnd(.5, 2),
        g: -.02, drag: .97, life: max, max, rot: 0, vr: 0, s: rnd(8, 20) * Math.sqrt(power), c: pal });
      if (i % 4 === 0) list.push({ kind: "smoke", x: x + rnd(-spread, spread), y: y - 10, vx: rnd(-.4, .4), vy: rnd(-1.6, -.6), g: 0, drag: .99,
        life: max * 1.6, max: max * 1.6, rot: 0, vr: 0, s: rnd(10, 22), c: "#1a1212" });
    }
    emit(list);
  }
  function buildCourt({ stage, gavel, block, caption, scorch, rings }, grade) {
    const calm = grade === "긴급 승인";
    const pal = FIRE[grade] || FIRE.B;
    stage.style.setProperty("--gc", calm ? "#36e2c8" : pal[1]);
    stage.classList.toggle("calm", calm);
    const bars = [...stage.querySelectorAll(".cine-bar")];
    const anims = [], events = [];
    const A = (el, kf, opt) => { const a = el.animate(kf, { fill: "forwards", ...opt }); anims.push(a); return a; };
    const E = (t, fn) => events.push({ t, fn });
    const impact = () => { const r = block.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 2 }; };
    // 공통: 레터박스, 조명, 자막
    bars.forEach((b) => A(b, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 500, easing: "cubic-bezier(.2,.8,.2,1)" }));
    E(200, () => stage.classList.add("lit"));
    A(caption, [{ opacity: 0, letterSpacing: ".6em" }, { opacity: 1, letterSpacing: ".28em" }], { duration: 900, delay: 500, easing: "ease-out" });
    // 판사봉이 어둠 속에서 떠오름
    A(gavel, [{ transform: "rotate(34deg) translateY(10%) scale(.94)", opacity: 0, filter: "blur(6px) brightness(.3)" }, { transform: "rotate(34deg)", opacity: 1, filter: "none" }], { duration: 1000, delay: 300, easing: "cubic-bezier(.2,.8,.2,1)" });
    if (calm) {
      const s = 2300;
      A(gavel, [{ transform: "rotate(34deg)" }, { transform: "rotate(40deg)" }], { duration: 300, delay: s - 900, easing: "ease-out" });
      A(gavel, [{ transform: "rotate(40deg)" }, { transform: "rotate(-.4deg)" }], { duration: 600, delay: s - 600, easing: "ease-in-out" });
      A(gavel, [{ transform: "rotate(-.4deg)" }, { transform: "rotate(24deg)" }], { duration: 700, delay: s + 40, easing: "ease-out" });
      E(s, () => { sfx("seal"); const { x, y } = impact(); sparks(x, y, "#36e2c8", 10); });
      A(caption, [{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: s + 600 });
      return { anims, events, total: s + 1300, impact, calm };
    }
    // 불길 상시: 판사봉 머리를 따라다니는 화염
    let emitter = null;
    E(300, () => { emitter = setInterval(() => {
      if (!gavel.isConnected || !gavel.offsetParent) return;   // 결과 화면으로 넘어간 뒤에는 불길을 만들지 않음
      const h = gavel.querySelector(".gv-hit-head") || gavel; const r = h.getBoundingClientRect();
      flames(r.left + r.width / 2, r.top + r.height * .3, pal, 5, r.width * .35, .8);
    }, 60); });
    const strikes = [2200, 3350, 4250];
    strikes.forEach((s, i) => {
      const slamD = 120 - i * 20, up = 40 + i;   // 들어 올리는 각도 (머리가 무대 위로 넘지 않게)
      // 심장박동 (2 → 3 → 4회로 빨라짐)
      const beats = [2, 3, 4][i], gap = [380, 260, 170][i];
      for (let b = 0; b < beats; b++) E(s - slamD - 260 - (beats - b) * gap, () => {
        sfx("heartbeat");
        stage.animate([{ boxShadow: "inset 0 0 0 0 rgba(255,60,20,0)" }, { boxShadow: "inset 0 0 180px 40px rgba(255,60,20,.45)" }, { boxShadow: "inset 0 0 0 0 rgba(255,60,20,0)" }], { duration: gap * .9 });
      });
      A(gavel, [{ transform: "rotate(34deg)" }, { transform: `rotate(${up}deg)` }], { duration: 200, delay: s - slamD - 220, easing: "ease-out" });
      A(gavel, [{ transform: `rotate(${up}deg)` }, { transform: "rotate(-.4deg)" }], { duration: slamD, delay: s - slamD, easing: "cubic-bezier(.85,0,1,.6)" });
      A(gavel, [{ transform: "rotate(-.4deg)" }, { transform: "rotate(6deg)" }, { transform: "rotate(26deg)" }], { duration: 320, delay: s + 10, easing: "ease-out" });
      if (i < 2) A(gavel, [{ transform: "rotate(26deg)" }, { transform: "rotate(34deg)" }], { duration: 400, delay: s + 340, easing: "ease-in-out" });
      E(s - slamD, () => sfx("whoosh"));
      E(s, () => {
        const { x, y } = impact();
        sfx("boom", grade === "C" || grade === "F" ? "deny" : "approve"); sfx("clang"); sfx("fire");
        shake(document.querySelector("main"), [.8, 1.3, 2.1][i] * config.intensity);
        flames(x, y, pal, [40, 70, 120][i], 40 + i * 20, 1.4 + i * .6);   // 화염 폭발
        sparks(x, y, pal[1], [30, 50, 90][i]);
        // 불길 고리 충격파
        const ring = document.createElement("span"); ring.className = "fire-ring";
        const sr = stage.getBoundingClientRect();
        ring.style.left = `${x - sr.left}px`; ring.style.top = `${y - sr.top}px`;
        const R = Math.min(sr.width, sr.height) * (.35 + i * .2);
        ring.style.width = ring.style.height = `${R}px`;
        rings.appendChild(ring);
        ring.animate([{ transform: "translate(-50%,-50%) scale(.1)", opacity: 1 }, { transform: "translate(-50%,-50%) scale(1.6)", opacity: 0 }],
          { duration: 700 + i * 150, easing: "cubic-bezier(.1,.8,.3,1)" }).onfinish = () => ring.remove();
        // 불탄 자국 (쌓이고 천천히 식음)
        const mark = document.createElement("span"); mark.className = "scorch";
        mark.style.left = `${x - sr.left + rnd(-14, 14)}px`; mark.style.top = `${y - sr.top + 6}px`;
        const w = (sr.width < 500 ? 120 : 200) * (1 + i * .35);
        mark.style.width = `${w}px`; mark.style.height = `${w * .32}px`;
        scorch.appendChild(mark);
        mark.animate([{ opacity: 0, transform: "translate(-50%,-50%) scale(.4)" }, { opacity: 1, transform: "translate(-50%,-50%) scale(1)" }], { duration: 180, fill: "forwards" });
        setTimeout(() => mark.classList.add("cool"), 900);
        block.querySelector(".sb-glow").animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1600, easing: "ease-out" });
        if (i === 2) thirdStrike(x, y);
      });
    });
    /* 세 번째 타격 = 판결 선고: 제공된 붉은 유리(glass_vfx_red)가 화면 전체에 금 가며 깨진다.
       타격 순간 히트스톱(판사봉 70ms 정지) → 유리 파괴 프레임에서 충격과 결과 공개. */
    function thirdStrike(x, y) {
      anims.forEach((a) => { try { a.pause(); } catch (_) {} });
      setTimeout(() => anims.forEach((a) => { try { if (a.playState === "paused") a.play(); } catch (_) {} }), 70);
      embers(grade === "F" || grade === "C" ? 90 : 50);
      if (onStrike3) onStrike3(x, y);
    }
    let onStrike3 = null;
    const end = strikes[2] + 1000;
    A(caption, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: strikes[2] + 200 });
    E(end - 10, () => { if (emitter) clearInterval(emitter); });
    return { anims, events, total: end, impact, calm, strike3: strikes[2], stop: () => emitter && clearInterval(emitter), set onStrike3(fn) { onStrike3 = fn; } };
  }
  /** 판결 선고 실행. onReveal: 결과 화면을 여는 함수 — 세 번째 타격의 유리가 터지는 순간 딱 한 번 호출된다.
      (긴급 승인·모션 줄이기는 유리 없이 타임라인이 끝난 뒤 호출) */
  async function court(els, grade, onReveal) {
    let revealed = false;
    const reveal = () => { if (!revealed) { revealed = true; try { onReveal && onReveal(); } catch (e) { console.error(e); } } };
    els.scorch.innerHTML = ""; els.rings.innerHTML = "";
    els.stage.classList.remove("lit");
    if (reduced()) { els.stage.classList.add("lit"); els.gavel.style.opacity = "1"; els.caption.style.opacity = "1"; await sleep(800); reveal(); return; }
    lock();
    const tl = buildCourt(els, grade);
    let glassDone = null;
    if (!tl.calm) {
      tl.onStrike3 = () => {
        glassDone = redGlass({
          onReveal: () => { tl.stop(); reveal(); },
          onImpact: () => {
            sfx("boom", grade === "C" || grade === "F" ? "deny" : "approve");
            const x = innerWidth / 2, y = innerHeight * .48;
            shockwave(x, y, "#ff4a3a", 2.6);
            sparks(x, y, "#ffb0a0", 50);
          },
        });
      };
    }
    const timers = tl.events.map((e) => setTimeout(() => { try { e.fn(); } catch (_) {} }, e.t));
    try {
      if (tl.calm) { await sleep(tl.total); reveal(); }
      else {
        await sleep(tl.strike3 + 60);
        if (glassDone) await glassDone; else reveal();
        reveal();
      }
    } finally { timers.forEach(clearTimeout); if (tl.stop) tl.stop(); unlock(); }
  }
  /** 시험용: 선고 타임라인을 t(ms)에 멈춘다 (잘림 검증) */
  function courtScrub(els, grade, t) {
    els.gavel.getAnimations().forEach((a) => a.cancel());
    const tl = buildCourt(els, grade);
    if (t > 200) els.stage.classList.add("lit");
    tl.anims.forEach((a) => { a.pause(); a.currentTime = t; });
    return tl;
  }

  function setImpact(x, y) { lastPoint = { x, y }; }

  // ---------- 우편 수령 ----------
  const GRADE_FX = {
    S: { color: "#ffcf4a", kind: "special" }, A: { color: "#f2ff3b", kind: "approve" }, B: { color: "#f2ff3b", kind: "approve" },
    C: { color: "#ff2a3d", kind: "deny" }, F: { color: "#ff2a3d", kind: "deny" }, "긴급 승인": { color: "#36e2c8", kind: "emergency" },
  };
  /** 봉투가 회전하며 날아와 쾅 착지 */
  async function envelopeArrive(env, grade) {
    const calm = grade === "긴급 승인";
    env.style.opacity = "1";
    if (reduced()) { env.classList.add("idle"); return; }
    sfx("whoosh");
    if (calm) {
      await env.animate([{ transform: "translateY(-30px) rotate(-2deg)", opacity: 0 }, { transform: "rotate(-2deg)", opacity: 1 }],
        { duration: 700, easing: "ease-out" }).finished.catch(() => {});
      env.classList.add("idle");
      return;
    }
    await env.animate([
      { transform: "translate(-70vw, -90vh) rotate(-620deg) scale(.25)", filter: "blur(6px)" },
      { transform: "translate(6vw, -6vh) rotate(-30deg) scale(1.08)", filter: "blur(1px)", offset: .78 },
      { transform: "translate(0, 0) rotate(-2deg) scale(1)", filter: "blur(0)" },
    ], { duration: config.envelope.spin, easing: "cubic-bezier(.25,.6,.35,1)" }).finished.catch(() => {});
    env.classList.add("idle");
    const r = env.getBoundingClientRect();
    sfx("thud"); shake(document.querySelector("main"), 1);
    shockwave(r.left + r.width / 2, r.bottom - 10, "#ffffff", 1.1);
    dustCloud(r.left + r.width / 2, r.bottom, 60);
    env.animate([{ transform: "rotate(-2deg) scale(1.06, .9)" }, { transform: "rotate(-2deg) scale(.98, 1.03)" }, { transform: "rotate(-2deg) scale(1)" }], { duration: 300, easing: "ease-out" });
  }

  /* ---------- 봉투 개봉 타임라인 ----------
     모든 움직임을 Web Animations 하나의 타임라인으로 만든다 (어느 시점이든 멈춰 확인 가능).
     편지지가 잘리지 않게: 봉투 안에서 60%만 올라온 뒤, 같은 위치·크기의 '고정 레이어 편지지'로
     바꿔 화면 중앙으로 날아오게 한다. 이 레이어는 어떤 overflow·clip-path·마스크에도 속하지 않고,
     목표 크기는 화면 너비·높이 안에 들어오도록 계산한다. */
  function buildEnvelopeOpen(env, grade) {
    const g = GRADE_FX[grade] || GRADE_FX.B;
    const calm = g.kind === "emergency";
    const seal = env.querySelector(".env-seal");
    const halves = [...seal.querySelectorAll(".seal-half")];
    const sealChar = seal.querySelector(".seal-char");
    const flap = env.querySelector(".env-flap");
    const letter = env.querySelector(".env-letter");
    const lr = letter.getBoundingClientRect();
    const tb = (document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0);
    const vw = document.documentElement.clientWidth, vh = innerHeight;
    // 화면 중앙에 펼쳐질 편지지 크기 (가로:세로 = 1.62:1, 위아래 여백 포함해 화면 안)
    const W = Math.round(Math.min(640, vw * .88, (vh - tb - 48) * 1.62 * .9));
    const H = Math.round(W / 1.62);
    const tx = Math.round((vw - W) / 2), ty = Math.round(tb + (vh - tb - H) / 2);
    const T = calm
      ? { burst: 300, flap: 450, flapD: 620, rise: 1000, riseD: 600, sw: 1650, fly: 1000, hold: 900 }
      : { burst: 520, flap: 600, flapD: 300, rise: 860, riseD: 320, sw: 1180, fly: 760, hold: 900 };
    const RISE = .6;
    const ov = document.createElement("div");
    ov.className = "fx-letter-out" + (calm ? " calm" : "");
    ov.setAttribute("aria-hidden", "true");
    ov.style.cssText = `left:${tx}px;top:${ty}px;width:${W}px;height:${H}px;--lw:${W}px;--gc:${g.color};opacity:0`;
    ov.innerHTML = letter.innerHTML.replace(/\sid="[^"]*"/g, "") + `<span class="lo-seal">協</span>`;
    document.body.appendChild(ov);
    const sx = lr.left + lr.width / 2, sy = lr.top + lr.height / 2 - lr.height * RISE;
    const s0 = lr.width / W, dx = sx - (tx + W / 2), dy = sy - (ty + H / 2);
    const anims = [];
    const A = (el, kf, opt) => { const an = el.animate(kf, { fill: "both", ...opt }); anims.push(an); return an; };
    // 1) 봉인 흔들림 → 둘로 갈라져 날아감
    A(seal, [{ transform: "none", opacity: 1 }, { transform: "translate(-2px,1px) rotate(-3deg)", opacity: 1 }, { transform: "translate(3px,-1px) rotate(4deg) scale(1.08)", opacity: 1 },
      { transform: "translate(-3px,2px) rotate(-4deg) scale(1.12)", opacity: 1 }, { transform: "scale(1.15)", opacity: 1 }], { duration: T.burst, delay: 0 });
    halves.forEach((h, i) => A(h, [{ transform: "none", opacity: 1 }, { transform: `translate(${i ? 70 : -70}px, 180px) rotate(${i ? 85 : -75}deg)`, opacity: 0 }],
      { duration: 460, delay: T.burst, easing: "cubic-bezier(.4,0,.8,.6)" }));
    A(sealChar, [{ opacity: 1 }, { opacity: 0 }], { duration: 120, delay: T.burst });
    // 2) 덮개가 튕기며 젖혀짐 (뒤집힌 뒤에는 편지지 뒤로)
    A(flap, [{ transform: "rotateX(0deg)", zIndex: 4 }, { zIndex: 4, offset: .49 }, { zIndex: 0, offset: .5 }, { transform: "rotateX(178deg)", zIndex: 0 }],
      { duration: T.flapD, delay: T.flap, easing: "cubic-bezier(.2,1.4,.4,1)" });
    // 3) 편지지가 봉투 안에서 60% 솟아오름
    A(letter, [{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${-RISE * 100}%)`, opacity: 1 }],
      { duration: T.riseD, delay: T.rise, easing: "cubic-bezier(.2,.9,.3,1.15)" });
    // 4) 같은 자리에서 고정 레이어 편지지로 교체 → 화면 중앙으로 날아와 펼쳐짐
    A(letter, [{ visibility: "visible" }, { visibility: "hidden" }], { duration: 1, delay: T.sw });
    A(ov, [{ opacity: 0 }, { opacity: 1 }], { duration: 1, delay: T.sw });
    A(ov, [{ transform: `translate(${dx}px, ${dy}px) scale(${s0}) rotate(-2deg)` },
      { transform: `translate(0px, 0px) scale(1.06) rotate(${calm ? 0 : 3}deg)`, offset: .72 },
      { transform: "translate(0px, 0px) scale(1) rotate(0deg)" }],
      { duration: T.fly, delay: T.sw, easing: "cubic-bezier(.2,.8,.2,1)" });
    // 5) 봉투는 아래로 튕겨 나가며 사라짐 (긴급 승인은 조용히 사라짐)
    A(env, calm ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ transform: "rotate(-2deg)", opacity: 1 }, { transform: "translateY(45vh) rotate(16deg) scale(.8)", opacity: 0 }],
      { duration: calm ? 600 : 460, delay: T.sw, easing: "cubic-bezier(.5,0,.9,.6)" });
    const center = () => ({ x: tx + W / 2, y: ty + H / 2 });
    const events = calm ? [
      { t: 0, fn: () => { env.classList.add("cracking"); sfx("seal"); } },
      { t: T.flap, fn: () => sfx("paper") },
      { t: T.sw, fn: () => { sfx("done"); sparks(center().x, center().y, g.color, 14); } },
    ] : [
      { t: 0, fn: () => { env.classList.add("cracking"); sfx("riser"); } },
      { t: T.burst, fn: () => { const r = seal.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
        sfx("pop"); flash(g.kind === "deny" ? config.colors.deny : "#fff6c8", .5); shockwave(x, y, g.color, 1.3);
        burst(x, y, [g.color, "#ffffff", "#ff8a3a"], 70); shake(document.querySelector("main"), g.kind === "deny" ? 1.2 : .8); } },
      { t: T.flap, fn: () => sfx("snap") },
      { t: T.rise, fn: () => { sfx("riser"); const r = letter.getBoundingClientRect(); rays({ getBoundingClientRect: () => ({ left: r.left, top: r.top - r.height * .6, width: r.width, height: r.height }) }, g.color, 1800); } },
      { t: T.sw, fn: () => { const c = center(); sfx("boom", g.kind === "deny" ? "deny" : "approve"); flash("#ffffff", .55);
        shockwave(c.x, c.y, g.color, 2.2); sparks(c.x, c.y, g.color, 60); shake(document.querySelector("main"), 1.3);
        if (g.kind === "special") confetti([g.color, "#ffffff", "#ff4fd8", "#4fd2ff"], 140);
        else if (g.kind === "deny") embers(70);
        rays(ov, g.color, T.fly + T.hold + 400); } },
    ];
    return { anims, events, total: T.sw + T.fly + T.hold, overlay: ov, calm, color: g.color };
  }

  /** 봉투 개봉 실행. 반환: 화면 중앙에 펼쳐진 편지지 레이어 (letterExit 로 정리) */
  async function envelopeOpen(env, grade) {
    if (reduced()) {
      const tl = buildEnvelopeOpen(env, grade);
      tl.anims.forEach((a) => a.finish());
      return tl.overlay;
    }
    lock();
    const tl = buildEnvelopeOpen(env, grade);
    const timers = tl.events.map((e) => setTimeout(() => { try { e.fn(); } catch (_) {} }, e.t));
    try {
      await sleep(tl.total);
    } finally { timers.forEach(clearTimeout); unlock(); }
    return tl.overlay;
  }

  /** 펼쳐진 편지지에서 유리가 깨지며 결과 화면으로 (긴급 승인은 조용히 페이드) */
  async function letterExit(overlay, calm, swap) {
    if (!overlay) { swap(); return; }
    if (!calm && !reduced()) await redGlass({ onReveal: swap }); else swap();
    await overlay.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: calm ? "scale(1.02)" : "scale(1.06)" }]  /* 화면 밖으로 넘치지 않을 만큼만 */,
      { duration: reduced() ? 120 : 380, easing: "ease-in", fill: "forwards" }).finished.catch(() => {});
    overlay.remove();
  }

  /** 시험용: 개봉 타임라인을 t(ms) 시점에 멈춰 보여 준다 (화면 캡처 검증용) */
  function envelopeScrub(env, grade, t) {
    document.querySelectorAll(".fx-letter-out").forEach((n) => n.remove());
    const tl = buildEnvelopeOpen(env, grade);
    tl.anims.forEach((a) => { a.pause(); a.currentTime = t; });
    return tl;
  }

  // ---------- 글리치 · 줌 전환 ----------

  function glitchIn(el, ms = config.glitch.duration) {

    if (!el) return;

    if (reduced()) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 }); return; }

    sfx("glitch");

    el.classList.remove("fx-glitching"); void el.offsetWidth; el.classList.add("fx-glitching");

    el.style.setProperty("--gd", `${ms}ms`);

    setTimeout(() => el.classList.remove("fx-glitching"), ms + 30);

  }



  function zoomIn(el) {

    if (reduced()) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 }); return; }

    sfx("whoosh");

    el.animate([{ transform: "scale(1.35)", opacity: 0, filter: "blur(10px) brightness(2)" },

      { transform: "scale(.98)", opacity: 1, filter: "blur(0) brightness(1.1)", offset: .7 },

      { transform: "scale(1)", opacity: 1, filter: "none" }], { duration: 600, easing: "cubic-bezier(.2,.8,.2,1)" });

  }



  /** 화면 전환. kind: shatter | glitch | zoom | fade */

  function transition(oldSection, newSection, swap, kind = "shatter", opts = {}) {

    if (!oldSection || oldSection === newSection || reduced() || kind === "fade") {

      swap();

      if (newSection) newSection.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced() ? 160 : 300 });

      return Promise.resolve();

    }

    if (kind === "gate") return gate(() => { swap(); });

    if (kind === "glitch") { swap(); glitchIn(newSection); flash(opts.color || config.colors.deny, .25); return Promise.resolve(); }

    if (kind === "zoom") { swap(); flash(opts.color || "#fff", .7); zoomIn(newSection); return Promise.resolve(); }

    lock();

    return shatter(oldSection, () => { swap(); newSection && newSection.animate([{ transform: "scale(1.06)", filter: "brightness(1.8)" }, { transform: "scale(1)", filter: "none" }], { duration: 700, easing: "cubic-bezier(.2,.8,.2,1)" }); }, opts)

      .catch(() => {}).finally(unlock); // 효과가 실패해도 다음 화면은 이미 표시됨

  }



  // ---------- 판정 연출 ----------

  /** 카운트다운 + 심장박동. 긴장감 있는 대기 연출 */

  async function suspense(color = config.colors.deny) {

    if (reduced()) { await sleep(300); return; }

    const ov = layer("fx-suspense");

    ov.style.setProperty("--c", color);

    const num = document.createElement("div");

    num.className = "fx-count";

    ov.appendChild(num);

    ov.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: "forwards" });

    for (let i = config.countdown.from; i >= 1; i--) {

      num.textContent = i;

      num.animate([{ transform: "scale(2.2)", opacity: 0, filter: "blur(6px)" }, { transform: "scale(1)", opacity: 1, filter: "blur(0)", offset: .25 },

        { transform: "scale(.92)", opacity: .9, offset: .7 }, { transform: "scale(.6)", opacity: 0 }], { duration: config.countdown.beat, easing: "ease-out" });

      ov.animate([{ boxShadow: `inset 0 0 0 0 ${color}00` }, { boxShadow: `inset 0 0 160px 30px ${color}88` }, { boxShadow: `inset 0 0 0 0 ${color}00` }],

        { duration: config.countdown.beat * .8 });

      sfx("heartbeat");

      await sleep(config.countdown.beat);

    }

    num.textContent = "";

    ov.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" }).onfinish = () => ov.remove();

  }



  /** 거대한 도장. stampEl 은 화면 위치 기준, kind: approve | deny | special | emergency */

  async function slam(stampEl, kind, label) {

    const colors = config.colors;

    const color = kind === "deny" ? colors.deny : kind === "emergency" ? colors.emergency : kind === "special" ? colors.gold : colors.approve;

    if (reduced() || kind === "emergency") { // 긴급 승인은 차분하게: 흔들림·번쩍임 없음

      stampEl.animate([{ opacity: 0, transform: "translate(-50%,-50%) rotate(-14deg) scale(1.2)" }, { opacity: .9, transform: "translate(-50%,-50%) rotate(-14deg) scale(1)" }],

        { duration: 700, easing: "ease-out", fill: "forwards" });

      sfx("seal");

      return;

    }

    const r = stampEl.getBoundingClientRect();

    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;

    // 화면 밖에서 떨어지는 거대한 그림자 도장

    const ghost = layer("fx-giant-stamp");

    ghost.textContent = label;

    ghost.style.setProperty("--c", color);

    ghost.style.left = `${cx}px`; ghost.style.top = `${cy}px`;

    sfx("whoosh");

    await ghost.animate([{ transform: "translate(-50%,-50%) rotate(-24deg) scale(5)", opacity: 0, filter: "blur(14px)" },

      { transform: "translate(-50%,-50%) rotate(-14deg) scale(1.05)", opacity: 1, filter: "blur(0)" }],

      { duration: 360, easing: "cubic-bezier(.7,0,.9,.5)", fill: "forwards" }).finished.catch(() => {});

    // 쾅

    sfx("boom", kind);

    flash(kind === "deny" ? colors.deny : "#fff", kind === "deny" ? .55 : .7);

    shake(document.querySelector("main"), kind === "deny" ? 1.3 : 1);

    shockwave(cx, cy, color, 1.8);

    if (kind === "deny") { burst(cx, cy, [colors.deny, "#ff8a3a", "#ffffff", "#2a0b0e"]); embers(70); if (label === "반려" && stampEl.dataset.grade === "F") crackMark(cx, cy); }

    else { burst(cx, cy, [color, "#ffffff", colors.gold]); confetti([color, "#ffffff", colors.gold, "#ff4fd8", "#4fd2ff"]); }

    if (kind === "special") rays(stampEl, colors.gold, 3200);

    stampEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 10, fill: "forwards" });

    ghost.animate([{ opacity: 1, transform: "translate(-50%,-50%) rotate(-14deg) scale(1.05)" }, { opacity: 0, transform: "translate(-50%,-50%) rotate(-14deg) scale(1.15)" }],

      { duration: 260, fill: "forwards" }).onfinish = () => ghost.remove();

  }



  // ---------- 텍스트 연출 ----------

  /** 한 글자씩 튀어나오기 */

  function popLetters(el, { stagger = 45, delay = 0 } = {}) {

    if (!el) return;

    const text = el.dataset.fxText ?? el.textContent;

    el.dataset.fxText = text;

    el.setAttribute("aria-label", text);

    el.innerHTML = [...text].map((ch, i) => ch === " " ? " " : `<span class="fx-letter" aria-hidden="true" style="--i:${i}">${ch}</span>`).join("");

    el.style.setProperty("--stagger", `${reduced() ? 0 : stagger}ms`);

    el.style.setProperty("--delay", `${reduced() ? 0 : delay}ms`);

    el.classList.remove("fx-pop"); void el.offsetWidth; el.classList.add("fx-pop");

  }



  /** 글리치 문자 (RGB 분리 + 흔들림). 계속 은은하게 유지할 때 */

  function glitchText(el) {

    if (!el) return;

    el.dataset.text = el.textContent;

    el.classList.add("fx-glitch-text");

  }



  // ---------- 버튼: 파동 + 스파크 ----------

  document.addEventListener("pointerdown", (e) => {

    const b = e.target.closest(".btn, .icon-btn, .chips label, .stars button, .pen-chip, .envelope");

    if (!b || b.disabled) return;

    const r = b.getBoundingClientRect();

    const ripple = document.createElement("span");

    ripple.className = "fx-ripple";

    ripple.style.left = `${e.clientX - r.left}px`; ripple.style.top = `${e.clientY - r.top}px`;

    if (getComputedStyle(b).position === "static") b.style.position = "relative";

    b.classList.add("fx-has-ripple");

    b.appendChild(ripple);

    setTimeout(() => ripple.remove(), 650);

    const hot = b.classList.contains("btn-primary") || b.classList.contains("btn-xl");

    sparks(e.clientX, e.clientY, hot ? config.colors.approve : "#ffffff", hot ? 16 : 7);

  }, { passive: true });



  // 입장 화면: 마우스를 따라다니는 스포트라이트 (CSS 변수만 갱신)

  addEventListener("pointermove", (e) => {

    document.documentElement.style.setProperty("--mx", `${e.clientX}px`);

    document.documentElement.style.setProperty("--my", `${e.clientY}px`);

  }, { passive: true });



  mq.addEventListener?.("change", startBackground);



  window.FX = {
    config, reduced, flash, rays, spotlight, shake, shockwave, sparks, burst, confetti, embers,
    transition, shatter, glitchIn, zoomIn, suspense, slam, popLetters, glitchText, startBackground,
    crackMark, dust: dustCloud, holdSpot, setImpact, lock, unlock, gate, intro, skipIntro, finishIntro, parallax, envelopeArrive, envelopeOpen, letterExit, envelopeScrub, court, courtScrub,
  };
  // 유리 VFX 리소스 미리 불러오기 (실패해도 기본 효과로 대체)
  if (window.RedGlassVFX) window.RedGlassVFX.preload().catch(() => { config.glass.use = false; });
  if (window.DoorVFX) window.DoorVFX.preload().catch(() => {});
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startBackground); else startBackground();
})();
