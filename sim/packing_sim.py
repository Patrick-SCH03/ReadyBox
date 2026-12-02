"""레디박스 적재율 모의실험.

1톤 택배차 적재함 안치수(2,830 x 1,670 x 1,810 mm)에 합성 택배 물량을 싣는
방식을 바꿔 가며, 한 경로의 물량을 전부 실을 수 있는 최대 개수와 부피 적재율을 비교한다.

모형: 위에서 내려놓는 높이 지도(heightmap) 방식. 2 cm 격자.
      받침 면적의 75% 이상이 바로 아래 물건(또는 바닥)에 닿아야 놓을 수 있다.
      환경변수 READYBOX_SUPPORT_TOL=1 이면 2 cm 이내 단차도 닿은 것으로 본다(민감도용).
순서 제약: 먼저 내릴 묶음의 물건 앞(문 쪽)과 위에 나중 묶음의 물건이 없어야 한다.

모든 수치는 모의실험 값이다. 상자 규격 분포는 가정이다.
"""
from __future__ import annotations

import json
import math
import os
import sys
import time
from itertools import permutations
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from numba import njit

CELL = 2.0  # cm
L_CM, W_CM, H_CM = 283.0, 167.0, 181.0
if os.environ.get("READYBOX_DIMS"):  # 삽입형 용기처럼 안치수가 다른 경우
    L_CM, W_CM, H_CM = (float(v) for v in os.environ["READYBOX_DIMS"].split(","))
LC, WC, HC = int(L_CM // CELL), int(W_CM // CELL), int(H_CM // CELL)
V_TRUE = L_CM * W_CM * H_CM / 1e6  # m3, 안치수 기준(격자 절삭 전)

# 합성 규격(가정). (이름, 세 변 cm, 기본 비중)
# 근거로 삼은 제약: 세 변 합 100 cm 이하가 75~90%, 세 변 합 160 cm 이하.
CATALOG = [
    ("P", (30, 25, 6), 0.25),    # 봉투형·납작한 포장
    ("S1", (22, 19, 9), 0.10),
    ("S2", (27, 18, 15), 0.20),
    ("S3", (34, 25, 21), 0.20),
    ("S4", (41, 31, 28), 0.10),
    ("M5", (48, 38, 34), 0.09),
    ("M6", (52, 48, 40), 0.04),
    ("L7", (60, 50, 45), 0.02),
]
N_SMALL_TYPES = 5  # 앞의 5종이 세 변 합 100 cm 이하 기준 규격
BAG_L, BAG_W = 60.0, 40.0  # 자루·통의 바닥 규격(cm)
SACK_MAX_H = 40.0          # 자루 최대 높이(cm)
TOTE_H = 30.0              # 통 고정 높이(cm)
SUPPORT_MIN = 0.75
SUPPORT_TOL = int(os.environ.get("READYBOX_SUPPORT_TOL", "0"))  # 격자 칸 수
N_ZONES = 5


# ----------------------------------------------------------------------------
# 물량 생성
# ----------------------------------------------------------------------------
def gen_route(seed: int, small_share: float = 0.85, vol_factor: float = 1.25):
    """배송 순서대로 늘어선 물량을 만든다.

    반환: dims(n,3) cm, addr(n,), cluster(n,), soft(n,), arrive(n,)
    arrive 는 터미널에 도착하는 순서를 정하는 값이다. 물건마다 고정이라 경로를 늘려도
    앞 물건끼리의 순서가 바뀌지 않는다.
    주소 1곳당 개수는 평균 1.6개(기하분포), 정차 묶음 1개는 주소 평균 5곳.
    """
    rng = np.random.default_rng(seed)
    base = np.array([c[2] for c in CATALOG], dtype=float)
    s_now = base[:N_SMALL_TYPES].sum()
    shares = base.copy()
    shares[:N_SMALL_TYPES] *= small_share / s_now
    shares[N_SMALL_TYPES:] *= (1 - small_share) / (1 - s_now)
    shares /= shares.sum()

    dims, addr, cluster, soft = [], [], [], []
    vol, a, c = 0.0, 0, 0
    left = 1 + rng.poisson(4)
    target = vol_factor * V_TRUE
    while vol < target:
        k = int(rng.geometric(0.625))
        for _ in range(k):
            t = int(rng.choice(len(CATALOG), p=shares))
            d = np.array(CATALOG[t][1], dtype=float) * rng.uniform(0.85, 1.15, 3)
            s = d.sum()
            if s > 160.0:
                d *= 160.0 / s
            dims.append(d)
            addr.append(a)
            cluster.append(c)
            soft.append(t == 0)
            vol += float(d.prod()) / 1e6
        a += 1
        left -= 1
        if left == 0:
            c += 1
            left = 1 + rng.poisson(4)
    arrive = np.random.default_rng(seed * 6007 + 1).random(len(dims))
    return np.array(dims), np.array(addr), np.array(cluster), np.array(soft), arrive


def zone_of(cluster: np.ndarray, n_zones: int = N_ZONES) -> np.ndarray:
    """정차 묶음을 깨지 않고 개수 기준으로 n_zones개 구역으로 나눈다."""
    n = len(cluster)
    zone = np.zeros(n, dtype=np.int64)
    first_idx = {}
    for i, c in enumerate(cluster):
        first_idx.setdefault(int(c), i)
    for i, c in enumerate(cluster):
        zone[i] = min(n_zones - 1, first_idx[int(c)] * n_zones // n)
    return zone


# ----------------------------------------------------------------------------
# 적재 핵심 (numba)
# ----------------------------------------------------------------------------
@njit(cache=True)
def _pack(dims, n_or, group, xlo, xhi, use_lifo, support_min, lc, wc, hc, init_x, tol):
    """dims(n,6,3) 격자 단위 방향별 치수, 주어진 순서대로 놓는다.

    반환: pos(n,7) = x,y,z,l,w,h,placed
    """
    n = dims.shape[0]
    hmap = np.zeros((lc, wc), dtype=np.int32)
    allfront = np.zeros((wc, hc), dtype=np.int32)
    front = np.zeros((wc, hc), dtype=np.int32)
    epmask = np.zeros((lc + 1, wc + 1), dtype=np.bool_)
    eps = np.zeros((6 * n + 8 + init_x.shape[0], 2), dtype=np.int32)
    n_eps = 1
    epmask[0, 0] = True
    for k in range(init_x.shape[0]):
        if init_x[k] < lc and not epmask[init_x[k], 0]:
            epmask[init_x[k], 0] = True
            eps[n_eps, 0] = init_x[k]
            eps[n_eps, 1] = 0
            n_eps += 1
    pos = np.zeros((n, 7), dtype=np.int32)
    cur_group = -1

    for i in range(n):
        g = group[i]
        if g != cur_group:
            if use_lifo:
                for a in range(wc):
                    for b in range(hc):
                        front[a, b] = allfront[a, b]
            cur_group = g
        lo, hi = xlo[i], xhi[i]
        bx, by, bz, bo = 1 << 30, 1 << 30, 1 << 30, -1
        for e in range(n_eps):
            x = eps[e, 0]
            y = eps[e, 1]
            if x < lo or x > bx:
                continue
            for o in range(n_or[i]):
                l = dims[i, o, 0]
                w = dims[i, o, 1]
                h = dims[i, o, 2]
                if x + l > hi or y + w > wc:
                    continue
                z = 0
                for p in range(x, x + l):
                    for q in range(y, y + w):
                        if hmap[p, q] > z:
                            z = hmap[p, q]
                if z + h > hc:
                    continue
                # 사전식 비교 (x, z, y)
                if x == bx and (z > bz or (z == bz and y >= by)):
                    continue
                cnt = 0
                for p in range(x, x + l):
                    for q in range(y, y + w):
                        if hmap[p, q] >= z - tol:
                            cnt += 1
                if cnt < support_min * l * w:
                    continue
                if use_lifo:
                    ok = True
                    for q in range(y, y + w):
                        for r in range(z, z + h):
                            if front[q, r] > x:
                                ok = False
                                break
                        if not ok:
                            break
                    if not ok:
                        continue
                bx, by, bz, bo = x, y, z, o
        if bo < 0:
            continue
        l = dims[i, bo, 0]
        w = dims[i, bo, 1]
        h = dims[i, bo, 2]
        for p in range(bx, bx + l):
            for q in range(by, by + w):
                hmap[p, q] = bz + h
        for q in range(by, by + w):
            for r in range(bz, bz + h):
                if allfront[q, r] < bx + l:
                    allfront[q, r] = bx + l
        pos[i, 0] = bx
        pos[i, 1] = by
        pos[i, 2] = bz
        pos[i, 3] = l
        pos[i, 4] = w
        pos[i, 5] = h
        pos[i, 6] = 1
        # 새 후보 자리
        ex = bx + l
        ey = by + w
        if ex < lc:
            if not epmask[ex, by]:
                epmask[ex, by] = True
                eps[n_eps, 0] = ex
                eps[n_eps, 1] = by
                n_eps += 1
            yy = by
            while yy > 0 and hmap[ex, yy - 1] <= bz:
                yy -= 1
            if not epmask[ex, yy]:
                epmask[ex, yy] = True
                eps[n_eps, 0] = ex
                eps[n_eps, 1] = yy
                n_eps += 1
        if ey < wc:
            if not epmask[bx, ey]:
                epmask[bx, ey] = True
                eps[n_eps, 0] = bx
                eps[n_eps, 1] = ey
                n_eps += 1
            xx = bx
            while xx > 0 and hmap[xx - 1, ey] <= bz:
                xx -= 1
            if not epmask[xx, ey]:
                epmask[xx, ey] = True
                eps[n_eps, 0] = xx
                eps[n_eps, 1] = ey
                n_eps += 1
    return pos


def to_cells(dims_cm: np.ndarray, upright: np.ndarray):
    """cm 치수를 격자 단위의 방향별 치수로 바꾼다. upright이면 높이 축을 고정한다."""
    n = len(dims_cm)
    out = np.zeros((n, 6, 3), dtype=np.int32)
    n_or = np.zeros(n, dtype=np.int32)
    cells = np.ceil(dims_cm / CELL - 1e-9).astype(np.int32)
    for i in range(n):
        a, b, c = (int(v) for v in cells[i])
        if upright[i]:
            cand = {(a, b, c), (b, a, c)}
        else:
            cand = set(permutations((a, b, c)))
        cand = sorted(cand)
        n_or[i] = len(cand)
        for k, t in enumerate(cand):
            out[i, k] = t
    return out, n_or


# ----------------------------------------------------------------------------
# 방식별 실행
# ----------------------------------------------------------------------------
def make_bags(dims, cluster, zone, mode: str, phi: float, sum_limit: float,
              soft=None, soft_only: bool = False, base=(BAG_L, BAG_W), max_h=None):
    """정차 묶음마다 소형을 자루(높이 가변)나 통(높이 고정)에 담는다.

    soft_only이면 봉투형만 담고, 아니면 세 변 합이 sum_limit 이하인 것을 담는다.
    물건은 쪼개지 않는다. 부피가 큰 것부터, 먼저 맞는 자루에 넣는다.
    자루에 들어가려면 눕혔을 때 바닥 규격 안에 들어가고, 부피가 자루 용량
    (바닥 x 최대 높이 x 충전율) 이하여야 한다. 안 들어가는 물건은 낱개로 싣는다.
    자루 높이는 내용물 부피 / (바닥 x 충전율)과 내용물 중 가장 두꺼운 것(눕힌 높이) 가운데 큰 값이다.
    반환: 적재 단위의 dims, zone, cluster, upright, goods_vol(m3), n_parcels
    """
    sums = dims.sum(axis=1)
    vols = dims.prod(axis=1) / 1e6
    srt = np.sort(dims, axis=1)  # 짧은 변, 중간 변, 긴 변
    bag_l, bag_w = max(base), min(base)
    area_m2 = bag_l * bag_w / 1e4
    mh = max_h if max_h else (SACK_MAX_H if mode == "sack" else TOTE_H)
    cap = area_m2 * (mh / 100.0) * phi
    elig = soft.copy() if soft_only else sums <= sum_limit
    elig = elig & (srt[:, 1] <= bag_w) & (srt[:, 2] <= bag_l) & (srt[:, 0] <= mh) & (vols <= cap)
    u_dims, u_zone, u_cluster, u_up, u_vol, u_cnt = [], [], [], [], [], []
    for i in np.where(~elig)[0]:
        u_dims.append(dims[i])
        u_zone.append(zone[i])
        u_cluster.append(cluster[i])
        u_up.append(False)
        u_vol.append(vols[i])
        u_cnt.append(1)
    for c in np.unique(cluster):
        idx = np.where((cluster == c) & elig)[0]
        if len(idx) == 0:
            continue
        bags = []  # [내용물 부피, 개수, 가장 두꺼운 물건의 눕힌 높이]
        for i in idx[np.argsort(-vols[idx], kind="stable")]:
            for b in bags:
                if b[0] + vols[i] <= cap + 1e-12:
                    b[0] += vols[i]
                    b[1] += 1
                    b[2] = max(b[2], srt[i, 0])
                    break
            else:
                bags.append([vols[i], 1, srt[i, 0]])
        for vol_b, cnt_b, thick in bags:
            if mode == "sack":
                h = max(4.0, vol_b / (area_m2 * phi) * 100.0, thick)
            else:
                h = mh
            u_dims.append(np.array([base[0], base[1], h]))
            u_zone.append(zone[idx[0]])
            u_cluster.append(c)
            u_up.append(True)
            u_vol.append(vol_b)
            u_cnt.append(cnt_b)
    return (np.array(u_dims), np.array(u_zone), np.array(u_cluster), np.array(u_up),
            np.array(u_vol), np.array(u_cnt, dtype=float))


def run_policy(route, n_items: int, policy: dict, seed: int, variant: int = 0):
    """경로 앞에서부터 n_items개를 주어진 방식으로 싣는다.

    반환: dict(all_placed, parcels, fill, placements, units)
    """
    dims, addr, cluster, soft, arrive = (a[:n_items] for a in route)
    zone = zone_of(cluster)
    vols = dims.prod(axis=1) / 1e6
    kind = policy["kind"]
    rng = np.random.default_rng(seed * 7919 + 13)

    if kind == "bag":
        u_dims, u_zone, u_cluster, u_up, u_vol, u_cnt = make_bags(
            dims, cluster, zone, policy["mode"], policy["phi"], policy.get("sum_limit", 0.0),
            soft=soft, soft_only=policy.get("soft_only", False),
            base=policy.get("base", (BAG_L, BAG_W)), max_h=policy.get("max_h"))
    else:
        u_dims, u_zone, u_cluster = dims, zone, cluster
        u_up = np.zeros(len(dims), dtype=bool)
        u_vol, u_cnt = vols, np.ones(len(dims))
    n = len(u_dims)
    unit_vol = u_dims.prod(axis=1)

    xlo = np.zeros(n, dtype=np.int32)
    xhi = np.full(n, LC, dtype=np.int32)
    init_x = np.zeros(0, dtype=np.int32)
    use_lifo = False
    if kind in ("offline", "bag"):
        level = policy.get("level", "zone")
        if level == "none":
            grp = np.zeros(n, dtype=np.int64)
        elif level == "zone":
            grp = u_zone.astype(np.int64)
        elif level == "cluster":
            grp = u_cluster.astype(np.int64)
        elif level == "addr":
            grp = addr.astype(np.int64)
        else:
            raise ValueError(level)
        # 나중에 내릴 묶음부터(깊은 쪽부터). 묶음 안의 순서는 배치안(variant)마다 다르다.
        srt = np.sort(u_dims, axis=1)
        if variant == 0:
            key = unit_vol                              # 부피 큰 것부터
        elif variant == 1:
            key = srt[:, 2] * 1e6 + unit_vol            # 가장 긴 변이 큰 것부터
        elif variant == 2:
            key = srt[:, 2] * srt[:, 1]                 # 넓은 면이 큰 것부터
        elif variant == 3:
            key = srt[:, 0] * 1e6 + unit_vol            # 두꺼운 것부터
        else:
            vr = np.random.default_rng(seed * 104729 + variant)
            key = unit_vol * vr.lognormal(0.0, 0.3, n)  # 부피 순서를 조금 흔든 것
        order = np.lexsort((-key, -grp))
        use_lifo = level != "none"
    elif kind == "online":
        order = np.argsort(arrive, kind="stable")  # 물건마다 고정된 도착 순서
        grp = np.zeros(n, dtype=np.int64)
        if policy.get("slab"):
            zvol = np.array([u_vol[u_zone == z].sum() for z in range(N_ZONES)])
            err = policy.get("err", 0.0)
            fc = zvol * (1 + rng.uniform(-err, err, N_ZONES))
            share = fc / fc.sum()
            # 마지막 구역이 가장 깊은 쪽
            bounds = np.concatenate([[0], np.cumsum(share[::-1])])
            edges = np.round(bounds * LC).astype(np.int32)
            for z in range(N_ZONES):
                k = N_ZONES - 1 - z
                xlo[u_zone == z] = edges[k]
                xhi[u_zone == z] = edges[k + 1]
            init_x = edges[:-1].astype(np.int32)
    else:
        raise ValueError(kind)

    cells, n_or = to_cells(u_dims[order], u_up[order])
    pos = _pack(cells, n_or, grp[order], xlo[order], xhi[order], use_lifo,
                SUPPORT_MIN, LC, WC, HC, init_x, SUPPORT_TOL)
    placed = pos[:, 6] == 1
    return {
        "all_placed": bool(placed.all()),
        "parcels": float(u_cnt[order][placed].sum()),
        "fill": float(u_vol[order][placed].sum() / V_TRUE),
        "placements": int(placed.sum()),
        "units": int(n),
        "_pos": pos,
        "_grp": grp[order],
        "_xlo": xlo[order],
        "_xhi": xhi[order],
    }


def run_best(route, n_items: int, policy: dict, seed: int, stop_when_all: bool = True):
    """배치안 여러 개(policy["multi"])를 계산해 가장 많이 실린 것을 고른다."""
    best = None
    for v in range(policy.get("multi", 1)):
        r = run_policy(route, n_items, policy, seed, v)
        if best is None or (r["all_placed"], r["fill"]) > (best["all_placed"], best["fill"]):
            best = r
        if stop_when_all and r["all_placed"]:
            break
    return best


def scan_capacity(route, policy: dict, seed: int, patience: int = 12):
    """경로 길이를 하나씩 늘려 가며 전량 적재 여부를 본다.

    전량 적재 여부는 경로 길이에 대해 단조롭지 않다(210개는 되고 211개는 안 되고 213개는
    되는 경우가 있다). 그래서 두 값을 따로 낸다.
      n_safe: 시작 길이부터 그 길이까지 한 번도 실패하지 않은 가장 긴 길이(처음 실패 직전)
      n_max : 훑은 범위에서 전량 적재가 된 가장 긴 길이(처음 실패 뒤 patience 번 연속 실패하면 멈춤)
    반환: n_safe, n_safe 에서의 결과(없으면 None), n_max
    """
    n_total = len(route[0])
    n = policy.get("n0", 100)
    n_safe, r_safe, n_max, fails = None, None, 0, 0
    last_ok = None
    while n <= n_total:
        r = run_best(route, n, policy, seed)
        if r["all_placed"]:
            n_max, fails = n, 0
            if n_safe is None:
                last_ok = (n, r)
        else:
            if n_safe is None:
                n_safe, r_safe = last_ok if last_ok else (n - 1, None)
            fails += 1
            if fails >= patience:
                break
        n += 1
    if n_safe is None:
        n_safe, r_safe = last_ok if last_ok else (0, None)
    return n_safe, r_safe, n_max


POLICIES = {
    "A0 순서 없음": {"kind": "offline", "level": "none"},
    "A0+ 순서 없음, 배치안 8개 중 최선": {"kind": "offline", "level": "none", "multi": 8},
    "A1 구역 5개 순서": {"kind": "offline", "level": "zone"},
    "A1+ 구역 5개 순서, 배치안 8개 중 최선": {"kind": "offline", "level": "zone", "multi": 8},
    "A2 정차 묶음 순서": {"kind": "offline", "level": "cluster"},
    "A3 주소 순서": {"kind": "offline", "level": "addr"},
    "A3+ 주소 순서, 배치안 8개 중 최선": {"kind": "offline", "level": "addr", "multi": 8},
    "B0 오는 대로(순서 무시)": {"kind": "online"},
    "B1 오는 대로+구역 자리 미리 나눔(오차 0)": {"kind": "online", "slab": True, "err": 0.0, "n0": 10},
    "B2 오는 대로+구역 자리 미리 나눔(오차 20%)": {"kind": "online", "slab": True, "err": 0.2, "n0": 10},
    "C1 자루(충전 0.5)+구역 5개": {"kind": "bag", "mode": "sack", "phi": 0.5, "sum_limit": 80.0},
    "C2 자루(충전 0.6)+구역 5개": {"kind": "bag", "mode": "sack", "phi": 0.6, "sum_limit": 80.0},
    "C2+ 자루(충전 0.6), 배치안 8개 중 최선": {"kind": "bag", "mode": "sack", "phi": 0.6,
                                   "sum_limit": 80.0, "multi": 8},
    "C3 자루(충전 0.7)+구역 5개": {"kind": "bag", "mode": "sack", "phi": 0.7, "sum_limit": 80.0},
    "C4 통 고정 높이(충전 0.6)+구역 5개": {"kind": "bag", "mode": "tote", "phi": 0.6, "sum_limit": 80.0},
    "C5 자루(충전 0.6, 60cm 이하만)+구역 5개": {"kind": "bag", "mode": "sack", "phi": 0.6,
                                      "sum_limit": 60.0},
    "C6 자루(충전 0.6, 봉투형만)+구역 5개": {"kind": "bag", "mode": "sack", "phi": 0.6,
                                  "soft_only": True},
    "C6+ 자루(봉투형만), 배치안 8개 중 최선": {"kind": "bag", "mode": "sack", "phi": 0.6,
                                  "soft_only": True, "multi": 8},
    "C7 작은 자루 40x30(충전 0.6)+구역 5개": {"kind": "bag", "mode": "sack", "phi": 0.6,
                                     "sum_limit": 80.0, "base": (40.0, 30.0), "max_h": 30.0},
}
SENS_POLICIES = ("A1+ 구역 5개 순서, 배치안 8개 중 최선", "A3+ 주소 순서, 배치안 8개 중 최선",
                 "C6+ 자루(봉투형만), 배치안 8개 중 최선", "C2+ 자루(충전 0.6), 배치안 8개 중 최선")


def _job(args):
    name, seed, small_share = args
    route = gen_route(seed, small_share)
    pol = POLICIES[name]
    n_safe, r, n_max = scan_capacity(route, pol, seed)
    over = run_best(route, len(route[0]), pol, seed, stop_when_all=False)
    dims = route[0]
    return {"policy": name, "seed": seed, "small_share": small_share, "n_safe": n_safe, "n_max": n_max,
            "fill_full": r["fill"] if r else 0.0,
            "placements_full": r["placements"] if r else 0,
            "fill_over": over["fill"], "parcels_over": over["parcels"],
            "placements_over": over["placements"],
            "mean_litre": float(dims.prod(axis=1).mean() / 1e3),
            "small_measured": float((dims.sum(axis=1) <= 100.0).mean())}


def summarize(rows):
    table = {}
    for r in rows:
        table.setdefault((r["policy"], r["small_share"]), []).append(r)
    out = []
    keys = ("n_safe", "n_max", "fill_full", "placements_full", "fill_over", "parcels_over",
            "placements_over", "mean_litre", "small_measured")
    for (name, ss), rs in table.items():
        o = {"policy": name, "small_share": ss, "n": len(rs)}
        for key in keys:
            v = np.array([x[key] for x in rs], dtype=float)
            o[key + "_mean"] = float(v.mean())
            o[key + "_sd"] = float(v.std(ddof=1)) if len(v) > 1 else 0.0
        out.append(o)
    return out


def main():
    n_seeds = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    only = sys.argv[2].split(",") if len(sys.argv) > 2 else None
    tag = sys.argv[3] if len(sys.argv) > 3 else "packing"
    out_dir = Path(__file__).parent / "results"
    out_dir.mkdir(exist_ok=True)
    names = [n for n in POLICIES if only is None or n.split(" ")[0] in only]
    jobs = [(name, s, 0.85) for name in names for s in range(n_seeds)]
    for ss in (0.75, 0.90):
        for name in SENS_POLICIES:
            if only is None:
                jobs += [(name, s, ss) for s in range(n_seeds)]
    t0 = time.time()
    with Pool(10) as pool:
        rows = pool.map(_job, jobs, chunksize=2)
    summ = summarize(rows)
    (out_dir / f"{tag}_rows.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1),
                                               encoding="utf-8")
    (out_dir / f"{tag}_summary.json").write_text(json.dumps(summ, ensure_ascii=False, indent=1),
                                                  encoding="utf-8")
    print(f"완료 {len(rows)}건, {time.time() - t0:.0f}초, 적재함 {V_TRUE:.3f} m3, 받침 허용 단차 {SUPPORT_TOL}칸")
    for o in summ:
        print(f"{o['policy']:<34} 소형 {o['small_share']:.2f}({o['small_measured_mean']:.2f})"
              f" 평균 {o['mean_litre_mean']:.1f}L | 전량 {o['n_safe_mean']:6.1f}개(±{o['n_safe_sd']:.1f})"
              f" 최대 {o['n_max_mean']:6.1f}"
              f" 적재율 {o['fill_full_mean'] * 100:5.1f}%(±{o['fill_full_sd'] * 100:.1f})"
              f" 놓는 횟수 {o['placements_full_mean']:6.1f}"
              f" | 골라 싣기 {o['fill_over_mean'] * 100:5.1f}%(±{o['fill_over_sd'] * 100:.1f})")


if __name__ == "__main__":
    main()
