// 배송 기사 앱 데이터 · 일정 모델: 기사 하루 일정, 방문 순서(다시 짠 순서 포함), 정류장 상태, 교통 반영 도착 예정, 주소.
// 화면(app.js) · 지도(map.js)가 window.DRV 로 씀. 운영 관리와 같은 데이터:
//  - 기사 일정·카세트 적재: viz/data.js · viz/stage.js (모의 운영)
//  - 정류장·순서·구역: ops/routes_data.js · ops/route.js (인하대 주변 실제 도로·건물)
//  - 실시간 도로 상황: ops/live.js (카카오 교통 반영 길찾기)
// 시각은 07:00 이 0분. 기본은 실시간(st.live): 시계는 휴대폰의 실제 시각이고, 시연을 위해 기사가 늘 배송 중이라고 가정함
// (실제 시각을 '1회전 배송 → 2회전 배송'을 되풀이하는 일정 위의 한 점 st.t 로 옮기고, 화면에는 st.off 를 더해 실제 시각으로 보여 줌).
// 시연 설정에서 시각을 옮기면 그때부터 '시연 시각'(st.off 를 쓰지 않음). 처리 기록·다시 짠 순서는 이 휴대폰(localStorage)에만 남음.
// 센터에 알린 내용(rbReports)은 같은 기기의 운영 관리 '이슈 관리' 화면이 읽어 확인 표시를 돌려줌.
// 정류장은 계획 순서 번호(i)로 다룸: 카세트 칸(물리 위치)은 계획 번호로 정해지고, 방문 순서(seq)는 다시 짤 수 있음.
(() => {
  'use strict';
  const D = window.TERMINAL_DATA, RT = window.ROUTES, LIVE = window.LIVE;
  const { upper, cellName, dockOf } = window.RBC;
  const RB = D.readybox['17'], ROWS = RB.drivers, READY = RB.stage.ready, FILLED = RB.filled;
  const { cellOf, tripOf } = D.staged;
  const HAND = D.params.handover_min, ND = D.params.drivers, NP = D.parcels.driver.length;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 사생활 보호 모드 */ } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* 무시 */ } },
  };

  // ------------------------------------------------------------------
  // 상태
  // ------------------------------------------------------------------
  const st = {
    d: -1, t: 58, live: true, off: 0, cyc: '', speed: 1, view: 'home', trip: null, tripCas: null, open: null,   // speed: 실제 1초에 흐르는 분
    voice: store.get('rbVoice', false),          // 음성 안내 (정류장 도착 · 카세트 칸 · 준비 완료를 읽어 줌)
    basis: store.get('rbBasis2', 'now'),         // 교통 기준: now = 지금 실제 교통(기본), sim = 출차 시각의 교통 예측
    traffic: store.get('rbTrafficOn', true),     // 지도에 교통 색
  };
  const geo = { K: null, coder: null };   // 카카오 SDK · 주소 변환기 (map.js 가 채움)
  const hooks = { change() {} };          // 데이터가 늦게 도착했을 때 다시 그리기 (app.js 가 채움)

  // 기사 한 명의 미리 계산: 회전별 카세트 적재 시각, 계획 일정
  const DR = {};   // prepare() 가 채움
  function prepare(d) {
    const fill = [[], []];
    for (let i = 0; i < NP; i++) if (D.parcels.driver[i] === d) fill[tripOf(i)].push(FILLED[i]);
    const trips = [0, 1].map((tr) => {
      const R = RT.trips[d][tr], m = R.order.length;
      const zoneSlots = Array.from({ length: 5 }, () => []);
      R.order.forEach((s, i) => zoneSlots[R.stops[s].zone].push(i));   // 구역 안 칸 = 계획 순서
      const V0 = { seq: [...Array(m).keys()], arr: [...R.arr], dep: [...R.dep], start: R.start, end: R.end };
      return { R, fill: Float64Array.from(fill[tr]).sort(), zoneSlots, V0 };
    });
    const r = ROWS, c = D.current.drivers;
    Object.assign(DR, {
      d, trips, cell: cellName(cellOf(d)), dock: dockOf(d, ND),
      arrive: r.arrive[d], dep1: r.dep1[d], dep2: r.dep2[d], ready: READY[d], load2: Math.max(r.back[d], r.dep2[d] - HAND),
      back: r.back[d],
      termCur: c.dep1[d] - c.arrive[d] + c.dep2[d] - c.back[d],   // 같은 물량을 현행 방식으로 할 때 터미널에서 쓰는 시간 (모의실험)
      n: [trips[0].R.n, trips[1].R.n], m: [trips[0].R.order.length, trips[1].R.order.length], km: trips[0].R.len + trips[1].R.len,
    });
  }
  const ovKey = (tr) => `rbOrder-${st.d}-${tr}`;
  const OVC = {};   // 다시 짠 순서 (저장소를 매번 읽지 않게)
  const getOv = (tr) => { const k = ovKey(tr); if (!(k in OVC)) OVC[k] = store.get(k, null); return OVC[k]; };
  const setOv = (tr, v) => { OVC[ovKey(tr)] = v; if (v) store.set(ovKey(tr), v); else store.del(ovKey(tr)); };
  const viewOf = (tr) => getOv(tr) || DR.trips[tr].V0;          // 방문 순서·시각 (다시 짰으면 그 판)
  const backOf = () => viewOf(0).end, endOf = () => viewOf(1).end;
  const curTrip = (t) => (t < backOf() ? 0 : 1);
  const stopOf = (tr, i) => { const R = DR.trips[tr].R; return R.stops[R.order[i]]; };
  const llOf = (p) => [Number(p.lng.toFixed(6)), Number(p.lat.toFixed(6))];
  const TERM = RT.toLL(RT.TERM);
  const numOf = (tr, i) => viewOf(tr).seq.indexOf(i) + 1;                      // 방문 순서 번호

  // 방문 순서 기준 지금 상태: before · stop(n) · drive(n, k) · after
  function atOf(V, t) {
    if (t < V.start) return { kind: 'before' };
    let leave = V.start;
    for (let n = 0; n < V.seq.length; n++) {
      const i = V.seq[n];
      if (t < V.arr[i]) return { kind: 'drive', n, k: (t - leave) / Math.max(1e-6, V.arr[i] - leave) };
      if (t < V.dep[i]) return { kind: 'stop', n };
      leave = V.dep[i];
    }
    if (t < V.end) return { kind: 'drive', n: V.seq.length, k: (t - leave) / Math.max(1e-6, V.end - leave) };
    return { kind: 'after' };
  }

  // 처리 기록
  const logKey = () => `rbDriverLog-${st.d}${st.live ? '-live' : ''}`;   // 실시간(되풀이 일정)의 기록은 따로 두고 한 바퀴 돌 때마다 비움
  const PHOTOS = {};   // 정류장별 사진 미리보기 (새로고침하면 사라짐)
  const LOG = { all() { return store.get(logKey(), {}); }, put(k, v) { const a = this.all(); a[k] = { ...(a[k] || {}), ...v }; store.set(logKey(), a); } };

  function stopState(tr, i, t) {
    const V = viewOf(tr), rec = LOG.all()[`${tr}-${i}`];
    if (rec && rec.done) return 'done';
    const at = atOf(V, t);
    if (at.kind === 'stop' && V.seq[at.n] === i) return 'now';
    return t >= V.dep[i] ? 'done' : 'todo';
  }
  // 고객 요청 메모 (연출): 정류장의 절반쯤에 붙음
  const MEMOS = ['문 앞에 놓아 주세요', '벨 누르지 말고 문 앞에 놓아 주세요', '경비실에 맡겨 주세요', '부재 시 무인 택배함에 넣어 주세요', '도착하면 문자 주세요', '공동현관은 세대 호출을 눌러 주세요'];
  const memoOf = (tr, i) => { const h = ((st.d + 1) * 73 + tr * 31 + i * 17) % 13; return h < MEMOS.length ? MEMOS[h] : ''; };
  // 센터에 알린 내용: 기사 전체가 한 저장소를 쓰고, 운영 관리가 ack 를 채움
  const REPORTS = {
    all() { const a = store.get('rbReports', []); return Array.isArray(a) ? a : []; },
    add(r) { const a = this.all(); a.push(r); store.set('rbReports', a.slice(-30)); },
    mine() { return this.all().filter((r) => r.d === st.d); },
  };
  // 실시간(시연 가정): 지금 시각이 되풀이 일정의 어디인지. 일정은 계획 순서 기준(다시 짠 순서와 상관없이 한 바퀴 길이가 같게)
  function liveAt() {
    const now = Date.now() / 60000 + st.d * 7.3;   // 분. 기사마다 다른 자리에서 돌게 번호만큼 밀어 둠
    const ph = [[DR.dep1, DR.trips[0].V0.end], [DR.dep2, DR.trips[1].V0.end]], len = ph.map(([a, b]) => Math.max(1, b - a)), tot = len[0] + len[1];
    const pos = ((now % tot) + tot) % tot, k = pos < len[0] ? 0 : 1;
    return { t: ph[k][0] + pos - (k ? len[0] : 0), cyc: `${Math.floor(now / tot)}-${k}`, trip: k };
  }
  function nextStop(tr, t) { const V = viewOf(tr); for (const i of V.seq) if (stopState(tr, i, t) !== 'done') return i; return -1; }

  // ------------------------------------------------------------------
  // 실시간 도로 상황: 회전 경로의 교통 반영 구간 시간·도착 예정
  // ------------------------------------------------------------------
  const tripPts = (tr) => [llOf(TERM), ...viewOf(tr).seq.map((i) => llOf(stopOf(tr, i))), llOf(TERM)];
  function liveOf(tr) {
    const V = viewOf(tr), pts = tripPts(tr);
    // 예측 기준 시각은 회전 출발 시각으로 고정 (시계가 흘러도 다시 부르지 않게)
    const r = LIVE.trip(pts, st.basis, V.start, () => hooks.change());
    if (!r) { const err = LIVE.tripError(pts, st.basis, V.start); return { wait: !err, err }; }
    const legs = r.sections.map((s) => s.duration);
    const e = LIVE.eta(V, legs, st.t, atOf(V, st.t));
    // 늦음·빠름은 늘 원래 배차 계획과 비교 (순서를 다시 짜도 기준은 그대로)
    return { ...e, delay: e.back - DR.trips[tr].V0.end, road: r.sections, label: r.label, approx: r.approx };
  }
  const liveTxt = (L) => (L.road ? `${L.label}${L.approx ? ' · 일부 직선' : ''}` : L.err ? '교통 정보 없음 · 계획 시각으로 안내' : '교통 정보 받는 중…');

  // ------------------------------------------------------------------
  // 주소 (카카오 좌표 → 주소), 정류장 이름
  // ------------------------------------------------------------------
  // 카카오 주소 조회 결과는 기기에 오래 저장해 다시 쓰지 않고 이번 접속 동안만 기억함 (localStorage 에 남은 것은 지움)
  const ADDR = (() => { try { return JSON.parse(sessionStorage.getItem('rbAddr')) || {}; } catch (_) { return {}; } })();
  try { localStorage.removeItem('rbAddr'); } catch (_) { /* 저장소를 못 쓰는 모드 */ }
  const addrKey = (s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
  const pending = new Set();
  function addrOf(s) {
    const k = addrKey(s);
    if (ADDR[k]) return ADDR[k];
    if (geo.coder && !pending.has(k)) {
      pending.add(k);
      geo.coder.coord2Address(s.lng, s.lat, (res, status) => {
        pending.delete(k);
        if (status === geo.K.services.Status.OK && res[0]) {
          const a = res[0], road = a.road_address;
          ADDR[k] = { main: road ? (road.building_name || road.address_name) : a.address.address_name, sub: road && road.building_name ? road.address_name : (a.address ? a.address.address_name : '') };
          try { sessionStorage.setItem('rbAddr', JSON.stringify(ADDR)); } catch (_) { /* 저장 공간 부족·사생활 보호 모드 */ }
          hooks.change();
        }
      });
    }
    return null;
  }
  const stopTitle = (tr, i) => { const a = addrOf(stopOf(tr, i)); return a ? a.main : `정류장 ${numOf(tr, i)}번`; };
  const stopSub = (tr, i) => { const s = stopOf(tr, i), a = addrOf(s); return a && a.sub ? a.sub : `위치 ${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`; };
  // 길 안내 목적지 이름: 카카오맵 링크는 이름 · 위도 · 경도를 쉼표로 나누므로 이름 안의 쉼표는 띄어쓰기로 바꿈
  const naviName = (tr, i) => stopTitle(tr, i).replace(/\s*,\s*/g, ' ');
  const naviLink = (tr, i) => { const s = stopOf(tr, i); return `https://map.kakao.com/link/to/${encodeURIComponent(naviName(tr, i))},${s.lat},${s.lng}`; };
  const slotOf = (tr, i) => { const z = stopOf(tr, i).zone; return { z, k: DR.trips[tr].zoneSlots[z].indexOf(i) }; };


  // 새 순서 일정 (고정점까지는 그대로, 그 뒤는 카카오 시간 + 정류장별 배송 시간)
  function buildV(tr, anchorN, res) {
    const V = viewOf(tr), base = DR.trips[tr].V0, t = st.t;
    const seq = [...V.seq.slice(0, anchorN + 1), ...res.order, ...V.seq.slice(anchorN + 1).filter((i) => !res.order.includes(i))];
    const arr = [...V.arr], dep = [...V.dep];
    let leave = anchorN < 0 ? Math.max(t, V.start) : Math.max(t, V.dep[V.seq[anchorN]]);
    res.order.forEach((i, k) => { arr[i] = leave + res.legsNew[k] / 60; dep[i] = arr[i] + Math.max(0, base.dep[i] - base.arr[i]); leave = dep[i]; });
    return { seq, arr, dep, start: V.start, end: leave + res.legsNew[res.legsNew.length - 1] / 60, at: t };
  }
  const ptsOfSeq = (tr, seq) => [llOf(TERM), ...seq.map((i) => llOf(stopOf(tr, i))), llOf(TERM)];

  window.DRV = {
    D, RT, LIVE, ND, store, st, DR, geo, hooks, upper,
    prepare, getOv, setOv, viewOf, backOf, endOf, curTrip, stopOf, llOf, TERM, numOf, atOf,
    PHOTOS, LOG, REPORTS, memoOf, liveAt, stopState, nextStop, tripPts, ptsOfSeq, liveOf, liveTxt, buildV,
    stopTitle, stopSub, naviName, naviLink, slotOf,
  };
})();
