# 약속 파괴자 협회 — 양문 개방 VFX

## 실행
압축을 풀고 demo.html을 브라우저에서 연 뒤 '문 열기' 클릭. 로컬 파일 제한 시 폴더에서 `python -m http.server 8000` 실행 후 http://localhost:8000/demo.html 접속.

## 구성
- door_spritesheet.png: 4열 3행, 12프레임, 각 420×272px, 전체 1680×816px. 좌→우, 상→하 순서. 생성 이미지에서 검은 구분 여백 제거.
- frames/: 개별 PNG 12장.
- door_preview.gif: 반복 재생 미리보기 전용 (실제 웹 전환에는 JS 사용).
- door_open.wav: 직접 합성한 문 개방/금속 저음 효과음.
- door_transition.js: Canvas 프레임 재생, 확대, 다음 화면 전환 및 페이드아웃. 외부 라이브러리 없음.

## 기존 사이트에 연결
폴더를 정적 파일 경로에 복사. 예시:
```html
<script src="/door_vfx/door_transition.js"></script>
```
```js
DoorVFX.preload().catch(console.warn);
// 결과 보기 버튼 클릭 이벤트 내부에서 실행
const showResult = () => { /* 기존 결과 화면 표시 함수 호출 */ };
try {
  await DoorVFX.play({sound: true, volume: 0.55, onReveal: showResult});
} catch (e) {
  console.warn(e);
  showResult(); // 효과 실패 시에도 화면 표시
}
```
기존 결과는 onReveal 시점(약 1.47초)에 뒤에서 표시되고, 문 이미지가 0.3초 동안 사라지면서 드러난다. 중복 재생은 차단하며 모션 감소 설정 시 즉시 화면을 전환한다. 화면 비율에 따라 가장자리가 잘릴 수 있다. 음소거 옵션과 연동할 것. 자동재생 제한에 따라 소리가 차단될 수 있다.

## Claude 전달 지침
제공된 door_vfx 폴더와 README를 확인하고 demo.html의 연출을 기존 웹사이트의 결과 확인 이벤트에 연결해 줘. 돌 아치와 횃불, 양쪽 목재 문이 열리는 12프레임 이미지를 그대로 사용하고 CSS 기본 도형으로 대체하지 마. 문이 열리면 복도를 향해 확대되고 실제 결과 화면이 나타나게 해. 기존 유리 파괴 효과와 동시에 재생하지 말고, 기존 API 및 심사 로직은 유지해. 오류가 발생해도 결과 화면을 보여 주고 음소거 및 모션 감소 옵션을 적용해. 긴급 승인에 과격한 연출을 강제하지 마.

## 검증 범위
PNG 규격, 프레임 수, ZIP 무결성, JS 문법 검사. 기존 사이트 코드 미제공으로 실제 통합 및 브라우저 재생·음질은 미검증. 참조 애니메이션의 원본 장면을 복사하지 않고 새로운 픽셀 아트로 제작했으며, 프레임별 그림의 미세한 변화가 있을 수 있다.
