// 헤드리스 Chrome 열기 (playwright-core + 이 컴퓨터에 설치된 Chrome). 정지 화면 · 영상 프레임 · 점검 스크립트가 같이 씀.
// 브라우저를 따로 내려받지 않으려고 playwright 대신 playwright-core 와 설치된 Chrome 을 씀.
import { chromium, devices } from 'playwright-core';

export { devices };

// WebGL 을 그래픽 카드로 그리게 함 (트윈 녹화가 소프트웨어 렌더링으로 떨어지지 않게). d3d11 은 윈도우에만 있음
export const GPU_ARGS = [...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--force-device-scale-factor=1'];

/** 설치된 Chrome 을 화면 없이 띄움. */
export const launch = (opts = {}) => chromium.launch({ channel: 'chrome', headless: true, ...opts });
