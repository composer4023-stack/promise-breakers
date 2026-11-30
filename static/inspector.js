/* 재판관 캐릭터 — 사용자가 제공한 표정 3종(기본·어이없음·피곤)을 상황에 맞게 바꿔 끼운다.
   표정이 바뀔 때는 짧게 튕기며 교차 전환한다. */
(function () {
  const FACE_IMG = {
    neutral: "judge_base", happy: "judge_base", stern: "judge_base", angry: "judge_base",
    surprised: "judge_absurd", absurd: "judge_absurd",
    tired: "judge_tired", sigh: "judge_tired", soft: "judge_tired",
  };
  const MOODS = {
    neutral: { mark: "", tone: "" }, tired: { mark: "…", tone: "" }, happy: { mark: "", tone: "warm" },
    stern: { mark: "!", tone: "cold" }, angry: { mark: "", tone: "red" }, soft: { mark: "", tone: "blue" },
    sigh: { mark: "하아", tone: "" }, surprised: { mark: "?!", tone: "" }, absurd: { mark: "", tone: "" },
  };
  // 미리 불러와 표정 전환 때 깜빡임 없게
  Object.values(FACE_IMG).forEach((n) => { const i = new Image(); i.src = `img/${n}.png`; });

  window.Inspector = {
    render(el, face = "tired") {
      if (!el) return;
      const m = MOODS[face] || MOODS.tired;
      const src = `img/${FACE_IMG[face] || "judge_base"}.png`;
      const prev = el.querySelector(".portrait-img");
      const changed = !prev || !prev.src.endsWith(src);
      el.innerHTML =
        `<img class="portrait-img" src="${src}" alt="" draggable="false">` +
        `<span class="portrait-tone ${m.tone}"></span>` +
        (m.mark ? `<span class="portrait-mark">${m.mark}</span>` : "");
      el.dataset.face = face;
      if (changed && prev && !(window.FX && window.FX.reduced())) {
        el.querySelector(".portrait-img").animate([
          { transform: "scale(1.18) translateY(4%)", filter: "brightness(1.8)" },
          { transform: "scale(.96) translateY(-1%)", filter: "brightness(1)", offset: .6 },
          { transform: "scale(1) translateY(0)" }], { duration: 360, easing: "cubic-bezier(.2,1.4,.4,1)" });
      }
    },
    faceForGrade(g) {
      return { S: "happy", A: "neutral", B: "tired", C: "absurd", F: "absurd", "긴급 승인": "soft" }[g] || "tired";
    },
  };
})();
