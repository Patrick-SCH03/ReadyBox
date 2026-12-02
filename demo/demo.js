// 발표 시연 진행: 장면 순서 · 발표 화면(무대 창) 열기 · 휴대폰 QR · 시간 재기 · 사전 점검.
// 장면 내용(대본·숫자·예상 질문)은 demo/steps.js 에 있고, 이 파일은 그것을 보여 주고 움직이기만 함.
(() => {
  'use strict';
  const STEPS = window.DEMO_STEPS, PREP = window.DEMO_PREP || [];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 무시 */ } },
  };
  // 휴대폰은 노트북의 localhost 에 못 들어오므로, 로컬에서 띄웠을 때도 QR 은 배포 주소로
  const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const PUBLIC = LOCAL ? 'https://readybox-ops.vercel.app' : location.origin;
  const base = new URL('..', location.href).href;   // 사이트 뿌리 (발표 화면 주소의 기준)

  let idx = Math.min(store.get('rbDemoIdx', 0), STEPS.length - 1), stage = null;
  const done = new Set(store.get('rbDemoDone', []));
  const timer = { all0: store.get('rbDemoT0', 0), scene0: Date.now() };

  // ---------------------------------------------------------------- 왼쪽 순서
  const total = STEPS.reduce((a, s) => a + s.sec, 0);
  $('tGoal').textContent = `/ 목표 ${mmss(total)}`;
  $('sumTime').textContent = `${mmss(total)} · 장면 ${STEPS.length}개`;
  function renderSteps() {
    $('steps').innerHTML = STEPS.map((s, i) => `<li><button data-i="${i}" class="${i === idx ? 'on' : ''} ${done.has(i) && i !== idx ? 'done' : ''}"><span class="n">${i + 1}</span><span><b>${esc(s.title)}</b><small>${esc(s.sub)}</small></span><em>${mmss(s.sec)}</em></button></li>`).join('');
  }

  // ---------------------------------------------------------------- 가운데 장면
  const WHO = { ceo: ['ceo', '대표가 볼 것'], prof: ['prof', '교수가 볼 것'] };
  function renderScene() {
    const s = STEPS[idx];
    const who = (s.who || []).map((w) => `<span class="${WHO[w][0]}">${WHO[w][1]}</span>`).join('');
    const links = [[s.stage, true], ...(s.extra || []).map((e) => [e, false])].filter(([e]) => e)
      .map(([e, pri], k) => `<button class="${pri ? 'pri' : ''}" data-open="${k}">${esc(e.label)}${pri ? ' <kbd style="background:rgba(255,255,255,.2);color:#fff;border-color:transparent">Enter</kbd>' : ''}</button>`).join('');
    $('scene').innerHTML = `
      <div class="scene-h"><div class="n">${idx + 1}</div><div><h1>${esc(s.title)}</h1><p>${esc(s.goal)}</p><div class="who">${who}</div></div></div>
      <div class="actions">${links}<button data-nav="1">다음 장면 →</button></div>
      <div class="grid2">
        <div class="box"><h3>말할 것 (${mmss(s.sec)})</h3><ol class="say">${s.say.map((x) => `<li>${x}</li>`).join('')}</ol></div>
        <div class="box"><h3>화면에서 짚을 것</h3><ul class="pts">${s.points.map(([a, b, c]) => `<li><span>${esc(a)}</span><b>${esc(b)}</b>${c ? `<small>${esc(c)}</small>` : ''}</li>`).join('')}</ul></div>
      </div>
      ${s.qa && s.qa.length ? `<div class="box" style="margin-top:16px"><h3>예상 질문과 답</h3><div class="qa">${s.qa.map(([w, q, a]) => `<details><summary><i class="${w}">${w === 'ceo' ? '대표' : '교수'}</i><span>${esc(q)}</span></summary><p>${a}</p></details>`).join('')}</div></div>` : ''}
      ${s.warn ? `<div class="warn">${s.warn}</div>` : ''}
      ${s.note ? `<div class="note">${s.note}</div>` : ''}`;
  }

  // ---------------------------------------------------------------- 오른쪽 휴대폰 QR
  const driverURL = (p) => `${PUBLIC}/driver/?d=${p.d || 37}&t=${p.t}&v=${p.v || 'home'}&s=${p.s || 1}`;
  function renderPhone() {
    const p = STEPS[idx].phone, el = $('phone');
    if (!p) {
      el.className = 'card phone-card off';
      el.innerHTML = '<h2>휴대폰 (기사 앱)</h2>이 장면에서는 휴대폰을 쓰지 않습니다. 휴대폰 화면은 그대로 두거나 꺼 둡니다.';
      return;
    }
    const u = driverURL(p);
    el.className = 'card phone-card';
    el.innerHTML = `<h2 style="text-align:left">휴대폰 (기사 앱)</h2><div class="qr">${window.RBQR.svg(u, { px: 200 })}</div>
      <p><b>${esc(p.label)}</b><br>휴대폰 카메라로 찍으면 기사 ${p.d || 37} · ${esc(p.t)} 장면으로 열립니다.</p><div class="url">${esc(u)}</div>`;
  }

  // ---------------------------------------------------------------- 이동 · 열기
  function go(i) {
    if (i < 0 || i >= STEPS.length) return;
    done.add(idx); idx = i; timer.scene0 = Date.now();
    store.set('rbDemoIdx', idx); store.set('rbDemoDone', [...done]);
    renderSteps(); renderScene(); renderPhone();
  }
  function open(k = 0) {
    const s = STEPS[idx], e = k === 0 ? s.stage : (s.extra || [])[k - 1];
    if (!e) return;
    const url = new URL(e.url, base).href;
    stage = window.open(url, 'rbStage');   // 같은 이름의 창 하나를 계속 다시 씀 (프로젝터 쪽에 옮겨 둔 창)
    if (!stage) { alert('팝업이 막혔습니다. 주소창 오른쪽의 팝업 차단 표시에서 이 사이트를 허용해 주세요.'); return; }
    if (!timer.all0) { timer.all0 = Date.now(); store.set('rbDemoT0', timer.all0); }
  }
  $('steps').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) go(+b.dataset.i); });
  $('scene').addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'); if (o) { open(+o.dataset.open); return; }
    if (e.target.closest('[data-nav]')) { go(idx + 1); open(0); }
  });
  $('openStage').addEventListener('click', () => open(0));
  $('tReset').addEventListener('click', () => { timer.all0 = 0; store.set('rbDemoT0', 0); timer.scene0 = Date.now(); done.clear(); store.set('rbDemoDone', []); renderSteps(); });
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(idx + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(idx - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); open(0); }
  });

  // ---------------------------------------------------------------- 시간 재기
  setInterval(() => {
    const now = Date.now(), sc = (now - timer.scene0) / 1000, all = timer.all0 ? (now - timer.all0) / 1000 : 0;
    $('tNow').textContent = `장면 ${mmss(sc)}`;
    $('tNow').className = sc > STEPS[idx].sec + 15 ? 'over' : '';
    $('tAll').textContent = mmss(all);
    $('tAll').className = all > total ? 'over' : '';
  }, 500);

  // ---------------------------------------------------------------- 사전 점검
  const CK = [];
  const setCk = (i, cls, txt, sub = '') => { CK[i] = [cls, txt, sub]; $('checks').innerHTML = CK.map(([c, t, s]) => `<li class="${c}"><span>${t}${s ? `<small>${s}</small>` : ''}</span></li>`).join(''); };
  async function timed(p) { const t0 = performance.now(); const r = await p; return [r, Math.round(performance.now() - t0)]; }
  async function runChecks(force) {
    // 1. 화면 파일
    setCk(0, 'wait', '발표 화면 파일 확인 중');
    const pages = ['landing/index.html', 'ops/index.html', 'twin/index.html', 'driver/index.html'];
    const rs = await Promise.all(pages.map((p) => fetch(new URL(p, base), { cache: 'no-store' }).then((r) => r.ok).catch(() => false)));
    const bad = pages.filter((_, i) => !rs[i]);
    setCk(0, bad.length ? 'bad' : 'ok', bad.length ? `열리지 않는 화면: ${bad.join(', ')}` : '랜딩 · 운영 관리 · 3D 트윈 · 기사 앱 열림');
    // 2. 3D 트윈 자료 미리 받기 (발표 중 첫 화면이 늦지 않게 브라우저 저장소에 넣어 둠)
    setCk(1, 'wait', '3D 트윈 · 모의실험 자료 미리 받는 중');
    try {
      const [sizes, ms] = await timed(Promise.all(['viz/data.js', 'viz/stage.js', 'twin/twin.js', 'ops/routes_data.js'].map((p) => fetch(new URL(p, base)).then((r) => r.blob()).then((b) => b.size))));
      setCk(1, ms > 6000 ? 'wait' : 'ok', `자료 ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB 받음 · ${(ms / 1000).toFixed(1)}초`, ms > 6000 ? '느림: 휴대폰 테더링이나 다른 망을 준비' : '');
    } catch (e) { setCk(1, 'bad', '자료를 받지 못함', String(e.message || e)); }
    // 3. 카카오 지도 (등록된 주소에서만 뜸: 배포 주소 · localhost:8090)
    setCk(2, 'wait', '카카오 지도 불러오는 중');
    const key = (window.READYBOX_CONFIG || {}).kakaoJsKey;
    if (!key) setCk(2, 'bad', '카카오 키 없음 (.env 의 KAKAO_JS_KEY)');
    else {
      const ok = await new Promise((res) => {
        if (window.kakao && window.kakao.maps) { res(true); return; }
        const sc = document.createElement('script');
        sc.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
        sc.onload = () => { try { window.kakao.maps.load(() => res(true)); } catch (_) { res(false); } };
        sc.onerror = () => res(false);
        document.head.appendChild(sc);
        setTimeout(() => res(false), 8000);
      });
      setCk(2, ok ? 'ok' : 'bad', ok ? '카카오 지도 정상' : '카카오 지도 안 뜸', ok ? '' : `이 주소(${location.host})가 카카오에 등록되어 있지 않거나 망 문제. 지도는 그림 지도로 대신 나옴`);
    }
    // 4. 길찾기 · 교통 서버: 카카오 무료 사용량을 아끼려고 10분에 한 번만 실제로 부름
    const last = store.get('rbDemoApi', null);
    if (!force && last && Date.now() - last.at < 10 * 60e3) setCk(3, last.cls, last.txt, `${Math.round((Date.now() - last.at) / 60e3)}분 전 점검 결과`);
    else {
      setCk(3, 'wait', '길찾기 · 교통 서버 확인 중');
      let cls = 'bad', txt;
      try {
        const [r, ms] = await timed(fetch(new URL('api/route', base), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: [[126.6536, 37.4503], [126.6588, 37.4562]] }) }));
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.sections && j.approx >= j.sections.length) txt = '길찾기 응답이 직선으로 대체됨: 카카오 호출이 실패하고 있음';
        else if (r.ok && j.sections) { cls = 'ok'; txt = `카카오 길찾기 · 교통 정상 (${ms} ms)`; }
        else txt = r.status === 404 && LOCAL ? '로컬 서버에 길찾기 없음 (npm start 로 띄우면 됨)' : r.status === 501 ? '길찾기 키가 서버에 없음: 경로는 직선, 교통은 꺼짐' : r.status === 429 ? '카카오 오늘 사용량 초과: 교통은 저장된 값만' : `길찾기 오류 (${r.status}) ${j.error || ''}`;
      } catch (e) { txt = LOCAL ? '로컬 서버에 길찾기 없음 (npm start 로 띄우면 됨)' : '길찾기 서버에 닿지 않음'; }
      store.set('rbDemoApi', { at: Date.now(), cls, txt });
      setCk(3, cls, txt);
    }
    // 5. 화면 · 망
    const sw = screen.width, sh = screen.height, net = navigator.connection && navigator.connection.effectiveType;
    setCk(4, navigator.onLine ? 'ok' : 'bad', `${navigator.onLine ? '인터넷 연결됨' : '인터넷 끊김'}${net ? ` (${net})` : ''} · 이 화면 ${sw}×${sh}`, '발표 화면은 1920×1080 또는 1280×720 에 맞춰 둠. 브라우저 확대는 100%');
  }
  $('runChecks').addEventListener('click', () => runChecks(true));

  // ---------------------------------------------------------------- 준비물 (체크 상태 기억)
  const prepOn = new Set(store.get('rbDemoPrep', []));
  $('prep').innerHTML = PREP.map((p, i) => `<li><label><input type="checkbox" data-p="${i}" ${prepOn.has(i) ? 'checked' : ''}><span>${p}</span></label></li>`).join('');
  $('prep').addEventListener('change', (e) => { const i = +e.target.dataset.p; if (e.target.checked) prepOn.add(i); else prepOn.delete(i); store.set('rbDemoPrep', [...prepOn]); });

  renderSteps(); renderScene(); renderPhone(); runChecks(false);
})();
