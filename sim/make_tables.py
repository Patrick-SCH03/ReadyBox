"""모의실험 결과 파일에서 보고서에 쓰는 표와 비교값을 뽑아 출력한다."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

RES = Path(__file__).parent / "results"


def load(tag):
    rows = json.loads((RES / f"{tag}_rows.json").read_text(encoding="utf-8"))
    by = {}
    for r in rows:
        by.setdefault((r["policy"].split(" ")[0], r["small_share"]), {})[r["seed"]] = r
    return by


def stat(by, key, ss, field):
    v = np.array([by[(key, ss)][s][field] for s in sorted(by[(key, ss)])], dtype=float)
    return v.mean(), v.std(ddof=1)


def paired(by, a, b, ss=0.85, field="n_safe"):
    """같은 씨앗끼리 a/b 를 비교한다. 반환: 평균 비(a/b), a 가 더 큰 씨앗 수, 씨앗 수."""
    seeds = sorted(set(by[(a, ss)]) & set(by[(b, ss)]))
    va = np.array([by[(a, ss)][s][field] for s in seeds], dtype=float)
    vb = np.array([by[(b, ss)][s][field] for s in seeds], dtype=float)
    return va.mean() / vb.mean(), int((va > vb).sum()), len(seeds), float(np.mean(va - vb)), float(np.std(va - vb, ddof=1))


def table(by, keys, ss=0.85, title=""):
    print(f"\n[{title}] 소형 비중 설정 {ss}")
    for k in keys:
        if (k, ss) not in by:
            continue
        ns, nsd = stat(by, k, ss, "n_safe")
        nm, _ = stat(by, k, ss, "n_max")
        ff, _ = stat(by, k, ss, "fill_full")
        pl, _ = stat(by, k, ss, "placements_full")
        fo, fosd = stat(by, k, ss, "fill_over")
        name = next(iter(by[(k, ss)].values()))["policy"]
        print(f"  {name:<34} 전량 {ns:6.1f}(±{nsd:4.1f}) 최대 {nm:6.1f} 적재율 {ff * 100:5.1f}% "
              f"놓는 횟수 {pl:6.1f} | 골라 싣기 {fo * 100:5.1f}%(±{fosd * 100:.1f})")


def main():
    by = load("packing")
    keys = sorted({k for k, _ in by}, key=lambda x: (x[0], len(x), x))
    one = next(iter(by[("A1", 0.85)].values()))
    print(f"물량: 소형(세 변 합 100cm 이하) 측정 비중과 평균 부피")
    for ss in (0.75, 0.85, 0.90):
        if ("A1+", ss) in by:
            sm, _ = stat(by, "A1+", ss, "small_measured")
            ml, _ = stat(by, "A1+", ss, "mean_litre")
            print(f"  설정 {ss}: 소형 {sm * 100:.1f}%, 평균 {ml:.1f}L")
    del one
    table(by, keys, 0.85, "기본")
    for ss in (0.75, 0.90):
        table(by, keys, ss, "물량 구성 민감도")
    print("\n[같은 씨앗끼리 비교: a/b 평균 비, a 가 큰 씨앗 수, 평균 차이(±표준편차)]")
    pairs = [("A1+", "A3+"), ("A1", "A3"), ("A1", "A2"), ("A0", "B0"), ("A0", "A1"), ("A1", "C4"),
             ("A1+", "C2+"), ("A1+", "C6+"), ("C2", "C4"), ("C7", "C2"), ("C3", "C1"), ("A1", "C2"), ("A1", "C6")]
    for a, b in pairs:
        r, wins, n, d, dsd = paired(by, a, b)
        print(f"  {a:>4} 대 {b:<4}: 비 {r:.3f} ({(r - 1) * 100:+.1f}%), {wins}/{n} 씨앗, 차이 {d:+.1f}(±{dsd:.1f})"
              f" | 반대 방향 {(1 - 1 / r) * 100:.1f}% 감소")
    for a, b in (("C2+", "A1+"), ("C6+", "A1+")):
        r, *_ = paired(by, a, b, field="placements_full")
        print(f"  놓는 횟수 {a} 대 {b}: {(1 - r) * 100:.1f}% 감소")
    for tag, title in (("tol1", "받침 2cm 단차 허용(민감도)"), ("insert", "삽입형 용기 273x159x168")):
        if (RES / f"{tag}_rows.json").exists():
            b2 = load(tag)
            table(b2, sorted({k for k, _ in b2}), 0.85, title)
            if tag == "tol1":
                for a, b in (("A1", "A3"), ("A1", "A2"), ("A0", "B0"), ("A1", "C4"), ("A1", "C2"), ("A1", "C6")):
                    r, wins, n, d, dsd = paired(b2, a, b)
                    print(f"  {a:>4} 대 {b:<4}: 비 {r:.3f} ({(r - 1) * 100:+.1f}%), {wins}/{n} 씨앗")
            else:
                ins, _ = stat(b2, "A1+", 0.85, "n_safe")
                full, _ = stat(by, "A1+", 0.85, "n_safe")
                print(f"  삽입형 / 그대로 = {ins / full:.3f} ({(1 - ins / full) * 100:.1f}% 감소)")
    cur = RES / "online_curve.json"
    if cur.exists():
        print("\n[경로 길이별 못 실린 비율]")
        for o in json.loads(cur.read_text(encoding="utf-8")):
            print(f"  {o['policy']:<34} {o['n']}개: {o['miss_pct_mean']:5.2f}% (±{o['miss_pct_sd']:.2f}), "
                  f"전량 {round(o['all_placed_share'] * 30)}/30")


if __name__ == "__main__":
    main()
