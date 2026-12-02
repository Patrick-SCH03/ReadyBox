"""경로 길이를 정해 두고, 방식별로 실리지 못한 개수의 비율을 본다 (모의실험 보조).

실행: python online_curve.py   →  results/online_curve.json
"""
import json
from pathlib import Path

import numpy as np

import packing_sim as ps

NAMES = ["A1 구역 5개 순서", "B0 오는 대로(순서 무시)", "B1 오는 대로+구역 자리 미리 나눔(오차 0)",
         "B2 오는 대로+구역 자리 미리 나눔(오차 20%)"]
LENGTHS = (150, 200, 250)   # 경로 길이(상자 수)
SEEDS = 30


def main():
    out = []
    for name in NAMES:
        pol = ps.POLICIES[name]
        for n in LENGTHS:
            miss = []
            for seed in range(SEEDS):
                route = ps.gen_route(seed)
                r = ps.run_policy(route, n, pol, seed)
                miss.append(1 - r["parcels"] / n)
            m = np.array(miss) * 100
            out.append({"policy": name, "n": n, "miss_pct_mean": round(float(m.mean()), 2),
                        "miss_pct_sd": round(float(m.std(ddof=1)), 2),
                        "all_placed_share": round(float((m == 0).mean()), 2)})
            print(f"{name:<34} {n}개: 못 실린 비율 {m.mean():5.2f}% (±{m.std(ddof=1):.2f}), "
                  f"전량 적재된 경우 {int((m == 0).sum())}/{SEEDS}")
    with open(Path(__file__).parent / "results" / "online_curve.json", "w", encoding="utf-8", newline="\n") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)


# 가져오기만 해도 30회 모의실험이 도는 일이 없게 함
if __name__ == "__main__":
    main()
