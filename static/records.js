/* 후속 조치: 그룹 취소 제안 · 실제 취소 확정 · 협회 기록부
   기록과 벌칙은 서버(SQLite)에 저장되고, 이 브라우저는 '기록 열쇠'로 내 기록을 찾는다. */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const P = () => window.PBA;
  const esc = (s) => P().esc(s);

  let contacts = [];      // 기록부의 상대 목록 [{id, alias, count}]
  let current = null;     // 현재 심사 결과
  let pollTimer = null;

  // ---------- 기록 열쇠 ----------
  async function owner() {
    let o = localStorage.getItem("pba-owner");
    if (o && /^[a-f0-9]{32}$/.test(o)) return o;
    const d = await P().api("/api/owner", { method: "POST", body: "{}" });
    localStorage.setItem("pba-owner", d.owner);
    return d.owner;
  }
  async function post(path, body) {
    return P().api(path, { method: "POST", body: JSON.stringify({ owner: await owner(), ...body }) });
  }
  async function loadLedger() {
    const d = await P().api(`/api/ledger?owner=${await owner()}`);
    contacts = d.contacts;
    const badge = $("#ledgerBadge");
    badge.hidden = !d.pending;
    badge.textContent = d.pending;
    return d;
  }

  // ---------- 상대 고르기 ----------
  function personRow(preset) {
    const row = document.createElement("div");
    row.className = "person-row";
    const opts = contacts.map((c) => `<option value="${esc(c.id)}">${esc(c.alias)} · 누적 ${c.count}회</option>`).join("");
    row.innerHTML = `
      <select class="input person-select">${opts}<option value="__new">＋ 새 상대 (별칭 입력)</option></select>
      <input type="text" class="input person-alias" maxlength="20" placeholder="별칭 (예: 민수, 팀장님)">
      <button type="button" class="btn btn-sm person-del" aria-label="이 줄 삭제">✕</button>
      <p class="person-hint hint"></p>`;
    const sel = $(".person-select", row), inp = $(".person-alias", row);
    sel.value = preset && contacts.some((c) => c.id === preset) ? preset : "__new";
    const sync = () => {
      inp.hidden = sel.value !== "__new";
      const same = contacts.find((c) => c.alias === inp.value.trim());
      $(".person-hint", row).textContent = sel.value === "__new" && same
        ? `기록부에 '${same.alias}'가 이미 있습니다. 같은 사람이면 목록에서 고르세요.` : "";
    };
    sel.addEventListener("change", sync);
    inp.addEventListener("input", sync);
    $(".person-del", row).addEventListener("click", () => {
      const box = row.parentElement;
      if ($$(".person-row", box).length > 1) row.remove();
    });
    sync();
    return row;
  }
  function picker(box, n, presets = []) {
    box.innerHTML = "";
    const list = document.createElement("div");
    list.className = "person-list";
    for (let i = 0; i < n; i++) list.appendChild(personRow(presets[i]));
    const add = document.createElement("button");
    add.type = "button"; add.className = "btn btn-sm"; add.textContent = "＋ 한 명 더";
    add.addEventListener("click", () => list.appendChild(personRow()));
    box.append(list, add);
  }
  function readPicker(box) {
    const out = [], seen = new Set();
    for (const row of $$(".person-row", box)) {
      const v = $(".person-select", row).value;
      if (v === "__new") {
        const a = $(".person-alias", row).value.trim();
        if (!a) continue;
        if (seen.has("a:" + a)) continue;
        seen.add("a:" + a); out.push({ alias: a });
      } else if (!seen.has(v)) { seen.add(v); out.push({ contact_id: v }); }
    }
    return out;
  }

  // ---------- 벌칙 알림 ----------
  function announce(issued, box) {
    if (!issued || !issued.length) return;
    P().sfx("stampHeavy");
    if (window.FX) { // 벌칙 확정: 붉은 충격 + 불씨
      window.FX.flash(window.FX.config.colors.deny, .4);
      window.FX.shake(document.querySelector("main"), .8);
      window.FX.embers(50);
      window.FX.burst(innerWidth / 2, innerHeight / 2, [window.FX.config.colors.deny, "#ffffff", "#ff8a3a"], 60);
    }
    const html = issued.map((p) => `<div class="penalty-notice"><span class="penalty-icon">${p.title === "커피 사기" ? "☕" : "🍚"}</span>
      <div><b>벌칙 확정 · ${esc(p.title)}</b><br>${esc(p.alias)}에게 누적 ${p.count}회 취소했습니다. 실제 결제는 직접 하십시오.</div></div>`).join("");
    if (box) box.insertAdjacentHTML("beforeend", html);
    P().toast(`벌칙 확정: ${issued.map((p) => `${p.alias} ${p.title}`).join(", ")}`);
  }

  function apptMeta() {
    const q = current.request;
    return { appointment_id: current.appointment_id, appt_label: q.appointment_type_label, appt_datetime: q.datetime.replace("T", " ") };
  }

  // ---------- 결과 화면 진입 ----------
  const confirmHint = $("#confirmCard .postcard-head .hint").textContent;

  async function onResult(r) {
    if (window.Modal && window.Modal.isOpen) window.Modal.close();
    current = r;
    stopPoll();
    try { await loadLedger(); } catch (e) { /* 기록부 없이도 결과는 보인다 */ }
    if (current !== r) return;
    const party = r.request.party_size || 2;
    $("#aftercare").hidden = false;
    // 실제 취소 확정 카드
    $("#confirmDone").hidden = true; $("#confirmDone").innerHTML = "";
    $("#confirmBody").hidden = false; $("#cfErr").textContent = "";
    if (party >= 3) {
      $("#confirmCard .postcard-title").textContent = "본인 참석 취소 신고서";
      $("#confirmCard .postcard-head .hint").textContent =
        "그룹 합의 없이 나만 빠지는 경우의 신고서입니다. 실제로 영향을 받은 사람만 고르세요. 전원 동의로 약속 자체가 취소되면 위 제안서에서 '전체 약속 취소 확정'을 누르세요. 같은 상대에게 2회째는 ☕ 커피, 3회째는 🍚 밥 벌칙이 확정됩니다.";
      $("#cfConfirm").textContent = "본인 참석 취소 확정 · 기록부에 올리기";
    } else {
      $("#confirmCard .postcard-title").textContent = "취소 확정 신고서";
      $("#confirmCard .postcard-head .hint").textContent = confirmHint;
      $("#cfConfirm").textContent = "취소 확정 · 기록부에 올리기";
    }
    picker($("#cfPeople"), party >= 3 ? Math.min(party - 1, 3) : 1);
    // 그룹 제안 카드
    const g = $("#groupCard");
    g.hidden = party < 3;
    // 발급 화면의 팝업 버튼: 3인 이상일 때만 '제안서 작성'
    $("#openGroupBtn").closest(".ac-card").hidden = party < 3;
    $("#confirmCardTitle").textContent = party >= 3 ? "본인 참석 취소 신고서" : "취소 확정 신고서";
    $("#confirmCardHint").textContent = party >= 3
      ? "그룹 합의 없이 나만 빠질 때 신고합니다. 같은 상대에게 2회째 ☕ 커피, 3회째 🍚 밥."
      : "실제로 취소했을 때만 신고합니다. 같은 상대에게 2회째 ☕ 커피, 3회째 🍚 밥.";
    if (party >= 3) {
      $("#gcNeed").textContent = party - 1;
      $("#groupCompose").hidden = false; $("#groupBoard").hidden = true; $("#gcErr").textContent = "";
      picker($("#gcPeople"), party - 1);
      $("#gcReason").value = r.emergency.is_emergency ? "급한 사정이 생겨 참석이 어려워졌습니다." : "개인 사정으로 참석이 어려워졌습니다.";
      const sched = r.schedule_phrase || "";
      $("#gcSchedule").value = sched;
      $("#gcDeadline").value = "24";
      $$('input[name="gcType"]').forEach((x) => { x.checked = x.value === (sched ? "reschedule" : "cancel"); });
      $("#gcSchedule").hidden = !sched;
    }
  }

  $$('input[name="gcType"]').forEach((x) => x.addEventListener("change", () => {
    $("#gcSchedule").hidden = $('input[name="gcType"]:checked').value !== "reschedule";
  }));

  // ---------- 실제 취소 확정 (2인 약속 / 본인 참석 취소) ----------
  $("#cfConfirm").addEventListener("click", async () => {
    const people = readPicker($("#cfPeople"));
    $("#cfErr").textContent = "";
    if (!people.length) { $("#cfErr").textContent = "취소로 영향을 받은 상대를 한 명 이상 고르거나 적어 주세요."; return; }
    const party = current.request.party_size || 2;
    const btn = $("#cfConfirm");
    if (btn.disabled || $("#confirmBody").hidden) return;
    btn.disabled = true;
    try {
      const d = await post("/api/records/confirm", { ...apptMeta(), contacts: people, kind: party >= 3 ? "self_leave" : "cancel" });
      P().sfx("stamp");
      $("#confirmBody").hidden = true;
      const done = $("#confirmDone");
      done.hidden = false;
      done.innerHTML = `<div class="filed-stamp">접수 완료</div>
        <p>${d.contacts.map((c) => esc(c.alias)).join(", ")} — ${party >= 3 ? "본인 참석 취소" : "약속 취소"} ${d.created}건을 기록했습니다.
        ${d.duplicates ? `<br><small>이미 기록된 ${d.duplicates}건은 다시 세지 않았습니다.</small>` : ""}</p>`;
      announce(d.issued_penalties, done);
      await loadLedger();
    } catch (e) {
      $("#cfErr").textContent = e.message;
    } finally { btn.disabled = false; }
  });

  // ---------- 그룹 취소 제안 ----------
  function linkBase() {
    const cfg = P().state.config || {};
    return cfg.share_base || location.origin;
  }
  const STATE_CLASS = { "진행 중": "wait", "동의 완료": "ok", "합의 불성립": "no", "만료": "exp", "철회": "exp" };
  const RESP = { agree: ["동의", "ok"], disagree: ["반대", "no"] };

  function renderBoard(box, g) {
    const local = !(P().state.config || {}).share_base;
    const rows = g.participants.map((p) => {
      const [label, cls] = RESP[p.response] || ["대기", "wait"];
      const link = p.token ? `${linkBase()}/vote.html?t=${p.token}` : "";
      return `<tr>
        <td><b>${esc(p.alias)}</b></td>
        <td><span class="resp ${cls}">${label}</span>${p.responded_at ? `<br><small>${esc(p.responded_at.slice(5, 16))}</small>` : ""}</td>
        <td class="link-cell">${g.open && link ? `<input class="input mono link-input" readonly value="${esc(link)}">
          <button class="btn btn-sm" data-copy="${esc(link)}">복사</button>
          <button class="btn btn-sm" data-reissue="${esc(p.id)}" title="이전 링크는 무효가 됩니다">재발급</button>` : `<small>${g.open ? "" : "응답 마감"}</small>`}</td>
      </tr>`;
    }).join("");
    const fin = g.finalized ? `<p class="final-note">✔ ${g.finalized === "group_cancel" ? "전체 약속 취소 확정됨" : "본인 참석 취소로 기록됨"}</p>` : "";
    box.innerHTML = `
      <div class="board-top">
        <span class="state-badge ${STATE_CLASS[g.state] || ""}">${esc(g.state)}</span>
        <span class="mono">동의 ${g.counts.agree} · 반대 ${g.counts.disagree} · 대기 ${g.counts.waiting}</span>
        <span class="hint">기한 ${esc(g.deadline.slice(0, 16))}</span>
      </div>
      <p class="hint">제안: ${g.proposal_type === "reschedule" ? `일정 변경${g.new_schedule ? ` (${esc(g.new_schedule)})` : ""}` : "약속 취소"} · 공개 사유 "${esc(g.public_reason)}"</p>
      ${local && g.open ? `<p class="warn">이 링크는 지금 이 컴퓨터에서만 열립니다. 같은 와이파이의 다른 사람이 열게 하려면 서버를 '공유모드 실행.bat'으로 켜세요.</p>` : ""}
      <table class="vote-table"><thead><tr><th>참가자</th><th>응답</th><th>개별 링크</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="hint">미응답은 동의로 치지 않습니다. 한 명이라도 반대하면 합의 불성립, 기한이 지나면 만료입니다.</p>
      ${fin}
      <div class="row-buttons board-actions">
        <button class="btn btn-sm" data-act="refresh">현황 새로고침</button>
        ${g.open ? `<button class="btn btn-sm" data-act="withdraw">제안 철회</button>` : ""}
        ${!g.finalized && g.state === "동의 완료" ? `<button class="btn btn-primary" data-act="group_cancel">전체 약속 취소 확정</button>` : ""}
        ${!g.finalized && g.state !== "동의 완료" ? `<button class="btn" data-act="self_leave">본인 참석 취소로 기록</button>` : ""}
      </div>
      <div class="finalize-box" hidden>
        <p class="sub-label">실제로 영향을 받은 상대를 확인하세요 (각 상대에 1회씩 기록)</p>
        ${g.participants.map((p) => `<label class="check-line"><input type="checkbox" value="${esc(p.contact_id)}" checked> ${esc(p.alias)}</label>`).join("")}
        <div class="row-buttons"><button class="btn btn-primary" data-act="do-finalize">확정</button><button class="btn btn-sm" data-act="cancel-finalize">취소</button></div>
      </div>
      <p class="err board-err"></p>
      <div class="board-notice"></div>`;
    box.dataset.id = g.id;
    box.dataset.kind = "";
  }

  async function refreshBoard(box) {
    const g = await P().api(`/api/group?owner=${await owner()}&id=${encodeURIComponent(box.dataset.id)}`);
    const open = box.querySelector(".finalize-box:not([hidden])");
    if (open) return g; // 확정 체크 중에는 화면을 바꾸지 않는다
    renderBoard(box, g);
    return g;
  }

  function startPoll(box) {
    stopPoll();
    pollTimer = setInterval(async () => {
      if (box.offsetParent === null) return;
      try { const g = await refreshBoard(box); if (!g.open) stopPoll(); } catch (e) { /* 다음에 다시 */ }
    }, 8000);
  }
  function stopPoll() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }

  // 보드의 버튼들 (결과 화면 · 기록부 공용)
  document.addEventListener("click", async (e) => {
    const box = e.target.closest(".group-board");
    if (!box) return;
    const err = $(".board-err", box);
    const copy = e.target.closest("[data-copy]");
    if (copy) {
      try { await navigator.clipboard.writeText(copy.dataset.copy); } catch (_) {
        const i = copy.parentElement.querySelector("input"); i.select(); document.execCommand("copy");
      }
      P().toast("링크를 복사했습니다. 해당 참가자에게만 보내세요.");
      return;
    }
    const re = e.target.closest("[data-reissue]");
    if (re) {
      if (!confirm("이 참가자의 링크를 새로 발급할까요? 이전 링크로는 더 이상 응답할 수 없습니다.")) return;
      try { renderBoard(box, await post("/api/group/reissue", { id: box.dataset.id, participant_id: re.dataset.reissue })); P().toast("링크를 재발급했습니다."); }
      catch (x) { err.textContent = x.message; }
      return;
    }
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    try {
      if (act === "refresh") await refreshBoard(box);
      if (act === "withdraw") {
        if (!confirm("제안을 철회하면 모든 링크가 무효가 됩니다. 철회할까요?")) return;
        renderBoard(box, await post("/api/group/withdraw", { id: box.dataset.id }));
      }
      if (act === "group_cancel" || act === "self_leave") {
        box.dataset.kind = act;
        $(".finalize-box", box).hidden = false;
      }
      if (act === "cancel-finalize") $(".finalize-box", box).hidden = true;
      if (act === "do-finalize") {
        const ids = $$(".finalize-box input:checked", box).map((i) => ({ contact_id: i.value }));
        if (!ids.length) { err.textContent = "영향을 받은 상대를 한 명 이상 고르세요."; return; }
        const kind = box.dataset.kind;
        const d = await post("/api/group/finalize", { id: box.dataset.id, kind, contacts: ids });
        $(".finalize-box", box).hidden = true;
        const g = await refreshBoard(box);
        announce(d.issued_penalties, $(".board-notice", box));
        P().toast(`${kind === "group_cancel" ? "전체 약속 취소" : "본인 참석 취소"} ${d.created}건 기록${d.duplicates ? ` (중복 ${d.duplicates}건 제외)` : ""}`);
        P().sfx("stamp");
        if (window.FX && kind === "group_cancel") window.FX.confetti([window.FX.config.colors.approve, "#ffffff", window.FX.config.colors.gold]);
        await loadLedger();
        if (!g.open) stopPoll();
      }
    } catch (x) { err.textContent = x.message; }
  });

  $("#gcCreate").addEventListener("click", async () => {
    const err = $("#gcErr"); err.textContent = "";
    const people = readPicker($("#gcPeople"));
    if (people.length < 2) { err.textContent = "본인을 제외한 참가자를 2명 이상 고르거나 적어 주세요."; return; }
    const type = $('input[name="gcType"]:checked').value;
    const btn = $("#gcCreate");
    if (btn.disabled || $("#groupCompose").hidden) return;
    btn.disabled = true;
    try {
      const g = await post("/api/group/create", {
        ...apptMeta(), participants: people, public_reason: $("#gcReason").value,
        proposal_type: type, new_schedule: type === "reschedule" ? $("#gcSchedule").value : "",
        deadline_hours: Number($("#gcDeadline").value),
      });
      P().sfx("stamp");
      $("#groupCompose").hidden = true;
      const board = $("#groupBoard");
      board.hidden = false; board.className = "group-board";
      renderBoard(board, g);
      startPoll(board);
      await loadLedger();
    } catch (e) { err.textContent = e.message; }
    finally { btn.disabled = false; }
  });

  // ---------- 협회 기록부 ----------
  async function openLedger() {
    stopPoll();
    P().show("ledger");
    let d;
    try { d = await loadLedger(); } catch (e) { $("#ledgerContacts").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    $("#ownerKey").textContent = await owner();
    // 새 벌칙 알림
    $("#ledgerAlerts").innerHTML = d.alerts.map((p) => `<div class="penalty-notice"><span class="penalty-icon">${p.title === "커피 사기" ? "☕" : "🍚"}</span>
      <div><b>새 벌칙 · ${esc(p.title)}</b><br>${esc(p.alias)} 상대 누적 ${p.level}회 도달 (${esc(p.issued_at.slice(0, 16))})</div></div>`).join("");
    if (d.alerts.length) post("/api/alerts/seen", {}).catch(() => {});
    $("#ledgerContacts").innerHTML = d.contacts.length ? d.contacts.map((c) => `
      <div class="ledger-row">
        <div class="lr-name"><b>${esc(c.alias)}</b><small class="mono">ID ${esc(c.id)}</small></div>
        <div class="lr-count"><span class="tally">${"Ⅰ".repeat(Math.min(c.count, 10))}</span> <b>${c.count}</b>회</div>
        <div class="lr-pen">${c.penalties.length ? c.penalties.sort((a, b) => a.level - b.level).map((p) => `
          <button class="pen-chip ${p.status === "완료" ? "done" : ""}" data-pen="${esc(p.id)}" data-status="${p.status === "완료" ? "미이행" : "완료"}"
            title="눌러서 ${p.status === "완료" ? "미이행" : "완료"}로 바꾸기">${p.title === "커피 사기" ? "☕" : "🍚"} ${esc(p.title)} · ${esc(p.status)}</button>`).join("")
          : `<small class="hint">${c.count >= 1 ? "1회 더 취소하면 ☕ 커피" : "기록 없음"}</small>`}</div>
      </div>`).join("") : `<p class="hint">아직 확정된 취소 기록이 없습니다. 심사 결과 화면 아래의 '취소 확정 신고서'로 기록합니다.</p>`;
    $("#ledgerRecords").innerHTML = d.records.length ? `<ul class="rec-list">${d.records.map((r) => `
      <li><span class="mono">${esc(r.created_at.slice(0, 16))}</span> ${esc(r.alias)} · ${esc(r.kind_label)}
      <small>${esc(r.appt_label || "")} ${esc(r.appt_datetime || "")}</small></li>`).join("")}</ul>` : `<p class="hint">기록 없음</p>`;
    try {
      const { proposals } = await P().api(`/api/group?owner=${await owner()}`);
      $("#ledgerProposals").innerHTML = proposals.length ? proposals.map((g) => `
        <div class="prop-row">
          <span class="state-badge ${STATE_CLASS[g.state] || ""}">${esc(g.state)}</span>
          <span>${esc(g.appt_label || "")} ${esc((g.appt_datetime || "").slice(0, 16))} · ${g.participants.length}명</span>
          <button class="btn btn-sm" data-open-prop="${esc(g.id)}">현황</button>
        </div>
        <div class="group-board" hidden data-pid="${esc(g.id)}"></div>`).join("") : `<p class="hint">만든 그룹 제안이 없습니다.</p>`;
      proposals.forEach((g) => { const b = $(`.group-board[data-pid="${g.id}"]`); renderBoard(b, g); b.hidden = true; });
    } catch (e) { $("#ledgerProposals").innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }

  document.addEventListener("click", async (e) => {
    const op = e.target.closest("[data-open-prop]");
    if (op) {
      const b = $(`.group-board[data-pid="${op.dataset.openProp}"]`);
      b.hidden = !b.hidden;
      if (!b.hidden) { try { await refreshBoard(b); } catch (_) {} }
      return;
    }
    const pen = e.target.closest("[data-pen]");
    if (pen) {
      try { await post("/api/penalty", { penalty_id: pen.dataset.pen, status: pen.dataset.status }); P().sfx(pen.dataset.status === "완료" ? "done" : "click"); openLedger(); }
      catch (x) { P().toast(x.message); }
    }
  });

  $("#ledgerBtn").addEventListener("click", openLedger);
  $("#toLedgerBtn").addEventListener("click", openLedger);
  $("#ledgerBack").addEventListener("click", () => {
    if (current && !$("#screen-result").dataset.left) P().show("result"); else P().openApply();
  });
  $("#ownerLoad").addEventListener("click", () => {
    const v = $("#ownerInput").value.trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(v)) { P().toast("열쇠는 영문 소문자·숫자 32자리입니다."); return; }
    localStorage.setItem("pba-owner", v);
    $("#ownerInput").value = "";
    openLedger();
  });

  window.Records = { onResult, openLedger };
  loadLedger().catch(() => {});
})();
