# 약속 파괴자 협회 — RED GLASS VFX

붉은 네온 격투 게임풍 유리 파괴 전환. 검붉은 유리, 은백색·주홍 반사광, 최대 125개 이미지 파티클, 회전·낙하·확대, 화면 진동, 합성 충격음. 1회 약 1.55초. 외부 라이브러리 없음.

## 테스트
압축 해제 후 demo.html을 브라우저에서 연다. 제한이 있으면 폴더에서 `python -m http.server 8000` 실행 후 http://localhost:8000/demo.html 접속.

## 리소스
- glass_break_spritesheet.png: 4×4, 16프레임, 1592×860, 각 398×215. 좌→우, 위→아래.
- frames/: 프레임 개별 PNG 16장.
- glass_crack.png: 균열 프레임. 어두운 유리 면을 포함한 전체 화면 이미지(투명 오버레이 전용 아님).
- shards/: 투명 PNG 24개. 생성 이미지의 밝은 파편 부분 추출.
- glass_particles.js: Canvas 기반 1회 전환 및 파티클.
- glass_break.wav: 직접 합성한 효과음.
- preview.gif: 스프라이트 미리보기(코드 기반 추가 파티클·음향 제외).

## 연결
폴더 전체를 정적 경로에 복사하고 HTML에 `<script src="/glass_vfx_red/glass_particles.js"></script>` 삽입. 경로는 프로젝트에 맞게 조정. 첫 화면에서 `RedGlassVFX.preload().catch(console.warn)` 호출. 결과 확인 버튼의 사용자 조작에서 다음 호출:

```js
try {
  await RedGlassVFX.play({
    target: document.querySelector('#game-screen') || document.body,
    sound: true, volume: 0.6,
    onReveal: () => showResult()
  });
} catch (e) { console.warn(e); }
```

showResult는 기존 결과 화면 표시 함수로 교체. onReveal은 약 0.52초에 한 번 실행되며, 모션 감소 설정 또는 리소스 오류에도 호출된다. 효과 진행 중 중복 실행은 무시한다. 결과 DOM을 유지하며 화면 위에 Canvas를 얹는다. 브라우저 정책에 따라 지연된 음향이 차단될 수 있다. 음소거 설정은 sound에 전달. 긴급 승인에서는 사용하지 않는다. 실제 결과·심사 로직은 수정하지 않는다.

## Claude 전달 지침
제공한 이미지와 JS를 그대로 사용하여 최종 판정 공개 시점에 연결하라. demo.html을 먼저 확인하고, 기본 도형으로 파편을 대체하지 않는다. 화면 진동, 충격음, 파편의 확대·회전·중력 효과를 유지한다. 기존 디자인 및 API를 유지하고 결과 공개를 방해하지 않는다. 효과음은 음소거 설정과 연동하고 결정서 저장 이미지에는 오버레이가 포함되지 않도록 한다.
