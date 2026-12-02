// 운영 관리 화면을 그림 파일로 뽑음 (설치된 Chrome 필요)
// 사용: node tools/ops-shot.mjs <폴더=shots/ops> [시각(분) ...]   예) node tools/ops-shot.mjs shots/ops 30 150 300
//       시각 뒤에 :셀번호 를 붙이면 그 셀을 고른 화면, @화면 을 붙이면 그 메뉴 (예: 150:7, 240@cells)
//       화면: dash, cells, drivers, map, trunks, cctv, issues, report   (시각은 07:00 이 0분)
import path from 'node:path';
import fs from 'node:fs';
import { launch } from './lib/browser.mjs';
import { serve } from './serve.mjs';

const out = path.resolve(process.argv[2] || 'shots/ops');
const times = process.argv.slice(3).length ? process.argv.slice(3) : ['150'];
fs.mkdirSync(out, { recursive: true });

const { srv, url } = await serve(0);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('페이지 오류:', e.message));
for (const s of times) {
  const [tc, view] = s.split('@');
  const [t, cell] = tc.split(':');
  await page.goto(`${url}ops/?t=${t}${cell ? `&cell=${cell}` : ''}${view ? `#${view}` : ''}`);
  await page.waitForTimeout(600);
  const f = path.join(out, `ops_t${t}${cell ? `_c${cell}` : ''}${view ? `_${view}` : ''}.png`);
  await page.screenshot({ path: f, fullPage: true });
  console.log(f);
}
await browser.close();
srv.close();
