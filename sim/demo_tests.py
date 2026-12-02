"""발표 시연용 검증 계산: terminal_sim 을 그대로 불러 시나리오를 더 돌리고, 웹 화면이 읽는 파일을 만듦.

새로 더하는 것 (terminal_sim.py 와 결과 파일은 건드리지 않음)
  1. 공정 비교: 레디박스 기사도 현행과 같은 조별 출근(07~10시)으로 와서, 준비가 덜 됐으면 기다림
  2. 담는 능력 손익분기: 담는 자리 수(=시간당 담는 개수)를 줄여 가며 현행보다 나빠지는 지점
  3. 스트레스: 물량 +32%(특수기), 담는 능력 -25%(로봇 고장 등), 둘 다, 간선 지연(차의 30%가 10~40분 늦음)
  4. 반복 분포: 씨앗 30개의 평균 · 5~95% 범위 · 최솟값 · 최댓값
기존 결과(민감도 11개, 적재 모의, 보정)는 sim/results 의 값을 그대로 옮겨 담음.

실행: python demo_tests.py [씨앗 수=30]   →  results/demo_tests.json, ../demo/tests_data.js
"""
import heapq
import json
import sys
from pathlib import Path

import numpy as np

import terminal_sim as T

HERE = Path(__file__).parent
OUT_JSON = HERE / "results" / "demo_tests.json"
OUT_JS = HERE.parent / "demo" / "tests_data.js"


# ---------------------------------------------------------------- 바꾼 부품

def unload_delayed(p, rng, trunk, trunk_wave, share, lo, hi):
    """간선차의 share 비율이 lo~hi분 늦게 도착. 나머지는 terminal_sim.unload 와 같음."""
    n_trunks = len(trunk_wave)
    late = np.where(rng.random(n_trunks) < share, rng.uniform(lo, hi, n_trunks), 0.0)
    counts = np.bincount(trunk, minlength=n_trunks)
    free = [(0.0, k) for k in range(p.docks)]
    heapq.heapify(free)
    start, end = np.empty(n_trunks), np.empty(n_trunks)
    for t in np.argsort(trunk_wave * p.wave_gap + late, kind="stable"):   # 먼저 온 차부터 도크에
        arrive = trunk_wave[t] * p.wave_gap + late[t]
        dock_free, k = heapq.heappop(free)
        start[t] = max(arrive, dock_free)
        end[t] = start[t] + rng.uniform(p.unload_lo, p.unload_hi) * counts[t] / p.per_trunk
        heapq.heappush(free, (end[t], k))
    release = np.empty(len(trunk))
    for t in range(n_trunks):
        idx = np.flatnonzero(trunk == t)
        release[idx] = start[t] + (np.arange(1, len(idx) + 1) / len(idx)) * (end[t] - start[t])
    return release, start, end


def readybox_same_arrival(p, rb, ready):
    """공정 비교: 레디박스 기사도 현행과 같은 출근 시각에 와서, 카세트가 덜 찼으면 기다렸다가 받음."""
    rows = []
    last1 = p.trip1_waves - 1
    for d in range(p.drivers):
        n1, n2 = rb[d, 7], rb[d, 8]
        arrive = T.driver_arrival(p, d)
        dep1 = max(arrive, ready[last1, d]) + p.handover_min
        back = dep1 + n1 * p.deliver_min
        dep2 = max(back, ready[p.waves - 1, d]) + p.handover_min
        end = dep2 + n2 * p.deliver_min
        rows.append((arrive, dep1, back, dep2, end, (dep1 - arrive) + (dep2 - back), 0.0, n1, n2))
    return np.array(rows)


def run_case(p, seed, delay=None):
    """한 번 실행 → 현행 · 레디박스(호출) · 레디박스(같은 출근) 기사 기록."""
    rng = np.random.default_rng(seed)
    driver, trunk, trunk_wave = T.make_workload(p, rng)
    wave = trunk_wave[trunk]
    if delay:
        release, _, _ = unload_delayed(p, rng, trunk, trunk_wave, *delay)
    else:
        release, _, _, _ = T.unload(p, rng, trunk, trunk_wave)
    sorted_at = T.sort_parcels(p, release)
    cur, _ = T.handover_current(p, driver, wave, sorted_at)
    rb, _, _, fill_end, ready = T.handover_readybox(p, driver, wave, sorted_at)
    return {"현행": cur, "레디박스": rb, "레디박스(같은 출근)": readybox_same_arrival(p, rb, ready), "담기 종료": fill_end}


# ---------------------------------------------------------------- 요약

def side_stats(a):
    c = {k: a[:, i] for i, k in enumerate(T.COLS)}
    return {
        "터미널": float(c["at_terminal"].mean()),
        "터미널_상위10": float(np.percentile(c["at_terminal"], 90)),
        "출차1": float(c["dep1"].mean()),
        "배송끝": float(c["end"].mean()),
        "배송끝_최대": float(c["end"].max()),
        "2회전대기": float(np.maximum(0, (c["dep2"] - c["back"])).mean()),
    }


def experiment(p, seeds, delay=None):
    """씨앗마다 요약 → 항목별 평균 · 5% · 95% · 최소 · 최대."""
    per = []
    for s in range(seeds):
        r = run_case(p, s, delay)
        per.append({k: side_stats(v) for k, v in r.items() if k != "담기 종료"} | {"담기종료": float(r["담기 종료"])})
    out = {}
    for side in ("현행", "레디박스", "레디박스(같은 출근)"):
        out[side] = {}
        for k in per[0][side]:
            v = np.array([x[side][k] for x in per])
            out[side][k] = {"평균": float(v.mean()), "p5": float(np.percentile(v, 5)), "p95": float(np.percentile(v, 95)),
                            "최소": float(v.min()), "최대": float(v.max())}
    v = np.array([x["담기종료"] for x in per])
    out["담기종료"] = {"평균": float(v.mean()), "p5": float(np.percentile(v, 5)), "p95": float(np.percentile(v, 95))}
    return out


def main():
    seeds = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    base = T.Params()
    print(f"씨앗 {seeds}개")

    # 1·4. 기준 (분포 포함) — 공정 비교는 같은 실행 안에 들어 있음
    res = {"기준": experiment(base, seeds)}
    b = res["기준"]
    print(f"기준  현행 {b['현행']['터미널']['평균']:.1f}분  레디박스 {b['레디박스']['터미널']['평균']:.1f}분  "
          f"같은 출근 {b['레디박스(같은 출근)']['터미널']['평균']:.1f}분")

    # 3. 스트레스
    peak = int(T.S.get("parcels_peak"))
    stress = {
        "물량 +32% (특수기 33,000건)": (T.with_(base, parcels=peak), None),
        "담는 능력 -25% (로봇 고장 등)": (T.with_(base, fill_per_station_hour=base.fill_per_station_hour * 0.75), None),
        "물량 +32% · 담는 능력 -25%": (T.with_(base, parcels=peak, fill_per_station_hour=base.fill_per_station_hour * 0.75), None),
        "간선 지연 (차 30%가 10~40분)": (base, (0.3, 10, 40)),
        "간선 지연 (차 50%가 20~60분)": (base, (0.5, 20, 60)),
    }
    for name, (p, delay) in stress.items():
        res[name] = experiment(p, seeds, delay)
        r = res[name]
        print(f"{name:<24} 현행 {r['현행']['터미널']['평균']:6.1f}  레디박스 {r['레디박스']['터미널']['평균']:6.1f}  "
              f"범위 {r['레디박스']['터미널']['p5']:.0f}~{r['레디박스']['터미널']['p95']:.0f}")

    # 2. 손익분기: 담는 자리 수 → 시간당 담는 개수
    seeds_be = max(5, seeds // 3)
    be = []
    for n in (7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 20, 25, 34):
        r = experiment(T.with_(base, fill_stations=n), seeds_be)
        be.append({"자리": n, "시간당": n * base.fill_per_station_hour, "현행": r["현행"]["터미널"]["평균"],
                   "레디박스": r["레디박스"]["터미널"]["평균"], "같은출근": r["레디박스(같은 출근)"]["터미널"]["평균"]})
        print(f"  담는 자리 {n:>2} ({n * base.fill_per_station_hour:>5.0f}개/시)  레디박스 {be[-1]['레디박스']:6.1f}  현행 {be[-1]['현행']:6.1f}")

    # 기존 결과 옮기기
    R = HERE / "results"
    ts = json.loads((R / "terminal_sim.json").read_text(encoding="utf-8"))
    sens = [{"이름": k, "현행": v["현행"]["터미널에서 쓴 시간(분)"], "레디박스": v["레디박스"]["터미널에서 쓴 시간(분)"]}
            for k, v in ts["results"].items()]
    pack = json.loads((R / "packing_summary.json").read_text(encoding="utf-8"))
    packing = [{"방식": x["policy"], "개수": x["n_safe_mean"], "개수_sd": x["n_safe_sd"], "적재율": x["fill_full_mean"], "적재율_sd": x["fill_full_sd"]}
               for x in pack if "small_share" in x and abs(x["small_share"] - 0.85) < 1e-9]
    online = json.loads((R / "online_curve.json").read_text(encoding="utf-8"))
    cal = json.loads((R / "calibration.json").read_text(encoding="utf-8"))
    calib = {"목표": {k: v[0] for k, v in cal["targets"].items()}, "근거": {k: v[2] for k, v in cal["targets"].items()},
             "고른값": cal["fits"][0], "격자": [{"취급초": r["handle_sec"], "도착": r["arrive_mode"], "1회전차수": r["trip1_waves"],
                                          "터미널": r["터미널에서 쓴 시간(분)"], "점수": r["score"]} for r in cal["rows"]]}

    payload = {"씨앗": seeds, "손익분기_씨앗": seeds_be, "params": base.__dict__, "결과": res, "손익분기": be,
               "민감도": sens, "민감도_씨앗": ts["seeds"], "적재": packing, "온라인": online, "보정": calib}
    OUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=1, default=list), encoding="utf-8")
    OUT_JS.write_text("// sim/demo_tests.py 가 만든 파일. 손으로 고치지 말 것\nwindow.RB_TESTS = "
                      + json.dumps(payload, ensure_ascii=False, default=list) + ";\n", encoding="utf-8")
    print(f"저장: {OUT_JSON}\n저장: {OUT_JS}")


if __name__ == "__main__":
    main()
