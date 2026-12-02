// 길찾기 중계: 브라우저가 보낸 경로 점들을 카카오모빌리티 길찾기로 바꿔 돌려줌. REST 키는 서버 환경 변수 KAKAO_REST_KEY 에만 둠.
// Vercel 에서는 배포 폴더 api/route.js 로, 로컬에서는 tools/serve.mjs 가 이 파일을 씀.
//
// 요청 (POST JSON)
//  - { points: [[경도, 위도]...], priority? }                → 지금 교통으로 도로 경로 (다중 경유지 길찾기, 30곳씩)
//  - { points, departure: 'YYYYMMDDHHMM' }                   → 그 출발 시각의 교통 예측으로 (미래 운행 정보 길찾기, 경유지 5곳씩)
//    둘 다 구간마다 { path, distance(m), duration(s), traffic: [[교통 상태, path 시작 번호]...] } 를 돌려줌
//    교통 상태: 0 정보 없음 · 1 정체 · 2 지체 · 3 서행 · 4 원활 · 6 사고(통행 불가)
//  - { mode: 'matrix', points, from? }                        → 지금 교통 기준 시간표 (다중 목적지 길찾기, 출발 점마다 1번)
//    { dur: [[초]], dist: [[m]] } (못 구한 칸은 null)
const URL_WP = 'https://apis-navi.kakaomobility.com/v1/waypoints/directions';
const URL_FUT = 'https://apis-navi.kakaomobility.com/v1/future/directions';
const URL_DEST = 'https://apis-navi.kakaomobility.com/v1/destinations/directions';
const MAX_WP = 30;          // 다중 경유지: 요청 하나의 경유지 수
const MAX_WP_FUT = 5;       // 미래 운행 정보: 요청 하나의 경유지 수
// 요청 하나가 부르는 카카오 호출 수를 묶어 두는 상한. 한 회전은 정류장 10곳 안팎(점 12개)이라 넉넉함
const MAX_POINTS = 40;      // 경로 하나의 점 수 (지금 교통 2번, 예측 8번까지 호출)
const MAX_MATRIX = 20;      // 시간표 점 수 (출발 점마다 1번)
const TIMEOUT_MS = 8000;    // 카카오 응답을 기다리는 시간
// 요청 빈도 상한 (1분). 서버 인스턴스의 메모리로 세는 것이라 인스턴스가 여럿이면 그만큼 느슨함: 폭주를 줄이는 용도
const RATE = { windowMs: 60000, perClient: 120, all: 600 };
// 서비스 지역(인천 미추홀구 둘레) 밖 좌표는 받지 않음 (남의 길찾기에 키가 쓰이지 않게)
const AREA = { lng: [126.55, 126.8], lat: [37.38, 37.52] };

const straight = (a, b) => ({ path: [a, b], distance: Math.round(haversine(a, b) * 1.25), duration: Math.round((haversine(a, b) * 1.25) / 6.7), traffic: [[0, 0]], approx: true });
function haversine([x1, y1], [x2, y2]) {
  const R = 6371000, r = Math.PI / 180, dy = (y2 - y1) * r, dx = (x2 - x1) * r;
  const h = Math.sin(dy / 2) ** 2 + Math.cos(y1 * r) * Math.cos(y2 * r) * Math.sin(dx / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const authErr = (r, j, route) => Object.assign(new Error(j.msg || j.message || (route && route.result_msg) || `HTTP ${r.status}`), { status: r.status });

// 카카오 구간 → 우리 구간 (도로 조각마다 교통 상태가 바뀌는 곳을 기록)
function toSection(sec, a, b) {
  const path = [], traffic = [];
  for (const road of sec.roads || []) {
    const st = Number.isInteger(road.traffic_state) ? road.traffic_state : 0;
    if (!traffic.length || traffic[traffic.length - 1][0] !== st) traffic.push([st, Math.max(0, path.length - 1)]);
    for (let i = 0; i < road.vertexes.length; i += 2) path.push([road.vertexes[i], road.vertexes[i + 1]]);
  }
  if (path.length < 2) return straight(a, b);
  return { path, distance: sec.distance, duration: sec.duration, traffic };
}

// 점 [lng, lat] 목록 → 구간 (점 수 - 1 개). departure 가 있으면 그 시각의 교통 예측
export async function solve(points, key, priority = 'RECOMMEND', departure = null) {
  const out = [];
  const per = departure ? MAX_WP_FUT : MAX_WP;
  for (let s = 0; s < points.length - 1; s += per + 1) {
    const chunk = points.slice(s, Math.min(points.length, s + per + 2));
    let sections = null;
    try {
      let r;
      if (departure) {
        const q = new URLSearchParams({
          origin: `${chunk[0][0]},${chunk[0][1]}`, destination: `${chunk[chunk.length - 1][0]},${chunk[chunk.length - 1][1]}`,
          departure_time: departure, priority, car_type: '1',
        });
        if (chunk.length > 2) q.set('waypoints', chunk.slice(1, -1).map(([x, y]) => `${x},${y}`).join('|'));
        r = await fetch(`${URL_FUT}?${q}`, { headers: { Authorization: `KakaoAK ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } else {
        const body = { origin: { x: chunk[0][0], y: chunk[0][1] }, destination: { x: chunk[chunk.length - 1][0], y: chunk[chunk.length - 1][1] }, waypoints: chunk.slice(1, -1).map(([x, y]) => ({ x, y })), priority, car_type: 1 };
        r = await fetch(URL_WP, { method: 'POST', headers: { Authorization: `KakaoAK ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      }
      const j = await r.json();
      const route = j.routes && j.routes[0];
      if (r.ok && route && route.result_code === 0 && route.sections && route.sections.length === chunk.length - 1) {
        sections = route.sections.map((sec, i) => toSection(sec, chunk[i], chunk[i + 1]));
      } else if (r.status === 401 || r.status === 403 || r.status === 429) {
        throw authErr(r, j, route);
      }
    } catch (e) {
      if (e.status) throw e;
    }
    // 이 묶음이 실패하면 직선으로 채움 (가까운 점·도로 밖 점 등)
    if (!sections) sections = chunk.slice(1).map((p, i) => straight(chunk[i], p));
    out.push(...sections);
  }
  return out;
}

// 출발 점마다 나머지 점들까지 지금 교통 기준 소요 시간 (다중 목적지 길찾기)
export async function matrix(points, from, key) {
  const n = points.length;
  const dur = Array.from({ length: n }, () => Array(n).fill(null)), dist = Array.from({ length: n }, () => Array(n).fill(null));
  for (let i = 0; i < n; i++) { dur[i][i] = 0; dist[i][i] = 0; }
  const one = async (o) => {
    const destinations = points.map(([x, y], k) => ({ x, y, key: String(k) })).filter((_, k) => k !== o);
    const r = await fetch(URL_DEST, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `KakaoAK ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ origin: { x: points[o][0], y: points[o][1] }, destinations, radius: 10000, priority: 'TIME' }) });
    const j = await r.json();
    if (r.status === 401 || r.status === 403 || r.status === 429) throw authErr(r, j);
    for (const rt of j.routes || []) if (rt.result_code === 0 && rt.summary) { const k = +rt.key; dur[o][k] = rt.summary.duration; dist[o][k] = rt.summary.distance; }
  };
  for (let i = 0; i < from.length; i += 4) await Promise.all(from.slice(i, i + 4).map(one));   // 4개씩 동시에
  return { dur, dist };
}

const okPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] >= AREA.lng[0] && p[0] <= AREA.lng[1] && p[1] >= AREA.lat[0] && p[1] <= AREA.lat[1];

export async function handle(body, key) {
  if (!key) return { status: 501, json: { error: '서버에 KAKAO_REST_KEY 가 없음' } };
  const pts = body && body.points;
  const mat = body && body.mode === 'matrix';
  const max = mat ? MAX_MATRIX : MAX_POINTS;
  if (!Array.isArray(pts) || pts.length < 2 || pts.length > max || !pts.every(okPoint)) {
    return { status: 400, json: { error: `points 는 서비스 지역 안 [경도, 위도] 2~${max}개` } };
  }
  try {
    if (mat) {
      const from = Array.isArray(body.from) ? body.from.filter((i) => Number.isInteger(i) && i >= 0 && i < pts.length) : pts.map((_, i) => i);
      return { status: 200, json: { ...(await matrix(pts, [...new Set(from)], key)), at: Date.now() } };
    }
    // 길 고르는 기준: RECOMMEND(추천, 기본) · TIME(빠른 길) · DISTANCE(짧은 길)
    const pr = ['RECOMMEND', 'TIME', 'DISTANCE'].includes(body.priority) ? body.priority : 'RECOMMEND';
    const dep = typeof body.departure === 'string' && /^\d{12}$/.test(body.departure) ? body.departure : null;
    const sections = await solve(pts, key, pr, dep);
    return { status: 200, json: { sections, approx: sections.filter((s) => s.approx).length, departure: dep, at: Date.now() } };
  } catch (e) {
    return { status: e.status || 502, json: { error: `카카오 길찾기 거절: ${e.message}` } };
  }
}

// 요청 빈도 세기: 최근 1분 동안 이 요청자 · 전체가 상한 안이면 true
const seen = new Map();   // 요청자 → 최근 요청 시각들
export function allow(client, now = Date.now()) {
  let total = 0;
  for (const [c, ts] of seen) {
    while (ts.length && now - ts[0] >= RATE.windowMs) ts.shift();
    if (ts.length) total += ts.length; else seen.delete(c);
  }
  const mine = seen.get(client) || [];
  if (mine.length >= RATE.perClient || total >= RATE.all) return false;
  mine.push(now); seen.set(client, mine);
  return true;
}

// Vercel 서버 함수
export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST 만' }); return; }
  // 다른 사이트의 화면이 이 중계를 빌려 쓰지 못하게 함 (브라우저가 붙이는 Origin 이 우리 주소일 때만)
  const origin = req.headers.origin;
  if (origin && ![req.headers.host, req.headers['x-forwarded-host']].includes(origin.replace(/^https?:\/\//, ''))) { res.status(403).json({ error: '허용하지 않는 출처' }); return; }
  const client = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (!allow(client)) { res.status(429).json({ error: '요청이 너무 잦음. 잠시 뒤 다시' }); return; }
  const r = await handle(req.body, process.env.KAKAO_REST_KEY);
  res.status(r.status).json(r.json);
}
