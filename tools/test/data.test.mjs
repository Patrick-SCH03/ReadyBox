// 화면이 같이 읽는 데이터 파일끼리 아귀가 맞는지 보는 시험.
// viz/data.js(모의실험) · viz/stage.js(연출 일정) · ops/routes_data.js(배송 경로)는 따로 만들어지는 파일이라,
// 하나만 다시 만들면 기사 수 · 상자 수 · 시각이 어긋날 수 있음. 브라우저 없이 같은 순서로 읽어 확인함.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, configJs } from '../lib/env.mjs';
import { tourAt, TOUR_LEN } from '../../twin/tour.mjs';

// 브라우저의 window 를 흉내 내어 스크립트를 화면과 같은 순서로 읽음
const win = {};
win.window = win;
const ctx = vm.createContext(win);
for (const f of ['viz/data.js', 'viz/stage.js', 'ops/routes_data.js', 'ops/common.js', 'ops/route.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const D = win.TERMINAL_DATA, RD = win.ROUTE_DATA, RT = win.ROUTES, RBC = win.RBC;
const ND = D.params.drivers;

test('모의실험 데이터: 기사 · 상자 수가 서로 맞음', () => {
  assert.equal(ND, 120);
  const NP = D.parcels.driver.length;
  assert.equal(NP, 25000);
  for (const k of ['release', 'sorted']) assert.equal(D.parcels[k].length, NP, k);
  assert.ok(D.parcels.driver.every((d) => d >= 0 && d < ND));
  assert.equal(D.trunks.count.reduce((a, b) => a + b, 0), NP);
});

test('연출 일정: 기사마다 도착 → 출차 → 복귀 → 2회전 출차 → 끝 순서가 지켜짐', () => {
  const r = D.readybox['17'].drivers;
  assert.equal(D.staged.cells, 20);
  for (let d = 0; d < ND; d++) {
    assert.ok(r.dep1[d] < r.back[d] && r.back[d] <= r.dep2[d] && r.dep2[d] < r.end[d], `기사 ${d}: ${r.dep1[d]} ${r.back[d]} ${r.dep2[d]} ${r.end[d]}`);
    const cell = D.staged.cellOf(d);
    assert.ok(cell >= 0 && cell < D.staged.cells);
  }
});

test('배송 경로: 기사 120명 × 2회전, 순서는 정류장을 한 번씩, 구역은 5개 안', () => {
  assert.equal(RD.drivers.length, ND);
  const [S, W, N, E] = RD.bbox, EDGE = 0.005;   // 도 (약 500m)
  for (let d = 0; d < ND; d++) {
    assert.equal(RD.drivers[d].length, 2);
    for (const T of RD.drivers[d]) {
      assert.equal([...T.o].sort((a, b) => a - b).join(), T.s.map((_, i) => i).join(), `기사 ${d} 순서`);
      assert.ok(T.z.every((z) => z >= 0 && z < 5), `기사 ${d} 구역`);
      // 가장자리 건물은 영역 선을 조금 넘음
      assert.ok(T.s.every(([lat, lng, n]) => lat > S - EDGE && lat < N + EDGE && lng > W - EDGE && lng < E + EDGE && n > 0), `기사 ${d} 정류장 좌표`);
    }
  }
});

test('배송 경로의 상자 수가 모의실험의 기사별 상자 수와 같음', () => {
  const per = new Array(ND).fill(0);
  for (const d of D.parcels.driver) per[d]++;
  for (let d = 0; d < ND; d++) {
    const n = RD.drivers[d].reduce((a, T) => a + T.s.reduce((b, s) => b + s[2], 0), 0);
    assert.equal(n, per[d], `기사 ${d}`);
  }
});

test('차 위치: 출차 전에는 터미널, 배송 중에는 권역 안, 끝난 뒤에는 복귀', () => {
  const r = D.readybox['17'].drivers;
  for (const d of [0, 37, 85, 119]) {
    assert.equal(RT.posAt(d, r.dep1[d] - 1).state, 'term');
    const mid = RT.posAt(d, (r.dep1[d] + r.back[d]) / 2);
    assert.ok(['drive', 'stop'].includes(mid.state));
    assert.ok(mid.x >= 0 && mid.x <= RT.AREA.w && mid.y >= 0 && mid.y <= RT.AREA.h);
    assert.equal(RT.posAt(d, r.end[d] + 1).state, 'home');
  }
});

test('공용 도우미', () => {
  assert.equal(RBC.clock(0), '07:00');
  assert.equal(RBC.clock(-30), '06:30');
  assert.equal(RBC.clock(125.4), '09:05');
  assert.equal(RBC.upper([1, 2, 2, 5], 2), 3);
  assert.equal(RBC.esc('<img src=x onerror="a&b">'), '&lt;img src=x onerror=&quot;a&amp;b&quot;&gt;');
  assert.equal(RBC.cellName(0), 'A1');
  assert.equal(RBC.cellName(19), 'B10');
  assert.equal(RBC.dockOf(0), 'N01');
  assert.equal(RBC.dockOf(119), 'S60');
});

test('둘러보기 각본: 처음부터 끝까지 장면 값이 비지 않음', () => {
  assert.ok(TOUR_LEN > 30);
  for (let s = 0; s <= TOUR_LEN; s += 0.25) {
    const o = tourAt(s);
    assert.ok(Number.isFinite(o.t), `t @${s}`);
    if (o.cam) assert.ok(o.cam.flat().every(Number.isFinite), `cam @${s}`);
    assert.ok(o.capA >= 0 && o.capA <= 1, `capA @${s}`);
  }
});

test('설정 파일에 키를 채우는 자리', () => {
  assert.match(configJs('abc123'), /kakaoJsKey: 'abc123'/);
  assert.match(configJs(''), /kakaoJsKey: ''/);
  assert.throws(() => configJs("x'; alert(1); '"));
});
