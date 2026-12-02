<div align="center">

# 📦 ReadyBox

**택배 서브터미널 미리 담기 로봇 서비스 · 기획부터 시연까지**

기사가 출근하기 전에 로봇이 배송 순서대로 카세트에 담아 두고, 묶음째 탑차에 실어 주는 서비스입니다.<br>
서비스 소개 · 운영 관리 콘솔 · 배송 기사 앱 · 3D 디지털 트윈과, 그 바탕이 되는 모의실험을 직접 만들었습니다.

🔗 **[시연 사이트](https://readybox-ops.vercel.app)** · [운영 관리](https://readybox-ops.vercel.app/ops/login.html) · [배송 기사 앱](https://readybox-ops.vercel.app/driver/) · [3D 디지털 트윈](https://readybox-ops.vercel.app/twin/)

[![CI](https://github.com/Patrick-SCH03/ReadyBox/actions/workflows/ci.yml/badge.svg)](https://github.com/Patrick-SCH03/ReadyBox/actions/workflows/ci.yml)
![JavaScript](https://img.shields.io/badge/JavaScript-빌드_없는_정적_웹-F7DF1E?logo=javascript&logoColor=black)
![three.js r160](https://img.shields.io/badge/three.js-r160-000000?logo=threedotjs)
![Python 3.10+](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)
![Kakao Maps · Mobility](https://img.shields.io/badge/Kakao-Maps_·_Mobility-FFCD00?logo=kakao&logoColor=black)
![Vercel](https://img.shields.io/badge/Vercel-배포-000000?logo=vercel)

**3D 디지털 트윈** — 하차 로봇 → 셀의 격자 로봇이 카세트에 담기 → 묶음째 탑차에 상차

<img src=".github/assets/flow.webp" width="760" alt="디지털 트윈: 하차 로봇, 셀 격자 로봇, 카세트 묶음 일괄 상차">

</div>

---

## 📌 한눈에

| | |
|---|---|
| **문제** | 택배 기사는 하루 약 3시간을 터미널에서 자기 택배를 골라내고, 배송 순서로 정리하고, 하나씩 싣는 데 씁니다 (관찰 2020: 인수 · 정리 3시간 22분) |
| **해결** | 기사가 오기 전에 로봇이 배송 구역 5개 순서로 카세트 5개에 담아 두고, 기사가 도크에 차를 대면 묶음째 짐칸으로 넣습니다 |
| **만든 것** | 서비스 소개 페이지, 운영 관리 콘솔(8개 화면), 배송 기사 앱(모바일 웹), 3D 디지털 트윈, 가상 터미널 · 적재 모의실험 |
| **기대효과** | 가상 터미널(기사 120명 · 하루 25,000개) 모의실험에서 기사가 터미널에서 쓰는 시간 160분 → 54.5분 |
| **성격** | 3인 팀 프로젝트 (2026-11 ~ 12). 실제 운영 서비스가 아닌 시연물이며 수치는 모의실험 · 계산 값입니다 |

<p align="center">
  <img src="landing/img/ops_dash.webp" width="49%" alt="운영 관리 콘솔 대시보드">
  <img src="landing/img/ops_map.webp" width="49%" alt="배송 경로 화면">
</p>
<p align="center"><sub>운영 관리 콘솔 — 공정 흐름과 병목을 보는 대시보드(왼쪽), 실제 도로망 위의 배송 경로와 차량 120대(오른쪽, 지도 © Kakao)</sub></p>

## 🧩 시스템 구조

```mermaid
flowchart LR
  subgraph 자료
    SIM[가상 터미널 모의실험<br/>Python]
    OSM[OpenStreetMap<br/>도로 · 건물]
    KAKAO[카카오 길찾기<br/>실시간 교통]
  end
  subgraph 계산
    DATA[하루치 데이터<br/>상자 25,000 · 기사 120]
    STAGE[셀 동시 담기 일정]
    ROUTE[배송 경로<br/>순서 · 구역 5개]
    API[길찾기 중계<br/>서버 함수]
  end
  subgraph 화면
    OPS[운영 관리 콘솔]
    DRV[배송 기사 앱]
    TWIN[3D 디지털 트윈]
    LAND[서비스 소개]
  end
  SIM --> DATA --> STAGE
  OSM --> ROUTE
  KAKAO --> API
  STAGE --> OPS & DRV & TWIN
  ROUTE --> OPS & DRV
  API --> OPS & DRV
  TWIN -- 가상 CCTV --> OPS
  TWIN -- 영상 · 그림 --> LAND
```

- 화면은 **빌드 과정 없는 정적 HTML · CSS · JavaScript** 입니다. 모의실험이 만든 하루치 데이터 하나를 운영 관리 · 기사 앱 · 트윈이 같이 읽어 **세 화면의 시각과 숫자가 서로 맞습니다.**
- 서버는 카카오 길찾기를 중계하는 함수 하나뿐입니다. API 키는 서버 환경 변수에만 두고 브라우저로 내보내지 않습니다.

## ✨ 핵심 기술

### 3D 디지털 트윈
<p align="center"><img src="landing/img/hero_cells.webp" width="820" alt="셀 20개와 격자 로봇"></p>

모의실험 결과를 그대로 재생하는 가상 터미널입니다. 간선 17대 · 택배 25,000개 · 기사 120명의 하루를 three.js 로 그립니다.

- 택배 · 로봇 · 차량 수만 개를 **InstancedMesh** 로 묶어 그려 노트북 내장 그래픽에서도 부드럽게 돕니다.
- **현행 · 레디박스 · 나란히** 세 가지 모드로 같은 하루를 비교하고, 상자 하나를 따라가는 카메라와 1분 둘러보기를 넣었습니다.
- 녹화 모드에서는 바깥 스크립트가 장면 상태를 한 장씩 정해 그리게 해서, 같은 코드로 **발표 영상과 소개 페이지의 영상**을 뽑습니다 ([둘러보기 영상](twin/readybox_twin_tour.mp4)).

### 운영 관리 콘솔
대시보드 · 셀·로봇 · 기사·출고 · 배송 경로 · 간선·하차 · 현장 CCTV · 이슈 관리 · 리포트 8개 화면으로 터미널의 하루를 봅니다.

- **공정 흐름**: 간선 하차 → 분류 → 카세트 담기 → 출차 → 배송 완료의 누적량과 단계 사이 대기를 보여 주고, 가장 긴 대기를 병목으로 짚습니다.
- **현장 CCTV**: 디지털 트윈을 가상 카메라 6대 시점으로 띄워 타임라인 시각과 맞춥니다.
- **고장 시험**: 셀 하나가 멈췄을 때 그 셀의 담기 일정을 다시 계산해 어느 기사의 출차가 얼마나 늦어지는지 보여 줍니다.
- 모든 화면이 주소에 시각 · 셀 · 기사를 담아, 링크 하나로 같은 장면을 다시 열 수 있습니다.

### 배송 경로 — 실제 도로망 위에서 계산
인천 미추홀구(용현 · 주안 · 학익동)의 OpenStreetMap 도로 · 건물로 기사 120명의 정류장 1,896곳과 방문 순서를 계산했습니다.

- 일방통행 · 회전 제한을 넣은 **방향 그래프**에서 구간 이동 시간을 구하고, 좌회전 · 우회전 · 유턴 비용을 따로 줍니다.
- 정류장이 12곳 이하인 회전은 **동적계획(Held-Karp)으로 가장 짧은 순서**를 정확히 구하고, 그보다 많으면 2-opt 로 다듬습니다.
- 순서를 **배송 구역 5개로 잘라 카세트 5개와 맞춥니다.** 문 쪽 카세트가 먼저 가는 구역이 됩니다.
- 기사 사이에 정류장을 다시 나눠 전체 이동 시간을 133.7 → 119.6시간(−10.5%)으로 줄였고, 카카오 길찾기 결과와 비교해 모델을 보정했습니다.

### 배송 기사 앱
<p align="center">
  <img src="landing/img/app_route.webp" width="260" alt="기사 앱 경로 화면">
  &nbsp;&nbsp;
  <img src="landing/img/app_cas.webp" width="260" alt="기사 앱 카세트 화면">
</p>
<p align="center"><sub>경로 화면(지도 © Kakao)과 카세트 화면</sub></p>

설치 없이 여는 모바일 웹 앱입니다. 오늘 할 일 · 경로 · 카세트 · 정류장 처리를 한 손으로 다룹니다.

- **실시간 교통**: 카카오 길찾기로 정류장별 도착 예정을 다시 계산하고, 길이 막히면 **카세트 구역 순서를 지키는 범위에서 방문 순서를 다시 짜** 제안합니다 (동적계획, 전수 비교로 검증).
- **카카오내비 연동**: 버튼 하나로 다음 정류장 길안내를 시작합니다.
- **이번 집 칸 안내**: 정류장에 도착하면 그 집 상자가 든 카세트 칸을 화면과 음성으로 알려 줍니다.
- 미배송 사유 기록 · 되돌리기, 센터에 문제 알리기(운영 관리의 이슈 관리에 표시), 하루 요약.

### 모의실험과 검증
화면의 숫자는 지어낸 값이 아니라 모의실험에서 나옵니다.

- **가상 터미널**: 간선 도착 → 하차 → 분류 → 담기 → 출차 → 배송을 이산 사건으로 돌려 현행 방식과 비교합니다 (30회 평균, 기사 터미널 체류 160분 → 54.5분).
- **적재 모의실험**: 내리는 순서를 지키면서 얼마나 담기는지 3차원 적재로 비교해 설계를 정했습니다. 구역 순서 256.9개 대 집 주소 순서 210.5개(+22%), 다 모은 뒤 계산 274.8개 대 오는 대로 214.7개(+28%).
- **스트레스 시험**: 물량 +32% · 담는 능력 −25% · 간선 지연에서의 변화와 손익분기 처리량을 [검증 페이지](https://readybox-ops.vercel.app/demo/verify.html)에 정리했습니다.
- 데이터 파일끼리 기사 수 · 상자 수 · 시각이 맞는지 단위 시험으로 확인합니다.

## 📁 저장소 구조

```text
landing/    서비스 소개 페이지 (반응형, 작동 방식 스크롤 영상, 절감 시간 계산)
ops/        운영 관리 콘솔 · 배송 경로 화면 · 길찾기 중계 서버 함수
driver/     배송 기사 앱 (모바일 웹)
twin/       3D 디지털 트윈 (three.js) · 둘러보기 각본과 영상
demo/       발표 진행 화면 · 검증과 근거 페이지
viz/        모의실험 결과 데이터 · 셀 동시 담기 일정
sim/        가상 터미널 · 적재 모의실험 · 기대효과 계산 (Python)
tools/      로컬 서버 · 시험 · 배포 · 화면과 영상 뽑기 · 배송 경로 계산
```

실행 방법 · 설정 · 지금 상태와 한계는 [운영 문서](OPERATIONS.md)에 정리했습니다.

```bash
npm start    # http://localhost:8090 — Node.js 20 이상, 설치할 것 없음
```

## 👥 팀

| | | |
|:---:|:---:|:---:|
| [<img src="https://github.com/Patrick-SCH03.png" width="80"><br>**Patrick-SCH03**](https://github.com/Patrick-SCH03) | [<img src="https://github.com/shinhyuk2.png" width="80"><br>**shinhyuk2**](https://github.com/shinhyuk2) | [<img src="https://github.com/lithonhaeun.png" width="80"><br>**lithonhaeun**](https://github.com/lithonhaeun) |

## 📄 출처와 라이선스

- 코드는 [MIT](LICENSE) 라이선스입니다.
- [three.js](https://threejs.org) r160 (MIT) 을 `twin/vendor/` 에 넣었습니다.
- 배송 경로 데이터는 © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors 자료([ODbL](https://opendatacommons.org/licenses/odbl/))로 만들었습니다.
- 지도와 길찾기는 Kakao Maps · Kakao Mobility API 를 씁니다. 화면 그림 속 지도는 © Kakao.
- 'ReadyBox' 는 이 프로젝트의 가칭이며, 화면 속 지점 이름 · 수치 · 기록은 실제 회사와 관계없습니다.
