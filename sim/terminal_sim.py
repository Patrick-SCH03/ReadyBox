"""가상 서브터미널 시뮬레이션.

흐름: 간선 도착(차수) → 도크에서 하차 → 휠소터 → 기사 인수.
인수는 두 방식으로 계산함.
  현행: 기사가 자기 앞에 쌓인 상자를 하나씩 집어 스캔하고 실음.
  레디박스: 한 차수분이 다 분류되면 배치를 계산하고 컨테이너에 미리 담아 둠. 기사는 넘겨받기만 함.
분류기 없는 터미널(sorter="none")도 고를 수 있음. 이때 기사는 07시부터 레일 앞에서 자기 상자를 직접 골라냄.

시간 단위는 분이고 07:00이 0분임. 사양 값과 등급은 terminal_spec.py에 있음.
실행: python terminal_sim.py [씨앗 수=30]
"""
import heapq
import json
import sys
from dataclasses import dataclass, replace
from pathlib import Path

import numpy as np

import terminal_spec as S


@dataclass(frozen=True)
class Params:
    parcels: int = int(S.get("parcels_per_day"))
    drivers: int = int(S.get("drivers"))
    driver_cv: float = S.get("driver_volume_cv")
    per_trunk: int = int(S.get("parcels_per_trunk"))
    unload_lo: float = S.get("unload_min_lo")
    unload_hi: float = S.get("unload_min_hi")
    waves: int = int(S.get("waves"))
    wave_gap: float = S.get("wave_gap_min")
    docks: int = int(S.get("docks"))
    sorter: str = S.SORTER                  # wheel / none
    sorter_per_hour: float = S.get("sorter_per_hour")
    arrive_mode: str = S.ARRIVE_MODE        # shift: 07~10시 조별 / all07: 전원 07시
    shift_starts: tuple = S.SHIFT_STARTS
    handle_sec: float = S.get("handle_sec_per_box")
    trip1_waves: int = int(S.get("trip1_waves"))
    deliver_min: float = S.get("deliver_min_per_box")
    plan_min: float = S.get("plan_min")
    fill_stations: int = int(S.get("fill_stations"))
    fill_per_station_hour: float = S.get("fill_per_station_hour")
    handover_min: float = S.get("handover_min")


def with_(p: Params, **change) -> Params:
    return replace(p, **change)


# ---------------------------------------------------------------- 물량 만들기

def make_workload(p: Params, rng):
    """상자마다 담당 기사, 간선차, 차수를 정함."""
    weights = np.clip(rng.normal(1.0, p.driver_cv, p.drivers), 0.3, None)
    driver = rng.choice(p.drivers, size=p.parcels, p=weights / weights.sum())

    n_trunks = int(np.ceil(p.parcels / p.per_trunk))
    order = rng.permutation(p.parcels)            # 어느 간선차에 실리는지는 자료가 없어 무작위
    trunk = np.empty(p.parcels, dtype=np.int64)
    for t, idx in enumerate(np.array_split(order, n_trunks)):
        trunk[idx] = t
    trunk_wave = np.empty(n_trunks, dtype=np.int64)
    for w, ts in enumerate(np.array_split(np.arange(n_trunks), p.waves)):
        trunk_wave[ts] = w
    return driver, trunk, trunk_wave


# ---------------------------------------------------------------- 하차와 분류

def unload(p: Params, rng, trunk, trunk_wave):
    """도크가 비는 대로 간선차를 대고 내림. 상자별 컨베이어 투입 시각과 차별 기록을 돌려줌."""
    n_trunks = len(trunk_wave)
    counts = np.bincount(trunk, minlength=n_trunks)
    free = [(0.0, k) for k in range(p.docks)]
    heapq.heapify(free)
    start = np.empty(n_trunks)
    end = np.empty(n_trunks)
    dock = np.empty(n_trunks, dtype=np.int64)
    for t in range(n_trunks):                      # 차수 순서, 같은 차수 안은 번호 순서
        arrive = trunk_wave[t] * p.wave_gap
        dock_free, k = heapq.heappop(free)
        start[t] = max(arrive, dock_free)
        dur = rng.uniform(p.unload_lo, p.unload_hi) * counts[t] / p.per_trunk
        end[t] = start[t] + dur
        dock[t] = k
        heapq.heappush(free, (end[t], k))

    release = np.empty(len(trunk))
    for t in range(n_trunks):
        idx = np.flatnonzero(trunk == t)
        # 한 차의 상자는 하차 시간 동안 고르게 내려옴
        release[idx] = start[t] + (np.arange(1, len(idx) + 1) / len(idx)) * (end[t] - start[t])
    return release, start, end, dock


def sort_parcels(p: Params, release):
    """상자별로 기사 앞에 닿는 시각을 돌려줌.

    휠소터: 한 줄 대기열. 시간당 sorter_per_hour개.
    분류기 없음: 하차된 상자가 레일을 따라 바로 기사 앞을 지나감. 고르는 일은 기사 취급 시간에 들어감.
    """
    if p.sorter == "none":
        return release.copy()
    s = 60.0 / p.sorter_per_hour                   # 상자 하나에 드는 분
    order = np.argsort(release, kind="stable")
    rel = release[order]
    i = np.arange(len(rel))
    out_sorted = s * (i + 1) + np.maximum.accumulate(rel - s * i)
    out = np.empty_like(out_sorted)
    out[order] = out_sorted
    return out


# ---------------------------------------------------------------- 인수: 현행

def driver_arrival(p: Params, d: int) -> float:
    if p.sorter == "none" or p.arrive_mode == "all07":
        return 0.0                                  # 분류기가 없으면 레일 앞에 있어야 자기 상자를 고름
    return float(p.shift_starts[d % len(p.shift_starts)])


def _load(avail, start, h):
    """상자를 닿은 순서대로 하나씩 처리. (정렬 순서, 상자별 끝난 시각)."""
    o = np.argsort(avail, kind="stable")
    a = np.maximum(avail[o], start)
    i = np.arange(len(a))
    done = h * (i + 1) + np.maximum.accumulate(a - h * i) if len(a) else a
    return o, done


def handover_current(p: Params, driver, wave, sorted_at):
    """기사가 직접 싣는 방식. 기사별 기록과 상자별 실린 시각을 돌려줌."""
    h = p.handle_sec / 60.0
    loaded = np.empty(len(driver))
    rows = []
    for d in range(p.drivers):
        mine = driver == d
        arrive = driver_arrival(p, d)
        idx1 = np.flatnonzero(mine & (wave < p.trip1_waves))
        idx2 = np.flatnonzero(mine & (wave >= p.trip1_waves))
        o1, done1 = _load(sorted_at[idx1], arrive, h)
        loaded[idx1[o1]] = done1
        dep1 = float(done1[-1]) if len(done1) else arrive
        back = dep1 + len(idx1) * p.deliver_min
        o2, done2 = _load(sorted_at[idx2], back, h)
        loaded[idx2[o2]] = done2
        dep2 = float(done2[-1]) if len(done2) else back
        end = dep2 + len(idx2) * p.deliver_min
        at_terminal = (dep1 - arrive) + (dep2 - back)
        handling = (len(idx1) + len(idx2)) * h
        rows.append((arrive, dep1, back, dep2, end, at_terminal, handling, len(idx1), len(idx2)))
    return np.array(rows), loaded


# ---------------------------------------------------------------- 인수: 레디박스

def handover_readybox(p: Params, driver, wave, sorted_at):
    """차수분이 다 분류된 뒤 배치를 계산하고 컨테이너에 미리 담는 방식."""
    cap = p.fill_stations * p.fill_per_station_hour / 60.0     # 분당 담는 개수
    ready = np.zeros((p.waves, p.drivers))
    wave_close = np.zeros(p.waves)
    filled = np.empty(len(driver))
    fill_end = 0.0
    for w in range(p.waves):
        idx = np.flatnonzero(wave == w)
        wave_close[w] = sorted_at[idx].max()
        start = max(wave_close[w] + p.plan_min, fill_end)
        o = idx[np.argsort(driver[idx], kind="stable")]         # 기사 번호 순서로 채움
        filled[o] = start + np.arange(1, len(o) + 1) / cap
        n_dw = np.bincount(driver[idx], minlength=p.drivers)
        ready[w] = start + np.cumsum(n_dw) / cap
        fill_end = ready[w, -1]

    rows = []
    last1 = p.trip1_waves - 1
    for d in range(p.drivers):
        mine = driver == d
        n1 = int((mine & (wave < p.trip1_waves)).sum())
        n2 = int((mine & (wave >= p.trip1_waves)).sum())
        arrive = ready[last1, d]                                # 준비된 시각에 오도록 안내
        dep1 = arrive + p.handover_min
        back = dep1 + n1 * p.deliver_min
        got2 = max(back, ready[p.waves - 1, d])
        dep2 = got2 + p.handover_min
        end = dep2 + n2 * p.deliver_min
        at_terminal = (dep1 - arrive) + (dep2 - back)
        rows.append((arrive, dep1, back, dep2, end, at_terminal, 0.0, n1, n2))
    return np.array(rows), filled, wave_close, fill_end, ready


# ---------------------------------------------------------------- 한 번 실행

COLS = ("arrive", "dep1", "back", "dep2", "end", "at_terminal", "handling", "n1", "n2")


def run(p: Params, seed: int):
    rng = np.random.default_rng(seed)
    driver, trunk, trunk_wave = make_workload(p, rng)
    wave = trunk_wave[trunk]
    release, u_start, u_end, dock = unload(p, rng, trunk, trunk_wave)
    sorted_at = sort_parcels(p, release)
    cur, loaded = handover_current(p, driver, wave, sorted_at)
    rb, filled, wave_close, fill_end, ready = handover_readybox(p, driver, wave, sorted_at)
    return {
        "driver": driver, "trunk": trunk, "wave": wave, "trunk_wave": trunk_wave,
        "release": release, "unload_start": u_start, "unload_end": u_end, "dock": dock,
        "sorted_at": sorted_at, "current": cur, "loaded": loaded,
        "readybox": rb, "filled": filled, "ready": ready,
        "wave_close": wave_close, "fill_end": fill_end,
    }


def summarize(r):
    def side(a):
        c = {k: a[:, i] for i, k in enumerate(COLS)}
        return {
            "터미널에서 쓴 시간(분)": float(c["at_terminal"].mean()),
            "터미널 시간 상위 10%(분)": float(np.percentile(c["at_terminal"], 90)),
            "그중 상자 취급(분)": float(c["handling"].mean()),
            "1회전 출차": float(c["dep1"].mean()),
            "2회전 출차": float(c["dep2"].mean()),
            "배송 종료": float(c["end"].mean()),
            "배송 종료(가장 늦은 기사)": float(c["end"].max()),
            "1회전 물량 비중(%)": float(100 * c["n1"].sum() / (c["n1"].sum() + c["n2"].sum())),
        }
    return {
        "간선 대수": int(len(r["trunk_wave"])),
        "하차 종료": float(r["unload_end"].max()),
        "분류 종료": float(r["sorted_at"].max()),
        "분류기 대기 최대(분)": float((r["sorted_at"] - r["release"]).max()),
        "차수 마감": [float(x) for x in r["wave_close"]],
        "담기 종료": float(r["fill_end"]),
        "현행": side(r["current"]),
        "레디박스": side(r["readybox"]),
    }


def average(summaries):
    def avg(vals):
        if isinstance(vals[0], dict):
            return {k: avg([v[k] for v in vals]) for k in vals[0]}
        if isinstance(vals[0], list):
            return [avg([v[i] for v in vals]) for i in range(len(vals[0]))]
        return float(np.mean(vals))
    return avg(summaries)


def experiment(p: Params, seeds: int):
    return average([summarize(run(p, s)) for s in range(seeds)])


# ---------------------------------------------------------------- 출력

MINUTE_KEYS = ("(분)", "(%)", "간선 대수")


def _fmt(out, indent=0):
    lines = []
    for k, v in out.items():
        pad = "  " * indent
        if isinstance(v, dict):
            lines.append(f"{pad}{k}")
            lines += _fmt(v, indent + 1)
        elif isinstance(v, list):
            lines.append(f"{pad}{k}: " + ", ".join(S.clock(x) for x in v))
        elif any(m in k for m in MINUTE_KEYS):
            lines.append(f"{pad}{k}: {v:.1f}")
        else:
            lines.append(f"{pad}{k}: {S.clock(v)}")
    return lines


VARIANTS = {
    "담는 자리 34": dict(fill_stations=34), "담는 자리 25": dict(fill_stations=25),
    "담는 자리 9": dict(fill_stations=9),
    "취급 -10초": "handle-10", "취급 +10초": "handle+10",
    "차수 간격 60분": dict(wave_gap=60), "차수 간격 120분": dict(wave_gap=120),
    "특수기 33,000건": dict(parcels=int(S.get("parcels_peak"))),
    "도크 2개": dict(docks=2), "기사 100명": dict(drivers=100),
    "분류기 없음": dict(sorter="none"),
}


def variant_params(base: Params, change):
    if change == "handle-10":
        return with_(base, handle_sec=base.handle_sec - 10)
    if change == "handle+10":
        return with_(base, handle_sec=base.handle_sec + 10)
    return with_(base, **change)


def main():
    seeds = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    base = Params()
    results = {"기준": experiment(base, seeds)}
    print(f"== 기준 (씨앗 {seeds}개 평균, 취급 {base.handle_sec:.0f}초, 도착 {base.arrive_mode}) ==")
    print("\n".join(_fmt(results["기준"])))

    for name, change in VARIANTS.items():
        results[name] = experiment(variant_params(base, change), seeds)

    print("\n== 가정값을 바꿨을 때 (분, 시각) ==")
    print(f"{'설정':<16}{'분류종료':>8}{'현행 터미널':>10}{'레디 터미널':>10}{'현행 종료':>9}{'레디 종료':>9}")
    for name, o in results.items():
        print(f"{name:<16}{S.clock(o['분류 종료']):>10}"
              f"{o['현행']['터미널에서 쓴 시간(분)']:>12.0f}{o['레디박스']['터미널에서 쓴 시간(분)']:>12.0f}"
              f"{S.clock(o['현행']['배송 종료']):>11}{S.clock(o['레디박스']['배송 종료']):>11}")

    out_dir = Path(__file__).parent / "results"
    out_dir.mkdir(exist_ok=True)
    payload = {"seeds": seeds, "params": base.__dict__, "spec": S.as_table(), "results": results}
    (out_dir / "terminal_sim.json").write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n저장: {out_dir / 'terminal_sim.json'}")


if __name__ == "__main__":
    main()
