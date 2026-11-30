효과음 파일 넣는 곳

지금은 파일이 없어도 sfx.js 가 소리를 직접 합성합니다.
직접 만든(또는 이용 허락을 받은) 음원으로 바꾸려면:
1) 이 폴더에 mp3/ogg/wav 파일을 넣고
2) manifest.json 에 {"효과이름": "파일이름"} 을 적습니다. 예:
   {"boom": "stamp_boom.mp3", "shatter": "glass.mp3", "click": "click.mp3"}

효과 이름: click, stamp, stampHeavy, boom(판정 도장), shatter(유리 깨짐), crack, glitch, whoosh(전환),
heartbeat(카운트다운), paper, drop, seal, tick, beep, done, warn, sigh, hum, grade, type
