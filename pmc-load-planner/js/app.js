/**
 * js/app.js
 * 애플리케이션 진입점 — 상태 관리, 화물 입력/목록, KPI·결과 표시, 레이아웃(탭) 제어, 저장소 연동
 */
(function (global) {
  'use strict';
  const { esc, toast, confirm, fmt } = global.PMC.UI;
  const Packing = global.PMC.Packing;
  const Scene = global.PMC.Scene;
  const Store = global.PMC.Store;
  const Platform = global.PMC.Platform;
  const DATA = global.PMC_DATA;

  const SESSION_KEY = 'pmc.session.v1';
  const $ = id => document.getElementById(id);

  // ------------------------------------------------------------------ state
  const state = {
    cargoTypes: clone(DATA.sampleCargo),
    meta: { flightNo: '', flightDate: '', uldNo: '', memo: '' },
    result: null,
    currentPath: null,
    dirty: false,
    tab: 'view',
    playing: false,
    playTimer: null
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function readPallet() {
    const num = (id, def, min) => Math.max(min, Number($(id).value) || def);
    return {
      preset: $('pmc-preset').value,
      w: num('pmc-w', 300, 50), d: num('pmc-d', 230, 50), h: num('pmc-h', 160, 50),
      maxWeight: num('pmc-weight', 4500, 100),
      strategy: $('pack-strategy').value || 'auto'
    };
  }

  function writePallet(p) {
    if (!p) return;
    $('pmc-w').value = p.w; $('pmc-d').value = p.d; $('pmc-h').value = p.h; $('pmc-weight').value = p.maxWeight;
    $('pmc-preset').value = DATA.uldPresets.some(x => x.id === p.preset) ? p.preset : 'custom';
    $('pack-strategy').value = p.strategy || 'auto';
  }

  // ------------------------------------------------------------------ dirty / session
  function setDirty(v) {
    state.dirty = v;
    $('dirty-dot').classList.toggle('hidden', !v);
    saveSession();
  }

  function renderPlanName() {
    const el = $('current-plan-name');
    if (state.currentPath) {
      el.textContent = Store.path.baseName(state.currentPath).replace(/\.json$/i, '');
      el.title = state.currentPath;
    } else {
      el.textContent = state.meta.flightNo ? `${state.meta.flightNo} (미저장)` : '새 적재계획 (미저장)';
      el.title = '';
    }
  }

  function saveSession() {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        cargoTypes: state.cargoTypes, meta: state.meta, pallet: readPallet(),
        currentPath: state.currentPath, dirty: state.dirty
      }));
    } catch (_) {}
  }

  function restoreSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!s) return false;
      state.cargoTypes = s.cargoTypes || state.cargoTypes;
      state.meta = Object.assign(state.meta, s.meta || {});
      state.currentPath = s.currentPath && Store.exists(s.currentPath) ? s.currentPath : null;
      writePallet(s.pallet);
      state.dirty = !!s.dirty;
      return true;
    } catch (_) { return false; }
  }

  // ------------------------------------------------------------------ packing
  function runPacking(markDirty) {
    stopPlayback();
    const pallet = readPallet();
    state.result = Packing.run(pallet, state.cargoTypes, pallet.strategy);
    renderAll();
    if (markDirty) setDirty(true); else saveSession();
  }

  function renderAll() {
    const { w, d, h } = state.result.pmcDims;
    $('header-title').textContent = `PMC 3D 화물 적재 플래너 (${w} × ${d} × ${h} cm)`;
    renderDashboard();
    renderResultTables();
    Scene.build(state.result, { guides: $('toggle-wireframe').checked, transparent: $('toggle-transparent').checked });
    const n = state.result.placed.length;
    $('step-slider').max = n;
    $('step-slider').value = n;
    $('step-label').textContent = `${n} / ${n}`;
    updateInspector(null);
    renderPlanName();
  }

  function renderDashboard() {
    const r = state.result;
    const total = r.placed.length + r.unplaced.length;
    const vol = r.pmcVolume > 0 ? (r.usedVolume / r.pmcVolume) * 100 : 0;
    $('kpi-volume').textContent = `${vol.toFixed(1)}%`;
    $('kpi-volume-sub').textContent = `${(r.usedVolume / 1e6).toFixed(2)} / ${(r.pmcVolume / 1e6).toFixed(2)} m³`;
    $('kpi-placed').textContent = r.placed.length;
    $('kpi-total-count').textContent = `/ ${total} 개`;
    $('kpi-unplaced-badge').textContent = `제외 ${r.unplaced.length}`;
    $('kpi-weight').textContent = fmt.num(r.totalWeight, 1);
    $('kpi-max-weight').textContent = `/ ${fmt.num(r.maxWeight, 0)} kg`;
    $('kpi-weight').className = 'text-base sm:text-lg font-bold ' + (r.totalWeight / r.maxWeight > 0.95 ? 'text-rose-400' : 'text-amber-400');

    const cg = r.cg;
    $('kpi-cg-coord').textContent = `X ${cg.x.toFixed(1)}, Y ${cg.y.toFixed(1)}, Z ${cg.z.toFixed(1)} cm`;
    const sg = v => (v >= 0 ? '+' : '') + v.toFixed(1);
    $('kpi-cg-offset').textContent = `ΔX ${sg(cg.devX)}% ΔY ${sg(cg.devY)}%`;
    const st = Packing.cgStatus(cg);
    const el = $('kpi-cg-status');
    el.textContent = st.label;
    el.className = st.level === 'good' ? 'badge-good' : st.level === 'warn' ? 'badge-warn' : 'badge-danger';
  }

  function renderResultTables() {
    const r = state.result;
    $('badge-placed-summary').textContent = `적재 ${r.placed.length}개`;
    $('badge-unplaced-summary').textContent = `미적재 ${r.unplaced.length}개`;
    $('badge-strategy').textContent = `전략 ${Packing.STRATEGY_LABELS[r.strategy] || r.strategy}`;

    const box = $('unplaced-box');
    if (r.unplaced.length) {
      box.classList.remove('hidden');
      const g = {};
      r.unplaced.forEach(u => {
        const k = `${u.name} (${u.origW}×${u.origD}×${u.origH}) · ${u.reason}`;
        g[k] = (g[k] || 0) + 1;
      });
      $('unplaced-tags').innerHTML = Object.entries(g).map(([l, c]) =>
        `<span class="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-950 border border-rose-800/70 text-rose-300 rounded-lg text-[11px]">${esc(l)} <strong>× ${c}</strong></span>`).join('');
    } else box.classList.add('hidden');

    // 품목별 요약
    const rows = state.cargoTypes.map(t => {
      const p = r.placed.filter(x => x.typeId === t.id);
      return { t, req: t.count, placed: p.length, w: p.reduce((a, x) => a + x.weight, 0) };
    });
    $('type-summary-body').innerHTML = rows.length ? rows.map(x => `
      <tr><td class="td"><span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style="background:${esc(x.t.color)}"></span>${esc(x.t.name)}</span></td>
      <td class="td text-right font-mono">${x.req}</td><td class="td text-right font-mono text-emerald-400">${x.placed}</td>
      <td class="td text-right font-mono ${x.req - x.placed ? 'text-rose-400' : 'text-slate-500'}">${x.req - x.placed}</td>
      <td class="td text-right font-mono">${fmt.num(x.w, 1)}</td></tr>`).join('')
      : `<tr><td colspan="5" class="td text-center text-slate-500 py-5">등록된 화물이 없습니다.</td></tr>`;

    $('placed-table-body').innerHTML = r.placed.length ? r.placed.map((it, i) => `
      <tr class="hover:bg-slate-800/70 cursor-pointer" data-row="${i}">
        <td class="td font-mono font-bold text-blue-400">#${it.order}</td>
        <td class="td"><span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style="background:${esc(it.color)}"></span>${esc(it.name)}</span></td>
        <td class="td font-mono">${it.w}×${it.d}×${it.h}</td>
        <td class="td font-mono text-slate-500">${it.origW}×${it.origD}×${it.origH}</td>
        <td class="td font-mono text-slate-300">(${it.x}, ${it.y}, ${it.z})</td>
        <td class="td font-mono text-right">${it.weight}</td></tr>`).join('')
      : `<tr><td colspan="6" class="td text-center text-slate-500 py-6">적재된 화물이 없습니다.</td></tr>`;
    $('placed-table-body').querySelectorAll('[data-row]').forEach(tr => tr.onclick = () => focusBox(Number(tr.dataset.row)));
  }

  function focusBox(idx) {
    const s = $('step-slider');
    if (Number(s.value) <= idx) { s.value = idx + 1; showSteps(idx + 1); }
    Scene.select(idx);
    if (!isDesktop()) setTab('view');
  }

  // ------------------------------------------------------------------ inspector / tooltip
  function updateInspector(item) {
    const card = $('inspector-card');
    if (!item) {
      $('insp-color-dot').style.background = '#475569';
      $('insp-title').textContent = '화물 상세 정보';
      $('insp-order').textContent = '# -';
      $('insp-body').innerHTML = `<p class="text-slate-500 text-[11px] py-2 text-center">박스를 선택하면 좌표와 규격이 표시됩니다.</p>`;
      if (!isDesktop()) card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    $('insp-color-dot').style.background = item.color;
    $('insp-title').textContent = item.name;
    $('insp-order').textContent = `#${item.order}`;
    const row = (k, v, c) => `<div class="flex justify-between gap-2"><span class="text-slate-400">${k}</span><span class="font-mono font-semibold ${c || 'text-slate-100'}">${v}</span></div>`;
    $('insp-body').innerHTML =
      row('기준 좌표 (X,Y,Z)', `(${item.x}, ${item.y}, ${item.z}) cm`) +
      row('적재 규격', `${item.w}×${item.d}×${item.h} cm`) +
      row('원본 규격', `${item.origW}×${item.origD}×${item.origH} cm`, 'text-slate-400') +
      row('중량', `${item.weight} kg`, 'text-amber-400');
  }

  function onHover(item, e) {
    const tt = $('hover-tooltip');
    if (!item) { tt.classList.add('hidden'); return; }
    tt.classList.remove('hidden');
    tt.style.left = `${e.clientX + 14}px`;
    tt.style.top = `${e.clientY + 14}px`;
    $('tt-title').textContent = `#${item.order} ${item.name}`;
    $('tt-dims').textContent = `규격 ${item.w}×${item.d}×${item.h}cm · ${item.weight}kg`;
    $('tt-coord').textContent = `좌표 (${item.x}, ${item.y}, ${item.z})`;
  }

  // ------------------------------------------------------------------ cargo list
  function renderCargoList() {
    const c = $('cargo-list-container');
    $('cargo-type-count').textContent = state.cargoTypes.length;
    if (!state.cargoTypes.length) {
      c.innerHTML = `<div class="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">등록된 화물이 없습니다.<br/>위 폼에서 추가하거나 샘플·템플릿을 불러오세요.</div>`;
      return;
    }
    c.innerHTML = state.cargoTypes.map((t, i) => `
      <div class="p-2.5 bg-slate-950/90 border border-slate-800 rounded-xl flex items-center justify-between gap-2">
        <button type="button" data-edit="${i}" class="flex items-start gap-2.5 min-w-0 text-left flex-1">
          <span class="w-3.5 h-3.5 rounded-md mt-0.5 shrink-0 border border-white/10" style="background:${esc(t.color)}"></span>
          <span class="min-w-0">
            <span class="text-xs font-bold text-slate-100 truncate flex items-center gap-1"><span class="truncate">${esc(t.name)}</span>
              ${t.uprightOnly ? '<span class="px-1.5 bg-amber-500/15 text-amber-400 border border-amber-500/30 rounded text-[10px] shrink-0">상하고정</span>' : ''}</span>
            <span class="block text-[11px] text-slate-400 font-mono mt-0.5">${t.w}×${t.d}×${t.h}cm · ${t.weight}kg</span>
          </span>
        </button>
        <div class="flex items-center gap-1.5 shrink-0">
          <div class="flex items-center bg-slate-900 border border-slate-700 rounded-lg overflow-hidden">
            <button type="button" data-cnt="${i}" data-delta="-1" class="px-2 py-1 text-xs font-bold text-slate-300 hover:bg-slate-800">−</button>
            <span class="px-1.5 text-xs font-mono font-semibold min-w-[24px] text-center">${t.count}</span>
            <button type="button" data-cnt="${i}" data-delta="1" class="px-2 py-1 text-xs font-bold text-slate-300 hover:bg-slate-800">+</button>
          </div>
          <button type="button" data-del="${i}" title="삭제" class="p-1 text-slate-500 hover:text-rose-400">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>
        </div>
      </div>`).join('');
    c.querySelectorAll('[data-cnt]').forEach(b => b.onclick = () => {
      const t = state.cargoTypes[Number(b.dataset.cnt)];
      const n = t.count + Number(b.dataset.delta);
      if (n < 1) return;
      t.count = n;
      renderCargoList(); runPacking(true);
    });
    c.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      state.cargoTypes.splice(Number(b.dataset.del), 1);
      renderCargoList(); runPacking(true);
    });
    c.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => editCargo(Number(b.dataset.edit)));
  }

  async function editCargo(i) {
    const t = state.cargoTypes[i];
    const f = (k, l, type, extra) => `<div><label class="field-label">${l}</label><input data-f="${k}" type="${type}" class="input" value="${esc(t[k])}" ${extra || ''}/></div>`;
    const r = await global.PMC.UI.modal({
      title: '화물 수정',
      body: `<div class="space-y-2.5">
        <div class="grid grid-cols-12 gap-2"><div class="col-span-9">${f('name', '품목명', 'text')}</div><div class="col-span-3">${f('color', '색상', 'color', 'style="padding:2px;height:38px"')}</div></div>
        <div class="grid grid-cols-3 gap-2">${f('w', 'W (cm)', 'number')}${f('d', 'D (cm)', 'number')}${f('h', 'H (cm)', 'number')}</div>
        <div class="grid grid-cols-2 gap-2">${f('weight', '개당 중량 (kg)', 'number', 'step="0.1"')}${f('count', '수량', 'number')}</div>
        <label class="inline-flex items-center gap-2 text-xs"><input type="checkbox" data-f="uprightOnly" class="accent-blue-500" ${t.uprightOnly ? 'checked' : ''}/>상하 방향 고정</label></div>`,
      actions: [{ label: '취소', value: null }, {
        label: '적용', style: 'primary',
        validate: w => ['w', 'd', 'h', 'weight', 'count'].some(k => !(Number(w.querySelector(`[data-f=${k}]`).value) > 0)) ? '치수·중량·수량은 0보다 커야 합니다.' : null,
        collect: w => { const o = {}; w.querySelectorAll('[data-f]').forEach(x => { o[x.dataset.f] = x.type === 'checkbox' ? x.checked : x.value; }); return o; }
      }]
    });
    if (!r.value) return;
    const v = r.value;
    Object.assign(t, { name: v.name.trim() || t.name, color: v.color, w: +v.w, d: +v.d, h: +v.h, weight: +v.weight, count: Math.round(+v.count), uprightOnly: v.uprightOnly });
    renderCargoList(); runPacking(true);
  }

  function addCargo(e) {
    e.preventDefault();
    const w = +$('cargo-w').value, d = +$('cargo-d').value, h = +$('cargo-h').value;
    const weight = +$('cargo-weight').value, count = Math.round(+$('cargo-count').value);
    if (![w, d, h, weight, count].every(x => x > 0)) { toast('치수·중량·수량을 확인하세요.', 'warning'); return; }
    const name = $('cargo-name').value.trim() || `화물 #${state.cargoTypes.length + 1}`;
    state.cargoTypes.push({ id: 'c_' + Date.now().toString(36), name, w, d, h, weight, count, uprightOnly: $('cargo-upright').checked, color: $('cargo-color').value });
    const pal = ['#8b5cf6', '#ec4899', '#06b6d4', '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#e11d48'];
    $('cargo-color').value = pal[state.cargoTypes.length % pal.length];
    $('cargo-name').value = '';
    renderCargoList(); runPacking(true);
    toast(`'${name}' ${count}개 추가 → 재계산 완료`, 'success');
  }

  // ------------------------------------------------------------------ playback
  function showSteps(n) { Scene.showSteps(n); $('step-label').textContent = `${n} / ${Scene.count()}`; }

  function stopPlayback() {
    state.playing = false;
    clearInterval(state.playTimer);
    $('icon-play').classList.remove('hidden');
    $('icon-pause').classList.add('hidden');
    $('play-btn-text').textContent = '순서 재생';
  }

  function togglePlay() {
    const total = Scene.count();
    if (!total) return;
    if (state.playing) { stopPlayback(); return; }
    state.playing = true;
    $('icon-play').classList.add('hidden');
    $('icon-pause').classList.remove('hidden');
    $('play-btn-text').textContent = '일시 정지';
    const s = $('step-slider');
    if (Number(s.value) >= total) { s.value = 0; showSteps(0); }
    state.playTimer = setInterval(() => {
      let cur = Number(s.value);
      if (cur >= total) { stopPlayback(); return; }
      cur++;
      s.value = cur;
      showSteps(cur);
      updateInspector(state.result.placed[cur - 1]);
    }, 220);
  }

  // ------------------------------------------------------------------ export
  function exportCsv() {
    const r = state.result;
    if (!r.placed.length) { toast('내보낼 적재 결과가 없습니다.', 'warning'); return; }
    const q = s => `"${String(s).replace(/"/g, '""')}"`;
    const m = state.meta;
    const lines = [
      ['편명', q(m.flightNo || ''), '운항일자', m.flightDate || '', 'ULD', q(m.uldNo || '')].join(','),
      ['팔레트(cm)', `${r.pmcDims.w}x${r.pmcDims.d}x${r.pmcDims.h}`, '총중량(kg)', r.totalWeight, 'CG(X/Y/Z)', `${r.cg.x.toFixed(1)}/${r.cg.y.toFixed(1)}/${r.cg.z.toFixed(1)}`].join(','),
      '',
      ['적재순서', '품목명', '적재가로(cm)', '적재세로(cm)', '적재높이(cm)', '원본규격(cm)', '좌표X(cm)', '좌표Y(cm)', '좌표Z(cm)', '중량(kg)'].join(','),
      ...r.placed.map(p => [p.order, q(p.name), p.w, p.d, p.h, `${p.origW}x${p.origD}x${p.origH}`, p.x, p.y, p.z, p.weight].join(','))
    ];
    if (r.unplaced.length) {
      lines.push('', '미적재 품목,규격,사유');
      r.unplaced.forEach(u => lines.push([q(u.name), `${u.origW}x${u.origD}x${u.origH}`, q(u.reason)].join(',')));
    }
    const base = m.flightNo ? `${m.flightNo}_${m.flightDate || fmt.today()}` : `${r.pmcDims.w}x${r.pmcDims.d}x${r.pmcDims.h}`;
    try {
      const where = Platform.saveFile(`PMC_적재계획_${base}.csv`, 'text/csv', '﻿' + lines.join('\n'));
      toast(`CSV 저장: ${where}`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  function snapshot() {
    try {
      const url = Scene.snapshot();
      const where = Platform.saveDataUrl(`PMC_3D_${state.meta.flightNo || fmt.today()}_${Date.now().toString(36)}.png`, url);
      toast(`캡처 저장: ${where}`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  // ------------------------------------------------------------------ layout
  const isDesktop = () => global.matchMedia('(min-width: 1024px)').matches;

  function setTab(tab) {
    state.tab = tab;
    applyLayout();
  }

  function applyLayout() {
    const desk = isDesktop();
    const tab = state.tab;
    document.querySelectorAll('.tab-pane').forEach(el => {
      const t = el.dataset.tab;
      const show = desk ? (tab === 'store' ? t === 'store' : t !== 'store') : t === tab;
      el.classList.toggle('hidden', !show);
    });
    const right = $('sim-right');
    right.classList.toggle('hidden', !Array.from(right.querySelectorAll('.tab-pane')).some(e => !e.classList.contains('hidden')));
    document.querySelectorAll('.mob-nav').forEach(b => b.classList.toggle('nav-on', b.dataset.nav === tab));
    document.querySelectorAll('.desk-nav').forEach(b => b.classList.toggle('nav-on', (b.dataset.nav === 'store') === (tab === 'store')));
    if (tab === 'store') global.PMC.Explorer.render();
    requestAnimationFrame(() => Scene.resize());
    global.scrollTo({ top: 0 });
  }

  // ------------------------------------------------------------------ App API (저장소 연동)
  const App = {
    getCurrentPath: () => state.currentPath,
    isDirty: () => state.dirty,
    setMeta: m => { Object.assign(state.meta, m); saveSession(); renderPlanName(); },
    getPlanDocument() {
      const r = state.result;
      const strip = ({ volume, uprightOnly, ...rest }) => rest;
      return {
        version: 1,
        app: 'PMC 3D Load Planner',
        meta: clone(state.meta),
        pallet: readPallet(),
        cargoTypes: clone(state.cargoTypes),
        result: {
          summary: {
            placedCount: r.placed.length, unplacedCount: r.unplaced.length,
            totalWeight: r.totalWeight, usedVolume: r.usedVolume,
            volPct: r.pmcVolume ? (r.usedVolume / r.pmcVolume) * 100 : 0,
            cg: r.cg, strategy: r.strategy
          },
          placed: r.placed.map(strip),
          unplaced: r.unplaced.map(u => ({ typeId: u.typeId, name: u.name, origW: u.origW, origD: u.origD, origH: u.origH, weight: u.weight, color: u.color, reason: u.reason }))
        }
      };
    },
    getCargoSetDocument: () => ({ version: 1, cargoTypes: clone(state.cargoTypes) }),
    loadPlan(doc, path) {
      writePallet(doc.pallet);
      state.cargoTypes = clone(doc.cargoTypes || []);
      state.meta = Object.assign({ flightNo: '', flightDate: '', uldNo: '', memo: '' }, doc.meta || {});
      state.currentPath = path || null;
      renderCargoList();
      // 저장 당시 좌표를 그대로 복원 (알고리즘 변경 시에도 계획 불변)
      const p = readPallet();
      const res = doc.result || {};
      const s = res.summary || {};
      if (Array.isArray(res.placed)) {
        state.result = {
          placed: res.placed, unplaced: res.unplaced || [],
          totalWeight: s.totalWeight || 0, usedVolume: s.usedVolume || 0,
          pmcVolume: p.w * p.d * p.h, maxWeight: p.maxWeight, pmcDims: { w: p.w, d: p.d, h: p.h },
          cg: s.cg || { x: 0, y: 0, z: 0, devX: 0, devY: 0 }, strategy: s.strategy || p.strategy
        };
        stopPlayback();
        renderAll();
      } else runPacking(false);
      setDirty(false);
      setTab(isDesktop() ? 'view' : 'view');
    },
    applyCargoSet(doc) {
      state.cargoTypes = clone(doc.cargoTypes || []);
      renderCargoList();
      runPacking(true);
    },
    markSaved(path) { state.currentPath = path; setDirty(false); renderPlanName(); },
    onPathMoved(from, to) {
      const cur = state.currentPath;
      if (!cur) return;
      if (cur === from || cur.startsWith(from + '/')) {
        state.currentPath = to ? to + cur.slice(from.length) : null;
        if (!to) setDirty(true);
        renderPlanName(); saveSession();
      }
    }
  };

  async function newPlan() {
    if (state.dirty && !await confirm('새 적재계획', '저장되지 않은 변경 사항이 있습니다. 새 계획을 시작할까요?', '새로 시작')) return;
    state.currentPath = null;
    state.meta = { flightNo: '', flightDate: '', uldNo: '', memo: '' };
    state.cargoTypes = [];
    renderCargoList();
    runPacking(false);
    setDirty(false);
    setTab('cargo');
    toast('새 적재계획을 시작합니다. 화물을 추가하세요.', 'info');
  }

  // ------------------------------------------------------------------ bootstrap
  function bind() {
    $('pmc-preset').innerHTML = DATA.uldPresets.map(p => `<option value="${p.id}">${esc(p.label)}</option>`).join('');
    $('pack-strategy').innerHTML = Object.entries(Packing.STRATEGY_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
    $('pmc-preset').addEventListener('change', e => {
      const p = DATA.uldPresets.find(x => x.id === e.target.value);
      if (p && p.w) { $('pmc-w').value = p.w; $('pmc-d').value = p.d; $('pmc-h').value = p.h; $('pmc-weight').value = p.maxWeight; runPacking(true); }
    });
    let t = null;
    ['pmc-w', 'pmc-d', 'pmc-h', 'pmc-weight'].forEach(id => $(id).addEventListener('input', () => {
      $('pmc-preset').value = 'custom';
      clearTimeout(t); t = setTimeout(() => runPacking(true), 400);
    }));
    $('pack-strategy').addEventListener('change', () => runPacking(true));

    $('add-cargo-form').addEventListener('submit', addCargo);
    $('btn-run-pack').onclick = () => { runPacking(false); toast('적재 최적화 계산 완료', 'info'); if (!isDesktop()) setTab('view'); };
    $('btn-reset-samples').onclick = () => { state.cargoTypes = clone(DATA.sampleCargo); renderCargoList(); runPacking(true); toast('샘플 화물 목록을 불러왔습니다.', 'info'); };
    $('btn-clear-all').onclick = async () => {
      if (!state.cargoTypes.length) return;
      if (!await confirm('화물 목록 초기화', '등록된 화물을 모두 삭제합니다.', '초기화', true)) return;
      state.cargoTypes = []; renderCargoList(); runPacking(true);
    };
    $('btn-load-template').onclick = () => global.PMC.Explorer.pickTemplate();

    document.querySelectorAll('.cam-btn[data-cam]').forEach(b => b.onclick = () => {
      Scene.setCamera(b.dataset.cam);
      document.querySelectorAll('.cam-btn[data-cam]').forEach(x => x.classList.toggle('cam-on', x === b));
    });
    $('btn-snapshot').onclick = snapshot;
    $('toggle-wireframe').onchange = e => Scene.setGuides(e.target.checked);
    $('toggle-transparent').onchange = e => Scene.setTransparent(e.target.checked);
    $('step-slider').addEventListener('input', e => { stopPlayback(); showSteps(Number(e.target.value)); });
    $('btn-play-pause').onclick = togglePlay;
    $('insp-close').onclick = () => Scene.select(null);
    $('btn-export-csv').onclick = exportCsv;

    $('btn-quick-save').onclick = () => global.PMC.Explorer.quickSave();
    $('btn-new-plan').onclick = newPlan;
    document.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => setTab(b.dataset.nav));
    global.matchMedia('(min-width: 1024px)').addEventListener('change', applyLayout);

    // Android 뒤로가기 → 탭 이동 (네이티브에서 호출)
    global.PMC.onBackPressed = () => {
      const modalOpen = document.querySelector('#modal-root > div');
      if (modalOpen) { modalOpen.remove(); return true; }
      if (state.tab !== 'view') { setTab('view'); return true; }
      return false;
    };
  }

  function start() {
    Store.load();
    bind();
    Scene.init($('three-container'), { onHover, onSelect: item => updateInspector(item) });
    global.PMC.Explorer.init(App);
    const restored = restoreSession();
    renderCargoList();
    runPacking(false);
    if (restored) { $('dirty-dot').classList.toggle('hidden', !state.dirty); renderPlanName(); }
    applyLayout();
    requestAnimationFrame(() => { Scene.resize(); Scene.setCamera('iso'); });
    if (Platform.isAndroid) Platform.syncNow().catch(() => {});
  }

  global.addEventListener('DOMContentLoaded', () => {
    try { start(); }
    catch (e) {
      console.error(e);
      document.body.insertAdjacentHTML('afterbegin', `<div class="p-4 bg-rose-900 text-white text-xs">초기화 오류: ${esc(e.message)}</div>`);
    }
  });
})(window);
