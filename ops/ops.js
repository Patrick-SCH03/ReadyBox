// 레디박스 운영 관리: 모의실험 결과(viz/data.js)로 서브터미널 하루를 운영 관리자 화면으로 보여 줌.
// 시간 단위는 분, 07:00 이 0분. 셀 배치·담긴 시각·기사 일정은 viz/stage.js 의 셀 동시 담기 연출 값(시뮬 값은 .sim).
// 대시보드의 공정 흐름(단계 사이 대기 · 가장 긴 대기)과 리포트의 운영 지표 · 병목과 개선 여지는 같은 데이터에서 계산.
// 기사 신고는 배송 기사 앱이 같은 기기 저장소(rbReports)에 남긴 것을 읽어 확인 표시를 돌려줌.
// 로봇 상태·이슈 기록은 연출. 화면: 대시보드, 셀·로봇, 기사·출고, 배송 경로(ops/route.js), 간선·하차, 현장 CCTV, 이슈 관리, 리포트.
// 현장 CCTV 는 디지털 트윈(twin/?rec=1)을 iframe 으로 띄우고 같은 시각·카메라 위치로 그리게 함.
// CCTV 화면에 있는 동안은 멈춤 상태여도 실제 시간 속도로 계속 흐른다 (라이브).
(() => {
  'use strict';
  const D = window.TERMINAL_DATA;
  const P = D.parcels;
  const NP = P.driver.length;          // 25,000
  const ND = D.params.drivers;         // 120
  const NT = D.trunks.wave.length;     // 17
  const NZ = 5;                        // 카세트 구역 수
  const NCELL = D.staged.cells;        // 20
  const ROBOTS = D.staged.robots_per_cell;
  const T_MIN = 0, T_MAX = 660;        // 07:00 ~ 18:00 (터미널 일은 12:00 전에 끝나고 오후는 배송)
  const REP_MAX = T_MAX;               // 리포트는 하루 전체(오전 터미널 일 + 오후 배송)
  const SOON = 30, SHOW = 8;           // '곧 출차' 창(분)과 보여 줄 줄 수
  const WAIT_WARN = 90;                // 복귀한 기사가 2회전 카세트를 기다리는 시간이 이보다 길면 강조(분)
  const { cellOf, tripOf } = D.staged;

  const $ = (id) => document.getElementById(id);
  const { clamp, fmt, clock, upper, sorted, setHTML, esc, ZC } = window.RBC;   // 공용 도우미 (ops/common.js)
  const chip = (cls, text) => `<span class="chip ${cls}">${text}</span>`;

  const PER = ND / NCELL;
  const cellName = (c) => window.RBC.cellName(c, NCELL);
  const cellDrivers = (c) => { const b = (c < NCELL / 2 ? 0 : ND / 2) + (c % (NCELL / 2)) * PER; return Array.from({ length: PER }, (_, k) => b + k); };
  const dName = (d) => `기사 ${d + 1}`;

  // ---------------------------------------------------------------
  // 미리 계산
  // ---------------------------------------------------------------
  const R = D.readybox['17'];
  const TR = D.trunks, TOTAL = TR.count.reduce((a, b) => a + b, 0);
  const S = (() => {
    const f = R.filled, arr = R.stage.arrival;
    const idx = Array.from({ length: ND }, () => [[], []]);
    for (let i = 0; i < NP; i++) idx[P.driver[i]][tripOf(i)].push(i);
    // 구역: 기사·회전 안에서 상자 번호 순으로 5등분 (연출)
    const zone = idx.map((tr, d) => tr.map((a, k) => {
      const out = Array.from({ length: NZ }, () => []);
      // 구역 경계: 배송 경로(ops/route.js)의 정류장 구역별 상자 수 비율로 나눔
      const zn = Array(NZ).fill(0), Rt = window.ROUTES && window.ROUTES.trips[d][k];
      if (Rt) Rt.order.forEach((s) => { zn[Rt.stops[s].zone] += Rt.stops[s].n; });
      const zt = zn.reduce((x, y) => x + y, 0) || 1, cut = [];
      zn.reduce((acc, n) => { acc += n; cut.push(Rt ? Math.round((acc * a.length) / zt) : 0); return acc; }, 0);
      a.forEach((i, n) => out[Rt ? Math.min(NZ - 1, cut.findIndex((c) => n < c)) : Math.min(NZ - 1, Math.floor((n * NZ) / a.length))].push(f[i]));
      return out.map(sorted);
    }));
    const cellArr = Array.from({ length: NCELL }, () => []), cellFill = Array.from({ length: NCELL }, () => []);
    for (let i = 0; i < NP; i++) { const c = cellOf(P.driver[i]); cellArr[c].push(arr[i]); cellFill[c].push(f[i]); }
    return {
      rows: R.drivers, zone, ready: R.stage.ready, fill: f,
      n: idx.map((tr) => tr.map((a) => a.length)),
      cellArr: cellArr.map(sorted), cellFill: cellFill.map(sorted),
      arrAll: sorted(arr), filledAll: sorted(f), sortedAll: sorted(P.sorted),
      dep1: sorted(R.drivers.dep1), dep2: sorted(R.drivers.dep2),
    };
  })();
  // 기사 1인 하루 분류·상차 시간(시간): 발표 자료·랜딩과 같은 값 (도입 전은 택배 기사 설문, 줄어든 비율은 발표 자료 표기)
  const SORT_LOAD = { before: 2.6, after: 0.8, cut: 70 };
  const HAND = D.params.handover_min;
  const load2 = (d) => Math.max(S.rows.back[d], S.rows.dep2[d] - HAND);   // 2회전 상차 시작 = 출차 전 인계
  const tripAt = (d, t) => (t < S.rows.dep1[d] ? 0 : t < S.rows.dep2[d] ? 1 : -1);
  const nextDep = (d, t) => [S.rows.dep1[d], S.rows.dep2[d]][tripAt(d, t)];
  const filledOf = (d, tr, t) => { let n = 0; for (let z = 0; z < NZ; z++) n += upper(S.zone[d][tr][z], t); return n; };
  const pctOf = (d, tr, t) => `${Math.round((100 * filledOf(d, tr, t)) / S.n[d][tr])}%`;
  const loadingAt = (d, t) => (t >= S.rows.arrive[d] && t < S.rows.dep1[d]) || (t >= load2(d) && t < S.rows.dep2[d]);

  // 기사 상태: [종류, 글]
  function dState(d, t) {
    const r = S.rows, rd2 = S.ready[d][1];
    if (t < r.arrive[d]) return ['fill', `담는 중 ${pctOf(d, 0, t)}`];
    if (t < r.dep1[d]) return ['load', '상차 중'];
    if (t < r.back[d]) return ['away', t >= rd2 ? '1회전 배송 · 2회전 준비됨' : '1회전 배송'];
    if (t < load2(d)) return t >= rd2 ? ['ready', '복귀 · 2회전 준비됨'] : ['wait', `복귀 · 담기 ${pctOf(d, 1, t)}`];
    if (t < r.dep2[d]) return ['load', '상차 중'];
    if (t < r.end[d]) return ['away', '2회전 배송'];
    return ['done', '오늘 배송 끝'];
  }

  // ---------------------------------------------------------------
  // 이슈 기록 (연출)
  // ---------------------------------------------------------------
  const KIND = { remote: ['#b25f00', '원격 지원'], barcode: ['#2b37a0', '바코드'], fault: ['#d92d3a', '로봇 고장'], carry: ['#7a4fd0', '이월'] };
  const ISSUES = (() => {
    let dc = 0;   // 이월: 1회전 출차가 가장 늦은 기사
    for (let d = 0; d < ND; d++) if (S.rows.dep1[d] > S.rows.dep1[dc]) dc = d;
    const tc = S.rows.dep1[dc] + 4;
    return [
      { t: 68, end: 73, kind: 'remote', cell: 2, title: '흡착 실패', body: '비닐 포장 상자를 세 번 놓침. 원격으로 집을 자리를 다시 지정.', next: '원격 작업자가 집을 자리를 지정하면 로봇이 이어서 담음.' },
      { t: tc, end: tc + 2, kind: 'carry', cell: cellOf(dc), title: `${dName(dc)} 늦게 온 상자 2개`, body: `1회전 출차(${clock(S.rows.dep1[dc])}) 뒤 예외 레인에서 돌아옴. 2회전 카세트로 넘김.`, next: '2회전 카세트에 자리를 잡고 기사 앱으로 알림.' },
      { t: 97, end: 100, kind: 'barcode', cell: 16, title: '바코드 불일치', body: `송장 ${dName(cellDrivers(16)[2])}, 판독 ${dName(cellDrivers(16)[3])}. 예외 레인에서 확인.`, next: '예외 레인 담당자가 송장을 확인해 다시 투입.' },
      { t: 124, end: 141, kind: 'fault', cell: 7, title: '격자 로봇 1대 멈춤', body: `승강축 정지. 남은 ${ROBOTS - 1}대가 이어 담고 정비 호출.`, next: '정비 담당이 승강축 점검. 복구 전까지 출차 영향은 셀 · 로봇의 고장 시험으로 확인.' },
      { t: 206, end: 210, kind: 'remote', cell: 13, title: '흡착 실패', body: '무거운 상자(18kg 추정). 원격으로 두 손 집기로 바꿈.', next: '원격 작업자가 집는 방법을 바꿔 다시 시도.' },
      { t: 228, end: 242, kind: 'fault', cell: 18, title: '격자 로봇 1대 멈춤', body: `받침 걸림. 남은 ${ROBOTS - 1}대로 이어 담고 받침 교체.`, next: '정비 담당이 받침 교체. 복구 전까지 출차 영향은 셀 · 로봇의 고장 시험으로 확인.' },
      { t: 247, end: 249, kind: 'barcode', cell: 5, title: '송장 판독 실패', body: '젖은 송장. 비전 카메라로 다시 읽어 맞춤.', next: '비전 판독 결과를 송장 전산과 맞춰 확인.' },
    ].map((a, k) => ({ ...a, id: `EX-${String(k + 1).padStart(3, '0')}`, color: KIND[a.kind][0], label: KIND[a.kind][1] })).sort((a, b) => a.t - b.t);
  })();
  // 기사 신고: 배송 기사 앱이 남긴 내용 (같은 기기 · 같은 주소에서만 보임)
  const DREP = {
    all() { try { const a = JSON.parse(localStorage.getItem('rbReports') || '[]'); return Array.isArray(a) ? a.filter((r) => r && Number.isInteger(r.d) && r.d >= 0 && r.d < ND) : []; } catch (_) { return []; } },
    open() { return this.all().filter((r) => !r.ack); },
    ack(id) { try { const a = JSON.parse(localStorage.getItem('rbReports') || '[]'); a.forEach((r) => { if (r.id === id) r.ack = true; }); localStorage.setItem('rbReports', JSON.stringify(a)); } catch (_) { /* 저장 못 하면 그대로 둠 */ } },
  };
  const activeEx = (cell, t, kind) => ISSUES.find((a) => a.kind === kind && a.cell === cell && t >= a.t && t < a.end);
  const issuesAt = (t) => ({ open: ISSUES.filter((a) => t >= a.t && t < a.end), done: ISSUES.filter((a) => t >= a.end) });
  const avgFix = (done) => (done.length ? done.reduce((s, a) => s + a.end - a.t, 0) / done.length : 0);

  // ---------------------------------------------------------------
  // 상태 · 화면 전환
  // ---------------------------------------------------------------
  const VIEWS = { dash: '대시보드', cells: '셀 · 로봇', drivers: '기사 · 출고', map: '배송 경로', trunks: '간선 · 하차', cctv: '현장 CCTV', issues: '이슈 관리', report: '리포트' };
  const qs = new URLSearchParams(location.search);
  const qnum = (k) => { const v = qs.get(k); return v == null || v.trim() === '' ? NaN : Number(v); };
  const qt = qnum('t'), qc = qnum('cell'), qd = qnum('d');
  const hashView = location.hash.slice(1);
  const st = {
    t: Number.isFinite(qt) ? clamp(qt, T_MIN, T_MAX) : 235,
    playing: qs.get('play') === '1',
    speed: 5,
    cell: Number.isInteger(qc) && qc >= 0 && qc < NCELL ? qc : -1,
    view: VIEWS[hashView] ? hashView : 'dash',
    issueTab: 'all',
    drvSort: { k: 'no', dir: 1 },   // 출고 일정 표 정렬
    fleetLate: false, fleetAll: false,   // 배송 중 차량 표: 늦은 순 · 모두 보기
  };
  function go(view) {
    const moved = view !== st.view;
    st.view = view;
    syncURL(moved);
    render();
    window.scrollTo(0, 0);
  }
  // 지금 보는 시각·셀·기사를 주소에 남김 (새로고침·링크 공유 때 같은 장면)
  let lastURL = '';
  function syncURL(push = false) {
    const p = new URLSearchParams();
    p.set('t', Math.round(st.t));
    if (st.cell >= 0) p.set('cell', st.cell);
    if (st.view === 'map' || st.view === 'drivers') p.set('d', MS.d);
    const u = `${location.pathname}?${p}#${st.view}`;
    if (u !== lastURL) { lastURL = u; history[push ? 'pushState' : 'replaceState'](null, '', u); }
  }
  // 뒤로·앞으로 가기, 주소창 해시 직접 입력: 주소에 적힌 장면으로
  function applyURL() {
    const q = new URLSearchParams(location.search), num = (k) => { const v = q.get(k); return v == null || v.trim() === '' ? NaN : Number(v); };
    const v = location.hash.slice(1), t = num('t'), c = num('cell'), d = num('d');
    if (VIEWS[v]) st.view = v;
    if (Number.isFinite(t)) st.t = clamp(t, T_MIN, T_MAX);
    st.cell = Number.isInteger(c) && c >= 0 && c < NCELL ? c : -1;
    if (Number.isInteger(d) && d >= 0 && d < ND) { MS.d = d; $('mapDrv').value = d; }
    lastURL = `${location.pathname}${location.search}${location.hash}`;
    render();
  }
  $('nav').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) go(b.dataset.view); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (!b) return;
    if (b.dataset.sort) st.drvSort = { k: b.dataset.sort, dir: 1 };
    go(b.dataset.go);
  });
  // 기사 고르기: 배송 경로 화면에서 그 기사를 봄
  const openDriver = (d) => { MS.d = d; $('mapDrv').value = d; go('map'); };
  const today = new Date();
  $('date').textContent = `${today.getMonth() + 1}월 ${today.getDate()}일 (${'일월화수목금토'[today.getDay()]})`;

  // 요약 칸 만들기
  function kpiBox(host, items) {
    $(host).innerHTML = items.map(([id, label, bar]) => `<div class="kpi" id="${host}-${id}"><div class="k-label">${label}</div><div class="k-val"></div><div class="k-sub"></div>${bar ? '<div class="bar"></div>' : ''}</div>`).join('');
    return Object.fromEntries(items.map(([id]) => { const e = $(`${host}-${id}`); return [id, { el: e, v: e.querySelector('.k-val'), s: e.querySelector('.k-sub'), b: e.querySelector('.bar') }]; }));
  }
  const setK = (k, v, s, bar) => { setHTML(k.v, v); k.s.textContent = s; if (k.b && bar != null) setHTML(k.b, bar); };
  const barHTML = (...ps) => ps.map((p) => `<i style="width:${clamp(p, 0, 100).toFixed(1)}%"></i>`).join('');

  // ---------------------------------------------------------------
  // 대시보드
  // ---------------------------------------------------------------
  const KD = kpiBox('kpis', [['unload', '간선 하차', 1], ['fill', '오늘 누적 카세트 담기', 1], ['dep', '출차한 기사', 1], ['eff', '기사 1인 분류 · 상차 (기준)', 0]]);
  const STATE = {
    fill: ['#3b4fd8', '담는 중'], load: ['#0e1440', '상차 중'], idle: ['#c5cad4', '대기'],
    fault: ['#d92d3a', '로봇 고장'], remote: ['#e38a12', '원격 지원'], done: ['#e1e4ea', '끝'],
  };
  $('cellLegend').innerHTML = ['fill', 'load', 'idle', 'fault', 'remote'].map((k) => `<span style="--c:${STATE[k][0]}">${STATE[k][1]}</span>`).join('');
  const cellEls = [];
  for (let c = 0; c < NCELL; c++) {
    const el = document.createElement('button');
    el.className = 'cell';
    el.innerHTML = `<span class="c-name">${cellName(c)}</span><span class="c-dot"></span><span class="c-pct">0%</span><div class="c-bar"><i></i></div>`;
    el.addEventListener('click', () => { st.cell = st.cell === c ? -1 : c; render(); });
    (c < NCELL / 2 ? $('cellsA') : $('cellsB')).appendChild(el);
    cellEls.push({ el, pct: el.querySelector('.c-pct'), bar: el.querySelector('.c-bar i'), key: '' });
  }
  // 채움 정도 → 색 (연한 남보라 → 진남색)
  const mix = (a, b, k) => a.map((x, i) => Math.round(x + (b[i] - x) * k));
  const fillColor = (k) => { const c = k < 1 ? mix([227, 231, 251], [59, 79, 216], k) : [14, 20, 64]; return `rgb(${c[0]},${c[1]},${c[2]})`; };

  function cellInfo(c, t) {
    let tot = 0, got = 0, loading = false;
    for (const d of cellDrivers(c)) {
      const tr = tripAt(d, t);
      if (tr < 0) continue;
      tot += S.n[d][tr]; got += filledOf(d, tr, t);
      if (loadingAt(d, t)) loading = true;
    }
    const q = Math.max(0, upper(S.cellArr[c], t) - upper(S.cellFill[c], t));
    const recent = upper(S.cellFill[c], t) - upper(S.cellFill[c], t - 1.5);
    const fault = activeEx(c, t, 'fault'), remote = activeEx(c, t, 'remote');
    const state = fault ? 'fault' : remote ? 'remote' : !tot ? 'done' : loading ? 'load' : recent > 0 ? 'fill' : 'idle';
    return { tot, got, q, recent, fault, remote, state, pct: tot ? Math.round((100 * got) / tot) : 100 };
  }

  function renderDetail(t) {
    const c = st.cell;
    if (c < 0) { setHTML($('detail'), '<div class="hint">셀을 누르면 카세트 30칸(기사 6명 × 구역 5)과 로봇 상태를 봅니다.</div>'); return; }
    const I = cellInfo(c, t), ds = cellDrivers(c);
    const cols = ds.map((d) => {
      const tr = tripAt(d, t);
      const boxes = Array.from({ length: NZ }, (_, k) => {
        if (tr < 0) return '<i></i>';
        const a = S.zone[d][tr][NZ - 1 - k];   // 위가 구역 5
        return `<i style="background:${fillColor(a.length ? upper(a, t) / a.length : 1)}"></i>`;
      }).join('');
      const when = tr < 0 ? '출차 끝' : `${tr + 1}회전 ${clock(nextDep(d, t))}`;
      return `<div class="d-col"><div class="cas${loadingAt(d, t) ? ' ld' : ''}">${boxes}</div><div class="who">${dName(d)}</div><div class="when">${when}</div></div>`;
    }).join('');
    const grid = I.fault ? `R${ROBOTS} 고장 · ${ROBOTS - 1}대 가동` : I.recent > 0 ? `${ROBOTS}대 가동` : `${ROBOTS}대 대기`;
    const arm = I.remote ? '원격 지원 중' : I.recent > 0 ? '가동' : '대기';
    // 조치 중 이슈가 있으면: 번호 · 복구 예정 · 영향받는 출차
    const ex = I.fault || I.remote;
    let exHTML = '';
    if (ex) {
      const hit = ds.filter((d) => tripAt(d, t) >= 0).map((d) => nextDep(d, t)).sort((a, b) => a - b);
      // 고장이면 남은 로봇으로 이 셀을 다시 계산해 실제 출차 지연을 보여 줌
      const fx = ex.kind === 'fault' ? faultEffect(c, ex.t, 1, ex.end - ex.t) : null;
      const eff = fx ? (fx.max < 0.5 ? `출차 지연 없음 · 남은 ${ROBOTS - 1}대가 흡수` : `출차 지연 최대 +${Math.round(fx.max)}분 · ${fx.hit}명`) : `영향 출차 ${hit.length}명${hit.length ? ` (${clock(hit[0])}–${clock(hit[hit.length - 1])})` : ''}`;
      exHTML = `<div class="d-ex" style="--c:${ex.color}"><b>${ex.id} ${ex.title}</b><span>${clock(ex.t)} 발생 · 복구 예정 ${clock(ex.end)}</span>`
        + `<span>${eff}</span><button class="link" data-cam="${camOf(c)}">CCTV 보기</button>${fx ? ` <button class="link" data-ft="${c}">고장 시험</button>` : ''}</div>`;
    }
    setHTML($('detail'), `<div class="d-head"><b>${cellName(c)}</b><span>기사 ${ds[0] + 1}–${ds[PER - 1] + 1} · 위 칸이 구역 5</span><button data-close="1">닫기 ✕</button></div>`
      + `${exHTML}<div class="d-body">${cols}<div class="d-stat">이번 회전 채움 <b>${I.tot ? I.pct + '%' : '끝'}</b><br>보관대 대기 <b>${I.q}개</b><br>격자 로봇 <b>${grid}</b><br>흡착 팔 <b>${arm}</b></div></div>`);
  }
  // 셀 → 그 셀을 비추는 CCTV (A2 는 천장 카메라, A열은 A열 카메라, B열은 분류 라인 전경)
  const camOf = (c) => (c === 1 ? 4 : c < NCELL / 2 ? 3 : 2);
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-cam]'); if (b && !b.closest('#camList')) { CC.cam = Number(b.dataset.cam); CC.lastT = null; go('cctv'); } });
  $('detail').addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { st.cell = -1; render(); return; }
    const f = e.target.closest('[data-ft]'); if (f) { FT.cell = +f.dataset.ft; FT.down = 1; go('cells'); }   // 고장 카드 → 같은 셀로 고장 시험
  });

  // 공정 흐름: 단계별 누적 시각 배열(정렬). 단계 사이 차이가 그 사이에 쌓인 상자
  const FLOW = [['rel', '간선 하차', 'trunks'], ['arr', '분류 · 셀 도착', 'cells'], ['fill', '카세트 담기', 'cells'], ['dep', '출차', 'drivers'], ['dlv', '배송 완료', 'map']];
  const FSRC = {
    rel: sorted(P.release), arr: S.arrAll, fill: S.filledAll,
    dep: sorted(Float64Array.from({ length: NP }, (_, i) => (tripOf(i) ? S.rows.dep2 : S.rows.dep1)[P.driver[i]])),
    dlv: sorted(window.ROUTES.delivered),
  };
  const FQ = ['라인 위', '보관대 대기', '출차 대기', '배송 중'];
  const NECK_MIN = 5;   // 이보다 긴 대기만 '가장 긴 대기'로 짚음(분)
  function renderFlow(t, waitN, waitAvg) {
    const cum = FLOW.map(([k]) => upper(FSRC[k], t)), rate = FLOW.map(([k], n) => (cum[n] - upper(FSRC[k], t - 30)) * 2);
    const q = cum.slice(0, -1).map((c, n) => Math.max(0, c - cum[n + 1]));
    // 대기 후보를 '몇 분 기다리나'로 맞춰 비교: 도크를 기다리는 간선, 보관대 상자, 카세트를 기다리는 기사
    let dockN = 0, dockMax = 0;
    for (let j = 0; j < NT; j++) if (TR.arrive[j] <= t && t < TR.start[j]) { dockN++; dockMax = Math.max(dockMax, TR.start[j] - t); }
    const cellMin = q[1] > 0 ? (rate[2] > 0 ? q[1] / (rate[2] / 60) : 0) : 0;
    const cand = [
      { n: 0, min: dockN ? dockMax : 0, txt: `간선 ${dockN}대가 하차 도크를 기다리는 중 · 길게는 ${Math.ceil(dockMax)}분 더` },
      { n: 2, min: cellMin, txt: `셀 보관대에 ${fmt(q[1])}개 대기 · 지금 속도로 약 ${Math.round(cellMin)}분치` },
      { n: 3, min: waitN ? waitAvg : 0, txt: `기사 ${waitN}명이 2회전 카세트를 기다리는 중 · 평균 ${Math.round(waitAvg)}분 남음` },
    ].sort((a, b) => b.min - a.min)[0];
    const neck = cand.min >= NECK_MIN ? cand.n : -1;
    $('flowNote').className = `flow-note${neck >= 0 ? ' hot' : ''}`;
    $('flowNote').textContent = neck >= 0 ? `가장 긴 대기 · ${cand.txt}` : cum[4] >= NP ? '오늘 물량 처리 끝' : `흐름 원활 · ${NECK_MIN}분 넘는 대기 없음`;
    setHTML($('flow'), FLOW.map(([, label, view], n) => `<button class="fl-st${neck === n ? ' neck' : ''}" data-go="${view}" title="${label} 화면으로"><span class="fl-n">${label}${neck === n ? ' · 가장 긴 대기' : ''}</span><b>${fmt(cum[n])}<small>${Math.round((100 * cum[n]) / NP)}%</small></b>`
      + `<span class="fl-r">${rate[n] > 0 ? `${fmt(rate[n])}개/시` : n === 0 && dockN ? `도크 대기 ${dockN}대` : '–'}</span><div class="bar">${barHTML((100 * cum[n]) / NP)}</div></button>`
      + (n < 4 ? `<div class="fl-q${(neck === 2 && n === 1) ? ' hot' : ''}"><b>${fmt(q[n])}</b><span>${FQ[n]}</span></div>` : '')).join(''));
  }
  function renderDash(t) {
    const r = S.rows;
    let arrived = 0, unloading = 0, unloaded = 0;
    for (let j = 0; j < NT; j++) {
      if (TR.arrive[j] <= t) arrived++;
      if (t >= TR.start[j] && t < TR.end[j]) unloading++;
      unloaded += TR.count[j] * clamp((t - TR.start[j]) / (TR.end[j] - TR.start[j]));
    }
    const up = (100 * unloaded) / TOTAL;
    setK(KD.unload, `${arrived}<small>/ ${NT}대 도착</small>`, unloading ? `하차 중 ${unloading}대 · 내린 상자 ${Math.round(up)}%` : `내린 상자 ${Math.round(up)}%`, barHTML(up));
    const nf = upper(S.filledAll, t), nq = Math.max(0, upper(S.arrAll, t) - nf);
    setK(KD.fill, `${Math.round((100 * nf) / NP)}%<small>${fmt(nf)} / ${fmt(NP)}</small>`, `분류 끝 ${Math.round((100 * upper(S.sortedAll, t)) / NP)}% · 셀 보관대 대기 ${fmt(nq)}개`, barHTML((100 * nf) / NP));
    const d1 = upper(S.dep1, t), d2 = upper(S.dep2, t);
    // 터미널에 와 있고 카세트가 아직 다 차지 않은 기사 (2회전 복귀 뒤 담는 동안)
    let waiting = 0, waitSum = 0;
    for (let d = 0; d < ND; d++) {
      const tr = tripAt(d, t);
      if (tr < 0) continue;
      const arr = tr ? r.back[d] : r.arrive[d];
      if (t >= arr && t < S.ready[d][tr]) { waiting++; waitSum += S.ready[d][tr] - t; }
    }
    renderFlow(t, waiting, waiting ? waitSum / waiting : 0);
    const anyLeft = S.rows.dep2.some((x) => x > t);
    setK(KD.dep, `${d1}<small>1회전</small> ${d2}<small>2회전</small>`, !anyLeft ? '오늘 출차 끝' : waiting ? `복귀 · 2회전 카세트 담는 중 ${waiting}명` : '터미널 대기 기사 없음', barHTML((50 * d1) / ND, (50 * d2) / ND));
    const { open, done } = issuesAt(t);
    KD.eff.el.className = 'kpi ok';
    setK(KD.eff, `${SORT_LOAD.after}<small>시간</small><em class="k-cut">−${SORT_LOAD.cut}%</em>`, `발표 자료 기준 · 도입 전 ${SORT_LOAD.before}시간`);

    for (let c = 0; c < NCELL; c++) {
      const E = cellEls[c], I = cellInfo(c, t);
      const key = `${I.state}|${I.pct}|${st.cell === c}`;
      if (key === E.key) continue;
      E.key = key;
      E.el.className = `cell s-${I.state}${st.cell === c ? ' sel' : ''}`;
      E.el.style.setProperty('--c', STATE[I.state][0]);
      E.el.title = `${cellName(c)} · ${STATE[I.state][1]} · 지금 회전 카세트 ${I.pct}%`;
      E.pct.textContent = I.tot ? `${I.pct}%` : '끝';
      E.bar.style.width = `${I.pct}%`;
    }
    renderDetail(t);

    const recent = done.slice(-3).reverse(), drep = DREP.open();
    $('actTitle').textContent = open.length + drep.length ? `조치 필요 · ${open.length + drep.length}건` : '조치 필요';
    setHTML($('alerts'), drep.map((x) => `<li class="click" data-go="issues"><div class="a-h"><span class="a-k" style="--c:#0e1440">기사 신고</span><span class="a-t">${dName(x.d)} · ${clock(x.t)}</span></div><div class="a-title">${esc(x.kind)}</div><div class="a-body">${esc(x.text || x.where || '')}</div><div class="a-act"><button class="link">확인하러 가기</button></div></li>`).join('')
      + (open.length ? open.map((a) => `<li class="click" data-cell="${a.cell}"><div class="a-h"><span class="a-k" style="--c:${a.color}">${a.label}</span><span class="a-t">${cellName(a.cell)} · ${clock(a.t)}부터</span></div><div class="a-title">${a.title}</div><div class="a-body">${a.body}</div><div class="a-next">${a.next}</div><div class="a-act"><button class="link">셀 보기</button><button class="link" data-cam="${camOf(a.cell)}">CCTV 보기</button></div></li>`).join('')
      : drep.length ? '' : '<li class="empty">지금 조치할 일 없음</li>')
      + recent.map((a) => `<li class="recent click" data-cell="${a.cell}"><span>${clock(a.t)}</span><b>${cellName(a.cell)} ${a.title}</b><span>해결</span></li>`).join(''));

    const pool = st.cell >= 0 ? cellDrivers(st.cell) : [...Array(ND).keys()];
    const left = pool.filter((d) => tripAt(d, t) >= 0);
    if (st.cell < 0 && !left.length) { renderDelivering(t); return; }
    let rows = left.filter((d) => st.cell >= 0 || nextDep(d, t) < t + SOON);
    let title = st.cell >= 0 ? `출차 예정 · ${cellName(st.cell)} 셀` : `곧 출차 · ${SOON}분 안 ${rows.length}명`;
    if (st.cell < 0 && rows.length < 3) {   // 지금 창이 비면 다음 출차 물결을 미리 보여 줌
      const next = Math.min(...left.map((d) => nextDep(d, t)).filter((m) => m >= t + SOON));
      if (Number.isFinite(next)) { rows = left.filter((d) => nextDep(d, t) < next + SOON); title = `곧 출차 · ${clock(next + SOON)} 전까지 ${rows.length}명`; }
    }
    rows.sort((a, b) => nextDep(a, t) - nextDep(b, t));
    $('soonTitle').textContent = title;
    let html = '<thead><tr><th>출차</th><th>기사</th><th>셀</th><th>회전</th><th>상태</th><th>탑차 도착</th><th>카세트 준비</th><th>도착 뒤 대기</th></tr></thead><tbody>';
    html += rows.slice(0, SHOW).map((d) => {
      const tr = tripAt(d, t), rd = S.ready[d][tr], arr = tr ? r.back[d] : r.arrive[d], w = Math.max(0, Math.round(rd - arr));
      const s = dState(d, t);
      return `<tr class="click" data-d="${d}" title="누르면 배송 경로"><td class="b">${clock(nextDep(d, t))}</td><td class="nm">${dName(d)}</td><td class="mu">${cellName(cellOf(d))}</td><td class="mu">${tr + 1}회전</td>`
        + `<td>${chip(s[0], s[1])}</td><td class="${arr <= t ? 'past' : ''}">${clock(arr)}</td><td class="${rd <= t ? 'past' : ''}">${clock(rd)}</td><td class="${w >= WAIT_WARN ? 'warn' : 'mu'}">${w ? `${w}분` : '없음'}</td></tr>`;
    }).join('');
    if (rows.length > SHOW) html += `<tr class="more"><td colspan="8">그 밖 ${rows.length - SHOW}명 · <button class="link" data-go="drivers" data-sort="next">출차 순 전체 일정</button></td></tr>`;
    if (!rows.length) html += `<tr class="empty"><td colspan="8">이 셀은 오늘 출차 끝</td></tr>`;
    setHTML($('soon'), html + '</tbody>');
  }
  // 출차가 모두 끝난 오후: 대시보드 아래 표를 배송 현황(복귀 늦은 순)으로
  function renderDelivering(t) {
    const live = [];
    let home = 0;
    for (let d = 0; d < ND; d++) { const p = RT.posAt(d, t); if (p.state === 'drive' || p.state === 'stop') live.push([d, p]); else if (p.state === 'home') home++; }
    live.sort((a, b) => RT.trips[b[0]][b[1].tr].end - RT.trips[a[0]][a[1].tr].end);
    $('soonTitle').textContent = live.length ? `배송 현황 · 배송 중 ${live.length}대 · 복귀 늦은 순` : `배송 현황 · 오늘 배송 끝 ${home}대`;
    let html = '<thead><tr><th>기사</th><th>셀</th><th>회전</th><th>상태</th><th>진행</th><th>남은 상자</th><th>복귀 예정</th></tr></thead><tbody>';
    html += live.slice(0, SHOW).map(([d, p]) => {
      const R2 = RT.trips[d][p.tr], m = R2.order.length;
      let rest = 0;
      for (let i = p.done; i < m; i++) rest += R2.stops[R2.order[i]].n;
      return `<tr class="click" data-d="${d}"><td class="nm">${dName(d)}</td><td class="mu">${cellName(cellOf(d))}</td><td class="mu">${p.tr + 1}회전</td>`
        + `<td>${p.done >= m ? chip('idle', '복귀 중') : p.state === 'drive' ? chip('load', '이동 중') : chip('fill', '배송 중')}</td><td><span class="mini"><span class="bar">${barHTML((100 * p.done) / m)}</span>${p.done}/${m}</span></td><td>${rest}개</td><td class="b">${clock(R2.end)}</td></tr>`;
    }).join('');
    if (live.length > SHOW) html += `<tr class="more"><td colspan="7">그 밖 ${live.length - SHOW}대 · <button class="link" data-go="map">배송 경로에서 보기</button></td></tr>`;
    if (!live.length) html += '<tr class="empty"><td colspan="7">모든 차량이 복귀했습니다</td></tr>';
    setHTML($('soon'), html + '</tbody>');
  }
  $('soon').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-d]'); if (tr && !e.target.closest('button')) openDriver(Number(tr.dataset.d)); });
  $('alerts').addEventListener('click', (e) => { const li = e.target.closest('li[data-cell]'); if (li && !e.target.closest('[data-cam]')) { st.cell = Number(li.dataset.cell); render(); $('detail').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } });

  // ---------------------------------------------------------------
  // 셀 · 로봇
  // ---------------------------------------------------------------
  const KF = kpiBox('fleet', [['grid', '격자 로봇', 1], ['arm', '흡착 팔', 1], ['queue', '셀 보관대 대기', 0], ['rate', '최근 1시간 담기', 0]]);
  $('botLegend').innerHTML = `<span style="--c:#3b4fd8">가동</span><span style="--c:#d4d8e0">대기</span><span style="--c:#d92d3a">고장</span>`;
  function renderCells(t) {
    const infos = Array.from({ length: NCELL }, (_, c) => cellInfo(c, t));
    let run = 0, fault = 0, armRun = 0, remote = 0, q = 0, maxQ = -1, maxC = 0;
    infos.forEach((I, c) => {
      if (I.fault) fault++;
      if (I.recent > 0) run += I.fault ? ROBOTS - 1 : ROBOTS;
      if (I.remote) remote++; else if (I.recent > 0) armRun++;
      q += I.q;
      if (I.q > maxQ) { maxQ = I.q; maxC = c; }
    });
    const all = NCELL * ROBOTS;
    setK(KF.grid, `${run}<small>/ ${all}대 가동</small>`, `고장 ${fault}대 · 대기 ${all - run - fault}대`, barHTML((100 * run) / all));
    setK(KF.arm, `${armRun}<small>/ ${NCELL}대 가동</small>`, `원격 지원 ${remote}건`, barHTML((100 * armRun) / NCELL));
    setK(KF.queue, `${fmt(q)}<small>개</small>`, q ? `가장 많은 셀 ${cellName(maxC)} ${maxQ}개` : '모든 셀 비어 있음');
    const span = Math.min(60, t - T_MIN), hr = span > 1 ? ((upper(S.filledAll, t) - upper(S.filledAll, t - span)) * 60) / span : 0;
    setK(KF.rate, `${fmt(hr)}<small>개/시</small>`, `셀 평균 ${fmt(hr / NCELL)}개/시`);

    let html = '<thead><tr><th>셀</th><th>담당 기사</th><th>상태</th><th>이번 회전 채움</th><th>보관대 대기</th><th>격자 로봇</th><th>흡착 팔</th><th>오늘 담은 상자</th><th>최근 10분</th></tr></thead><tbody>';
    html += infos.map((I, c) => {
      const ds = cellDrivers(c);
      const bots = Array.from({ length: ROBOTS }, (_, k) => `<i class="${I.fault && k === ROBOTS - 1 ? 'fault' : I.recent > 0 ? 'run' : ''}"></i>`).join('');
      const arm = I.remote ? chip('remote', '원격 지원') : I.recent > 0 ? chip('fill', '가동') : chip('idle', '대기');
      const today = upper(S.cellFill[c], t), ten = today - upper(S.cellFill[c], t - 10);
      return `<tr class="click" data-cell="${c}"><td class="nm">${cellName(c)}</td><td class="mu">${ds[0] + 1}–${ds[PER - 1] + 1}</td><td>${chip(I.state, STATE[I.state][1])}</td>`
        + `<td><span class="mini"><span class="bar">${barHTML(I.pct)}</span>${I.tot ? I.pct + '%' : '끝'}</span></td><td>${I.q}개</td><td><span class="bots">${bots}</span></td><td>${arm}</td><td>${fmt(today)}</td><td>${ten}</td></tr>`;
    }).join('');
    setHTML($('cellTbl'), html + '</tbody>');
    renderFaultTest(t);
  }
  $('cellTbl').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-cell]'); if (tr) { st.cell = Number(tr.dataset.cell); go('dash'); } });

  // ---------------------------------------------------------------
  // 고장 시험: 셀 하나의 격자 로봇이 지금부터 멈추면, 남은 로봇이 같은 담기 규칙으로 이어 담을 때 출차가 얼마나 늦어지나
  // 계산은 viz/stage.js 의 whatIf (시연 일정 기준). 지난 출차는 바뀌지 않음
  // ---------------------------------------------------------------
  const FT = { cell: 7, down: 1, dur: 30, at: -1 };   // at: 고장 시작 (-1 = 지금 시각)
  // 주소로 미리 정하기 (발표 시연): ?ft=셀,멈춘 대수,분,시작 분  예) ft=7,4,30,45 → A8 셀 전체 30분, 07:45부터
  if (qs.get('ft')) { const [c, n, m, a] = qs.get('ft').split(',').map(Number); if (c >= 0 && c < NCELL) FT.cell = c; if (n >= 1 && n <= ROBOTS) FT.down = n; if (m > 0) FT.dur = m; if (Number.isFinite(a)) FT.at = a; }
  const ftMemo = new Map();
  function faultEffect(c, t0, down, dur) {
    const key = `${c}|${Math.round(t0)}|${down}|${dur}`;
    if (!ftMemo.has(key)) {
      const rows = D.staged.whatIf('17', c, t0, down, dur).map((x) => ({ ...x, l1: x.dep1 > t0 ? x.dep1New - x.dep1 : 0, l2: x.dep2 > t0 ? x.dep2New - x.dep2 : 0, le: x.endNew - x.end }));
      const lag = rows.map((x) => Math.max(x.l1, x.l2));
      ftMemo.set(key, { rows, max: Math.max(0, ...lag), hit: lag.filter((v) => v >= 0.5).length, endMax: Math.max(0, ...rows.map((x) => x.le)) });
      if (ftMemo.size > 200) ftMemo.delete(ftMemo.keys().next().value);
    }
    return ftMemo.get(key);
  }
  const ftSeg = (k, opts) => `<div class="tabs" data-ft-k="${k}">${opts.map(([v, l]) => `<button data-v="${v}" class="${FT[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  function renderFaultTest(t) {
    setHTML($('ftCtl'), `<select id="ftCell" aria-label="고장 난 셀">${Array.from({ length: NCELL }, (_, c) => `<option value="${c}" ${c === FT.cell ? 'selected' : ''}>${cellName(c)} 셀</option>`).join('')}</select>`
      + ftSeg('at', [[-1, '지금'], [45, '07:45 1회전 담는 중'], [230, '10:50 2회전 담는 중']])
      + ftSeg('down', [[1, '1대'], [2, '2대'], [3, '3대'], [ROBOTS, '셀 전체']]) + ftSeg('dur', [[15, '15분'], [30, '30분'], [60, '1시간'], [120, '2시간']]));
    const t0 = FT.at < 0 ? t : FT.at;
    const fx = faultEffect(FT.cell, t0, FT.down, FT.dur), late = (v) => (v >= 0.5 ? `<b class="late">+${Math.round(v)}분</b>` : '<span class="mu">그대로</span>');
    const verdict = fx.max < 0.5 ? ['ready', '출차 영향 없음'] : fx.max <= 10 ? ['wait', '경미한 지연'] : ['fault', '조치 필요'];
    const until = `${clock(t0 + FT.dur)}까지`;
    const head = `<div class="ft-sum">${chip(verdict[0], verdict[1])}<span>${cellName(FT.cell)} 셀 격자 로봇 <b>${FT.down >= ROBOTS ? '전체' : FT.down + '대'}</b> 정지 · ${clock(t0)}부터 ${until} · 남은 로봇 ${ROBOTS - Math.min(FT.down, ROBOTS)}대</span>`
      + `<span>영향 기사 <b>${fx.hit} / ${fx.rows.length}명</b></span><span>출차 지연 최대 <b>${fx.max < 0.5 ? '0분' : '+' + Math.round(fx.max) + '분'}</b></span><span>배송 끝 최대 <b>${fx.endMax < 0.5 ? '0분' : '+' + Math.round(fx.endMax) + '분'}</b></span></div>`;
    const cell = (x, tr) => { const a = tr ? x.dep2 : x.dep1, b = tr ? x.dep2New : x.dep1New, l = tr ? x.l2 : x.l1; return a <= t0 ? `<span class="mu">${clock(a)} 출차함</span>` : `${clock(a)} → ${clock(b)} ${late(l)}`; };
    const rows = fx.rows.map((x) => `<tr><td class="nm">${dName(x.d)}</td><td>${cell(x, 0)}</td><td>${cell(x, 1)}</td><td>${clock(x.end)} → ${clock(x.endNew)} ${late(x.le)}</td></tr>`).join('');
    setHTML($('ft'), head + `<table class="tbl ft-tbl"><thead><tr><th>기사</th><th>1회전 출차 (계획 → 고장 시)</th><th>2회전 출차</th><th>배송 끝</th></tr></thead><tbody>${rows}</tbody></table>`
      + `<p class="ft-note">계산: 고장 시각부터 남은 로봇이 같은 규칙(보관대에 닿은 순서, 출차가 이른 기사 먼저)으로 이어 담는다고 보고 이 셀만 다시 계산합니다. 시연 일정(셀당 격자 로봇 ${ROBOTS}대) 기준이며 옆 셀 지원은 넣지 않았습니다.</p>`);
  }
  $('ftCtl').addEventListener('change', (e) => { if (e.target.id === 'ftCell') { FT.cell = +e.target.value; render(); } });
  $('ftCtl').addEventListener('click', (e) => { const b = e.target.closest('[data-ft-k] button'); if (!b) return; FT[b.parentElement.dataset.ftK] = +b.dataset.v; render(); });

  // ---------------------------------------------------------------
  // 기사 · 출고
  // ---------------------------------------------------------------
  $('fCell').innerHTML += Array.from({ length: NCELL }, (_, c) => `<option value="${c}">${cellName(c)}</option>`).join('');
  ['fQ', 'fCell', 'fState'].forEach((id) => $(id).addEventListener('input', () => render()));
  const qNum = () => $('fQ').value.replace(/[^0-9]/g, '');
  $('fQ').addEventListener('keydown', (e) => { if (e.key === 'Enter' && qNum()) { const d = Number(qNum()) - 1; if (d >= 0 && d < ND) openDriver(d); } });
  const DSORT = {
    no: (d) => d, next: (d, t) => (tripAt(d, t) < 0 ? Infinity : nextDep(d, t)),
    dep1: (d) => S.rows.dep1[d], back: (d) => S.rows.back[d], ready2: (d) => S.ready[d][1], dep2: (d) => S.rows.dep2[d], end: (d) => S.rows.end[d],
  };
  $('drvTbl').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (th) { const k = th.dataset.sort; st.drvSort = { k, dir: st.drvSort.k === k ? -st.drvSort.dir : 1 }; render(); return; }
    const tr = e.target.closest('tr[data-d]');
    if (tr) openDriver(Number(tr.dataset.d));
  });
  // ---------------------------------------------------------------
  // 기사 하루 비교: 같은 기사·같은 물량의 하루를 현행(모의실험)과 레디박스(시연 일정)로 두 줄 막대에
  // ---------------------------------------------------------------
  const CUR = D.current.drivers;
  const DAY0 = 0, DAY1 = 14 * 60;   // 07:00 ~ 21:00
  function dayBar(segs, y, h) {
    const x = (m) => (100 * (clamp(m, DAY0, DAY1) - DAY0)) / (DAY1 - DAY0);
    // 글자는 칸 폭에 맞춰: 넓으면 전체, 좁으면 마지막 말(분)만
    const fit = (lab, w) => (!lab ? '' : w > lab.length * 0.95 ? lab : w > 3.2 ? lab.split(' ').pop() : '');
    return segs.filter(([a, b]) => b > a).map(([a, b, cls, tip, lab]) => { const w = x(b) - x(a), l = fit(lab, w); return `<g class="dg ${cls}"><title>${tip}</title><rect x="${x(a)}%" y="${y}" width="${Math.max(0.15, w)}%" height="${h}" rx="3"/>${l ? `<text x="${(x(a) + x(b)) / 2}%" y="${y + h / 2 + 4}" text-anchor="middle">${l}</text>` : ''}</g>`; }).join('');
  }
  function renderDay(t) {
    const d = MS.d, c = CUR, r = S.rows, H = HAND, rd2 = S.ready[d][1];
    const cT = c.dep1[d] - c.arrive[d] + c.dep2[d] - c.back[d], rT = r.dep1[d] - r.arrive[d] + r.dep2[d] - r.back[d], w2 = Math.max(0, rd2 - r.back[d]);
    const mins = (a, b) => `${Math.round(b - a)}분`;
    const cur = [
      [c.arrive[d], c.dep1[d], 'term', `현행 1회전: ${clock(c.arrive[d])} 출근 → ${clock(c.dep1[d])} 출차 (${mins(c.arrive[d], c.dep1[d])}, 분류 대기·고르기·싣기)`, `고르고 싣기 ${mins(c.arrive[d], c.dep1[d])}`],
      [c.dep1[d], c.back[d], 'go', `1회전 배송 ${clock(c.dep1[d])}–${clock(c.back[d])}`, '1회전 배송'],
      [c.back[d], c.dep2[d], 'term', `현행 2회전: ${clock(c.back[d])} 복귀 → ${clock(c.dep2[d])} 출차 (${mins(c.back[d], c.dep2[d])})`, `고르고 싣기 ${mins(c.back[d], c.dep2[d])}`],
      [c.dep2[d], c.end[d], 'go', `2회전 배송 ${clock(c.dep2[d])}–${clock(c.end[d])}`, '2회전 배송'],
    ];
    const rb = [
      [r.arrive[d], r.dep1[d], 'hand', `레디박스 1회전: ${clock(r.arrive[d])} 도착 → ${clock(r.dep1[d])} 출차 (카세트 인계 ${H}분)`, ''],
      [r.dep1[d], r.back[d], 'go', `1회전 배송 ${clock(r.dep1[d])}–${clock(r.back[d])}`, '1회전 배송'],
      [r.back[d], r.dep2[d] - H, 'wait', `2회전 카세트 기다림 ${clock(r.back[d])}–${clock(r.dep2[d] - H)} (${Math.round(w2)}분, 3차 간선 물량이 담기는 동안 · 휴식 가능)`, w2 >= 20 ? `간선 대기 ${Math.round(w2)}분` : ''],
      [r.dep2[d] - H, r.dep2[d], 'hand', `2회전 인계 ${H}분 → ${clock(r.dep2[d])} 출차`, ''],
      [r.dep2[d], r.end[d], 'go', `2회전 배송 ${clock(r.dep2[d])}–${clock(r.end[d])}`, '2회전 배송'],
    ];
    const tx = (m) => (100 * m) / (DAY1 - DAY0);
    const ticks = Array.from({ length: 8 }, (_, k) => k * 120).map((m) => `<line class="gl" x1="${tx(m)}%" x2="${tx(m)}%" y1="0" y2="104"/><text class="tk" x="${tx(m)}%" y="118" text-anchor="${m === 0 ? 'start' : m >= DAY1 ? 'end' : 'middle'}">${clock(m)}</text>`).join('');
    const nowX = (100 * clamp(t, DAY0, DAY1)) / (DAY1 - DAY0);
    const svg = `<svg class="day-svg" width="100%" height="124" role="img" aria-label="${dName(d)} 하루 비교">${ticks}${dayBar(cur, 8, 38)}${dayBar(rb, 60, 38)}<line class="now" x1="${nowX}%" x2="${nowX}%" y1="0" y2="104"/></svg>`;
    const endCut = c.end[d] - r.end[d];
    // 한 명만 보면 고른 기사처럼 보일 수 있어 120명 평균도 같이
    const avg = (f) => { let s = 0; for (let k = 0; k < ND; k++) s += f(k); return s / ND; };
    const aC = avg((k) => c.dep1[k] - c.arrive[k] + c.dep2[k] - c.back[k]), aR = avg((k) => r.dep1[k] - r.arrive[k] + r.dep2[k] - r.back[k]), eC = avg((k) => c.end[k]), eR = avg((k) => r.end[k]);
    setHTML($('day'), `<div class="day">`
      + `<div class="day-lab"><b>현행</b><span>모의실험 · 조별 출근</span><b class="rb">레디박스</b><span>시연 일정 · 준비되면 호출</span></div>`
      + `<div class="day-plot">${svg}</div>`
      + `<div class="day-sum"><div><span>터미널에서 쓴 시간</span><b>${Math.round(cT)}분 → ${Math.round(rT)}분</b><em>−${Math.round(cT - rT)}분</em></div>`
      + `<div><span>오늘 배송 끝</span><b>${clock(c.end[d])} → ${clock(r.end[d])}</b><em>${endCut >= 1 ? `${Math.floor(endCut / 60) ? Math.floor(endCut / 60) + '시간 ' : ''}${Math.round(endCut % 60)}분 일찍` : '비슷'}</em></div>`
      + `<div class="avg"><span>${ND}명 평균</span>터미널 <b>${Math.round(aC)}분 → ${Math.round(aR)}분</b> · 배송 끝 <b>${clock(eC)} → ${clock(eR)}</b></div></div></div>`
      + `<p class="day-note"><i class="sw term"></i>터미널에서 고르고 싣기 <i class="sw hand"></i>카세트 인계 <i class="sw wait"></i>2회전 카세트 기다림 <i class="sw go"></i>배송. `
      + `레디박스의 2회전 기다림은 3차 간선(10시대 도착) 물량이 카세트에 담기는 시간입니다. 현행 기사도 같은 간선을 기다린 뒤 고르고 싣는 시간이 더해집니다. 현행은 모의실험, 레디박스는 시연 일정(셀당 격자 로봇 ${ROBOTS}대) 값입니다.</p>`);
  }
  $('dayDrv').innerHTML = Array.from({ length: ND }, (_, d) => `<option value="${d}">${dName(d)}</option>`).join('');
  $('dayDrv').addEventListener('change', (e) => { MS.d = +e.target.value; $('mapDrv').value = MS.d; syncURL(); render(); });

  function renderDrivers(t) {
    if ($('dayDrv').value !== String(MS.d)) $('dayDrv').value = MS.d;
    renderDay(t);
    const q = qNum(), fc = $('fCell').value, fs = $('fState').value;
    const r = S.rows;
    const list = [...Array(ND).keys()].filter((d) => {
      if (q && String(d + 1) !== q) return false;
      if (fc !== '' && cellOf(d) !== Number(fc)) return false;
      if (fs === 'ready') { const tr = tripAt(d, t); if (tr < 0 || t < S.ready[d][tr]) return false; } else if (fs && dState(d, t)[0] !== fs) return false;
      return true;
    });
    const key = DSORT[st.drvSort.k] || DSORT.no, dir = st.drvSort.dir;
    list.sort((a, b) => dir * (key(a, t) - key(b, t)) || a - b);
    $('fCount').textContent = `${list.length}명`;
    const cls = (m, cur) => (m <= t ? 'past' : cur ? 'b' : '');
    const th = (k, l) => `<th data-sort="${k}" class="sort${st.drvSort.k === k ? (st.drvSort.dir > 0 ? ' up' : ' down') : ''}">${l}</th>`;
    let html = `<thead><tr>${th('no', '기사')}<th>셀</th><th>상태</th><th>물량 (1회전 / 2회전)</th>${th('next', '다음 출차')}${th('dep1', '1회전 출차')}${th('back', '복귀')}${th('ready2', '2회전 준비')}${th('dep2', '2회전 출차')}${th('end', '배송 끝 예정')}</tr></thead><tbody>`;
    html += list.map((d) => {
      const s = dState(d, t), tr = tripAt(d, t);
      return `<tr class="click" data-d="${d}" title="누르면 배송 경로"><td class="nm">${dName(d)}</td><td class="mu">${cellName(cellOf(d))}</td><td>${chip(s[0], s[1])}</td><td class="mu">${S.n[d][0]} / ${S.n[d][1]}개</td>`
        + `<td class="b">${tr < 0 ? '–' : clock(nextDep(d, t))}</td><td class="${cls(r.dep1[d], tr === 0)}">${clock(r.dep1[d])}</td><td class="${cls(r.back[d], false)}">${clock(r.back[d])}</td>`
        + `<td class="${cls(S.ready[d][1], false)}">${clock(S.ready[d][1])}</td><td class="${cls(r.dep2[d], tr === 1)}">${clock(r.dep2[d])}</td><td class="${cls(r.end[d], false)}">${clock(r.end[d])}</td></tr>`;
    }).join('');
    if (!list.length) html += '<tr class="empty"><td colspan="10">조건에 맞는 기사가 없습니다</td></tr>';
    setHTML($('drvTbl'), html + '</tbody>');
  }

  // ---------------------------------------------------------------
  // 배송 경로: ops/route.js 가 만든 경로로 실시간 지도
  // ---------------------------------------------------------------
  const RT = window.ROUTES;
  const KM = kpiBox('mapKpi', [['road', '배송 중 차량', 1], ['dlv', '배송 완료 상자', 1], ['km', '오늘 경로 거리', 0], ['back', '30분 안 복귀', 0]]);
  $('mapLegend').innerHTML = ZC.map((c, z) => `<span style="--c:${c}">구역 ${z + 1}</span>`).join('') + '<span style="--c:#c9ced8">지난 구간</span>'
    + (window.LIVE ? `<span class="sep">선 = 교통</span>${[4, 3, 2, 1].map((k) => `<span style="--c:${window.LIVE.TRAFFIC[k][0]}">${window.LIVE.TRAFFIC[k][1]}</span>`).join('')}` : '');
  $('mapDrv').innerHTML = Array.from({ length: ND }, (_, d) => `<option value="${d}">${dName(d)}</option>`).join('');
  const MS = { d: Number.isInteger(qd) && qd >= 0 && qd < ND ? qd : Math.max(0, RT.driverAt(37.4508, 126.6573)) };   // 주소에 기사가 없으면 인하대가 들어 있는 권역의 기사
  $('mapDrv').value = MS.d;
  $('mapDrv').addEventListener('change', (e) => { MS.d = Number(e.target.value); render(); });
  // 캔버스 준비: 폭은 화면에 맞추고 높이는 비율로
  function prepCanvas(cv, aspect, maxH) {
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = Math.round(Math.min(W * aspect, maxH));
    if (cv.__w !== W || cv.__h !== H) { cv.__w = W; cv.__h = H; cv.style.height = `${H}px`; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    return { c, W, H };
  }
  // km 좌표 → 화면 좌표 (영역 b 를 W×H 가운데에 맞춤)
  function projector(b, W, H, pad) {
    const s = Math.min((W - 2 * pad) / b.w, (H - 2 * pad) / b.h), ox = (W - b.w * s) / 2, oy = (H - b.h * s) / 2;
    return { s, x: (x) => ox + (x - b.x0) * s, y: (y) => oy + (y - b.y0) * s, b: { x0: b.x0 - ox / s, y0: b.y0 - oy / s, w: W / s, h: H / s } };
  }
  function streets(c, pr, W, H, step, mainEvery) {
    const B = pr.b, k0 = Math.floor(B.x0 / step), k1 = Math.ceil((B.x0 + B.w) / step), j0 = Math.floor(B.y0 / step), j1 = Math.ceil((B.y0 + B.h) / step);
    c.fillStyle = '#f4f6fa'; c.fillRect(0, 0, W, H);
    for (let k = k0; k <= k1; k++) { const main = k % mainEvery === 0; c.strokeStyle = main ? '#dde1e9' : '#eceef3'; c.lineWidth = main ? 3 : 1; c.beginPath(); c.moveTo(pr.x(k * step), 0); c.lineTo(pr.x(k * step), H); c.stroke(); }
    for (let j = j0; j <= j1; j++) { const main = j % mainEvery === 0; c.strokeStyle = main ? '#dde1e9' : '#eceef3'; c.lineWidth = main ? 3 : 1; c.beginPath(); c.moveTo(0, pr.y(j * step)); c.lineTo(W, pr.y(j * step)); c.stroke(); }
  }
  const FONT = (w, px) => `${w} ${px}px Pretendard, "Malgun Gothic", sans-serif`;

  // 큰 지도: 고른 기사의 담당 권역을 확대
  function drawRoute(sel) {
    const { c, W, H } = prepCanvas($('routeMap'), 0.62, 620);
    const T = RT.territory(sel.d), padKm = 0.12;
    const pr = projector({ x0: T.x0 - padKm, y0: T.y0 - padKm, w: T.w + 2 * padKm, h: T.h + 2 * padKm }, W, H, 10);
    streets(c, pr, W, H, 0.1, 5);
    c.fillStyle = 'rgba(59,79,216,.05)'; c.fillRect(pr.x(T.x0), pr.y(T.y0), T.w * pr.s, T.h * pr.s);
    c.strokeStyle = 'rgba(43,55,160,.35)'; c.setLineDash([6, 4]); c.lineWidth = 1.5; c.strokeRect(pr.x(T.x0), pr.y(T.y0), T.w * pr.s, T.h * pr.s); c.setLineDash([]);
    const R = sel.route, st = R.stops, o = R.order, done = sel.pos.state === 'term' ? 0 : sel.pos.state === 'home' ? o.length : sel.pos.done;
    const leg = (a, b) => { c.lineTo(pr.x(b.x), pr.y(a.y)); c.lineTo(pr.x(b.x), pr.y(b.y)); };
    c.lineCap = 'round'; c.lineJoin = 'round';
    let prev = RT.TERM;
    o.forEach((s, i) => {
      c.strokeStyle = i < done ? '#c9ced8' : ZC[st[s].zone]; c.lineWidth = i < done ? 2.5 : 4;
      c.beginPath(); c.moveTo(pr.x(prev.x), pr.y(prev.y)); leg(prev, st[s]); c.stroke();
      prev = st[s];
    });
    c.strokeStyle = '#aab0bd'; c.lineWidth = 2.5; c.setLineDash([6, 5]); c.beginPath(); c.moveTo(pr.x(prev.x), pr.y(prev.y)); leg(prev, RT.TERM); c.stroke(); c.setLineDash([]);
    o.forEach((s, i) => {
      const x = pr.x(st[s].x), y = pr.y(st[s].y);
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill();
      c.fillStyle = i < done ? '#c9ced8' : ZC[st[s].zone]; c.beginPath(); c.arc(x, y, 4.5, 0, 7); c.fill();
    });
    // 구역 시작 표시
    c.font = FONT(800, 12); c.textAlign = 'center';
    let lastZ = -1;
    const tags = [];   // 이름표 자리 (겹치면 아래로 비켜 놓음)
    const hit = (x, y, w, h) => tags.some((r) => Math.abs(r.x - x) < (r.w + w) / 2 + 2 && Math.abs(r.y - y) < (r.h + h) / 2 + 2);
    o.forEach((s) => {
      if (st[s].zone === lastZ) return;
      lastZ = st[s].zone;
      const x = pr.x(st[s].x);
      let y = pr.y(st[s].y) - 16;
      for (const dy of [0, 32, -24, 54]) if (!hit(x, pr.y(st[s].y) - 16 + dy, 52, 20)) { y = pr.y(st[s].y) - 16 + dy; break; }
      tags.push({ x, y, w: 52, h: 20 });
      c.fillStyle = ZC[lastZ]; c.beginPath(); c.roundRect(x - 26, y - 10, 52, 20, 10); c.fill();
      c.fillStyle = '#fff'; c.fillText(`구역 ${lastZ + 1}`, x, y + 4);
    });
    if (sel.carry) {
      const x = pr.x(sel.carry.x), y = pr.y(sel.carry.y);
      c.strokeStyle = '#d92d3a'; c.lineWidth = 2.5; c.beginPath(); c.arc(x, y, 10, 0, 7); c.stroke();
      c.fillStyle = '#d92d3a'; c.font = FONT(800, 12); c.fillText('이월 2개', x, y - 15);
    }
    // 터미널 방향 표시 (권역 밖)
    const cx0 = T.x0 + T.w / 2, cy0 = T.y0 + T.h / 2, dx = RT.TERM.x - cx0, dy = RT.TERM.y - cy0, L = Math.hypot(dx, dy) || 1;
    const ex = Math.min(W - 70, Math.max(70, W / 2 + (dx / L) * (W / 2 - 70))), ey = Math.min(H - 24, Math.max(24, H / 2 + (dy / L) * (H / 2 - 24)));
    c.fillStyle = '#0e1440'; c.beginPath(); c.roundRect(ex - 62, ey - 13, 124, 26, 13); c.fill();
    c.fillStyle = '#fff'; c.font = FONT(700, 12); c.fillText(`터미널 ${RT.dist(RT.TERM, { x: cx0, y: cy0 }).toFixed(1)}km`, ex, ey + 4);
    // 차
    const p = sel.pos;
    if (p.state === 'drive' || p.state === 'stop') {
      const x = pr.x(p.x), y = pr.y(p.y);
      c.fillStyle = 'rgba(217,45,58,.18)'; c.beginPath(); c.arc(x, y, 18, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y, 10, 0, 7); c.fill();
      c.fillStyle = '#d92d3a'; c.beginPath(); c.arc(x, y, 7.5, 0, 7); c.fill();
      c.font = FONT(800, 13);
      const tw = c.measureText(dName(sel.d)).width + 10;
      let lx = x + 14, ly = y - 10;
      for (const [ox, oy] of [[14, -10], [-14 - tw, -10], [14, 22], [-14 - tw, 22]]) if (!hit(x + ox + tw / 2, y + oy - 4, tw, 18)) { lx = x + ox; ly = y + oy; break; }
      c.fillStyle = 'rgba(255,255,255,.85)'; c.beginPath(); c.roundRect(lx - 4, ly - 13, tw, 18, 5); c.fill();
      c.fillStyle = '#0b1020'; c.textAlign = 'left'; c.fillText(dName(sel.d), lx + 1, ly);
    }
    // 축척
    c.textAlign = 'left'; c.fillStyle = '#6b7386'; c.font = FONT(600, 11);
    c.fillRect(16, H - 20, 0.5 * pr.s, 3); c.fillText('500m', 16 + 0.5 * pr.s + 6, H - 15);
  }

  // 작은 지도: 권역 전체, 차 120대
  let miniPr = null;
  function drawMini(t, sel) {
    const { c, W, H } = prepCanvas($('mini'), RT.AREA.h / RT.AREA.w, 400);
    const pr = miniPr = projector({ x0: 0, y0: 0, w: RT.AREA.w, h: RT.AREA.h }, W, H, 4);
    streets(c, pr, W, H, 1, 4);
    const T = RT.territory(sel.d);
    c.fillStyle = 'rgba(217,45,58,.14)'; c.fillRect(pr.x(T.x0), pr.y(T.y0), T.w * pr.s, T.h * pr.s);
    let atTerm = 0;
    for (let d = 0; d < ND; d++) {
      const p = d === sel.d ? sel.pos : RT.posAt(d, t);
      if (p.state === 'term') { atTerm++; continue; }
      if (p.state === 'home' || d === sel.d) continue;
      c.fillStyle = p.state === 'drive' ? '#0e1440' : '#3b4fd8'; c.beginPath(); c.arc(pr.x(p.x), pr.y(p.y), 2.6, 0, 7); c.fill();
    }
    const tx0 = pr.x(RT.TERM.x), ty0 = pr.y(RT.TERM.y);
    c.fillStyle = '#0e1440'; c.fillRect(tx0 - 6, ty0 - 6, 12, 12);
    c.fillStyle = '#0e1440'; c.font = FONT(700, 10.5); c.textAlign = 'center'; c.fillText(`터미널 ${atTerm}대`, tx0, ty0 + 18);
    const p = sel.pos;
    if (p.state === 'drive' || p.state === 'stop') { c.fillStyle = '#d92d3a'; c.beginPath(); c.arc(pr.x(p.x), pr.y(p.y), 4.5, 0, 7); c.fill(); }
  }
  $('mini').addEventListener('click', (e) => {
    if (!miniPr) return;
    const r = $('mini').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = -1, bd = 12;
    for (let d = 0; d < ND; d++) { const p = RT.posAt(d, st.t); if (p.state === 'term' || p.state === 'home') continue; const dd = Math.hypot(miniPr.x(p.x) - x, miniPr.y(p.y) - y); if (dd < bd) { bd = dd; best = d; } }
    if (best < 0) {   // 차가 없으면 누른 칸의 기사
      const kx = (x - miniPr.x(0)) / miniPr.s, ky = (y - miniPr.y(0)) / miniPr.s;
      for (let d = 0; d < ND; d++) { const T = RT.territory(d); if (kx >= T.x0 && kx < T.x0 + T.w && ky >= T.y0 && ky < T.y0 + T.h) best = d; }
    }
    if (best >= 0) { MS.d = best; $('mapDrv').value = best; render(); }
  });
  $('mini').addEventListener('mousemove', (e) => {
    if (!miniPr) return;
    const r = $('mini').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = -1, bd = 10;
    for (let d = 0; d < ND; d++) { const p = RT.posAt(d, st.t); if (p.state === 'term' || p.state === 'home') continue; const dd = Math.hypot(miniPr.x(p.x) - x, miniPr.y(p.y) - y); if (dd < bd) { bd = dd; best = d; } }
    $('mini').title = best >= 0 ? `${dName(best)} · ${dState(best, st.t)[1]} · 누르면 경로` : '차를 누르면 그 기사의 경로';
  });
  $('fleetTbl').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-d]');
    if (tr) { MS.d = Number(tr.dataset.d); $('mapDrv').value = MS.d; render(); $('v-map').scrollIntoView({ behavior: 'smooth' }); return; }
    if (e.target.closest('[data-all]')) { st.fleetAll = true; render(); }
  });
  $('fleetSort').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) { st.fleetLate = b.dataset.v === 'late'; render(); } });
  window.addEventListener('resize', () => { if (st.view === 'map') render(); });

  // 카카오맵: config.js 에 키가 있으면 큰 지도를 카카오맵으로 (안 되면 그림 지도)
  const KV = window.KakaoView;
  if (KV && KV.enabled) { KV.onReady = () => { KV.relayout(); render(); }; KV.redraw = () => { if (st.view === 'map') render(); }; }

  function renderMap(t) {
    const d = MS.d, pos = RT.posAt(d, t);
    const tr = pos.state === 'home' ? 1 : pos.tr, R = RT.trips[d][tr];
    const carry = RT.carry.d === d && tr === 1 ? (() => { const T = RT.territory(d); return { x: T.x0 + T.w * 0.5, y: T.y0 + T.h * 0.5 }; })() : null;
    const sel = { d, pos, route: R, carry };
    const useK = KV && KV.enabled && !KV.state.failed;
    if (useK) {
      const km = $('kmap'), h = `${Math.round(Math.min(km.parentElement.clientWidth * 0.62, 620))}px`;
      if (km.style.height !== h) { km.style.height = h; KV.relayout(); }
      km.style.display = 'block'; $('routeMap').style.display = 'none';
      KV.mount(km);
      KV.render(sel, ZC, dName(d));
    } else {
      $('routeMap').style.display = 'block'; $('kmap').style.display = 'none';
      drawRoute(sel);
    }
    drawMini(t, sel);
    $('mapTitle').textContent = `${dName(d)} · ${tr + 1}회전 배송 경로`;

    // 요약
    let road = 0, term = 0, home = 0, soon = 0, soon1 = 0;
    const live = [];
    for (let k = 0; k < ND; k++) {
      const p = RT.posAt(k, t);
      if (p.state === 'drive' || p.state === 'stop') { road++; live.push([k, p]); const R2 = RT.trips[k][p.tr]; if (R2.end - t <= 30) { soon++; if (!p.tr) soon1++; } }
      else if (p.state === 'term') term++; else home++;
    }
    setK(KM.road, `${road}<small>/ ${ND}대</small>`, `터미널 ${term}대 · 오늘 배송 끝 ${home}대`, barHTML((100 * road) / ND));
    const nd = upper(RT.delivered, t);
    setK(KM.dlv, `${fmt(nd)}<small>/ ${fmt(NP)}</small>`, `${Math.round((100 * nd) / NP)}% 배송 완료`, barHTML((100 * nd) / NP));
    const vrpCut = RT.timeFixed ? ((100 * (RT.timeFixed - RT.time)) / RT.timeFixed).toFixed(1) : null;
    setK(KM.km, `${fmt(RT.total)}<small>km</small>`, vrpCut ? `재배정 전 ${fmt(RT.totalFixed)}km · 이동 시간 −${vrpCut}%` : `주행 기록 순서 ${fmt(RT.totalBase)}km보다 ${((100 * (RT.totalBase - RT.total)) / RT.totalBase).toFixed(1)}% 짧음`);
    setK(KM.back, `${soon}<small>대</small>`, !soon ? '30분 안에 돌아올 차 없음' : soon1 ? `1회전 ${soon1}대 · 2회전 카세트 준비 확인` : '2회전 배송 마감 · 복귀 확인');

    // 고른 기사 경로
    const st0 = R.stops, o = R.order, done = pos.state === 'term' ? 0 : pos.state === 'home' ? o.length : pos.done;
    const zN = [0, 0, 0, 0, 0];
    o.forEach((s) => { zN[st0[s].zone] += st0[s].n; });
    const state = pos.state === 'drive' ? chip('load', '이동 중') : pos.state === 'stop' ? chip('fill', `배송 중 · 구역 ${st0[o[pos.at]].zone + 1}`) : pos.state === 'term' ? chip('idle', `터미널 · ${clock(R.start)} 출차 예정`) : chip('done', '오늘 배송 끝');
    // 정류장에 서 있으면 그 정류장이 '지금', 다음은 그다음 정류장
    const atStop = pos.state === 'stop', nextI = atStop ? pos.at + 1 : done;
    const nowTxt = atStop ? `${pos.at + 1}번 · 구역 ${st0[o[pos.at]].zone + 1} <small>${clock(R.arr[pos.at])} 도착</small>` : pos.state === 'drive' ? '이동 중' : '–';
    const nextTxt = pos.state === 'home' ? '–' : nextI >= o.length ? '터미널로 복귀' : `${nextI + 1}번 · ${clock(R.arr[nextI])} <small>구역 ${st0[o[nextI]].zone + 1}</small>`;
    const cut = ((100 * (R.base - R.len)) / R.base).toFixed(1), cutTxt = Number(cut) >= 0.05 ? `−${cut}%` : '';
    let html = `<div class="card-head"><h2>경로 요약</h2>${state}</div><dl class="r-rows">`
      + `<dt>회전</dt><dd>${tr + 1}회전 · ${clock(R.start)} 출발</dd>`
      + `<dt>정류장 · 상자</dt><dd>${o.length}곳 · ${R.n}개</dd>`
      + `<dt>계획 경로</dt><dd>${R.len.toFixed(1)}km${R.sec ? ` · ${Math.round(R.sec / 60)}분` : ''} <small>${cutTxt}</small></dd>`
      + (useK ? (() => { const ri = KV.roadInfo(d, tr); const v = ri && ri.km ? `${ri.km.toFixed(1)}km · ${Math.round(ri.min)}분` : ri === 'wait' || !ri ? '불러오는 중' : '직선으로 표시'; return `<dt>카카오 도로 경로</dt><dd>${v}${ri && ri.label ? ` <small>${ri.label}</small>` : ''}</dd>`; })() : '')
      + `<dt>진행</dt><dd>${done} / ${o.length}곳</dd>`
      + `<dt>지금 정류장</dt><dd>${nowTxt}</dd>`
      + `<dt>다음 정류장</dt><dd>${nextTxt}</dd>`
      + `<dt>${tr ? '배송 끝 예정' : '복귀 예정'}</dt><dd>${clock(R.end)}</dd>`
      // 교통 반영: 카카오 구간 시간으로 남은 정류장·복귀를 다시 계산 (ops/live.js)
      + (useK && window.LIVE ? (() => {
        const ri = KV.roadInfo(d, tr);
        if (!ri || !ri.legs) return '';
        const V = { seq: o.map((_, i) => i), arr: R.arr, dep: R.dep, start: R.start, end: R.end };
        const at = pos.state === 'term' ? { kind: 'before' } : pos.state === 'home' ? { kind: 'after' } : pos.state === 'stop' ? { kind: 'stop', n: pos.at } : { kind: 'drive', n: pos.leg, k: pos.k };
        const e = window.LIVE.eta(V, ri.legs, t, at), dl = Math.round(e.delay);
        return `<dt>교통 반영 ${tr ? '배송 끝' : '복귀'}</dt><dd>${clock(e.back)} <small style="color:${dl > 2 ? 'var(--red)' : 'var(--teal)'}">${dl > 0 ? `+${dl}분` : dl < 0 ? `−${-dl}분` : '계획대로'}</small></dd>`;
      })() : '')
      + '</dl>';
    html += `<div class="zbar">${zN.map((n, z) => `<i style="--c:${ZC[z]};width:${(100 * n) / R.n}%"></i>`).join('')}</div>`
      + `<div class="zleg">${zN.map((n, z) => `<span><b>${n}개</b>구역 ${z + 1}</span>`).join('')}</div>`;
    // 남은 정류장 (다음 6곳)
    const restI = [];
    for (let i = atStop ? pos.at : done; i < o.length && restI.length < 6; i++) restI.push(i);
    if (pos.state !== 'home' && restI.length) {
      html += `<div class="rest-h">남은 정류장 ${o.length - (atStop ? pos.at : done)}곳</div><ol class="rest">${restI.map((i) => `<li class="${atStop && i === pos.at ? 'now' : ''}"><b>${i + 1}</b><span>${clock(R.arr[i])}</span><i style="--c:${ZC[st0[o[i]].zone]}">구역 ${st0[o[i]].zone + 1}</i><em>${st0[o[i]].n}개</em></li>`).join('')}</ol>`;
    }
    html += `<details class="how"><summary>경로 계산 방법</summary><ol class="steps"><li>① 정류장 <b>${o.length}곳</b>으로 묶음 (상자 ${R.n}개)</li><li>② 늘 하던 순서(가까운 곳부터) <b>${R.base.toFixed(1)}km</b></li><li>③ 회전 · 유턴 · 도로 속도를 넣은 시간 기준 가장 빠른 순서 <b>${R.len.toFixed(1)}km${R.sec ? ` · ${Math.round(R.sec / 60)}분` : ''}</b>${cutTxt ? ` (${cutTxt})` : ''}</li><li>④ 기사 · 회전 사이 정류장 재배정${RT.timeFixed ? ` (전체 이동 시간 −${((100 * (RT.timeFixed - RT.time)) / RT.timeFixed).toFixed(1)}%)` : ''}</li><li>⑤ 순서대로 구역 5개 → 카세트 (구역 5부터 담고 구역 1이 문 쪽)</li></ol></details>`;
    if (carry) html += `<div class="carry">늦게 온 상자 2개를 이 경로에 끼워 넣음: ${RT.carry.after}번째 정류장 앞, 거리 +${(RT.carry.addKm * 1000).toFixed(0)}m</div>`;
    setHTML($('routeBody'), html);

    // 배송 중 차량: 남은 시간이 짧은 순
    live.sort((a, b) => (st.fleetLate ? -1 : 1) * (RT.trips[a[0]][a[1].tr].end - RT.trips[b[0]][b[1].tr].end));
    document.querySelectorAll('#fleetSort button').forEach((b) => b.classList.toggle('on', (b.dataset.v === 'late') === st.fleetLate));
    const LIM = st.fleetAll ? live.length : 10;
    $('fleetCount').textContent = `${live.length}대`;
    let tb = '<thead><tr><th>기사</th><th>셀</th><th>회전</th><th>상태</th><th>진행</th><th>다음 정류장</th><th>복귀 예정</th></tr></thead><tbody>';
    tb += live.slice(0, LIM).map(([k, p]) => {
      const R2 = RT.trips[k][p.tr], m = R2.order.length, nx = p.state === 'stop' ? p.at + 1 : p.done;
      const pct = (100 * p.done) / m;
      return `<tr class="click${k === d ? ' sel' : ''}" data-d="${k}"><td class="nm">${dName(k)}</td><td class="mu">${cellName(cellOf(k))}</td><td class="mu">${p.tr + 1}회전</td>`
        + `<td>${p.done >= m ? chip('idle', '복귀 중') : p.state === 'drive' ? chip('load', '이동 중') : chip('fill', '배송 중')}</td>`
        + `<td><span class="mini"><span class="bar">${barHTML(pct)}</span>${p.done}/${m}</span></td>`
        + `<td>${nx >= m ? '터미널로 복귀' : `${clock(R2.arr[nx])} · 구역 ${R2.stops[R2.order[nx]].zone + 1}`}</td><td class="b">${clock(R2.end)}</td></tr>`;
    }).join('');
    if (live.length > LIM) tb += `<tr class="more"><td colspan="7">그 밖 ${live.length - LIM}대 · <button class="link" data-all="1">모두 보기</button></td></tr>`;
    if (!live.length) tb += '<tr class="empty"><td colspan="7">지금 배송 중인 차가 없습니다</td></tr>';
    setHTML($('fleetTbl'), tb + '</tbody>');
  }

  // ---------------------------------------------------------------
  // 간선 · 하차
  // ---------------------------------------------------------------
  const KT = kpiBox('docks', [['0', '도크 1', 1], ['1', '도크 2', 1], ['2', '도크 3', 1]]);
  const pad2 = (j) => String(j + 1).padStart(2, '0');
  function renderTrunks(t) {
    for (let k = 0; k < 3; k++) {
      let now = -1, next = -1;
      for (let j = 0; j < NT; j++) {
        if (TR.dock[j] !== k) continue;
        if (t >= TR.start[j] && t < TR.end[j]) now = j;
        else if (TR.start[j] > t && (next < 0 || TR.start[j] < TR.start[next])) next = j;
      }
      if (now >= 0) {
        const p = clamp((t - TR.start[now]) / (TR.end[now] - TR.start[now]));
        setK(KT[k], `간선 ${pad2(now)}<small>하차 중</small>`, `${fmt(TR.count[now] * p)} / ${fmt(TR.count[now])}상자 · ${clock(TR.end[now])} 끝 예정`, barHTML(100 * p));
      } else {
        setK(KT[k], '비어 있음', next >= 0 ? `다음 간선 ${pad2(next)} · ${clock(TR.start[next])} 시작` : '오늘 하차 끝', barHTML(0));
      }
    }
    const order = [...Array(NT).keys()].sort((a, b) => TR.start[a] - TR.start[b] || a - b);
    const waits = order.filter((j) => TR.arrive[j] <= t).map((j) => Math.max(0, Math.min(t, TR.start[j]) - TR.arrive[j]));
    $('trkCount').textContent = `도착 ${TR.arrive.filter((a) => a <= t).length} / ${NT}대 · 하차 끝 ${TR.end.filter((e) => e <= t).length}대${waits.length ? ` · 도크 대기 평균 ${Math.round(waits.reduce((a, b) => a + b, 0) / waits.length)}분` : ''}`;
    let html = '<thead><tr><th>간선</th><th>차수</th><th>도착</th><th>도크</th><th>도크 대기</th><th>하차 시작</th><th>하차 끝</th><th>상자</th><th>상태</th></tr></thead><tbody>';
    html += order.map((j) => {
      const s = t < TR.arrive[j] ? chip('idle', '도착 전') : t < TR.start[j] ? chip('wait', '대기') : t < TR.end[j] ? chip('fill', `하차 중 ${Math.round((100 * (t - TR.start[j])) / (TR.end[j] - TR.start[j]))}%`) : chip('done', '완료');
      const w = t < TR.arrive[j] ? null : Math.round(Math.max(0, Math.min(t, TR.start[j]) - TR.arrive[j]));
      return `<tr><td class="nm">간선 ${pad2(j)}</td><td class="mu">${TR.wave[j] + 1}차</td><td>${clock(TR.arrive[j])}</td><td class="mu">도크 ${TR.dock[j] + 1}</td><td class="${w >= 30 ? 'warn' : 'mu'}">${w == null ? '–' : `${w}분`}</td>`
        + `<td class="${TR.start[j] <= t ? 'past' : ''}">${clock(TR.start[j])}</td><td class="${TR.end[j] <= t ? 'past' : ''}">${clock(TR.end[j])}</td><td>${fmt(TR.count[j])}</td><td>${s}</td></tr>`;
    }).join('');
    setHTML($('trkTbl'), html + '</tbody>');
  }

  // ---------------------------------------------------------------
  // 현장 CCTV: 트윈 녹화 모드(window.twin.set)에 시각·카메라를 넘겨 그림
  // ---------------------------------------------------------------
  const CAMS = [
    { id: 'CAM 01', name: '하차 도크', cam: [[-72, 6.2, 8], [-93, 1.5, 0]] },
    { id: 'CAM 02', name: '하차대 · 스캔 터널', cam: [[-82, 5.5, -5], [-92, 1, 2]] },
    { id: 'CAM 03', name: '분류 라인 전경', cam: [[-34, 5, 7], [-12, 1, 0]] },
    { id: 'CAM 04', name: 'A열 셀', cam: [[-40, 7.2, 10.2], [-52, 1.2, 3.5]] },
    { id: 'CAM 05', name: '셀 A2 천장', cam: [[-52.5, 7.6, -1.6], [-52.5, 0.6, 5.2]] },
    { id: 'CAM 06', name: '탑차 주차장', cam: [[-42, 5.5, 30], [-55, 1.2, 12]] },
  ];
  const CC = { frame: null, ready: false, cam: 0, lastT: null, lastSet: 0, thumbK: -1 };
  const CAM_W = 1600;   // 트윈을 이 폭(16:9) · 배율 1 로 그림: 화면에 보이는 크기에 맞춰 가볍게
  // 목록 미리보기는 작은 캔버스에 바로 그림 (그림 파일로 바꾸지 않음)
  $('camList').innerHTML = CAMS.map((c, k) => `<button class="cam-item" data-cam="${k}"><canvas class="th" width="224" height="126"></canvas><div><b>${c.id}</b><span>${c.name}</span><em>● 녹화 중</em></div></button>`).join('');
  $('camList').addEventListener('click', (e) => { const b = e.target.closest('[data-cam]'); if (b) { CC.cam = Number(b.dataset.cam); CC.lastT = null; render(); } });
  const twinOf = () => (CC.ready ? CC.frame.contentWindow.twin : null);
  const camState = (k, t) => ({ t, mode: 'readybox', cam: CAMS[k].cam, layers: { labels: false, cctv: false } });
  function fitCam() { if (CC.frame) CC.frame.style.transform = `scale(${$('camFrame').clientWidth / CAM_W})`; }
  // 미리보기 한 칸: 그 카메라로 한 번 그린 뒤 작은 캔버스에 복사 (지금 카메라는 다시 그리지 않고 지금 화면을 복사)
  function grabThumb(k) {
    const tw = twinOf();
    if (k !== CC.cam) tw.set(camState(k, st.t));
    const th = document.querySelector(`[data-cam="${k}"] .th`);
    th.getContext('2d').drawImage(CC.frame.contentDocument.getElementById('c'), 0, 0, th.width, th.height);
  }
  function startCctv() {
    if (CC.frame) return;
    const f = document.createElement('iframe');
    f.src = `../twin/?rec=1&w=${CAM_W}&dpr=1`;
    f.title = '현장 CCTV';
    $('camFrame').appendChild(f);
    CC.frame = f;
    fitCam();
    new ResizeObserver(fitCam).observe($('camFrame'));
    const wait = setInterval(() => {
      const w = f.contentWindow;
      if (!w || !w.READY) return;
      clearInterval(wait);
      const rc = w.document.getElementById('recClock');
      if (rc) rc.style.visibility = 'hidden';
      CC.ready = true;
      $('camWait').style.display = 'none';
      CAMS.forEach((_, k) => grabThumb(k));
      CC.lastT = null;
      render();
    }, 200);
    // 목록 미리보기: 다른 카메라는 6초에 한 대씩만 다시 그림 (본 화면이 끊기지 않게), 지금 카메라 칸은 1초마다 복사
    let tick = 0;
    setInterval(() => {
      if (!CC.ready || st.view !== 'cctv') return;
      grabThumb(CC.cam);
      if (++tick % 6) return;
      do { CC.thumbK = (CC.thumbK + 1) % CAMS.length; } while (CC.thumbK === CC.cam);
      grabThumb(CC.thumbK);
      twinOf().set(camState(CC.cam, st.t));
    }, 1000);
  }
  function renderCctv(t) {
    startCctv();
    const c = CAMS[CC.cam];
    $('camId').textContent = c.id;
    $('camName').textContent = c.name;
    document.querySelectorAll('.cam-item').forEach((b) => b.classList.toggle('on', Number(b.dataset.cam) === CC.cam));
    const v = 7 * 3600 + Math.round(t * 60), hh = Math.floor(v / 3600), mm = Math.floor(v / 60) % 60, ss = v % 60;
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    $('camTs').textContent = `${ymd} ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    const tw = twinOf(), now = performance.now();
    if (tw && CC.lastT !== t && now - CC.lastSet > 30) {   // 시간이 흐르는 동안 초당 30장 안쪽으로
      tw.set(camState(CC.cam, t));
      CC.lastT = t; CC.lastSet = now;
    }
  }

  // ---------------------------------------------------------------
  // 이슈 관리
  // ---------------------------------------------------------------
  const KI = kpiBox('issueKpi', [['open', '조치 중', 0], ['done', '오늘 해결', 0], ['avg', '평균 처리 시간', 0]]);
  const issueTabs = [...document.querySelectorAll('#issueTabs button')];
  issueTabs.forEach((b) => b.addEventListener('click', () => { st.issueTab = b.dataset.v; render(); }));
  function renderIssues(t) {
    const { open, done } = issuesAt(t);
    KI.open.el.className = `kpi ${open.length ? 'alert' : 'ok'}`;
    setK(KI.open, open.length ? `${open.length}<small>건</small>` : '없음', open.length ? open.map((a) => `${cellName(a.cell)} ${a.label}`).join(' · ') : done.length ? '모든 이슈 처리됨' : '오늘 기록된 이슈 없음');
    setK(KI.done, `${done.length}<small>건</small>`, Object.keys(KIND).map((k) => `${KIND[k][1]} ${done.filter((a) => a.kind === k).length}`).join(' · '));
    setK(KI.avg, done.length ? `${avgFix(done).toFixed(0)}<small>분</small>` : '–', '발생부터 해결까지');
    issueTabs.forEach((b) => b.classList.toggle('on', b.dataset.v === st.issueTab));
    const list = [...open, ...done.slice().reverse()].filter((a) => st.issueTab === 'all' || (st.issueTab === 'open' ? open.includes(a) : !open.includes(a)));
    let html = '<thead><tr><th>번호</th><th>발생</th><th>유형</th><th>위치</th><th>내용</th><th>상태</th><th>처리 시간</th></tr></thead><tbody>';
    html += list.map((a) => {
      const isOpen = open.includes(a);
      return `<tr class="click" data-cell="${a.cell}" title="누르면 대시보드에서 그 셀"><td class="mu">${a.id}</td><td class="b">${clock(a.t)}</td><td><span class="a-k" style="--c:${a.color}">${a.label}</span></td><td class="nm">${cellName(a.cell)} 셀</td>`
        + `<td class="wrap"><b style="color:var(--ink)">${a.title}</b> · ${a.body}${isOpen ? `<div class="a-next">${a.next}</div>` : ''}</td><td>${isOpen ? chip('open', '조치 중') : chip('done', `해결 ${clock(a.end)}`)}</td><td>${isOpen ? `진행 ${Math.max(0, Math.round(t - a.t))}분` : `${Math.round(a.end - a.t)}분`}</td></tr>`;
    }).join('');
    if (!list.length) html += '<tr class="empty"><td colspan="7">기록이 없습니다</td></tr>';
    setHTML($('issueTbl'), html + '</tbody>');
    const reps = DREP.all().slice().reverse();
    $('drvRepCard').hidden = !reps.length;
    if (reps.length) setHTML($('drvRep'), '<thead><tr><th>보낸 시각</th><th>기사</th><th>유형</th><th>위치</th><th>내용</th><th>상태</th></tr></thead><tbody>'
      + reps.map((x) => `<tr><td class="b">${clock(x.t)}</td><td class="nm"><button class="link" data-rd="${x.d}">${dName(x.d)}</button></td><td><span class="a-k" style="--c:#0e1440">${esc(x.kind)}</span></td><td class="mu">${esc(x.where || '')}</td><td class="wrap">${esc(x.text || '–')}</td>`
        + `<td>${x.ack ? chip('done', '확인함') : `<button class="btn-ack" data-ack="${x.id}">확인</button>`}</td></tr>`).join('') + '</tbody>');
  }
  $('drvRep').addEventListener('click', (e) => {
    const a = e.target.closest('[data-ack]'), d = e.target.closest('[data-rd]');
    if (a) { DREP.ack(Number(a.dataset.ack)); render(); }
    else if (d) openDriver(Number(d.dataset.rd));
  });
  addEventListener('storage', (e) => { if (e.key === 'rbReports') render(); });   // 기사 앱이 다른 탭에서 보내면 바로 반영
  $('issueTbl').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-cell]'); if (tr) { st.cell = Number(tr.dataset.cell); go('dash'); } });

  // ---------------------------------------------------------------
  // 리포트
  // ---------------------------------------------------------------
  const KR = kpiBox('repKpi', [['box', '처리한 상자', 1], ['trip', '출차', 1], ['stay', '기사 1인 분류 · 상차 (기준)', 0], ['iss', '이슈', 0]]);
  const RB = 30, NRB = Math.ceil((REP_MAX - T_MIN) / RB);
  const binOf = (arr) => { const h = new Array(NRB).fill(0); for (const x of arr) { const b = Math.floor((x - T_MIN) / RB); if (b >= 0 && b < NRB) h[b]++; } return h; };
  const RS = { sort: binOf(P.sorted), fill: binOf(S.fill), d1: binOf(S.rows.dep1), d2: binOf(S.rows.dep2), trk: binOf(TR.end), dlv: binOf(window.ROUTES.delivered) };
  const SERIES = [['sort', '분류 끝', '#a9b4f2'], ['fill', '카세트 담김', '#3b4fd8'], ['dlv', '배송 완료', '#0e9384']];
  const RMAX = Math.max(...SERIES.flatMap(([k]) => RS[k]));
  $('repLegend').innerHTML = SERIES.map(([, l, c]) => `<span style="--c:${c}">${l}</span>`).join('') + `<span class="note">눈금 = 30분에 ${fmt(RMAX / 2)} · ${fmt(RMAX)}개 · 흐린 막대는 아직 오지 않은 시간, 테두리는 진행 중</span>`;
  // 원 시각 배열(정렬) → 30분 칸 a 에서 지금 t 까지 센 값
  const RSRC = { trk: sorted(TR.end), sort: S.sortedAll, fill: S.filledAll, d1: S.dep1, d2: S.dep2, dlv: sorted(window.ROUTES.delivered) };
  const below = (arr, x) => upper(arr, x - 1e-9);   // x 보다 작은 개수
  const binAt = (k, b, t) => { const a = T_MIN + b * RB; return a + RB <= t ? RS[k][b] : below(RSRC[k], t) - below(RSRC[k], a); };
  const REPCOL = [['trk', '하차 끝난 간선'], ['sort', '분류 끝'], ['fill', '카세트 담김'], ['d1', '1회전 출차'], ['d2', '2회전 출차'], ['dlv', '배송 완료']];
  // 지금 시각까지의 시간대별 표를 CSV 로 내려받음 (엑셀에서 한글이 깨지지 않게 BOM)
  $('csv').addEventListener('click', () => {
    const lines = [['시간', ...REPCOL.map(([, l]) => l)].join(',')];
    for (let b = 0; b < NRB; b++) { const a = T_MIN + b * RB; if (a >= st.t) break; lines.push([`${clock(a)}-${clock(a + RB)}`, ...REPCOL.map(([k]) => binAt(k, b, st.t))].join(',')); }
    const url = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `레디박스_1센터_리포트_${clock(st.t).replace(':', '')}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  // 운영 지표 · 병목과 개선 여지: 오늘 일정 전체에서 한 번 계산 (현행은 같은 물량의 모의실험)
  (() => {
    const c = CUR, r = S.rows, mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), each = (f) => Array.from({ length: ND }, (_, k) => f(k));
    const q = (a, k) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(k * s.length))]; };
    const hm = (m) => `${Math.floor(m / 60) ? `${Math.floor(m / 60)}시간 ` : ''}${Math.round(m % 60)}분`;
    const termC = mean(each((k) => c.dep1[k] - c.arrive[k] + c.dep2[k] - c.back[k])), termR = mean(each((k) => r.dep1[k] - r.arrive[k] + r.dep2[k] - r.back[k]));
    const w2 = each((k) => Math.max(0, S.ready[k][1] - r.back[k])), w2on = w2.filter((x) => x >= 1);
    const endC = mean(each((k) => c.end[k])), endR = mean(each((k) => r.end[k]));
    // 상자가 터미널에 머문 시간: 하차부터 차에 실려 나갈 때까지 (레디박스는 그 회전 출차 시각, 현행은 기사가 실은 시각)
    const leadR = Array.from({ length: NP }, (_, i) => (tripOf(i) ? r.dep2 : r.dep1)[P.driver[i]] - P.release[i]), leadC = Array.from({ length: NP }, (_, i) => P.loaded[i] - P.release[i]);
    const leadF = Array.from({ length: NP }, (_, i) => S.fill[i] - P.release[i]);
    const dockW = Array.from({ length: NT }, (_, j) => TR.start[j] - TR.arrive[j]), dockOn = dockW.filter((x) => x >= 1), unload = mean(Array.from({ length: NT }, (_, j) => TR.end[j] - TR.start[j]));
    const sameArr = Math.max(...TR.arrive.map((a) => TR.arrive.filter((b) => b === a).length));
    const sec = D.staged.robot_sec, span = Math.max(...S.fill) - S.arrAll[0];
    const util = (NP * sec) / 60 / (NCELL * ROBOTS * span), cap30 = (NCELL * ROBOTS * RB * 60) / sec, peak = Math.max(...RS.fill) / cap30;
    let hrs = 0, km = 0;
    for (const pair of RT.trips) for (const T of pair) { hrs += (T.end - T.start) / 60; km += T.len; }
    const row = (name, def, rb, cur, gain, sub) => `<tr><td class="nm${sub ? ' sub' : ''}">${name}</td><td class="def">${def}</td><td class="b">${rb}</td><td class="mu">${cur}</td><td class="gain">${gain}</td></tr>`;
    $('score').innerHTML = '<thead><tr><th>지표</th><th>재는 방법</th><th>레디박스</th><th>현행 (모의)</th><th>차이</th></tr></thead><tbody>'
      + row('기사 터미널 체류', '도착 · 복귀부터 출차까지, 기사 1인 하루 합계 평균', `${Math.round(termR)}분`, `${Math.round(termC)}분`, `−${Math.round(100 * (1 - termR / termC))}%`)
      + row('그중 2회전 카세트 대기', '복귀한 뒤 2회전 카세트가 다 찰 때까지', `평균 ${Math.round(mean(w2))}분 · 최대 ${Math.round(Math.max(...w2))}분`, '고르고 싣는 시간에 포함', '', true)
      + row('배송 끝 시각', '기사 평균 · 마지막 기사', `${clock(endR)} · ${clock(Math.max(...r.end))}`, `${clock(endC)} · ${clock(Math.max(...c.end))}`, `${hm(endC - endR)} 일찍`)
      + row('상자 터미널 체류', '하차부터 차에 실려 나갈 때까지, 중앙값 · 느린 10%', `${Math.round(q(leadR, 0.5))}분 · ${Math.round(q(leadR, 0.9))}분`, `${Math.round(q(leadC, 0.5))}분 · ${Math.round(q(leadC, 0.9))}분`, `−${Math.round(100 * (1 - q(leadR, 0.5) / q(leadC, 0.5)))}%`)
      + row('그중 하차 → 카세트 담김', '로봇이 맡는 구간. 나머지는 카세트가 기사를 기다리는 시간', `${q(leadF, 0.5).toFixed(1)}분 · ${q(leadF, 0.9).toFixed(1)}분`, '기사가 직접 고름', '', true)
      + row('간선 도크 대기', `도착부터 하차 시작까지 (간선 ${NT}대 · 도크 ${D.params.docks}개)`, `평균 ${Math.round(mean(dockW))}분 · 최대 ${Math.round(Math.max(...dockW))}분`, '같음 (간선 일정 같음)', '')
      + row('격자 로봇 가동률', `놓는 시간 ÷ (로봇 ${NCELL * ROBOTS}대 × 담기 운영 시간), 가장 바쁜 30분`, `${Math.round(100 * util)}% · 피크 ${Math.round(100 * peak)}%`, '–', '')
      + row('배송 생산성', '배송 중 1시간당 (주행 + 정차)', `상자 ${Math.round(NP / hrs)}개`, '같음 (경로 같음)', '')
      + row('상자당 주행 거리', '오늘 경로 거리 ÷ 상자 수', `${Math.round((km * 1000) / NP)}m`, '같음 (경로 같음)', '')
      + row('이슈', '상자 1만 개당 건수 · 평균 처리 시간', `${((ISSUES.length * 10000) / NP).toFixed(1)}건 · ${avgFix(ISSUES).toFixed(0)}분`, '–', '')
      + '</tbody>';
    const last3 = Math.max(...TR.end);
    $('insight').innerHTML = `<li><h3>2회전 카세트 대기</h3><span class="num">${hm(w2on.reduce((x, y) => x + y, 0))}<small>기사 ${w2on.length}명 합계</small></span><p>복귀한 기사가 평균 ${Math.round(mean(w2on))}분 기다립니다. 상자 열에 아홉은 하차 뒤 ${Math.ceil(q(leadF, 0.9))}분 안에 카세트에 담기므로, 로봇이 아니라 마지막 간선 하차가 ${clock(last3)}에 끝나는 것이 원인입니다.</p><p class="try">3차 간선 도착을 앞당기거나, 대기 시간에 집화 · 반품을 배정</p></li>`
      + `<li><h3>간선 도크 대기</h3><span class="num">${hm(dockOn.reduce((x, y) => x + y, 0))}<small>간선 ${dockOn.length}대 합계</small></span><p>같은 시각에 ${sameArr}대가 도착하는데 도크는 ${D.params.docks}개라 뒤 차가 평균 ${Math.round(mean(dockOn))}분 기다립니다. 하차는 대당 평균 ${Math.round(unload)}분입니다.</p><p class="try">도착 시각을 하차 시간 간격으로 나누면 같은 도크로 대기 없이 처리</p></li>`
      + `<li><h3>격자 로봇 피크 여유</h3><span class="num">${Math.round(100 * (1 - peak))}%<small>가장 바쁜 30분에 남는 능력</small></span><p>가장 바쁜 30분에 능력의 ${Math.round(100 * peak)}%를 써서, 물량이 조금만 늘어도 피크 때 보관대에 상자가 쌓입니다. 하루 평균 가동률은 ${Math.round(100 * util)}%입니다.</p><p class="try">간선 도착을 고르게 펴 피크를 낮춘 뒤, 모자라면 셀당 로봇 추가</p></li>`;
  })();
  function renderReport(t) {
    const nf = upper(S.filledAll, t), d1 = upper(S.dep1, t), d2 = upper(S.dep2, t);
    setK(KR.box, `${fmt(nf)}<small>/ ${fmt(NP)}개</small>`, `분류 ${fmt(upper(S.sortedAll, t))}개 · 간선 ${TR.end.filter((e) => e <= t).length}대 하차 끝`, barHTML((100 * nf) / NP));
    setK(KR.trip, `${d1 + d2}<small>/ ${ND * 2}회</small>`, `1회전 ${d1}명 · 2회전 ${d2}명`, barHTML((50 * d1) / ND, (50 * d2) / ND));
    setK(KR.stay, `${SORT_LOAD.after}<small>시간</small>`, `발표 자료 기준 · 도입 전 ${SORT_LOAD.before}시간 · −${SORT_LOAD.cut}%`);
    const { open, done } = issuesAt(t);
    setK(KR.iss, open.length + done.length ? `${open.length + done.length}<small>건</small>` : '없음', done.length ? `평균 ${avgFix(done).toFixed(0)}분 만에 해결${open.length ? ` · 조치 중 ${open.length}건` : ''}` : open.length ? `조치 중 ${open.length}건` : '오늘 기록된 이슈 없음');

    let chart = '';
    for (let b = 0; b < NRB; b++) {
      const fut = T_MIN + b * RB >= t, cur = !fut && T_MIN + (b + 1) * RB > t;
      chart += `<div class="ch-col${fut ? ' future' : cur ? ' cur' : ''}"><div class="ch-bars">${SERIES.map(([k, , c]) => `<i style="--c:${c};height:${((100 * (fut ? RS[k][b] : binAt(k, b, t))) / RMAX).toFixed(1)}%" title="${fmt(fut ? RS[k][b] : binAt(k, b, t))}${fut ? ' (예정)' : ''}"></i>`).join('')}</div><div class="ch-x">${clock(T_MIN + b * RB)}</div></div>`;
    }
    setHTML($('repChart'), chart);
    let html = `<thead><tr><th>시간</th>${REPCOL.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead><tbody>`;
    for (let b = 0; b < NRB; b++) {
      const a = T_MIN + b * RB, fut = a >= t;
      const v = (k) => (fut ? '–' : fmt(binAt(k, b, t)));
      html += `<tr><td class="nm">${clock(a)} – ${clock(a + RB)}</td>${REPCOL.map(([k]) => `<td>${v(k)}</td>`).join('')}</tr>`;
    }
    setHTML($('repTbl'), html + '</tbody>');
  }

  // ---------------------------------------------------------------
  // 머리줄 타임라인 (캔버스): 5분마다 담긴 상자, 지난 구간은 진하게
  // ---------------------------------------------------------------
  const cv = $('tl'), cx = cv.getContext('2d');
  const BIN = 5, NB = Math.ceil((T_MAX - T_MIN) / BIN), TL_H = 36, AX = 11;
  const hist = new Array(NB).fill(0), histD = new Array(NB).fill(0);
  for (let i = 0; i < NP; i++) { const b = Math.floor((S.fill[i] - T_MIN) / BIN); if (b >= 0 && b < NB) hist[b]++; }
  for (const x of window.ROUTES.delivered) { const b = Math.floor((x - T_MIN) / BIN); if (b >= 0 && b < NB) histD[b]++; }
  const hMax = Math.max(...hist, ...histD);
  let tlW = 0, dpr = 1;
  const tx = (m) => 4 + ((m - T_MIN) / (T_MAX - T_MIN)) * (tlW - 8);
  function sizeTL() { dpr = window.devicePixelRatio || 1; tlW = cv.clientWidth; cv.width = Math.round(tlW * dpr); cv.height = Math.round(TL_H * dpr); }
  function drawTL() {
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.clearRect(0, 0, tlW, TL_H);
    const base = TL_H - AX, bw = tx(BIN) - tx(0), xn = tx(st.t);
    for (let b = 0; b < NB; b++) {
      const x = tx(b * BIN), past = x + bw <= xn;
      const h = ((base - 3) * hist[b]) / hMax, h2 = ((base - 3) * histD[b]) / hMax;
      cx.fillStyle = past ? '#7d8cf0' : '#e3e7fb';
      cx.fillRect(x + 0.5, base - h, Math.max(1, bw - 1), h);
      cx.fillStyle = past ? '#3fb8a8' : '#d5efeb';
      cx.fillRect(x + 0.5, base - h2, Math.max(1, bw - 1), h2);
    }
    cx.fillStyle = '#6b7386'; cx.font = '10.5px Pretendard, "Malgun Gothic", sans-serif'; cx.textAlign = 'center';
    for (let m = 0; m <= T_MAX; m += 120) cx.fillText(clock(m), clamp(tx(m), 14, tlW - 14), TL_H - 1);
    for (const a of ISSUES) {   // 이슈 발생 시각: 위쪽 작은 삼각형
      const x = tx(a.t);
      cx.fillStyle = a.color; cx.beginPath(); cx.moveTo(x - 3.5, 0); cx.lineTo(x + 3.5, 0); cx.lineTo(x, 6); cx.fill();
    }
    cx.fillStyle = '#0e1440'; cx.fillRect(xn - 1, 0, 2, base);
  }
  function seekFromEvent(e) {
    const r = cv.getBoundingClientRect();
    st.t = T_MIN + clamp((e.clientX - r.left - 4) / (r.width - 8)) * (T_MAX - T_MIN);
    render();
  }
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); seekFromEvent(e); });
  cv.addEventListener('pointermove', (e) => { if (e.buttons) seekFromEvent(e); });
  window.addEventListener('resize', () => { sizeTL(); drawTL(); });

  // ---------------------------------------------------------------
  // 머리줄 찾기: 기사 번호 · 셀 이름 · 간선 번호를 치고 Enter (단축키 /)
  // ---------------------------------------------------------------
  const gq = $('gq');
  function runSearch(v) {
    const x = v.trim();
    let m;
    if (!x) return;
    if ((m = /^(?:기사\s*)?(\d{1,3})$/.exec(x)) && +m[1] >= 1 && +m[1] <= ND) openDriver(+m[1] - 1);
    else if ((m = /^(?:셀\s*)?([abAB])\s*(\d{1,2})$/.exec(x)) && +m[2] >= 1 && +m[2] <= NCELL / 2) { st.cell = (m[1].toUpperCase() === 'A' ? 0 : NCELL / 2) + +m[2] - 1; go('dash'); }
    else if ((m = /^간선\s*(\d{1,2})$/.exec(x)) && +m[1] >= 1 && +m[1] <= NT) go('trunks');
    else if (/^(ex|이슈|신고)/i.test(x)) go('issues');
    else { gq.classList.add('miss'); setTimeout(() => gq.classList.remove('miss'), 900); return; }
    gq.value = ''; gq.blur();
  }
  gq.addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(gq.value); else if (e.key === 'Escape') { gq.value = ''; gq.blur(); } });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); gq.focus(); } });

  // ---------------------------------------------------------------
  // 한 장면 그리기
  // ---------------------------------------------------------------
  const RENDER = { dash: renderDash, cells: renderCells, drivers: renderDrivers, map: renderMap, trunks: renderTrunks, cctv: renderCctv, issues: renderIssues, report: renderReport };
  function render() {
    const t = st.t;
    $('clock').textContent = clock(t);
    $('pgTitle').textContent = VIEWS[st.view];
    document.querySelectorAll('#nav button').forEach((b) => { const on = b.dataset.view === st.view; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    cv.setAttribute('aria-valuenow', Math.round(t)); cv.setAttribute('aria-valuetext', clock(t));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${st.view}`));
    $('navBadge').textContent = issuesAt(t).open.length + DREP.open().length || '';
    const flowing = st.playing || st.view === 'cctv';
    $('live').classList.toggle('off', !flowing);
    $('live').title = flowing ? '시간이 흐르는 중' : '멈춤 · 이 시각의 기록을 보는 중';
    if (!st.playing) syncURL();
    else if (!lastURL.endsWith(`#${st.view}`)) syncURL();
    RENDER[st.view](t);
    drawTL();
  }

  // ---------------------------------------------------------------
  // 재생
  // ---------------------------------------------------------------
  const SPEEDS = [1, 5, 15];
  let last = 0, lastDraw = 0;
  function loop(now) {
    if (st.playing) {
      st.t += (last ? (now - last) / 1000 : 0) * st.speed;
      if (st.t >= T_MAX) { st.t = T_MAX; setPlaying(false); }
      if (now - lastDraw >= 50 || !st.playing) { lastDraw = now; render(); }
    } else if (st.view === 'cctv' && st.t < T_MAX) {   // 현장 CCTV 는 멈춤이어도 실제 시간 속도(1초 = 1초)로 계속 흐른다
      st.t = Math.min(T_MAX, st.t + (last ? (now - last) / 1000 : 0) / 60);
      render();
    }
    last = now;
    requestAnimationFrame(loop);
  }
  function setPlaying(on) {
    st.playing = on;
    if (on && st.t >= T_MAX - 0.5) st.t = T_MIN;
    $('play').classList.toggle('on', on);
    $('play').setAttribute('aria-label', on ? '멈춤' : '재생');
  }
  $('play').addEventListener('click', () => setPlaying(!st.playing));
  $('speed').addEventListener('click', () => {
    st.speed = SPEEDS[(SPEEDS.indexOf(st.speed) + 1) % SPEEDS.length];
    $('speed').textContent = `${st.speed}분/초`;
  });
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea') || (e.code === 'Space' && e.target.closest('button, a, summary'))) return;
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!st.playing); }
    if (e.code === 'ArrowRight') { st.t = Math.min(T_MAX, st.t + 5); render(); }
    if (e.code === 'ArrowLeft') { st.t = Math.max(T_MIN, st.t - 5); render(); }
  });
  window.addEventListener('popstate', applyURL);
  window.addEventListener('hashchange', () => { if (!VIEWS[location.hash.slice(1)]) { syncURL(); return; } applyURL(); });
  $('speed').textContent = `${st.speed}분/초`;

  sizeTL();
  setPlaying(st.playing);
  render();
  requestAnimationFrame(loop);
  window.__ops = { st, render, go };
})();
