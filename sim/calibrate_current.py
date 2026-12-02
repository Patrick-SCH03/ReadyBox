"""현행 모형 보정.

현장 보도 값 세 개에 맞도록, 근거가 없는 값(상자 취급 시간, 출근 방식, 1회전에 싣는 차수)을 격자로 훑음.
보정은 맞춘 것이지 검증한 것이 아님. 같은 보도 값으로 결과를 다시 확인하면 순환이 됨.
실행: python calibrate_current.py [씨앗 수=8]
"""
import itertools
import json
import sys
from pathlib import Path

import numpy as np

import terminal_sim as T
from terminal_spec import clock

# (목표, 허용 폭, 근거). 시각은 07:00 기준 분.
TARGETS = {
    "터미널에서 쓴 시간(분)": (183, 30,
        "분류·레일 대기 하루 약 3시간 3분 (2026.8, 기사 20명 4주 기록, 18번). 휠소터 도입 뒤 분류 약 3시간 (데일리안 2018.8)"),
    "1회전 출차": (150, 30,
        "1차 출발 09:30~10:00 (가산동 2017, 05번). 분류 거부 때 09시 출근·11시 출발이 평소보다 2시간 늦음 (아주경제 2021.6) → 평소 09시"),
    "배송 종료": (630, 60,
        "250~300개 처리 시 보통 17~18시, 늦어도 19시 (바이라인 2019.5)"),
    "1회전 물량 비중(%)": (37.5, 10,
        "1차 약 120개, 2차 약 200개 (바이라인 2019.5)"),
}
CHECK_ONLY = {}

GRID = {
    "handle_sec": list(range(10, 75, 5)),
    "arrive_mode": ["shift", "all07"],
    "trip1_waves": [1, 2],
}


def score(cur):
    return sum(((cur[k] - t) / tol) ** 2 for k, (t, tol, _) in TARGETS.items())


def main():
    seeds = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    base = T.Params()
    rows = []
    for hs, am, tw in itertools.product(*GRID.values()):
        p = T.with_(base, handle_sec=float(hs), arrive_mode=am, trip1_waves=tw)
        o = T.experiment(p, seeds)["현행"]
        rows.append({"handle_sec": hs, "arrive_mode": am, "trip1_waves": tw,
                     "score": score(o), **{k: o[k] for k in list(TARGETS) + list(CHECK_ONLY)}})
    rows.sort(key=lambda r: r["score"])

    print(f"== 보정 격자 {len(rows)}개 (씨앗 {seeds}개 평균), 점수 낮은 순 상위 10 ==")
    print(f"{'취급(초)':>7}{'출근':>7}{'1회전 차수':>9}{'점수':>7}{'터미널(분)':>10}{'1회전 출차':>10}{'배송 종료':>9}{'1회전 비중':>10}")
    for r in rows[:10]:
        print(f"{r['handle_sec']:>7}{r['arrive_mode']:>8}{r['trip1_waves']:>8}{r['score']:>9.2f}"
              f"{r['터미널에서 쓴 시간(분)']:>10.0f}{clock(r['1회전 출차']):>11}{clock(r['배송 종료']):>11}"
              f"{r['1회전 물량 비중(%)']:>10.0f}%")

    fits = [r for r in rows if all(abs(r[k] - t) <= tol for k, (t, tol, _) in TARGETS.items())]
    print(f"\n== 네 목표를 모두 허용 폭 안에서 맞추는 설정: {len(fits)}개 ==")
    for r in fits:
        print(f"  취급 {r['handle_sec']}초, 출근 {r['arrive_mode']}, 1회전 차수 {r['trip1_waves']}, 점수 {r['score']:.2f}")

    best = rows[0]
    print("\n== 가장 잘 맞는 설정과 목표 대조 ==")
    for k, (t, tol, src) in TARGETS.items():
        v = best[k]
        ok = abs(v - t) <= tol
        fmt = (lambda x: f"{x:.0f}분") if "(분)" in k else (lambda x: f"{x:.0f}%") if "(%)" in k else clock
        unit = "%p" if "(%)" in k else "분"
        print(f"{'맞음' if ok else '벗어남'}  {k}: 모의 {fmt(v)} / 목표 {fmt(t)} ±{tol}{unit}  ({src})")
    for k, (t, src) in CHECK_ONLY.items():
        print(f"참고  {k}: 모의 {best[k]:.0f}% / 보도 {t:.1f}%  ({src})")

    # 2020 관찰과 크기 비교: 3시간 22분 / 215개
    print(f"\n크기 비교: 보정 취급 {best['handle_sec']}초/개 vs 2020 관찰 인수·정리 3시간 22분 ÷ 215개 = {202*60/215:.0f}초/개")

    out = Path(__file__).parent / "results" / "calibration.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({"seeds": seeds, "targets": {k: list(v) for k, v in TARGETS.items()},
                               "check_only": {k: list(v) for k, v in CHECK_ONLY.items()},
                               "grid": GRID, "fits": fits, "rows": rows}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"저장: {out}")


if __name__ == "__main__":
    main()
