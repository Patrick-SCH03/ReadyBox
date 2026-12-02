// 화면 공통 설정 (운영 관리 · 기사 앱 · 발표 진행 화면이 같이 읽음).
// kakaoJsKey: 카카오 JavaScript 키. 비어 있으면 카카오맵 대신 그림 지도로 뜨고, 기사 앱 길안내는 카카오맵 링크로 열림.
//   저장소에는 비워 두고 .env 의 KAKAO_JS_KEY 에 넣음: 로컬 서버(tools/serve.mjs)와 배포(tools/deploy.mjs)가 이 자리에 채워서 내보냄.
//   JavaScript 키는 브라우저에 그대로 보이는 키라 카카오 디벨로퍼스에 등록한 도메인에서만 동작함.
// 도로를 따라가는 경로(길찾기)는 REST 키가 필요하고, 그 키는 서버 환경 변수 KAKAO_REST_KEY 에만 둠.
window.READYBOX_CONFIG = {
  kakaoJsKey: '',
  // 길찾기 중계 주소 (배포: Vercel 서버 함수 api/route, 로컬: tools/serve.mjs)
  routeApi: '/api/route',
};
