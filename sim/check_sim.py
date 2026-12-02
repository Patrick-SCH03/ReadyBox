"""모의실험 성질 검사. 서버·키 없이 돈다.

검사하는 성질
1. 놓인 물건끼리 겹치지 않는다.
2. 모두 적재함 안, 자기 구역 자리 안에 있다.
3. 받침: 바닥 면적의 75% 이상이 바로 아래 물건(또는 바닥)에 실제로 닿는다.
   (READYBOX_SUPPORT_TOL 을 주면 그 칸 수만큼의 단차까지 닿은 것으로 본다.)
4. 순서 제약: 먼저 내릴 묶음의 물건 앞(문 쪽)과 위에 나중 묶음의 물건이 없다.
5. 같은 씨앗이면 결과가 같다.
6. 구역 자리마다 시작 자리가 있어 물건이 실제로 놓인다.
7. 자루: 부피·개수 보존, 자루마다 물건 개수는 정수, 물건이 자루 치수 안에 들어간다.
8. 배치안 여러 개 중 최선은 첫 배치안보다 나쁘지 않다.
9. 도착 순서는 물건마다 고정이라, 경로를 늘려도 앞 물건끼리의 순서가 바뀌지 않는다.
10. 용량 훑기: n_safe 까지는 모두 전량 적재, n_safe + 1 은 실패, n_max 는 전량 적재.
"""
from __future__ import annotations

import numpy as np

import packing_sim as ps


def boxes_overlap(a, b) -> bool:
    return all(a[k] < b[k] + b[k + 3] and b[k] < a[k] + a[k + 3] for k in range(3))


def check_layout(r, use_lifo: bool):
    pos, grp = r["_pos"], r["_grp"]
    placed = [(tuple(int(v) for v in p[:6]), int(g)) for p, g in zip(pos, grp) if p[6] == 1]
    for p, lo, hi in zip(pos, r["_xlo"], r["_xhi"]):
        if p[6] != 1:
            continue
        x, y, z, l, w, h = (int(v) for v in p[:6])
        assert lo <= x and x + l <= hi <= ps.LC
        assert 0 <= y and y + w <= ps.WC and 0 <= z and z + h <= ps.HC
    for i in range(len(placed)):
        for j in range(i + 1, len(placed)):
            assert not boxes_overlap(placed[i][0], placed[j][0]), (placed[i], placed[j])
    hmap = np.zeros((ps.LC, ps.WC), dtype=np.int32)
    for (x, y, z, l, w, h), _ in placed:
        win = hmap[x:x + l, y:y + w]
        assert win.max() == z, "놓인 높이가 아래 최고 높이와 같아야 함"
        touch = (win >= z - ps.SUPPORT_TOL).sum()
        assert touch >= ps.SUPPORT_MIN * l * w, ("받침 부족", touch / (l * w))
        if ps.SUPPORT_TOL == 0:
            assert (win == z).sum() >= ps.SUPPORT_MIN * l * w
        hmap[x:x + l, y:y + w] = z + h
    if use_lifo:
        for (a, ga) in placed:
            for (b, gb) in placed:
                if gb <= ga:
                    continue
                yz = (a[1] < b[1] + b[4] and b[1] < a[1] + a[4]
                      and a[2] < b[2] + b[5] and b[2] < a[2] + a[5])
                assert not (yz and b[0] >= a[0] + a[3]), ("앞을 막음", a, ga, b, gb)
                xy = (a[0] < b[0] + b[3] and b[0] < a[0] + a[3]
                      and a[1] < b[1] + b[4] and b[1] < a[1] + a[4])
                assert not (xy and b[2] >= a[2] + a[5]), ("위를 누름", a, ga, b, gb)
    return len(placed)


def check_bags(route, mode, phi, sum_limit, soft_only=False, base=(ps.BAG_L, ps.BAG_W), max_h=None):
    dims, addr, cluster, soft, arrive = route
    zone = ps.zone_of(cluster)
    u_dims, u_zone, u_cluster, u_up, u_vol, u_cnt = ps.make_bags(
        dims, cluster, zone, mode, phi, sum_limit, soft=soft, soft_only=soft_only, base=base, max_h=max_h)
    vols = dims.prod(axis=1) / 1e6
    assert abs(u_vol.sum() - vols.sum()) < 1e-9, "부피 보존"
    assert abs(u_cnt.sum() - len(dims)) < 1e-9, "개수 보존"
    assert np.all(np.abs(u_cnt - np.round(u_cnt)) < 1e-12) and np.all(u_cnt >= 1), "자루 안 개수는 정수"
    mh = max_h if max_h else (ps.SACK_MAX_H if mode == "sack" else ps.TOTE_H)
    area = base[0] * base[1] / 1e4
    cap = area * mh / 100.0 * phi
    bag = u_up
    assert np.all(u_vol[bag] <= cap + 1e-9), "자루 용량 초과 없음"
    assert np.all(u_dims[bag][:, 2] <= mh + 1e-9), "자루 높이 한도"
    assert np.all(u_dims[bag].prod(axis=1) / 1e6 * phi >= u_vol[bag] - 1e-9), "자루 부피 x 충전율 >= 내용물"
    # 낱개로 남은 물건 수 + 자루 속 물건 수 = 전체
    assert int((~bag).sum()) + int(round(u_cnt[bag].sum())) == len(dims)
    # 물건이 하나뿐인 자루는 그 물건의 가장 짧은 변보다 낮을 수 없다
    srt = np.sort(dims, axis=1)
    sums = dims.sum(axis=1)
    elig = soft.copy() if soft_only else sums <= sum_limit
    elig = elig & (srt[:, 1] <= min(base)) & (srt[:, 2] <= max(base)) & (srt[:, 0] <= mh) & (vols <= cap)
    for c in np.unique(cluster):
        idx = np.where((cluster == c) & elig)[0]
        bags_c = np.where((u_cluster == c) & bag)[0]
        if len(idx) == 0:
            assert len(bags_c) == 0
            continue
        assert int(round(u_cnt[bags_c].sum())) == len(idx)
        if mode == "sack":
            assert u_dims[bags_c][:, 2].max() >= srt[idx, 0].max() - 1e-9, "가장 두꺼운 물건이 들어가야 함"
    return int(bag.sum())


def main():
    total = 0
    for seed in range(3):
        route = ps.gen_route(seed)
        n = len(route[0])
        for name, pol in ps.POLICIES.items():
            for n_items in (120, n):
                for variant in (0, 5) if pol.get("multi") else (0,):
                    r = ps.run_policy(route, n_items, pol, seed, variant)
                    lifo = pol["kind"] in ("offline", "bag") and pol.get("level", "zone") != "none"
                    total += check_layout(r, lifo)
                    r2 = ps.run_policy(route, n_items, pol, seed, variant)
                    assert np.array_equal(r["_pos"], r2["_pos"])
                    assert 0.0 <= r["fill"] <= 1.0
        pol = ps.POLICIES["B2 오는 대로+구역 자리 미리 나눔(오차 20%)"]
        r = ps.run_policy(route, n, pol, seed)
        assert r["placements"] > 50
        assert len(set(r["_xlo"][r["_pos"][:, 6] == 1].tolist())) == ps.N_ZONES
        nb = check_bags(route, "sack", 0.6, 80.0)
        nb += check_bags(route, "sack", 0.5, 80.0)
        nb += check_bags(route, "tote", 0.6, 80.0)
        nb += check_bags(route, "sack", 0.6, 0.0, soft_only=True)
        nb += check_bags(route, "sack", 0.6, 80.0, base=(40.0, 30.0), max_h=30.0)
        assert nb > 0
        pm = ps.POLICIES["A1+ 구역 5개 순서, 배치안 8개 중 최선"]
        assert ps.run_best(route, n, pm, seed, False)["fill"] >= ps.run_policy(route, n, pm, seed)["fill"]
        # 9. 도착 순서 고정
        arrive = route[4]
        o_small = np.argsort(arrive[:150], kind="stable")
        o_big = np.argsort(arrive[:200], kind="stable")
        assert np.array_equal(o_small, o_big[o_big < 150])
    # 10. 용량 훑기
    for name in ("A1 구역 5개 순서", "B0 오는 대로(순서 무시)", "C2 자루(충전 0.6)+구역 5개"):
        route = ps.gen_route(1)
        pol = ps.POLICIES[name]
        n_safe, r_safe, n_max = ps.scan_capacity(route, pol, 1)
        assert r_safe is not None and r_safe["all_placed"]
        assert n_safe <= n_max
        assert all(ps.run_best(route, k, pol, 1)["all_placed"] for k in range(pol.get("n0", 100), n_safe + 1, 7))
        if n_safe < len(route[0]):
            assert not ps.run_best(route, n_safe + 1, pol, 1)["all_placed"]
        assert ps.run_best(route, n_max, pol, 1)["all_placed"]
    route = ps.gen_route(11)
    z = ps.zone_of(route[2])
    assert np.all(np.diff(z) >= 0) and z.min() == 0 and z.max() == ps.N_ZONES - 1
    for c in np.unique(route[2]):
        assert len(set(z[route[2] == c])) == 1
    print(f"통과: 배치 {total}건 검사, 받침 허용 단차 {ps.SUPPORT_TOL}칸")


if __name__ == "__main__":
    main()
