// 화면 점검: 로컬 서버를 띄우고 모든 화면을 헤드리스 Chrome 으로 한 번씩 열어, 스크립트 오류 · 못 찾는 파일 · 빈 화면이 없는지 봄.
// 사용: node tools/smoke.mjs [화면 이름 일부]   (npm test, 설치된 Chrome 필요)   하나라도 실패하면 종료 코드 1
// 카카오 지도 · 길찾기는 키와 바깥 통신에 달려 있어 보지 않음(키가 없어도 통과). 화면 숫자가 맞는지가 아니라 화면이 깨지지 않는지만 봄.
import { launch, devices, GPU_ARGS } from './lib/browser.mjs';
import { serve } from './serve.mjs';

const OPS_VIEWS = ['dash', 'cells', 'drivers', 'map', 'trunks', 'cctv', 'issues', 'report'];
const DRIVER_VIEWS = ['home', 'route', 'cas', 'me'];
const text = (sel) => (page) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').trim().length, sel);

// 이름, 주소, 화면이 채워졌는지 보는 검사(참이면 통과), 선택: phone(휴대폰 화면), wait(검사 전 기다릴 조건)
const PAGES = [
  { name: 'landing', path: '', check: async (p) => (await p.locator('.how .step, #stage video').count()) > 0 && (await text('h1')(p)) > 0 },
  { name: 'landing (phone)', path: '', phone: true, check: async (p) => !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) },
  { name: 'ops login', path: 'ops/login.html', check: text('form, main, body') },
  ...OPS_VIEWS.map((v) => ({ name: `ops ${v}`, path: `ops/?t=235#${v}`, check: async (p) => (await p.evaluate((id) => { const el = document.getElementById(id); return !!el && el.offsetHeight > 100 && el.textContent.trim().length > 20; }, `v-${v}`)) })),
  ...DRIVER_VIEWS.map((v) => ({ name: `driver ${v}`, path: `driver/?d=37&t=08:50&v=${v}`, phone: true, check: async (p) => (await p.evaluate((id) => { const el = document.getElementById(id); return !!el && el.classList.contains('on') && el.textContent.trim().length > 10; }, `v-${v}`)) })),
  { name: 'driver live', path: 'driver/?d=85', phone: true, check: async (p) => (await p.evaluate(() => window.DRV.st.live && /^\d\d:\d\d$/.test(document.querySelector('#clock').textContent) && document.querySelector('#nowCard').textContent.trim().length > 5)) },   // 마지막 정류장 뒤 복귀 구간도 있어서 '다음 정류장'까지는 안 봄
  { name: 'twin', path: 'twin/?rec=1&w=960', gpu: true, wait: (p) => p.waitForFunction(() => window.READY === true, null, { timeout: 60000 }), check: async (p) => (await p.evaluate(() => { window.twin.set({ t: 95, mode: 'rb' }); return document.querySelector('canvas').width > 0; })) },
  { name: 'twin (화면 조작)', path: 'twin/', gpu: true, wait: (p) => p.waitForFunction(() => { const l = document.getElementById('loading'); return !l || l.hidden || getComputedStyle(l).display === 'none'; }, null, { timeout: 60000 }), check: async (p) => (await p.evaluate(() => document.querySelector('canvas').width > 0 && document.getElementById('top').offsetHeight > 0)) },
  { name: 'demo', path: 'demo/', check: text('main, body') },
  { name: 'demo verify', path: 'demo/verify.html', check: text('main, body') },
  { name: 'viz', path: 'viz/', check: async (p) => (await p.locator('canvas, svg').count()) > 0 },
];

const only = process.argv[2];
const { srv, url } = await serve(0);
const browser = await launch({ args: GPU_ARGS });
let failed = 0;
for (const pg of PAGES.filter((x) => !only || x.name.includes(only))) {
  const ctx = await browser.newContext(pg.phone ? { ...devices['iPhone 13'] } : { viewport: { width: 1600, height: 1000 } });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(`스크립트 오류: ${e.message}`));
  // 우리 서버가 못 준 파일만 문제로 봄 (바깥 주소 · 영상 이어받기 취소는 제외)
  page.on('response', (r) => { if (r.url().startsWith(url) && r.status() >= 400 && !r.url().includes('/api/')) problems.push(`${r.status()} ${r.url().slice(url.length)}`); });
  try {
    await page.goto(url + pg.path, { waitUntil: 'load' });
    if (pg.wait) await pg.wait(page); else await page.waitForTimeout(900);
    if (!(await pg.check(page))) problems.push('화면이 비었거나 기대한 요소가 없음');
  } catch (e) {
    problems.push(`열기 실패: ${e.message.split('\n')[0]}`);
  }
  await ctx.close();
  if (problems.length) failed++;
  console.log(`${problems.length ? '실패' : '통과'}  ${pg.name}${problems.length ? '\n      ' + [...new Set(problems)].join('\n      ') : ''}`);
}
await browser.close();
srv.close();
console.log(failed ? `\n${failed}개 화면 실패` : '\n모든 화면 통과');
process.exit(failed ? 1 : 0);
