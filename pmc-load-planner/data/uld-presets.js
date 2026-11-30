/**
 * data/uld-presets.js
 * ULD(팔레트) 규격 프리셋 — 적재 가능 내측 치수(cm) / 최대 허용 중량(kg)
 * 실제 운용 값은 항공사·기종·Contour 별로 상이하므로 현장 기준에 맞게 수정해서 사용.
 */
window.PMC_DATA = window.PMC_DATA || {};
window.PMC_DATA.uldPresets = [
  { id: 'pmc-default', label: 'PMC 기본 (300×230×160)', w: 300, d: 230, h: 160, maxWeight: 4500 },
  { id: 'pmc-lower',   label: 'PMC Lower Deck (300×230×160)', w: 300, d: 230, h: 160, maxWeight: 5035 },
  { id: 'pmc-main',    label: 'PMC Main Deck Q7 (300×230×290)', w: 300, d: 230, h: 290, maxWeight: 6800 },
  { id: 'pag',         label: 'PAG (300×210×160)', w: 300, d: 210, h: 160, maxWeight: 4626 },
  { id: 'pla',         label: 'PLA (300×140×160)', w: 300, d: 140, h: 160, maxWeight: 3175 },
  { id: 'custom',      label: '사용자 정의', w: null, d: null, h: null, maxWeight: null }
];
