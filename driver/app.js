// 배송 기사 앱 화면 · 조작: 오늘 · 경로 · 카세트 · 내 정보 탭, 정류장 자세히(전달 · 미배송), 순서 다시 짜기, 음성 안내, 센터에 알리기, 시연 시계.
// 데이터·일정은 driver/model.js(window.DRV), 지도는 driver/map.js(DRV.map), 공용 도우미는 ops/common.js(window.RBC).
(() => {
  'use strict';
  const DRV = window.DRV, MAP = DRV.map, RBC = window.RBC;
  const { RT, LIVE, ND, store, st, DR, upper, prepare, getOv, setOv, viewOf, backOf, endOf, curTrip, stopOf, llOf, TERM, numOf, atOf,
    PHOTOS, LOG, REPORTS, memoOf, liveAt, stopState, nextStop, tripPts, ptsOfSeq, liveOf, liveTxt, buildV, stopTitle, stopSub, naviName, naviLink, slotOf } = DRV;
  const { setHTML, ZC, esc } = RBC;
  // 일정 시각 → 화면 글자. 실시간일 때는 일정이 실제 시각 위에 놓이도록 st.off 를 더함
  const clock = (m) => (st.live ? RBC.clock((((Math.round(m + st.off + 420) % 1440) + 1440) % 1440) - 420) : RBC.clock(m));   // 자정을 넘으면 00시부터 다시
  const $ = (id) => document.getElementById(id);
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const sgn = (m) => { const v = Math.round(m); return v > 0 ? `+${v}분` : v < 0 ? `−${-v}분` : '계획대로'; };
  // 내가 직접 기록한 미배송 상자 수
  const failSum = () => Object.values(LOG.all()).reduce((a, v) => a + (v.done && v.fail ? v.fail : 0), 0);
  // 휴대폰의 실제 시각을 분으로 (07:00 = 0)
  const nowT = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 - 420; };
  const goDemo = () => { if (st.live) { st.live = false; st.t = Math.max(0, Math.min(660, st.t)); } };   // 시연 시각으로 넘어감 (하루 범위 안에서)
  // 실시간: 지금 시각을 되풀이 배송 일정 위에 놓음. 회전이 새로 시작되면 그 회전의 직접 처리 기록과 다시 짠 순서를 비움
  function applyLive() {
    const L = liveAt();
    st.t = L.t; st.off = nowT() - L.t;
    if (L.cyc !== st.cyc) {
      const first = st.cyc === '', saved = store.get(`rbLiveCyc-${st.d}`, '');
      st.cyc = L.cyc;
      if (!first || saved !== L.cyc) { store.del(`rbDriverLog-${st.d}-live`); setOv(L.trip, null); st.trip = null; st.tripCas = null; if (MAP.M) MAP.M.sig = ''; }
      store.set(`rbLiveCyc-${st.d}`, L.cyc);
    }
  }
  let toastT = 0;
  // ------------------------------------------------------------------
  // 길 안내: 휴대폰에서는 카카오내비 앱을 바로 실행해 음성 길안내를 시작 (카카오 JavaScript SDK 의 Kakao.Navi.start).
  // 데스크톱이거나 SDK 를 못 받으면 링크 그대로 카카오맵 길찾기를 엶. 카카오내비 앱이 없으면 카카오가 설치 화면으로 보냄
  // ------------------------------------------------------------------
  const CFG = window.READYBOX_CONFIG || {};
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let naviReady = false;
  // 브라우저는 누른 직후에만 다른 앱 실행을 허용하므로, SDK 는 누르기 전에(앱 시작 때) 미리 받아 둠
  function loadNavi() {
    if (!isPhone || !CFG.kakaoJsKey || document.getElementById('kakaoSdk')) return;
    const sc = document.createElement('script');
    sc.id = 'kakaoSdk'; sc.src = 'https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js';
    sc.integrity = 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj'; sc.crossOrigin = 'anonymous';
    sc.onload = () => { try { if (!window.Kakao.isInitialized()) window.Kakao.init(CFG.kakaoJsKey); naviReady = !!window.Kakao.Navi; renderAll(); } catch (_) { naviReady = false; } };
    document.head.appendChild(sc);
  }
  const naviWord = () => (naviReady ? '카카오내비' : '카카오맵');
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-navi]');
    if (!a || !naviReady) return;   // 준비가 안 됐으면 링크(카카오맵 길찾기)로
    const [tr, i] = a.dataset.navi.split('-').map(Number), s = stopOf(tr, i);
    try { window.Kakao.Navi.start({ name: naviName(tr, i), x: s.lng, y: s.lat, coordType: 'wgs84' }); e.preventDefault(); toast('카카오내비로 길 안내를 시작합니다'); } catch (_) { /* 실패하면 링크로 */ }
  });
  const toast = (msg) => { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); };

  // ------------------------------------------------------------------
  // 오늘
  // ------------------------------------------------------------------
  function renderHome(t) {
    const W = ['일', '월', '화', '수', '목', '금', '토'], now = new Date();
    $('today').textContent = `${now.getMonth() + 1}월 ${now.getDate()}일 (${W[now.getDay()]}) · 셀 ${DR.cell} · 도크 ${DR.dock}`;
    const fillPct = (tr) => pct(upper(DR.trips[tr].fill, t), DR.trips[tr].fill.length);
    const check = (tr) => `<div class="row"><button data-reorder="${tr}">출발 전 교통 확인 · 순서 다시 짜기</button></div>`;
    const back = backOf(), end = endOf();
    let cls = '', html;
    if (t < DR.ready[0]) {
      html = `<div class="k">1회전 카세트 준비 중</div><h3>READY BOX가 배송 순서대로 담고 있습니다</h3><div class="big">${fillPct(0)}<small>%</small></div><div class="prog"><i style="width:${fillPct(0)}%"></i></div><p>${clock(DR.arrive)}까지 도크 ${DR.dock}로 오세요 · 상자 ${DR.n[0]}개</p>`;
    } else if (t < DR.arrive) {
      cls = 'ready';
      html = `<div class="k">1회전 카세트 준비 완료</div><h3>도크로 오시면 바로 출발합니다</h3><div class="dock">${DR.dock}<small>도크 · ${clock(DR.arrive)} 도착</small></div>${check(0)}`;
    } else if (t < DR.dep1) {
      cls = 'ready';
      html = `<div class="k">상차 중</div><h3>카세트 5개를 차량에 장착하는 중</h3><p>${clock(DR.dep1)} 출차 · 상자 ${DR.n[0]}개 · 정류장 ${DR.m[0]}곳</p><div class="prog"><i style="width:${pct(t - DR.arrive, DR.dep1 - DR.arrive)}%"></i></div>${check(0)}`;
    } else if (t < back || (t >= DR.dep2 && t < end)) {
      const tr = curTrip(t), V = viewOf(tr), nx = nextStop(tr, t), done = V.seq.filter((i) => stopState(tr, i, t) === 'done').length, L = liveOf(tr);
      if (nx < 0) {
        html = `<div class="k">${tr + 1}회전 배송 완료</div><h3>${tr ? '오늘 배송을 모두 마쳤습니다' : '터미널로 복귀 중'}</h3><p>${tr ? '배송 끝' : '복귀'} 예정 ${clock(L.back || V.end)}${L.road ? ` (교통 반영 ${sgn(L.delay)})` : ''}${tr ? '' : ` · 2회전 ${clock(DR.dep2)} 출차`}</p>`;
      } else {
        const sl = slotOf(tr, nx), here = stopState(tr, nx, t) === 'now', eta = L.arr ? L.arr[nx] : V.arr[nx];
        html = `<div class="k">${tr + 1}회전 배송 중 · ${done}/${V.seq.length}곳</div><h3>${here ? '도착 · ' : '다음 · '}${stopTitle(tr, nx)}</h3>`
          + `<p>${here ? '지금 정류장' : `${clock(eta)} 도착 예정`} · 구역 ${sl.z + 1} 카세트 ${sl.k + 1}번째 칸 · 상자 ${stopOf(tr, nx).n}개</p>`
          + `<div class="prog"><i style="width:${pct(done, V.seq.length)}%"></i></div>`
          + `<p class="live">${L.road ? `교통 반영 ${tr ? '배송 끝' : '복귀'} ${clock(L.back)} · <b>${sgn(L.delay)}</b>` : liveTxt(L)}</p>`
          + `<div class="row"><a href="${naviLink(tr, nx)}" data-navi="${tr}-${nx}" target="_blank" rel="noopener">길 안내</a><button class="sub" data-open="${tr}-${nx}">${here ? '배송 처리' : '정류장 보기'}</button></div>`;
      }
    } else if (t < DR.ready[1]) {
      html = `<div class="k">2회전 카세트 준비 중</div><h3>복귀하셨습니다. 잠시 쉬세요</h3><div class="big">${fillPct(1)}<small>%</small></div><div class="prog"><i style="width:${fillPct(1)}%"></i></div><p>${clock(DR.ready[1])} 준비 완료 예정 · ${clock(DR.dep2)} 출차 · 상자 ${DR.n[1]}개</p>`;
    } else if (t < DR.load2) {
      cls = 'ready';
      html = `<div class="k">2회전 카세트 준비 완료</div><h3>도크로 오시면 바로 출발합니다</h3><div class="dock">${DR.dock}<small>도크 · ${clock(DR.dep2)} 출차</small></div>${check(1)}`;
    } else if (t < DR.dep2) {
      cls = 'ready';
      html = `<div class="k">2회전 상차 중</div><h3>빈 카세트를 내리고 2회전 카세트를 장착하는 중</h3><p>${clock(DR.dep2)} 출차 · 상자 ${DR.n[1]}개 · 정류장 ${DR.m[1]}곳</p>${check(1)}`;
    } else {
      const tot = DR.n[0] + DR.n[1], fl = failSum(), load = Math.round(DR.dep1 - DR.arrive + DR.dep2 - DR.load2), wait = Math.max(0, Math.round(DR.load2 - DR.back));
      html = `<div class="k">오늘 배송 끝 · ${clock(end)}</div><h3>수고하셨습니다</h3>`
        + `<div class="sum"><div><b>${tot - fl}</b><span>전달한 상자</span></div><div><b>${fl}</b><span>미배송</span></div><div><b>${DR.m[0] + DR.m[1]}</b><span>정류장</span></div></div>`
        + `<p class="cmp">터미널에서 상차 <b>${load}분</b>${wait >= 5 ? ` · 2회전 카세트 대기 ${wait}분` : ''} · 이동 ${DR.km.toFixed(1)}km<br>레일에서 직접 고르고 실었다면 터미널에서 약 <b>${Math.round(DR.termCur)}분</b>이 걸립니다.</p>`
        + (fl ? `<p class="cmp">미배송 ${fl}개는 카세트에 둔 채 반납하면 내일 물량에 다시 잡힙니다.</p>` : '');
    }
    const nc = $('nowCard');
    nc.className = `now-card ${cls}`;
    setHTML(nc, html);

    // 요약 칸
    let dlv = 0, stopsDone = 0;
    for (const tr of [0, 1]) viewOf(tr).seq.forEach((i) => { if (stopState(tr, i, t) === 'done') { dlv += stopOf(tr, i).n; stopsDone++; } });
    const tot = DR.n[0] + DR.n[1], L2 = t >= DR.dep2 - 30 ? liveOf(1) : null;
    setHTML($('tiles'), `<div class="tile"><span>오늘 물량</span><b>${tot}<small>개</small></b><em>1회전 ${DR.n[0]} · 2회전 ${DR.n[1]}</em></div>`
      + `<div class="tile"><span>배송 완료</span><b>${dlv - failSum()}<small>개 · ${pct(dlv - failSum(), tot)}%</small></b><em>정류장 ${stopsDone}/${DR.m[0] + DR.m[1]}곳${failSum() ? ` · <i class="bad">미배송 ${failSum()}개</i>` : ''}</em></div>`
      + `<div class="tile"><span>예상 종료</span><b>${clock(L2 && L2.road ? L2.back : end)}</b><em>${L2 && L2.road ? `교통 반영 ${sgn(L2.delay)}` : '2회전 배송 끝'}</em></div>`
      + `<div class="tile"><span>오늘 이동</span><b>${DR.km.toFixed(1)}<small>km</small></b><em>가장 빠른 순서로 계산</em></div>`);

    // 일정
    const steps = [
      [DR.arrive, '터미널 도착', `도크 ${DR.dock} · 카세트 5개 장착`],
      [DR.dep1, '1회전 출차', `상자 ${DR.n[0]}개 · 정류장 ${DR.m[0]}곳`],
      [back, '터미널 복귀', '빈 카세트 반납'],
      [DR.dep2, '2회전 출차', `상자 ${DR.n[1]}개 · 정류장 ${DR.m[1]}곳`],
      [end, '배송 끝', '집화 · 반품은 카세트째 반납'],
    ];
    let cur = -1; steps.forEach((s, i) => { if (t >= s[0]) cur = i; });
    setHTML($('timeline'), steps.map((s, i) => `<li class="${i < cur ? 'done' : i === cur ? 'now' : ''}"><time>${clock(s[0])}</time><div>${s[1]}<small>${s[2]}</small></div></li>`).join(''));

    // 알림
    const notes = [];
    for (const r of REPORTS.mine().slice(-3).reverse()) notes.push([r.ack ? 'ok' : 'sent', r.ack ? '✓' : '↑', `센터에 알림 · <b>${esc(r.kind)}</b> (${RBC.clock(r.t)})<br>${r.ack ? '센터에서 확인했습니다.' : '센터 확인을 기다리는 중입니다.'}`]);
    if (RT.carry && RT.carry.d === st.d) notes.push(['warn', '!', `늦게 도착한 상자 <b>2개</b>가 2회전 경로에 추가되었습니다 (${RT.carry.after}번째 정류장 앞).`]);
    for (const tr of [0, 1]) if (getOv(tr)) notes.push(['', '↻', `${tr + 1}회전 순서를 교통에 맞춰 다시 짰습니다. 경로 화면에서 원래 순서로 되돌릴 수 있습니다.`]);
    if (t < DR.dep1) notes.push(['', 'i', `오늘은 <b>도크 ${DR.dock}</b>에서 상차합니다. 레일에서 상자를 고를 필요가 없습니다.`]);
    notes.push(['', 'i', '카세트는 <b>구역 1(문 쪽)</b>부터 배송 순서대로 담겨 있습니다. 도착하면 표시등이 켜진 칸을 꺼내세요.']);
    notes.push(['ok', '✓', `오늘 상차에 드는 시간은 약 <b>${Math.round(DR.dep1 - DR.arrive + DR.dep2 - DR.load2)}분</b>입니다.`]);
    setHTML($('notes'), notes.map(([c, i, txt]) => `<li class="${c}" data-i="${i}">${txt}</li>`).join(''));
  }

  // ------------------------------------------------------------------
  // 경로: 지도 + 교통 + 정류장 목록
  // ------------------------------------------------------------------
  const tripShown = () => (st.trip == null ? curTrip(st.t) : st.trip);
  function renderRoute(t) {
    const tr = tripShown(), R = DR.trips[tr].R, V = viewOf(tr), L = liveOf(tr), ov = !!getOv(tr);
    document.querySelectorAll('#tripSeg button').forEach((b) => b.classList.toggle('on', +b.dataset.tr === tr));
    $('trafBtn').classList.toggle('on', st.traffic);
    const nx = nextStop(tr, t);
    if (nx >= 0) {
      const sl = slotOf(tr, nx), s = stopOf(tr, nx), here = stopState(tr, nx, t) === 'now', eta = L.arr ? L.arr[nx] : V.arr[nx];
      const late = L.arr ? eta - DR.trips[tr].V0.arr[nx] : 0;
      setHTML($('nextBox'), `<div class="k">${here ? '지금 정류장' : t < V.start ? `${tr + 1}회전 첫 정류장` : '다음 정류장'} · ${numOf(tr, nx)}번</div><h3>${stopTitle(tr, nx)}</h3>`
        + `<p>${clock(eta)} 도착 예정${L.arr && !here ? ` <b class="${late > 2 ? 'late' : 'ontime'}">${sgn(late)}</b>` : ''} · <span class="tag" style="--c:${ZC[sl.z]}">구역 ${sl.z + 1}</span> ${sl.k + 1}번째 칸 · 상자 ${s.n}개</p>`
        + `<div class="row"><a class="btn-kakao" href="${naviLink(tr, nx)}" data-navi="${tr}-${nx}" target="_blank" rel="noopener">${naviWord()} 길안내</a><button class="btn-blue" data-open="${tr}-${nx}">${here ? '배송 처리' : '자세히'}</button></div>`);
    } else {
      setHTML($('nextBox'), `<div class="k">${tr + 1}회전</div><h3>모든 정류장 배송 완료</h3><p>${tr ? '오늘 배송을 마쳤습니다' : `터미널 복귀 ${clock(L.back || V.end)} 예정`}</p>`);
    }
    // 교통 줄: 기준 · 복귀 예정 · 순서 다시 짜기
    const atv = atOf(V, t), canRe = atv.kind !== 'after' && !(atv.kind === 'drive' && atv.n >= V.seq.length) && V.seq.filter((i) => stopState(tr, i, t) === 'todo').length >= 2;
    setHTML($('liveBox'), `<div><b>${L.road ? `${tr ? '배송 끝' : '복귀'} ${clock(L.back)} <em class="${L.delay > 2 ? 'late' : 'ontime'}">${sgn(L.delay)}</em>` : '교통 반영'}</b><span>${liveTxt(L)}${ov ? ' · 다시 짠 순서' : ''}</span></div>`
      + `<div class="lb">${ov ? `<button data-undo="${tr}">원래 순서</button>` : ''}${canRe ? `<button class="pri" data-reorder="${tr}">순서 다시 짜기</button>` : ''}</div>`);
    $('listTitle').textContent = `${tr + 1}회전 정류장 ${V.seq.length}곳`;
    $('listSub').textContent = `${clock(V.start)} 출발 · ${R.len.toFixed(1)}km · 상자 ${R.n}개`;
    setHTML($('stops'), V.seq.map((i, n) => {
      const s = stopOf(tr, i), ss = stopState(tr, i, t), rec = LOG.all()[`${tr}-${i}`];
      const eta = L.arr && L.arr[i] != null ? L.arr[i] : V.arr[i], late = L.arr && ss === 'todo' ? eta - DR.trips[tr].V0.arr[i] : 0;
      const chip = ss === 'done' ? (rec && rec.done && rec.fail ? `<span class="chip bad">미배송 ${rec.fail}개 · ${rec.why}</span>` : `<span class="chip">${rec && rec.reason ? rec.reason : '완료'}</span>`) : ss === 'now' ? '<span class="chip away">배송 중</span>' : memoOf(tr, i) ? '<span class="chip away">요청 있음</span>' : '';
      return `<li class="${ss}" data-open="${tr}-${i}" style="--c:${ZC[s.zone]}"><span class="no">${n + 1}</span><div class="t"><b>${stopTitle(tr, i)}</b><span>구역 ${s.zone + 1} · 상자 ${s.n}개 ${chip}</span></div><div class="r"><b>${clock(eta)}</b>${ss === 'done' ? '완료' : late > 2 ? `<em class="late">${sgn(late)}</em>` : '도착 예정'}</div></li>`;
    }).join(''));
    const T = LIVE.TRAFFIC;
    setHTML($('mapLeg'), st.traffic && L.road ? [4, 3, 2, 1].map((k) => `<span style="--c:${T[k][0]}">${T[k][1]}</span>`).join('') : ZC.map((c, z) => `<span style="--c:${c}">구역 ${z + 1}</span>`).join(''));
    MAP.draw(tr, t, L);
  }

  // ------------------------------------------------------------------
  // 순서 다시 짜기 (남은 정류장, 지금 교통 기준, 카세트 구역 순서 지킴)
  // ------------------------------------------------------------------
  let RE = null;   // { tr, state: 'wait'|'ok'|'err', res, anchorN, msg }
  async function startReorder(tr) {
    const V = viewOf(tr), t = st.t, at = atOf(V, t);
    // 고정점: 출발 전이면 터미널, 정류장에 있으면 그 정류장, 가는 중이면 지금 향하는 정류장 (그 뒤만 바꿈)
    const anchorN = at.kind === 'before' ? -1 : at.kind === 'stop' ? at.n : at.kind === 'drive' && at.n < V.seq.length ? at.n : null;
    if (anchorN === null) { toast('이 회전은 남은 정류장이 없습니다'); return; }
    const rest = V.seq.slice(anchorN + 1).filter((i) => stopState(tr, i, t) === 'todo');
    if (rest.length < 2) { toast('남은 정류장이 2곳 이상일 때 다시 짤 수 있습니다'); return; }
    st.open = null;
    RE = { tr, state: 'wait', anchorN, rest };
    $('dim').hidden = false; $('detail').hidden = false; renderReorder();
    try {
      const start = anchorN < 0 ? llOf(TERM) : llOf(stopOf(tr, V.seq[anchorN]));
      const res = await LIVE.reorder(start, rest.map((i) => ({ id: i, ll: llOf(stopOf(tr, i)), zone: stopOf(tr, i).zone })), llOf(TERM));
      if (!RE || RE.tr !== tr) return;
      RE.res = res;
      if (res.changed) {
        // 시간표는 지금 교통이라, 화면이 쓰는 교통 기준(예측 또는 지금)으로 두 순서의 끝나는 시각을 다시 재 봄
        RE.state = 'check'; renderReorder();
        const Vn = buildV(tr, anchorN, res);
        try {
          const [a, b] = await Promise.all([LIVE.tripAsync(tripPts(tr), st.basis, V.start), LIVE.tripAsync(ptsOfSeq(tr, Vn.seq), st.basis, V.start)]);
          const ea = LIVE.eta(V, a.sections.map((s) => s.duration), st.t, atOf(V, st.t)), eb = LIVE.eta(Vn, b.sections.map((s) => s.duration), st.t, atOf(Vn, st.t));
          RE.cmp = { cur: ea.back, nw: eb.back, label: a.label };
        } catch (_) { RE.cmp = null; }
      }
      if (!RE || RE.tr !== tr) return;
      RE.state = 'ok';
    } catch (e) {
      if (!RE) return;
      RE.state = 'err'; RE.msg = e.message;
    }
    renderReorder();
  }
  function renderReorder() {
    if (!RE) return;
    const { tr } = RE, V = viewOf(tr);
    let body;
    if (RE.state === 'wait') body = '<p class="re-wait">지금 교통으로 남은 정류장 사이 시간을 받는 중…</p>';
    else if (RE.state === 'check') body = '<p class="re-wait">새 순서를 교통 정보로 다시 확인하는 중…</p>';
    else if (RE.state === 'err') body = `<p class="re-wait">교통 정보를 받지 못했습니다 (${RE.msg}). 잠시 뒤 다시 시도해 주세요.</p>`;
    else {
      const r = RE.res, gain = (r.oldSec - r.newSec) / 60, moved = r.order.filter((id, k) => id !== RE.rest[k]).length;
      const c = RE.cmp, worse = c && c.nw > c.cur + 0.5;
      body = `<div class="re-cmp"><div><span>지금 순서</span><b>${Math.round(r.oldSec / 60)}분</b></div><div class="arr">→</div><div class="best"><span>새 순서</span><b>${Math.round(r.newSec / 60)}분</b></div></div>`
        + `<p class="re-sum">${moved ? `지금 교통으로는 ${moved}곳의 순서가 바뀌고 남은 이동이 <b>${gain.toFixed(1)}분</b> 줄어듭니다.` : '지금 순서가 이미 가장 빠릅니다.'} 카세트 구역 순서(문 쪽부터)는 그대로 지킵니다.</p>`
        + (c ? `<div class="re-chk ${worse ? 'bad' : 'good'}"><span>${c.label} 기준 ${tr ? '배송 끝' : '복귀'}</span><b>${clock(c.cur)} → ${clock(c.nw)}</b><em>${worse ? `새 순서가 ${Math.round(c.nw - c.cur)}분 늦습니다. 그대로 두기를 권합니다.` : c.nw < c.cur - 0.5 ? `${Math.round(c.cur - c.nw)}분 빨라집니다.` : '거의 같습니다.'}</em></div>` : '')
        + `<ol class="re-list">${r.order.map((id, k) => { const s = stopOf(tr, id); return `<li class="${id !== RE.rest[k] ? 'mv' : ''}"><span class="no" style="--c:${ZC[s.zone]}">${RE.anchorN + 2 + k}</span><b>${stopTitle(tr, id)}</b><em>구역 ${s.zone + 1} · 원래 ${numOf(tr, id)}번</em></li>`; }).join('')}</ol>`
        + `<div class="d-act">${moved && worse ? '<button class="btn-blue" data-re="close">그대로 두기</button><button class="btn-line" data-re="apply">그래도 바꾸기</button>' : moved ? '<button class="btn-blue" data-re="apply">이 순서로 바꾸기</button><button class="btn-line" data-re="close">그대로 두기</button>' : '<button class="btn-line" data-re="close">닫기</button>'}</div>`;
    }
    setHTML($('detail'), `<div class="grab" data-re="close"></div><button class="x" data-re="close" aria-label="닫기">✕</button><div class="d-top"><div class="no" style="--c:var(--blue)">↻</div><div><h3>${tr + 1}회전 순서 다시 짜기</h3><p>지금 교통 기준 · 남은 정류장 ${RE.rest.length}곳${RE.anchorN >= 0 ? ` · ${RE.anchorN + 1}번까지는 그대로` : ''}</p></div></div>${body}`
      + '<p class="re-note">카카오 다중 목적지 길찾기로 정류장 사이 시간을 받아 가장 빠른 순서를 계산합니다. 하루 무료 사용량이 있어 누를 때만 받습니다.</p>');
  }
  function applyReorder() {
    const { tr, anchorN, res } = RE;
    setOv(tr, buildV(tr, anchorN, res));
    RE = null; closeStop(); MAP.M.sig = ''; renderAll();
    toast(`${tr + 1}회전 순서를 바꿨습니다 · 남은 이동 ${Math.round(res.newSec / 60)}분`);
  }

  // ------------------------------------------------------------------
  // 카세트
  // ------------------------------------------------------------------
  function renderCas(t) {
    const tr = st.tripCas == null ? curTrip(t) : st.tripCas, T_ = DR.trips[tr], R = T_.R, V = viewOf(tr);
    document.querySelectorAll('#casSeg button').forEach((b) => b.classList.toggle('on', +b.dataset.tr === tr));
    $('casSub').textContent = `상자 ${R.n}개 · 정류장 ${R.order.length}곳`;
    const nx = nextStop(tr, t), at = atOf(V, t), delivering = curTrip(t) === tr && (at.kind === 'drive' || at.kind === 'stop');
    let light;
    if (t < (tr ? DR.ready[1] : DR.ready[0])) {
      const p = pct(upper(T_.fill, t), T_.fill.length);
      light = `<div class="k">${tr + 1}회전 카세트 준비 중 · ${p}%</div><h3>로봇이 배송 순서대로 담고 있습니다</h3><p>${clock(tr ? DR.ready[1] : DR.ready[0])} 준비 완료 예정</p>`;
    } else if (nx < 0) {
      light = `<div class="k">${tr + 1}회전</div><h3>모든 칸을 비웠습니다</h3><p>${tr ? '오늘 배송 끝' : '복귀하면 빈 카세트를 반납하세요'}</p>`;
    } else {
      const sl = slotOf(tr, nx), here = stopState(tr, nx, t) === 'now';
      light = `<div class="k">${here ? '표시등 · 이번 집' : delivering ? '다음 집' : '첫 정류장'} · ${numOf(tr, nx)}번 정류장</div><h3>구역 ${sl.z + 1} 카세트 · ${sl.k + 1}번째 칸 · 상자 ${stopOf(tr, nx).n}개</h3><p>${stopTitle(tr, nx)}</p>`;
    }
    setHTML($('light'), light);
    setHTML($('cassettes'), T_.zoneSlots.map((slots, z) => {
      const n = slots.reduce((a, i) => a + stopOf(tr, i).n, 0);
      return `<div class="cas" style="--c:${ZC[z]}"><div class="cas-h"><b>구역 ${z + 1}</b><span>정류장 ${slots.length}곳 · 상자 ${n}개</span></div><div class="slots">${slots.map((i) => {
        const ss = stopState(tr, i, t), lit = i === nx && t >= (tr ? DR.ready[1] : DR.ready[0]);
        return `<button class="slot ${ss === 'done' ? 'done' : ''} ${lit ? 'lit' : ''}" data-open="${tr}-${i}">${numOf(tr, i)}<small>${stopOf(tr, i).n}개</small></button>`;
      }).join('') || '<span style="font-size:12px;color:var(--muted)">빈 카세트</span>'}</div></div>`;
    }).join(''));
  }

  // ------------------------------------------------------------------
  // 내 정보
  // ------------------------------------------------------------------
  function renderMe(t) {
    $('avatar').textContent = st.d + 1;
    $('meName').textContent = `기사 ${st.d + 1}`;
    $('meSub').textContent = `레디박스 1센터 · 셀 ${DR.cell} · 도크 ${DR.dock}`;
    const load = DR.dep1 - DR.arrive + DR.dep2 - DR.load2;
    setHTML($('work'), `<dt>터미널 도착</dt><dd>${clock(DR.arrive)}</dd><dt>1회전 출차</dt><dd>${clock(DR.dep1)}</dd><dt>2회전 출차</dt><dd>${clock(DR.dep2)}</dd><dt>배송 끝 예정</dt><dd>${clock(endOf())}</dd>`
      + `<dt>상차에 쓴 시간</dt><dd>${Math.round(load)}분<small>직접 고르고 실으면 약 ${Math.round(DR.termCur)}분</small></dd><dt>미배송</dt><dd>${failSum()}개</dd><dt>오늘 정류장 · 상자</dt><dd>${DR.m[0] + DR.m[1]}곳 · ${DR.n[0] + DR.n[1]}개</dd><dt>오늘 이동 거리</dt><dd>${DR.km.toFixed(1)}km</dd>`);
    const Lg = Object.entries(LOG.all()).sort((a, b) => b[1].at - a[1].at);
    setHTML($('log'), Lg.length ? Lg.map(([k, v]) => { const [tr, i] = k.split('-').map(Number); return `<li><div>${tr + 1}회전 ${numOf(tr, i)}번 · ${v.done ? (v.fail ? `미배송 ${v.fail}개 · ${v.why}` : v.reason || '배송 완료') : v.reason || '메모'}${v.photo ? ' · 사진' : ''}</div><span>${clock(v.at)}</span></li>`; }).join('') : '<li class="empty">아직 직접 처리한 기록이 없습니다</li>');
    $('demoT').textContent = clock(t);
    if (document.activeElement !== $('demoR')) $('demoR').value = Math.round(Math.max(0, Math.min(660, t)));
    $('liveNote').textContent = st.live ? '휴대폰의 실제 시각으로 움직입니다. 시연을 위해 지금 배송 중이라고 가정합니다. 아래에서 시각을 옮기면 시연 시각으로 바뀝니다.' : '시연 시각으로 보는 중입니다. 실시간을 누르면 실제 시각으로 돌아갑니다.';
    document.querySelectorAll('#speedSeg button').forEach((b) => b.classList.toggle('on', st.live ? !!b.dataset.live : !b.dataset.live && +b.dataset.s / 60 === st.speed));
    document.querySelectorAll('#basisSeg button').forEach((b) => b.classList.toggle('on', b.dataset.b === st.basis));
    $('basisNote').textContent = st.basis === 'sim' ? '회전 출차 시각과 같은 시각의 카카오 교통 예측을 씁니다.' : st.live ? '지금 실제 도로 상황으로 도착 예정을 계산합니다.' : '지금 실제 도로 상황을 씁니다. 시연 시각으로 보는 동안에는 시간대가 다를 수 있습니다.';
  }

  // ------------------------------------------------------------------
  // 정류장 자세히
  // ------------------------------------------------------------------
  const WAYS = ['고객 전달', '문 앞', '경비실', '무인함'], WHYS = ['부재', '주소 불명', '수취 거부', '상자 파손'];
  let FAIL = null;   // 미배송 입력 중: { n 못 전한 상자 수, why 사유 }
  function openStop(tr, i) { RE = null; RP = null; FAIL = null; st.open = [tr, i]; $('dim').hidden = false; $('detail').hidden = false; renderDetail(); }
  function closeStop() { st.open = null; RE = null; RP = null; FAIL = null; $('dim').hidden = true; $('detail').hidden = true; }
  function renderDetail() {
    if (!st.open) return;
    const [tr, i] = st.open, s = stopOf(tr, i), sl = slotOf(tr, i), V = viewOf(tr), L = liveOf(tr);
    const ss = stopState(tr, i, st.t), rec = LOG.all()[`${tr}-${i}`] || {}, eta = L.arr && L.arr[i] != null ? L.arr[i] : V.arr[i], memo = memoOf(tr, i);
    let act;
    if (rec.done) {
      act = `<div class="d-done ${rec.fail ? 'bad' : ''}"><span>${rec.fail ? `미배송 ${rec.fail}개 · ${rec.why}` : `✓ ${rec.reason || '배송 완료'}`}${rec.at != null ? ` · ${clock(rec.at)}` : ''}</span><button data-act="undo">되돌리기</button></div>`;
    } else if (ss === 'done') {
      act = '<div class="d-done"><span>✓ 배송 완료</span></div>';
    } else if (FAIL) {
      act = `<div class="d-fail"><h4>전달하지 못한 이유</h4><div class="reasons">${WHYS.map((w) => `<button data-why="${w}" class="${FAIL.why === w ? 'on' : ''}">${w}</button>`).join('')}</div>`
        + (s.n > 1 ? `<div class="stepper"><span>못 전한 상자</span><div><button data-act="fminus" aria-label="줄이기">−</button><b>${FAIL.n} / ${s.n}</b><button data-act="fplus" aria-label="늘리기">+</button></div></div>` : '')
        + `<button class="btn-red" data-act="failok">미배송 ${FAIL.n}개로 기록</button><button class="btn-line" data-act="failno">취소</button></div>`;
    } else {
      act = '<button class="btn-blue" data-act="done">배송 완료</button><button class="btn-line" data-act="fail">전달하지 못함</button>';
    }
    setHTML($('detail'), `<div class="grab" data-act="close"></div><button class="x" data-act="close" aria-label="닫기">✕</button><div class="d-top"><div class="no" style="--c:${ZC[sl.z]}">${numOf(tr, i)}</div><div><h3>${stopTitle(tr, i)}</h3><p>${stopSub(tr, i)}</p></div></div>`
      + `<div class="d-grid"><div><span>${L.arr ? '교통 반영 도착' : '도착 예정'}</span><b>${clock(eta)}</b></div><div><span>상자</span><b>${s.n}개</b></div><div><span>카세트 칸</span><b style="color:${ZC[sl.z]}">${sl.z + 1}-${sl.k + 1}</b></div></div>`
      + (memo ? `<div class="d-memo"><span>고객 요청</span>${memo}</div>` : '')
      + `<div class="d-act"><a class="btn-kakao" href="${naviLink(tr, i)}" data-navi="${tr}-${i}" target="_blank" rel="noopener">${naviWord()}${naviReady ? '로' : '으로'} 길안내</a>${act}`
      + `<div class="d-two"><button class="btn-line" data-act="photo">사진 남기기</button><button class="btn-line" data-act="map">지도에서 보기</button></div></div>`
      + (rec.fail || FAIL ? '' : `<div class="d-sub">전달 방법</div><div class="reasons">${WAYS.map((r) => `<button data-reason="${r}" class="${rec.reason === r ? 'on' : ''}">${r}</button>`).join('')}</div>`)
      + (PHOTOS[`${tr}-${i}`] ? `<img class="d-photo" src="${PHOTOS[`${tr}-${i}`]}" alt="배송 사진">` : '')
      + `<p style="font-size:12px;color:var(--muted);margin:14px 2px 0">구역 ${sl.z + 1} 카세트의 ${sl.k + 1}번째 칸에 이 집 상자 ${s.n}개가 있습니다. 처리 기록은 이 휴대폰에만 남습니다.</p>`);
  }

  // ------------------------------------------------------------------
  // 센터에 알리기: 문제 종류를 고르고 한 줄 적어 보냄 (같은 기기의 운영 관리 '이슈 관리'에 뜸)
  // ------------------------------------------------------------------
  const RP_KINDS = ['차량 고장 · 사고', '상자 파손', '표시등 · 칸이 다름', '주소 · 출입 문제', '기타'];
  let RP = null;   // { kind }
  function openReport() {
    st.open = null; RE = null; FAIL = null; RP = { kind: RP_KINDS[0] };
    const tr = curTrip(st.t), nx = DR.trips ? nextStop(tr, st.t) : -1, onRoad = (st.t >= DR.dep1 && st.t < backOf()) || (st.t >= DR.dep2 && st.t < endOf());
    RP.where = onRoad && nx >= 0 ? `${tr + 1}회전 ${numOf(tr, nx)}번 정류장 부근` : '터미널';
    $('dim').hidden = false; $('detail').hidden = false;
    $('detail').__h = null;
    $('detail').innerHTML = `<div class="grab" data-rp="close"></div><button class="x" data-rp="close" aria-label="닫기">✕</button><div class="d-top"><div class="no" style="--c:var(--red)">!</div><div><h3>센터에 알리기</h3><p>기사 ${st.d + 1} · ${clock(st.t)} · ${RP.where}</p></div></div>`
      + `<div class="d-sub">무슨 일인가요?</div><div class="reasons big" id="rpKinds">${RP_KINDS.map((k, n) => `<button data-rpk="${n}" class="${n ? '' : 'on'}">${k}</button>`).join('')}</div>`
      + '<textarea class="rp-text" id="rpText" maxlength="120" placeholder="한 줄로 적어 주세요 (안 적어도 됩니다)"></textarea>'
      + '<div class="d-act"><button class="btn-blue" data-rp="send">센터에 보내기</button><button class="btn-line" data-rp="close">취소</button></div>'
      + '<p class="re-note">급한 사고는 먼저 119 · 112에 연락하세요. 시연 화면이라 같은 기기에서 연 운영 관리 화면에만 전달됩니다.</p>';
  }
  $('detail').addEventListener('click', (e) => {
    if (RP) {
      const k = e.target.closest('[data-rpk]'), a = e.target.closest('[data-rp]');
      if (k) { RP.kind = RP_KINDS[+k.dataset.rpk]; document.querySelectorAll('#rpKinds button').forEach((x) => x.classList.toggle('on', x === k)); return; }
      if (a && a.dataset.rp === 'send') {
        REPORTS.add({ id: Date.now(), d: st.d, t: st.live ? nowT() : st.t, kind: RP.kind, text: $('rpText').value.trim().slice(0, 120), where: RP.where, ack: false });
        closeStop(); renderAll(); toast('센터에 알렸습니다');
      } else if (a) closeStop();
      return;
    }
    const re = e.target.closest('[data-re]');
    if (re) { if (re.dataset.re === 'apply' && RE && RE.state === 'ok') applyReorder(); else closeStop(); return; }
    if (!st.open) return;
    const [tr, i] = st.open, key = `${tr}-${i}`, s = stopOf(tr, i);
    const act = e.target.closest('[data-act]'), rs = e.target.closest('[data-reason]'), why = e.target.closest('[data-why]');
    if (why && FAIL) { FAIL.why = why.dataset.why; renderDetail(); return; }
    if (rs) { LOG.put(key, { reason: rs.dataset.reason, at: st.t }); renderDetail(); return; }
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'close') { closeStop(); return; }
    if (a === 'done') { const rec = LOG.all()[key] || {}; LOG.put(key, { done: true, fail: 0, why: null, at: st.t, reason: rec.reason || '배송 완료' }); toast(`${numOf(tr, i)}번 정류장 배송 완료`); renderAll(); renderDetail(); }
    if (a === 'fail') { FAIL = { n: s.n, why: WHYS[0] }; renderDetail(); }
    if (a === 'fminus' && FAIL) { FAIL.n = Math.max(1, FAIL.n - 1); renderDetail(); }
    if (a === 'fplus' && FAIL) { FAIL.n = Math.min(s.n, FAIL.n + 1); renderDetail(); }
    if (a === 'failno') { FAIL = null; renderDetail(); }
    if (a === 'failok' && FAIL) { LOG.put(key, { done: true, fail: FAIL.n, why: FAIL.why, at: st.t, reason: null }); toast(`미배송 ${FAIL.n}개 · ${FAIL.why} 기록`); FAIL = null; renderAll(); renderDetail(); }
    if (a === 'undo') { LOG.put(key, { done: false, fail: 0, why: null }); toast('기록을 되돌렸습니다'); renderAll(); renderDetail(); }
    if (a === 'photo') $('photo').click();
    if (a === 'map') { closeStop(); st.trip = tr; go('route'); MAP.focus(stopOf(tr, i)); }
  });
  $('photo').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f || !st.open) return;
    const [tr, i] = st.open;
    PHOTOS[`${tr}-${i}`] = URL.createObjectURL(f);   // 어디에도 보내지 않고 이 화면에만 보여 줌
    LOG.put(`${tr}-${i}`, { photo: true, at: st.t });
    renderDetail(); toast('사진을 남겼습니다'); e.target.value = '';
  });
  $('dim').addEventListener('click', closeStop);

  // ------------------------------------------------------------------
  // 음성 안내: 운전 중 화면을 보지 않아도 되게 단계가 바뀔 때 읽어 줌 (카세트 준비 · 정류장 도착 · 칸 · 고객 요청)
  // ------------------------------------------------------------------
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  function say(text) {
    if (!st.voice || !canSpeak) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 1.05; speechSynthesis.speak(u); } catch (_) { /* 읽기 실패는 무시 */ }
  }
  const ORD = ['첫', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
  let vKey = null;   // 지난번에 읽은 단계
  function voiceTick(t) {
    let key, text = '';
    const onRoad = (t >= DR.dep1 && t < backOf()) || (t >= DR.dep2 && t < endOf());
    if (t < DR.ready[0]) key = 'prep0';
    else if (t < DR.dep1) { key = 'ready0'; text = `1회전 카세트가 준비됐습니다. 도크 ${DR.dock}로 오세요.`; }
    else if (onRoad) {
      const tr = curTrip(t), nx = nextStop(tr, t);
      if (nx < 0) { key = `back${tr}`; text = tr ? '오늘 배송을 모두 마쳤습니다. 수고하셨습니다.' : '1회전 배송을 마쳤습니다. 터미널로 복귀하세요.'; }
      else {
        const here = stopState(tr, nx, t) === 'now', sl = slotOf(tr, nx), memo = memoOf(tr, nx);
        key = `${tr}-${nx}-${here ? 1 : 0}`;
        text = here ? `${numOf(tr, nx)}번 정류장 도착. 구역 ${sl.z + 1} 카세트 ${ORD[sl.k] || sl.k + 1} 번째 칸, 상자 ${stopOf(tr, nx).n}개.${memo ? ` 고객 요청. ${memo}.` : ''}` : `다음은 ${numOf(tr, nx)}번 정류장, ${stopTitle(tr, nx)}.`;
      }
    } else if (t < DR.ready[1]) key = 'prep1';
    else if (t < DR.dep2) { key = 'ready1'; text = `2회전 카세트가 준비됐습니다. 도크 ${DR.dock}로 오세요.`; }
    else key = 'end';
    if (key !== vKey) { const first = vKey === null; vKey = key; if (!first && text) say(text); }
  }
  function setVoice(on) {
    st.voice = on; store.set('rbVoice', on);
    $('voiceBtn').classList.toggle('on', on); $('voiceBtn').setAttribute('aria-pressed', on);
  }
  $('voiceBtn').addEventListener('click', () => {
    if (!canSpeak) { toast('이 브라우저는 음성 안내를 지원하지 않습니다'); return; }
    setVoice(!st.voice);
    if (st.voice) { say('음성 안내를 켰습니다. 정류장에 도착하면 카세트 칸을 알려 드립니다.'); toast('음성 안내 켬 · 정류장 도착 · 카세트 칸을 읽어 줍니다'); }
    else { try { speechSynthesis.cancel(); } catch (_) { /* 무시 */ } toast('음성 안내 끔'); }
  });
  $('reportBtn').addEventListener('click', openReport);
  addEventListener('storage', (e) => { if (e.key === 'rbReports') renderAll(); });   // 운영 관리가 확인 표시를 남기면 바로 반영

  // ------------------------------------------------------------------
  // 화면 전환 · 그리기
  // ------------------------------------------------------------------
  function go(v) {
    st.view = v;
    document.querySelectorAll('.view').forEach((x) => x.classList.toggle('on', x.id === `v-${v}`));
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    if (v === 'route') { MAP.M.fitFor = ''; MAP.M.sig = ''; }
    renderAll();
  }
  function renderAll() {
    if (!DR.trips) return;
    const t = st.t;
    $('clock').textContent = RBC.clock(st.live ? Math.floor(nowT()) : t);   // 실시간은 휴대폰 시계와 같은 분으로
    $('clockDot').classList.toggle('off', !st.live && st.speed === 0);
    $('clockBtn').classList.toggle('sim', !st.live);   // 'demo' 는 설정 칸 모양에 쓰는 이름이라 따로
    if (st.view === 'home') renderHome(t);
    if (st.view === 'route') renderRoute(t);
    if (st.view === 'cas') renderCas(t);
    if (st.view === 'me') renderMe(t);
    if (st.open) renderDetail();
    if (RE) renderReorder();
    voiceTick(t);
  }
  let soon = 0;
  function renderSoon() { if (!soon) soon = requestAnimationFrame(() => { soon = 0; renderAll(); }); }
  DRV.hooks.change = renderSoon;
  DRV.hooks.openStop = (tr, i) => openStop(tr, i);

  document.addEventListener('click', (e) => {
    const r = e.target.closest('[data-reorder]');
    if (r) { const tr = +r.dataset.reorder; if (st.view !== 'route') { st.trip = tr; go('route'); } startReorder(tr); return; }
    const u = e.target.closest('[data-undo]');
    if (u) { setOv(+u.dataset.undo, null); MAP.M.sig = ''; renderAll(); toast('원래 순서로 되돌렸습니다'); return; }
    const o = e.target.closest('[data-open]');
    if (o && !e.target.closest('a')) { const [tr, i] = o.dataset.open.split('-').map(Number); openStop(tr, i); }
  });
  $('tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (b) go(b.dataset.v); });
  $('tripSeg').addEventListener('click', (e) => { const b = e.target.closest('button[data-tr]'); if (b) { st.trip = +b.dataset.tr; MAP.M.fitFor = ''; renderAll(); } });
  $('casSeg').addEventListener('click', (e) => { const b = e.target.closest('button[data-tr]'); if (b) { st.tripCas = +b.dataset.tr; renderAll(); } });
  $('trafBtn').addEventListener('click', () => { st.traffic = !st.traffic; store.set('rbTrafficOn', st.traffic); renderAll(); toast(st.traffic ? '지도에 교통 상태 색을 표시합니다' : '지도를 구역 색으로 표시합니다'); });
  $('locBtn').addEventListener('click', () => {
    const tr = tripShown(), v = MAP.vanLL(tr, liveOf(tr));
    if (!(v && MAP.focus(v))) { MAP.M.fitFor = ''; renderAll(); toast(v ? '내 차 위치' : '지금은 터미널에 있습니다'); }
  });
  $('clockBtn').addEventListener('click', () => go('me'));

  // 경로 목록 판: 손잡이를 끌거나 눌러 지도 크게 · 보통 · 목록 크게. 목록 맨 위에서 아래로 끌어도 지도가 커짐
  (() => {
    const view = $('v-route'), wrap = view.querySelector('.map-wrap'), sheet = view.querySelector('.sheet'), grab = $('sheetGrab');
    const sideBySide = matchMedia('(orientation: landscape) and (max-height: 520px)');   // 가로 모드는 지도·목록이 옆으로 놓여 끌 필요 없음
    let mode = 'mid', relayT = 0;
    // 상태별 지도 높이: 지도 크게 = 목록 판에 '지금 정류장' 이름까지만 보임, 목록 크게 = 지도는 위쪽 띠만
    const sizes = () => {
      const h = view.clientHeight, nb = $('nextBox');
      const hd = nb && nb.querySelector('h3'), cut = hd ? hd.offsetTop + hd.offsetHeight + 12 : 110;   // 판 위쪽부터 '지금 정류장' 제목 아래까지 (.sheet 기준 위치)
      const peek = Math.min(h * 0.5, cut + $('tabs').offsetHeight);
      return { small: 112, mid: Math.min(520, Math.max(210, h * 0.46)), big: Math.max(220, h - peek + 16) };
    };
    const relayout = () => { clearTimeout(relayT); relayT = setTimeout(MAP.relayout, 280); };
    const apply = (m) => {
      mode = m;
      if (m === 'mid' || sideBySide.matches) view.style.removeProperty('--map-h'); else view.style.setProperty('--map-h', `${sizes()[m]}px`);
      grab.setAttribute('aria-label', m === 'big' ? '목록 판 올리기' : '목록 판 내려 지도 크게 보기');
      relayout();
    };
    const toggle = () => apply(mode === 'mid' ? 'big' : 'mid');
    let d = null;   // 끄는 중: { y0, h0, from, on, last, v }
    const start = (y, fromGrab) => { if (sideBySide.matches) return; d = { y0: y, h0: wrap.offsetHeight, from: fromGrab, on: false, last: y, t: performance.now(), v: 0 }; };
    const move = (y, e) => {
      if (!d) return;
      const dy = y - d.y0;
      if (!d.on) {
        if (d.from ? Math.abs(dy) > 4 : (dy > 8 && sheet.scrollTop <= 0) || (dy < -8 && mode === 'big')) { d.on = true; view.classList.add('dragging'); }
        else if (!d.from && Math.abs(dy) > 8) { d = null; return; }   // 목록 스크롤로 판단
        else return;
      }
      if (e.cancelable) e.preventDefault();
      const s = sizes(), now = performance.now();
      d.v = (y - d.last) / Math.max(1, now - d.t); d.last = y; d.t = now;
      view.style.setProperty('--map-h', `${Math.max(s.small - 30, Math.min(s.big + 40, d.h0 + dy))}px`);
      MAP.relayout();
    };
    const end = () => {
      if (!d) return;
      const was = d; d = null;
      view.classList.remove('dragging');
      if (!was.on) { if (was.from) toggle(); return; }
      // 손을 뗀 뒤 조금 더 미끄러진 자리에서 가장 가까운 상태로
      const s = sizes(), aim = wrap.offsetHeight + was.v * 160;
      apply(['small', 'mid', 'big'].reduce((a, b) => (Math.abs(s[b] - aim) < Math.abs(s[a] - aim) ? b : a)));
    };
    grab.addEventListener('touchstart', (e) => start(e.touches[0].clientY, true), { passive: true });
    sheet.addEventListener('touchstart', (e) => { if (e.target !== grab) start(e.touches[0].clientY, false); }, { passive: true });   // 버튼 위에서 시작해도 끌면 눌림은 취소됨
    sheet.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false });
    sheet.addEventListener('touchend', end); sheet.addEventListener('touchcancel', end);
    // 마우스(데스크톱 틀): 손잡이만
    grab.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') return; grab.setPointerCapture(e.pointerId); start(e.clientY, true); });
    grab.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') move(e.clientY, e); });
    grab.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') end(); });
    grab.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    addEventListener('resize', () => { if (mode !== 'mid') apply(mode); else relayout(); });
    sideBySide.addEventListener('change', () => apply(sideBySide.matches ? 'mid' : mode));
  })();
  $('demoR').addEventListener('input', (e) => { goDemo(); st.t = +e.target.value; renderAll(); });
  $('speedSeg').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.live) { st.live = true; st.cyc = ''; applyLive(); st.trip = null; st.tripCas = null; toast('실제 시각으로 맞췄습니다'); } else { goDemo(); st.speed = +b.dataset.s / 60; }
    renderAll();
  });
  $('basisSeg').addEventListener('click', (e) => { const b = e.target.closest('button[data-b]'); if (!b) return; st.basis = b.dataset.b; store.set('rbBasis2', st.basis); MAP.M.sig = ''; renderAll(); });
  // 홈 화면에 추가: 안드로이드 Chrome 은 설치 창을 바로 띄우고, 그 밖에는 기기별 방법을 알려 줌
  let installEv = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; });
  $('install').addEventListener('click', () => {
    if (installEv) { installEv.prompt(); installEv = null; return; }
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua)) toast('Safari 아래 공유 버튼 → 홈 화면에 추가');
    else if (/SamsungBrowser/.test(ua)) toast('삼성 인터넷 아래 메뉴(≡) → 현재 페이지 추가 → 홈 화면');
    else if (/Android/.test(ua)) toast('Chrome 오른쪽 위 메뉴(⋮) → 홈 화면에 추가');
    else toast('휴대폰 브라우저 메뉴에서 홈 화면에 추가를 누르세요');
  });
  $('resetOrder').addEventListener('click', () => { setOv(0, null); setOv(1, null); MAP.M.sig = ''; renderAll(); toast('다시 짠 순서를 모두 지웠습니다'); });
  $('logout').addEventListener('click', () => { store.del('rbDriver'); location.reload(); });

  // ------------------------------------------------------------------
  // 시작
  // ------------------------------------------------------------------
  function start(d) {
    st.d = d; prepare(d); vKey = null; setVoice(st.voice && canSpeak);
    $('whoName').textContent = `기사 ${d + 1}`;
    $('whoSub').textContent = `레디박스 1센터 · 도크 ${DR.dock}`;
    const J = [['출근 전', Math.floor(DR.arrive) - 10], ['도크 도착', Math.ceil(DR.arrive) + 1], ['1회전 배송', Math.ceil(DR.dep1 + 40)], ['복귀', Math.ceil(backOf()) + 2], ['2회전 출차 전', Math.floor(DR.dep2) - 3], ['2회전 배송', Math.ceil(DR.dep2 + 60)], ['배송 끝', Math.ceil(endOf()) + 2]];
    $('jumps').innerHTML = J.map(([l, m]) => `<button data-j="${m}">${l} ${RBC.clock(m)}</button>`).join('');
    $('jumps').onclick = (e) => { const b = e.target.closest('[data-j]'); if (b) { goDemo(); st.t = +b.dataset.j; st.trip = null; st.tripCas = null; renderAll(); toast(`시연 시각 ${clock(st.t)}`); } };
    $('login').hidden = true; $('app').hidden = false;
    st.cyc = ''; if (st.live) applyLive();
    MAP.load(); loadNavi();
    go('home');
  }
  let last = performance.now(), lastDraw = 0;
  function loop(now) {
    const dt = Math.min(0.5, (now - last) / 1000); last = now;
    if (DR.trips && st.live) applyLive();   // 실시간: 휴대폰 시각에 맞춘 배송 일정
    else if (DR.trips && st.speed > 0) st.t = Math.min(660, st.t + dt * st.speed);
    if (DR.trips && now - lastDraw > 400) { lastDraw = now; renderAll(); }
    requestAnimationFrame(loop);
  }
  $('boot').hidden = true;
  // 주소로 시작 장면 정하기 (발표 시연 페이지 · QR 코드): ?d=37&t=12:12&v=route&s=60  (t 가 있으면 시연 시각, 없으면 실시간. s: 1 1배속 · 60 1분/초 · 300 5분/초)
  const Q = new URLSearchParams(location.search), qd = Math.round(Number(Q.get('d')));
  if (qd >= 1 && qd <= ND) store.set('rbDriver', qd - 1);
  const saved = store.get('rbDriver', null);
  if (Number.isInteger(saved) && saved >= 0 && saved < ND) {
    start(saved);
    const tq = Q.get('t'), m = tq && /^(\d{1,2}):(\d{2})$/.exec(tq), tv = m ? +m[1] * 60 + +m[2] - 420 : Number(tq);
    if (tq && Number.isFinite(tv)) { st.live = false; st.t = Math.max(0, Math.min(660, tv)); st.trip = null; st.tripCas = null; }   // 주소에 시각이 있으면 시연 시각
    const sb = Q.get('s') && document.querySelector(`#speedSeg [data-s="${Q.get('s')}"]`); if (sb) sb.click();
    if (['home', 'route', 'cas', 'me'].includes(Q.get('v'))) go(Q.get('v')); else renderAll();
    if (Q.toString()) history.replaceState(null, '', location.pathname);   // 새로고침해도 같은 기사로, 주소는 깔끔하게
  } else $('login').hidden = false;
  $('login').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = Math.round(+$('dno').value);
    if (!(n >= 1 && n <= ND)) return;
    store.set('rbDriver', n - 1); start(n - 1);
  });
  requestAnimationFrame(loop);
})();

