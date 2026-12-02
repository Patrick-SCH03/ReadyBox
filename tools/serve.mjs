// 레디박스 로컬 서버: 저장소 폴더를 그대로 내보내고, 키가 있으면 카카오 지도 · 길찾기까지 붙임.
// 화면들이 ../viz/data.js 같은 파일을 서로 읽기 때문에 파일을 바로 여는 대신 http 로 열어야 함.
// 사용: node tools/serve.mjs [포트=8090] [--open]   (npm start, --open 은 서버가 뜬 뒤 브라우저를 엶)
//   /            서비스 소개        /ops/login.html  운영 관리
//   /driver/     배송 기사 앱       /twin/           3D 디지털 트윈
// 설정(.env): KAKAO_JS_KEY 가 있으면 ops/config.js 응답에 채워 카카오맵을 켜고(없으면 그림 지도),
//             KAKAO_REST_KEY 가 있으면 /api/route 가 카카오 길찾기를 중계함(없으면 정류장을 직선으로 이음).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, loadEnv, configJs } from './lib/env.mjs';
import { handle as routeApi } from '../ops/api/route.mjs';

export { ROOT };

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.md': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4',
};
const MAX_BODY = 200000;   // 길찾기 요청 본문 상한 (글자 수)

// POST 본문(JSON)을 읽어 처리 함수에 넘기고 { status, json } 결과를 돌려줌
function postJSON(rq, rs, fn) {
  if (rq.method !== 'POST') { rs.writeHead(405); rs.end(); return; }
  let raw = '';
  rq.on('data', (c) => { raw += c; if (raw.length > MAX_BODY) rq.destroy(); });
  rq.on('end', async () => {
    let body = null;
    try { body = JSON.parse(raw); } catch { /* 처리 함수가 400 으로 답함 */ }
    let r;
    try { r = await fn(body); } catch (e) { r = { status: 500, json: { error: String(e.message || e) } }; }
    rs.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8' });
    rs.end(JSON.stringify(r.json));
  });
}

// 요청 경로 → 내보내도 되는 파일 경로 (안 되면 null).
// 실제 경로로 풀어서 봄: 윈도우는 대소문자 · 짧은 이름(GIT~1) · 끝의 점으로 같은 파일을 다르게 부를 수 있어서 글자만 보면 뚫림.
const ROOT_REAL = fs.realpathSync.native(ROOT);
const BLOCKED = new Set(['_local', 'node_modules']);
function resolveFile(p) {
  let real;
  try { real = fs.realpathSync.native(path.join(ROOT, p)); } catch { return null; }
  const rel = path.relative(ROOT_REAL, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  // 숨김 파일(.env · .git) · 로컬 보관 폴더 · 설치물은 내보내지 않음
  if (rel.split(path.sep).some((s) => s.startsWith('.') || BLOCKED.has(s.toLowerCase()))) return null;
  return fs.statSync(real).isFile() ? real : null;
}

/** 서버를 띄움. port 0 이면 빈 포트를 고름. { srv, url } 을 돌려줌. */
export function serve(port = 0) {
  loadEnv();
  const config = configJs();   // 키 형식이 틀리면 요청을 받기 전에 여기서 알림
  const api = { '/api/route': (body) => routeApi(body, process.env.KAKAO_REST_KEY) };
  return new Promise((resolve) => {
    const srv = http.createServer((rq, rs) => {
      let p0;
      try { p0 = decodeURIComponent(rq.url.split('?')[0]); } catch { rs.writeHead(400); rs.end(); return; }
      if (api[p0]) { postJSON(rq, rs, api[p0]); return; }
      if (p0 === '/ops/config.js') {
        rs.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' });
        rs.end(config);
        return;
      }
      let p = p0 === '/' ? '/landing/index.html' : p0;
      if (p.endsWith('/')) p += 'index.html';
      const f = resolveFile(p);
      if (!f) { rs.writeHead(404); rs.end(); return; }
      const head = { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
      // 범위 요청: 사파리는 영상을 조각으로만 받아서, 이것이 없으면 로컬에서 영상이 안 나옴
      const size = fs.statSync(f).size, m = /^bytes=(\d*)-(\d*)$/.exec(rq.headers.range || '');
      if (m && (m[1] || m[2])) {
        const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
        if (start > end || start >= size) { rs.writeHead(416, { 'Content-Range': `bytes */${size}` }); rs.end(); return; }
        rs.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
        fs.createReadStream(f, { start, end }).pipe(rs);
        return;
      }
      rs.writeHead(200, { ...head, 'Content-Length': size });
      if (rq.method === 'HEAD') { rs.end(); return; }
      fs.createReadStream(f).pipe(rs);
    });
    srv.listen(port, '127.0.0.1', () => resolve({ srv, url: `http://localhost:${srv.address().port}/` }));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const { url } = await serve(Number(args.find((a) => /^\d+$/.test(a)) || 8090));
  if (args.includes('--open')) {
    const [cmd, ...pre] = process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
    spawn(cmd, [...pre, url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
  const has = (k) => (process.env[k] ? '있음' : '없음');
  console.log(`레디박스 로컬 서버 (끄려면 Ctrl+C)
  서비스 소개  ${url}
  운영 관리    ${url}ops/login.html
  기사 앱      ${url}driver/
  3D 트윈      ${url}twin/
  카카오 지도 키 ${has('KAKAO_JS_KEY')} · 길찾기 키 ${has('KAKAO_REST_KEY')}`);
}
