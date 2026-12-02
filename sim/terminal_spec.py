"""가상 서브터미널 사양.

값마다 등급과 근거를 붙임. 근거 번호는 가상 터미널 사양서(저장소에 싣지 않음)의 출처 번호임.
  보도: 기사·논문·제원표에 적힌 값
  계산: 보도 값끼리 나누거나 곱한 값
  가정: 근거 자료가 없어 정한 값 (현장 확인 전까지 바꿔 가며 봄)
  보정: 근거가 없는 값을 보도 값(출차 시각, 터미널 시간 등)에 맞춰 정한 값. 맞춘 것이지 검증한 것이 아님
"""
from dataclasses import dataclass, field, asdict


@dataclass(frozen=True)
class Value:
    v: float
    grade: str   # 보도 / 계산 / 가정
    note: str


# 기준 모델: CJ대한통운 강서 B터미널 (인천 계양구), 2017년 값
SPEC = {
    # 물량과 사람
    "parcels_per_day": Value(25_000, "보도", "평소 하루 물량 [1]"),
    "parcels_peak": Value(33_000, "보도", "특수기 최대 [1]"),
    "drivers": Value(120, "보도", "기사 120여 명 [1]"),
    "driver_volume_cv": Value(0.13, "가정", "기사별 물량 편차. 미국 자료 표준편차 31/평균 238.5 [11]"),

    # 간선
    "parcels_per_trunk": Value(1_500, "보도", "11톤 한 대 약 1,500상자 [4]"),
    "unload_min_lo": Value(30, "보도", "1,500상자 차량 하차 30~40분 [4]"),
    "unload_min_hi": Value(40, "보도", "1,500상자 차량 하차 30~40분 [4]"),
    "waves": Value(3, "보도", "아침 도착 뒤 오전 중 두세 번 더 들어옴 [1]"),
    "wave_gap_min": Value(90, "가정", "차수 간격. 07:00, 08:30, 10:00"),
    "docks": Value(3, "계산", "휠소터 능력 8,000 ÷ 차량당 하차 속도 약 2,625 [19번 6절]"),

    # 분류기
    "sorter_per_hour": Value(8_000, "보도", "휠소터 시간당 8,000상자 (원문 미확인) [2]"),

    # 기사 인수 (현행)
    "shift_starts_min": Value(0, "보도", "기사 조별 출근 07·08·09·10시 [7]. 값은 코드의 SHIFT_STARTS"),
    "handle_sec_per_box": Value(45, "보정", "기사가 상자 하나를 찾아 집고 스캔하고 싣는 시간. 국내 실측 없음. 보도 목표 4개를 모두 맞추는 유일한 값 (calibrate_current.py). 2020 관찰 56초/개와 같은 크기"),
    "trip1_waves": Value(1, "보정", "1회전에 싣는 차수 수. 1차 약 120개·2차 약 200개 보도 [7]에 맞춤"),
    "deliver_min_per_box": Value(2.04, "계산", "배송 7시간 19분 ÷ 215개 (백희정·전용일 2021)"),

    # 레디박스 (미리 담기)
    "plan_min": Value(5, "가정", "차수 마감 뒤 배치 계산 시간"),
    "fill_stations": Value(17, "계산", "담는 자리 수. 분류도우미 120 ÷ 7.2 = 17명 [6]"),
    "fill_per_station_hour": Value(300, "가정", "자리당 시간당 담는 개수 (개당 12초)"),
    "handover_min": Value(5, "가정", "기사가 컨테이너를 넘겨받는 시간"),
}

# 07:00을 0분으로 둠
SHIFT_STARTS = (0, 60, 120, 180)   # 보도 [7]. 조별 인원은 고르게 나눔 (가정)
DAY_START_CLOCK = 7 * 60
SORTER = "wheel"                   # 기준 모델은 휠소터 [1]
ARRIVE_MODE = "shift"              # shift: 07~10시 조별 출근 [7] / all07: 전원 07시


def get(name):
    return SPEC[name].v


def as_table():
    return [{"name": k, **asdict(v)} for k, v in SPEC.items()]


def clock(minute):
    """07:00 기준 분 → 'HH:MM'."""
    m = int(round(DAY_START_CLOCK + minute))
    return f"{m // 60:02d}:{m % 60:02d}"
