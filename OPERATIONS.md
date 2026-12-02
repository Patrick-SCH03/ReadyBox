# 운영 문서

ReadyBox 를 실행 · 시험 · 배포하는 방법과 지금 상태를 모은 문서입니다. 프로젝트 소개는 [README](README.md)에 있습니다.

## 실행

Node.js 20 이상만 있으면 됩니다. 화면을 보는 데는 설치할 것이 없습니다.

```bash
git clone https://github.com/Patrick-SCH03/ReadyBox.git
cd ReadyBox
npm start          # http://localhost:8090  (Windows 는 start.bat 을 두 번 눌러도 됨)
```

| 주소 | 화면 |
|---|---|
| http://localhost:8090/ | 서비스 소개 |
| http://localhost:8090/ops/login.html | 운영 관리 (입력 없이 '로그인'만 누르면 들어감) |
| http://localhost:8090/driver/ | 배송 기사 앱 (`?d=37` 기사 번호, `?t=08:50` 시연 시각) |
| http://localhost:8090/twin/ | 3D 디지털 트윈 |
| http://localhost:8090/demo/ | 발표 진행 화면, `/demo/verify.html` 검증과 근거 |
| http://localhost:8090/viz/ | 모의실험 결과 2D 재생 |

화면들이 `../viz/data.js` 같은 파일을 서로 읽기 때문에 HTML 파일을 바로 열지 않고 로컬 서버로 엽니다.

## 설정 (선택)

키가 없어도 모든 화면이 뜹니다. 지도는 그림 지도로, 경로는 정류장을 잇는 직선으로 그립니다.
카카오맵과 실시간 교통 경로까지 보려면 `.env.example` 을 `.env` 로 복사해 채웁니다.

| 값 | 쓰는 곳 |
|---|---|
| `KAKAO_JS_KEY` | 카카오맵 지도, 기사 앱의 카카오내비 실행. [카카오 디벨로퍼스](https://developers.kakao.com)에서 앱을 만들고 쓰는 주소(`http://localhost:8090` 등)를 JavaScript SDK 도메인에 등록해야 함 |
| `KAKAO_REST_KEY` | 도로를 따라가는 경로 · 교통 예측 (카카오모빌리티 길찾기). 브라우저로 내보내지 않고 서버(`/api/route`)에서만 씀 |
| `VERCEL_SCOPE` | Vercel 팀 계정에 배포할 때만 |

키는 저장소에 넣지 않습니다. `ops/config.js` 의 키 자리는 비어 있고, 로컬 서버와 배포 스크립트가 `.env` 값을 채워서 내보냅니다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm start` | 로컬 서버 (`tools/serve.mjs`) |
| `npm test` | 단위 시험: 로컬 서버가 숨김 파일을 막는지, 길찾기 중계의 입력 검사 · 빈도 상한, 데이터 파일끼리 기사 수 · 상자 수 · 시각이 맞는지. 설치 없이 돎 |
| `npm run test:pages` | 화면 점검: 모든 화면을 헤드리스 Chrome 으로 열어 스크립트 오류 · 빠진 파일 · 빈 화면이 없는지 봄 |
| `npm run deploy` | 필요한 파일만 모아 Vercel 에 배포 (`npm run deploy:dry` 는 모으기만) |
| `npm run shot:ops -- shots/ops 150 230@cells` | 운영 관리 화면을 그림으로 (시각은 07:00 이 0분, `@` 뒤는 메뉴) |
| `npm run shot:twin -- shots/twin t=95,mode=split,view=aerial` | 트윈 정지 화면 |
| `npm run record:tour -- frames 30` | 트윈 둘러보기 영상 프레임 (각본 `twin/tour.mjs`) |

- `test:pages` · `shot:*` · `record:tour` 는 `npm install`(playwright-core 하나)과 컴퓨터에 설치된 Chrome 이 필요합니다.
- 프레임을 mp4 로 합치는 `tools/encode.py` 는 OpenCV(`pip install opencv-python`)의 H.264 인코더가 있는 환경에서 돌립니다. 이 프로젝트는 WSL Ubuntu 의 OpenCV 를 썼습니다: `python3 tools/encode.py <프레임 폴더> <출력.mp4> 30`

### 모의실험 · 데이터 다시 만들기

Python 3.10 이상, `pip install -r sim/requirements.txt`

```bash
cd sim
python terminal_sim.py && python calibrate_current.py && python export_viz.py 0 && python check_terminal.py   # 가상 터미널 하루 → viz/data.js
python packing_sim.py 30            # 적재 모의실험 (약 7분) → results/packing_*.json
python effect_model.py              # 기대효과 계산 → results/effect_model.json
python make_tables.py                # 결과 파일에서 비교 표 뽑기
python demo_tests.py                # 검증 페이지 자료 → demo/tests_data.js
python ../tools/build_routes.py     # 배송 경로 다시 계산 (OpenStreetMap 자료를 받아 옴, scipy 필요) → ops/routes_data.js
```

데이터가 만들어지는 길

```text
sim/terminal_sim.py ─ export_viz.py ─→ viz/data.js ─ viz/stage.js(셀 동시 담기 일정) ─→ ops · driver · twin
OpenStreetMap ─ tools/build_routes.py ─→ ops/routes_data.js(기사별 정류장 · 순서 · 도로 거리) ─→ ops · driver
sim/demo_tests.py ─→ demo/tests_data.js(스트레스 시험 · 손익분기 · 민감도) ─→ demo/verify.html
카카오모빌리티 길찾기 ─ ops/api/route.mjs(중계) ─→ ops/live.js(교통 반영 도착 예정 · 순서 다시 짜기)
```

`viz/data.js` 나 `ops/routes_data.js` 를 다시 만들었으면 `npm test` 로 두 파일의 기사 수 · 상자 수가 서로 맞는지 확인합니다.

## 배포

시연 사이트는 Vercel 에 정적 파일과 서버 함수 하나(`api/route.js` = `ops/api/route.mjs`)로 올라가 있습니다.

1. `npx vercel login` 으로 한 번 로그인합니다.
2. `npm run deploy:dry` 로 올라갈 파일을 확인합니다. 임시 폴더 `readybox-ops` 에 화면 파일만 모읍니다(개발 도구 · 모의실험 · 문서 · 큰 영상은 빠짐).
3. `npm run deploy` 로 올립니다. 처음에는 폴더 이름(`readybox-ops`)으로 Vercel 프로젝트가 만들어지고, 그 연결 정보(`.vercel`)가 임시 폴더에 남아 다음부터 같은 프로젝트로 올라갑니다.
4. 길찾기를 켜려면 Vercel 프로젝트의 환경 변수에 `KAKAO_REST_KEY` 를 넣고 다시 배포합니다. 카카오 JavaScript 키의 도메인에 배포 주소도 등록합니다.

길찾기 중계(`/api/route`)의 보호 장치

- 서비스 지역(인천 미추홀구 둘레) 밖 좌표와 점이 많은 요청(경로 40개 · 시간표 20개 초과)은 카카오를 부르기 전에 거절합니다.
- 다른 사이트의 화면에서 온 브라우저 요청(Origin 이 다른 요청)은 거절합니다.
- 요청자별 · 전체 빈도 상한(1분)이 있습니다. 서버 인스턴스의 메모리로 세는 것이라 완전하지 않습니다. 공개 주소에서 키를 계속 켜 둘 때는 Vercel 방화벽의 빈도 제한을 함께 쓰는 것이 좋습니다.

## 지금 상태

화면에 보이는 값의 성격

| 성격 | 무엇 |
|---|---|
| 모의실험 | 가상 터미널(기사 120명 · 택배 25,000개 · 간선 17대 · 셀 20개)의 하루. 화면은 씨앗 0 한 번 실행 값이라 30회 평균(160분 → 54.5분)과 조금 다름. 배치는 실측 도면이 아닌 가상 배치 |
| 계산 | 배송 경로(OSM 도로망에서 계산한 순서 · 거리), 기대효과(`sim/effect_model.py`). 화면의 '분류 · 상차 2.6시간 → 0.8시간(−70%)'은 발표 기준 수치(기사 설문 + 모의 운영) |
| 연출 | 셀 20개가 동시에 담는 일정(`viz/stage.js`), 로봇 상태 · 이슈 기록 · 고객 요청 메모 · 지점 이름, 트윈의 로봇 · 택배 세부 움직임, 기사 앱 실시간 모드의 '늘 배송 중' |
| 실제 | 배송 권역의 도로 · 건물(인천 미추홀구 용현 · 주안 · 학익동, OpenStreetMap), 카카오 교통 정보(키가 있을 때) |

알려진 한계

- 현장 실증 전입니다. 하차 로봇 · 격자 로봇 처리 속도, 무빙 플로어의 1톤 탑차 적용(개조 비용 · 짐칸 높이 손실), 1톤급 AMR 은 확인이 필요한 가정입니다.
- 터미널 모의실험에서 레디박스 기사는 카세트가 준비된 시각에 맞춰 온다고 가정합니다(현행은 조별 출근). 같은 출근 조건으로 다시 비교한 값은 `demo/verify.html` 에 있습니다.
- 기사 앱의 신고 · 처리 기록은 서버 없이 같은 기기의 브라우저 저장소로만 오갑니다. 로그인도 입력을 확인하지 않는 껍데기입니다.
- 운영 관리 화면의 시각은 시연용 타임라인이고 실시간이 아닙니다(기사 앱만 실제 시각).
- 트윈에 2회전 빈 묶음 회수 장면이 아직 없습니다.

할 일

- [ ] 현장에서 잴 것: 대기 · 선별 · 상차 분리 시간, 1톤 차 적재율, 실제 상자 크기, 로봇 견적
- [ ] 카세트로 나눴을 때의 적재량 다시 계산 (지금은 한 덩어리 기준)
- [ ] 트윈: 2회전 빈 묶음 회수, 묶음을 빈 도크로 보내는 운용
- [ ] 실제 휴대폰에서 카카오내비 실행 · 음성 안내 확인
