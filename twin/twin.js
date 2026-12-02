// 레디박스 디지털 트윈: sim/terminal_sim.py 결과(viz/data.js)로 가상 서브터미널의 하루를 3D로 재생함.
// 시간 단위는 분, 07:00 이 0분. 현행(기사가 레일에서 골라 실음)과 레디박스(카세트에 미리 담아 둠)를 바꿔 보거나 나란히 봄.
// 상자·로봇의 세부 움직임은 시뮬레이션 시각(도착·분류·적재·담기·출차)에 맞춰 채워 넣은 연출임.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { tourAt, TOUR_LEN, TOUR_SHOTS } from './tour.mjs';

const D = window.TERMINAL_DATA;
const NP = D.parcels.driver.length;          // 25,000
const ND = D.params.drivers;                 // 120
const NT = D.trunks.wave.length;             // 17
const T0 = -30, T1 = 990;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
const hash = (i, k = 0) => { let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(k + 7, 0xc2b2ae35); x ^= x >>> 13; x = Math.imul(x, 0x27d4eb2d); return ((x ^ (x >>> 15)) >>> 0) / 4294967296; };
const clock = (m) => { const v = Math.round(7 * 60 + m); const h = Math.floor(v / 60), mm = ((v % 60) + 60) % 60; return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
function upper(a, t) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m; } return lo; }

// =====================================================================
// 배치 (단위 m). 건물 x -95~95, z -25~25. 분류 라인은 z=0, 탑차 자리는 양쪽 60개씩
// =====================================================================
const BAY0 = -73.75, PITCH = 2.5, VAN_REAR = 12.2, LINE_Y = 0.9;
const DOCK_Z = [-7, 0, 7];
// 간선 하차 도크: 짐칸 바닥 높이, 작업대 범위(x), 컨베이어 벨트 높이, 경사 벨트가 분류 라인에 닿는 x
const BED = 1.17, DECK_X0 = -95.25, DECK_X1 = -92.9, BELT_Y = BED + 0.48, INC_X1 = -90.95;
const side = (d) => (d < ND / 2 ? 1 : -1);
const bayX = (d) => BAY0 + (d % (ND / 2)) * PITCH;
const cellOf = (d) => (d < ND / 2 ? 0 : 10) + Math.floor((d % (ND / 2)) / 6);   // 0~19
const cellName = (c) => (c < 10 ? 'A' : 'B') + ((c % 10) + 1);
const cellX = (c) => BAY0 + (c % 10) * 6 * PITCH + 2.5 * PITCH;                 // 셀 가운데 x
const cellS = (c) => (c < 10 ? 1 : -1);
const CAS_P = 0.56;                           // 카세트 사이 간격: 다섯 개가 틈 없이 붙어 한 묶음
const casZ = (k) => 3.5 + k * CAS_P;         // k=4 가 바깥쪽(탑차 쪽) = 구역 5
const CAS_REST = 0.30, CAS_UP = 0.96;        // 묶음 높이: 셀 바닥에 서 있을 때 · 출고대 레일과 짐칸 바닥에 얹혔을 때
const STAGE_Z = 11.35 - 2 * CAS_P;           // 출고대에 섰을 때 묶음 가운데(z). 도크 문 바로 안쪽

// =====================================================================
// 데이터 미리 계산
// =====================================================================
const P = D.parcels;
let FILL = '17';
const LINE_SPEED = 72;                         // 라인 위 이동 m/분 (연출)
const arriveV = new Float64Array(NP);          // 상자가 기사 자리 / 셀 앞에 닿는 시각 (연출)
const travel = new Float64Array(NP);
const pDock = new Int8Array(NP);
for (let i = 0; i < NP; i++) {
  const d = P.driver[i], k = i % 3;
  pDock[i] = k;
  const L = 6 + Math.abs(DOCK_Z[k]) + (bayX(d) + 88) + 7;
  travel[i] = L / LINE_SPEED;
  arriveV[i] = P.release[i] + travel[i];
}
const byRelease = Array.from({ length: NP }, (_, i) => i).sort((a, b) => P.release[a] - P.release[b]);
const relSorted = Float64Array.from(byRelease, (i) => P.release[i]);
const maxTravel = Math.max(...travel);

// 기사별 시각 배열 (정렬)
const perDriver = (vals, filter = () => true) => {
  const out = Array.from({ length: ND }, () => []);
  for (let i = 0; i < NP; i++) if (filter(i)) out[P.driver[i]].push(vals[i]);
  return out.map((a) => Float64Array.from(a).sort());
};
const curArr = perDriver(arriveV), curLoad = perDriver(P.loaded);
const RB = {};
for (const k of Object.keys(D.readybox)) {
  const f = D.readybox[k].filled;
  const cellArr = Array.from({ length: 20 }, () => []), cellFill = Array.from({ length: 20 }, () => []);
  for (let i = 0; i < NP; i++) { const c = cellOf(P.driver[i]); cellArr[c].push(arriveV[i]); cellFill[c].push(f[i]); }
  const act = Array.from({ length: 20 }, () => new Uint16Array(T1 - T0 + 2));
  for (let i = 0; i < NP; i++) { const m = Math.floor(f[i]) - T0; if (m >= 0 && m < act[0].length) act[cellOf(P.driver[i])][m]++; }
  RB[k] = {
    rows: D.readybox[k].drivers,
    trip1: perDriver(f, (i) => P.wave[i] < 1), trip2: perDriver(f, (i) => P.wave[i] >= 1),
    cellArr: cellArr.map((a) => Float64Array.from(a).sort()), cellFill: cellFill.map((a) => Float64Array.from(a).sort()),
    act, filledAll: Float64Array.from(f).sort(), summary: D.readybox[k].summary,
  };
}
const rowsOf = (mode) => (mode === 'current' ? D.current.drivers : RB[FILL].rows);
function atTerminal(rows, d, t) { return (t >= rows.arrive[d] && t < rows.dep1[d]) || (t >= rows.back[d] && t < rows.dep2[d]); }

// =====================================================================
// 렌더러와 장면
// =====================================================================
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
// ?rec=1&w=1600&dpr=1 처럼 녹화 화면 폭·배율을 줄이면 가볍게 그림 (운영 화면 CCTV 용)
const QS = new URLSearchParams(location.search), REC_W = Number(QS.get('w')) || 1920, REC_DPR = Number(QS.get('dpr'));
renderer.setPixelRatio(REC_DPR > 0 ? REC_DPR : Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.setScissorTest(true);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#cdd5de');
scene.fog = new THREE.Fog('#cdd5de', 220, 520);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(renderer), 0.04).texture;
const hemi = new THREE.HemisphereLight('#ffffff', '#9aa5b1', 0.5); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff6e8', 2.2);
sun.position.set(60, 120, 70); sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 70, bottom: -70, near: 10, far: 400 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;
scene.add(sun);

const camera = new THREE.PerspectiveCamera(40, 1, 0.3, 1200);
const cctvCam = new THREE.PerspectiveCamera(58, 16 / 9, 0.3, 300);
cctvCam.position.set(-52.5, 7.6, -1.6); cctvCam.lookAt(-52.5, 0.6, 5.2);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495;

// =====================================================================
// 재질·기하 도우미
// =====================================================================
const std = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75, metalness: 0.05 }, o));
const VCOL = std('#ffffff', { vertexColors: true, roughness: 0.6, metalness: 0.12 });
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CY = (r, h, s = 14) => new THREE.CylinderGeometry(r, r, h, s);
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
const merge = (parts) => mergeGeometries(parts, false);
function mesh(geo, mat = VCOL, shadow = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m; }
function inst(geo, mat, n, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = shadow; m.receiveShadow = true;
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; scene.add(m); return m;
}
function texCanvas(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function noiseFill(x, w, h, base, n, a) { x.fillStyle = base; x.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { x.fillStyle = `rgba(0,0,0,${hash(i, 1) * a})`; x.fillRect(hash(i, 2) * w, hash(i, 3) * h, 2, 2); } }
function label(text, size, bg = '#1e3a8a', fg = '#ffffff') {
  const font = 64, pad = 22;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  x.font = `700 ${font}px "Pretendard","Malgun Gothic",sans-serif`;
  const w = Math.ceil(x.measureText(text).width) + pad * 2, h = font + pad * 2;
  c.width = w; c.height = h; x.font = `700 ${font}px "Pretendard","Malgun Gothic",sans-serif`;
  x.fillStyle = bg; x.beginPath(); x.roundRect(0, 0, w, h, 18); x.fill();
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true }));
  s.scale.set(size * w / h, size, 1); s.renderOrder = 10; scene.add(s); return s;
}
const L = { roof: [], trucks: [], vans: [], people: [], parcels: [], robots: [], labels: [], cur: [], rb: [], outside: [], apron: [], zones: [] };

// =====================================================================
// 정적 환경: 벽으로 둘러싼 실내 터미널. 분류·담기는 안에서 하고, 탑차는 벽의 도크 문 밖에 댐
// =====================================================================
const ROOF_Y = 8.65, WALL_Z = 12.0, DOOR_W = 2.1, DOOR_H = 3.0;
const groundTex = texCanvas(512, 512, (x, w, h) => noiseFill(x, w, h, '#8e979f', 3000, 0.07), [120, 120]);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), std('#ffffff', { map: groundTex, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
function apronTex0() { return texCanvas(512, 512, (x, w, h) => noiseFill(x, w, h, '#8f979f', 2500, 0.06), [40, 4]); }
const slabTex = texCanvas(512, 512, (x, w, h) => { noiseFill(x, w, h, '#c9cfd6', 2500, 0.05); x.strokeStyle = 'rgba(70,80,95,0.14)'; x.lineWidth = 2; x.strokeRect(0, 0, w, h); }, [38, 8]);
mesh(B(191, 0.12, 2 * WALL_Z), std('#ffffff', { map: slabTex, roughness: 0.8 }), false).position.set(0, 0.06, 0);
for (const s of [1, -1]) { const a = mesh(B(192, 0.06, 16), std('#ffffff', { map: apronTex0(), roughness: 0.9 }), false); a.position.set(0, 0.03, s * (WALL_Z + 8)); L.apron.push(a); }
const apronTex = apronTex0();
{ const a = mesh(B(70, 0.08, 64), std('#ffffff', { map: apronTex, roughness: 0.9 }), false); a.position.set(-130, 0.04, 0); L.apron.push(a); }

// 바닥 표시: 안전선, 탑차 자리선·번호, 바깥 차로
{
  const g = [];
  for (const s of [1, -1]) {
    g.push(part(B(172, 0.012, 0.1), '#f8fafc', 1, 0.13, s * 1.15));
    g.push(part(B(150, 0.012, 0.12), '#facc15', 0, 0.13, s * 7.9));
    for (let i = 0; i <= ND / 2; i++) g.push(part(B(0.1, 0.012, 5.6), '#facc15', BAY0 - PITCH / 2 + i * PITCH, 0.13, s * 14.8));
    for (let x = -84; x < 84; x += 6) g.push(part(B(3, 0.012, 0.15), '#f8fafc', x, 0.13, s * 24));
  }
  for (let i = 0; i <= 6; i++) g.push(part(B(14, 0.012, 0.15), '#f8fafc', -156, 0.09, -32.1 + i * 4.2));
  mesh(merge(g), VCOL, false);
  for (const s of [1, -1]) {
    const t = texCanvas(8192, 128, (x, w, h) => {
      x.clearRect(0, 0, w, h); x.fillStyle = '#334155'; x.font = '700 54px "Pretendard","Malgun Gothic",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let j = 0; j < ND / 2; j++) x.fillText((s > 0 ? 'N' : 'S') + String(j + 1).padStart(2, '0'), (j + 0.5) / (ND / 2) * w, h / 2);
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(150, 2.4), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    p.rotation.x = -Math.PI / 2; p.position.set(0, 0.14, s * 18.6); scene.add(p);
  }
}

// 건물: 벽으로 둘러싼 실내. 남북 벽에는 탑차 자리마다 도크 문, 서쪽 벽에는 간선 하차 문 3개
{
  const wall = '#dde3ea', g = [];
  for (const s of [1, -1]) {
    const z = s * WALL_Z;
    // 문 사이 기둥과 문 위 벽
    g.push(part(B(BAY0 - PITCH / 2 + 95.3, ROOF_Y, 0.22), wall, (-95.3 + BAY0 - PITCH / 2) / 2, ROOF_Y / 2, z));
    g.push(part(B(95.3 - (BAY0 + (ND / 2 - 0.5) * PITCH), ROOF_Y, 0.22), wall, (95.3 + BAY0 + (ND / 2 - 0.5) * PITCH) / 2, ROOF_Y / 2, z));
    for (let j = 0; j <= ND / 2; j++) g.push(part(B(PITCH - DOOR_W, DOOR_H, 0.22), wall, BAY0 - PITCH / 2 + j * PITCH, DOOR_H / 2, z));
    g.push(part(B(150, ROOF_Y - DOOR_H, 0.22), wall, 0, (ROOF_Y + DOOR_H) / 2, z));
    g.push(part(B(190.8, 0.45, 0.04), '#2563eb', 0, ROOF_Y - 1.3, s * (WALL_Z + 0.13)));
    for (let j = 0; j < ND / 2; j++) {
      const x = BAY0 + j * PITCH;
      g.push(part(B(DOOR_W + 0.1, 0.34, 0.34), '#9aa5b1', x, DOOR_H + 0.2, s * (WALL_Z - 0.3)));     // 셔터 말림 통
      for (const sx of [-1, 1]) g.push(part(B(0.12, DOOR_H - 0.6, 0.28), '#1f2937', x + sx * (DOOR_W / 2 - 0.02), 0.6 + (DOOR_H - 0.6) / 2, s * (WALL_Z + 0.24)));   // 도크 실
      g.push(part(B(DOOR_W - 0.3, 0.14, 0.24), '#111827', x, 0.75, s * (WALL_Z + 0.22)));          // 범퍼
    }
  }
  // 서쪽 벽: 간선 하차 문
  const WD = 3.2, WH = 4.2, wz = [-WALL_Z, ...[...DOCK_Z].sort((a, b) => a - b).flatMap((z) => [z - WD / 2, z + WD / 2]), WALL_Z];
  for (let i = 0; i < wz.length; i += 2) g.push(part(B(0.22, ROOF_Y, wz[i + 1] - wz[i]), wall, -95.3, ROOF_Y / 2, (wz[i] + wz[i + 1]) / 2));
  for (const z of DOCK_Z) g.push(part(B(0.22, ROOF_Y - WH, WD), wall, -95.3, (ROOF_Y + WH) / 2, z));
  g.push(part(B(0.22, ROOF_Y, 2 * WALL_Z), wall, 95.3, ROOF_Y / 2, 0));
  L.walls = [mesh(merge(g))];
  for (const s of [1, -1]) {   // 벽 간판
    const t = texCanvas(2048, 256, (x, w, h) => { x.fillStyle = '#1e3a8a'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffffff'; x.font = '800 150px "Pretendard","Malgun Gothic",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('READYBOX 서브터미널', w / 2, h / 2 + 8); });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.75), new THREE.MeshBasicMaterial({ map: t }));
    p.position.set(-40, ROOF_Y - 2.6, s * (WALL_Z + 0.15)); if (s < 0) p.rotation.y = Math.PI; scene.add(p);
  }
}
// 도크 셔터: 탑차가 문에 붙어 있을 때만 올라감
const shutterTex = texCanvas(64, 256, (x, w, h) => { x.fillStyle = '#cfd6de'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(70,80,95,0.25)'; for (let y = 0; y < h; y += 12) x.fillRect(0, y, w, 2); });
const shutters = inst(B(DOOR_W, DOOR_H, 0.05), std('#ffffff', { map: shutterTex, roughness: 0.5, metalness: 0.4 }), ND, false);

// 지붕: 아래에서는 트러스·조명, 밖에서 내려다보면 반투명해져 안이 보임
const roofMat = std('#dfe4ea', { transparent: true, opacity: 0.97, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false });
{
  const panel = mesh(B(191.2, 0.14, 2 * WALL_Z + 0.6), roofMat, false); panel.position.set(0, ROOF_Y + 0.2, 0); L.roof.push(panel);
  const g = [];
  for (let x = -90; x <= 90; x += 10) g.push(part(B(0.3, 0.8, 2 * WALL_Z), '#8a96a5', x, ROOF_Y - 0.25, 0));
  for (const z of [-11, -6, 0, 6, 11]) g.push(part(B(190, 0.18, 0.18), '#8a96a5', 0, ROOF_Y - 0.05, z));
  L.roof.push(mesh(merge(g), VCOL, false));
  const lg = [];
  for (let x = -86; x <= 86; x += 5) for (const z of [-9, -3, 3, 9]) lg.push(part(B(1.4, 0.06, 0.22), '#ffffff', x, ROOF_Y - 0.7, z));
  L.roof.push(mesh(merge(lg), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff9ee', emissiveIntensity: 1.4 }), false));
}

// 분류 라인: 본선을 따라 휠 분기, 간선 하차 컨베이어.
// 현행은 합류한 본선 머리에 ITS 스캐너 하나, 레디박스는 도크마다 스캔 터널(합류 전에 읽어 한 점에 몰리지 않음)
{
  const g = [];
  g.push(part(B(174, 0.1, 1.0), '#3f4753', 1, LINE_Y - 0.05, 0));
  for (const s of [1, -1]) g.push(part(B(174, 0.12, 0.06), '#a3adba', 1, LINE_Y + 0.02, s * 0.53));
  for (let x = -86; x <= 88; x += 3) for (const s of [1, -1]) g.push(part(B(0.08, LINE_Y - 0.1, 0.08), '#64748b', x, (LINE_Y - 0.1) / 2, s * 0.45));
  g.push(part(B(1.0, 0.1, 15), '#3f4753', -88, LINE_Y - 0.05, 0));
  for (const z of DOCK_Z) g.push(part(B(6.2, 0.1, 0.9), '#3f4753', -91.5, LINE_Y - 0.05, z));
  // 휠 분기: 탑차 자리마다 본선 양쪽에 작은 휠 유닛 (기존 설비)
  for (let j = 0; j < ND / 2; j++) for (const s of [1, -1]) g.push(part(B(0.7, 0.06, 0.42), '#1f2937', BAY0 + j * PITCH, LINE_Y + 0.01, s * 0.27));
  mesh(merge(g));
  // 현행: 합류한 본선 위 ITS 스캐너 하나
  const its = [];
  for (const s of [1, -1]) its.push(part(B(0.5, 2.2, 0.3), '#e2e8f0', -82, 1.1, s * 0.85));
  its.push(part(B(0.9, 0.5, 2.0), '#e2e8f0', -82, 2.3, 0)); its.push(part(B(0.95, 0.12, 2.05), '#2563eb', -82, 2.6, 0));
  L.cur.push(mesh(merge(its)));
  const scan = mesh(B(0.04, 0.02, 1.0), new THREE.MeshBasicMaterial({ color: '#ef4444' }), false); scan.position.set(-82, 2.05, 0); L.cur.push(scan);
  // 레디박스: 도크마다 스캔 터널, 합류 줄 옆 예외 레인(대형·파손주의·판독 실패를 사람 1명이 처리)
  const tun = [];
  for (const z of DOCK_Z) {
    for (const s of [1, -1]) tun.push(part(B(0.35, 1.95, 0.22), '#e2e8f0', -90.4, 0.98, z + s * 0.66));
    tun.push(part(B(1.5, 0.5, 1.6), '#e2e8f0', -90.4, 2.12, z)); tun.push(part(B(1.55, 0.1, 1.65), '#3b4fd8', -90.4, 2.4, z));
  }
  // 도크 높이 작업대(짐칸 바닥과 같은 높이): 하차 로봇이 여기서 짐칸으로 들어감. 텔레스코픽 컨베이어는 경사 벨트로 분류 라인에 이어짐
  for (const z of DOCK_Z) {
    tun.push(part(B(DECK_X1 - DECK_X0, 0.12, 2.9), '#aab4c2', (DECK_X0 + DECK_X1) / 2, BED - 0.06, z));
    tun.push(part(B(DECK_X1 - DECK_X0, 0.05, 0.1), '#facc15', (DECK_X0 + DECK_X1) / 2, BED + 0.025, z + 1.4)); tun.push(part(B(DECK_X1 - DECK_X0, 0.05, 0.1), '#facc15', (DECK_X0 + DECK_X1) / 2, BED + 0.025, z - 1.4));
    for (const x of [DECK_X0 + 0.15, DECK_X1 - 0.15]) for (const sz of [-1, 1]) tun.push(part(B(0.12, BED - 0.12, 0.12), '#64748b', x, (BED - 0.12) / 2, z + sz * 1.3));
    for (const sz of [-1, 1]) { tun.push(part(B(DECK_X1 - DECK_X0, 0.05, 0.05), '#facc15', (DECK_X0 + DECK_X1) / 2, BED + 1.0, z + sz * 1.42)); for (const x of [DECK_X0 + 0.1, (DECK_X0 + DECK_X1) / 2, DECK_X1 - 0.1]) tun.push(part(B(0.05, 1.0, 0.05), '#facc15', x, BED + 0.5, z + sz * 1.42)); }
    const run = INC_X1 - DECK_X1, drop = BELT_Y - LINE_Y, len = Math.hypot(run, drop), ang = -Math.atan2(drop, run);
    tun.push(part(B(len, 0.1, 0.85), '#3f4753', (DECK_X1 + INC_X1) / 2, (BELT_Y + LINE_Y) / 2 - 0.05, z, 0, 0, ang));
    for (const sz of [-1, 1]) tun.push(part(B(len, 0.14, 0.05), '#a3adba', (DECK_X1 + INC_X1) / 2, (BELT_Y + LINE_Y) / 2 + 0.02, z + sz * 0.45, 0, 0, ang));
    tun.push(part(B(0.5, BELT_Y - BED - 0.1, 0.7), '#64748b', DECK_X1 - 0.3, BED + (BELT_Y - BED - 0.1) / 2, z));   // 컨베이어 뿌리 받침
  }
  tun.push(part(B(0.9, 0.1, 3.2), '#3f4753', -86.6, LINE_Y - 0.05, -10.0));
  for (const z of [-8.6, -11.4]) for (const x of [-87, -86.2]) tun.push(part(B(0.08, LINE_Y - 0.1, 0.08), '#64748b', x, (LINE_Y - 0.1) / 2, z));
  tun.push(part(B(1.4, 0.06, 1.0), '#cbd5e1', -86.6, 0.78, -12.2));
  L.rb.push(mesh(merge(tun)));
  const scanRb = mesh(B(0.04, 0.02, 0.9), new THREE.MeshBasicMaterial({ color: '#ef4444' }), false);
  DOCK_Z.forEach((z) => { const m = scanRb.clone(); m.position.set(-90.4, 1.85, z); scene.add(m); L.rb.push(m); });
  scanRb.visible = false;
  L.labels.push(label('ITS 스캐너', 0.9), label('간선 하차 1', 0.6), label('간선 하차 2', 0.6), label('간선 하차 3', 0.6));
  L.labels[0].position.set(-82, 3.6, 0); L.cur.push(L.labels[0]);
  for (const [txt, x, y, z] of [['도크별 스캔 터널', -90.4, 3.3, -9.6], ['예외 레인 (사람 1명)', -86.6, 2.4, -13.4]]) { const l = label(txt, 0.75); l.position.set(x, y, z); L.labels.push(l); L.rb.push(l); }
  DOCK_Z.forEach((z, k) => L.labels[k + 1].position.set(-93, 4.4, z));
  const wl = label('휠 분기: 자리마다 레인으로 보냄', 0.8); wl.position.set(-60, 2.6, 0); L.labels.push(wl);
}

// 현행 전용: 휠 분기에서 기사 자리까지 가는 짧은 롤러 레인
{
  const g = [];
  for (let j = 0; j < ND / 2; j++) for (const s of [1, -1]) {
    const x = BAY0 + j * PITCH - 0.45;
    g.push(part(B(0.62, 0.08, 6.6), '#94a3b8', x, 0.72, s * 4.2));
    for (const sz of [-1, 1]) g.push(part(B(0.05, 0.7, 0.05), '#64748b', x, 0.35, s * (4.2 + sz * 3)));
  }
  L.cur.push(mesh(merge(g)));
}

// 바깥: 울타리, 정문, 도로, 직원 주차장, 가로등, 나무
{
  const g = [];
  g.push(part(B(900, 0.02, 10), '#6b737c', 0, 0.02, 52));
  for (let x = -440; x < 440; x += 8) g.push(part(B(3.5, 0.025, 0.2), '#f8fafc', x, 0.04, 52));
  for (const [a, b, z] of [[-165, -128, 45], [-112, 125, 45], [-165, 125, -45]]) {
    g.push(part(B(b - a, 1.8, 0.05), '#94a3b8', (a + b) / 2, 0.9, z));
    for (let x = a; x <= b; x += 3) g.push(part(B(0.08, 2.0, 0.08), '#64748b', x, 1.0, z));
  }
  for (const [x, a, b] of [[-165, -45, 45], [125, -45, 45]]) { g.push(part(B(0.05, 1.8, b - a), '#94a3b8', x, 0.9, (a + b) / 2)); for (let z = a; z <= b; z += 3) g.push(part(B(0.08, 2.0, 0.08), '#64748b', x, 1.0, z)); }
  g.push(part(B(4, 3.0, 3), '#e2e8f0', -120, 1.5, 41)); g.push(part(B(4.6, 0.3, 3.6), '#2563eb', -120, 3.15, 41));
  g.push(part(B(26, 0.06, 30), '#b9c0c8', 110, 0.04, 26));
  const cars = ['#f8fafc', '#334155', '#94a3b8', '#1e3a8a', '#b91c1c'];
  for (let i = 0; i < 16; i++) { const x = 100 + (i % 8) * 2.8, z = i < 8 ? 18 : 32; g.push(part(B(1.8, 1.4, 4.4), cars[i % 5], x, 0.75, z)); g.push(part(B(1.6, 0.5, 2.2), '#0f172a', x, 1.5, z)); }
  for (const s of [1, -1]) for (let x = -85; x <= 85; x += 17) { g.push(part(CY(0.1, 7, 8), '#64748b', x, 3.5, s * 34)); g.push(part(B(1.2, 0.15, 0.4), '#e2e8f0', x, 7, s * 33.6)); }
  for (let i = 0; i < 70; i++) {
    const x = -300 + i * 9 + hash(i) * 3, z = i % 2 ? 60 : -52 - hash(i, 2) * 4;
    g.push(part(CY(0.18, 2.4, 8), '#6b4f35', x, 1.2, z)); g.push(part(new THREE.SphereGeometry(1.9, 10, 8), i % 3 ? '#5f9a55' : '#4f8a4a', x, 3.6, z));
  }
  L.outside.push(mesh(merge(g)));
  L.labels.push(label('정문', 0.8, '#475569'));
  L.labels[L.labels.length - 1].position.set(-120, 4.8, 41);
}

// =====================================================================
// 영상용 시네마 모드: 어두운 배경, 건물 테두리, 공정 구역 이름표, 옆면을 잘라 낸 탑차
// =====================================================================
const outline = (() => {
  const g = [], y = 0.16, c = '#facc15', X = 96, Z = WALL_Z + 0.6;
  for (const z of [-Z, Z]) g.push(part(B(2 * X, 0.04, 0.18), c, 0, y, z));
  for (const x of [-X, X]) g.push(part(B(0.18, 0.04, 2 * Z), c, x, y, 0));
  const m = new THREE.Mesh(merge(g), new THREE.MeshBasicMaterial({ vertexColors: true })); m.visible = false; scene.add(m); return m;
})();
for (const [txt, x, y, z] of [['하차 · 스캔', -78, 13, 0], ['셀 · Sort-to-Spot', -30, 13, 0], ['출고 · 도크 문', 25, 10, 18]]) {
  const l = label(txt, 5.5, '#facc15', '#111827'); l.position.set(x, y, z); l.visible = false; L.zones.push(l);
}
const vanCutGeo = (() => {   // 옆면(+x)을 떼어 낸 1톤 탑차: 바닥은 무빙 플로어(초록 판)
  const g = [], W = 1.67, Lb = 2.83, H = 1.81, Y = 0.8;
  g.push(part(B(1.4, 0.2, 4.4), '#1f2937', 0, 0.6, 2.2));
  g.push(part(B(W, 0.08, Lb), '#15803d', 0, Y - 0.04, Lb / 2));
  for (let i = 0; i < 8; i++) g.push(part(B(0.012, 0.01, Lb), '#0f5132', -W / 2 + (i + 0.5) * W / 8, Y + 0.002, Lb / 2));
  g.push(part(B(0.05, H, Lb), '#e2e8f0', -W / 2 - 0.02, Y + H / 2, Lb / 2));
  g.push(part(B(W + 0.1, 0.05, Lb), '#f8fafc', 0, Y + H, Lb / 2));
  g.push(part(B(W + 0.1, H, 0.05), '#f1f5f9', 0, Y + H / 2, Lb));
  g.push(part(B(0.06, H, 0.06), '#94a3b8', W / 2 + 0.03, Y + H / 2, 0.03));
  g.push(part(B(0.06, H, 0.06), '#94a3b8', W / 2 + 0.03, Y + H / 2, Lb - 0.03));
  g.push(part(B(0.03, 0.2, Lb - 0.3), '#2563eb', -W / 2 - 0.06, Y + 0.55, Lb / 2));
  g.push(part(B(W + 0.05, 1.5, 1.45), '#f1f5f9', 0, 1.22, Lb + 0.8));
  g.push(part(B(W - 0.15, 0.55, 0.04), '#0f172a', 0, 1.6, Lb + 1.53));
  for (const sx of [-1, 1]) g.push(part(B(0.04, 0.45, 0.7), '#0f172a', sx * (W / 2 + 0.03), 1.6, Lb + 0.95));
  for (const sx of [-1, 1]) for (const z of [0.55, Lb + 0.75]) g.push(part(CY(0.33, 0.24, 16), '#111827', sx * 0.74, 0.33, z, 0, 0, Math.PI / 2));
  return merge(g);
})();
const vanCut = mesh(vanCutGeo); vanCut.visible = false;
let FOCUS = -1;   // 단면으로 볼 기사: 그 기사 탑차를 잘라 보이고, 카메라 쪽 이웃 자리는 비움
const LOOKS = {
  day: { bg: '#cdd5de', near: 220, far: 520, ground: '#ffffff', apron: '#ffffff', hemi: 0.5, exp: 1.0, out: true },
  cine: { bg: '#15181c', near: 170, far: 430, ground: '#3b4047', apron: '#5c636b', hemi: 0.34, exp: 1.1, out: false },
};
function setLook(k) {
  const o = LOOKS[k] || LOOKS.day;
  scene.background.set(o.bg); scene.fog.color.set(o.bg); scene.fog.near = o.near; scene.fog.far = o.far;
  ground.material.color.set(o.ground); for (const a of L.apron) a.material.color.set(o.apron);
  hemi.intensity = o.hemi; renderer.toneMappingExposure = o.exp;
  for (const m of L.outside) m.visible = o.out;
  outline.visible = k === 'cine';
}

// =====================================================================
// 레디박스 설비: 셀 격자, 가지 컨베이어, 출고대 롤러
// =====================================================================
{
  const g = [], rail = '#9aa6b5', RY = 2.35;
  for (let c = 0; c < 20; c++) {
    const cx = cellX(c), s = cellS(c), x0 = cx - 7.5, x1 = cx + 7.5;
    const zA = 1.3, zB = 6.6;
    for (let i = 0; i <= 6; i++) g.push(part(B(0.07, 0.07, zB - zA), rail, x0 + i * PITCH, RY, s * (zA + zB) / 2));
    for (const z of [zA, 2.85, ...[0, 1, 2, 3].map((k) => casZ(k) + CAS_P / 2), zB]) g.push(part(B(15, 0.07, 0.07), rail, cx, RY, s * z));
    for (const x of [x0, cx, x1]) for (const z of [zA, zB]) g.push(part(B(0.1, RY, 0.1), rail, x, RY / 2, s * z));
    g.push(part(B(15, 1.18, 1.35), '#a3adba', cx, 0.59, s * 2.1));          // 임시 보관 컨베이어 (상자를 흡착 팔 앞으로 보냄)
    g.push(part(B(15, 0.04, 1.35), '#3f4753', cx, 1.2, s * 2.1));
    g.push(part(B(0.8, 0.1, 1.0), '#3f4753', cx - 3, 1.05, s * 0.95, -s * 0.32)); // 라인 → 보관대 경사 가지
    for (let i = 0; i < 6; i++) {                                              // 출고대: 양옆 롤러 레일. 묶음 다리가 레일에 얹히고, 그 사이로 AMR 이 드나듦
      const x = x0 + PITCH / 2 + i * PITCH;
      for (const sx of [-1, 1]) {
        g.push(part(B(0.12, 0.72, 3.3), '#cbd5e1', x + sx * 0.78, 0.48, s * 10.0));
        for (let r = 0; r < 10; r++) g.push(part(CY(0.035, 0.14, 8), '#94a3b8', x + sx * 0.78, 0.84, s * (8.55 + r * 0.33), 0, 0, Math.PI / 2));
      }
    }
    for (const z of [6.85, 8.15]) g.push(part(B(15, 0.012, 0.08), '#3b82f6', cx, 0.13, s * z));   // AMR 통로 표시
  }
  const m = mesh(merge(g)); L.rb.push(m);
}
const cellLabels = [];
for (let c = 0; c < 20; c++) { const s = label(`셀 ${cellName(c)}`, 0.85); s.position.set(cellX(c), 3.4, cellS(c) * 4.6); cellLabels.push(s); L.labels.push(s); L.rb.push(s); }
const bayLabel = [label('출고대 · AMR 이송 · 무빙 플로어 상차 (북)', 0.9, '#0f766e'), label('출고대 · AMR 이송 · 무빙 플로어 상차 (남)', 0.9, '#0f766e')];
bayLabel[0].position.set(0, 2.6, 10.2); bayLabel[1].position.set(0, 2.6, -10.2); bayLabel.forEach((l) => { L.labels.push(l); L.rb.push(l); });
const curLabel = [label('레인 끝 인수: 기사가 차 앞 더미에서 골라 실음 (북)', 0.9, '#b45309'), label('레인 끝 인수 (남)', 0.9, '#b45309')];
curLabel[0].position.set(0, 3.2, 9.5); curLabel[1].position.set(0, 3.2, -9.5); curLabel.forEach((l) => { L.labels.push(l); L.cur.push(l); });

// =====================================================================
// 움직이는 것: 인스턴스 메시
// =====================================================================
const cardTex = texCanvas(128, 128, (x, w, h) => {
  noiseFill(x, w, h, '#d2a468', 400, 0.08);
  x.fillStyle = 'rgba(255,240,210,0.55)'; x.fillRect(54, 0, 20, 128);
  x.fillStyle = '#f8fafc'; x.fillRect(12, 80, 36, 26); x.fillStyle = '#1f2937'; for (let i = 0; i < 9; i++) x.fillRect(15 + i * 3.4, 84, i % 3 ? 1.5 : 2.5, 12);
});
const parcelMat = std('#ffffff', { map: cardTex, roughness: 0.85 });
const parcels = inst(B(1, 1, 1), parcelMat, 14000); L.parcels.push(parcels);
const contents = inst(B(0.34, 0.3, 0.4), parcelMat, ND * 60); L.robots.push(contents); L.rb.push(contents);

// 카세트 (길이 1.5가 x, 두께 0.54가 z)
const casGeo = (() => {
  const g = [], T = 0.54, Lc = 1.5, H = 1.35;
  g.push(part(B(Lc, 0.05, T), '#334155', 0, 0.14, 0)); g.push(part(B(Lc + 0.02, 0.07, T + 0.02), '#f59e0b', 0, 0.2, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { g.push(part(B(0.04, H, 0.04), '#2563eb', sx * (Lc / 2 - 0.02), 0.12 + H / 2, sz * (T / 2 - 0.02))); g.push(part(CY(0.05, 0.04, 8), '#111827', sx * (Lc / 2 - 0.12), 0.05, sz * (T / 2 - 0.08), 0, 0, Math.PI / 2)); }
  for (const sz of [-1, 1]) g.push(part(B(Lc, 0.04, 0.04), '#2563eb', 0, 0.12 + H, sz * (T / 2 - 0.02)));
  for (const sx of [-1, 1]) g.push(part(B(0.04, 0.04, T), '#2563eb', sx * (Lc / 2 - 0.02), 0.12 + H, 0));
  return merge(g);
})();
const cassettes = inst(casGeo, VCOL, ND * 5); L.robots.push(cassettes); L.rb.push(cassettes);
// 묶음 받침: 카세트 5개를 하나로 묶는 공통 받침(길이 2.9m). 다리 사이로 AMR 이 들어가 묶음째 듦. 원점은 카세트를 놓는 높이
const skidGeo = (() => {
  const g = [], Ls = 5 * CAS_P + 0.1, W = 1.62;
  g.push(part(B(W, 0.06, Ls), '#1f2937', 0, 0.09, 0)); g.push(part(B(W + 0.02, 0.03, Ls + 0.02), '#2563eb', 0, 0.105, 0));
  for (const sx of [-1, 1]) { g.push(part(B(0.1, 0.06, Ls), '#334155', sx * 0.76, 0.03, 0)); for (const z of [-1.3, 0, 1.3]) g.push(part(B(0.1, 0.16, 0.14), '#334155', sx * 0.76, -0.08, z)); }
  for (const sx of [-1, 1]) g.push(part(B(0.05, 0.05, Ls), '#2563eb', sx * 0.74, 1.49, 0));   // 위쪽 묶음 띠
  return merge(g);
})();
const skids = inst(skidGeo, VCOL, ND); L.robots.push(skids); L.rb.push(skids);

const vanGeo = (() => {   // 1톤 탑차: 뒤 끝이 z=0, 몸체가 +z
  const g = [], W = 1.67, Lb = 2.83, H = 1.81, Y = 0.8;
  g.push(part(B(1.4, 0.2, 4.4), '#1f2937', 0, 0.6, 2.2));
  g.push(part(B(W + 0.1, H, Lb), '#f8fafc', 0, Y + H / 2, Lb / 2));
  g.push(part(B(W - 0.12, H - 0.12, 0.02), '#1e293b', 0, Y + H / 2, -0.012));
  for (const sx of [-1, 1]) g.push(part(B(0.03, 0.2, Lb - 0.3), '#2563eb', sx * (W / 2 + 0.06), Y + 0.55, Lb / 2));
  g.push(part(B(W + 0.05, 1.5, 1.45), '#f1f5f9', 0, 1.22, Lb + 0.8));
  g.push(part(B(W - 0.15, 0.55, 0.04), '#0f172a', 0, 1.6, Lb + 1.53));
  for (const sx of [-1, 1]) g.push(part(B(0.04, 0.45, 0.7), '#0f172a', sx * (W / 2 + 0.03), 1.6, Lb + 0.95));
  for (const sx of [-1, 1]) for (const z of [0.55, Lb + 0.75]) g.push(part(CY(0.33, 0.24, 16), '#111827', sx * 0.74, 0.33, z, 0, 0, Math.PI / 2));
  return merge(g);
})();
const vans = inst(vanGeo, VCOL, ND); L.vans.push(vans);

const truckGeo = (() => {  // 간선 11톤: 뒤 끝이 z=0, 몸체가 +z
  const g = [];
  // 짐칸: 뒤가 열린 상자 (바닥 · 지붕 · 양옆 · 앞벽). 안쪽 하차 로봇과 남은 짐이 문 쪽에서 보임
  g.push(part(B(2.5, 0.12, 9.2), '#cbd5e1', 0, 1.11, 4.6));
  g.push(part(B(2.5, 0.1, 9.2), '#e5e7eb', 0, 3.7, 4.6));
  for (const sx of [-1, 1]) g.push(part(B(0.06, 2.6, 9.2), '#e5e7eb', sx * 1.22, 2.4, 4.6));
  g.push(part(B(2.5, 2.6, 0.06), '#d1d5db', 0, 2.4, 9.17));
  g.push(part(B(2.5, 0.12, 0.08), '#94a3b8', 0, 3.7, 0.02));
  g.push(part(B(2.0, 0.3, 11), '#1f2937', 0, 0.9, 5.5));
  g.push(part(B(2.45, 2.7, 2.3), '#1e40af', 0, 1.9, 10.4));
  g.push(part(B(2.2, 0.9, 0.05), '#0f172a', 0, 2.6, 11.56));
  for (const sx of [-1, 1]) for (const z of [1.2, 2.4, 9.8]) g.push(part(CY(0.5, 0.3, 16), '#111827', sx * 1.05, 0.5, z, 0, 0, Math.PI / 2));
  return merge(g);
})();
const trucks = inst(truckGeo, VCOL, NT); L.trucks.push(trucks);

const personGeo = (top) => merge([
  part(B(0.32, 0.82, 0.2), '#1f2937', 0, 0.41, 0), part(B(0.46, 0.62, 0.27), top, 0, 1.13, 0),
  part(new THREE.SphereGeometry(0.13, 12, 10), '#f1c9a5', 0, 1.6, 0), part(CY(0.135, 0.06, 12), '#0f172a', 0, 1.71, 0),
]);
const drivers = inst(personGeo('#2563eb'), VCOL, ND); L.people.push(drivers);
const workers = inst(personGeo('#f97316'), VCOL, 40); L.people.push(workers);
const carried = inst(B(0.38, 0.28, 0.32), parcelMat, ND); L.people.push(carried);

const robotGeo = merge([part(B(0.7, 0.36, 0.7), '#f1f5f9', 0, 0.18, 0), part(B(0.72, 0.08, 0.72), '#ea580c', 0, 0.3, 0), part(B(0.62, 0.03, 0.62), '#334155', 0, 0.375, 0), part(B(0.1, 0.05, 0.1), '#22d3ee', 0.24, 0.4, 0.24),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => part(CY(0.06, 0.05, 10), '#111827', sx * 0.3, 0.02, sz * 0.3, 0, 0, Math.PI / 2)))]);
const robots = inst(robotGeo, VCOL, 80); L.robots.push(robots); L.rb.push(robots);
const robotBox = inst(B(0.34, 0.26, 0.3), parcelMat, 80); L.robots.push(robotBox); L.rb.push(robotBox);
const trayGeo = merge([part(B(0.52, 0.03, 0.46), '#a3adba', 0, 0, 0), part(B(0.03, 0.08, 0.46), '#64748b', 0.25, 0.04, 0)]);
const trays = inst(trayGeo, VCOL, 80); L.robots.push(trays); L.rb.push(trays);
const tethers = inst(merge([part(B(0.035, 1, 0.035), '#1f2937', -0.22, 0.5, -0.2), part(B(0.035, 1, 0.035), '#1f2937', 0.22, 0.5, 0.2), part(B(0.035, 1, 0.035), '#1f2937', -0.22, 0.5, 0.2), part(B(0.035, 1, 0.035), '#1f2937', 0.22, 0.5, -0.2)]), VCOL, 80, false); L.robots.push(tethers); L.rb.push(tethers);
const armBase = merge([part(CY(0.22, 0.12, 16), '#334155', 0, 0.06, 0), part(CY(0.1, 0.75, 12), '#f59e0b', 0, 0.48, 0)]);
const armBases = inst(armBase, VCOL, 20); L.robots.push(armBases); L.rb.push(armBases);
const armLink = merge([part(B(1.1, 0.12, 0.14), '#f59e0b', 0.55, 0, 0), part(B(0.12, 0.3, 0.12), '#475569', 1.08, -0.15, 0), part(CY(0.1, 0.04, 12), '#111827', 1.08, -0.32, 0)]);
const armLinks = inst(armLink, VCOL, 20); L.robots.push(armLinks); L.rb.push(armLinks);
// 하차 로봇: 이동식 받침 + 흡착 그리퍼가 달린 팔 하나 (물류 현장에서 가장 많이 쓰는 형태). 상자 벽에서 두 개씩 집어 뒤쪽 컨베이어에 올림
// 받침은 벽(-x)을 보고 서 있고, 팔은 어깨에서 좌우로 돌고(요) 두 마디가 위아래로 접힘(피치)
const ARM1 = 1.3, ARM2 = 1.2, SH_Y = 0.98;   // 위팔 · 아래팔 길이, 어깨 높이(받침 바닥 기준)
const unloaderGeo = merge([
  part(B(1.5, 0.34, 1.25), '#334155', 0, 0.29, 0), part(B(1.52, 0.06, 1.27), '#f97316', 0, 0.44, 0),
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => part(CY(0.14, 0.1, 14), '#111827', sx * 0.5, 0.14, sz * 0.58, Math.PI / 2, 0, 0))),
  part(CY(0.3, 0.46, 20), '#e2e8f0', 0, 0.7, 0), part(CY(0.33, 0.06, 20), '#334155', 0, 0.95, 0),
  part(B(0.09, 1.55, 0.09), '#475569', 0.6, 1.25, 0.5), part(B(0.16, 0.12, 0.34), '#0f172a', 0.56, 2.05, 0.5), part(B(0.02, 0.06, 0.22), '#22d3ee', 0.47, 2.05, 0.5),   // 인식 카메라 기둥
  part(CY(0.05, 0.1, 10), '#f59e0b', 0.6, 0.52, -0.5),                                                                                                         // 경광등
]);
const unloaders = inst(unloaderGeo, VCOL, 3); L.robots.push(unloaders); L.rb.push(unloaders);
const jointGeo = (len) => merge([part(B(len, 0.17, 0.2), '#f97316', len / 2, 0, 0), part(CY(0.15, 0.26, 16), '#334155', 0, 0, 0, Math.PI / 2, 0, 0), part(CY(0.12, 0.24, 16), '#334155', len, 0, 0, Math.PI / 2, 0, 0)]);
const uArm1 = inst(jointGeo(ARM1), VCOL, 3); L.robots.push(uArm1); L.rb.push(uArm1);
const uArm2 = inst(jointGeo(ARM2), VCOL, 3); L.robots.push(uArm2); L.rb.push(uArm2);
// 흡착 그리퍼: 팔 끝의 세로 판(상자 옆면에 붙음), 앞면에 흡착 컵
const gripGeo = merge([part(B(0.07, 0.5, 0.95), '#1f2937', 0.04, 0, 0), ...[-0.33, -0.11, 0.11, 0.33].flatMap((z) => [-0.13, 0.13].map((y) => part(CY(0.06, 0.04, 10), '#22d3ee', 0.1, y, z, 0, 0, Math.PI / 2)))]);
const uGrip = inst(gripGeo, VCOL, 3); L.robots.push(uGrip); L.rb.push(uGrip);
const uHeld = inst(B(0.42, 0.4, 0.42), parcelMat, 6); L.robots.push(uHeld); L.rb.push(uHeld);
// 짐칸의 상자 벽: 앞 두 겹은 상자 하나하나(위에서부터 빠짐), 그 뒤는 한 덩어리. 두 방식 공통
const WALL = { nz: 5, ny: 5, dz: 0.46, dy: 0.44, dx: 0.45, x0: -96.3, x1: -104.4 };
WALL.layers = Math.round((WALL.x0 - WALL.x1) / WALL.dx);
const wallBoxes = inst(B(1, 1, 1), parcelMat, 3 * 2 * WALL.nz * WALL.ny); L.trucks.push(wallBoxes);
const cargoGeo = merge([part(B(1, 2.2, 2.3), '#c8a165', 0, 1.1, 0), ...[0.55, 1.1, 1.65].map((y) => part(B(1.004, 0.04, 2.31), '#9c7a46', 0, y, 0))]);
const cargo = inst(cargoGeo, VCOL, 3); L.trucks.push(cargo);
// 텔레스코픽 컨베이어: 세 단이 차례로 나오는 벨트(길이 1m 짜리를 x 로 늘려 씀), 끝에 바퀴 달린 받침. 로봇 바로 뒤까지 따라 들어감
const boomGeo = merge([part(B(1, 0.1, 0.8), '#3f4753', 0, -0.05, 0), part(B(1, 0.2, 0.06), '#a3adba', 0, -0.06, 0.43), part(B(1, 0.2, 0.06), '#a3adba', 0, -0.06, -0.43), part(B(1, 0.12, 0.7), '#64748b', 0, -0.2, 0)]);
const booms = inst(boomGeo, VCOL, 9); L.rb.push(booms);
const boomTipGeo = merge([part(B(0.12, BELT_Y - BED - 0.2, 0.7), '#64748b', 0, -(BELT_Y - BED) / 2 - 0.05, 0), ...[-1, 1].map((sz) => part(CY(0.1, 0.08, 12), '#111827', 0, -(BELT_Y - BED) + 0.1, sz * 0.36, Math.PI / 2, 0, 0)), part(B(0.06, 0.1, 0.8), '#f97316', -0.03, -0.02, 0)]);
const boomTips = inst(boomTipGeo, VCOL, 3); L.rb.push(boomTips);
const beltBoxes = inst(B(0.42, 0.4, 0.42), parcelMat, 36); L.rb.push(beltBoxes);
// AMR: 묶음 밑으로 들어가는 낮은 운반 로봇(길이 2.3m). 출고대에서는 승강대를 올려 레일 높이에 맞춤
const amrGeo = merge([part(B(1.15, 0.15, 2.3), '#f8fafc', 0, 0.075, 0), part(B(1.17, 0.04, 2.32), '#2563eb', 0, 0.06, 0), part(B(0.9, 0.012, 1.9), '#334155', 0, 0.156, 0),
  ...[-1, 1].map((sz) => part(B(0.5, 0.03, 0.06), '#22d3ee', 0, 0.12, sz * 1.16)), ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => part(CY(0.06, 0.06, 10), '#111827', sx * 0.5, 0.0, sz * 0.9, 0, 0, Math.PI / 2)))]);
const amrs = inst(amrGeo, VCOL, ND + 20); L.robots.push(amrs); L.rb.push(amrs);
const amrLifts = inst(merge([part(B(0.8, 1, 1.7), '#64748b', 0, 0.5, 0), part(B(0.95, 0.04, 1.95), '#94a3b8', 0, 1, 0)]), VCOL, ND); L.robots.push(amrLifts); L.rb.push(amrLifts);
const unloadLabel = label('하차 로봇(흡착 팔) + 텔레스코픽 컨베이어', 0.55, '#7c3aed'); unloadLabel.position.set(-92.5, 3.5, -3.6); L.labels.push(unloadLabel); L.rb.push(unloadLabel);
// 로봇 움직임 시계(초). 녹화(rec)는 바깥에서 정한 시각으로 그리므로 시뮬 시각 × 60
let ANIM = 0;
let UANIM = null;   // 하차 로봇만 따로 움직이는 시계(초). 영상은 빠르게 돌려도 팔은 제 속도로 보이게 바깥에서 정함. 없으면 ANIM
// 영상에서 따라가는 상자 하나: 파란색으로 칠하고 위에 이름표
let FOLLOW = -1;
const followBox = mesh(B(0.42, 0.34, 0.38), new THREE.MeshStandardMaterial({ color: '#2563eb', emissive: '#1d4ed8', emissiveIntensity: 0.35, roughness: 0.6 }), false); followBox.visible = false;
const followTag = label('기사 8 상자', 0.4, '#2563eb'); followTag.visible = false;


// =====================================================================
// 시각 t, 모드에 맞춰 움직이는 것들을 놓음
// =====================================================================
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const Y_UP = new THREE.Vector3(0, 1, 0);
function put(im, i, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) {
  Q.setFromAxisAngle(Y_UP, ry); V3.set(x, y, z); S3.set(sx, sy, sz); M4.compose(V3, Q, S3); im.setMatrixAt(i, M4);
}
// 요(세로축) 뒤에 피치(자기 z축)로 돌려 놓기: 팔 마디처럼 위아래로 접히는 것
const EUL = new THREE.Euler(0, 0, 0, 'YZX');
function putYP(im, i, x, y, z, yaw, pitch) { EUL.set(0, yaw, pitch); Q.setFromEuler(EUL); V3.set(x, y, z); S3.set(1, 1, 1); M4.compose(V3, Q, S3); im.setMatrixAt(i, M4); }
const TINT = ['#ffffff', '#f2e2c8', '#e8d3b0', '#fff1dc'].map((c) => new THREE.Color(c));
const POUCH = new THREE.Color('#9d93e6');
function parcelSize(i) { const pouch = i % 5 === 2; return pouch ? [0.36, 0.07, 0.27] : [0.26 + hash(i) * 0.16, 0.18 + hash(i, 1) * 0.14, 0.22 + hash(i, 2) * 0.14]; }
function parcelColor(i) { return i % 5 === 2 ? POUCH : TINT[i % 4]; }

// 라인 위 상자 한 개의 위치 (도크 → 모으는 줄 → 본선 → 자기 자리)
function linePos(i, t, mode) {
  const d = P.driver[i], s = side(d), k = pDock[i], bx = bayX(d), zk = DOCK_Z[k];
  let u = (t - P.release[i]) * LINE_SPEED;
  const seg = [[-94.5, zk], [-88, zk], [-88, 0], [bx, 0], mode === 'current' ? [bx - 0.45, s * 7.4] : [cellX(cellOf(d)), s * 1.25]];
  for (let n = 1; n < seg.length; n++) {
    const a = seg[n - 1], b = seg[n], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (u <= len) { const f = len ? u / len : 1; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]; }
    u -= len;
  }
  return seg[seg.length - 1];
}

function vanWindows(rows, d) {   // 탑차가 자리에 있는 구간 두 개
  return [[rows.arrive[d], rows.dep1[d]], [rows.back[d], rows.dep2[d]]];
}

function update(t, mode) {
  const isRb = mode !== 'current';
  const rows = rowsOf(isRb ? 'readybox' : 'current');
  const rb = RB[FILL];
  for (const o of L.cur) if (!o.isSprite) o.visible = !isRb;
  for (const o of L.rb) if (!o.isSprite) o.visible = isRb && (o === cassettes || o === contents || o === robots || o === robotBox || o === unloaders || o === uArm1 || o === uArm2 || o === uGrip || o === uHeld || o === amrs || o === amrLifts || o === skids || o === trays || o === tethers || o === armBases || o === armLinks ? layerOn.robots : true);
  // 이름표: 모드에 맞고 카메라에서 가까운 것만 (멀면 점처럼 흩어져 화면이 지저분해짐)
  for (const l of L.labels) {
    const modeOk = L.rb.includes(l) ? isRb : L.cur.includes(l) ? !isRb : true;
    l.visible = layerOn.labels && modeOk && camera.position.distanceTo(l.position) < 70;
  }

  // ---- 간선차
  let nt = 0, waiting = 0, unloading = 0, arrived = 0;
  for (let k = 0; k < NT; k++) {
    const arr = D.trunks.arrive[k], st = D.trunks.start[k], en = D.trunks.end[k], dk = D.trunks.dock[k];
    if (t >= arr) arrived++;
    if (t < arr - 1.5 || t > en + 3) continue;
    let x, z, ry = -Math.PI / 2;
    const qx = -150 - (k % 3) * 0, qz = -30 + (k % 6) * 4.2;
    if (t < arr) { const f = ease((t - (arr - 1.5)) / 1.5); x = lerp(-260, qx, f); z = qz; }
    else if (t < st - 1) { x = qx; z = qz; waiting++; }
    else if (t < st) { const f = ease(t - (st - 1)); x = lerp(qx, -95.4, f); z = lerp(qz, DOCK_Z[dk], f); }
    else if (t <= en) { x = -95.4; z = DOCK_Z[dk]; unloading++; }
    else { const f = ease((t - en) / 3); x = lerp(-95.4, -280, f); z = lerp(DOCK_Z[dk], DOCK_Z[dk] - 40, f); }
    put(trucks, nt++, x, 0, z, ry);
  }
  trucks.count = layerOn.trucks ? nt : 0;

  // ---- 도크: 짐칸의 상자 벽은 위에서부터 한 겹씩 줄어듦(두 방식 공통).
  //      레디박스는 하차 로봇이 벽에서 두 개씩 집어 뒤의 텔레스코픽 컨베이어에 올리고, 벽이 물러나면 로봇과 컨베이어가 따라 들어감.
  //      사람은 예외 레인 1명. 현행은 도크마다 하차 작업자 2명
  let nu = 0, nw = 0, nb = 0, ncg = 0, nwb = 0, nbb = 0, nh = 0, anyBusy = false;
  const UA = UANIM ?? ANIM, CYC_U = 2.8;   // 하차 로봇 한 번 집고 놓는 시간(초): 두 개씩 집어 분당 약 43개 (간선 1대 약 35분)
  for (let k = 0; k < 3; k++) {
    const j = D.trunks.start.findIndex((s0, jj) => D.trunks.dock[jj] === k && t >= s0 && t <= D.trunks.end[jj]);
    const zk = DOCK_Z[k], per = WALL.nz * WALL.ny;
    const gone = j >= 0 ? clamp((t - D.trunks.start[j]) / (D.trunks.end[j] - D.trunks.start[j])) * WALL.layers * per : 0;
    const lay = Math.min(WALL.layers - 1, Math.floor(gone / per)), out = Math.floor(gone - lay * per);   // 앞 겹 번호, 그 겹에서 빠진 상자 수
    const face = WALL.x0 - lay * WALL.dx;                                                               // 앞 겹의 앞면 x
    if (j >= 0 && layerOn.trucks) {
      for (let q = 0; q < 2; q++) {                       // 앞 두 겹은 상자 하나하나
        if (lay + q >= WALL.layers) break;
        for (let n = q ? 0 : out; n < per; n++) {
          const row = Math.floor(n / WALL.nz), col = n % WALL.nz, h1 = hash(j * 131 + (lay + q) * 17 + n, 3);
          put(wallBoxes, nwb, face - (q + 0.5) * WALL.dx, BED + (WALL.ny - row - 0.5) * WALL.dy, zk + (col - (WALL.nz - 1) / 2) * WALL.dz, 0, WALL.dx * 0.97, WALL.dy * (0.93 + h1 * 0.06), WALL.dz * (0.9 + h1 * 0.08));
          wallBoxes.setColorAt(nwb, TINT[(j + lay + q + n) % 4]); nwb++;
        }
      }
      const back = face - 2 * WALL.dx;                    // 그 뒤는 한 덩어리
      if (back - WALL.x1 > 0.05) put(cargo, ncg++, (back + WALL.x1) / 2, BED, zk, 0, back - WALL.x1, 1, 1);
    }
    if (isRb) {
      const bx = j >= 0 ? face + 1.55 : -94.45;           // 로봇 받침 중심: 벽에서 팔 닿는 거리, 쉴 때는 작업대 위
      const tip = bx + 0.92, root = DECK_X1;              // 컨베이어 끝은 로봇 바로 뒤
      const len = Math.max(0.3, root - tip);
      for (let q = 0; q < 3; q++) { const a = root - (len * (q + 1)) / 3 - (q < 2 ? 0 : 0), b2 = root - (len * q) / 3 + (q ? 0.25 : 0); put(booms, nb++, (a + b2) / 2, BELT_Y + q * 0.012, zk, 0, b2 - a, 1, 1 - q * 0.08); }
      put(boomTips, k, tip + 0.06, BELT_Y, zk);
      put(unloaders, nu++, bx, BED, zk);
      // 팔: 집을 곳(앞 겹에서 다음에 빠질 상자 두 개의 가운데) ↔ 놓을 곳(뒤쪽 벨트 끝)
      const u = j >= 0 ? ((UA / CYC_U + k * 0.37) % 1 + 1) % 1 : 0.9;
      const row = Math.floor(out / WALL.nz), col = Math.min(WALL.nz - 2, out % WALL.nz);
      const pick = { r: bx - face - 0.12, h: (WALL.ny - row - 0.5) * WALL.dy - SH_Y, dz: (col + 0.5 - (WALL.nz - 1) / 2) * WALL.dz };
      const place = { r: 1.22, h: BELT_Y - BED + 0.24 - SH_Y };
      // 한 바퀴: 벽으로 뻗음 → 붙임 → 돌아서 벨트로 → 내려놓음 → 다시 벽으로
      let r, h, yaw, hold;
      const yawP = Math.atan2(-pick.dz, -pick.r), mid = { r: 0.75, h: 0.75 };
      const seg = (a, b2, f) => lerp(a, b2, ease(f));
      if (j < 0) { r = 0.8; h = 0.5; yaw = Math.PI; hold = false; }
      else if (u < 0.16) { const f = u / 0.16; r = seg(mid.r, pick.r, f); h = seg(mid.h, pick.h, f); yaw = yawP; hold = false; }
      else if (u < 0.26) { r = pick.r; h = pick.h; yaw = yawP; hold = u > 0.2; }
      else if (u < 0.36) { const f = (u - 0.26) / 0.1; r = seg(pick.r, mid.r, f); h = seg(pick.h, mid.h, f); yaw = yawP; hold = true; }
      else if (u < 0.6) { const f = (u - 0.36) / 0.24; r = mid.r; h = mid.h; yaw = seg(yawP < 0 ? yawP + 2 * Math.PI : yawP, pick.dz > 0 ? 0 : 2 * Math.PI, f); hold = true; }
      else if (u < 0.72) { const f = (u - 0.6) / 0.12; r = seg(mid.r, place.r, f); h = seg(mid.h, place.h, f); yaw = 0; hold = true; }
      else if (u < 0.78) { r = place.r; h = place.h; yaw = 0; hold = u < 0.75; }
      else { const f = (u - 0.78) / 0.22; r = seg(place.r, mid.r, f); h = seg(place.h, mid.h, f); yaw = seg(pick.dz > 0 ? 0 : 2 * Math.PI, yawP < 0 ? yawP + 2 * Math.PI : yawP, f); hold = false; }
      // 두 마디 팔의 각도 (팔꿈치가 위로)
      const dd = Math.min(ARM1 + ARM2 - 0.02, Math.max(0.3, Math.hypot(r, h))), base = Math.atan2(h, r);
      const a1 = base + Math.acos(clamp((ARM1 * ARM1 + dd * dd - ARM2 * ARM2) / (2 * ARM1 * dd), -1, 1));
      const ex = ARM1 * Math.cos(a1), ey = ARM1 * Math.sin(a1), wr = dd * Math.cos(base), wh = dd * Math.sin(base);
      const a2 = Math.atan2(wh - ey, wr - ex), fx = Math.cos(yaw), fz = -Math.sin(yaw), sy = BED + SH_Y;
      putYP(uArm1, k, bx, sy, zk, yaw, a1);
      putYP(uArm2, k, bx + fx * ex, sy + ey, zk + fz * ex, yaw, a2);
      putYP(uGrip, k, bx + fx * wr, sy + wh, zk + fz * wr, yaw, 0);
      if (hold) for (const sgn of [-1, 1]) { put(uHeld, nh, bx + fx * (wr + 0.33) - fz * sgn * 0.23, sy + wh, zk + fz * (wr + 0.33) + fx * sgn * 0.23, yaw); uHeld.setColorAt(nh, TINT[(((nh + k + Math.floor(UA / CYC_U)) % 4) + 4) % 4]); nh++; }
      // 벨트 위 상자: 놓은 두 개가 컨베이어를 타고 경사 벨트로 내려감 (분류 라인에 닿으면 라인 위 상자로 이어짐)
      if (j >= 0) {
        const SPD = 1.15, path = (root - tip) + Math.hypot(INC_X1 - root, BELT_Y - LINE_Y), since = ((u - 0.75 + 1) % 1) * CYC_U;
        for (let n = 0; n < 6 && nbb < 36; n++) {
          for (const off of [0, 0.5]) {
            const sv = 0.2 + SPD * (since + n * CYC_U) - off;
            if (sv < 0.2 || sv > path) continue;
            const flat = root - tip;
            let x, y;
            if (sv <= flat) { x = tip + sv; y = BELT_Y; } else { const f = (sv - flat) / (path - flat); x = lerp(root, INC_X1, f); y = lerp(BELT_Y, LINE_Y, f); }
            put(beltBoxes, nbb, x, y + 0.21, zk, 0); beltBoxes.setColorAt(nbb, TINT[(((n + k + Math.floor(UA / CYC_U)) % 4) + 4) % 4]); nbb++;
          }
        }
      }
    }
    if (j < 0) continue;
    anyBusy = true;
    if (!isRb) for (let w = 0; w < 2; w++) put(workers, nw++, -92.5 + w * 0.9, 0.15, DOCK_Z[k] + (w ? 1.2 : -1.2), Math.PI / 2 + Math.sin(t * 12 + w) * 0.4);
  }
  if (isRb && anyBusy) put(workers, nw++, -85.6, 0.12, -10.6, -Math.PI / 2 + Math.sin(t * 1.5) * 0.3);
  booms.count = nb; boomTips.count = isRb ? 3 : 0; cargo.count = ncg; wallBoxes.count = nwb;
  const showU = layerOn.robots && isRb;
  uArm1.count = uArm2.count = uGrip.count = showU ? 3 : 0; uHeld.count = showU ? nh : 0; beltBoxes.count = isRb && layerOn.parcels ? nbb : 0;
  if (!isRb) for (let gi = 0; gi < ND / 5; gi++) {
    const d0 = gi * 5, s = side(d0);
    let busy = false;
    for (let d = d0; d < d0 + 5; d++) if (upper(curArr[d], t) - upper(curLoad[d], t) > 0) { busy = true; break; }
    if (!busy) continue;
    const cx = bayX(d0) + 2 * PITCH, ph = Math.sin(t * 2.2 + gi);
    put(workers, nw++, cx + ph * 4.2, 0.12, s * 7.75, ph > 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  unloaders.count = nu; workers.count = layerOn.people ? nw : 0;

  // ---- 라인 위 상자
  let np = 0;
  const fOn = FOLLOW >= 0 && isRb && t >= P.release[FOLLOW] && t < arriveV[FOLLOW];
  const fp = fOn ? linePos(FOLLOW, t, mode) : null;
  followBox.visible = fOn;
  if (fp) followBox.position.set(fp[0], LINE_Y + 0.2, fp[1]);
  if (layerOn.parcels) {
    const a = upper(relSorted, t - maxTravel), b = upper(relSorted, t);
    for (let n = a; n < b && np < 2500; n++) {
      const i = byRelease[n];
      if (t >= arriveV[i]) continue;
      const [x, z] = linePos(i, t, mode); const [w, h, dd] = parcelSize(i);
      if (isRb && x < INC_X1) continue;   // 하차 도크 쪽은 벨트 위 상자가 대신 보여 줌
      if (fp && Math.abs(x - fp[0]) < 0.6 && Math.abs(z - fp[1]) < 0.6) continue;   // 따라가는 상자 자리는 비움
      put(parcels, np, x, LINE_Y + h / 2 + 0.01, z, hash(i, 6) * 0.3, w, h, dd); parcels.setColorAt(np, parcelColor(i)); np++;
    }
  }

  // ---- 기사·탑차·바닥 더미 / 카세트
  let nv = 0, ndv = 0, ncar = 0, nc = 0, nct = 0, namr = 0, nsk = 0, nal = 0, atTerm = 0, dep1n = 0, dep2n = 0, doneSum = 0, doneN = 0;
  for (let d = 0; d < ND; d++) {
    const s = side(d), bx = bayX(d), ry = s > 0 ? 0 : Math.PI;
    const hideD = FOCUS >= 0 && d !== FOCUS && side(d) === side(FOCUS) && bx > bayX(FOCUS) + 0.5 && bx < bayX(FOCUS) + 12;
    const win = vanWindows(rows, d);
    if (atTerminal(rows, d, t)) atTerm++;
    if (t >= rows.dep1[d]) dep1n++;
    if (t >= rows.dep2[d]) { dep2n++; doneSum += rows.at_terminal[d]; doneN++; }
    // 탑차: 들어올 때 1분, 나갈 때 1분
    let vz = null;
    for (const [a, e] of win) {
      if (t >= a - 1 && t < a) vz = lerp(VAN_REAR + 30, VAN_REAR, ease(t - (a - 1)));
      else if (t >= a && t < e) vz = VAN_REAR;
      else if (t >= e && t < e + 1) vz = lerp(VAN_REAR, VAN_REAR + 30, ease(t - e));
    }
    if (vz !== null && layerOn.vans && !hideD) {
      if (d === FOCUS) { vanCut.position.set(bx, 0.14, s * vz); vanCut.rotation.y = ry; vanCut.visible = true; }
      else put(vans, nv++, bx, 0.14, s * vz, ry);
    }
    let open = 0;
    for (const [w0, w1] of win) { if (t >= w0 && t < w1) open = Math.max(open, ease((t - w0) / 0.4)); else if (t >= w1 && t < w1 + 0.4) open = Math.max(open, 1 - ease((t - w1) / 0.4)); }
    put(shutters, d, bx, DOOR_H - (DOOR_H / 2) * (1 - open), s * (WALL_Z - 0.16), 0, 1, Math.max(0.05, 1 - open), 1);

    if (!isRb) {
      // 현행: 기사 앞 바닥 더미 (닿았고 아직 안 실린 상자)
      const pile = Math.max(0, upper(curArr[d], t) - upper(curLoad[d], t));
      if (layerOn.parcels) {
        const shown = Math.min(pile, 60);
        for (let q = 0; q < shown && np < parcels.instanceMatrix.count; q++) {
          const layer = Math.floor(q / 20), r = q % 20, cx = r % 4, cz = Math.floor(r / 4);
          const sz = 0.3 + hash(d * 97 + q, 3) * 0.1;
          put(parcels, np, bx - 0.6 + cx * 0.45 + (hash(d, q) - 0.5) * 0.1, 0.12 + sz / 2 + layer * 0.34, s * (8.0 + cz * 0.5), hash(q, d) * 0.6, 0.38, sz, 0.34);
          parcels.setColorAt(np, TINT[(d + q) % 4]); np++;
        }
      }
      // 기사: 상자가 있으면 더미 ↔ 차를 오가고, 없으면 레일 앞에서 기다림
      if (atTerminal(rows, d, t) && layerOn.people) {
        let z, carry = false, face = s > 0 ? Math.PI : 0;
        if (pile > 0) { const ph = ((t * 60) / 45 + hash(d)) % 1; const go = ph < 0.5; const f = go ? ph * 2 : 2 - ph * 2; z = lerp(8.4, VAN_REAR - 0.4, ease(f)); carry = go; face = go ? (s > 0 ? 0 : Math.PI) : (s > 0 ? Math.PI : 0); }
        else { z = 7.7 + hash(d, 4) * 0.4; }
        const x = bx + 0.55 + Math.sin(t * 3 + d) * 0.05;
        put(drivers, ndv++, x, 0.14, s * z, face);
        if (carry) put(carried, ncar++, x, 1.2, s * (z + 0.3));
      }
    } else {
      // 레디박스: 카세트 5개 채움과 상차
      const t1 = rb.trip1[d], t2 = rb.trip2[d];
      const n1 = rows.n1[d] || 1, n2 = rows.n2[d] || 1;
      let trip, f, hs, he;
      if (t < rows.dep1[d] + 1.5) { trip = 1; f = upper(t1, t) / n1; hs = rows.arrive[d]; he = rows.dep1[d]; }
      else { trip = 2; f = upper(t2, t) / n2; he = rows.dep2[d]; hs = he - D.params.handover_min; }
      // 묶음 이송 · 상차: 카세트 5개가 다 차면(= 기사 도착 시각) AMR 이 묶음 밑으로 들어가 들고, 통로를 지나 출고대 레일에 얹음(약 1.6분).
      // 이어서 무빙 플로어가 묶음째 문을 지나 짐칸으로 끌어넣고(구역 5가 맨 안쪽), 도착 5분 뒤 출차
      const MOVE = 2.4, slide0 = hs + MOVE + 0.2, slide1 = hs + MOVE + 1.6;
      const zCell = casZ(2), zVan = VAN_REAR + 2.55 - 2 * CAS_P;
      if (!hideD && !(trip === 2 && t >= rows.dep2[d] + 1) && !(trip === 1 && t >= rows.dep1[d] + 1)) {
        const r = t - hs - MOVE;                           // AMR 이 묶음을 레일에 얹고 빠져나온 뒤를 0 으로 본 시각(분)
        let zc = zCell, yc = CAS_REST, show = true;        // 묶음 가운데 z · 높이
        let az = null, alift = 0;                          // AMR 위치 · 승강대 높이
        if (t >= slide1) { if (vz === null) show = false; else { zc = zVan + (vz - VAN_REAR); yc = CAS_UP; } }
        else if (t >= slide0) { zc = lerp(STAGE_Z, zVan, ease((t - slide0) / (slide1 - slide0))); yc = CAS_UP; }
        else if (r >= -0.8) { zc = STAGE_Z; yc = CAS_UP; if (r < -0.45) az = lerp(STAGE_Z, 7.5, ease((r + 0.8) / 0.35)); }                     // 레일에 얹고 AMR 은 빠져나옴
        else if (r >= -0.95) { zc = STAGE_Z; yc = lerp(CAS_UP + 0.05, CAS_UP, (r + 0.95) / 0.15); az = STAGE_Z; alift = yc - 0.28; }             // 레일 위에 내려놓음
        else if (r >= -1.45) { const f = ease((r + 1.45) / 0.5); zc = lerp(7.3, STAGE_Z, f); yc = CAS_UP + 0.05; az = zc; alift = yc - 0.28; }   // 올린 채 레일 사이로 들어감
        else if (r >= -1.7) { zc = 7.3; yc = lerp(CAS_REST + 0.06, CAS_UP + 0.05, ease((r + 1.7) / 0.25)); az = zc; alift = yc - 0.28; }          // 통로에서 승강대를 올림
        else if (r >= -2.05) { zc = lerp(zCell, 7.3, ease((r + 2.05) / 0.35)); yc = CAS_REST + 0.06; az = zc; }                                  // 셀에서 통로로
        else if (r >= -2.15) { yc = lerp(CAS_REST, CAS_REST + 0.06, (r + 2.15) / 0.1); az = zCell; }                                             // 묶음을 듦
        else if (r >= -2.4) { az = lerp(7.5, zCell, ease((r + 2.4) / 0.25)); }                                                                   // 통로에서 묶음 밑으로
        if (show && layerOn.robots) {
          put(skids, nsk++, bx, yc, s * zc, 0);
          for (let k = 0; k < 5; k++) {
            const z = zc + (k - 2) * CAS_P;
            put(cassettes, nc, bx, yc, s * z, 0); nc++;
            // 내용물: 아래층부터 고르게, 다 차면 세 층 12개로 틀 높이까지 꽉 참
            const vis = Math.round(clamp(f) * 12);
            for (let q = 0; q < vis; q++) {
              const lv = Math.floor(q / 4), qq = q % 4;
              put(contents, nct, bx - 0.555 + qq * 0.37, yc + 0.4 + lv * 0.4, s * z, 0, 1, 1.25, 1.2); contents.setColorAt(nct, TINT[(d + q + k) % 4]); nct++;
            }
          }
        }
        if (az !== null && layerOn.robots) {
          put(amrs, namr++, bx, 0.14, s * az, 0);
          if (alift > 0.34) put(amrLifts, nal++, bx, 0.29, s * az, 0, 1, alift - 0.29, 1);
        }
      }
      // 기사는 상차 때 차 옆(문 밖)에 섬
      if (layerOn.people && t >= hs - 0.5 && t < he + 0.5 && !(trip === 2 && t >= rows.dep2[d] + 0.5)) { if (!hideD) put(drivers, ndv++, bx - 1.25, 0.14, s * (VAN_REAR + 1.2), s > 0 ? Math.PI : 0); }
    }
  }

  // ---- 레디박스: 셀 임시 보관대와 격자 로봇
  let nr = 0, nrb = 0, buffered = 0;
  if (isRb) {
    const mi = Math.floor(t) - T0;
    for (let c = 0; c < 20; c++) {
      const s = cellS(c), cx = cellX(c);
      const buf = Math.max(0, upper(rb.cellArr[c], t) - upper(rb.cellFill[c], t));
      buffered += buf;
      if (layerOn.parcels) for (let q = 0; q < Math.min(buf, 120); q++) {
        const r = q % 40, row = Math.floor(q / 40);
        put(parcels, np, cx - 7.2 + r * 0.37, 1.22 + 0.13, s * (1.65 + row * 0.42), 0, 0.32, 0.26, 0.34); parcels.setColorAt(np, TINT[(c + q) % 4]); np++;
      }
      const busy = mi >= 0 && mi < rb.act[c].length ? rb.act[c][mi] + (rb.act[c][mi + 1] || 0) : 0;
      // 움직임 시계(초): 화면 재생은 실제 속도로 보여 줘야 자연스러움. 녹화·둘러보기는 시뮬 시각을 그대로 씀
      const A = ANIM + c * 1.7, CYC = 32;
      // 흡착 팔: 보관 컨베이어 가운데에 고정. 8초마다(로봇 한 대씩) 컨베이어 상자를 집어 받는 자리의 받침에 올려 줌
      const hx = cx, hz = 2.1, active = busy > 0;
      let armAng = 0.15;
      if (active) {
        const ap = (((A / (CYC / 4)) % 1) + 1) % 1;   // 0 = 로봇이 받는 자리에 섬
        armAng = ap < 0.12 ? 1.0 : ap < 0.45 ? lerp(1.0, -0.6, ease((ap - 0.12) / 0.33)) : ap < 0.6 ? -0.6 : ap < 0.95 ? lerp(-0.6, 1.0, ease((ap - 0.6) / 0.35)) : 1.0;
      }
      put(armBases, c, hx - 0.9, 1.22, s * 1.7); put(armLinks, c, hx - 0.9, 1.92, s * 1.7, s > 0 ? armAng : -armAng);
      for (let k = 0; k < 4; k++) {
        // 격자 로봇: 받는 자리 → 목표 카세트 → 받는 자리. 네 대가 8초 간격으로 받는 자리에 옴
        let x = cx - 6 + k * 4, z = 2.85, drop = 0.15, carry = false;
        if (busy > k * 3) {
          const u = A / CYC + k * 0.25, n = Math.floor(u), ph = u - n;
          const col = (n * 5 + k * 2 + c) % 6, kk = (n * 3 + k) % 5;
          const tx = cx - 7.5 + PITCH / 2 + col * PITCH, tz = casZ(kk);
          const fillH = 0.55 + 0.75 * ((n * 7 + k) % 5) / 4;          // 그 카세트에 쌓인 높이 (연출)
          const dHand = 2.3 - 1.62, dPlace = 2.3 - fillH;
          if (ph < 0.1) { x = hx; z = hz; drop = lerp(0.15, dHand, ease(ph / 0.1)); carry = ph > 0.08; }
          else if (ph < 0.18) { x = hx; z = hz; drop = lerp(dHand, 0.15, ease((ph - 0.1) / 0.08)); carry = true; }
          else if (ph < 0.48) { const f = ease((ph - 0.18) / 0.3); x = lerp(hx, tx, clamp(f * 2)); z = lerp(hz, tz, clamp(f * 2 - 1)); carry = true; }
          else if (ph < 0.6) { x = tx; z = tz; drop = lerp(0.15, dPlace, ease((ph - 0.48) / 0.12)); carry = ph < 0.58; }
          else if (ph < 0.7) { x = tx; z = tz; drop = lerp(dPlace, 0.15, ease((ph - 0.6) / 0.1)); }
          else { const f = ease((ph - 0.7) / 0.3); z = lerp(tz, hz, clamp(f * 2)); x = lerp(tx, hx, clamp(f * 2 - 1)); }
        }
        put(robots, nr, x, 2.42, s * z);
        put(tethers, nr, x, 2.42 - drop, s * z, 0, 1, drop, 1);
        put(trays, nr, x, 2.42 - drop, s * z); nr++;
        if (carry) put(robotBox, nrb++, x, 2.42 - drop + 0.15, s * z);
      }
    }
  }
  const showR = layerOn.robots && isRb;
  robots.count = trays.count = tethers.count = showR ? nr : 0; robotBox.count = showR ? nrb : 0; armBases.count = armLinks.count = showR ? 20 : 0;
  parcels.count = np; vans.count = nv; drivers.count = ndv; carried.count = ncar;
  if (isRb && layerOn.robots) for (let c = 0; c < 20; c++) put(amrs, namr++, cellX(c) - 7.0, 0.14, cellS(c) * 7.5, Math.PI / 2);   // 쉬는 AMR: 셀마다 통로 끝에 한 대
  cassettes.count = nc; contents.count = nct; amrs.count = namr; skids.count = nsk; amrLifts.count = nal;
  if (FOCUS < 0) vanCut.visible = false;
  shutters.count = ND;
  for (const im of [shutters, parcels, vans, drivers, carried, cassettes, contents, amrs, amrLifts, skids, robots, robotBox, trays, tethers, armBases, armLinks, trucks, workers, unloaders, booms, cargo, wallBoxes, boomTips, uArm1, uArm2, uGrip, uHeld, beltBoxes]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }

}

// =====================================================================
// 카메라 시점
// =====================================================================
const VIEWS = {
  aerial: [[-70, 78, 105], [0, 0, 0]],
  dock: [[-82, 3.6, 12], [-100, 2.0, 0]],
  line: [[-34, 5, 7], [-12, 1, 0]],
  cell: [[-40, 7.2, 10.2], [-52, 1.2, 3.5]],
  bay: [[-42, 5.5, 30], [-55, 1.2, 12]],
  follow: null,
  plan: [[0, 210, 0.01], [0, 0, 0]],
};
let camAnim = null;
function goView(v, instant = false) {
  let to = VIEWS[v];
  if (v === 'follow') { const d = 7, bx = bayX(d); to = [[bx + 8, 3.6, 9.6], [bx, 1.0, 11.8]]; }
  const [p, q] = to;
  if (instant) { camera.position.set(...p); controls.target.set(...q); camAnim = null; }
  else camAnim = { t: 0, p0: camera.position.clone(), q0: controls.target.clone(), p1: new THREE.Vector3(...p), q1: new THREE.Vector3(...q) };
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
}

// =====================================================================
// 화면 글자·그래프
// =====================================================================
const $ = (id) => document.getElementById(id);
const layerOn = {};
document.querySelectorAll('[data-layer]').forEach((c) => { layerOn[c.dataset.layer] = c.checked; c.addEventListener('change', () => { layerOn[c.dataset.layer] = c.checked; applyLayers(); }); });
function applyLayers() {
  for (const o of L.roof) o.visible = layerOn.roof;
  $('cctv').style.display = layerOn.cctv ? '' : 'none';
}
function updateInfo(t) {
  $('clock').textContent = clock(t);
  $('slider').value = t;
  $('recClock').textContent = clock(t);
}

// =====================================================================
// 상태와 그리기
// =====================================================================
const state = { t: 0, mode: 'readybox', playing: false, speed: 30 };
const rec = new URLSearchParams(location.search).has('rec');
function size() {
  const w = rec ? REC_W : window.innerWidth, h = rec ? Math.round((REC_W * 9) / 16) : window.innerHeight;
  renderer.setSize(w, h, false); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  return [w, h];
}
let [VW, VH] = size();
window.addEventListener('resize', () => { [VW, VH] = size(); });

function renderAll() {
  const t = state.t;
  roofMat.opacity = camera.position.y > ROOF_Y + 0.3 ? 0.14 : 0.97;   // 밖에서 내려다보면 지붕 너머가 보임
  renderer.setScissorTest(true);
  if (state.mode === 'split') {
    const half = Math.floor(VW / 2);
    camera.aspect = half / VH; camera.updateProjectionMatrix();
    update(t, 'current'); renderer.setViewport(0, 0, half, VH); renderer.setScissor(0, 0, half, VH); renderer.render(scene, camera);
    update(t, 'readybox'); renderer.setViewport(half, 0, VW - half, VH); renderer.setScissor(half, 0, VW - half, VH); renderer.render(scene, camera);
  } else {
    camera.aspect = VW / VH; camera.updateProjectionMatrix();
    update(t, state.mode); renderer.setViewport(0, 0, VW, VH); renderer.setScissor(0, 0, VW, VH); renderer.render(scene, camera);
  }
  $('tagL').style.display = $('tagR').style.display = state.mode === 'split' ? '' : 'none';
  if (layerOn.cctv) {   // 오른쪽 위 작은 화면: 레디박스 셀 위 가상 CCTV
    if (state.mode === 'current') update(t, 'readybox');
    const box = $('cctvBox').getBoundingClientRect(), sc = VW / window.innerWidth || 1;
    const x = box.left * sc, y = VH - (box.top + box.height) * sc, w = box.width * sc, h = box.height * sc;
    renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h); renderer.render(scene, cctvCam);
  }
  updateInfo(t);
  if (window.__twinInfo) window.__twinInfo(t);
  const ld = $('loading'); if (ld && !ld.hidden) { ld.style.opacity = 0; setTimeout(() => { ld.hidden = true; }, 400); }
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const touring = window.__twinTour && window.__twinTour(dt);
  // 로봇 움직임 시계: 둘러보기는 시뮬 시각(영상과 같게), 재생 중에는 배속과 상관없이 실제 1초 = 1초
  if (touring) ANIM = state.t * 60; else if (state.playing) ANIM += dt;
  if (state.playing && !touring) { state.t += dt * state.speed / 60; if (state.t > T1) state.t = T0; }
  if (camAnim) { camAnim.t = Math.min(1, camAnim.t + dt / 1.4); const k = ease(camAnim.t); camera.position.lerpVectors(camAnim.p0, camAnim.p1, k); controls.target.lerpVectors(camAnim.q0, camAnim.q1, k); if (camAnim.t >= 1) camAnim = null; }
  controls.update();
  renderAll();
  requestAnimationFrame(loop);
}

// 조작
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => goView(b.dataset.view)));
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => { state.speed = +b.dataset.speed; document.querySelectorAll('[data-speed]').forEach((o) => o.classList.toggle('on', o === b)); }));
function setMode(m) { state.mode = m; document.querySelectorAll('[data-mode]').forEach((o) => o.classList.toggle('on', o.dataset.mode === m)); }
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
function setFill(k) { FILL = k; document.querySelectorAll('[data-fill]').forEach((o) => o.classList.toggle('on', o.dataset.fill === k)); }
document.querySelectorAll('[data-fill]').forEach((b) => b.addEventListener('click', () => setFill(b.dataset.fill)));
const pp = $('pp');
function setPlay(p) { state.playing = p; pp.textContent = p ? '❚❚' : '▶'; pp.classList.toggle('on', p); pp.setAttribute('aria-label', p ? '멈춤' : '재생'); }
pp.addEventListener('click', () => setPlay(!state.playing));
$('slider').addEventListener('input', (e) => { state.t = +e.target.value; });
window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.target.closest('button, input, select, a, li')) { e.preventDefault(); setPlay(!state.playing); } });

// 둘러보기 '배송 경로 최적화 → 적재 위치' 패널: 기사 8(내부 번호 7) 2회전의 실제 정류장 10곳 · 최적화된 방문 순서 · 구역 · 카세트.
// 진행 k(0~1): 정류장 표시 → 방문 순서대로 경로를 그으며 구역 색 → 방문 순서대로 상자가 그 구역 카세트에 참
const RP = (() => {
  const RD = window.ROUTE_DATA, el = $('routePanel');
  if (!RD || !el) return null;
  const T = RD.drivers[7][1], ZC = ['#3b4fd8', '#0e9384', '#e38a12', '#c0399b', '#5b6478'];
  const S = T.s.map(([lat, lng, n], i) => ({ lat, lng, n, z: T.z[i] })), O = T.o, m = O.length;
  const total = S.reduce((a, s) => a + s.n, 0);
  // 지도 좌표: 정류장 묶음에 맞춰 여백 50
  const kx = Math.cos((S[0].lat * Math.PI) / 180);
  const xs = S.map((s) => s.lng * kx), ys = S.map((s) => -s.lat);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sc = Math.min(360 / (x1 - x0 || 1), 210 / (y1 - y0 || 1));
  const P = S.map((s, i) => [50 + (xs[i] - x0) * sc + (360 - (x1 - x0) * sc) / 2, 40 + (ys[i] - y0) * sc + (210 - (y1 - y0) * sc) / 2]);
  // 터미널은 약 2km 밖: 정류장 묶음에서 실제 방향으로 그림 가장자리에 표시하고 점선으로만 이음
  const cxm = P.reduce((a, p) => a + p[0], 0) / P.length, cym = P.reduce((a, p) => a + p[1], 0) / P.length;
  const tdx = (RD.term[1] * kx - (x0 + x1) / 2), tdy = (-RD.term[0] - (y0 + y1) / 2), tk = Math.min((tdx > 0 ? 425 - cxm : 35 - cxm) / (tdx || 1e-9), (tdy > 0 ? 312 - cym : 20 - cym) / (tdy || 1e-9));
  const term = [cxm + tdx * tk, cym + tdy * tk];
  const route = O.map((i) => P[i]);
  const seg = [0, ...route.slice(1).map((p, i) => Math.hypot(p[0] - route[i][0], p[1] - route[i][1]))], segSum = seg.reduce((a, b) => a + b, 0) || 1;
  let map = `<rect x="0" y="0" width="460" height="330" fill="#f1f4f9"/>`;
  for (let g = 30; g < 460; g += 40) map += `<line x1="${g}" y1="0" x2="${g}" y2="330" stroke="#e2e8f0"/>`;
  for (let g = 30; g < 330; g += 40) map += `<line x1="0" y1="${g}" x2="460" y2="${g}" stroke="#e2e8f0"/>`;
  map += `<g id="rpTerm" opacity="0"><line x1="${term[0]}" y1="${term[1]}" x2="${route[0][0]}" y2="${route[0][1]}" stroke="#94a3b8" stroke-width="2" stroke-dasharray="5 5"/><line x1="${route[m - 1][0]}" y1="${route[m - 1][1]}" x2="${term[0]}" y2="${term[1]}" stroke="#94a3b8" stroke-width="2" stroke-dasharray="5 5"/></g>`;
  map += `<polyline id="rpLine" points="${route.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#0e1440" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>`;
  map += `<rect x="${term[0] - 34}" y="${term[1] - 14}" width="68" height="24" rx="7" fill="#0e1440"/><text x="${term[0]}" y="${term[1] + 3}" fill="#fff" font-size="12" font-weight="800" text-anchor="middle">터미널</text>`;
  O.forEach((i, v) => {
    const [x, y] = P[i];
    map += `<g id="rpS${i}" opacity="0"><circle cx="${x}" cy="${y}" r="15" fill="#94a3b8" stroke="#fff" stroke-width="3"/><text x="${x}" y="${y + 5}" fill="#fff" font-size="14" font-weight="900" text-anchor="middle">${v + 1}</text></g>`;
  });
  $('rpMap').innerHTML = map;
  $('rpHead').innerHTML = `<b>기사 8 · 2회전</b> 배송지 ${m}곳 · 상자 ${total}개 · 도로 ${(T.len / 1000).toFixed(1)} km`;
  $('rpSteps').innerHTML = [
    ['배송 순서 최적화', '실제 도로망으로 방문 순서를 정함 (회전·일방통행 반영)'],
    ['순서대로 구역 5개로 나눔', '앞 배송지가 구역 1'],
    ['상자마다 카세트 안 자리 계산', '구역 1 카세트가 문 쪽 · 첫 배송지 상자가 맨 앞'],
  ].map(([a, b], k) => `<li id="rpL${k}"><i>${k + 1}</i><span>${a}<small>${b}</small></span></li>`).join('');
  // 탑차 짐칸 그림: 왼쪽이 안쪽(구역 5), 오른쪽이 문(구역 1)
  const zoneN = [0, 0, 0, 0, 0]; S.forEach((s) => { zoneN[s.z] += s.n; });
  let tr = `<rect x="6" y="18" width="380" height="112" rx="8" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/><rect x="386" y="18" width="8" height="112" fill="#0e1440"/><text x="404" y="78" fill="#0e1440" font-size="12" font-weight="800" text-anchor="middle" transform="rotate(90 404 74)">문</text>`;
  tr += `<text x="10" y="12" fill="#64748b" font-size="11" font-weight="700">짐칸 안쪽</text>`;
  const boxes = [];
  for (let z = 0; z < 5; z++) {
    const cx = 340 - z * 72, x = cx - 32;
    tr += `<rect x="${x}" y="26" width="64" height="96" rx="6" fill="#fff" stroke="${ZC[z]}" stroke-width="3"/><text x="${cx}" y="146" fill="${ZC[z]}" font-size="12" font-weight="800" text-anchor="middle">구역 ${z + 1}</text>`;
    for (let q = 0; q < zoneN[z]; q++) { const c = q % 6, r = Math.floor(q / 6); boxes.push([z, x + 4 + c * 9.6, 113 - r * 10]); }
  }
  // 방문 순서대로 상자가 들어가도록: 정류장별로 그 구역 칸을 앞에서부터 씀
  const used = [0, 0, 0, 0, 0], perZone = [0, 1, 2, 3, 4].map((z) => boxes.filter((b) => b[0] === z)), seq = [];
  O.forEach((i) => { const s = S[i]; for (let q = 0; q < s.n; q++) seq.push(perZone[s.z][used[s.z]++]); });
  seq.forEach(([z, x, y], q) => { tr += `<rect class="rpB" data-q="${q}" x="${x}" y="${y}" width="8.5" height="8.5" rx="1.5" fill="${ZC[z]}" opacity="0"/>`; });
  $('rpTruck').innerHTML = tr;
  const line = $('rpLine'), tg = $('rpTerm'), dots = O.map((i) => $(`rpS${i}`)), bx = [...document.querySelectorAll('#rpTruck .rpB')], steps = [0, 1, 2].map((k) => $(`rpL${k}`));
  // 경로 길이 비율로, 각 정류장에 선이 닿는 진행값
  const reach = []; let acc = 0; for (let v = 0; v < m; v++) { acc += seg[v]; reach.push(acc / segSum); }
  return {
    el,
    update(k) {
      const a = Math.min(1, Math.max(0, k / 0.08)), r = Math.min(1, Math.max(0, (k - 0.08) / 0.47)), f = Math.min(1, Math.max(0, (k - 0.58) / 0.38));
      line.setAttribute('stroke-dashoffset', String(1 - r)); tg.setAttribute('opacity', String(a));
      dots.forEach((g, v) => { g.setAttribute('opacity', String(a)); g.firstChild.setAttribute('fill', r >= reach[v] - 1e-6 ? ZC[S[O[v]].z] : '#94a3b8'); });
      const nOn = Math.round(f * total);
      bx.forEach((b, q) => b.setAttribute('opacity', q < nOn ? '1' : '0'));
      steps.forEach((li, j) => li.classList.toggle('on', j === 0 ? k > 0.02 : j === 1 ? r > 0.5 : f > 0));
    },
  };
})();

// 바깥(녹화·둘러보기)에서 정한 장면 상태를 적용: 시각·모드·카메라·자막·레이어
function applyState(o) {
  if (o.t != null) state.t = o.t;
  if (rec) ANIM = state.t * 60;   // 녹화는 한 장씩 그리므로 로봇 움직임도 시뮬 시각으로
  if (o.mode) setMode(o.mode);
  if (o.fill) setFill(o.fill);
  FOLLOW = o.follow ?? -1; followTag.visible = FOLLOW >= 0 && state.t < arriveV[FOLLOW];
  if (FOLLOW >= 0) {   // 상자를 따라가는 카메라: 상자 위치 + 어긋남
    const [x, z] = linePos(FOLLOW, Math.max(state.t, P.release[FOLLOW]), 'readybox'), f = o.followOff || [-4, 2.2, 3.5];
    followTag.position.set(x, LINE_Y + 0.8, z);
    o.cam = [[x + f[0], LINE_Y + f[1], z + f[2]], [x + 1.2, LINE_Y + 0.2, z]];
  }
  if ((o.look || 'day') !== applyState.look) { applyState.look = o.look || 'day'; setLook(applyState.look); }
  UANIM = o.anim ?? null;
  FOCUS = o.focus ?? -1; vanCut.visible = false;
  for (const w of L.walls) w.visible = FOCUS < 0;   // 단면 볼 때는 벽을 걷어 안팎을 한 화면에
  shutters.visible = FOCUS < 0;
  for (const z of L.zones) z.visible = !!o.zones;
  if (o.cam) { camera.position.set(...o.cam[0]); controls.target.set(...o.cam[1]); camera.lookAt(controls.target); }
  if (o.layers) for (const [k, v] of Object.entries(o.layers)) { layerOn[k] = v; const el = document.querySelector(`[data-layer="${k}"]`); if (el) el.checked = v; }
  applyLayers();
  const ti = $('title'); ti.style.display = o.title ? 'flex' : 'none';
  if (o.title) { $('ti0').textContent = o.title[0]; $('ti1').textContent = o.title[1]; $('ti2').textContent = o.title[2]; ti.style.opacity = o.titleA ?? 1; }
  if (RP) { if (o.route != null) { RP.el.style.display = 'flex'; RP.el.style.opacity = o.routeA ?? 1; RP.update(o.route); } else RP.el.style.display = 'none'; }
  const cp = $('cap'); cp.style.display = o.cap ? 'block' : 'none';
  if (o.cap) { $('cap1').textContent = o.cap[0]; $('cap2').textContent = o.cap[1]; cp.style.opacity = o.capA ?? 1; }
  camera.updateMatrixWorld();
}

applyLayers();
goView('aerial', true);
state.t = 30;
if (rec) {
  document.body.classList.add('rec');
  // 녹화: 바깥에서 상태를 정하고 한 장씩 그림
  // 영상에는 조작 막대를 빼고 시각만 작게 보임
  $('top').style.display = 'none'; $('play').style.display = 'none'; $('recClock').style.display = 'block';
  window.twin = {
    set(o) { applyState(o); renderAll(); },
    VIEWS, bayX,
  };
  window.READY = true;
} else {
  initLive();
  setPlay(QS.get('play') !== '0');
  requestAnimationFrame(loop);
}

// =====================================================================
// 실시간 화면 도우미: 단계 패널, 1분 둘러보기, 보기 설정, 도움말, 단축키
// =====================================================================
function initLive() {
  const RBR = RB['17'].rows, CUR = D.current.drivers, TR = D.trunks;
  const srt = (a) => Float64Array.from(a).sort();
  const S = {
    trk: srt(TR.arrive),
    rb: { d1: srt(RBR.dep1), d2: srt(RBR.dep2), end: srt(RBR.end) },
    cur: { d1: srt(CUR.dep1), d2: srt(CUR.dep2), end: srt(CUR.end) },
  };
  const atTerm = (rows, t) => { let n = 0; for (let d = 0; d < ND; d++) if (atTerminal(rows, d, t)) n++; return n; };

  // 단계: 레디박스 기준 시각, 누르면 그 시각 · 그 장소로
  const PH = [
    { t: 0, v: 'dock', go: 2, name: '간선 하차 · 바코드 판독', rb: '간선 차량이 도착하면 텔레스코픽 컨베이어와 하차 로봇이 바로 하차하고, 도크별 스캔 터널에서 바코드를 판독합니다.', cur: '간선 차량에서 작업자가 상자를 내려 분류 라인에 올립니다.' },
    { t: 30, v: 'cell', go: 34, name: '셀 로봇 사전 적재', rb: '분류된 물품을 흡착 팔과 격자 로봇이 기사별 카세트에 배송 순서대로 적재합니다.', cur: '기사들이 레일 앞에 차를 대고 섞여 내려오는 상자 중 담당 물품을 직접 고릅니다.' },
    { t: 63, v: 'bay', go: 66, name: '1회전 상차 · 출차', rb: '다 찬 카세트 5개 묶음을 AMR 이 출고대로 옮겨 두고, 기사가 도착하면 무빙 플로어가 묶음째 짐칸에 실어 바로 출차합니다.', cur: '고른 상자를 바닥에 정렬한 뒤 하나씩 들어 차량에 싣습니다.' },
    { t: 82, v: 'cell', go: 150, name: '1회전 배송 · 2회전 적재', rb: '기사가 배송하는 동안 남은 간선 물품으로 2회전 카세트를 채웁니다.', cur: '늦게 출차한 기사들이 아직 레일 앞에서 선별·상차 중입니다.' },
    { t: 240, v: 'bay', go: 250, name: '2회전 상차 · 출차', rb: '복귀한 차량에서 빈 묶음을 내리고, AMR 이 옮겨 둔 2회전 묶음을 실어 출차합니다.', cur: '복귀한 기사가 2회전 물품을 다시 고르고 싣습니다.' },
    { t: 294, v: 'aerial', go: 420, name: '배송 · 복귀', rb: '모든 차량이 배송에 나가 있고, 배송을 마친 차량부터 복귀합니다.', cur: '현행은 출차가 늦은 만큼 배송도 늦게 끝납니다.' },
  ];
  $('phases').innerHTML = PH.map((p, k) => `<li data-k="${k}" tabindex="0"><time>${clock(p.t)}</time><span>${p.name}</span></li>`).join('');
  const jump = (k) => { endTour(); state.t = PH[k].go; goView(PH[k].v); };
  $('phases').addEventListener('click', (e) => { const li = e.target.closest('li[data-k]'); if (li) jump(+li.dataset.k); });
  $('phases').addEventListener('keydown', (e) => { const li = e.target.closest('li[data-k]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); jump(+li.dataset.k); } });
  $('infoX').addEventListener('click', () => { const m = $('info').classList.toggle('min'); $('infoX').textContent = m ? '펼치기' : '접기'; $('infoX').setAttribute('aria-expanded', !m); });
  if (window.innerWidth < 820) { $('info').classList.add('min'); $('infoX').textContent = '펼치기'; }

  // 재생 막대 눈금
  $('ticks').innerHTML = [0, 120, 240, 360, 480, 600].map((m) => `<span style="left:${((m - T0) / (T1 - T0)) * 100}%">${clock(m).slice(0, 2)}시</span>`).join('');

  // 패널 내용: 초당 몇 번만 고침
  let lastInfo = -1, lastKey = '';
  window.__twinInfo = (t) => {
    const now = performance.now();
    if (now - lastInfo < 200) return;
    lastInfo = now;
    let k = 0;
    PH.forEach((p, i) => { if (t >= p.t) k = i; });
    const cur = state.mode === 'current';
    const key = `${k}|${state.mode}`;
    if (key !== lastKey) {
      lastKey = key;
      $('phNow').textContent = t < 0 ? '간선 도착 전' : PH[k].name;
      $('phDesc').textContent = t < 0 ? '07:00부터 간선 차량이 도착합니다.' : state.mode === 'split' ? `레디박스: ${PH[k].rb}` : cur ? `현행: ${PH[k].cur}` : PH[k].rb;
      document.querySelectorAll('#phases li').forEach((li, i) => { li.classList.toggle('on', t >= 0 && i === k); li.classList.toggle('past', i < k); });
    }
    const row = (label, a, b) => `<tr><td>${label}</td><td>${a}</td><td class="rb">${b}</td></tr>`;
    const c = (x) => upper(x, t);
    $('stats').innerHTML = `<table><thead><tr><th></th><th>현행</th><th>레디박스</th></tr></thead><tbody>`
      + row('간선 도착', `${c(S.trk)}/${NT}`, `${c(S.trk)}/${NT}`)
      + row('터미널에 있는 기사', `${atTerm(CUR, t)}명`, `${atTerm(RBR, t)}명`)
      + row('1회전 출차', `${c(S.cur.d1)}/${ND}`, `${c(S.rb.d1)}/${ND}`)
      + row('2회전 출차', `${c(S.cur.d2)}/${ND}`, `${c(S.rb.d2)}/${ND}`)
      + row('배송 끝', `${c(S.cur.end)}/${ND}`, `${c(S.rb.end)}/${ND}`)
      + row('카세트 적재', '–', `${Math.round((100 * upper(RB['17'].filledAll, t)) / NP)}%`)
      + `</tbody></table><div class="hint">같은 물량 · 같은 간선 도착으로 두 방식을 함께 셉니다. 현행은 모의실험 값, 레디박스는 셀당 격자 로봇 4대(시간당 9,000개)를 가정한 시연 일정입니다. 화면 아래 '나란히 비교'로 두 장면을 좌우로 볼 수 있습니다.</div>`;
  };

  // 알림 한 줄
  let toastT = 0;
  const toast = (msg) => { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); };
  const MODE_MSG = { current: '현행: 기사가 레일 앞에서 직접 선별·상차하는 지금 방식', readybox: '레디박스: 로봇이 배송 순서대로 카세트에 미리 적재', split: '나란히 비교: 왼쪽 현행 · 오른쪽 레디박스, 같은 시각' };
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => toast(MODE_MSG[b.dataset.mode])));

  // 보기 설정 · 도움말
  const pop = $('layPop');
  $('layBtn').addEventListener('click', (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; $('layBtn').setAttribute('aria-expanded', !pop.hidden); });
  document.addEventListener('click', (e) => { if (!pop.hidden && !e.target.closest('#layPop')) { pop.hidden = true; $('layBtn').setAttribute('aria-expanded', false); } });
  const help = (on) => { $('help').hidden = !on; if (on) $('helpX').focus(); };
  $('helpBtn').addEventListener('click', () => help(true));
  $('helpX').addEventListener('click', () => help(false));
  $('help').addEventListener('click', (e) => { if (e.target === $('help')) help(false); });

  // 1분 둘러보기: 영상 각본(tour.mjs)을 화면 안에서 재생, 끝나면 원래 화면으로
  const TOUR = { on: false, sec: 0, saved: null };
  const shotStart = []; TOUR_SHOTS.reduce((a, s) => { shotStart.push(a); return a + s.len; }, 0);
  function startTour() {
    $('welcome').hidden = true; help(false); pop.hidden = true;
    TOUR.saved = { layers: { ...layerOn }, mode: state.mode, playing: state.playing, t: state.t };
    TOUR.on = true; TOUR.sec = 0;
    document.body.classList.add('touring'); $('tourBar').hidden = false;
    controls.enabled = false;
  }
  function endTour() {
    if (!TOUR.on) return;
    TOUR.on = false;
    document.body.classList.remove('touring'); $('tourBar').hidden = true;
    controls.enabled = true;
    const sv = TOUR.saved;
    applyState({ t: 30, mode: sv.mode, layers: sv.layers, look: 'day' });
    goView('aerial'); setPlay(true);
    toast('이제 직접 둘러보세요 · 위쪽 장소 버튼이나 왼쪽 단계를 눌러 보세요');
  }
  window.__twinTour = (dt) => {
    if (!TOUR.on) return false;
    TOUR.sec += dt;
    if (TOUR.sec >= TOUR_LEN) { endTour(); return false; }
    applyState(tourAt(TOUR.sec));
    let n = 0; shotStart.forEach((s0, i) => { if (TOUR.sec >= s0) n = i; });
    $('tourStep').textContent = `둘러보는 중 ${n + 1} / ${TOUR_SHOTS.length}`;
    $('tourProg').style.width = `${(100 * TOUR.sec) / TOUR_LEN}%`;
    return true;
  };
  $('tourBtn').addEventListener('click', startTour);
  $('wTour').addEventListener('click', startTour);
  $('tourX').addEventListener('click', endTour);
  $('wFree').addEventListener('click', () => { $('welcome').hidden = true; });

  // 단축키
  const VK = ['aerial', 'dock', 'line', 'cell', 'bay', 'follow', 'plan'];
  window.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea')) return;
    if (e.key === 'Escape') { if (TOUR.on) endTour(); help(false); pop.hidden = true; $('welcome').hidden = true; return; }
    if (TOUR.on) return;
    if (e.key >= '1' && e.key <= '7') goView(VK[+e.key - 1]);
    else if (e.code === 'ArrowRight') state.t = Math.min(T1, state.t + 5);
    else if (e.code === 'ArrowLeft') state.t = Math.max(T0, state.t - 5);
    else if (e.key === 't' || e.key === 'T') startTour();
    else if (e.key === 'h' || e.key === 'H' || e.key === '?') help($('help').hidden);
  });

  // 처음 안내: 한 번만
  try { if (!localStorage.getItem('rbTwinSeen')) { $('welcome').hidden = false; localStorage.setItem('rbTwinSeen', '1'); } } catch (_) { $('welcome').hidden = false; }
  canvas.addEventListener('pointerdown', () => { $('welcome').hidden = true; });

  // 주소로 첫 장면 정하기 (발표 시연 페이지가 씀): ?t=08:10&mode=split&view=dock&speed=60&play=0&tour=1
  if ([...QS.keys()].length) $('welcome').hidden = true;
  const tq = QS.get('t');
  if (tq) { const m = /^(\d{1,2}):(\d{2})$/.exec(tq), v = m ? +m[1] * 60 + +m[2] - 420 : Number(tq); if (Number.isFinite(v)) state.t = Math.max(T0, Math.min(T1, v)); }
  if (['current', 'readybox', 'split'].includes(QS.get('mode'))) setMode(QS.get('mode'));
  if (VK.includes(QS.get('view'))) goView(QS.get('view'), true);
  const sp = Number(QS.get('speed')); if (sp > 0) { const b = document.querySelector(`[data-speed="${sp}"]`); if (b) b.click(); }
  if (QS.get('tour') === '1') setTimeout(startTour, 800);
}
