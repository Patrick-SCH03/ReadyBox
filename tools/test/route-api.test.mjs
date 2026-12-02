// 길찾기 중계(ops/api/route.mjs) 입력 검사 시험: 카카오를 부르기 전에 걸러야 할 요청을 거르는지
// (키가 남의 길찾기에 쓰이지 않게 하는 검사라, 실수로 풀리면 바로 드러나야 함. 카카오는 실제로 부르지 않음)
import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { handle, allow } from '../../ops/api/route.mjs';

const IN = [[126.65, 37.45], [126.66, 37.455]];   // 서비스 지역(인천 미추홀구 둘레) 안

test('REST 키가 없으면 501', async () => {
  assert.equal((await handle({ points: IN }, '')).status, 501);
  assert.equal((await handle({ points: IN }, undefined)).status, 501);
});

test('점이 없거나 모자라거나 형식이 틀리면 400', async () => {
  for (const body of [null, {}, { points: 'x' }, { points: [] }, { points: [IN[0]] }, { points: [[126.65], IN[1]] }, { points: [['a', 'b'], IN[1]] }, { points: [[126.65, NaN], IN[1]] }]) {
    assert.equal((await handle(body, 'k')).status, 400, JSON.stringify(body));
  }
});

test('서비스 지역 밖 좌표는 400', async () => {
  assert.equal((await handle({ points: [[127.03, 37.5], [127.04, 37.5]] }, 'k')).status, 400);   // 서울 강남
  assert.equal((await handle({ points: [IN[0], [129.07, 35.18]] }, 'k')).status, 400);            // 부산
});

test('점 수 상한: 경로 40개, 시간표 20개', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => [126.65 + (i % 50) * 0.0001, 37.45]);
  assert.equal((await handle({ points: many(41) }, 'k')).status, 400);
  assert.equal((await handle({ mode: 'matrix', points: many(21) }, 'k')).status, 400);
});

test('요청 빈도 상한: 한 요청자는 1분에 120번, 1분이 지나면 다시 받음', () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 120; i++) assert.equal(allow('시험-요청자', t0 + i), true, `요청 ${i + 1}`);
  assert.equal(allow('시험-요청자', t0 + 200), false);
  assert.equal(allow('다른-요청자', t0 + 200), true);
  assert.equal(allow('시험-요청자', t0 + 60_000 + 200), true);
});

// Vercel 서버 함수 껍데기: 요청 · 응답을 흉내 내어 부름
function call(req) {
  return new Promise((resolve) => {
    const res = { status(c) { this.code = c; return this; }, json(j) { resolve({ status: this.code, json: j }); } };
    handler({ method: 'POST', headers: {}, body: null, ...req }, res);
  });
}

test('서버 함수: POST 만 받음', async () => {
  assert.equal((await call({ method: 'GET' })).status, 405);
});

test('서버 함수: 다른 사이트에서 온 브라우저 요청은 403, 같은 주소 · Origin 없는 요청은 통과', async () => {
  const saved = process.env.KAKAO_REST_KEY;
  process.env.KAKAO_REST_KEY = '';   // 통과한 요청이 카카오까지 가지 않고 501 에서 멈추게
  try {
    assert.equal((await call({ headers: { host: 'readybox.example', origin: 'https://evil.example' } })).status, 403);
    assert.equal((await call({ headers: { host: 'readybox.example', origin: 'https://readybox.example' } })).status, 501);
    assert.equal((await call({ headers: { host: 'internal', 'x-forwarded-host': 'readybox.example', origin: 'https://readybox.example' } })).status, 501);
    assert.equal((await call({ headers: { host: 'readybox.example' } })).status, 501);
  } finally {
    if (saved === undefined) delete process.env.KAKAO_REST_KEY; else process.env.KAKAO_REST_KEY = saved;
  }
});
