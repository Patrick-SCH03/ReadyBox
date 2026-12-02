// 공용 도우미: 운영 관리(ops) · 카카오 지도(kakao.js) · 배송 기사 앱(driver)이 같이 씀. window.RBC
// 시각 단위는 분(07:00 = 0). 지도 좌표는 [경도, 위도].
(() => {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  window.RBC = {
    // 분 → 'HH:MM' (07:00 이전 음수 분도 처리)
    clock: (m) => { const v = Math.round(7 * 60 + m); return `${pad(Math.floor(v / 60))}:${pad(((v % 60) + 60) % 60)}`; },
    // 정렬된 배열에서 t 이하인 값의 개수 (이분 탐색)
    upper(a, t) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m; } return lo; },
    sorted: (arr) => Float64Array.from(arr).sort(),
    fmt: (n) => Math.round(n).toLocaleString('ko-KR'),
    clamp: (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)),
    // 사람이 쓴 글(신고 · 메모)을 innerHTML 에 넣기 전에 태그 글자를 바꿈
    esc: (x) => String(x).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])),
    // 바뀐 때만 innerHTML 을 고침 (자주 다시 그려도 깜빡이지 않게)
    setHTML(el, html) { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } },
    ZC: ['#3b4fd8', '#0e9384', '#e38a12', '#c0399b', '#5b6478'],   // 카세트 구역 1~5 색
    // 셀 이름: 앞 절반이 A열, 뒤 절반이 B열 (A1~A10, B1~B10)
    cellName: (c, n = 20) => (c < n / 2 ? 'A' : 'B') + ((c % (n / 2)) + 1),
    // 도크(탑차 자리) 이름: 앞 절반이 북쪽 N01~, 뒤 절반이 남쪽 S01~
    dockOf: (d, n = 120) => `${d < n / 2 ? 'N' : 'S'}${pad((d % (n / 2)) + 1)}`,
    // 경로 [[경도, 위도]...] 위에서 길이 비율 k 인 점
    along(path, k) {
      if (path.length < 2) return path[0];
      let tot = 0; const seg = [];
      for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(d); tot += d; }
      let goal = Math.max(0, Math.min(1, k)) * tot;
      for (let i = 0; i < seg.length; i++) {
        if (goal <= seg[i] || i === seg.length - 1) { const f = seg[i] ? Math.min(1, goal / seg[i]) : 0; return [path[i][0] + (path[i + 1][0] - path[i][0]) * f, path[i][1] + (path[i + 1][1] - path[i][1]) * f]; }
        goal -= seg[i];
      }
      return path[path.length - 1];
    },
    // 길찾기 구간 하나 → 교통 상태별 조각 [[상태, 경로]...] (상태 0 = 정보 없음)
    trafficPieces(sec) {
      const tr = sec.traffic && sec.traffic.length ? sec.traffic : [[0, 0]], out = [];
      for (let q = 0; q < tr.length; q++) { const a = tr[q][1], b = q + 1 < tr.length ? tr[q + 1][1] : sec.path.length - 1; if (b > a) out.push([tr[q][0], sec.path.slice(a, b + 1)]); }
      return out;
    },
  };
})();
