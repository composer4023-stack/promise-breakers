/* 팝업: '결정서 크게 보기' · '제안서 작성' · '신고서 작성'
   - 제안서·신고서는 기존 양식 노드를 그대로 팝업 안으로 '옮긴다' (복제하지 않음).
     → 입력값·선택값·이벤트가 그대로 유지되고, 버튼 이벤트가 두 번 붙지 않아 저장·등록이 중복 실행되지 않는다.
   - 닫기 버튼 / Esc 로 닫으면 양식을 원래 자리로 되돌리고, 발급 화면의 같은 스크롤 위치·버튼으로 돌아간다.
   - 결정서는 원문(#certificate)을 복제해 크게 보여 준다 (원문은 PNG 저장용으로 제자리에 둔다). */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const modal = $("#modal"), body = $("#modalBody"), title = $("#modalTitle"), closeBtn = $("#modalClose");
  let cur = null; // { node, home, next, trigger, scrollY, cloned }

  function open({ node, heading, trigger, clone = false }) {
    if (cur) close();
    const scrollY = window.scrollY;
    let shown = node;
    if (clone) {
      shown = node.cloneNode(true);
      shown.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
      shown.removeAttribute("id");
      shown.classList.add("cert-large");
    } else {
      cur = { node, home: node.parentNode, next: node.nextSibling };
      node.hidden = false;
    }
    cur = { ...(cur || {}), shown, trigger, scrollY, cloned: clone };
    title.textContent = heading;
    body.innerHTML = "";
    body.appendChild(shown);
    modal.hidden = false;
    body.scrollTop = 0;
    document.body.classList.add("modal-open");
    if (clone) fitCertificate(shown);
    modal.querySelector(".modal-box").animate([{ opacity: 0, transform: "translateY(24px) scale(.96)" }, { opacity: 1, transform: "none" }],
      { duration: window.FX && window.FX.reduced() ? 1 : 220, easing: "cubic-bezier(.2,.9,.3,1.1)" });
    if (window.SFX) window.SFX.play("paper");
    closeBtn.focus({ preventScroll: true });
  }

  function close() {
    if (!cur) return;
    const c = cur; cur = null;
    if (!c.cloned && c.home) c.home.insertBefore(c.node, c.next); // 원래 자리로 (입력값 유지)
    body.innerHTML = "";
    modal.hidden = true;
    document.body.classList.remove("modal-open");
    window.scrollTo({ top: c.scrollY, behavior: "instant" });                                 // 발급 화면의 같은 위치로
    if (c.trigger) c.trigger.focus({ preventScroll: true });
  }

  // 결정서를 팝업 너비에 맞춰 키운다 (최대 1.8배)
  function fitCertificate(el) {
    const style = getComputedStyle(body);
    const avail = body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const z = Math.min(1.8, avail / el.offsetWidth);
    el.style.zoom = z;
  }

  closeBtn.addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && cur) { e.preventDefault(); close(); } });
  addEventListener("resize", () => { if (cur && cur.cloned) fitCertificate(cur.shown); });
  // 팝업 밖 탭 이동 막기 (간단한 포커스 가두기)
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const f = [...modal.querySelectorAll("button, input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter((n) => !n.disabled && n.offsetParent);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  $("#viewCertBtn").addEventListener("click", (e) => open({ node: $("#certificate"), heading: "심사 결정서 원문", trigger: e.currentTarget, clone: true }));
  $("#openGroupBtn").addEventListener("click", (e) => open({ node: $("#groupCard"), heading: "그룹 취소 제안서 작성", trigger: e.currentTarget }));
  $("#openConfirmBtn").addEventListener("click", (e) => open({ node: $("#confirmCard"), heading: $("#confirmCardTitle").textContent + " 작성", trigger: e.currentTarget }));

  window.Modal = { open, close, get isOpen() { return !!cur; } };
})();
