// 시연 영상 각본: 영상 초 → 트윈 상태 (시뮬 시각 분, 모드, 카메라, 자막). 시각은 07:00 이 0분
// 레디박스만 보여 줌. 상자 하나(기사 8, 내부 번호 7)를 따라 하차 → 스캔 → 셀 → 카세트 → 탑차 순서로 감
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
const mix = (A, B, k) => [A[0].map((v, i) => lerp(v, B[0][i], k)), A[1].map((v, i) => lerp(v, B[1][i], k))];
const BX7 = -56.25;   // 기사 8 자리 x (내부 번호 7)
const P7 = 352;       // 따라가는 상자: 기사 8, 07:33 가운데 하차대

const SHOTS = [
  { len: 4, t: [-5, 0], cam: [[[-110, 95, 130], [0, 0, 0]], [[-80, 80, 115], [0, 0, 0]]],
    title: ['가상 서브터미널 · 디지털 트윈', 'READY BOX 터미널', '도착부터 출차까지'] },
  { len: 4, t: [0, 30], zones: true, cam: [[[-80, 70, 100], [-10, 0, 0]], [[-100, 45, 60], [-50, 0, 0]]],
    cap: ['07:00 간선 도착', '물품 이동 경로: 분류 라인 → 셀 → 카세트 → 배송 차량'] },
  { len: 6, t: [30, 33.78], cam: [[[-72, 6.2, 8], [-93, 1.5, 0]], [[-68, 5.5, 6], [-90, 1.2, 0]]],
    cap: ['① 텔레스코픽 컨베이어와 하차 로봇이 바로 하차', '물품은 처음부터 바닥에 내려지지 않습니다'] },
  { len: 4, t: [33.78, 34.0], follow: P7, labels: false,
    cap: ['② 바코드를 한 번 판독', '이 물품의 기사 · 구역 · 카세트 위치가 확정됩니다'] },
  { len: 9, t: [34.0, 34.0], route: true, labels: false, cam: [[[-72, 42, 62], [-38, 0, 2]], [[-66, 38, 56], [-38, 0, 2]]],
    cap: ['③ 배송 경로 최적화 → 적재 위치 계산', '배송 순서대로 구역을 나눠 상자마다 카세트 안 자리를 미리 정합니다'] },
  { len: 5, t: [34.0, 34.4], follow: P7, followOff: [-3.5, 2.6, 4.2], labels: false,
    cap: ['④ 휠 분기가 기사 8의 셀로 보냄', '셀 1개 = 기사 6명 · 카세트 30개'] },
  { len: 10, t: [34.4, 35.2], cam: [[[-44, 6.4, 9.2], [-52.5, 1.2, 3.5]], [[-48, 5.6, 8.6], [-54, 1.2, 4]]], labels: false,
    cap: ['⑤ 흡착 팔이 격자 로봇 받침에 올림', '⑥ 격자 로봇이 계산된 카세트 자리에 놓음'] },
  { len: 6, t: [64.2, 67.5], cam: [[[BX7 + 4.2, 6.2, 9.6], [BX7, 0.5, 5.6]], [[BX7 + 3.4, 5.6, 10.4], [BX7, 0.6, 6.6]]], labels: false,
    cap: ['카세트 5개 = 한 묶음 · 배송 구역 5개', '다 차면 AMR 이 묶음째 출고대로 옮깁니다'] },
  { len: 4.5, t: [67.4, 69.0], cam: [[[BX7 + 1.3, 2.0, 8.3], [BX7, 1.2, 13.5]], [[BX7 + 1.2, 1.95, 8.9], [BX7, 1.2, 14]]], labels: false,
    cap: ['⑦ 기사 8 도착 08:06 · 도크 문 개방', '카세트 묶음이 문 앞 출고대에 대기'] },
  { len: 5.5, t: [68.9, 70.8], cam: [[[BX7 + 9.5, 2.1, 11.6], [BX7, 1.3, 11.6]], [[BX7 + 8.5, 2.0, 12.0], [BX7, 1.3, 12.0]]], labels: false, focus: 7,
    cap: ['무빙 플로어가 묶음째 짐칸으로', '개별 선별 없이 08:11 출차'] },
  { len: 6, t: [250.5, 255.8], cam: [[[BX7 + 12, 6.5, 27], [BX7, 1.2, 12]], [[BX7 + 9, 5.5, 24], [BX7, 1.2, 12]]], labels: false,
    cap: ['⑧ 2회전도 같은 방식', '실내에서 적재 후 문 밖 차량으로 · 11:15 출차'] },
  { len: 6, t: [75, 640], cam: [[[-40, 70, 100], [5, 0, 0]], [[70, 85, 115], [0, 0, 0]]],
    cap: ['하루 전체', '물품 25,000개가 바닥을 거치지 않고 배송 차량 120대로'] },
];
export const TOUR_LEN = SHOTS.reduce((a, s) => a + s.len, 0);
export const TOUR_SHOTS = SHOTS;

export function tourAt(sec) {
  let s0 = 0;
  for (const s of SHOTS) {
    if (sec < s0 + s.len || s === SHOTS[SHOTS.length - 1]) {
      const k = Math.min(1, (sec - s0) / s.len), e = ease(k);
      const fadeIn = Math.min(1, (sec - s0) / 0.6), fadeOut = Math.min(1, (s0 + s.len - sec) / 0.6);
      const cam = s.cam ? mix(s.cam[0], s.cam[1], e) : null;
      return {
        t: lerp(s.t[0], s.t[1], k), mode: 'readybox', cam,
        follow: s.follow ?? null, followOff: s.followOff,
        anim: sec,   // 하차 로봇 팔은 장면을 빨리 돌려도 제 속도로
        look: 'cine', focus: s.focus ?? -1, zones: !!s.zones,
        layers: { cctv: false, labels: s.labels ?? true, roof: !cam || cam[0][1] < 30 },   // 하늘에서 볼 때는 지붕을 끔
        title: s.title || null, titleA: Math.min(fadeIn, fadeOut),
        cap: s.cap || null, capA: Math.min(fadeIn, fadeOut),
        route: s.route ? k : null, routeA: Math.min(fadeIn, fadeOut),
      };
    }
    s0 += s.len;
  }
}
