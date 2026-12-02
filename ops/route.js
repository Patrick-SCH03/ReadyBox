// 배송 경로: tools/build_routes.py 가 인하대 주변 실제 도로망·건물(OpenStreetMap)로 미리 계산한 정류장·순서·도로 거리
// (ops/routes_data.js) 를 읽어, 기사 일정(viz/stage.js 의 출차~복귀)에 맞춘 정류장별 도착·출발 시각과 차 위치를 만듦.
// 화면 좌표는 영역 북서쪽 모서리에서 km (x 동쪽, y 남쪽).
(() => {
  'use strict';
  const D = window.TERMINAL_DATA, RD = window.ROUTE_DATA;
  const ND = D.params.drivers;
  const rows = D.readybox['17'].drivers;

  const [S, W, N, E] = RD.bbox;
  const LAT0 = (S + N) / 2;
  const KX = (111.32 * Math.cos((LAT0 * Math.PI) / 180)), KY = 110.54;   // 1도 = km
  const toKm = (lat, lng) => ({ x: (lng - W) * KX, y: (N - lat) * KY });
  const toLL = (p) => ({ lat: N - p.y / KY, lng: W + p.x / KX });
  const AREA = { w: (E - W) * KX, h: (N - S) * KY };
  const TERM = toKm(RD.term[0], RD.term[1]);
  const SPEED = 24;                                   // 시속 km (도심 배송)
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * 1.3;   // 직선 × 우회 (끼워 넣기 어림용)

  const territory = (d) => { const [s, w, n, e] = RD.terr[d], a = toKm(n, w), b = toKm(s, e); return { x0: a.x, y0: a.y, w: b.x - a.x, h: b.y - a.y }; };

  // 정류장별 도착·출발 시각: 구간별 이동 시간(회전·도로 속도를 넣은 시간표, 없으면 거리)으로 나누고, 나머지는 상자 수로 나눈 배송 시간
  function buildTrip(d, tr) {
    const T = RD.drivers[d][tr];
    const stops = T.s.map(([lat, lng, n], k) => ({ ...toKm(lat, lng), lat, lng, n, zone: T.z[k] }));
    const order = T.o, n = stops.reduce((a, s) => a + s.n, 0);
    const legs = T.l.map((m) => m / 1000);
    const start = tr ? rows.dep2[d] : rows.dep1[d], end = tr ? rows.end[d] : rows.back[d], dur = end - start;
    const len = T.len / 1000;
    const w = T.lt || T.l, wsum = w.reduce((a, b) => a + b, 0) || 1;
    let travel = T.sec ? T.sec / 60 : (len / SPEED) * 60;
    if (travel > dur * 0.5) travel = dur * 0.5;
    const k = travel / wsum, svc = (dur - travel) / n;
    const arr = [], dep = [];
    let t = start;
    order.forEach((s, i) => { t += w[i] * k; arr.push(t); t += stops[s].n * svc; dep.push(t); });
    return { d, tr, n, stops, order, legs, base: T.base / 1000, len, sec: T.sec || 0, start, end, arr, dep, k };
  }
  const trips = Array.from({ length: ND }, (_, d) => [buildTrip(d, 0), buildTrip(d, 1)]);

  // 끼워 넣기 예시: 1회전 출차가 가장 늦은 기사의 늦게 온 상자를 2회전 경로에 최소 비용 삽입
  const carry = (() => {
    let dc = 0;
    for (let d = 0; d < ND; d++) if (rows.dep1[d] > rows.dep1[dc]) dc = d;
    const R = trips[dc][1], T = territory(dc);
    const p = { x: T.x0 + T.w * 0.5, y: T.y0 + T.h * 0.5 };
    const pts = [TERM, ...R.order.map((i) => R.stops[i]), TERM];
    let best = 1, bc = Infinity;
    for (let i = 1; i < pts.length; i++) { const c = dist(pts[i - 1], p) + dist(p, pts[i]) - dist(pts[i - 1], pts[i]); if (c < bc) { bc = c; best = i; } }
    return { d: dc, after: best, addKm: bc, x: p.x, y: p.y };
  })();

  // 시각 t 의 차 위치·상태
  function posAt(d, t) {
    const r = rows;
    if (t < r.dep1[d] || (t >= r.back[d] && t < r.dep2[d])) return { ...TERM, state: 'term', tr: t < r.dep1[d] ? 0 : 1, done: 0 };
    if (t >= r.end[d]) return { ...TERM, state: 'home', tr: 1, done: 0 };
    const tr = t < r.back[d] ? 0 : 1;
    const R = trips[d][tr], st = R.stops, o = R.order;
    let i = 0;
    while (i < o.length && R.dep[i] <= t) i++;
    if (i < o.length && t >= R.arr[i]) return { ...st[o[i]], state: 'stop', tr, done: i, at: i };
    const a = i === 0 ? TERM : st[o[i - 1]], b = i === o.length ? TERM : st[o[i]];
    const t0 = i === 0 ? R.start : R.dep[i - 1], t1 = i === o.length ? R.end : R.arr[i];
    const k = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1;
    // 그림 지도용 어림: 가로 먼저, 그다음 세로 (카카오맵에서는 길찾기 경로 위로)
    const dx = b.x - a.x, dy = b.y - a.y, tot = Math.abs(dx) + Math.abs(dy) || 1, f = k * tot;
    const x = Math.abs(dx) >= f ? a.x + Math.sign(dx) * f : b.x;
    const y = Math.abs(dx) >= f ? a.y : a.y + Math.sign(dy) * (f - Math.abs(dx));
    return { x, y, state: 'drive', tr, done: i, leg: i, k };
  }

  // 배송 끝난 상자 시각 (5분 막대용)
  const delivered = [];
  for (const pair of trips) for (const R of pair) R.order.forEach((s, i) => { for (let k = 0; k < R.stops[s].n; k++) delivered.push(R.dep[i]); });
  delivered.sort((a, b) => a - b);

  // 그 좌표를 담당 권역에 둔 기사 (권역 상자가 여럿 겹치면 가장 작은 것)
  function driverAt(lat, lng) {
    let best = -1, ba = Infinity;
    RD.terr.forEach(([s, w, n, e], d) => { if (lat >= s && lat <= n && lng >= w && lng <= e && (n - s) * (e - w) < ba) { ba = (n - s) * (e - w); best = d; } });
    return best;
  }

  window.ROUTES = { driverAt, AREA, TERM, territory, trips, posAt, carry, delivered, total: RD.total / 1000, totalBase: RD.totalBase / 1000, totalFixed: (RD.totalFixed || RD.totalBase) / 1000, time: RD.time || 0, timeFixed: RD.timeFixed || 0, model: RD.model || null, dist, toLL, src: RD.src };
})();
