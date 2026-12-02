"""레디박스 기대효과 계산 모형.

입력마다 근거(조사 보고서 번호)와 성격(실측·보도·가정)을 적는다.
결과는 모두 계산값이다. 가정이 들어간 줄은 표에 '가정'이라고 표시한다.
용기당 개수와 놓는 횟수는 모의실험 결과 파일(sim/results)에서 읽는다.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

RES = Path(__file__).parent / "results"

# ----------------------------------------------------------------------------
# 입력
# ----------------------------------------------------------------------------
INPUT = {
    # 기사 1인의 하루
    "인수_정리_시간_h": {"낮음": 1.0, "기준": 2.6, "높음": 3.37,
                    "근거": "높음 3시간 22분=2020 관찰 4명(10번 1). 기준 2.6시간=2025 쿠팡 퀵플렉스 "
                          "설문(06번 11). 낮음 1시간=사가와 1인 사례(10번 15)를 빌린 가정. 모두 하루 합계"},
    "하루_싣는_횟수": {"낮음": 2, "기준": 2, "높음": 1,
                  "근거": "2회전 사례(05번 2), 쿠팡 2~3회전(08번 8). 값은 가정. 새 방식의 인수 시간은 싣는 횟수만큼 듦"},
    "새_방식_인수_시간_h": {"사람이 미리 담아 둠": 20 / 60, "용기째 넣거나 바꿈": 10 / 60,
                     "근거": "아마존 교육 목표 12분 미만, 사례 20분(10번 12). 스피드플로어 대표 발언 5분(11번 5). "
                           "한 번 싣는 데 드는 시간. 20분과 10분은 가정"},
    "정차_탐색_절감_h": {"낮음": 0.0, "기준": 0.25, "높음": 0.5,
                   "근거": "실측 없음. 높음=아마존 회사 발표 '경로당 30분 이상'(12번 4). 기준은 가정"},
    "이동_절감_h": {"낮음": 0.0, "기준": 10 / 60, "높음": 23 / 60,
                "근거": "높음=아마존 경로의 기사 대 최적 차이 23분(09번 3). 한국 값 없음. 기준은 가정"},
    "배송_속도_개_per_h": {"값": 215 / (7 + 19 / 60),
                     "근거": "배송 215개에 7시간 19분(10번 1). 4명 관찰"},
    "하루_물량_개": {"값": 255, "근거": "2020 국토부(13번 15)"},
    "건당_수수료_원": {"값": 800, "근거": "CJ대한통운 서울(13번 13)"},
    "대리점_공제율": {"값": 0.15, "근거": "평균 10~15%(13번, 요약만 확인)"},
    # 터미널
    "터미널_기사_수": {"값": 100, "근거": "가정(계산 단위)"},
    "연간_운영일": {"값": 300, "근거": "가정(주 6일 안팎)"},
    "합의_원가_원_per_상자": {"값": 170, "근거": "2021 2차 합의문의 원가 상승요인(분류 개선+보험, 10번 8). "
                                      "분류 인건비만의 값은 이보다 작음"},
    "시급_원": {"값": 13000, "근거": "2026 서브터미널 구인(13번, 요약만 확인)"},
    "간접비_배수": {"값": 1.3, "근거": "가정"},
    "사람_담기_속도_개_per_h": {"낮음": 150, "기준": 200, "높음": 240,
                        "근거": "높음=아마존 가방 담기 평균 약 240개/시(12번 3, 비공식). 나머지는 가정"},
    "로봇_대당_처리_개_per_h": {"낮음": 42, "기준": 92, "높음": 221,
                        "근거": "Deppon 실제 42, 모의 92~221(07번 3). 바닥 주행 분류 로봇의 값"},
    "적재_시간대_h": {"아침 몰림": 3.0, "차수마다 미리": 5.0,
                  "근거": "7시 도착, 9시 30분~10시 출발(05번 2). 5시간은 이른 차수부터 채운다는 가정"},
    "임대료_원_per_m2_월": {"값": 10700, "근거": "수도권 상온 평당 35,300원(13번 19)"},
    "용기_자리_m2": {"값": 8.0, "근거": "가정(용기 바닥 4.7 m2 + 통로)"},
}

# 모의실험 결과에서 읽을 방식 (표시 이름 -> 결과 파일, 방식 머리 기호)
SIM_KEYS = {
    "구역 순서, 낱개": ("packing_summary.json", "A1+"),
    "구역 순서, 봉투형만 자루": ("packing_summary.json", "C6+"),
    "구역 순서, 소형 전부 자루": ("packing_summary.json", "C2+"),
    "주소 순서, 낱개": ("packing_summary.json", "A3+"),
    "삽입형 용기, 구역 순서": ("insert_summary.json", "A1+"),
}


def load_sim():
    out = {}
    for label, (fname, key) in SIM_KEYS.items():
        rows = json.loads((RES / fname).read_text(encoding="utf-8"))
        o = next(r for r in rows if r["policy"].split(" ")[0] == key and abs(r["small_share"] - 0.85) < 1e-9)
        out[label] = {"개수": round(o["n_safe_mean"], 1), "놓는_횟수": round(o["placements_full_mean"], 1)}
    return out


def v(key, sub="값"):
    return INPUT[key][sub]


def driver_time():
    """기사 1인 하루 절감 시간."""
    rows = []
    for stage, t_new in INPUT["새_방식_인수_시간_h"].items():
        if stage == "근거":
            continue
        for sc in ("낮음", "기준", "높음"):
            trips = v("하루_싣는_횟수", sc)
            load = max(0.0, v("인수_정리_시간_h", sc) - trips * t_new)
            search = v("정차_탐색_절감_h", sc)
            move = v("이동_절감_h", sc)
            total = load + search + move
            extra = total * v("배송_속도_개_per_h")
            income = extra * v("건당_수수료_원") * (1 - v("대리점_공제율"))
            rows.append({"단계": stage, "시나리오": sc, "싣는_횟수": trips, "인수_절감_h": round(load, 2),
                         "탐색_절감_h": search, "이동_절감_h": round(move, 2),
                         "합계_h": round(total, 2),
                         "인수_비중": round(load / total, 3) if total else 0.0,
                         "더_배송할_수_있는_개수": round(extra, 0),
                         "하루_수입_증가_원": round(income, -2)})
    return rows


def terminal_hours():
    n, days = v("터미널_기사_수"), v("연간_운영일")
    return [{"단계": r["단계"], "시나리오": r["시나리오"],
             "연간_절감_기사시간_h": round(r["합계_h"] * n * days, 0)} for r in driver_time()]


def stage1_labor_cost():
    """사람이 구역 순서대로 미리 담을 때의 건당 인건비."""
    out = []
    for sc in ("낮음", "기준", "높음"):
        rate = v("사람_담기_속도_개_per_h", sc)
        cost = v("시급_원") * v("간접비_배수") / rate
        out.append({"담기_속도_개_per_h": rate, "건당_인건비_원": round(cost, 1),
                    "합의_원가_대비": round(cost / v("합의_원가_원_per_상자"), 2)})
    return out


def robot_count(sim):
    """몰리는 시간대 처리량과 필요한 로봇 대수(올림)."""
    day = v("터미널_기사_수") * v("하루_물량_개")
    out = []
    for method in ("구역 순서, 낱개", "구역 순서, 봉투형만 자루", "구역 순서, 소형 전부 자루"):
        per_parcel = sim[method]["놓는_횟수"] / sim[method]["개수"]
        for window, hours in INPUT["적재_시간대_h"].items():
            if window == "근거":
                continue
            peak = day * per_parcel / hours
            row = {"적재 방식": method, "시간대": window, "시간당_놓는_횟수": round(peak, 0)}
            for sc in ("낮음", "기준", "높음"):
                row[f"로봇_대수_{sc}"] = math.ceil(peak / v("로봇_대당_처리_개_per_h", sc) - 1e-9)
            out.append(row)
    return out


def capex_ceiling():
    """건당 요금별로 5년 안에 회수되는 설비비 상한."""
    vol = v("터미널_기사_수") * v("하루_물량_개") * v("연간_운영일")
    space = v("터미널_기사_수") * v("용기_자리_m2") * v("임대료_원_per_m2_월") * 12
    staff = 4 * 30_000_000  # 가정: 운영 인력 4명, 1인 연 3,000만 원
    out = []
    for price in (50, 100, 150, 170):
        revenue = vol * price
        for om_rate in (0.05, 0.10):
            # 5년 회수: 5*(매출 - 인력 - 자리 - 유지비율*설비비) = 설비비
            capex = 5 * (revenue - staff - space) / (1 + 5 * om_rate)
            out.append({"건당_요금_원": price, "연_물량_만건": round(vol / 1e4, 0),
                        "연_매출_억": round(revenue / 1e8, 2), "연_유지비율": om_rate,
                        "용기_자리_임대_억": round(space / 1e8, 2),
                        "설비비_상한_억": round(capex / 1e8, 1)})
    return out


def capacity(sim):
    """용기 한 개와 하루 물량."""
    day = v("하루_물량_개")
    return [{"적재 방식": m, "용기당_개수": d["개수"], "하루_평균_물량_대비": round(d["개수"] / day, 2),
             "두_번_돌면": round(2 * d["개수"], 0)} for m, d in sim.items()]


def main():
    sim = load_sim()
    res = {"기사_시간": driver_time(), "터미널_연간_시간": terminal_hours(),
           "1단계_인건비": stage1_labor_cost(), "로봇_대수": robot_count(sim),
           "설비비_상한": capex_ceiling(), "용기_용량": capacity(sim), "모의실험_값": sim, "입력": INPUT}
    (RES / "effect_model.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    for key in ("기사_시간", "1단계_인건비", "로봇_대수", "설비비_상한", "용기_용량"):
        print(f"\n[{key}]")
        for r in res[key]:
            print("  " + " | ".join(f"{k} {val}" for k, val in r.items()))
    # 성질 검사
    dt = {(r["단계"], r["시나리오"]): r for r in res["기사_시간"]}
    for stage in ("사람이 미리 담아 둠", "용기째 넣거나 바꿈"):
        assert dt[(stage, "낮음")]["합계_h"] <= dt[(stage, "기준")]["합계_h"] <= dt[(stage, "높음")]["합계_h"]
    assert all(r["합계_h"] >= 0 for r in res["기사_시간"])
    cc = res["설비비_상한"]
    assert cc[0]["설비비_상한_억"] < cc[-1]["설비비_상한_억"]
    for r in res["로봇_대수"]:
        assert r["로봇_대수_낮음"] >= r["로봇_대수_기준"] >= r["로봇_대수_높음"]
        # 올림: 그 대수면 시간당 놓는 횟수를 처리할 수 있어야 한다
        for sc in ("낮음", "기준", "높음"):
            assert r[f"로봇_대수_{sc}"] * v("로봇_대당_처리_개_per_h", sc) >= r["시간당_놓는_횟수"] - 1
    print("\n성질 검사 통과")


if __name__ == "__main__":
    main()
