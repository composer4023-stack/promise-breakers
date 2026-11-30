/* 약속 파괴자 협회 — 화면 흐름과 연출
   점수·판정은 서버(/api/judge) 결과만 쓰고, 이 파일은 연출만 담당한다. */
(function () {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const won = (n) => (n == null ? "미조회" : `${Math.round(n).toLocaleString("ko-KR")}원`);
  const fmt = (v, unit, d = 1) => (v == null ? "미조회" : `${typeof v === "number" ? +v.toFixed(d) : v}${unit}`);

  const state = {
    config: null,
    demo: true,
    scenario: null,
    form: { appointment_type: null, datetime: "", origin: null, destination: null, transport: "transit", penalty: 0, importance: null, partner_state: null, reason: "", custom_type: "", manual_minutes: "", manual_fare: "", party_size: 2, new_schedule_at: "", new_schedule_text: "" },
    result: null,
    skip: localStorage.getItem("pba-skip") === "1",
    runId: 0,
  };

  // ---------- 공통 ----------
  const speed = () => (state.skip ? 0.08 : 1);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms * speed()));
  const sfx = (n, a) => window.SFX && window.SFX.play(n, a);

  // 화면 전환 종류: 어느 화면에서 어느 화면으로 가느냐에 따라 연출을 고른다 (fx.js)
  const TRANSITIONS = {
    "intro>apply": "gate", "apply>process": "glitch", "process>envelope": "zoom",
    "envelope>result": "shatter", "result>apply": "shatter", "result>ledger": "glitch",
    "ledger>result": "glitch", "ledger>apply": "glitch", "apply>ledger": "glitch", "intro>ledger": "glitch",
  };
  function show(name, kind) {
    const from = $$(".screen").find((s) => !s.hidden);
    const to = $(`.screen[data-screen="${name}"]`);
    const swap = () => {
      $$(".screen").forEach((s) => { s.hidden = s.dataset.screen !== name; });
      window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    };
    const key = `${from ? from.dataset.screen : ""}>${name}`;
    let k = kind || TRANSITIONS[key] || "glitch";
    // 붉은 유리는 긴급 승인 결과에서 쓰지 않는다 (차분하게 넘어감)
    if (k === "shatter" && state.result && state.result.emergency && state.result.emergency.is_emergency) k = "fade";
    if (name !== "result") cancelAutoScroll();
    const transition = window.FX && from && from !== to ? window.FX.transition(from, to, swap, k) : swap();
    if (name === "intro") runIntro(true);
    return transition;
  }

  // 첫 페이지 연출: 첫 방문은 풀버전(자막·전등·문장 낙하·글자 비행), 재방문은 짧은 버전. SKIP 가능.
  function introParts() {
    return {
      stage: $("#introStage"), cover: $("#introCover"), sub: $("#introSub"), emblem: $("#emblem"), title: $("#introTitle"),
      rest: [$(".intro-kicker"), $(".intro-main-copy"), $(".intro-desc"), $(".intro-cta"), $("#screen-intro .fine-print")],
      button: $("#startBtn"),
      lines: ["오늘도 수많은 약속이 체결되고 있다.", "그러나 모든 약속이 지켜질 필요는 없다."],
    };
  }
  function runIntro(forceShort) {
    if (!window.FX) return;
    const seen = localStorage.getItem("pba-intro-seen") === "1";
    const short = forceShort || seen || state.skip;
    $("#introSkip").hidden = false;
    window.FX.intro({ ...introParts(), short }).finally(() => { $("#introSkip").hidden = true; });
    localStorage.setItem("pba-intro-seen", "1");
  }
  $("#introSkip").addEventListener("click", () => { if (window.FX) window.FX.finishIntro(introParts()); $("#introSkip").hidden = true; });

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  const typing = new WeakMap();
  async function typeText(el, text, cps = 38) {
    const id = (typing.get(el) || 0) + 1;
    typing.set(el, id);
    el.classList.add("typing");
    el.textContent = "";
    if (state.skip) { el.textContent = text; el.classList.remove("typing"); return; }
    for (let i = 0; i < text.length; i++) {
      if (typing.get(el) !== id) return;
      el.textContent += text[i];
      if (i % 2 === 0 && text[i] !== " ") sfx("type");
      await new Promise((r) => setTimeout(r, 1000 / cps));
    }
    el.classList.remove("typing");
  }

  function say(inspectorEl, dialogEl, text, face) {
    if (face) window.Inspector.render(inspectorEl, face);
    inspectorEl.classList.remove("talk"); void inspectorEl.offsetWidth; inspectorEl.classList.add("talk");
    return typeText(dialogEl, text);
  }

  function shake(el) { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); }

  async function api(path, opts = {}) {
    const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
    let data = null;
    try { data = await res.json(); } catch (e) { /* 무시 */ }
    if (!res.ok) { const err = new Error((data && data.message) || `HTTP ${res.status}`); err.data = data; err.status = res.status; throw err; }
    return data;
  }

  // 버튼 클릭음 (전역)
  document.addEventListener("click", (e) => { if (e.target.closest(".btn, .chips label, .stars button, .icon-btn")) sfx("click"); });

  // ---------- 상단 토글 ----------
  function applySkip() {
    document.body.classList.toggle("no-anim", state.skip);
    $("#skipToggle").textContent = state.skip ? "연출 OFF" : "연출 ON";
    $("#skipToggle").setAttribute("aria-pressed", String(state.skip));
  }
  function applyMute() {
    const m = window.SFX.muted;
    $("#muteToggle").textContent = m ? "♪ OFF" : "♪ ON";
    $("#muteToggle").setAttribute("aria-pressed", String(m));
  }
  $("#skipToggle").addEventListener("click", () => { state.skip = !state.skip; localStorage.setItem("pba-skip", state.skip ? "1" : "0"); applySkip(); });
  $("#muteToggle").addEventListener("click", () => { window.SFX.setMuted(!window.SFX.muted); applyMute(); });

  // 이스터에그: 로고 연속 클릭
  let logoClicks = [];
  $("#logo").addEventListener("click", () => {
    const now = Date.now();
    logoClicks = logoClicks.filter((t) => now - t < 1800).concat(now);
    if (logoClicks.length >= 5) { logoClicks = []; sfx("warn"); toast("업무를 방해하지 마십시오."); return; }
    // 심사 진행 중에는 이동하지 않는다.
    if ($("#screen-process").hidden) show("intro");
  });

  // 이스터에그: 심사관 클릭
  const hiddenLines = [
    "점심시간은 13시부터 13시 3분까지입니다.",
    "제03호 심사관은 오늘도 연락이 없습니다.",
    "서류는 두 손으로 제출하십시오.",
    "이불은 증거로 채택되지 않습니다.",
    "협회 커피는 무료가 아닙니다.",
  ];
  function bindInspector(btn, dialog) {
    let clicks = [];
    btn.addEventListener("click", () => {
      const now = Date.now();
      clicks = clicks.filter((t) => now - t < 2500).concat(now);
      if (clicks.length >= 4) { clicks = []; say(btn, dialog, "저도 퇴근하고 싶습니다.", "sigh"); sfx("sigh"); return; }
      say(btn, dialog, hiddenLines[Math.floor(Math.random() * hiddenLines.length)], "surprised");
    });
  }

  // ---------- 오프닝 ----------
  const scenes = [
    { text: "", svg: "" },
    { text: "오늘도 수많은 약속이 체결되고 있다.", svg: sceneBuilding() },
    { text: "그러나 모든 약속이 지켜질 필요는 없다.", svg: scenePapers() },
    { text: "정당한 파토를 위한 유일한 심사기관.", svg: sceneStamp() },
    { text: "약속 파괴자 협회", svg: sceneTitle() },
  ];
  function rect(x, y, w, h, c) { return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`; }
  function wrap(inner) { return `<svg viewBox="0 0 160 90" shape-rendering="crispEdges">${inner}</svg>`; }
  function sceneBuilding() {
    let s = rect(0, 0, 160, 90, "#1a1f26") + rect(0, 78, 160, 12, "#111");
    s += rect(40, 20, 80, 60, "#4b4840") + rect(36, 16, 88, 6, "#2a2620") + rect(56, 24, 48, 8, "#a8322a");
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) s += rect(46 + i * 18, 38 + j * 16, 10, 8, (i + j) % 3 === 0 ? "#d8c27a" : "#2f3b3a");
    for (let i = 0; i < 40; i++) s += rect((i * 37) % 160, (i * 23) % 80, 1, 4, "#5b6b7a");
    return wrap(s);
  }
  function scenePapers() {
    let s = rect(0, 0, 160, 90, "#3a2c1f");
    for (let i = 0; i < 9; i++) s += rect(40 + (i % 3) * 2, 70 - i * 6, 60, 6, i % 2 ? "#d8cba8" : "#e6dbc1") + rect(40 + (i % 3) * 2, 75 - i * 6, 60, 1, "#9a8c68");
    s += rect(108, 50, 24, 24, "#e6dbc1") + rect(112, 56, 16, 1, "#555") + rect(112, 60, 12, 1, "#555");
    return wrap(s);
  }
  function sceneStamp() {
    let s = rect(0, 0, 160, 90, "#3a2c1f") + rect(40, 14, 80, 66, "#e6dbc1");
    for (let i = 0; i < 6; i++) s += rect(48, 22 + i * 7, 50 - (i % 2) * 14, 2, "#7a7362");
    s += `<g transform="rotate(-12 80 52)">${rect(58, 42, 46, 18, "none")}<rect x="58" y="42" width="46" height="18" fill="none" stroke="#a8322a" stroke-width="3"/>${rect(64, 48, 34, 6, "#a8322a")}</g>`;
    return wrap(s);
  }
  function sceneTitle() {
    let s = rect(0, 0, 160, 90, "#000") + rect(66, 22, 28, 28, "#a8322a") + `<rect x="70" y="26" width="20" height="20" fill="none" stroke="#e6dbc1" stroke-width="2"/>` + rect(76, 32, 8, 8, "#e6dbc1");
    return wrap(s);
  }

  async function runOpening() {
    if (localStorage.getItem("pba-opened") === "1" || state.skip) return;
    const op = $("#opening");
    op.hidden = false;
    let skipped = false;
    const done = () => { skipped = true; op.hidden = true; localStorage.setItem("pba-opened", "1"); };
    $("#openingSkip").onclick = done;
    for (let i = 0; i < scenes.length && !skipped; i++) {
      $("#openingFrame").innerHTML = scenes[i].svg;
      if (i === 0) { sfx("type"); await new Promise((r) => setTimeout(r, 1600)); continue; }
      if (i === 3) { setTimeout(() => sfx("stamp"), 900); }
      await typeText($("#openingText"), scenes[i].text, 22);
      await new Promise((r) => setTimeout(r, 1100));
    }
    if (!skipped) done();
  }

  // ---------- SCREEN 01 ----------
  $("#startBtn").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    sfx("paper");
    try { await openApply(); }
    finally { button.disabled = false; }
  });

  // ---------- SCREEN 02 ----------
  function openApply() {
    const transition = show("apply");
    const form = $("#applyForm");
    form.classList.remove("leaving");
    $("#receiptStamp").classList.remove("hit");
    $("#receiptNo").textContent = "R-" + String(Math.floor(Math.random() * 90000) + 10000);
    void form.offsetWidth;
    say($("#inspectorApply"), $("#applyDialog"),
      state.demo
        ? "신청서를 작성하십시오. 지금은 데모 모드입니다. 바쁘시면 왼쪽 시나리오를 누르십시오."
        : "신청서를 작성하십시오. 빈칸이 있으면 반려합니다.", "tired");
    return transition;
  }

  function defaultDatetime() {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    d.setHours(19, 0, 0, 0);
    return toLocalInput(d);
  }
  function toLocalInput(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function setField(field, ok) { const el = $(`[data-field="${field}"]`); if (el) el.classList.toggle("ok", !!ok); }
  function setErr(field, msg) {
    const el = $(`[data-field="${field}"]`); if (!el) return;
    el.classList.toggle("invalid", !!msg);
    $(".err", el).textContent = msg || "";
  }

  function refreshChecks() {
    const f = state.form;
    setField("appointment_type", f.appointment_type && (f.appointment_type !== "custom" || (f.custom_type || "").trim()));
    setField("datetime", f.datetime);
    setField("origin", f.origin);
    setField("destination", f.destination);
    setField("transport", f.transport);
    setField("penalty", f.penalty !== "" && f.penalty >= 0);
    setField("importance", f.importance);
    setField("partner_state", f.partner_state);
    setField("reason", f.reason.trim().length > 0);
    setField("party_size", f.party_size >= 2 && f.party_size <= 31);
    setField("new_schedule", (f.new_schedule_at || "").trim() || (f.new_schedule_text || "").trim());
    $("#partyHint").textContent = f.party_size >= 3
      ? `${f.party_size}명 약속 · 결과 화면에서 '그룹 취소 제안'을 쓸 수 있습니다.` : "2명 약속입니다.";
    const sp = schedulePhrase(f);
    $("#schedulePreview").textContent = sp
      ? `메시지 예: "혹시 ${sp}에 다시 만나는 건 어떨까요?"`
      : '비워 두면 메시지에 "다른 날로 옮겨도 괜찮을까요?"처럼 날짜 없이 묻습니다.';
    // 남은 시간
    if (f.datetime) {
      const h = (new Date(f.datetime) - new Date()) / 3600000;
      $("#hoursLeft").textContent = h < 0 ? "약속 시간이 이미 지났습니다. 통보 시점 점수는 0점입니다." : `약속까지 약 ${h < 1 ? Math.round(h * 60) + "분" : h.toFixed(1) + "시간"} 남았습니다.`;
    } else $("#hoursLeft").textContent = "";
  }

  function userEdited() { state.scenario = null; }

  $$('input[name="appointment_type"], input[name="transport"], input[name="partner_state"]').forEach((r) =>
    r.addEventListener("change", () => {
      state.form[r.name] = r.value; setErr(r.name, ""); userEdited(); syncSubInputs(); refreshChecks();
      if (r.name === "appointment_type" && r.value === "custom") $("#customType").focus();
    }));

  // 이동 수단별 안내 (어떤 데이터로 계산하는지)
  const TRANSPORT_HINTS = {
    transit: "대중교통 길찾기(ODsay)로 소요 시간·요금을 조회합니다.",
    car: "카카오 길찾기로 소요 시간·거리·통행료를 조회하고, 유류비는 km당 140원으로 추정합니다.",
    taxi: "카카오 길찾기의 예상 택시요금으로 계산합니다.",
    walk: "API 없이 좌표 거리로 계산합니다 (직선×1.25, 시속 4.5km, 0원).",
    kickboard: "API 없이 좌표 거리로 계산합니다 (시속 15km, 기본 1,000원 + 분당 150원 가정).",
    plane: "편도 소요 시간·요금을 직접 적거나, 비워 두면 거리로 추정합니다.",
    ship: "편도 소요 시간·요금을 직접 적거나, 비워 두면 거리로 추정합니다.",
  };
  function syncSubInputs() {
    const f = state.form;
    $("#customTypeBox").hidden = f.appointment_type !== "custom";
    const manual = f.transport === "plane" || f.transport === "ship";
    $("#manualBox").hidden = !manual;
    $("#transportHint").textContent = TRANSPORT_HINTS[f.transport] || "";
  }
  $("#customType").addEventListener("input", (e) => { state.form.custom_type = e.target.value; setErr("appointment_type", ""); userEdited(); refreshChecks(); });
  $("#manualMinutes").addEventListener("input", (e) => { state.form.manual_minutes = e.target.value; setErr("transport", ""); userEdited(); });
  $("#manualFare").addEventListener("input", (e) => { state.form.manual_fare = e.target.value; setErr("transport", ""); userEdited(); });
  $("#datetime").addEventListener("change", (e) => { state.form.datetime = e.target.value; setErr("datetime", ""); userEdited(); refreshChecks(); });
  $("#penalty").addEventListener("input", (e) => {
    const v = e.target.value === "" ? "" : Number(e.target.value);
    state.form.penalty = v; setErr("penalty", ""); userEdited(); refreshChecks();
    if (v >= 1000000) { sfx("warn"); setErr("penalty", "⚠ 재정적 손실에 대한 특별 경고: 이 금액은 협회도 감당하지 않습니다."); }
  });
  $$("#stars button").forEach((b) => b.addEventListener("click", () => {
    state.form.importance = Number(b.dataset.v); setErr("importance", ""); userEdited(); paintStars(); refreshChecks();
  }));
  function paintStars() {
    $$("#stars button").forEach((b) => {
      const on = state.form.importance && Number(b.dataset.v) <= state.form.importance;
      b.classList.toggle("on", !!on);
      b.setAttribute("aria-checked", String(Number(b.dataset.v) === state.form.importance));
    });
  }
  const LAZY_ONLY = /^\s*(그냥\s*)?귀찮(음|아|다|아요|네|습니다)?[\s.!~ㅋㅎㅠ]*$/;
  // 참석 인원
  function setParty(v) {
    v = Math.max(2, Math.min(31, Number(v) || 2));
    state.form.party_size = v; $("#partySize").value = v; setErr("party_size", ""); userEdited(); refreshChecks();
  }
  $("#partySize").addEventListener("change", (e) => setParty(e.target.value));
  $("#partyMinus").addEventListener("click", () => setParty(state.form.party_size - 1));
  $("#partyPlus").addEventListener("click", () => setParty(state.form.party_size + 1));

  // 새로운 일정 제안 (선택)
  const WD = "일월화수목금토";
  function schedulePhrase(f) {
    const t = (f.new_schedule_text || "").replace(/\s+/g, " ").trim().replace(/(에|에는)$/, "").trim();
    if (t) return t;
    if (!f.new_schedule_at) return "";
    const d = new Date(f.new_schedule_at);
    if (isNaN(d)) return "";
    const h = d.getHours(), m = d.getMinutes();
    return `${d.getMonth() + 1}월 ${d.getDate()}일(${WD[d.getDay()]}) ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시${m ? ` ${m}분` : ""}`;
  }
  $("#newScheduleAt").addEventListener("change", (e) => { state.form.new_schedule_at = e.target.value; setErr("new_schedule", ""); refreshChecks(); });
  $("#newScheduleText").addEventListener("input", (e) => { state.form.new_schedule_text = e.target.value; refreshChecks(); });
  $("#clearScheduleAt").addEventListener("click", () => { $("#newScheduleAt").value = ""; state.form.new_schedule_at = ""; refreshChecks(); });

  $("#reason").addEventListener("input", (e) => {
    state.form.reason = e.target.value; $("#reasonCount").textContent = e.target.value.length;
    setErr("reason", ""); userEdited(); refreshChecks();
  });
  $("#reason").addEventListener("blur", (e) => {
    if (LAZY_ONLY.test(e.target.value)) { sfx("sigh"); say($("#inspectorApply"), $("#applyDialog"), "……하아.", "sigh"); }
  });

  // 장소 검색
  function bindPlace(kind) {
    const input = $(`#${kind}Input`);
    const list = $(`#${kind}Results`);
    let timer, active = -1, items = [];
    const render = () => {
      list.innerHTML = items.length
        ? items.map((p, i) => `<li role="option" data-i="${i}" class="${i === active ? "active" : ""}"><span class="kind-tag ${p.kind === "주소" ? "addr" : ""}">${esc(p.kind || "장소")}</span>${esc(p.name)}<small>${esc(p.address)} · ${esc(p.source)}</small></li>`).join("")
        : `<li class="empty">검색 결과가 없습니다. 다른 이름으로 다시 검색해 주세요.</li>`;
    };
    const pick = (p) => {
      state.form[kind] = p; input.value = p.name; list.innerHTML = ""; items = [];
      $(`#${kind}Picked`).textContent = `✔ ${p.name} (${p.y.toFixed(4)}, ${p.x.toFixed(4)})`;
      setErr(kind, ""); userEdited(); refreshChecks();
    };
    input.addEventListener("input", () => {
      state.form[kind] = null; $(`#${kind}Picked`).textContent = ""; refreshChecks();
      clearTimeout(timer);
      const q = input.value.trim();
      if (!q) { list.innerHTML = ""; return; }
      timer = setTimeout(async () => {
        try {
          const data = await api(`/api/places?q=${encodeURIComponent(q)}&demo=${state.demo}`);
          items = data.places || []; active = -1; render();
        } catch (e) { items = []; list.innerHTML = `<li class="empty">장소 검색에 실패했습니다. 잠시 후 다시 시도해 주세요.</li>`; }
      }, 250);
    });
    input.addEventListener("keydown", (e) => {
      if (!items.length) return;
      if (e.key === "ArrowDown") { active = Math.min(items.length - 1, active + 1); render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); render(); e.preventDefault(); }
      else if (e.key === "Enter") { e.preventDefault(); pick(items[Math.max(0, active)]); }
      else if (e.key === "Escape") { list.innerHTML = ""; }
    });
    list.addEventListener("mousedown", (e) => {
      const li = e.target.closest("li[data-i]"); if (!li) return;
      e.preventDefault(); sfx("click"); pick(items[Number(li.dataset.i)]);
    });
    input.addEventListener("blur", () => setTimeout(() => { list.innerHTML = ""; }, 150));
    return { setValue: (p) => { state.form[kind] = p; input.value = p ? p.name : ""; $(`#${kind}Picked`).textContent = p ? `✔ ${p.name} (${p.y.toFixed(4)}, ${p.x.toFixed(4)})` : ""; } };
  }
  const placeCtl = { origin: bindPlace("origin"), destination: bindPlace("destination") };

  function fillForm(f) {
    f = { custom_type: "", manual_minutes: "", manual_fare: "", party_size: 2, new_schedule_at: "", new_schedule_text: "", ...f };
    Object.assign(state.form, f);
    $("#customType").value = f.custom_type;
    $("#manualMinutes").value = f.manual_minutes;
    $("#manualFare").value = f.manual_fare;
    $("#partySize").value = f.party_size;
    $("#newScheduleAt").value = f.new_schedule_at;
    $("#newScheduleText").value = f.new_schedule_text;
    syncSubInputs();
    ["appointment_type", "transport", "partner_state"].forEach((n) => {
      $$(`input[name="${n}"]`).forEach((r) => { r.checked = r.value === f[n]; });
    });
    $("#datetime").value = f.datetime;
    $("#penalty").value = f.penalty;
    $("#reason").value = f.reason;
    $("#reasonCount").textContent = f.reason.length;
    placeCtl.origin.setValue(f.origin);
    placeCtl.destination.setValue(f.destination);
    paintStars();
    $$(".field").forEach((el) => setErr(el.dataset.field, ""));
    refreshChecks();
  }

  function renderScenarios() {
    const box = $("#scenarioButtons");
    box.innerHTML = "";
    (state.config?.scenarios || []).forEach((sc) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn"; b.textContent = sc.title;
      b.addEventListener("click", () => {
        if (!state.demo) { $("#demoToggle").checked = true; setDemo(true); }
        fillForm(sc.form);
        state.scenario = sc.key;
        sfx("paper");
        say($("#inspectorApply"), $("#applyDialog"), "예시 서류를 채웠습니다. 제출하십시오.", "neutral");
      });
      box.appendChild(b);
    });
  }

  function setDemo(on) {
    state.demo = on;
    $("#demoBadge").hidden = !on;
    // 데모와 실제 모드의 장소 출처가 다르므로 선택한 장소를 초기화하지는 않는다.
  }
  $("#demoToggle").addEventListener("change", (e) => { setDemo(e.target.checked); userEdited(); });

  function clientValidate() {
    const f = state.form, errs = {};
    if (!f.appointment_type) errs.appointment_type = "약속 유형을 선택해 주세요.";
    else if (f.appointment_type === "custom" && !(f.custom_type || "").trim()) errs.appointment_type = "약속 유형을 직접 적어 주세요. (20자 이내)";
    if ((f.transport === "plane" || f.transport === "ship") && f.manual_fare !== "" && f.manual_minutes === "")
      errs.transport = "요금을 적었다면 편도 소요 시간도 함께 적어 주세요.";
    if (!f.datetime) errs.datetime = "약속 일시를 선택해 주세요.";
    if (!f.origin) errs.origin = "출발지를 검색해서 목록에서 선택해 주세요.";
    if (!f.destination) errs.destination = "목적지를 검색해서 목록에서 선택해 주세요.";
    if (f.penalty === "" || !(f.penalty >= 0)) errs.penalty = "위약금은 0원 이상 숫자로 입력해 주세요. 없으면 0입니다.";
    if (!f.importance) errs.importance = "중요도를 1~5 중에서 골라 주세요.";
    if (!f.partner_state) errs.partner_state = "상대방 준비 상황을 선택해 주세요.";
    if (!f.reason.trim()) errs.reason = "취소 희망 사유를 입력해 주세요.";
    else if (f.reason.length > 500) errs.reason = "500자 이내로 입력해 주세요.";
    return errs;
  }

  function showErrors(errs) {
    Object.entries(errs).forEach(([k, v]) => setErr(k, v));
    const first = Object.keys(errs)[0];
    const el = first && $(`[data-field="${first}"]`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    shake($("#applyForm"));
    sfx("warn");
    say($("#inspectorApply"), $("#applyDialog"), `빈칸이 ${Object.keys(errs).length}개 있습니다. 반려합니다.`, "stern");
  }

  $("#applyForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $$(".field").forEach((el) => setErr(el.dataset.field, ""));
    const errs = clientValidate();
    if (Object.keys(errs).length) return showErrors(errs);
    $("#submitBtn").disabled = true;
    const stamp = $("#receiptStamp");
    stamp.classList.remove("hit"); void stamp.offsetWidth; stamp.classList.add("hit");
    sfx("stamp"); shake($("#applyForm"));
    if (window.FX) setTimeout(() => {
      const r = stamp.getBoundingClientRect();
      window.FX.shockwave(r.left + r.width / 2, r.top + r.height / 2, window.FX.config.colors.deny);
      window.FX.sparks(r.left + r.width / 2, r.top + r.height / 2, window.FX.config.colors.deny, 26);
      window.FX.shake($("#applyForm"), .6);
    }, 200 * speed());
    await wait(700);
    $("#applyForm").classList.add("leaving"); sfx("paper");
    await wait(550);
    $("#submitBtn").disabled = false;
    runJudge();
  });

  // ---------- SCREEN 03 ----------
  const STAGES = ["심사 신청서 접수", "기상 및 대기질 조사", "교통 부담 분석", "개인 사정 검토", "종합 심사 진행", "최종 판정 완료"];
  const STAGE_LINES = [
    "서류를 확인하겠습니다.",
    "하늘에 문의 중입니다.",
    "지도를 펼치고 있습니다.",
    "사유를 읽고 있습니다. 천천히.",
    "기준표를 대조합니다.",
    "도장을 찾고 있습니다.",
  ];

  function payload() {
    const f = state.form;
    const manual = f.transport === "plane" || f.transport === "ship";
    return {
      ...f, penalty: Number(f.penalty) || 0, demo: state.demo, scenario: state.scenario, tone: "polite",
      manual_minutes: manual ? f.manual_minutes : "", manual_fare: manual ? f.manual_fare : "",
    };
  }

  function logLine(text) {
    const log = $("#typelog");
    log.textContent += text + "\n";
    log.scrollTop = log.scrollHeight;
    sfx("tick");
  }

  async function runJudge() {
    const run = ++state.runId;
    show("process");
    $("#processError").hidden = true;
    $("#typelog").textContent = "";
    const list = $("#stages");
    list.innerHTML = "";
    const insp = $("#inspectorProcess"), dlg = $("#processDialog");
    window.Inspector.render(insp, "tired");
    $("#processScene").classList.remove("phase2");   // 로딩 장면 1: 지옥불 시계
    if (window.FX) { window.FX.flash(window.FX.config.colors.deny, .35); setTimeout(() => window.FX.spotlight($(".process-paper"), 1600), 120); }

    const req = api("/api/judge", { method: "POST", body: JSON.stringify(payload()) });
    let result = null, error = null;
    req.then((r) => { result = r; }, (e) => { error = e; });

    const addStage = (i) => {
      const li = document.createElement("li");
      li.className = "active";
      li.innerHTML = `<span>${STAGES[i]}</span><span class="st">처리 중…</span>`;
      list.appendChild(li); sfx("paper");
      return li;
    };
    const finish = (li, status) => {
      li.className = "done";
      const label = status === "missing" ? "미조회" : status === "skipped" ? "생략" : "검토 완료";
      const cls = status === "missing" ? "miss" : status === "skipped" ? "skip" : "";
      li.querySelector(".st").outerHTML = `<span class="mini-stamp ${cls}">${label}</span>`;
      sfx("stamp");
      if (window.FX) {
        const r = li.querySelector(".mini-stamp").getBoundingClientRect();
        const c = window.FX.config.colors;
        window.FX.sparks(r.left + r.width / 2, r.top + r.height / 2, status === "missing" ? "#ffa53a" : status === "skipped" ? c.emergency : c.approve, 12);
      }
    };

    // 1단계
    const f = state.form;
    let li = addStage(0);
    say(insp, dlg, STAGE_LINES[0]);
    logLine(`> 접수번호 ${$("#receiptNo").textContent} · ${state.demo ? "데모 모드" : "실제 조회 모드"}`);
    logLine(`> 출발 ${f.origin.name} → 도착 ${f.destination.name}`);
    if (f.origin.x === f.destination.x && f.origin.y === f.destination.y) {
      await wait(500);
      say(insp, dlg, "이동 거리 0m. 해명하십시오.", "stern");
      logLine("> 경고: 출발지와 목적지가 같습니다.");
    }
    if (LAZY_ONLY.test(f.reason)) { sfx("sigh"); window.Inspector.render(insp, "sigh"); logLine("> 심사관이 깊은 한숨을 쉬었습니다."); }
    await wait(900);
    if (run !== state.runId) return;
    finish(li, "done");

    // 2단계: 응답이 올 때까지 대기 (실제 처리 상태와 연동)
    li = addStage(1);
    say(insp, dlg, STAGE_LINES[1], "tired");
    logLine(state.demo ? "> 데모 기상 자료를 꺼내는 중..." : "> Open-Meteo 에 날씨·대기질 문의 중...");
    const t0 = Date.now();
    while (!result && !error) {
      await new Promise((r) => setTimeout(r, 120));
      if (run !== state.runId) return;
      if (Date.now() - t0 > 6000 && !li.dataset.slow) { li.dataset.slow = 1; logLine("> 응답이 늦습니다. 담당자가 전화를 돌리고 있습니다..."); }
    }
    await wait(Math.max(0, 900 - (Date.now() - t0)));
    if (error) return processFailed(error, li);

    const r = result;
    const st = Object.fromEntries(r.stages.map((s) => [s.key, s]));
    const w = r.environment.weather, a = r.environment.air, t = r.environment.traffic;
    const tag = r.demo ? " [데모]" : "";
    if (w) logLine(`> 강수 ${fmt(w.precipitation, "mm")} / 확률 ${fmt(w.precipitation_probability, "%", 0)} / 체감 ${fmt(w.apparent_temperature, "℃")} / 풍속 ${fmt(w.wind_speed, "m/s")}${tag}`);
    else logLine("> 날씨: 미조회");
    if (a) logLine(`> PM10 ${fmt(a.pm10, "", 0)} / PM2.5 ${fmt(a.pm2_5, "", 0)}${tag}`);
    else logLine("> 대기질: 미조회");
    finish(li, st.weather.status);

    li = addStage(2);
    say(insp, dlg, STAGE_LINES[2]);
    await wait(800);
    if (t) logLine(`> ${t.mode} 편도 ${t.one_way_minutes}분 · ${won(t.one_way_fare)} · ${fmt(t.distance_km, "km")} → 왕복 환산${tag}`);
    else logLine("> 교통: 미조회 (배점 제외 후 환산 예정)");
    finish(li, st.traffic.status);

    li = addStage(3);
    // 로딩 장면 2: 판사봉 클로즈업으로 전환
    $("#processScene").classList.add("phase2");
    if (window.FX) { window.FX.flash("#ffb46a", .35); window.FX.shake($("#processScene"), .5); }
    window.Inspector.render(insp, "neutral");
    say(insp, dlg, STAGE_LINES[3]);
    await wait(1000);
    const p = r.personal;
    logLine(`> 사유 요약: "${p.summary}"`);
    logLine(`> 분류(${p.source}): 심각성 ${p.severity} / 불가피성 ${p.inevitability} / 필요성 ${p.necessity}`);
    logLine(r.emergency.is_emergency ? "> 긴급 승인 대상으로 분류됨. 일반 채점을 생략합니다." : "> 긴급 승인 대상 아님");
    finish(li, "done");

    li = addStage(4);
    say(insp, dlg, r.emergency.is_emergency ? "일반 심사는 생략합니다." : STAGE_LINES[4], r.emergency.is_emergency ? "soft" : "tired");
    await wait(900);
    logLine(r.emergency.is_emergency ? "> 종합 채점 생략" : `> 기준표 적용 완료${r.scores.rescaled ? " (미조회 항목 제외 후 100점 환산)" : ""}`);
    finish(li, st.total.status);

    li = addStage(5);
    say(insp, dlg, STAGE_LINES[5]);
    await wait(900);
    logLine("> 결정서 봉인 완료");
    finish(li, "done");
    await wait(700);
    if (run !== state.runId) return;

    state.result = r;
    openEnvelope();
  }

  function processFailed(err, li) {
    li.querySelector(".st").textContent = "실패";
    sfx("warn");
    let msg = err.message || "심사에 실패했습니다.";
    if (err.data && err.data.errors) {
      msg = "신청서에 오류가 있습니다: " + Object.values(err.data.errors).join(" ");
    } else if (err.status === undefined || err.message === "Failed to fetch") {
      msg = "서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인하고 다시 시도해 주세요.";
    }
    $("#processErrorText").textContent = msg;
    $("#processError").hidden = false;
    say($("#inspectorProcess"), $("#processDialog"), "처리 중 문제가 생겼습니다. 입력하신 내용은 그대로 있습니다.", "surprised");
    if (err.data && err.data.errors) $("#processError").dataset.errors = JSON.stringify(err.data.errors);
    else delete $("#processError").dataset.errors;
  }
  $("#retryBtn").addEventListener("click", () => runJudge());
  $("#backToFormBtn").addEventListener("click", () => {
    openApply();
    const errs = $("#processError").dataset.errors;
    if (errs) Object.entries(JSON.parse(errs)).forEach(([k, v]) => setErr(k, v));
  });

  // ---------- SCREEN 04 ----------
  // 연출 순서: 미끄러져 도착 → 직인 → 문구 → (클릭) 봉인 해제 → 덮개 개방 → 결정서 상승 → 확대 전환
  // ---------- SCREEN 04: 판결 선고 (지옥불 판사봉) ----------
  // 레터박스·조명 → 불길에 휘감긴 판사봉 3연타(화염 폭발·불길 고리·불탄 자국) → 세 번째에 유리 깨짐 → 결과.
  // 긴급 승인은 불 없이 청록 조명에 한 번 조용히. 연출이 실패해도 결과 화면은 반드시 연다.
  async function openEnvelope() {
    show("envelope");
    const r = state.result;
    const caption = $("#envelopeText");
    caption.textContent = r.grade.grade === "긴급 승인" ? "제04호 심사관이 결과를 전달합니다" : "제04호 심사관이 판결을 선고합니다";
    // 결과 화면은 세 번째 타격의 붉은 유리가 깨지는 순간 '딱 한 번' 열린다 (긴급 승인은 유리 없이 조용히)
    let opened = false;
    const reveal = () => { if (opened) return; opened = true; showResult(r, "fade"); };
    try {
      if (window.FX) await window.FX.court({ stage: $("#courtStage"), gavel: $("#gavel"), block: $("#soundBlock"), caption, scorch: $("#scorch"), rings: $("#fireRings") }, r.grade.grade, reveal);
      else await wait(1200);
    } catch (e) { /* 연출 실패 시에도 결과로 진행 */ }
    reveal();
  }

  // ---------- SCREEN 05 ----------
  const STAMP = {
    S: ["즉시 승인", "special"], A: ["승인", "approve"], B: ["조건부 승인", "cond"],
    C: ["반려", ""], F: ["반려", ""], "긴급 승인": ["긴급 승인", "emergency"],
  };

  function renderWarnings(r) {
    const box = $("#warnings");
    const list = r.warnings.map((w) => `<p class="warn ${w.startsWith("데모 모드") ? "demo" : ""}">${esc(w)}</p>`);
    if (Number(r.request.penalty) >= 1000000) list.push(`<p class="warn danger">⚠ 재정적 손실에 대한 특별 경고: 위약금 ${won(r.request.penalty)}. 심사와 별개로 지갑을 먼저 확인하십시오.</p>`);
    box.innerHTML = list.join("");
  }

  function catHtml(cat) {
    const na = cat.available_max === 0;
    const items = cat.items.map((it) => `
      <li><span>${esc(it.label)}</span>
        ${it.available ? `<span class="pts">${it.points} / ${it.max}</span>` : `<span class="na">미조회</span>`}
        <span class="basis">${esc(it.basis)}</span></li>`).join("");
    const pct = na ? 0 : (cat.points / cat.max) * 100;
    return `<details class="cat" data-key="${cat.key}">
      <summary><span>${esc(cat.label)}</span>
        <span class="cat-score">${na ? "미조회" : `<b class="cnt" data-to="${cat.points}">0</b>`}<small> / ${cat.max}</small></span>
        <span class="bar ${na ? "na" : ""}"><i style="--w:${pct}%"></i></span></summary>
      <ul class="items">${items}</ul>
      ${cat.key === "personal" ? `<p class="personal-note">${esc(state.result.personal.rationale)} (${esc(state.result.personal.source)})</p>` : ""}
    </details>`;
  }

  function countUp(el, to, ms = 900) {
    return new Promise((res) => {
      if (state.skip || to === 0) { el.textContent = to; return res(); }
      const start = performance.now();
      let lastTick = 0;
      const step = (now) => {
        const k = Math.min(1, (now - start) / ms);
        const v = Math.round(to * (1 - Math.pow(1 - k, 3)));
        el.textContent = v;
        if (now - lastTick > 60) { sfx("tick"); lastTick = now; }
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  }

  function sparkles(target) {
    const r = target.getBoundingClientRect();
    for (let i = 0; i < 18; i++) {
      const s = document.createElement("span");
      s.className = "sparkle";
      s.style.left = `${r.left + r.width / 2 + window.scrollX}px`;
      s.style.top = `${r.top + r.height / 2 + window.scrollY}px`;
      s.style.position = "absolute";
      s.style.setProperty("--dx", `${(Math.random() - 0.5) * 220}px`);
      s.style.setProperty("--dy", `${(Math.random() - 0.5) * 220}px`);
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 900);
    }
  }

  async function showResult(r, kind) {
    const run = state.runId;
    cancelAutoScroll();
    show("result", kind || "zoom");   // 붉은 유리 깨짐은 판사봉 세 번째 타격에서 이미 일어났다
    const emergency = r.emergency.is_emergency;
    const g = r.grade.grade;
    const gk = emergency ? "E" : g;
    const paper = $("#resultPaper");
    paper.className = `paper result-paper grade-${gk}`;
    $("#resultTitle").textContent = emergency ? "긴급 승인 통지" : "최종 심사 결과";
    $("#resultTitle").dataset.text = $("#resultTitle").textContent;
    $("#followup").hidden = true;
    $("#aftercare").hidden = true;
    $("#endRow").hidden = true;
    $("#recoMemo").hidden = true;
    $("#verdict").innerHTML = "";
    $("#gradeLetter").textContent = "?"; $("#gradeLetter").classList.remove("reveal");
    $("#totalScore").textContent = "0";
    const stamp = $("#bigStamp");
    stamp.className = "big-stamp"; stamp.textContent = "";
    $("#resultDialog").textContent = "";
    window.Inspector.render($("#inspectorResult"), emergency ? "soft" : "tired");
    renderWarnings(r);
    renderEnv(r);

    const board = $("#scoreBoard");
    if (emergency) {
      board.innerHTML = `<div class="warn" style="border-style:solid">일반 점수 심사를 생략했습니다.<br>${esc(r.emergency.reason || "")}</div>`;
      $("#totalRow").style.display = "none";
      await wait(600);
    } else {
      $("#totalRow").style.display = "";
      board.innerHTML = r.scores.categories.map(catHtml).join("");
      // 1. 항목별 점수 순차 공개
      for (const el of $$(".cat", board)) {
        if (run !== state.runId) return;
        el.classList.add("show"); sfx("beep");
        const bar = $(".bar i", el); if (bar) bar.style.width = bar.style.getPropertyValue("--w");
        const cnt = $(".cnt", el); if (cnt) await countUp(cnt, Number(cnt.dataset.to), 450);
        await wait(250);
      }
      // 2. 종합 점수 카운트업
      await wait(300);
      await countUp($("#totalScore"), r.grade.score, 1400);
    }

    // 3. 긴장감 있는 대기 (카운트다운 + 심장박동) → 등급 등장
    // 판정 영역이 화면 가운데 오도록 먼저 스크롤한다 (도장이 화면 밖에서 찍히지 않게)
    $("#totalRow").style.display = "";
    $(".total-box").style.display = emergency ? "none" : "";
    $("#gradeBox").scrollIntoView({ block: "center", behavior: state.skip ? "auto" : "smooth" });
    await wait(400);
    if (window.FX && run === state.runId) {
      const c = window.FX.config.colors;
      const tense = emergency ? c.emergency : ["C", "F"].includes(g) ? c.deny : c.approve;
      if (!emergency) await window.FX.suspense(tense); // 긴급 승인은 긴장 연출 생략
      window.FX.spotlight($("#gradeBox"), 2200);
    }
    const gl = $("#gradeLetter");
    gl.textContent = emergency ? "긴급 승인" : g;
    if (emergency) $("#totalRow").style.display = "";
    if (emergency) { $(".total-box").style.display = "none"; } else { $(".total-box").style.display = ""; }
    gl.classList.add("reveal");
    sfx("grade", gk);
    if (window.FX) {
      if (!emergency) window.FX.flash(["C", "F"].includes(g) ? window.FX.config.colors.deny : "#ffffff", .5);
      if (["S", "A", "B"].includes(g)) window.FX.rays(gl, g === "S" ? window.FX.config.colors.gold : window.FX.config.colors.approve, 2400);
    } else if (g === "S") sparkles(gl);

    // 4. 짧은 정적
    await wait(emergency ? 500 : 900);

    // 5. 도장 타격 (긴급 승인은 차분하게)
    const [label, cls] = STAMP[g];
    stamp.textContent = label;
    stamp.dataset.grade = g;
    if (window.FX) {
      stamp.className = `big-stamp ${cls} landed`;
      const kind = emergency ? "emergency" : ["C", "F"].includes(g) ? "deny" : g === "S" ? "special" : "approve";
      await window.FX.slam(stamp, kind, label);
    } else {
    stamp.className = `big-stamp ${cls}`;
    void stamp.offsetWidth;
    stamp.classList.add("hit");
    }
    if (!window.FX && !emergency) {
      setTimeout(() => { sfx(g === "F" ? "stampHeavy" : "stamp"); shake(paper); }, 230 * speed());
      if (g === "F") setTimeout(() => {
        const fl = document.createElement("div"); fl.className = "warn-flash"; document.body.appendChild(fl);
        setTimeout(() => fl.remove(), 400);
      }, 260 * speed());
    } else if (!window.FX) {
      setTimeout(() => sfx("seal"), 200 * speed());
    }
    await wait(700);
    $("#verdict").innerHTML = `<span class="verdict-main">${esc(r.grade.verdict)}</span><small>${esc(r.grade.phrase)}${r.grade.rescaled ? " · 제한된 정보에 따른 환산 결과" : ""}</small>`;
    if (window.FX) window.FX.popLetters($("#verdict .verdict-main"), { stagger: 60 });
    setTimeout(() => stamp.classList.add("fade"), 1600 * speed());

    // 6. 심사관 종합 의견
    await wait(500);
    const face = window.Inspector.faceForGrade(g);
    await say($("#inspectorResult"), $("#resultDialog"), `${r.comment.inspector_line}\n\n${r.comment.text}`, face);

    // 7. 권고 사항 및 후속 조치
    $("#recoText").textContent = r.comment.recommendation;
    $("#recoMemo").hidden = false; sfx("paper");
    if (run !== state.runId) return;
    openFollowup(r);
  }

  function renderEnv(r) {
    const w = r.environment.weather, a = r.environment.air, t = r.environment.traffic;
    const src = (o) => (o ? `<p class="src">출처: ${esc(o.source)} · ${esc(o.kind || "")} · 기준 시각 ${esc(o.base_time || "-")} · 조회 ${esc(o.fetched_at || "-")}</p>` : `<p class="src">미조회</p>`);
    $("#envDetail").innerHTML = `
      <h4>기상 (약속 장소: ${esc(r.request.destination.name)})</h4>
      <table class="env-table">
        <tr><td>강수량</td><td>${fmt(w?.precipitation, "mm/h")}</td></tr>
        <tr><td>강수확률</td><td>${fmt(w?.precipitation_probability, "%", 0)}</td></tr>
        <tr><td>체감온도</td><td>${fmt(w?.apparent_temperature, "℃")}</td></tr>
        <tr><td>풍속</td><td>${fmt(w?.wind_speed, "m/s")}</td></tr>
      </table>${src(w)}
      <h4>대기질</h4>
      <table class="env-table">
        <tr><td>미세먼지 PM10</td><td>${fmt(a?.pm10, "㎍/㎥", 0)}</td></tr>
        <tr><td>초미세먼지 PM2.5</td><td>${fmt(a?.pm2_5, "㎍/㎥", 0)}</td></tr>
      </table>${src(a)}
      <h4>교통 (${esc(r.request.transport_label)})</h4>
      <table class="env-table">
        <tr><td>이동 거리 (참고)</td><td>${fmt(t?.distance_km, "km")}</td></tr>
        <tr><td>편도 소요 시간</td><td>${fmt(t?.one_way_minutes, "분", 0)}</td></tr>
        <tr><td>편도 교통비</td><td>${t ? won(t.one_way_fare) : "미조회"}</td></tr>
        <tr><td>왕복 (편도×2 추정)</td><td>${t ? `${t.round_trip_minutes}분 · ${won(t.round_trip_fare)}` : "미조회"}</td></tr>
      </table>${src(t)}${t?.note ? `<p class="src">${esc(t.note)}</p>` : ""}`;
  }

  // ---------- SCREEN 06 ----------
  function openFollowup(r) {
    const fu = $("#followup");
    fu.hidden = false;
    const emergency = r.emergency.is_emergency;
    // 긴급 승인은 사유를 기본 비공개, 그 외는 공개 (저장 전 변경 가능)
    $("#showReason").checked = !emergency;
    $("#humorTone").hidden = emergency;
    $$('input[name="tone"]').forEach((x) => { x.checked = x.value === r.message.tone; });
    renderCertificate();
    renderMessage();
    $("#endRow").hidden = false;
    if (window.Records) window.Records.onResult(r);
    $("#saveStatus").textContent = "";
    $("#msgStatus").textContent = "";
    fitCertPreview();
    scheduleAutoScroll(state.runId);
  }
  // 결정서 미리보기: 칸이 좁으면(모바일) 결정서를 칸 너비에 맞춰 축소해 보여 준다 (원본·PNG 크기는 그대로)
  function fitCertPreview() {
    const sc = $(".cert-scroll"), cert = $("#certificate");
    if (!sc || !cert || $("#followup").hidden) return;
    const cs = getComputedStyle(sc);
    const avail = sc.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const z = Math.max(.5, Math.min(1, avail / 540));
    sc.style.setProperty("--pz", z.toFixed(3));
  }
  addEventListener("resize", fitCertPreview);

  // ---------- 발급 화면으로 자동 스크롤 (판정 1회당 한 번) ----------
  /* 심사관 의견·권고 사항까지 모두 나온 뒤 약 3초 후, '결정서 발급 및 후속 조치'로 한 번만 부드럽게 내려간다.
     그 사이 사용자가 스크롤하거나 점수 근거·조사 자료를 조작하면 예약을 취소한다. */
  const AUTO_SCROLL_DELAY = 3000;
  let autoScroll = null; // { timer, off }
  function cancelAutoScroll() {
    if (!autoScroll) return;
    clearTimeout(autoScroll.timer);
    autoScroll.off();
    autoScroll = null;
  }
  function scheduleAutoScroll(run) {
    cancelAutoScroll();
    const startY = window.scrollY;
    const cancel = () => cancelAutoScroll();
    const onKey = (e) => { if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " ", "Spacebar"].includes(e.key)) cancel(); };
    const onScroll = () => { if (window.scrollY !== startY) cancel(); };       // 스크롤바 드래그 등
    const onInteract = (e) => { if (e.target.closest("#scoreBoard, #envPanel, .result-side details, #followup")) cancel(); };
    const opts = { passive: true, capture: true };
    addEventListener("wheel", cancel, opts);
    addEventListener("touchmove", cancel, opts);
    addEventListener("keydown", onKey, true);
    addEventListener("scroll", onScroll, opts);
    addEventListener("pointerdown", onInteract, true);
    addEventListener("click", onInteract, true);
    addEventListener("toggle", onInteract, true);
    const off = () => {
      removeEventListener("wheel", cancel, opts);
      removeEventListener("touchmove", cancel, opts);
      removeEventListener("keydown", onKey, true);
      removeEventListener("scroll", onScroll, opts);
      removeEventListener("pointerdown", onInteract, true);
      removeEventListener("click", onInteract, true);
      removeEventListener("toggle", onInteract, true);
    };
    const timer = setTimeout(() => {
      autoScroll = null; off();
      if (run !== state.runId || $("#screen-result").hidden || (window.Modal && window.Modal.isOpen)) return;
      scrollToIssuance();
    }, AUTO_SCROLL_DELAY);
    autoScroll = { timer, off };
  }
  function scrollToIssuance() {
    const fu = $("#followup");
    const top = fu.getBoundingClientRect().top + window.scrollY - topOffset();
    window.scrollTo({ top: Math.max(0, top), behavior: state.skip || (window.FX && window.FX.reduced()) ? "auto" : "smooth" });
  }
  function topOffset() {
    const bar = $(".topbar");
    return bar && getComputedStyle(bar).position.match(/sticky|fixed/) ? bar.getBoundingClientRect().height + 8 : 8;
  }
  // '심사 결과로 돌아가기': 결과 영역 맨 위로 스크롤만 한다 (판정 연출·자동 스크롤은 다시 실행하지 않음)
  $("#backToResultBtn").addEventListener("click", () => {
    cancelAutoScroll();
    const top = $("#screen-result").getBoundingClientRect().top + window.scrollY - topOffset();
    window.scrollTo({ top: Math.max(0, top), behavior: window.FX && window.FX.reduced() ? "auto" : "smooth" });
  });

  function renderCertificate() {
    const r = state.result;
    const emergency = r.emergency.is_emergency;
    const showReason = $("#showReason").checked;
    const q = r.request;
    const w = r.environment.weather, a = r.environment.air, t = r.environment.traffic;
    const dt = q.datetime.replace("T", " ");
    const [label, cls] = STAMP[r.grade.grade];
    const reasonText = showReason ? esc(q.reason.length > 60 ? r.personal.summary : q.reason) : "<i>비공개 처리됨</i>";
    const envSummary = [
      w ? `강수 ${fmt(w.precipitation, "mm")}(${fmt(w.precipitation_probability, "%", 0)}), 체감 ${fmt(w.apparent_temperature, "℃")}, 풍속 ${fmt(w.wind_speed, "m/s")}` : "기상 미조회",
      a ? `PM10 ${fmt(a.pm10, "", 0)} · PM2.5 ${fmt(a.pm2_5, "", 0)}` : "대기질 미조회",
      t ? `${t.mode} 왕복 ${t.round_trip_minutes}분 · ${won(t.round_trip_fare)} (추정)` : "교통 미조회",
    ];
    // 항목별 심사 점수: 대분류(소계·막대) + 세부 항목(산정 근거·점수)
    const scoreRows = emergency ? "" : r.scores.categories.map((c, ci) => {
      const na = c.available_max === 0;
      const pct = na ? 0 : Math.round((c.points / c.max) * 100);
      const head = `<tr class="sc-cat"><td colspan="2"><span class="sc-no">${ci + 1}</span>${esc(c.label)}
          <span class="sc-bar"><i style="width:${pct}%"></i></span></td>
        <td class="num">${na ? "미조회" : `<b>${c.points}</b> / ${c.max}`}</td></tr>`;
      const items = c.items.map((it) => `<tr class="sc-item">
          <td class="sc-label">${esc(it.label)}</td>
          <td class="sc-basis">${esc(it.basis)}</td>
          <td class="num">${it.available ? `${it.points} / ${it.max}` : `<span class="sc-na">미조회</span>`}</td></tr>`).join("");
      return head + items;
    }).join("");
    const scoreFoot = emergency ? "" : `
      <tr class="sc-total"><td colspan="2">원점수 합계${r.scores.rescaled ? ` (조회된 ${r.scores.available_max}점 만점 기준)` : ""}</td>
        <td class="num">${r.scores.raw_points} / ${r.scores.available_max}</td></tr>
      ${r.scores.rescaled ? `<tr class="sc-total"><td colspan="2">100점 환산 (${r.scores.raw_points} ÷ ${r.scores.available_max} × 100, 반올림)</td><td class="num">${r.grade.score} / 100</td></tr>` : ""}`;

    $("#certificate").innerHTML = `
      ${r.demo ? `<p class="cert-demo">[데모 데이터로 작성된 결정서]</p>` : ""}
      <div class="cert-top"><span>문서번호 ${esc(r.certificate.doc_no)}</span><span>발급일 ${esc(r.certificate.issued_at)}</span></div>
      <p class="cert-org">약속 파괴자 협회</p>
      <h3 class="cert-title">${esc(r.certificate.title)}</h3>
      <table class="cert-table">
        <tr><th>약속 유형</th><td colspan="2">${esc(q.appointment_type_label)}</td></tr>
        <tr><th>약속 일시</th><td colspan="2">${esc(dt)}</td></tr>
        <tr><th>신청 사유</th><td colspan="2">${reasonText}</td></tr>
        <tr><th>조사 결과</th><td colspan="2">${envSummary.map(esc).join("<br>")}</td></tr>
      </table>
      ${emergency ? `
        <p class="cert-section">긴급 승인 근거</p>
        <p class="cert-opinion">${showReason ? esc(r.emergency.reason) : "중대한 사정에 대한 신청인의 진술에 따라 일반 심사를 생략함."}</p>
      ` : `
        <p class="cert-section">항목별 심사 점수</p>
        <table class="cert-table score-table">
          <thead><tr><th>심사 항목</th><th>산정 근거</th><th class="num">점수</th></tr></thead>
          <tbody>${scoreRows}</tbody><tfoot>${scoreFoot}</tfoot></table>`}
      <div class="cert-final">
        <span class="cert-grade" style="${emergency ? "font-size:20px" : ""}">${esc(emergency ? "긴급 승인" : r.grade.grade)}</span>
        <div><p class="big">${esc(r.grade.verdict)}${emergency ? "" : ` · ${r.grade.score}점`}</p><p>${esc(r.grade.phrase)}</p>
        ${r.grade.rescaled ? `<p style="font-size:11px">※ 미조회 항목 제외 후 100점 환산</p>` : ""}</div>
        <div class="cert-stamp ${cls}">${esc(label)}</div>
      </div>
      <p class="cert-section">심사관 종합 의견</p>
      <p class="cert-opinion">${esc(r.comment.text)}</p>
      <p class="cert-section">권고 사항</p>
      <p class="cert-opinion">${esc(r.comment.recommendation)}</p>
      <div class="cert-sign">약속 파괴자 협회 심사1과 제04호 심사관
        <span class="cert-seal">${"약속파괴자협회인".split("").concat(["印"]).map((c) => `<span>${c}</span>`).join("")}</span>
      </div>
      <p class="cert-foot">본 문서는 오락용 가상 문서이며 어떠한 법적 효력도 없습니다. 신청인의 진술은 검증되지 않았습니다.</p>`;
  }
  $("#showReason").addEventListener("change", () => { sfx("click"); renderCertificate(); });

  $("#saveCertBtn").addEventListener("click", async () => {
    const status = $("#saveStatus");
    if (!window.html2canvas) { status.textContent = "이미지 변환 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요."; return; }
    const btn = $("#saveCertBtn");
    btn.disabled = true; status.textContent = "결정서를 인쇄하는 중…";
    const cert = $("#certificate");
    // 미리보기 칸(안쪽 스크롤)에 잘리지 않게, 현재 공개 설정이 반영된 결정서를 화면 밖에 원래 크기로 복제해 찍는다
    const stage = document.createElement("div");
    stage.className = "cert-print-stage";
    stage.setAttribute("aria-hidden", "true");
    const copy = cert.cloneNode(true);
    copy.removeAttribute("id");
    copy.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    copy.classList.add("saving");
    stage.appendChild(copy);
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      document.body.appendChild(stage);
      const canvas = await window.html2canvas(copy, { scale: 2, backgroundColor: "#ece2c6", useCORS: true, logging: false,
        width: copy.offsetWidth, height: copy.offsetHeight, windowWidth: Math.max(document.documentElement.clientWidth, copy.offsetWidth + 40) });
      stage.remove();
      const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
      if (!blob) throw new Error("blob");
      const name = `약속취소심사결정서_${state.result.certificate.doc_no}.png`;
      const file = new File([blob], name, { type: "image/png" });
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "약속 취소 심사 결정서" }).catch(() => {});
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url; link.download = name;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      sfx("done");
      status.textContent = "발급 완료. 결정서가 저장되었습니다.";
    } catch (e) {
      stage.remove();
      status.textContent = "저장에 실패했습니다. 다시 시도해 주세요.";
    } finally { btn.disabled = false; }
  });

  function renderMessage() {
    const m = state.result.message;
    const el = $("#messageText");
    el.classList.remove("loading");
    el.readOnly = false;
    $("#regenMsgBtn").disabled = false;
    state.msgEdited = false;
    if (m.text) { el.value = m.text; $("#copyMsgBtn").disabled = false; }
    else { el.value = ""; el.placeholder = "메시지를 만들지 못했습니다. '다시 생성'을 누르거나 직접 적어 주세요. (심사 결과는 그대로입니다)"; $("#copyMsgBtn").disabled = false; }
  }

  let messageGeneration = 0;
  async function regenerate(tone) {
    const r = state.result;
    const el = $("#messageText");
    const generation = ++messageGeneration;
    if (state.msgEdited && el.value.trim() && !confirm("직접 고친 문구가 새 문구로 바뀝니다. 계속할까요?")) {
      $$('input[name="tone"]').forEach((x) => { x.checked = x.value === r.message.tone; });
      return;
    }
    state.msgEdited = false;
    el.classList.add("loading"); el.readOnly = true; el.value = "문구를 다듬는 중…";
    $("#regenMsgBtn").disabled = true; $("#copyMsgBtn").disabled = true; $("#msgStatus").textContent = "";
    try {
      const data = await api("/api/message", { method: "POST", body: JSON.stringify({ request: r.request, personal: r.personal, grade: r.grade, tone, demo: r.demo }) });
      if (generation === messageGeneration && r === state.result) r.message = data.message;
    } catch (e) {
      if (generation !== messageGeneration || r !== state.result) return;
      r.message = { text: null, tone, failed: true };
      $("#msgStatus").textContent = e.message || "메시지 생성에 실패했습니다.";
    } finally {
      if (generation === messageGeneration && r === state.result) renderMessage();
    }
  }
  $("#messageText").addEventListener("input", () => { state.msgEdited = true; });
  $$('input[name="tone"]').forEach((x) => x.addEventListener("change", () => regenerate(x.value)));
  $("#regenMsgBtn").addEventListener("click", () => regenerate($('input[name="tone"]:checked').value));
  $("#copyMsgBtn").addEventListener("click", async () => {
    // 사용자가 직접 고친 문구 그대로 복사한다.
    const text = $("#messageText").value;
    if (!text.trim()) { $("#msgStatus").textContent = "복사할 문구가 없습니다."; return; }
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove();
    }
    sfx("done"); $("#msgStatus").textContent = "복사했습니다. 직접 붙여 넣어 보내십시오."; toast("메시지를 복사했습니다.");
  });

  $("#newApplyBtn").addEventListener("click", () => {
    state.scenario = null;
    fillForm({ appointment_type: null, datetime: defaultDatetime(), origin: null, destination: null, transport: "transit", penalty: 0, importance: null, partner_state: null, reason: "", party_size: 2, new_schedule_at: "", new_schedule_text: "" });
    $$('input[name="appointment_type"], input[name="partner_state"]').forEach((r) => { r.checked = false; });
    $$('input[name="transport"]').forEach((r) => { r.checked = r.value === "transit"; });
    sfx("paper");
    openApply();
  });

  // ---------- 시작 ----------
  async function init() {
    applySkip(); applyMute();
    window.Inspector.render($("#inspectorApply"), "tired");
    window.Inspector.render($("#inspectorProcess"), "tired");
    window.Inspector.render($("#inspectorResult"), "tired");
    bindInspector($("#inspectorApply"), $("#applyDialog"));
    bindInspector($("#inspectorResult"), $("#resultDialog"));

    state.form.datetime = defaultDatetime();
    $("#datetime").value = state.form.datetime;
    syncSubInputs();
    refreshChecks();

    try {
      state.config = await api("/api/config");
      const k = state.config.keys;
      $("#keyStatus").textContent = `API 키  카카오 ${k.kakao ? "✔" : "✕"} · ODsay ${k.odsay ? "✔" : "✕"} · OpenAI ${k.openai ? "✔" : "✕"}`;
      $("#demoToggle").checked = state.config.demo_default;
      setDemo(state.config.demo_default);
      renderScenarios();
    } catch (e) {
      $("#keyStatus").textContent = "서버에 연결하지 못했습니다. main_back.py 로 실행했는지 확인하세요.";
      $("#demoToggle").checked = true; setDemo(true);
    }
    // 첫 조작 전에는 소리가 나지 않으므로, 형광등 점등음은 시작 버튼을 누를 때 대신 낸다.
    $("#startBtn").addEventListener("pointerdown", () => sfx("hum"), { once: true });
    runIntro(false);
    if (window.FX) window.FX.parallax($("#introStage"));
    if (window.FX) window.FX.glitchText($("#resultTitle"));
  }
  window.PBA = { api, toast, sfx, show, esc, state, typeText, openApply };
  init();
})();
