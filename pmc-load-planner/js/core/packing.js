/**
 * js/core/packing.js
 * 3D Bin Packing 엔진 — Extreme Point + FFD + 지지 면적 검증 + 무게중심(CG) 산출
 *  - 정렬 전략 3종(부피 / 바닥면적 / 중량)을 모두 계산 후 최적 결과 채택
 *  - 좌표계: X = 가로(W), Y = 세로(D), Z = 높이(H), 원점 = 팔레트 좌측 안쪽 바닥 모서리
 */
(function (global) {
  'use strict';

  const EPS = 1e-5;
  const SUPPORT_RATIO = 0.65;

  function getOrientations(w, d, h, uprightOnly) {
    const raw = uprightOnly
      ? [[w, d, h], [d, w, h]]
      : [[w, d, h], [w, h, d], [d, w, h], [d, h, w], [h, w, d], [h, d, w]];
    const seen = new Set();
    return raw.filter(o => {
      const k = o.join('x');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  function collides(x, y, z, w, d, h, placed, W, D, H) {
    if (x < -EPS || y < -EPS || z < -EPS) return true;
    if (x + w > W + EPS || y + d > D + EPS || z + h > H + EPS) return true;
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (x < p.x + p.w - EPS && x + w > p.x + EPS &&
          y < p.y + p.d - EPS && y + d > p.y + EPS &&
          z < p.z + p.h - EPS && z + h > p.z + EPS) return true;
    }
    return false;
  }

  // 공중 부양 방지: 바닥이거나 하단 면적의 65% 이상이 아래 화물 윗면에 지지
  function supported(x, y, z, w, d, placed) {
    if (z <= 1e-4) return true;
    let area = 0;
    for (let i = 0; i < placed.length; i++) {
      const p = placed[i];
      if (Math.abs(p.z + p.h - z) <= 1e-4) {
        const ox = Math.max(0, Math.min(x + w, p.x + p.w) - Math.max(x, p.x));
        const oy = Math.max(0, Math.min(y + d, p.y + p.d) - Math.max(y, p.y));
        area += ox * oy;
      }
    }
    return area / (w * d) >= SUPPORT_RATIO;
  }

  const SORTERS = {
    volume: (a, b) => (b.volume - a.volume) || (b.weight - a.weight) || (b.origW * b.origD - a.origW * a.origD),
    base:   (a, b) => (b.origW * b.origD - a.origW * a.origD) || (b.volume - a.volume) || (b.weight - a.weight),
    weight: (a, b) => (b.weight - a.weight) || (b.volume - a.volume)
  };

  function expandItems(cargoTypes) {
    const items = [];
    for (const t of cargoTypes) {
      for (let i = 0; i < t.count; i++) {
        items.push({
          typeId: t.id, name: t.name,
          origW: t.w, origD: t.d, origH: t.h,
          weight: t.weight, uprightOnly: !!t.uprightOnly, color: t.color,
          volume: t.w * t.d * t.h
        });
      }
    }
    return items;
  }

  function packOnce(items, pallet) {
    const { w: W, d: D, h: H, maxWeight } = pallet;
    const placed = [], unplaced = [];
    let totalWeight = 0, usedVolume = 0, mx = 0, my = 0, mz = 0;
    let points = [{ x: 0, y: 0, z: 0 }];

    for (const item of items) {
      if (totalWeight + item.weight > maxWeight + EPS) {
        unplaced.push({ ...item, reason: '허용 중량 초과' });
        continue;
      }
      points.sort((a, b) => (a.z - b.z) || (a.y - b.y) || (a.x - b.x));
      const ors = getOrientations(item.origW, item.origD, item.origH, item.uprightOnly);
      let best = null;
      for (let pi = 0; pi < points.length && !best; pi++) {
        const pt = points[pi];
        for (let oi = 0; oi < ors.length; oi++) {
          const [w, d, h] = ors[oi];
          if (!collides(pt.x, pt.y, pt.z, w, d, h, placed, W, D, H) && supported(pt.x, pt.y, pt.z, w, d, placed)) {
            best = { x: pt.x, y: pt.y, z: pt.z, w, d, h };
            break;
          }
        }
      }
      if (!best) {
        unplaced.push({ ...item, reason: '적재 공간 부족' });
        continue;
      }
      placed.push({ ...item, order: placed.length + 1, ...best });
      totalWeight += item.weight;
      usedVolume += best.w * best.d * best.h;
      mx += (best.x + best.w / 2) * item.weight;
      my += (best.y + best.d / 2) * item.weight;
      mz += (best.z + best.h / 2) * item.weight;

      const np = [
        { x: best.x + best.w, y: best.y, z: best.z },
        { x: best.x, y: best.y + best.d, z: best.z },
        { x: best.x, y: best.y, z: best.z + best.h }
      ];
      for (const p of np) {
        if (p.x < W && p.y < D && p.z < H && !points.some(c => c.x === p.x && c.y === p.y && c.z === p.z)) points.push(p);
      }
      // 점유된 후보점 제거 (탐색 비용 절감)
      points = points.filter(c => !(c.x >= best.x - EPS && c.x < best.x + best.w - EPS &&
                                     c.y >= best.y - EPS && c.y < best.y + best.d - EPS &&
                                     c.z >= best.z - EPS && c.z < best.z + best.h - EPS));
    }

    const cgX = totalWeight > 0 ? mx / totalWeight : W / 2;
    const cgY = totalWeight > 0 ? my / totalWeight : D / 2;
    const cgZ = totalWeight > 0 ? mz / totalWeight : 0;
    return {
      placed, unplaced, totalWeight, usedVolume,
      pmcVolume: W * D * H, maxWeight,
      pmcDims: { w: W, d: D, h: H },
      cg: {
        x: cgX, y: cgY, z: cgZ,
        devX: totalWeight > 0 ? ((cgX - W / 2) / (W / 2)) * 100 : 0,
        devY: totalWeight > 0 ? ((cgY - D / 2) / (D / 2)) * 100 : 0
      }
    };
  }

  /**
   * @param {{w,d,h,maxWeight}} pallet
   * @param {Array} cargoTypes
   * @param {'auto'|'volume'|'base'|'weight'} strategy
   */
  function run(pallet, cargoTypes, strategy) {
    const base = expandItems(cargoTypes);
    const keys = (!strategy || strategy === 'auto') ? Object.keys(SORTERS) : [strategy];
    let best = null;
    for (const k of keys) {
      const items = base.slice().sort(SORTERS[k]);
      const r = packOnce(items, pallet);
      r.strategy = k;
      if (!best) { best = r; continue; }
      const dev = x => Math.max(Math.abs(x.cg.devX), Math.abs(x.cg.devY));
      if (r.usedVolume > best.usedVolume + EPS ||
         (Math.abs(r.usedVolume - best.usedVolume) <= EPS && dev(r) < dev(best))) best = r;
    }
    return best;
  }

  function cgStatus(cg) {
    const m = Math.max(Math.abs(cg.devX), Math.abs(cg.devY));
    if (m <= 15) return { level: 'good', label: '균형 양호' };
    if (m <= 25) return { level: 'warn', label: '편심 주의' };
    return { level: 'danger', label: '편심 경고' };
  }

  global.PMC = global.PMC || {};
  global.PMC.Packing = { run, getOrientations, cgStatus, STRATEGY_LABELS: { auto: '자동(최적 선택)', volume: '부피 우선', base: '바닥면적 우선', weight: '중량 우선' } };
})(window);
