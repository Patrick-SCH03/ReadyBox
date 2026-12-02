"""가상 센터 화면(viz/index.html)이 읽을 데이터를 만듦.

씨앗 하나로 하루를 돌려 상자·간선차·기사별 시각을 viz/data.js에 씀.
실행: python export_viz.py [씨앗=0]
"""
import json
import sys
from pathlib import Path

import numpy as np

import terminal_sim as T
import terminal_spec as S

FILL_OPTIONS = (17, 25)       # 화면에서 고를 수 있는 담는 자리 수


def r1(a):
    return [round(float(x), 1) for x in a]


def rows_to_dict(rows):
    return {k: r1(rows[:, i]) for i, k in enumerate(T.COLS) if k not in ("n1", "n2")} | {
        "n1": [int(x) for x in rows[:, 7]], "n2": [int(x) for x in rows[:, 8]]}


def main():
    seed = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    base = T.Params()
    r = T.run(base, seed)

    readybox = {}
    for k in FILL_OPTIONS:
        rk = T.run(T.with_(base, fill_stations=k), seed)
        assert np.array_equal(rk["sorted_at"], r["sorted_at"]), "같은 씨앗이면 물량이 같아야 함"
        readybox[str(k)] = {
            "drivers": rows_to_dict(rk["readybox"]),
            "filled": r1(rk["filled"]),
            "fill_end": round(float(rk["fill_end"]), 1),
            "summary": T.summarize(rk)["레디박스"],
        }

    summ = T.summarize(r)
    data = {
        "seed": seed,
        "params": {k: (list(v) if isinstance(v, tuple) else v) for k, v in base.__dict__.items()},
        "spec": S.as_table(),
        "parcels": {
            "driver": [int(x) for x in r["driver"]],
            "wave": [int(x) for x in r["wave"]],
            "release": r1(r["release"]),
            "sorted": r1(r["sorted_at"]),
            "loaded": r1(r["loaded"]),
        },
        "trunks": {
            "wave": [int(x) for x in r["trunk_wave"]],
            "arrive": r1(r["trunk_wave"] * base.wave_gap),
            "start": r1(r["unload_start"]),
            "end": r1(r["unload_end"]),
            "dock": [int(x) for x in r["dock"]],
            "count": [int(x) for x in np.bincount(r["trunk"], minlength=len(r["trunk_wave"]))],
        },
        "wave_close": r1(r["wave_close"]),
        "current": {"drivers": rows_to_dict(r["current"]), "summary": summ["현행"]},
        "readybox": readybox,
        "day": {k: summ[k] for k in ("간선 대수", "하차 종료", "분류 종료")},
    }
    out = Path(__file__).resolve().parent.parent / "viz" / "data.js"
    out.parent.mkdir(exist_ok=True)
    out.write_text("window.TERMINAL_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n",
                   encoding="utf-8")
    print(f"저장: {out} ({out.stat().st_size / 1e6:.2f} MB), 씨앗 {seed}")
    print(f"현행 터미널 {summ['현행']['터미널에서 쓴 시간(분)']:.0f}분, "
          + ", ".join(f"레디박스 {k}자리 {v['summary']['터미널에서 쓴 시간(분)']:.0f}분" for k, v in readybox.items()))


if __name__ == "__main__":
    main()
