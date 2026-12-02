// 저장소 뿌리 경로와 로컬 설정(.env) 읽기. 서버 · 배포 · 점검 스크립트가 같이 씀.
// 키 · 배포 계정 같은 값은 저장소에 두지 않고 .env(커밋 안 함, 보기는 .env.example)에서만 읽음.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** .env 가 있으면 환경 변수로 올림. 이미 잡혀 있는 환경 변수는 그대로 둠. */
export function loadEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || m[1] in process.env) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

/** ops/config.js 내용에 카카오 JavaScript 키를 채워 돌려줌 (파일은 빈 키 그대로 둠). */
export function configJs(jsKey = process.env.KAKAO_JS_KEY || '') {
  const src = fs.readFileSync(path.join(ROOT, 'ops', 'config.js'), 'utf8');
  if (!/^[0-9a-zA-Z]*$/.test(jsKey)) throw new Error('KAKAO_JS_KEY 형식이 이상함');
  return src.replace(/kakaoJsKey:\s*'[^']*'/, `kakaoJsKey: '${jsKey}'`);
}
