// 서비스 소개(랜딩) 화면 동작: 머리줄 배경 · 읽은 만큼 차는 줄, 휴대폰 메뉴, 영상(첫 화면 · 작동 방식), 절감 시간 계산, 운영 화면 탭, 내리면 떠오르기
(() => {
  'use strict';
  const hd = document.getElementById('hd');
  const burger = document.getElementById('burger');
  const prog = document.getElementById('prog');
  const onScroll = () => { hd.classList.toggle('solid', window.scrollY > 40); prog.style.transform = `scaleX(${Math.min(1, window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight))})`; };
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const setMenu = (open) => { hd.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); burger.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기'); };
  burger.addEventListener('click', () => setMenu(!hd.classList.contains('open')));
  document.getElementById('menu').addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  window.addEventListener('resize', () => { if (window.innerWidth > 1080) setMenu(false); });

  // 운영 화면 탭: 다른 화면은 미리 받아 두고, 바꿀 때 살짝 사라졌다 나타남
  const tabs = [...document.querySelectorAll('#tabs button')], shot = document.getElementById('shot');
  const preload = () => tabs.forEach((b) => { const i = new Image(); i.src = b.dataset.img; });
  document.getElementById('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-img]');
    if (!b || b.classList.contains('on')) return;
    tabs.forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    shot.classList.add('fade');
    setTimeout(() => { shot.src = b.dataset.img; shot.alt = b.dataset.alt; }, 180);
  });
  shot.addEventListener('load', () => shot.classList.remove('fade'));

  // 메뉴: 지금 보는 구역에 밑줄
  const links = [...document.querySelectorAll('#menu a[href^="#"]')];
  const spy = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) links.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${e.target.id}`));
  }), { rootMargin: '-45% 0px -50% 0px' });
  ['top', 'why', 'how', 'case', 'ops', 'plan', 'faq'].forEach((id) => spy.observe(document.getElementById(id)));

  // 사례 숫자: 보일 때 0 에서 올라감
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lite = navigator.connection && navigator.connection.saveData;   // 데이터 절약 모드에서는 영상을 받지 않음
  const playV = (v) => { if (!v.src) v.src = (window.innerWidth < 700 && v.dataset.srcM) || v.dataset.src; const p = v.play(); if (p) p.catch(() => {}); };

  // 첫 화면 영상: 그림을 먼저 보여 주고, 재생이 시작되면 그 위에 나타남. 화면 밖에서는 멈춤
  const heroV = document.getElementById('heroV');
  if (!still && !lite) {
    heroV.addEventListener('playing', () => heroV.classList.add('on'), { once: true });
    new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? playV(heroV) : heroV.pause()))).observe(heroV);
  }

  // 작동 방식: 화면 가운데에 온 단계의 영상만 재생
  const stageV = [...document.querySelectorAll('#stage video')], stepEls = [...document.querySelectorAll('#steps li')], barEls = [...document.querySelectorAll('#bars i')];
  let stepOn = 0, stageSeen = false;
  const setStep = (n) => {
    stepOn = n;
    stepEls.forEach((li, k) => li.classList.toggle('on', k === n));
    barEls.forEach((b, k) => b.classList.toggle('on', k <= n));
    document.getElementById('stageNo').textContent = `0${n + 1} / 0${stepEls.length}`;
    document.getElementById('stageName').textContent = stepEls[n].querySelector('h3').textContent;
    stageV.forEach((v, k) => { v.classList.toggle('on', k === n); if (k === n && stageSeen && !still && !lite) playV(v); else v.pause(); });
  };
  const stepIO = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setStep(Number(e.target.dataset.step)); }), { rootMargin: matchMedia('(max-width: 900px)').matches ? '-62% 0px -38% 0px' : '-50% 0px -50% 0px' });   // 휴대폰은 영상이 위에 붙어 있어 기준선을 아래로
  stepEls.forEach((li) => stepIO.observe(li));
  new IntersectionObserver((es) => es.forEach((e) => { stageSeen = e.isIntersecting; setStep(stepOn); }), { rootMargin: '200px 0px' }).observe(document.getElementById('stage'));

  // 절감 시간 계산: 기사 1인 일 1.8시간, 한 달 25일 · 1년 300일
  const cN = document.getElementById('cN'), nf = (x) => Math.round(x).toLocaleString('ko-KR');
  const calc = () => { const n = Number(cN.value), day = n * 1.8; document.getElementById('cNv').textContent = `${n}명`; document.getElementById('cDay').textContent = nf(day); document.getElementById('cMon').textContent = nf(day * 25); document.getElementById('cYear').textContent = nf(day * 300); };
  cN.addEventListener('input', calc); calc();
  const countUp = (el) => {
    const to = Number(el.dataset.count), t0 = performance.now(), dur = 1100;
    const step = (now) => { const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3; el.textContent = (to * e).toFixed(1); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  const io = 'IntersectionObserver' in window && new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.rv').forEach((el) => (io ? io.observe(el) : el.classList.add('in')));
  const cio = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { if (!still) e.target.querySelectorAll('[data-count]').forEach(countUp); cio.unobserve(e.target); } }), { threshold: 0.4 });
  cio.observe(document.querySelector('.vs'));
  window.addEventListener('load', () => setTimeout(preload, 1500));
})();
