// 실시간 도로 상황(카카오 교통 정보) 공용 모듈: 운영 관리(ops)와 배송 기사 앱(driver)이 같이 씀. window.LIVE
//  - 교통 기준: 'sim' = 시연 시각의 교통 예측(미래 운행 정보, 다음에 오는 같은 시각), 'now' = 지금 실제 교통(다중 경유지)
//  - trip(): 회전 경로를 교통 반영 길찾기로 받아 구간별 소요 시간·교통 상태를 줌 (휴대폰·창에 저장해 다시 씀)
//  - eta(): 계획 일정에 카카오 구간 시간을 넣어 정류장별 도착 예정·복귀 예정을 다시 계산
//  - reorder(): 남은 정류장 사이 지금 교통 시간표(다중 목적지)로, 카세트 구역 순서를 지키며 가장 빠른 순서를 찾음
// 시각 단위는 분(07:00 = 0), 카카오 시간은 초.
(() => {
  'use strict';
  const CFG = window.READYBOX_CONFIG || {};
  const API = CFG.routeApi || '/api/route';
  const TTL_NOW = 10 * 60 * 1000;        // 지금 교통은 10분 동안만 다시 씀
  const mem = new Map();
  const waiting = new Map();   // 받는 중인 요청 → 끝나면 부를 함수들 (같은 경로를 두 곳에서 기다릴 수 있음)
  // 길찾기 결과는 이번 접속 동안만 다시 씀 (카카오 응답을 기기에 오래 쌓아 두지 않음)
  const ls = {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (_) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 저장 공간 부족·사생활 보호 모드 */ } },
  };
  // 교통 상태 색 · 이름 (카카오 traffic_state)
  const TRAFFIC = { 0: ['#8b93a7', '정보 없음'], 1: ['#e11d48', '정체'], 2: ['#f97316', '지체'], 3: ['#eab308', '서행'], 4: ['#16a34a', '원활'], 6: ['#7f1d1d', '사고'] };

  // 시연 시각(분) → 다음에 오는 같은 한국 시각 'YYYYMMDDHHMM' (미래 운행 정보는 지금 이후만 받음)
  function departure(simMin) {
    const now = Date.now(), kst = new Date(now + 9 * 3600e3);                  // UTC 필드로 한국 시각을 다룸
    const hm = 7 * 60 + Math.round(simMin), d = new Date(kst);
    d.setUTCHours(Math.floor(hm / 60), hm % 60, 0, 0);
    if (d.getTime() - kst.getTime() < 3 * 60e3) d.setUTCDate(d.getUTCDate() + 1);
    const p = (n) => String(n).padStart(2, '0');
    const tomorrow = d.getUTCDate() !== kst.getUTCDate();
    return { code: `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}`, label: `${tomorrow ? '내일' : '오늘'} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` };
  }

  const keyOf = (pts) => pts.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(';');
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };

  // 경로 점 [lng, lat] 목록 → { sections, basis, label, at } (없으면 null 을 주고 받으러 감, 받으면 onUpdate 호출)
  //  basis 'sim' 이면 출발 시연 시각 startMin 의 예측, 'now' 면 지금 교통
  const tripKey = (pts, dep) => `rbLive:${hash(keyOf(pts))}:${dep ? dep.code.slice(8) : 'now'}`;   // 예측은 시각(시분)으로, 지금은 하나로
  //  queue 가 참이면 이미 받는 중인 요청에도 onUpdate 를 줄 세움 (화면 그리기는 받는 동안 여러 번 부르므로 기본은 첫 호출 것만)
  function trip(pts, basis, startMin, onUpdate, queue) {
    const dep = basis === 'sim' ? departure(startMin) : null;
    const k = tripKey(pts, dep);
    const hit = mem.get(k) || ls.get(k);
    const fresh = hit && (dep ? hit.dep === dep.code.slice(8) && Date.now() - hit.at < 24 * 3600e3 : Date.now() - hit.at < TTL_NOW);
    if (hit) mem.set(k, hit);
    const err = mem.get(`${k}:err`);
    if (!fresh && waiting.has(k)) { if (onUpdate && queue) waiting.get(k).push(onUpdate); }
    else if (!fresh && !(err && Date.now() - err.at < 60e3)) {   // 실패하면 1분 동안은 다시 부르지 않음
      mem.delete(`${k}:err`);
      waiting.set(k, onUpdate ? [onUpdate] : []);
      const done = () => { const fns = waiting.get(k) || []; waiting.delete(k); fns.forEach((f) => f()); };
      fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dep ? { points: pts, departure: dep.code } : { points: pts }) })
        .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
        .then(({ ok, j }) => {
          if (!ok || !j.sections || j.sections.length !== pts.length - 1) { mem.set(`${k}:err`, { msg: j.error || '길찾기 실패', at: Date.now() }); done(); return; }
          const v = { sections: j.sections, basis, label: dep ? `${dep.label} 같은 시각 교통 예측` : '지금 실제 교통', dep: dep ? dep.code.slice(8) : null, at: Date.now(), approx: j.approx || 0 };
          mem.set(k, v); ls.set(k, v);
          done();
        })
        .catch(() => { mem.set(`${k}:err`, { msg: '연결 실패', at: Date.now() }); done(); });
    }
    return hit || null;
  }
  // trip() 을 기다리는 판: 받은 값(또는 저장된 값)으로 끝남
  function tripAsync(pts, basis, startMin) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error(tripError(pts, basis, startMin) || '길찾기 실패'));
      const v = trip(pts, basis, startMin, () => { const w = trip(pts, basis, startMin); if (w) resolve(w); else fail(); }, true);
      if (v) resolve(v);
      else if (!waiting.has(tripKey(pts, basis === 'sim' ? departure(startMin) : null))) fail();   // 방금 실패해서 다시 안 부르는 동안
    });
  }
  const tripError = (pts, basis, startMin) => { const e = mem.get(`${tripKey(pts, basis === 'sim' ? departure(startMin) : null)}:err`); return e ? e.msg : null; };

  // 도착 예정 다시 계산
  //  V: { seq: [계획 위치 번호...], arr: 번호→분, dep: 번호→분, start, end }  (계획 일정, 방문 순서)
  //  legs: 방문 순서 구간별 초 (seq.length + 1 개, 마지막은 터미널로)
  //  t: 지금 시연 시각, at: 지금 상태 { kind: 'before'|'stop'|'drive'|'after', n(방문 순서 위치), k(구간 진행 비율) }
  //  돌려줌: { arr: 번호→분, back(복귀·배송 끝 예정), delay(분, + 는 늦음) }
  function eta(V, legs, t, at) {
    const m = V.seq.length, arr = {}, svc = (i) => Math.max(0, V.dep[i] - V.arr[i]);
    let clock, n0;
    if (at.kind === 'after') return { arr: { ...V.arr }, back: V.end, delay: 0 };
    if (at.kind === 'before') { clock = Math.max(t, V.start); n0 = 0; }
    else if (at.kind === 'stop') { const i = V.seq[at.n]; for (let q = 0; q < at.n; q++) arr[V.seq[q]] = V.arr[V.seq[q]]; arr[i] = V.arr[i]; clock = t + Math.max(0, V.dep[i] - Math.max(t, V.arr[i])); n0 = at.n + 1; }
    else { for (let q = 0; q < at.n; q++) arr[V.seq[q]] = V.arr[V.seq[q]]; clock = t + ((1 - at.k) * legs[at.n]) / 60; if (at.n < m) { arr[V.seq[at.n]] = clock; clock += svc(V.seq[at.n]); } n0 = at.n + 1; }
    for (let n = n0; n < m; n++) { const i = V.seq[n]; clock += legs[n] / 60; arr[i] = clock; clock += svc(i); }
    const back = at.kind === 'drive' && at.n === m ? clock : clock + legs[m] / 60;
    return { arr, back, delay: back - V.end };
  }

  // 지금 교통 시간표 (다중 목적지). pts[0] = 출발 점, 마지막 = 터미널. 터미널 줄은 안 받음
  async function matrix(pts) {
    const k = `rbMat:${hash(keyOf(pts))}`, hit = mem.get(k);
    if (hit && Date.now() - hit.at < TTL_NOW) return hit;
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'matrix', points: pts, from: pts.slice(0, -1).map((_, i) => i) }) });
    const j = await r.json();
    if (!r.ok || !j.dur) throw new Error(j.error || `HTTP ${r.status}`);
    mem.set(k, j);
    return j;
  }

  // 남은 정류장 순서 다시 짜기
  //  start: [lng, lat] 출발 점(터미널 또는 고정한 다음 정류장), stops: [{ id, ll: [lng, lat], zone }] 지금 순서, term: [lng, lat]
  //  카세트 구역 순서(문 쪽 구역부터)를 지킴: 아직 안 간 정류장 중 가장 작은 구역만 다음으로 고를 수 있음
  //  돌려줌: { order: [id...], oldSec, newSec, legsNew: 초[], matrixAt }
  async function reorder(start, stops, term) {
    const pts = [start, ...stops.map((s) => s.ll), term], n = stops.length;
    const M = await matrix(pts);
    const big = 36e5, D = (a, b) => { const v = M.dur[a] && M.dur[a][b]; return Number.isFinite(v) ? v : big; };
    const cost = (seq) => { let c = 0, p = 0; for (const j of seq) { c += D(p, j); p = j; } return c + D(p, n + 1); };
    const oldSeq = stops.map((_, k) => k + 1);
    // 동적계획: dp[mask][j] = 출발에서 mask 의 정류장을 다 들르고 j 에서 끝나는 최소 시간
    const full = (1 << n) - 1, dp = new Float64Array((full + 1) * n).fill(Infinity), par = new Int16Array((full + 1) * n).fill(-1);
    const minZone = (mask) => { let z = 99; for (let j = 0; j < n; j++) if (!(mask & (1 << j)) && stops[j].zone < z) z = stops[j].zone; return z; };
    const z0 = minZone(0);
    for (let j = 0; j < n; j++) if (stops[j].zone === z0) dp[(1 << j) * n + j] = D(0, j + 1);
    for (let mask = 1; mask <= full; mask++) {
      const zn = minZone(mask);
      for (let j = 0; j < n; j++) {
        const v = dp[mask * n + j];
        if (!Number.isFinite(v)) continue;
        for (let q = 0; q < n; q++) {
          if (mask & (1 << q) || stops[q].zone !== zn) continue;
          const nm = mask | (1 << q), c = v + D(j + 1, q + 1);
          if (c < dp[nm * n + q]) { dp[nm * n + q] = c; par[nm * n + q] = j; }
        }
      }
    }
    let best = -1, bc = Infinity;
    for (let j = 0; j < n; j++) { const c = dp[full * n + j] + D(j + 1, n + 1); if (c < bc) { bc = c; best = j; } }
    const seq = [];
    for (let mask = full, j = best; j >= 0;) { seq.push(j + 1); const pj = par[mask * n + j]; mask ^= 1 << j; j = pj; }
    seq.reverse();
    const oldSec = cost(oldSeq), newSec = Math.min(bc, oldSec);
    const useSeq = bc < oldSec - 1 ? seq : oldSeq;
    const legsNew = []; let p = 0; for (const j of useSeq) { legsNew.push(D(p, j)); p = j; } legsNew.push(D(p, n + 1));
    return { order: useSeq.map((k) => stops[k - 1].id), oldSec, newSec, legsNew, changed: useSeq !== oldSeq, matrixAt: M.at };
  }

  window.LIVE = { TRAFFIC, departure, trip, tripAsync, tripError, eta, reorder };
})();
