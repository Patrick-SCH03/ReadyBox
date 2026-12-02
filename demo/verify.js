// 검증과 근거 페이지: sim/demo_tests.py 가 만든 window.RB_TESTS 로 표와 그림을 그림.
// 색: 현행 = 주황, 레디박스(호출) = 파랑, 레디박스(같은 출근) = 청록. 글자는 늘 본문 색.
(() => {
  'use strict';
  const T = window.RB_TESTS, R = T.결과, $ = (id) => document.getElementById(id);
  const C = { cur: '#d9730d', rb: '#3b4fd8', fair: '#0e9384', grid: '#e9ebf1', axis: '#8f96a8', ink: '#0b1020', muted: '#6b7386' };
  const f0 = (x) => Math.round(x).toLocaleString('ko-KR'), f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const cut = (a, b) => Math.round((1 - b / a) * 100);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const B = R['기준'], cur = B['현행'].터미널, rb = B['레디박스'].터미널, fair = B['레디박스(같은 출근)'].터미널;
  const peak = R['물량 +32% (특수기 33,000건)'];
  const legend = (el, items) => { $(el).innerHTML = items.map(([c, t, ln]) => `<span><i class="${ln ? 'ln' : ''}" style="--c:${c}"></i>${t}</span>`).join(''); };

  // ---------------------------------------------------------------- 마우스 올리면 설명
  const tip = $('tip');
  document.addEventListener('mousemove', (e) => {
    const el = e.target.closest('[data-tip]');
    if (!el) { tip.hidden = true; return; }
    tip.innerHTML = el.getAttribute('data-tip'); tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.min(innerWidth - w - 8, e.clientX + 14)}px`; tip.style.top = `${Math.max(8, e.clientY - h - 12)}px`;
  });
  const sw = (c) => `<span class="sw" style="background:${c}"></span>`;

  // ---------------------------------------------------------------- 핵심 숫자
  $('heroes').innerHTML = [
    ['현행', cur.평균, C.cur, '모의 30회 평균 · 현장 기록에 맞춰 보정', 't-sim', '모의'],
    ['레디박스 (준비되면 호출)', rb.평균, C.rb, `${cut(cur.평균, rb.평균)}% 줄어듦`, 't-sim', '모의'],
    ['레디박스 (현행과 같은 출근)', fair.평균, C.fair, `가장 불리하게 맞춰도 ${cut(cur.평균, fair.평균)}% 줄어듦`, 't-sim', '모의'],
    ['성수기 물량 +32%', peak['레디박스'].터미널.평균, C.rb, `같은 조건 현행 ${f0(peak['현행'].터미널.평균)}분`, 't-sim', '모의'],
  ].map(([l, v, c, s, tc, tl]) => `<div class="hero" style="--c:${c}"><i class="tag ${tc}">${tl}</i><span>${l}</span><b>${f0(v)}<small>분</small></b><em>${s}</em></div>`).join('');
  $('leadTxt').innerHTML = `현행 기사는 레일 앞에서 상자를 골라 싣느라 하루 <b>${f0(cur.평균)}분</b>을 터미널에서 씁니다. 레디박스는 카세트째 넘겨받아 <b>${f0(rb.평균)}분</b>으로 줄고, 출근 규칙을 현행과 똑같이 맞춰도 <b>${f0(fair.평균)}분</b>입니다. 30회 반복의 5~95% 범위는 현행 ${f0(cur.p5)}~${f0(cur.p95)}분, 레디박스 ${f0(rb.p5)}~${f0(rb.p95)}분입니다.`;

  // ---------------------------------------------------------------- 1. 공정 비교: 가로 막대 + 범위
  (() => {
    const rows = [['현행 (기사가 고르고 싣기)', cur, C.cur], ['레디박스 · 준비되면 호출', rb, C.rb], ['레디박스 · 현행과 같은 출근', fair, C.fair]];
    const W = 1000, L = 250, Rm = 70, rowH = 62, H = rows.length * rowH + 34, max = 200, x = (v) => L + ((W - L - Rm) * v) / max;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="현행과 레디박스의 기사 터미널 시간 비교">`;
    for (let v = 0; v <= max; v += 50) s += `<line x1="${x(v)}" x2="${x(v)}" y1="6" y2="${H - 26}" stroke="${C.grid}"/><text x="${x(v)}" y="${H - 8}" fill="${C.axis}" font-size="13" text-anchor="middle">${v}분</text>`;
    rows.forEach(([name, st, c], i) => {
      const y = 14 + i * rowH, h = 30, tipTxt = `<b>${esc(name)}</b><br>${sw(c)}평균 ${f1(st.평균)}분<br>5~95% 범위 ${f1(st.p5)}~${f1(st.p95)}분 · 최소 ${f1(st.최소)} · 최대 ${f1(st.최대)}`;
      s += `<text x="${L - 14}" y="${y + h / 2 + 5}" fill="${C.ink}" font-size="15" font-weight="700" text-anchor="end">${esc(name)}</text>`;
      s += `<g data-tip="${esc(tipTxt)}"><rect x="${L}" y="${y - 8}" width="${W - L}" height="${h + 16}" fill="transparent"/>`;
      s += `<rect x="${L}" y="${y}" width="${x(st.평균) - L}" height="${h}" rx="4" fill="${c}"/>`;
      s += `<line x1="${x(st.p5)}" x2="${x(st.p95)}" y1="${y + h / 2}" y2="${y + h / 2}" stroke="${C.ink}" stroke-width="2"/><line x1="${x(st.p5)}" x2="${x(st.p5)}" y1="${y + 8}" y2="${y + h - 8}" stroke="${C.ink}" stroke-width="2"/><line x1="${x(st.p95)}" x2="${x(st.p95)}" y1="${y + 8}" y2="${y + h - 8}" stroke="${C.ink}" stroke-width="2"/>`;
      s += `<text x="${x(st.p95) + 10}" y="${y + h / 2 + 6}" fill="${C.ink}" font-size="17" font-weight="800">${f1(st.평균)}분</text></g>`;
    });
    $('cFair').innerHTML = s + '</svg>';
    const w2 = B['레디박스(같은 출근)']['2회전대기'].평균, w1 = B['레디박스']['2회전대기'].평균;
    $('fairFoot').innerHTML = `같은 출근에서는 일찍 온 기사가 카세트가 찰 때까지 기다리는 시간이 들어갑니다. 그래도 고르고 싣는 일이 없어 현행보다 ${f0(cur.평균 - fair.평균)}분 짧습니다. 2회전 출차 전 평균 대기(복귀 → 출차)는 호출 ${f1(w1)}분, 같은 출근 ${f1(w2)}분이며, 현행은 ${f1(B['현행']['2회전대기'].평균)}분(분류 대기와 고르기·싣기 포함)입니다.`;
  })();

  // ---------------------------------------------------------------- 점 두 개 그림 (스트레스 · 민감도)
  function dumbbell(el, rows, max) {
    const W = 1000, L = 300, Rm = 40, rowH = 44, H = rows.length * rowH + 34, x = (v) => L + ((W - L - Rm) * Math.min(v, max)) / max;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="조건별 현행과 레디박스">`;
    for (let v = 0; v <= max; v += 50) s += `<line x1="${x(v)}" x2="${x(v)}" y1="4" y2="${H - 26}" stroke="${C.grid}"/><text x="${x(v)}" y="${H - 8}" fill="${C.axis}" font-size="13" text-anchor="middle">${v}분</text>`;
    rows.forEach((r, i) => {
      const y = 22 + i * rowH, base = r.base;
      const t = `<b>${esc(r.name)}</b><br>${sw(C.cur)}현행 ${f1(r.cur)}분<br>${sw(C.rb)}레디박스 ${f1(r.rb)}분${r.lo != null ? ` (5~95% ${f1(r.lo)}~${f1(r.hi)})` : ''}<br>줄어든 비율 ${cut(r.cur, r.rb)}%`;
      if (base) s += `<rect x="0" y="${y - 19}" width="${W}" height="${rowH - 6}" rx="8" fill="#f5f6fa"/>`;
      s += `<g data-tip="${esc(t)}"><rect x="0" y="${y - 19}" width="${W}" height="${rowH - 6}" fill="transparent"/>`;
      s += `<text x="${L - 16}" y="${y + 5}" fill="${C.ink}" font-size="14.5" font-weight="${base ? 800 : 600}" text-anchor="end">${esc(r.name)}</text>`;
      s += `<line x1="${x(r.rb)}" x2="${x(r.cur)}" y1="${y}" y2="${y}" stroke="#c9cede" stroke-width="3"/>`;
      if (r.lo != null && r.hi - r.lo > 1) s += `<line x1="${x(r.lo)}" x2="${x(r.hi)}" y1="${y}" y2="${y}" stroke="${C.rb}" stroke-width="7" stroke-linecap="round" opacity=".28"/>`;
      s += `<circle cx="${x(r.cur)}" cy="${y}" r="8" fill="${C.cur}" stroke="#fff" stroke-width="2"/><circle cx="${x(r.rb)}" cy="${y}" r="8" fill="${C.rb}" stroke="#fff" stroke-width="2"/>`;
      s += `<text x="${x(r.cur) + 13}" y="${y + 5}" fill="${C.ink}" font-size="13.5" font-weight="700">${f0(r.cur)}</text>`;
      s += `<text x="${x(r.rb) - 13}" y="${y + 5}" fill="${C.ink}" font-size="13.5" font-weight="700" text-anchor="end">${f0(r.rb)}</text></g>`;
    });
    $(el).innerHTML = s + '</svg>';
  }
  legend('lgStress', [[C.cur, '현행'], [C.rb, '레디박스 (옅은 띠: 30회 5~95% 범위)']]);
  legend('lgSens', [[C.cur, '현행'], [C.rb, '레디박스']]);

  // 2. 스트레스
  const NOTE = {
    '물량 +32% (특수기 33,000건)': '현행은 고를 상자가 늘어 크게 늘고, 레디박스는 담는 능력 안이라 몇 분만 늘어남',
    '담는 능력 -25% (로봇 고장 등)': '담는 속도가 병목이 되어 늘지만 현행보다 짧음',
    '물량 +32% · 담는 능력 -25%': '가장 나쁜 조합에서도 현행 기준보다 짧음',
    '간선 지연 (차 30%가 10~40분)': '준비된 뒤 호출하므로 기사는 늦은 간선을 터미널에서 기다리지 않음',
    '간선 지연 (차 50%가 20~60분)': '지연이 커지면 범위가 넓어지지만 평균은 거의 그대로',
  };
  const SN = Object.keys(R).filter((k) => k !== '기준');
  const sRows = [{ name: '기준 (평소 25,000개)', base: true, cur: cur.평균, rb: rb.평균, lo: rb.p5, hi: rb.p95 }]
    .concat(SN.map((k) => ({ name: k, cur: R[k]['현행'].터미널.평균, rb: R[k]['레디박스'].터미널.평균, lo: R[k]['레디박스'].터미널.p5, hi: R[k]['레디박스'].터미널.p95 })));
  dumbbell('cStress', sRows, 250);
  $('tStress').innerHTML = `<thead><tr><th>조건</th><th class="n">현행</th><th class="n">레디박스</th><th class="n">줄어듦</th><th class="n">같은 출근</th><th>읽는 법</th></tr></thead><tbody>`
    + [['기준', B, '']].concat(SN.map((k) => [k, R[k], NOTE[k] || ''])).map(([k, r, n], i) => {
      const c0 = r['현행'].터미널.평균, c1 = r['레디박스'].터미널.평균, c2 = r['레디박스(같은 출근)'].터미널.평균;
      return `<tr class="${i ? '' : 'base'}"><td>${esc(k)}</td><td class="n">${f0(c0)}분</td><td class="n"><b>${f0(c1)}분</b></td><td class="n good">−${cut(c0, c1)}%</td><td class="n">${f0(c2)}분</td><td>${n}</td></tr>`;
    }).join('') + '</tbody>';

  // 3. 손익분기
  (() => {
    const be = T.손익분기, W = 1000, H = 380, L = 70, Rm = 30, top = 20, bot = 50;
    const xmin = 2000, xmax = 10400, ymax = 350;
    const x = (v) => L + ((W - L - Rm) * (v - xmin)) / (xmax - xmin), y = (v) => top + ((H - top - bot) * (ymax - Math.min(v, ymax))) / ymax;
    // 현행과 만나는 지점: 선형 보간
    let cross = null;
    for (let i = 1; i < be.length; i++) { const a = be[i - 1], b = be[i]; if (a.레디박스 > a.현행 && b.레디박스 <= b.현행) { const k = (a.레디박스 - a.현행) / (a.레디박스 - a.현행 - (b.레디박스 - b.현행)); cross = a.시간당 + k * (b.시간당 - a.시간당); } }
    const curLine = be.reduce((s, r) => s + r.현행, 0) / be.length;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="시간당 담는 개수에 따른 기사 터미널 시간">`;
    for (let v = 0; v <= ymax; v += 50) s += `<line x1="${L}" x2="${W - Rm}" y1="${y(v)}" y2="${y(v)}" stroke="${C.grid}"/><text x="${L - 10}" y="${y(v) + 5}" fill="${C.axis}" font-size="13" text-anchor="end">${v}</text>`;
    for (let v = 2000; v <= 10000; v += 2000) s += `<text x="${x(v)}" y="${H - 22}" fill="${C.axis}" font-size="13" text-anchor="middle">${f0(v)}</text>`;
    s += `<text x="${(L + W - Rm) / 2}" y="${H - 2}" fill="${C.muted}" font-size="13" text-anchor="middle">시간당 담는 개수 (터미널 전체)</text><text x="${L - 10}" y="${top - 6}" fill="${C.muted}" font-size="13" text-anchor="end">분</text>`;
    // 표시선: 손익분기 · 모의 기준 · 연출
    const marks = [[cross, '손익분기', C.ink], [5100, '모의 기준 5,100', C.muted], [9000, '시연 화면(연출) 9,000', C.muted]];
    marks.forEach(([v, t, c]) => { if (v) s += `<line x1="${x(v)}" x2="${x(v)}" y1="${top}" y2="${H - bot}" stroke="${c}" stroke-dasharray="4 4" stroke-width="1.5"/><text x="${x(v) + 6}" y="${top + 14}" fill="${c}" font-size="13" font-weight="700">${t}${v === cross ? ` 약 ${f0(Math.round(cross / 100) * 100)}` : ''}</text>`; });
    // 그늘: 현행보다 나쁜 구간
    if (cross) s += `<rect x="${x(xmin)}" y="${top}" width="${x(cross) - x(xmin)}" height="${H - top - bot}" fill="#d92d3a" opacity=".05"/>`;
    s += `<line x1="${x(xmin)}" x2="${x(xmax)}" y1="${y(curLine)}" y2="${y(curLine)}" stroke="${C.cur}" stroke-width="2.5"/>`;
    s += `<text x="${x(xmax) - 4}" y="${y(curLine) - 8}" fill="${C.ink}" font-size="13.5" font-weight="700" text-anchor="end">현행 ${f0(curLine)}분</text>`;
    s += `<path d="${be.map((r, i) => `${i ? 'L' : 'M'}${x(r.시간당)} ${y(r.레디박스)}`).join('')}" fill="none" stroke="${C.rb}" stroke-width="2.5"/>`;
    s += `<path d="${be.map((r, i) => `${i ? 'L' : 'M'}${x(r.시간당)} ${y(r.같은출근)}`).join('')}" fill="none" stroke="${C.fair}" stroke-width="2" stroke-dasharray="6 4"/>`;
    be.forEach((r) => {
      const t = `<b>시간당 ${f0(r.시간당)}개</b> (담는 자리 ${r.자리}개)<br>${sw(C.rb)}레디박스 ${f1(r.레디박스)}분<br>${sw(C.fair)}같은 출근 ${f1(r.같은출근)}분<br>${sw(C.cur)}현행 ${f1(r.현행)}분`;
      s += `<g data-tip="${esc(t)}"><rect x="${x(r.시간당) - 14}" y="${top}" width="28" height="${H - top - bot}" fill="transparent"/><circle cx="${x(r.시간당)}" cy="${y(r.레디박스)}" r="5" fill="${C.rb}" stroke="#fff" stroke-width="2"/></g>`;
    });
    $('cBe').innerHTML = s + '</svg>';
    legend('lgBe', [[C.rb, '레디박스 · 호출', true], [C.fair, '레디박스 · 같은 출근 (점선)', true], [C.cur, '현행', true]]);
    $('beFoot').innerHTML = `손익분기는 시간당 약 <b>${f0(Math.round(cross / 100) * 100)}개</b>입니다. 모의 기준(담는 자리 17개 × 시간당 300개 = 5,100개)은 그 ${f1(5100 / cross)}배, 시연 화면의 연출(셀 20개 × 격자 로봇 4대, 시간당 9,000개)은 ${f1(9000 / cross)}배입니다. 로봇이 고장 나 담는 능력이 25% 줄어도(3,825개) 손익분기 위에 있습니다. 실물 로봇의 담는 속도는 아직 재지 않았습니다.`;
  })();

  // 4. 민감도
  dumbbell('cSens', T.민감도.map((r) => ({ name: r.이름 === '기준' ? '기준' : r.이름, base: r.이름 === '기준', cur: r.현행, rb: r.레디박스 })), 300);

  // 5. 적재: 비교에 필요한 방식만 (순서 없음 · 구역 순서 · 오는 대로)
  const PACK_SHOW = ['A0+ ', 'A1 ', 'A1+ ', 'B0 ', 'B1 '];
  $('tPack').innerHTML = '<thead><tr><th>담는 방식</th><th class="n">놓인 상자</th><th class="n">적재율</th></tr></thead><tbody>'
    + T.적재.filter((r) => PACK_SHOW.some((k) => r.방식.startsWith(k))).map((r) => `<tr><td>${esc(r.방식)}</td><td class="n">${f1(r.개수)}개 <small style="color:var(--muted)">± ${f1(r.개수_sd)}</small></td><td class="n"><b>${f1(r.적재율 * 100)}%</b> <small style="color:var(--muted)">± ${f1(r.적재율_sd * 100)}</small></td></tr>`).join('') + '</tbody>';

  // 6. 숫자 출처
  const SRC = [
    ['2.6시간', '도입 전 기사 1인 하루 분류 시간', '쿠팡 퀵플렉스 노조 설문 (2025, 679명)', 'obs', '관찰', '랜딩 · 운영 콘솔'],
    ['0.8시간 · −70%', '도입 뒤 기사 1인 하루 분류·상차 시간', `발표 덱 표기값. 모의실험으로는 ${f1(rb.평균 / 60)}시간(호출) ~ ${f1(fair.평균 / 60)}시간(같은 출근)`, 'goal', '발표 기준', '랜딩 · 운영 콘솔'],
    ['연 2.8만 시간', '터미널 연간 절감 시간', '(2.6 − 0.8)시간 × 기사 52명 × 연 300일(가정)', 'calc', '계산', '랜딩'],
    ['3시간 22분', '지금 기사의 인수·정리 시간', '현장 관찰 (2020, 기사 4명, 대기 섞임)', 'obs', '관찰', '발표 문제 정의'],
    [`${f0(cur.평균)}분 → ${f0(rb.평균)}분`, '가상 터미널에서 기사가 쓰는 시간', '모의 30회 평균. 현행은 현장 기록 183분에 맞춰 상자 취급 45초로 보정', 'sim', '모의', '발표 · 이 페이지'],
    [`${f0(fair.평균)}분 (−${cut(cur.평균, fair.평균)}%)`, '같은 출근 규칙으로 맞춘 공정 비교', 'sim/demo_tests.py', 'sim', '모의', '이 페이지'],
    ['약 39분 · 08시대 출차', '3D 트윈 · 운영 콘솔 · 기사 앱의 레디박스 일정', '셀 20개 × 격자 로봇 4대(시간당 9,000개), 보관대에 닿는 대로 담는 연출 (viz/stage.js)', 'show', '연출', '트윈 · 운영 콘솔 · 기사 앱'],
    ['67% · 257개', '짐칸 하나에 담기는 비율·개수', '적재 모의 30회. 짐칸 크기 상자 1개 기준, 배치안 8개 중 최선. 카세트 5개 분할 미반영', 'sim', '모의', '발표'],
    ['이동 시간 −10.5%', '배송 경로 다시 짜기 효과 (133.7 → 119.6시간)', 'OSM 실제 도로 + 카카오 표본 보정 비용 모형. 남은 오차는 카카오 대비 1.34배', 'sim', '모의', '운영 콘솔 배송 경로'],
    ['교통 반영 도착 예정', '기사별 남은 정류장 도착·복귀 예정', '카카오 길찾기 교통 예측 (같은 시각, 실시간)', 'obs', '외부 실시간', '운영 콘솔 · 기사 앱'],
    ['이슈 7건 · 고장 2건', '운영 콘솔 이슈 기록', '화면을 보여 주려고 넣은 예. 고장 영향 지연은 연출 일정으로 다시 계산해 보여 줌', 'show', '연출', '운영 콘솔'],
  ];
  $('tSrc').innerHTML = '<thead><tr><th>숫자</th><th>무엇</th><th>어디서</th><th>성격</th><th>나오는 곳</th></tr></thead><tbody>'
    + SRC.map(([v, w, s, t, tl, u]) => `<tr><td>${esc(v)}</td><td>${esc(w)}</td><td>${esc(s)}</td><td><i class="tag t-${t}">${tl}</i></td><td><small>${esc(u)}</small></td></tr>`).join('') + '</tbody>';

  // 7. 한계
  $('lim').innerHTML = [
    `<b>반복 범위가 좁습니다.</b> 씨앗 30개의 차이는 물량 배분과 하차 시간뿐이라 범위가 몇 분입니다. 상자 취급 시간의 개인차, 로봇 고장 확률은 아직 확률로 넣지 않았고 민감도(4절)로 따로 봤습니다.`,
    `<b>담는 속도는 재지 않은 값입니다.</b> 모의 기준 시간당 5,100개, 시연 화면 9,000개 모두 가정입니다. 손익분기(시간당 약 3,300개)보다 빠르면 효과가 유지되므로, 실물 시험의 첫 목표는 이 속도를 재는 것입니다.`,
    `<b>적재율은 짐칸 하나 기준입니다.</b> 카세트 5개로 나눴을 때와 출고 도크·무빙 플로어 대기열은 다음 계산 대상입니다.`,
    `<b>2회전 대기는 간선 도착에 묶여 있습니다.</b> 3차 간선이 10시에 도착해야 2회전 물량이 모이므로, 일찍 복귀한 기사는 기다립니다. 현행도 같은 간선을 기다리고 그 뒤에 고르고 싣는 시간이 더해집니다.`,
    `<b>지역이 다릅니다.</b> 가상 터미널 사양은 강서 B터미널, 배송 경로는 인천 미추홀구 실제 도로입니다.`,
    `<b>다음 실험:</b> 실제 터미널 하루 기록(간선 도착·분류·출차 시각)으로 다시 보정하고, 카세트 축소 모형으로 담기 속도와 적재율을 잽니다.`,
  ].map((x) => `<li>${x}</li>`).join('');
})();
