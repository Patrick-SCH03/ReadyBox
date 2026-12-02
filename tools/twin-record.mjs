// 트윈 화면을 그림 파일로 뽑음: 정지 화면 몇 장, 또는 시연 영상용 전체 프레임 (설치된 Chrome 필요)
// 사용: node tools/twin-record.mjs shot <폴더> <장면>...   장면 예: t=90,mode=split,view=aerial  (JSON '{"t":90,...}' 도 됨)
//       node tools/twin-record.mjs tour <폴더> [fps=30]          둘러보기 각본(twin/tour.mjs)대로 f_00000.jpg ...
// 프레임을 mp4 로 합치는 것은 tools/encode.py
import fs from 'node:fs';
import path from 'node:path';
import { launch, GPU_ARGS } from './lib/browser.mjs';
import { serve } from './serve.mjs';
import { tourAt, TOUR_LEN } from '../twin/tour.mjs';

const [mode, outDir, ...rest] = process.argv.slice(2);
if (!mode || !outDir) { console.log('사용: node tools/twin-record.mjs shot <폴더> t=90,mode=split,view=aerial ... | tour <폴더> [fps]'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const { srv, url } = await serve();
const browser = await launch({ args: GPU_ARGS });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
page.on('pageerror', (e) => console.log('[페이지 오류]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[콘솔]', m.text()); });
await page.goto(url + 'twin/?rec=1');
await page.waitForFunction(() => window.READY === true, null, { timeout: 60000 });

// 장면 글자 → 상태. k=v 꼴을 따로 받는 것은 PowerShell 이 JSON 의 따옴표를 지우고 넘기기 때문
function parseState(s) {
  if (s.trim().startsWith('{')) return JSON.parse(s);
  return Object.fromEntries(s.split(',').map((kv) => { const [k, v = ''] = kv.split('='); return [k.trim(), v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v]; }));
}
const withView = (o) => page.evaluate((s) => { if (s.view) s.cam = window.twin.VIEWS[s.view]; window.twin.set(s); }, o);
const t0 = Date.now();
if (mode === 'shot') {
  for (const [i, s] of rest.entries()) {
    await withView(parseState(s));
    await page.screenshot({ path: path.join(outDir, `s_${i}.jpg`), type: 'jpeg', quality: 88 });
  }
  console.log(`정지 화면 ${rest.length}장, ${((Date.now() - t0) / 1000).toFixed(1)}초`);
} else {
  const fps = Number(rest[0] || 30), n = Math.round(TOUR_LEN * fps);
  for (let f = 0; f < n; f++) {
    await withView(tourAt(f / fps));
    await page.screenshot({ path: path.join(outDir, `f_${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
    if (f % 300 === 0) console.log(`${f}/${n}장, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  }
  console.log(`끝: ${n}장, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
}
await browser.close(); srv.close();
