"""terminal_sim.py 성질 검사. 실행: python check_terminal.py"""
import numpy as np

import terminal_sim as T

fails = []


def check(name, cond, detail=""):
    print(("통과  " if cond else "실패  ") + name + (f"  ({detail})" if detail else ""))
    if not cond:
        fails.append(name)


p = T.Params()
r = T.run(p, 0)
n = p.parcels
cur, rb = r["current"], r["readybox"]

# 1. 상자가 사라지거나 늘지 않음
check("모든 상자에 기사·간선·차수가 있음",
      len(r["driver"]) == n and r["driver"].min() >= 0 and r["driver"].max() < p.drivers
      and r["wave"].min() == 0 and r["wave"].max() == p.waves - 1)
check("현행: 기사가 실은 상자 합 = 전체", int(cur[:, 7].sum() + cur[:, 8].sum()) == n)
check("레디박스: 기사가 받은 상자 합 = 전체", int(rb[:, 7].sum() + rb[:, 8].sum()) == n)
check("모든 상자에 실린 시각·담긴 시각이 있음",
      np.isfinite(r["loaded"]).all() and np.isfinite(r["filled"]).all())

# 2. 간선과 도크
counts = np.bincount(r["trunk"])
check("간선차 한 대의 상자 수 ≤ 정원", counts.max() <= p.per_trunk, f"최대 {counts.max()}")
events = sorted([(s, 1) for s in r["unload_start"]] + [(e, -1) for e in r["unload_end"]],
                key=lambda x: (x[0], x[1]))
busy = peak = 0
for _, d in events:
    busy += d
    peak = max(peak, busy)
check("동시에 하차하는 차 ≤ 도크 수", peak <= p.docks, f"최대 {peak}")
ok = True
for k in range(p.docks):
    ts = np.flatnonzero(r["dock"] == k)
    ts = ts[np.argsort(r["unload_start"][ts])]
    if np.any(r["unload_start"][ts][1:] < r["unload_end"][ts][:-1] - 1e-9):
        ok = False
check("한 도크에는 한 번에 한 차만 댐", ok)
check("간선차는 자기 차수 도착 시각 뒤에 하차 시작",
      np.all(r["unload_start"] >= r["trunk_wave"] * p.wave_gap - 1e-9))
check("상자는 자기 간선차의 하차 시간 안에 내려옴",
      np.all(r["release"] >= r["unload_start"][r["trunk"]] - 1e-9)
      and np.all(r["release"] <= r["unload_end"][r["trunk"]] + 1e-9))

# 3. 분류기
check("투입 ≤ 분류 완료", np.all(r["sorted_at"] >= r["release"] - 1e-9))
s = 60.0 / p.sorter_per_hour
gaps = np.diff(np.sort(r["sorted_at"]))
check("분류기는 능력보다 빨리 내보내지 않음", gaps.min() >= s - 1e-9, f"최소 간격 {gaps.min():.5f}분")
srt = np.sort(r["sorted_at"])
in_hour = np.searchsorted(srt, srt + 60.0, side="left") - np.arange(len(srt))
check("어느 60분에도 분류량 ≤ 시간당 능력", in_hour.max() <= p.sorter_per_hour + 1, f"최대 {in_hour.max()}")

# 4. 현행: 상자별 실린 시각
h = p.handle_sec / 60.0
check("현행: 상자는 기사 앞에 닿은 뒤에 실림", np.all(r["loaded"] >= r["sorted_at"] + h - 1e-9))
ok_gap = ok_arr = ok_dep = True
for d in range(p.drivers):
    mine = r["driver"] == d
    for trip, mask, start, dep in ((1, mine & (r["wave"] < p.trip1_waves), cur[d, 0], cur[d, 1]),
                                   (2, mine & (r["wave"] >= p.trip1_waves), cur[d, 2], cur[d, 3])):
        lt = np.sort(r["loaded"][mask])
        if len(lt) > 1 and np.diff(lt).min() < h - 1e-9:
            ok_gap = False
        if len(lt) and lt.min() < start + h - 1e-9:
            ok_arr = False
        if len(lt) and abs(lt.max() - dep) > 1e-9:
            ok_dep = False
check("현행: 한 기사는 상자를 한 번에 하나씩 실음 (간격 ≥ 취급 시간)", ok_gap)
check("현행: 기사가 오기 전·복귀 전에 실린 상자 없음", ok_arr)
check("현행: 출차 시각 = 마지막 상자를 실은 시각", ok_dep)
for name, a in (("현행", cur), ("레디박스", rb)):
    check(f"{name}: 도착 ≤ 1회전 출차 ≤ 복귀 ≤ 2회전 출차 ≤ 종료",
          np.all(np.diff(a[:, :5], axis=1) >= -1e-9))
    check(f"{name}: 터미널에서 쓴 시간 ≥ 0", a[:, 5].min() >= -1e-9)
check("현행: 터미널에서 쓴 시간 ≥ 상자 취급 시간", np.all(cur[:, 5] >= cur[:, 6] - 1e-6))

# 5. 레디박스: 상자별 담긴 시각
cap = p.fill_stations * p.fill_per_station_hour / 60.0
check("레디박스: 상자는 자기 차수 마감 + 배치 계산 뒤에 담김",
      np.all(r["filled"] >= r["wave_close"][r["wave"]] + p.plan_min - 1e-9))
fg = np.diff(np.sort(r["filled"]))
check("레디박스: 담는 속도 ≤ 담는 능력", fg.min() >= 1 / cap - 1e-9, f"최소 간격 {fg.min():.4f}분")
ok = True
for d in range(p.drivers):
    m1 = (r["driver"] == d) & (r["wave"] < p.trip1_waves)
    m2 = (r["driver"] == d) & (r["wave"] >= p.trip1_waves)
    if m1.any() and rb[d, 1] < r["filled"][m1].max() - 1e-9:
        ok = False
    if m2.any() and rb[d, 3] < r["filled"][m2].max() - 1e-9:
        ok = False
check("레디박스: 컨테이너가 다 차기 전에는 출차하지 않음", ok)
check("차수 마감 시각은 차수 순서대로", np.all(np.diff(r["wave_close"]) > 0))

# 6. 분류기 없는 터미널
pn = T.with_(p, sorter="none")
rn = T.run(pn, 0)
check("분류기 없음: 상자는 하차되자마자 기사 앞을 지나감", np.allclose(rn["sorted_at"], rn["release"]))
check("분류기 없음: 기사는 모두 07시에 와 있음", np.all(rn["current"][:, 0] == 0))
check("분류기 없음: 현행 터미널 시간이 휠소터보다 김",
      rn["current"][:, 5].mean() > cur[:, 5].mean(),
      f"{rn['current'][:, 5].mean():.0f}분 vs {cur[:, 5].mean():.0f}분")

# 7. 같은 씨앗이면 같은 결과, 다른 씨앗이면 다른 결과
r2 = T.run(p, 0)
check("같은 씨앗 → 같은 결과", np.array_equal(r["sorted_at"], r2["sorted_at"]) and np.array_equal(cur, r2["current"]))
check("다른 씨앗 → 다른 결과", not np.array_equal(r["sorted_at"], T.run(p, 1)["sorted_at"]))


# 8. 방향 검사: 값을 바꾸면 결과가 맞는 쪽으로 움직임
def avg(change, key, side=None, seeds=5):
    o = T.experiment(T.with_(p, **change), seeds)
    return o[side][key] if side else o[key]


base_sort = avg({}, "분류 종료")
check("분류기가 느리면 분류가 늦게 끝남", avg({"sorter_per_hour": 4000}, "분류 종료") > base_sort)
check("도크가 줄면 하차가 늦게 끝남", avg({"docks": 1}, "하차 종료") > avg({}, "하차 종료"))
check("물량이 늘면 분류가 늦게 끝남", avg({"parcels": 33000}, "분류 종료") > base_sort)
check("취급 시간이 길면 현행의 터미널 시간이 늘어남",
      avg({"handle_sec": 60}, "터미널에서 쓴 시간(분)", "현행") > avg({}, "터미널에서 쓴 시간(분)", "현행"))
check("담는 자리가 늘면 담기가 일찍 끝남", avg({"fill_stations": 34}, "담기 종료") < avg({}, "담기 종료"))
check("취급 시간은 레디박스 결과에 영향 없음",
      abs(avg({"handle_sec": 60}, "배송 종료", "레디박스") - avg({}, "배송 종료", "레디박스")) < 1e-6)

# 9. 사양서 검산값과 보정 목표
o = T.experiment(p, 10)
check("간선 17대", o["간선 대수"] == 17, f"{o['간선 대수']}")
lower = p.parcels / p.sorter_per_hour * 60
check("분류 종료는 물량÷능력(187.5분)보다 이르지 않음", o["분류 종료"] >= lower - 1e-6, f"{o['분류 종료']:.0f}분")
check("하차 종료가 11:30(270분) 이전", o["하차 종료"] <= 270, f"{T.S.clock(o['하차 종료'])}")
c = o["현행"]
check("보정: 현행 터미널 시간 183±30분", abs(c["터미널에서 쓴 시간(분)"] - 183) <= 30, f"{c['터미널에서 쓴 시간(분)']:.0f}분")
check("보정: 1회전 출차 09:30±30분", abs(c["1회전 출차"] - 150) <= 30, T.S.clock(c["1회전 출차"]))
check("보정: 배송 종료 17:30±60분", abs(c["배송 종료"] - 630) <= 60, T.S.clock(c["배송 종료"]))

print()
print("모두 통과" if not fails else f"실패 {len(fails)}건: {fails}")
raise SystemExit(1 if fails else 0)
