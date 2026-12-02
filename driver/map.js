// 배송 기사 앱 지도: 카카오맵(교통 색 경로 · 정류장 · 내 차), 키·도메인이 맞지 않으면 그림 지도(SVG).
// window.DRV.map 으로 내보냄 (load · draw · vanLL · focus · M)
(() => {
  'use strict';
  const DRV = window.DRV, RBC = window.RBC, CFG = window.READYBOX_CONFIG || {};
  const { st, LIVE, TERM, viewOf, stopOf, stopState, curTrip, atOf } = DRV;
  const { ZC } = RBC;
  const $ = (id) => document.getElementById(id);
  let K = null, map = null, mapFailed = false;

  // 카카오맵 (없거나 실패하면 그림 지도)
  function loadKakao() {
    if (!CFG.kakaoJsKey) { mapFailed = true; return; }
    const sc = document.createElement('script');
    sc.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(CFG.kakaoJsKey)}&autoload=false&libraries=services`;
    sc.onload = () => window.kakao.maps.load(() => {
      K = window.kakao.maps;
      DRV.geo.K = K; DRV.geo.coder = new K.services.Geocoder();
      map = new K.Map($('map'), { center: new K.LatLng(TERM.lat, TERM.lng), level: 5 });
      M.fitFor = ''; M.sig = '';
      DRV.hooks.change();
    });
    sc.onerror = () => { mapFailed = true; DRV.hooks.change(); };
    document.head.appendChild(sc);
    setTimeout(() => { if (!map) { mapFailed = true; DRV.hooks.change(); } }, 8000);   // 등록 안 된 주소에서는 SDK 가 조용히 멈춤
  }
  const M = { objs: [], van: null, fitFor: '', sig: '' };
  const LL = (p) => new K.LatLng(p.lat, p.lng);
  // 차 위치: 방문 순서 기준 지금 구간 위
  function vanLL(tr, L) {
    if (curTrip(st.t) !== tr) return null;
    const V = viewOf(tr), at = atOf(V, st.t);
    if (at.kind === 'stop') return stopOf(tr, V.seq[at.n]);
    if (at.kind !== 'drive') return null;
    const a = at.n === 0 ? TERM : stopOf(tr, V.seq[at.n - 1]), b = at.n >= V.seq.length ? TERM : stopOf(tr, V.seq[at.n]);
    const path = L.road && L.road[at.n] ? L.road[at.n].path : [[a.lng, a.lat], [b.lng, b.lat]];
    const p = RBC.along(path, at.k); return { lat: p[1], lng: p[0] };
  }
  function drawMap(tr, t, L) {
    const V = viewOf(tr);
    if (map && !mapFailed) {
      $('map').hidden = false; $('smap').hidden = true;
      const states = V.seq.map((i) => stopState(tr, i, t)[0]).join('');
      const sig = `${tr}|${V.seq.join(',')}|${states}|${L.road ? L.label : 0}|${st.traffic}`;
      if (sig !== M.sig) {
        M.sig = sig;
        M.objs.forEach((o) => o.setMap(null)); M.objs = [];
        const pts = [TERM, ...V.seq.map((i) => stopOf(tr, i)), TERM];
        for (let n = 0; n < pts.length - 1; n++) {
          const toStop = n < V.seq.length, done = toStop && stopState(tr, V.seq[n], t) === 'done';
          const sec = L.road && L.road[n];
          const pieces = sec && st.traffic && !done ? RBC.trafficPieces(sec) : [[null, sec ? sec.path : [[pts[n].lng, pts[n].lat], [pts[n + 1].lng, pts[n + 1].lat]]]];
          for (const [ts, path] of pieces) {
            const col = done ? '#c3c8d2' : ts != null ? LIVE.TRAFFIC[ts][0] : toStop ? ZC[stopOf(tr, V.seq[n]).zone] : '#9aa1b2';
            const pl = new K.Polyline({ path: path.map((p) => new K.LatLng(p[1], p[0])), strokeWeight: done ? 4 : 6, strokeColor: col, strokeOpacity: toStop ? 0.92 : 0.7, strokeStyle: toStop ? 'solid' : 'shortdash' });
            pl.setMap(map); M.objs.push(pl);
          }
        }
        V.seq.forEach((i, n) => {
          const ss = stopState(tr, i, t), s = stopOf(tr, i);
          const el = document.createElement('div');
          el.className = `pin ${ss === 'done' ? 'done' : ss === 'now' ? 'now' : ''}`; el.style.background = ZC[s.zone]; el.textContent = n + 1;
          el.onclick = () => DRV.hooks.openStop(tr, i);
          const o = new K.CustomOverlay({ position: LL(s), content: el, zIndex: ss === 'now' ? 4 : 2 }); o.setMap(map); M.objs.push(o);
        });
        const te = document.createElement('div'); te.className = 'term'; te.textContent = 'READY BOX 터미널';
        const to = new K.CustomOverlay({ position: LL(TERM), content: te, yAnchor: 1.4, zIndex: 3 }); to.setMap(map); M.objs.push(to);
      }
      if (M.fitFor !== `${tr}`) {
        M.fitFor = `${tr}`;
        const b = new K.LatLngBounds(); b.extend(LL(TERM)); V.seq.forEach((i) => b.extend(LL(stopOf(tr, i))));
        map.relayout(); map.setBounds(b, 40, 30, 40, 30);
      }
      const v = vanLL(tr, L);
      if (v) {
        if (!M.van) { const el = document.createElement('div'); el.className = 'van'; el.textContent = '🚚'; M.van = new K.CustomOverlay({ position: LL(v), content: el, zIndex: 6 }); }
        M.van.setPosition(LL(v)); M.van.setMap(map);
      } else if (M.van) M.van.setMap(null);
      return;
    }
    // 그림 지도: 위경도를 화면 칸에 맞춰 직선으로
    $('map').hidden = true; $('smap').hidden = false;
    const pts = [TERM, ...V.seq.map((i) => stopOf(tr, i))];
    const la = pts.map((p) => p.lat), ln = pts.map((p) => p.lng);
    const x0 = Math.min(...ln), x1 = Math.max(...ln), y0 = Math.min(...la), y1 = Math.max(...la);
    const sc = 84 / Math.max(x1 - x0, (y1 - y0) * 1.25, 1e-6);
    const P = (p) => [8 + (p.lng - x0) * sc, 92 - (p.lat - y0) * sc * 1.25];
    let svg = '<rect width="100" height="100" fill="#eef1f6"/>';
    const seq = [TERM, ...V.seq.map((i) => stopOf(tr, i)), TERM];
    for (let n = 0; n < seq.length - 1; n++) {
      const [a, b] = [P(seq[n]), P(seq[n + 1])], done = n < V.seq.length && stopState(tr, V.seq[n], t) === 'done';
      svg += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${n >= V.seq.length ? '#9aa1b2' : done ? '#c3c8d2' : ZC[stopOf(tr, V.seq[n]).zone]}" stroke-width="1.2" stroke-linecap="round" ${n >= V.seq.length ? 'stroke-dasharray="2 1.5"' : ''}/>`;
    }
    V.seq.forEach((i, n) => { const s = stopOf(tr, i), [x, y] = P(s), ss = stopState(tr, i, t); svg += `<g data-open="${tr}-${i}"><circle cx="${x}" cy="${y}" r="3" fill="${ss === 'done' ? '#b3b8c3' : ZC[s.zone]}" stroke="#fff" stroke-width=".6"/><text x="${x}" y="${y + 1.1}" font-size="3" font-weight="800" fill="#fff" text-anchor="middle">${n + 1}</text></g>`; });
    const [tx, ty] = P(TERM); svg += `<rect x="${tx - 2.2}" y="${ty - 2.2}" width="4.4" height="4.4" rx="1" fill="#0e1440"/>`;
    const v = vanLL(tr, L); if (v) { const [vx, vy] = P(v); svg += `<circle cx="${vx}" cy="${vy}" r="3.4" fill="#d92d3a" stroke="#fff" stroke-width=".8"/>`; }
    $('smap').innerHTML = svg;
  }

  // 지도를 그 점으로 (지도가 없으면 false)
  function focus(p, level = 3) { if (!map) return false; map.setLevel(level); map.panTo(LL(p)); return true; }

  // 지도 칸 크기가 바뀐 뒤 카카오맵이 새 크기에 맞춰 다시 그리게 함
  const relayout = () => { if (map) map.relayout(); };

  DRV.map = { load: loadKakao, draw: drawMap, vanLL, focus, relayout, M };
})();
