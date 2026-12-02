// 셀 동시 담기 연출: viz/data.js 다음에 읽어 window.TERMINAL_DATA.readybox 의 담긴 시각·기사 일정을 바꿔 씀.
// 트윈(twin/)과 운영 화면(ops/)이 같이 씀. 원래 시뮬 값은 readybox[k].sim 에 남김.
// 시뮬(sim/terminal_sim.py)과 다른 점 셋:
//  1) 담는 주체: 시뮬은 담는 자리 17·25개(자리당 300개/시)가 기사 순서대로 돌아 한때 한두 셀만 일함.
//     연출은 셀 20개마다 격자 로봇 4대(대당 32초 왕복)가 동시에 담음. 셀당 450개/시, 전체 9,000개/시.
//  2) 차수 마감 대기 없음: 시뮬은 차수 하차가 끝나고 배치 계산(plan_min) 뒤에 담기 시작. 연출은 보관대에 닿는 대로 담음.
//  3) 기사 일정: 시뮬과 같은 규칙(준비되면 호출받아 도착, 인계 뒤 출차, 배송 시간은 시뮬 값)으로 연출 준비 시각에서 다시 계산.
// 담는 순서는 보관대에 닿은 상자 중 시뮬 준비 시각(그 기사·회전의 마지막 상자)이 이른 것부터.
(() => {
  'use strict';
  const D = window.TERMINAL_DATA;
  if (!D || D.staged) return;
  const P = D.parcels, NP = P.driver.length, ND = D.params.drivers, H = D.params.handover_min;
  const ROBOTS = 4, ROBOT_SEC = 32;                     // 셀당 격자 로봇 수, 한 대가 상자 하나를 놓고 오는 시간
  const NCELL = 20, PER_CELL = ND / NCELL;              // 셀 20개, 셀당 기사 6명

  // 배치와 셀 보관대 도착 시각: twin/twin.js 와 같은 규칙
  const cellOf = (d) => (d < ND / 2 ? 0 : NCELL / 2) + Math.floor((d % (ND / 2)) / PER_CELL);
  const tripOf = (i) => (P.wave[i] < D.params.trip1_waves ? 0 : 1);
  const BAY0 = -73.75, PITCH = 2.5, DOCK_Z = [-7, 0, 7], LINE_SPEED = 72;
  const atCell = new Float64Array(NP);
  for (let i = 0; i < NP; i++) {
    const d = P.driver[i];
    atCell[i] = P.release[i] + (6 + Math.abs(DOCK_Z[i % 3]) + (BAY0 + (d % (ND / 2)) * PITCH + 88) + 7) / LINE_SPEED;
  }
  const byCell = Array.from({ length: NCELL }, () => []);
  for (let i = 0; i < NP; i++) byCell[cellOf(P.driver[i])].push(i);

  // numpy percentile 과 같은 선형 보간
  function pct(a, q) {
    const s = [...a].sort((x, y) => x - y), k = (s.length - 1) * q, lo = Math.floor(k);
    return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (k - lo);
  }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

  // 셀 하나 담기: 보관대에 닿은 상자 중 준비 시각이 이른 것부터, 그때 일하는 로봇 수(robotsAt)로 번갈아 놓음
  function fillCell(cell, at, dueOf, robotsAt, f, clamp) {
    const items = [...cell].sort((a, b) => at(a) - at(b));
    const wait = [];
    let n = 0, tau = -Infinity;
    while (n < items.length || wait.length) {
      if (!wait.length) tau = Math.max(tau, at(items[n]));
      while (n < items.length && at(items[n]) <= tau) wait.push(items[n++]);
      let b = 0;
      for (let q = 1; q < wait.length; q++) {
        const dq = dueOf(wait[q]), db = dueOf(wait[b]);
        if (dq < db || (dq === db && at(wait[q]) < at(wait[b]))) b = q;
      }
      const i = wait.splice(b, 1)[0];
      let r = robotsAt(tau);
      while (r <= 0) { tau = robotsAt.until; r = robotsAt(tau); }   // 셀 전체가 멈추면 다시 돌 때까지 기다림
      tau += ROBOT_SEC / r / 60;                                     // 4대가 번갈아 놓으니 셀 전체로는 8초에 하나
      f[i] = clamp ? Math.min(tau, dueOf(i)) : tau;
    }
  }
  const readyOf = (f) => {
    const ready = Array.from({ length: ND }, () => [0, 0]);
    for (let i = 0; i < NP; i++) { const r = ready[P.driver[i]], k = tripOf(i); if (f[i] > r[k]) r[k] = f[i]; }
    return ready;
  };
  // 준비 시각 → 기사 일정: 준비되면 호출받아 도착, 인계 뒤 출차, 배송 시간은 시뮬 값
  function schedule(ready, R0) {
    const o = { arrive: [], dep1: [], back: [], dep2: [], end: [], at_terminal: [], handling: [], n1: R0.n1, n2: R0.n2 };
    for (let d = 0; d < ND; d++) {
      const a = ready[d][0], d1 = a + H, b = d1 + (R0.back[d] - R0.dep1[d]);
      const d2 = Math.max(b, ready[d][1]) + H, e = d2 + (R0.end[d] - R0.dep2[d]);
      o.arrive.push(a); o.dep1.push(d1); o.back.push(b); o.dep2.push(d2); o.end.push(e);
      o.at_terminal.push(d1 - a + d2 - b); o.handling.push(0);
    }
    return o;
  }

  function stage(R) {
    const simF = R.filled;
    const due = Array.from({ length: ND }, () => [0, 0]);   // 기사·회전별 시뮬 준비 시각
    for (let i = 0; i < NP; i++) { const r = due[P.driver[i]], k = tripOf(i); if (simF[i] > r[k]) r[k] = simF[i]; }
    const dueOf = (i) => due[P.driver[i]][tripOf(i)];
    const at = (i) => Math.min(atCell[i], simF[i]);        // 보관대 도착은 시뮬 담긴 시각보다 늦지 않게
    const f = new Float64Array(NP);
    // 시뮬 준비 시각을 넘기지 않게 하는 안전장치(clamp). 지금 값(셀당 8초)에서는 걸리지 않음
    for (const cell of byCell) fillCell(cell, at, dueOf, () => ROBOTS, f, true);
    const ready = readyOf(f);
    const R0 = R.drivers;
    const o = schedule(ready, R0);
    const summary = {
      ...R.summary,
      '터미널에서 쓴 시간(분)': mean(o.at_terminal),
      '터미널 시간 상위 10%(분)': pct(o.at_terminal, 0.9),
      '1회전 출차': mean(o.dep1),
      '2회전 출차': mean(o.dep2),
      '배송 종료': mean(o.end),
      '배송 종료(가장 늦은 기사)': Math.max(...o.end),
    };
    return { filled: Array.from(f), drivers: o, fill_end: Math.max(...f), summary, ready, arrival: Float64Array.from(atCell, (x, i) => Math.min(x, simF[i])), due };
  }

  for (const k of Object.keys(D.readybox)) {
    const R = D.readybox[k];
    const { ready, arrival, due, ...s } = stage(R);
    R.sim = { filled: R.filled, drivers: R.drivers, fill_end: R.fill_end, summary: R.summary };
    Object.assign(R, s);
    R.stage = { ready, arrival, due };
  }

  // 고장 시험: 셀 하나의 로봇 down 대가 t0 부터 dur 분 동안 멈추면 그 셀 기사들의 출차가 얼마나 늦어지나.
  // 같은 담기 규칙으로 그 셀만 다시 계산 (안전장치 없이). 결과는 기사·회전별 원래 출차와 새 출차.
  function whatIf(k, cell, t0, down, dur) {
    const R = D.readybox[k], st = R.stage, f = Float64Array.from(R.filled);
    const at = (i) => st.arrival[i], dueOf = (i) => st.due[P.driver[i]][tripOf(i)];
    const t1 = t0 + dur, robotsAt = (tau) => (tau >= t0 && tau < t1 ? ROBOTS - down : ROBOTS);
    robotsAt.until = t1;
    fillCell(byCell[cell], at, dueOf, robotsAt, f, false);
    const o = schedule(readyOf(f), R.sim.drivers), rows = [];
    for (let d = 0; d < ND; d++) {
      if (cellOf(d) !== cell) continue;
      rows.push({ d, dep1: R.drivers.dep1[d], dep1New: o.dep1[d], dep2: R.drivers.dep2[d], dep2New: o.dep2[d], end: R.drivers.end[d], endNew: o.end[d] });
    }
    return rows;
  }
  D.staged = { robots_per_cell: ROBOTS, robot_sec: ROBOT_SEC, cells: NCELL, cellOf, tripOf, whatIf };
})();
