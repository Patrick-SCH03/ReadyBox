// 로컬 서버 단위 시험: 내보내면 안 되는 파일을 막는지, 키를 설정 응답에만 채우는지, 길찾기 중계의 기본 응답
// 실행: node --test tools/test   (npm run test:unit, 브라우저 · 바깥 통신 없이 돎)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// .env 값에 기대지 않게 시험용 값을 먼저 잡아 둠 (loadEnv 는 이미 있는 환경 변수를 덮지 않음)
process.env.KAKAO_JS_KEY = 'testkey123';
process.env.KAKAO_REST_KEY = '';
const { serve, ROOT } = await import('../serve.mjs');
const { srv, url } = await serve(0);
test.after(() => srv.close());

const get = (p, init) => fetch(url.replace(/\/$/, '') + p, init);

test('화면 파일을 내보냄', async () => {
  for (const p of ['/', '/ops/login.html', '/ops/', '/driver/', '/twin/', '/demo/', '/landing/landing.css', '/viz/data.js']) {
    assert.equal((await get(p)).status, 200, p);
  }
  assert.match((await get('/')).headers.get('content-type'), /text\/html/);
});

test('숨김 파일 · 로컬 보관 폴더 · 설치물 · 저장소 밖은 404', async () => {
  const blocked = ['/.env', '/.ENV', '/.env.', '/.env.example', '/.git/config', '/.gitignore', '/_local/', '/_LOCAL/video/package.json',
    '/node_modules/playwright-core/package.json', '/NODE_MODULES/playwright-core/package.json', '/..%2f..%2fpackage.json', '/ops/..%5C..%5C.env', '/없는파일.js'];
  for (const p of blocked) assert.equal((await get(p)).status, 404, p);
});

test('윈도우의 짧은 이름으로도 숨김 폴더에 닿지 않음', { skip: process.platform !== 'win32' }, async () => {
  for (const p of ['/GIT~1/config', '/ENV~1', '/NODE_M~1/playwright-core/package.json', '/_LOCAL~1/']) assert.equal((await get(p)).status, 404, p);
});

test('잘못된 주소 인코딩은 400 (서버가 죽지 않음)', async () => {
  assert.equal((await get('/%E0%A4%A')).status, 400);
  assert.equal((await get('/')).status, 200);
});

test('영상은 범위 요청으로 조각만 받을 수 있음', async () => {
  const p = '/landing/video/how_1.mp4';
  const size = fs.statSync(path.join(ROOT, p)).size;
  const part = await get(p, { headers: { Range: 'bytes=0-99' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 0-99/${size}`);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const tail = await get(p, { headers: { Range: 'bytes=-10' } });
  assert.equal((await tail.arrayBuffer()).byteLength, 10);
  assert.equal((await get(p, { headers: { Range: `bytes=${size}-` } })).status, 416);
  const all = await get(p);
  assert.equal(all.status, 200);
  assert.equal(Number(all.headers.get('content-length')), size);
});

test('카카오 JavaScript 키는 응답에만 채우고 저장소 파일은 빈 채로 둠', async () => {
  const served = await (await get('/ops/config.js')).text();
  assert.match(served, /kakaoJsKey: 'testkey123'/);
  const file = fs.readFileSync(path.join(ROOT, 'ops', 'config.js'), 'utf8');
  assert.match(file, /kakaoJsKey: ''/);
});

test('길찾기 중계: GET 은 405, REST 키가 없으면 501', async () => {
  assert.equal((await get('/api/route')).status, 405);
  const r = await get('/api/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: [[126.65, 37.45], [126.66, 37.45]] }) });
  assert.equal(r.status, 501);
});
