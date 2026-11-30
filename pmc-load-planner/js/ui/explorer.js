/**
 * js/ui/explorer.js
 * 데이터 저장소 탐색기 — 폴더 트리 / 경로(breadcrumb) / 파일 목록 / 상세 미리보기
 *  - 파일 종류: pmc-load-plan(적재계획), pmc-cargo-set(화물 템플릿)
 *  - 기능: 새 폴더, 저장, 불러오기, 이름 변경, 이동, 삭제, JSON 보기, 개별 내보내기, 가져오기, 전체 백업/복원
 */
(function (global) {
  'use strict';
  const { esc, toast, modal, confirm, promptText, chooseFolder, fmt } = global.PMC.UI;
  const Store = global.PMC.Store;
  const Platform = global.PMC.Platform;
  const P = Store.path;

  let App = null;
  let cwd = '/적재계획';
  let selected = null;
  let query = '';
  const isDesktop = () => global.matchMedia('(min-width: 1024px)').matches;

  const KIND = {
    'pmc-load-plan': { label: '적재계획', cls: 'text-blue-400', bg: 'bg-blue-500/15 border-blue-500/30' },
    'pmc-cargo-set': { label: '화물 템플릿', cls: 'text-amber-400', bg: 'bg-amber-500/15 border-amber-500/30' }
  };
  const ICON_DIR = '<svg class="w-4 h-4 text-violet-400 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path d="M2 6a2 2 0 012-2h4l2 2h6a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z"/></svg>';
  const iconFile = k => `<svg class="w-4 h-4 ${(KIND[k] || {}).cls || 'text-slate-400'} shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>`;

  function init(app) {
    App = app;
    if (!Store.exists(cwd)) cwd = '/';
    document.getElementById('st-up').onclick = () => { const p = P.parentOf(cwd); if (p) go(p); };
    document.getElementById('st-mkdir').onclick = newFolder;
    document.getElementById('st-save-plan').onclick = () => savePlanDialog();
    document.getElementById('st-save-template').onclick = saveTemplateDialog;
    document.getElementById('st-import').onclick = importFiles;
    document.getElementById('st-backup').onclick = backup;
    document.getElementById('st-restore').onclick = restore;
    document.getElementById('st-mirror').onclick = mirrorAction;
    document.getElementById('st-search').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); renderList(); });
    Store.onChange(() => { render(); Platform.scheduleSync(); });
    Platform.onStatus(renderMirrorStatus);
    render();
  }

  function go(path) {
    cwd = Store.exists(path) ? P.norm(path) : '/';
    selected = null;
    render();
  }

  // ------------------------------------------------------------------ render
  function render() {
    if (!Store.exists(cwd)) cwd = '/';
    if (selected && !Store.exists(selected)) selected = null;
    renderTree();
    renderBreadcrumb();
    renderList();
    renderPreview();
    renderMirrorStatus();
  }

  function renderMirrorStatus() {
    const s = Platform.status();
    const el = document.getElementById('st-mirror-status');
    const btn = document.getElementById('st-mirror');
    const sync = s.lastSync ? ` · 최근 동기화 ${fmt.date(s.lastSync.toISOString())}` : '';
    if (s.mode === 'android') {
      el.innerHTML = `📁 실제 디렉토리 미러: <span class="font-mono text-slate-300">${esc(s.label)}</span>${sync}`;
      btn.textContent = '폴더 다시 동기화';
    } else if (s.connected) {
      el.innerHTML = `📁 로컬 폴더 연결됨: <span class="font-mono text-slate-300">${esc(s.label)}</span>${sync}`;
      btn.textContent = '연결 해제';
    } else {
      el.textContent = `💾 ${s.label} · 사용량 ${fmt.bytes(Store.usageBytes())}`;
      btn.textContent = '로컬 폴더 연결';
      btn.classList.toggle('hidden', s.mode === 'none');
    }
  }

  function renderTree() {
    const tree = document.getElementById('st-tree');
    const dirs = Store.listDirsDeep();
    tree.innerHTML = dirs.map(d => {
      const depth = d === '/' ? 0 : d.split('/').length - 1;
      const name = d === '/' ? '루트 (/)' : P.baseName(d);
      const on = d === cwd;
      const cnt = Store.list(d).filter(n => n.type === 'file').length;
      return `<button type="button" data-tree="${esc(d)}" class="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-left ${on ? 'bg-violet-500/15 text-violet-200' : 'hover:bg-slate-800/70 text-slate-300'}" style="padding-left:${8 + depth * 14}px">
        ${ICON_DIR}<span class="truncate flex-1">${esc(name)}</span>${cnt ? `<span class="text-[10px] text-slate-500">${cnt}</span>` : ''}</button>`;
    }).join('');
    tree.querySelectorAll('[data-tree]').forEach(b => b.onclick = () => go(b.dataset.tree));
  }

  function renderBreadcrumb() {
    const bc = document.getElementById('st-breadcrumb');
    const segs = cwd.split('/').filter(Boolean);
    let acc = '';
    const parts = [`<button type="button" data-bc="/" class="px-1.5 py-0.5 rounded hover:bg-slate-800 text-slate-300">루트</button>`];
    segs.forEach((s, i) => {
      acc += '/' + s;
      parts.push(`<span class="text-slate-600">/</span><button type="button" data-bc="${esc(acc)}" class="px-1.5 py-0.5 rounded hover:bg-slate-800 ${i === segs.length - 1 ? 'text-violet-300 font-semibold' : 'text-slate-300'}">${esc(s)}</button>`);
    });
    bc.innerHTML = parts.join('');
    bc.querySelectorAll('[data-bc]').forEach(b => b.onclick = () => go(b.dataset.bc));
    document.getElementById('st-up').disabled = cwd === '/';
  }

  function fileSubtitle(n) {
    const d = n.data || {};
    if (n.kind === 'pmc-load-plan') {
      const s = (d.result && d.result.summary) || {};
      const m = d.meta || {};
      return [m.flightNo, m.flightDate, m.uldNo, `${s.placedCount || 0}/${(s.placedCount || 0) + (s.unplacedCount || 0)}개`, `${fmt.num(s.totalWeight || 0, 0)}kg`, `${(s.volPct || 0).toFixed(1)}%`].filter(Boolean).join(' · ');
    }
    if (n.kind === 'pmc-cargo-set') {
      const ct = d.cargoTypes || [];
      return `${ct.length}종 · ${ct.reduce((a, c) => a + (c.count || 0), 0)}개`;
    }
    return '';
  }

  function matches(n) {
    if (!query) return true;
    const d = n.data || {};
    const m = d.meta || {};
    return [n.name, m.flightNo, m.memo, m.uldNo, m.flightDate].filter(Boolean).join(' ').toLowerCase().includes(query);
  }

  function renderList() {
    const list = document.getElementById('st-list');
    let items;
    if (query) {
      items = Store.allFiles().filter(n => (cwd === '/' || n.path.startsWith(cwd + '/')) && matches(n))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } else {
      items = Store.list(cwd);
    }
    if (!items.length) {
      list.innerHTML = `<div class="text-center py-12 text-xs text-slate-500">${query ? '검색 결과가 없습니다.' : '비어 있는 폴더입니다.<br/>상단의 “현재 계획 저장” 또는 “새 폴더”를 사용하세요.'}</div>`;
    } else {
      list.innerHTML = items.map(n => {
        const isDir = n.type === 'dir';
        const k = KIND[n.kind];
        const sub = isDir ? `폴더 · ${Store.list(n.path).length}개 항목` : fileSubtitle(n);
        const isCur = App.getCurrentPath() === n.path;
        return `<div class="flex items-center gap-2 px-3 py-2.5 ${selected === n.path ? 'bg-slate-800/80' : 'hover:bg-slate-900/80'}">
          <button type="button" data-open="${esc(n.path)}" class="flex items-center gap-2.5 min-w-0 flex-1 text-left">
            ${isDir ? ICON_DIR : iconFile(n.kind)}
            <span class="min-w-0 flex-1">
              <span class="flex items-center gap-1.5">
                <span class="text-xs font-semibold text-slate-100 truncate">${esc(isDir ? n.name : n.name.replace(/\.json$/i, ''))}</span>
                ${!isDir && k ? `<span class="text-[10px] px-1.5 rounded border ${k.bg} ${k.cls} shrink-0">${k.label}</span>` : ''}
                ${isCur ? '<span class="text-[10px] px-1.5 rounded bg-emerald-500/15 text-emerald-400 shrink-0">열림</span>' : ''}
              </span>
              <span class="block text-[11px] text-slate-500 truncate">${esc(query ? P.parentOf(n.path) + ' · ' : '')}${esc(sub)}</span>
            </span>
          </button>
          <span class="text-[10px] text-slate-600 hidden sm:block shrink-0">${fmt.date(n.updatedAt)}</span>
          <button type="button" data-menu="${esc(n.path)}" class="px-2 py-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 shrink-0">⋯</button>
        </div>`;
      }).join('');
    }
    list.querySelectorAll('[data-open]').forEach(b => b.onclick = () => onOpen(b.dataset.open));
    list.querySelectorAll('[data-menu]').forEach(b => b.onclick = () => actionMenu(b.dataset.menu));
    const st = Store.stats(cwd);
    document.getElementById('st-footer').textContent = `하위 폴더 ${st.folders}개 · 파일 ${st.files}개 · ${fmt.bytes(st.bytes)} | 전체 사용량 ${fmt.bytes(Store.usageBytes())}`;
  }

  function onOpen(path) {
    const n = Store.get(path);
    if (!n) return;
    if (n.type === 'dir') { query = ''; document.getElementById('st-search').value = ''; go(path); return; }
    selected = path;
    renderList();
    if (isDesktop()) renderPreview();
    else showPreviewModal(path);
  }

  // ------------------------------------------------------------------ preview
  function previewHtml(n) {
    const d = n.data || {};
    const row = (k, v) => `<div class="flex justify-between gap-3 py-0.5"><span class="text-slate-400 shrink-0">${k}</span><span class="font-mono text-slate-100 text-right break-all">${v}</span></div>`;
    let body = '';
    if (n.kind === 'pmc-load-plan') {
      const m = d.meta || {}, pl = d.pallet || {}, s = (d.result && d.result.summary) || {};
      const cg = s.cg || {};
      const st = global.PMC.Packing.cgStatus({ devX: cg.devX || 0, devY: cg.devY || 0 });
      body = `
        <div class="text-[11px] font-semibold text-slate-500 mt-1 mb-1">운항 정보</div>
        ${row('편명', esc(m.flightNo || '-'))}${row('운항일자', esc(m.flightDate || '-'))}${row('ULD 번호', esc(m.uldNo || '-'))}
        ${m.memo ? `<div class="mt-1 p-2 rounded-lg bg-slate-900 text-slate-300 whitespace-pre-line">${esc(m.memo)}</div>` : ''}
        <div class="text-[11px] font-semibold text-slate-500 mt-3 mb-1">팔레트 / 결과</div>
        ${row('규격 (W×D×H)', `${pl.w}×${pl.d}×${pl.h} cm`)}${row('허용 중량', `${fmt.num(pl.maxWeight, 0)} kg`)}
        ${row('적재 / 전체', `${s.placedCount || 0} / ${(s.placedCount || 0) + (s.unplacedCount || 0)} 개`)}
        ${row('총 중량', `${fmt.num(s.totalWeight, 1)} kg`)}${row('공간 적재율', `${(s.volPct || 0).toFixed(1)} %`)}
        ${row('CG 편차', `ΔX ${(cg.devX || 0).toFixed(1)}% / ΔY ${(cg.devY || 0).toFixed(1)}% <span class="${st.level === 'good' ? 'text-emerald-400' : st.level === 'warn' ? 'text-amber-400' : 'text-rose-400'}">(${st.label})</span>`)}
        <div class="text-[11px] font-semibold text-slate-500 mt-3 mb-1">화물 구성 (${(d.cargoTypes || []).length}종)</div>
        ${(d.cargoTypes || []).map(c => `<div class="flex items-center gap-1.5 py-0.5"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${esc(c.color)}"></span><span class="truncate flex-1">${esc(c.name)}</span><span class="font-mono text-slate-400">${c.w}×${c.d}×${c.h} · ${c.count}개</span></div>`).join('')}`;
    } else if (n.kind === 'pmc-cargo-set') {
      body = `${(d.cargoTypes || []).map(c => `<div class="flex items-center gap-1.5 py-0.5"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${esc(c.color)}"></span><span class="truncate flex-1">${esc(c.name)}</span><span class="font-mono text-slate-400">${c.w}×${c.d}×${c.h} · ${c.weight}kg · ${c.count}개</span></div>`).join('')}`;
    }
    const json = JSON.stringify({ kind: n.kind, ...d }, null, 2);
    return `
      <div class="text-xs space-y-0.5">
        <div class="flex items-center gap-2 mb-1">${iconFile(n.kind)}<span class="font-bold text-slate-100 break-all">${esc(n.name)}</span></div>
        <div class="text-[11px] text-slate-500 font-mono break-all">${esc(n.path)}</div>
        <div class="text-[11px] text-slate-500">생성 ${fmt.date(n.createdAt)} · 수정 ${fmt.date(n.updatedAt)} · ${fmt.bytes(json.length * 2)}</div>
        ${body}
        <details class="mt-3"><summary class="cursor-pointer text-[11px] font-semibold text-slate-400">원본 JSON 보기</summary>
          <pre class="mt-1.5 p-2 bg-slate-950 border border-slate-800 rounded-lg text-[10px] leading-snug text-slate-300 overflow-auto max-h-72">${esc(json.length > 60000 ? json.slice(0, 60000) + '\n…(생략)' : json)}</pre>
        </details>
      </div>`;
  }

  function primaryLabel(n) { return n.kind === 'pmc-cargo-set' ? '화물 목록에 적용' : '불러오기'; }

  function renderPreview() {
    const el = document.getElementById('st-preview');
    const n = selected && Store.get(selected);
    if (!n || n.type !== 'file') {
      el.innerHTML = `<div class="text-center py-16 text-xs text-slate-500">파일을 선택하면 상세 내용과 원본 JSON 이 표시됩니다.</div>`;
      return;
    }
    el.innerHTML = `
      <div class="flex flex-wrap gap-1.5 mb-3">
        <button type="button" data-pv="open" class="btn-primary-sm">${primaryLabel(n)}</button>
        <button type="button" data-pv="rename" class="btn-ghost">이름 변경</button>
        <button type="button" data-pv="move" class="btn-ghost">이동</button>
        <button type="button" data-pv="export" class="btn-ghost">내보내기</button>
        <button type="button" data-pv="delete" class="btn-danger-sm">삭제</button>
      </div>${previewHtml(n)}`;
    el.querySelectorAll('[data-pv]').forEach(b => b.onclick = () => doAction(b.dataset.pv, n.path));
  }

  async function showPreviewModal(path) {
    const n = Store.get(path);
    const r = await modal({
      title: n.name.replace(/\.json$/i, ''),
      body: previewHtml(n),
      actions: [
        { label: '삭제', value: 'delete', style: 'danger' },
        { label: '더보기', value: 'menu' },
        { label: primaryLabel(n), value: 'open', style: 'primary' }
      ]
    });
    if (r.value === 'menu') actionMenu(path);
    else if (r.value) doAction(r.value, path);
  }

  async function actionMenu(path) {
    const n = Store.get(path);
    if (!n) return;
    const isDir = n.type === 'dir';
    const opts = isDir
      ? [['go', '폴더 열기'], ['rename', '이름 변경'], ['move', '다른 폴더로 이동'], ['export', '폴더 내보내기 (JSON)'], ['delete', '폴더 삭제']]
      : [['open', primaryLabel(n)], ['view', '상세 / JSON 보기'], ['rename', '이름 변경'], ['move', '다른 폴더로 이동'], ['dup', '복제'], ['export', '파일 내보내기 (JSON)'], ['delete', '삭제']];
    const r = await modal({
      title: n.name,
      body: `<div class="flex flex-col gap-1.5">${opts.map(([v, l]) =>
        `<button type="button" data-m="${v}" class="w-full text-left px-3 py-2.5 rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800 text-sm ${v === 'delete' ? 'text-rose-300' : 'text-slate-200'}">${l}</button>`).join('')}</div>`,
      actions: [{ label: '닫기', value: null }],
      onMount: (w, close) => w.querySelectorAll('[data-m]').forEach(b => b.onclick = () => close(b.dataset.m))
    });
    if (!r.value) return;
    if (r.value === 'go') go(path);
    else if (r.value === 'view') { selected = path; isDesktop() ? render() : showPreviewModal(path); }
    else doAction(r.value, path);
  }

  // ------------------------------------------------------------------ actions
  async function doAction(act, path) {
    const n = Store.get(path);
    if (!n) return;
    try {
      if (act === 'open') {
        if (n.kind === 'pmc-cargo-set') {
          if (!await confirm('화물 템플릿 적용', '현재 등록된 화물 목록을 이 템플릿으로 교체합니다.', '적용')) return;
          App.applyCargoSet(n.data);
          toast(`'${n.name}' 템플릿을 적용했습니다.`, 'success');
        } else if (n.kind === 'pmc-load-plan') {
          if (App.isDirty() && !await confirm('계획 불러오기', '저장되지 않은 변경 사항이 있습니다. 계속할까요?', '불러오기')) return;
          App.loadPlan(n.data, n.path);
          toast(`'${n.name}' 계획을 불러왔습니다.`, 'success');
        } else {
          toast('지원하지 않는 파일 형식입니다.', 'warning');
        }
      } else if (act === 'rename') {
        const v = await promptText('이름 변경', '새 이름', n.type === 'file' ? n.name.replace(/\.json$/i, '') : n.name);
        if (!v) return;
        const np = Store.rename(path, v);
        App.onPathMoved(path, np);
        if (selected === path) selected = np;
        toast('이름을 변경했습니다.', 'success');
      } else if (act === 'move') {
        const dirs = Store.listDirsDeep().filter(d => !(d === path || d.startsWith(path + '/')));
        const t = await chooseFolder('다른 폴더로 이동', dirs, P.parentOf(path));
        if (!t || t === P.parentOf(path)) return;
        const np = Store.move(path, t);
        App.onPathMoved(path, np);
        if (selected === path) selected = np;
        toast(`${t} 으로 이동했습니다.`, 'success');
      } else if (act === 'dup') {
        const np = Store.writeFile(P.parentOf(path), n.name, n.kind, JSON.parse(JSON.stringify(n.data)), { autoRename: true });
        selected = np;
        toast('복제했습니다.', 'success');
      } else if (act === 'export') {
        exportNode(n);
      } else if (act === 'delete') {
        const msg = n.type === 'dir'
          ? `'${n.name}' 폴더와 하위 항목 ${Store.stats(path).files + Store.stats(path).folders}개를 모두 삭제합니다.\n이 작업은 되돌릴 수 없습니다.`
          : `'${n.name}' 파일을 삭제합니다.\n이 작업은 되돌릴 수 없습니다.`;
        if (!await confirm('삭제 확인', msg, '삭제', true)) return;
        Store.remove(path);
        App.onPathMoved(path, null);
        toast('삭제했습니다.', 'warning');
      }
    } catch (e) {
      toast(e.message || String(e), 'error');
    }
  }

  function exportNode(n) {
    let content, name;
    if (n.type === 'dir') {
      const sub = {};
      const all = Store.exportAll().nodes;
      Object.keys(all).forEach(k => { if (k === n.path || k.startsWith(n.path + '/')) sub[k] = all[k]; });
      content = JSON.stringify({ kind: 'pmc-vfs-backup', version: 1, exportedAt: new Date().toISOString(), nodes: sub }, null, 2);
      name = `PMC_폴더_${n.name}.json`;
    } else {
      content = JSON.stringify({ kind: n.kind, ...n.data }, null, 2);
      name = n.name;
    }
    const where = Platform.saveFile(name, 'application/json', content);
    toast(`내보내기 완료: ${where}`, 'success');
  }

  async function newFolder() {
    const v = await promptText('새 폴더', `${cwd === '/' ? '루트' : cwd} 아래에 생성`, '', '예: 2026-12 / KE085');
    if (!v) return;
    try { const p = Store.mkdir(cwd, v); go(p); toast('폴더를 만들었습니다.', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  }

  /** 현재 계획 저장 대화상자 */
  async function savePlanDialog(opts) {
    const doc = App.getPlanDocument();
    const m = doc.meta;
    const dirs = Store.listDirsDeep();
    const curPath = App.getCurrentPath();
    const defDir = curPath ? P.parentOf(curPath) : (cwd.startsWith('/적재계획') ? cwd : (Store.exists('/적재계획') ? '/적재계획' : cwd));
    const defName = curPath ? P.baseName(curPath).replace(/\.json$/i, '') : (m.flightNo ? `${m.flightNo}_${m.flightDate || fmt.today()}` : `적재계획_${fmt.today()}`);
    const r = await modal({
      title: (opts && opts.title) || '적재계획 저장',
      body: `
        <div class="space-y-2.5">
          <div class="grid grid-cols-2 gap-2">
            <div><label class="field-label">편명 (Flight)</label><input data-f="flightNo" class="input" value="${esc(m.flightNo || '')}" placeholder="예: KE085" /></div>
            <div><label class="field-label">운항일자</label><input type="date" data-f="flightDate" class="input" value="${esc(m.flightDate || fmt.today())}" /></div>
          </div>
          <div><label class="field-label">ULD 번호</label><input data-f="uldNo" class="input" value="${esc(m.uldNo || '')}" placeholder="예: PMC12345KE" /></div>
          <div><label class="field-label">메모</label><textarea data-f="memo" rows="2" class="input">${esc(m.memo || '')}</textarea></div>
          <div class="border-t border-slate-800 pt-2.5">
            <label class="field-label">저장 폴더</label>
            <select data-f="dir" class="input">${dirs.map(d => `<option value="${esc(d)}" ${d === defDir ? 'selected' : ''}>${esc(d === '/' ? '/ (루트)' : d)}</option>`).join('')}</select>
            <label class="inline-flex items-center gap-2 mt-2 text-xs text-slate-300"><input type="checkbox" data-f="byMonth" class="accent-blue-500" ${curPath ? '' : 'checked'} />운항월(YYYY-MM) 하위 폴더 자동 생성</label>
          </div>
          <div><label class="field-label">파일명</label><input data-f="name" class="input" value="${esc(defName)}" /></div>
        </div>`,
      actions: [
        { label: '취소', value: null },
        { label: '저장', style: 'primary', validate: w => w.querySelector('[data-f=name]').value.trim() ? null : '파일명을 입력하세요.',
          collect: w => { const o = {}; w.querySelectorAll('[data-f]').forEach(i => { o[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value.trim(); }); return o; } }
      ],
      onMount: w => {
        const fn = w.querySelector('[data-f=flightNo]'), fd = w.querySelector('[data-f=flightDate]'), nm = w.querySelector('[data-f=name]');
        let touched = !!curPath;
        nm.addEventListener('input', () => { touched = true; });
        const sync = () => { if (!touched && fn.value.trim()) nm.value = `${fn.value.trim().toUpperCase()}_${fd.value}`; };
        fn.addEventListener('input', sync); fd.addEventListener('change', sync);
      }
    });
    const f = r.value;
    if (!f) return false;
    App.setMeta({ flightNo: f.flightNo.toUpperCase(), flightDate: f.flightDate, uldNo: f.uldNo.toUpperCase(), memo: f.memo });
    let dir = f.dir;
    if (f.byMonth && f.flightDate) dir = P.join(dir, f.flightDate.slice(0, 7));
    const data = App.getPlanDocument();
    try {
      let p;
      try {
        p = Store.writeFile(dir, f.name, 'pmc-load-plan', data, { overwrite: curPath && P.join(dir, /\.json$/i.test(f.name) ? f.name : f.name + '.json') === curPath });
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        if (!await confirm('덮어쓰기', `${dir} 에 같은 이름의 파일이 있습니다. 덮어쓸까요?`, '덮어쓰기', true)) return false;
        p = Store.writeFile(dir, f.name, 'pmc-load-plan', data, { overwrite: true });
      }
      App.markSaved(p);
      cwd = P.parentOf(p);
      selected = p;
      render();
      toast(`저장 완료: ${p}`, 'success');
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    }
  }

  /** 현재 경로로 바로 저장 (열린 파일이 있으면 덮어쓰기) */
  function quickSave() {
    const cur = App.getCurrentPath();
    if (!cur || !Store.exists(cur)) return savePlanDialog();
    try {
      Store.writeFile(P.parentOf(cur), P.baseName(cur), 'pmc-load-plan', App.getPlanDocument(), { overwrite: true });
      App.markSaved(cur);
      toast(`저장 완료: ${cur}`, 'success');
      return Promise.resolve(true);
    } catch (e) { toast(e.message, 'error'); return Promise.resolve(false); }
  }

  async function saveTemplateDialog() {
    const set = App.getCargoSetDocument();
    if (!set.cargoTypes.length) { toast('등록된 화물이 없습니다.', 'warning'); return; }
    const name = await promptText('화물 템플릿 저장', `${Store.exists('/화물템플릿') ? '/화물템플릿' : cwd} 에 저장할 이름`, `화물구성_${fmt.today()}`);
    if (!name) return;
    const dir = Store.exists('/화물템플릿') && !cwd.startsWith('/화물템플릿') ? '/화물템플릿' : cwd;
    try {
      const p = Store.writeFile(dir, name, 'pmc-cargo-set', set, { autoRename: true });
      cwd = dir; selected = p; render();
      toast(`템플릿 저장 완료: ${p}`, 'success');
    } catch (e) { toast(e.message, 'error'); }
  }

  /** 화물 목록 화면에서 템플릿 선택 */
  async function pickTemplate() {
    const sets = Store.allFiles().filter(f => f.kind === 'pmc-cargo-set').sort((a, b) => a.path.localeCompare(b.path, 'ko'));
    if (!sets.length) { toast('저장된 화물 템플릿이 없습니다. 저장소에서 먼저 저장하세요.', 'warning'); return; }
    const r = await modal({
      title: '화물 템플릿 불러오기',
      body: `<div class="flex flex-col gap-1.5">${sets.map(s => `<button type="button" data-p="${esc(s.path)}" class="text-left px-3 py-2 rounded-xl border border-slate-800 bg-slate-950 hover:bg-slate-800">
        <div class="text-xs font-semibold text-slate-100">${esc(s.name.replace(/\.json$/i, ''))}</div>
        <div class="text-[11px] text-slate-500">${esc(P.parentOf(s.path))} · ${esc(fileSubtitle(s))}</div></button>`).join('')}</div>`,
      actions: [{ label: '닫기', value: null }],
      onMount: (w, close) => w.querySelectorAll('[data-p]').forEach(b => b.onclick = () => close(b.dataset.p))
    });
    if (r.value) doAction('open', r.value);
  }

  async function importFiles() {
    const files = await Platform.pickJsonFiles(true);
    let ok = 0, fail = 0;
    for (const f of files) {
      try {
        const obj = JSON.parse(f.text);
        if (obj.kind === 'pmc-vfs-backup') { Store.importAll(obj, 'merge'); ok++; continue; }
        if (obj.kind !== 'pmc-load-plan' && obj.kind !== 'pmc-cargo-set') throw new Error('unknown');
        const { kind, savedAt, ...data } = obj;
        Store.writeFile(cwd, f.name, kind, data, { autoRename: true });
        ok++;
      } catch (_) { fail++; }
    }
    if (files.length) toast(`가져오기: 성공 ${ok}건${fail ? `, 실패 ${fail}건 (형식 오류)` : ''}`, fail ? 'warning' : 'success');
  }

  function backup() {
    const name = `PMC_저장소_백업_${fmt.today()}.json`;
    const where = Platform.saveFile(name, 'application/json', JSON.stringify(Store.exportAll(), null, 2));
    toast(`백업 완료: ${where}`, 'success');
  }

  async function restore() {
    const files = await Platform.pickJsonFiles(false);
    if (!files.length) return;
    let obj;
    try { obj = JSON.parse(files[0].text); } catch (_) { toast('JSON 형식이 아닙니다.', 'error'); return; }
    if (obj.kind !== 'pmc-vfs-backup') { toast('저장소 백업 파일이 아닙니다.', 'error'); return; }
    const r = await modal({
      title: '백업 복원',
      body: `<p>${Object.keys(obj.nodes || {}).length}개 항목 (백업일 ${fmt.date(obj.exportedAt)})</p><p class="text-xs text-slate-400 mt-2">병합: 기존 데이터를 유지하고 없는 항목만 추가<br/>전체 교체: 현재 저장소를 모두 지우고 백업으로 대체 (되돌릴 수 없음)</p>`,
      actions: [{ label: '취소', value: null }, { label: '전체 교체', value: 'replace', style: 'danger' }, { label: '병합', value: 'merge', style: 'primary' }]
    });
    if (!r.value) return;
    try { Store.importAll(obj, r.value); go('/'); toast('복원 완료', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function mirrorAction() {
    const s = Platform.status();
    try {
      if (s.mode === 'android') { await Platform.syncNow(); toast('디렉토리 동기화 완료', 'success'); }
      else if (s.connected) { Platform.disconnectFolder(); toast('로컬 폴더 연결을 해제했습니다.', 'info'); }
      else { await Platform.connectFolder(); toast('로컬 폴더에 저장소를 동기화했습니다.', 'success'); }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      toast(e.message || String(e), 'error');
    }
  }

  global.PMC.Explorer = { init, render, go, savePlanDialog, quickSave, pickTemplate };
})(window);
