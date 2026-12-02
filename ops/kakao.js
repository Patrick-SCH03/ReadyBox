// '배송 경로' 큰 지도를 카카오맵으로 그림. 설정(ops/config.js)에 JavaScript 키가 있을 때만 켜짐.
// 도로 경로는 ops/live.js 로 회전 출발 시각의 카카오 교통 예측을 받아, 남은 구간을 교통 상태 색(원활·서행·지체·정체)으로 그림.
// 정류장은 인하대 주변 실제 건물 좌표(ops/routes_data.js), 고른 기사의 경로는 /api/route(카카오 다중 경유지 길찾기)로
// 도로를 따라 다시 그림. 길찾기가 안 되면(키·권한 없음) 정류장을 직선으로 이음.
(() => {
  'use strict';
  const CFG = window.READYBOX_CONFIG || {};
  const RT = window.ROUTES;
  const enabled = !!CFG.kakaoJsKey;
  const toLL = RT.toLL;
  const C = toLL(RT.TERM);

  const S = { map: null, ready: false, failed: false, key: '', legs: [], dots: [], badges: [], extra: [], van: null, term: null, done: -1, road: new Map(), roadState: {} };
  let K = null;   // window.kakao.maps

  function mount(el) {
    if (!enabled || S.map || S.loading) return;
    S.loading = true;
    const sc = document.createElement('script');
    sc.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(CFG.kakaoJsKey)}&autoload=false`;
    sc.onload = () => window.kakao.maps.load(() => {
      K = window.kakao.maps;
      S.map = new K.Map(el, { center: new K.LatLng(C.lat, C.lng), level: 6 });
      S.map.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
      // 칸 크기가 바뀌면(창 폭 · 반응형 배치) 지도를 다시 맞추고 경로 범위도 다시 잡음 (안 하면 일부만 그려짐)
      if (window.ResizeObserver) new ResizeObserver(() => { S.map.relayout(); if (S.bounds) S.map.setBounds(S.bounds, 40, 40, 40, 40); }).observe(el);
      S.ready = true;
      if (S.onReady) S.onReady();
    });
    sc.onerror = () => { S.failed = true; if (S.onReady) S.onReady(); };
    document.head.appendChild(sc);
    // 키·도메인이 맞지 않으면 SDK 가 조용히 멈추므로 8초 안에 안 뜨면 그림 지도로
    setTimeout(() => { if (!S.ready) { S.failed = true; if (S.onReady) S.onReady(); } }, 8000);
  }

  const ll = (p) => { const a = toLL(p); return new K.LatLng(a.lat, a.lng); };
  const overlay = (pos, html, z = 1, yAnchor = 0.5) => { const o = new K.CustomOverlay({ position: pos, content: html, zIndex: z, yAnchor }); o.setMap(S.map); return o; };
  const clear = () => { for (const o of [...S.legs.flat(), ...S.dots, ...S.badges, ...S.extra]) o.setMap(null); S.legs = []; S.dots = []; S.badges = []; S.extra = []; };
  const dotHTML = (c, done) => `<div style="width:10px;height:10px;border-radius:50%;background:${done ? '#c9ced8' : c};border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.15)"></div>`;

  // 길찾기: 고른 기사의 회전 하나만, 회전 출발 시각의 교통 예측으로 (ops/live.js 가 창·저장소에 기억)
  const ptsOf = (R) => [RT.TERM, ...R.order.map((s) => R.stops[s]), RT.TERM].map((p) => { const a = toLL(p); return [Number(a.lng.toFixed(6)), Number(a.lat.toFixed(6))]; });
  function fetchRoad(id, R) {
    if (!window.LIVE) return;
    const pts = ptsOf(R);
    const v = window.LIVE.trip(pts, 'sim', R.start, () => { const w = window.LIVE.trip(pts, 'sim', R.start); if (w) { S.road.set(id, w); S.roadState[id] = 'ok'; } else S.roadState[id] = `fail:${window.LIVE.tripError(pts, 'sim', R.start) || ''}`; if (S.key === id) S.key = ''; if (S.redraw) S.redraw(); });
    if (v) { S.road.set(id, v); S.roadState[id] = 'ok'; } else S.roadState[id] = 'wait';
  }
  // 경로 그리기 (기사·회전이 바뀌거나 도로 경로가 도착했을 때)
  function drawRoute(sel, ZC) {
    clear();
    const R = sel.route, st = R.stops, o = R.order, id = `${sel.d}-${R.tr}`;
    if (!S.road.has(id)) fetchRoad(id, R);
    const road = S.road.get(id);
    const pts = [RT.TERM, ...o.map((s) => st[s]), RT.TERM];
    // 구간마다 선 여러 개(교통 상태 조각): 지난 구간은 회색, 남은 구간은 교통 색 (교통 정보가 없으면 구역 색)
    for (let i = 0; i < pts.length - 1; i++) {
      const toStop = i < o.length, base = toStop ? ZC[st[o[i]].zone] : '#9aa1b2', sec = road && road.sections[i], leg = [];
      const parts = sec ? window.RBC.trafficPieces(sec) : [[null, [[toLL(pts[i]).lng, toLL(pts[i]).lat], [toLL(pts[i + 1]).lng, toLL(pts[i + 1]).lat]]]];
      for (const [ts, path] of parts) {
        const c = ts != null && ts !== 0 && window.LIVE ? window.LIVE.TRAFFIC[ts][0] : base;
        const pl = new K.Polyline({ path: path.map(([x, y]) => new K.LatLng(y, x)), strokeWeight: toStop ? 5 : 3, strokeColor: c, strokeOpacity: 0.95, strokeStyle: toStop ? 'solid' : 'shortdash' });
        pl.setMap(S.map); pl.__c = c; leg.push(pl);
      }
      S.legs.push(leg);
    }
    o.forEach((s, i) => { S.dots.push(overlay(ll(st[s]), dotHTML(ZC[st[s].zone], false), 2)); S.dots[i].__c = ZC[st[s].zone]; });
    let lastZ = -1;
    o.forEach((s) => {
      if (st[s].zone === lastZ) return;
      lastZ = st[s].zone;
      S.badges.push(overlay(ll(st[s]), `<div style="transform:translateY(-22px);background:${ZC[lastZ]};color:#fff;font:800 12px Pretendard,'Malgun Gothic',sans-serif;padding:3px 9px;border-radius:10px;white-space:nowrap">구역 ${lastZ + 1}</div>`, 3));
    });
    if (sel.carry) S.extra.push(overlay(ll(sel.carry), '<div style="width:22px;height:22px;border-radius:50%;border:3px solid #d92d3a"></div>', 3));
    if (!S.term) S.term = overlay(ll(RT.TERM), '<div style="background:#0e1440;color:#fff;font:800 12px Pretendard,\'Malgun Gothic\',sans-serif;padding:4px 10px;border-radius:8px;white-space:nowrap">READY BOX 터미널</div>', 4);
    // 권역 정류장이 다 보이게
    const b = new K.LatLngBounds();
    o.forEach((s) => b.extend(ll(st[s])));
    S.bounds = b;
    S.map.setBounds(b, 40, 40, 40, 40);
    S.done = -1;
  }

  // 차 위치: 도로 경로가 있으면 그 구간 선을 따라 비례로
  function vanLL(sel) {
    const p = sel.pos, R = sel.route, road = S.road.get(`${sel.d}-${R.tr}`);
    if (p.state === 'drive' && road && road.sections[p.leg] && road.sections[p.leg].path.length > 1) {
      const [x, y] = window.RBC.along(road.sections[p.leg].path, p.k);
      return new K.LatLng(y, x);
    }
    return ll(p);
  }

  // 한 장면: 지도가 준비됐으면 true
  function render(sel, ZC, name) {
    if (!S.ready) return false;
    const id = `${sel.d}-${sel.route.tr}`;
    if (S.key !== id) { S.key = id; drawRoute(sel, ZC); }
    const o = sel.route.order, done = sel.pos.state === 'term' ? 0 : sel.pos.state === 'home' ? o.length : sel.pos.done;
    if (done !== S.done) {
      S.done = done;
      S.legs.forEach((leg, i) => leg.forEach((pl) => pl.setOptions({ strokeColor: i < done ? '#c9ced8' : pl.__c, strokeWeight: i < done ? 3 : i < o.length ? 5 : 3 })));
      S.dots.forEach((dt, i) => dt.setContent(dotHTML(dt.__c, i < done)));
    }
    const live = sel.pos.state === 'drive' || sel.pos.state === 'stop';
    const html = `<div style="display:flex;align-items:center;gap:6px;transform:translateX(calc(50% - 9px))"><div style="width:18px;height:18px;border-radius:50%;background:#d92d3a;border:3px solid #fff;box-shadow:0 0 0 6px rgba(217,45,58,.18)"></div><b style="font:800 13px Pretendard,'Malgun Gothic',sans-serif;color:#0b1020;background:#fff;padding:2px 6px;border-radius:6px">${name}</b></div>`;
    if (!S.van) S.van = overlay(vanLL(sel), html, 5);
    S.van.setContent(html);
    S.van.setPosition(vanLL(sel));
    if (S.vanOn !== live) { S.vanOn = live; S.van.setMap(live ? S.map : null); }
    return true;
  }

  const roadInfo = (d, tr) => { const id = `${d}-${tr}`, r = S.road.get(id); return r ? { km: r.sections.reduce((a, s) => a + s.distance, 0) / 1000, min: r.sections.reduce((a, s) => a + s.duration, 0) / 60, legs: r.sections.map((s) => s.duration), label: r.label || '', approx: r.approx || 0 } : S.roadState[id] || null; };
  const relayout = () => { if (S.map) S.map.relayout(); };
  window.KakaoView = { enabled, mount, render, roadInfo, relayout, state: S, set onReady(f) { S.onReady = f; }, set redraw(f) { S.redraw = f; } };
})();
