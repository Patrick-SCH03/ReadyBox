// 시연 사이트를 Vercel 에 올림: 필요한 파일만 배포 폴더로 모으고 vercel deploy --prod 를 실행함.
// 사용: node tools/deploy.mjs [--dry] [배포 폴더=임시 폴더/readybox-ops]   (npm run deploy, 처음 한 번 npx vercel login)
//   --dry  배포 폴더만 만들고 올리지는 않음 (무엇이 올라가는지 확인용)
// 설정(.env): VERCEL_SCOPE(팀 계정에 올릴 때만), KAKAO_JS_KEY(카카오맵, 배포본 ops/config.js 에 채움)
// 길찾기 REST 키는 Vercel 환경 변수 KAKAO_REST_KEY 로 따로 넣음(이 스크립트는 그 키를 다루지 않음).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ROOT, loadEnv, configJs } from './lib/env.mjs';

loadEnv();
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const OUT = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(os.tmpdir(), 'readybox-ops'));
const SCOPE = process.env.VERCEL_SCOPE || '';
if (SCOPE && !/^[\w-]+$/.test(SCOPE)) throw new Error('VERCEL_SCOPE 형식이 이상함');

// 폴더째 올리는 것 (화면 · 그림 · 영상)
const DIRS = ['landing', 'driver', 'brand', 'demo', 'twin/vendor'];
// 파일을 골라 올리는 것: 배포 경로 ← 저장소 경로 (ops · twin 폴더의 개발용 파일 · 큰 영상은 빼려고)
const FILES = {
  'ops/login.html': 'ops/login.html', 'ops/index.html': 'ops/index.html', 'ops/ops.css': 'ops/ops.css', 'ops/ops.js': 'ops/ops.js',
  'ops/route.js': 'ops/route.js', 'ops/live.js': 'ops/live.js', 'ops/common.js': 'ops/common.js', 'ops/qr.js': 'ops/qr.js',
  'ops/routes_data.js': 'ops/routes_data.js', 'ops/kakao.js': 'ops/kakao.js',
  'api/route.js': 'ops/api/route.mjs',   // Vercel 서버 함수 (길찾기 중계)
  'viz/data.js': 'viz/data.js', 'viz/stage.js': 'viz/stage.js',
  'twin/index.html': 'twin/index.html', 'twin/twin.js': 'twin/twin.js', 'twin/tour.mjs': 'twin/tour.mjs',
};

// 지난 배포에서 남은 파일이 섞이지 않게 비움 (.vercel 은 Vercel 프로젝트 연결 정보라 그것만 남김).
// 엉뚱한 폴더를 지우지 않게, 비어 있거나 전에 이 스크립트가 만든 폴더(표시 파일 · .vercel 이 있음)만 받음
const MARK = '.readybox-deploy';
const inside = (a, b) => { const r = path.relative(a, b); return !r.startsWith('..') && !path.isAbsolute(r); };
const old = fs.existsSync(OUT) ? fs.readdirSync(OUT) : [];
if (inside(OUT, ROOT) || inside(ROOT, OUT) || (old.length && !old.includes(MARK) && !old.includes('.vercel'))) {
  throw new Error(`배포 폴더로 쓸 수 없음(저장소 안이거나 다른 파일이 든 폴더): ${OUT}`);
}
fs.mkdirSync(OUT, { recursive: true });
for (const name of old) {
  if (name !== '.vercel') fs.rmSync(path.join(OUT, name), { recursive: true, force: true });
}
fs.writeFileSync(path.join(OUT, MARK), '');
fs.writeFileSync(path.join(OUT, '.gitignore'), '.vercel\n');
fs.writeFileSync(path.join(OUT, '.vercelignore'), `${MARK}\n`);   // 표시 파일은 올리지 않음
// 숨김 파일 · 운영체제가 만든 파일은 올리지 않음 (.gitignore 는 이 복사에 적용되지 않으므로 여기서 거름)
const publishable = (src) => { const b = path.basename(src); return !b.startsWith('.') && b !== 'Thumbs.db' && b !== 'desktop.ini'; };
for (const d of DIRS) fs.cpSync(path.join(ROOT, d), path.join(OUT, d), { recursive: true, filter: publishable });
for (const [to, from] of Object.entries(FILES)) {
  fs.mkdirSync(path.dirname(path.join(OUT, to)), { recursive: true });
  fs.copyFileSync(path.join(ROOT, from), path.join(OUT, to));
}
fs.writeFileSync(path.join(OUT, 'ops/config.js'), configJs());
// 서버 함수(api/route.js)를 ES 모듈로 읽게 함, 첫 화면은 서비스 소개(landing)
fs.writeFileSync(path.join(OUT, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2) + '\n');
fs.writeFileSync(path.join(OUT, 'vercel.json'), JSON.stringify({ rewrites: [{ source: '/', destination: '/landing/index.html' }] }, null, 2) + '\n');

const count = fs.readdirSync(OUT, { recursive: true }).filter((f) => fs.statSync(path.join(OUT, f)).isFile()).length;
console.log(`배포 폴더: ${OUT} (파일 ${count}개, 카카오 지도 키 ${process.env.KAKAO_JS_KEY ? '있음' : '없음'})`);
if (DRY) process.exit(0);
execSync(`npx --yes vercel@latest deploy --prod --yes${SCOPE ? ` --scope ${SCOPE}` : ''}`, { cwd: OUT, stdio: 'inherit' });
