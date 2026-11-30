/**
 * data/sample-cargo.js
 * 기본 샘플 화물 목록 및 저장소 초기 폴더 구조
 */
window.PMC_DATA = window.PMC_DATA || {};

window.PMC_DATA.sampleCargo = [
  { id: 'c1', name: '대형 박스 (A)', w: 120, d: 100, h: 80, weight: 150, count: 4,  uprightOnly: true,  color: '#3b82f6' },
  { id: 'c2', name: '중형 박스 (B)', w: 100, d: 80,  h: 70, weight: 90,  count: 6,  uprightOnly: false, color: '#10b981' },
  { id: 'c3', name: '소형 박스 (C)', w: 60,  d: 50,  h: 40, weight: 30,  count: 16, uprightOnly: false, color: '#f59e0b' }
];

// 저장소 최초 실행 시 생성되는 기본 디렉토리
window.PMC_DATA.defaultFolders = [
  '/적재계획',
  '/화물템플릿',
  '/내보내기'
];
