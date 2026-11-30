/**
 * js/ui/components.js
 * 공통 UI 컴포넌트 — 토스트, 모달(확인/입력/폼/커스텀), 포맷 유틸
 * (WebView 에서 alert/confirm/prompt 의존성을 없애기 위해 자체 구현)
 */
(function (global) {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(message, type) {
    const colors = {
      info: 'bg-slate-800 border-slate-700',
      success: 'bg-emerald-600 border-emerald-500',
      warning: 'bg-amber-600 border-amber-500',
      error: 'bg-rose-600 border-rose-500'
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto max-w-sm px-4 py-2.5 rounded-xl shadow-lg border text-xs font-medium text-white transition-all duration-300 ${colors[type] || colors.info}`;
    el.textContent = message;
    document.getElementById('toast-container').appendChild(el);
    setTimeout(() => { el.classList.add('opacity-0', '-translate-y-2'); setTimeout(() => el.remove(), 300); }, 2800);
  }

  /**
   * 범용 모달
   * @param {{title, body(html), actions:[{label, value, style}], onMount(root)}} cfg
   * @returns Promise<{value, root}>
   */
  function modal(cfg) {
    return new Promise(resolve => {
      const root = document.getElementById('modal-root');
      const wrap = document.createElement('div');
      wrap.className = 'fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4';
      const styles = {
        primary: 'btn-primary-sm', danger: 'btn-danger-sm', default: 'btn-ghost'
      };
      wrap.innerHTML = `
        <div class="w-full sm:max-w-lg bg-slate-900 border border-slate-700 rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[88vh] flex flex-col safe-bottom">
          <div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
            <h3 class="text-sm font-bold text-slate-100 truncate">${esc(cfg.title || '')}</h3>
            <button type="button" data-close class="text-slate-400 hover:text-white px-1">✕</button>
          </div>
          <div class="px-4 py-3 overflow-y-auto text-sm text-slate-300" data-body>${cfg.body || ''}</div>
          <div class="px-4 py-3 border-t border-slate-800 flex flex-wrap justify-end gap-2" data-actions>
            ${(cfg.actions || [{ label: '닫기', value: null }]).map((a, i) =>
              `<button type="button" data-act="${i}" class="${styles[a.style || 'default']}">${esc(a.label)}</button>`).join('')}
          </div>
        </div>`;
      root.appendChild(wrap);
      const close = (value) => { wrap.remove(); resolve({ value, root: wrap }); };
      wrap.addEventListener('click', e => { if (e.target === wrap) close(null); });
      wrap.querySelector('[data-close]').onclick = () => close(null);
      wrap.querySelectorAll('[data-act]').forEach(btn => {
        btn.onclick = () => {
          const a = cfg.actions[Number(btn.dataset.act)];
          if (a.validate) {
            const err = a.validate(wrap);
            if (err) { toast(err, 'warning'); return; }
          }
          const v = typeof a.collect === 'function' ? a.collect(wrap) : a.value;
          close(v);
        };
      });
      if (cfg.onMount) cfg.onMount(wrap, close);
      const first = wrap.querySelector('input,select,textarea');
      if (first) setTimeout(() => first.focus(), 50);
    });
  }

  async function confirm(title, message, okLabel, danger) {
    const r = await modal({
      title,
      body: `<p class="whitespace-pre-line">${esc(message)}</p>`,
      actions: [{ label: '취소', value: false }, { label: okLabel || '확인', value: true, style: danger ? 'danger' : 'primary' }]
    });
    return r.value === true;
  }

  async function promptText(title, label, initial, placeholder) {
    const r = await modal({
      title,
      body: `<label class="field-label">${esc(label)}</label><input data-input class="input" value="${esc(initial || '')}" placeholder="${esc(placeholder || '')}" />`,
      actions: [
        { label: '취소', value: null },
        { label: '확인', style: 'primary', collect: w => w.querySelector('[data-input]').value.trim() }
      ],
      onMount: (w, close) => {
        const inp = w.querySelector('[data-input]');
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') close(inp.value.trim()); });
        setTimeout(() => inp.select(), 60);
      }
    });
    return r.value;
  }

  async function chooseFolder(title, dirs, current) {
    const r = await modal({
      title,
      body: `<label class="field-label">대상 폴더</label>
        <select data-input class="input">${dirs.map(d => `<option value="${esc(d)}" ${d === current ? 'selected' : ''}>${esc(d === '/' ? '/ (루트)' : d)}</option>`).join('')}</select>`,
      actions: [{ label: '취소', value: null }, { label: '이동', style: 'primary', collect: w => w.querySelector('[data-input]').value }]
    });
    return r.value;
  }

  const fmt = {
    num: (n, d) => Number(n || 0).toLocaleString('ko-KR', { maximumFractionDigits: d == null ? 1 : d }),
    date: iso => {
      if (!iso) return '-';
      const t = new Date(iso);
      const p = n => String(n).padStart(2, '0');
      return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
    },
    bytes: b => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`,
    today: () => { const t = new Date(); const p = n => String(n).padStart(2, '0'); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`; }
  };

  global.PMC = global.PMC || {};
  global.PMC.UI = { esc, toast, modal, confirm, promptText, chooseFolder, fmt };
})(window);
