/**
 * js/core/storage.js
 * 디렉토리 구조 기반 가상 파일시스템(VFS) — localStorage 영속화
 *  - 노드: { path, type:'dir'|'file', name, createdAt, updatedAt, kind?, data? }
 *  - 경로 규칙: '/' 루트, '/적재계획/2026-11/KE123.json'
 *  - 변경 시 'change' 이벤트 발생 → 미러(Android 파일 / PC 로컬 폴더) 동기화
 */
(function (global) {
  'use strict';

  const KEY = 'pmc.vfs.v1';
  const listeners = new Set();
  let nodes = {};

  const now = () => new Date().toISOString();

  function norm(p) {
    let s = ('/' + String(p || '')).replace(/\\/g, '/').replace(/\/+/g, '/');
    if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
    return s;
  }
  const parentOf = p => { const n = norm(p); if (n === '/') return null; const i = n.lastIndexOf('/'); return i <= 0 ? '/' : n.slice(0, i); };
  const baseName = p => norm(p).split('/').pop();
  const join = (a, b) => norm(norm(a) + '/' + b);

  function sanitizeName(name) {
    return String(name || '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim().slice(0, 80);
  }

  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(nodes));
    } catch (e) {
      throw new Error('저장 공간이 부족합니다. 불필요한 파일을 삭제하거나 백업 후 정리하세요.');
    }
    listeners.forEach(fn => { try { fn(); } catch (_) {} });
  }

  function load() {
    try { nodes = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { nodes = {}; }
    if (!nodes['/']) nodes['/'] = { path: '/', type: 'dir', name: '/', createdAt: now(), updatedAt: now() };
    const defaults = (global.PMC_DATA && global.PMC_DATA.defaultFolders) || [];
    let changed = false;
    if (!localStorage.getItem(KEY + '.init')) {
      defaults.forEach(f => { if (!nodes[norm(f)]) { mkdirRaw(f); changed = true; } });
      localStorage.setItem(KEY + '.init', '1');
    }
    if (changed) persist();
  }

  function mkdirRaw(path) {
    const p = norm(path);
    if (nodes[p]) return nodes[p];
    const par = parentOf(p);
    if (par && !nodes[par]) mkdirRaw(par);
    nodes[p] = { path: p, type: 'dir', name: baseName(p), createdAt: now(), updatedAt: now() };
    return nodes[p];
  }

  function exists(p) { return !!nodes[norm(p)]; }
  function get(p) { return nodes[norm(p)] || null; }

  function list(dir) {
    const d = norm(dir);
    return Object.values(nodes)
      .filter(n => n.path !== '/' && parentOf(n.path) === d)
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'ko') : a.type === 'dir' ? -1 : 1));
  }

  function listDirsDeep() {
    return Object.values(nodes).filter(n => n.type === 'dir').map(n => n.path).sort((a, b) => a.localeCompare(b, 'ko'));
  }

  function mkdir(parent, name) {
    const nm = sanitizeName(name);
    if (!nm) throw new Error('폴더 이름을 입력하세요.');
    const p = join(parent, nm);
    if (nodes[p]) throw new Error('같은 이름의 항목이 이미 있습니다.');
    mkdirRaw(p);
    persist();
    return p;
  }

  function writeFile(dir, name, kind, data, opts) {
    let nm = sanitizeName(name);
    if (!nm) throw new Error('파일 이름을 입력하세요.');
    if (!/\.json$/i.test(nm)) nm += '.json';
    const d = norm(dir);
    if (!nodes[d] || nodes[d].type !== 'dir') mkdirRaw(d);
    let p = join(d, nm);
    const existing = nodes[p];
    if (existing && existing.type === 'dir') throw new Error('같은 이름의 폴더가 있습니다.');
    if (existing && !(opts && opts.overwrite)) {
      if (opts && opts.autoRename) {
        const stem = nm.replace(/\.json$/i, '');
        let i = 2;
        while (nodes[join(d, `${stem} (${i}).json`)]) i++;
        p = join(d, `${stem} (${i}).json`);
      } else {
        const err = new Error('같은 이름의 파일이 이미 있습니다.');
        err.code = 'EEXIST';
        throw err;
      }
    }
    nodes[p] = {
      path: p, type: 'file', name: baseName(p), kind,
      createdAt: existing ? existing.createdAt : now(), updatedAt: now(),
      data
    };
    touchParents(p);
    persist();
    return p;
  }

  function touchParents(p) {
    let par = parentOf(p);
    while (par) { if (nodes[par]) nodes[par].updatedAt = now(); par = parentOf(par); }
  }

  function remove(path) {
    const p = norm(path);
    if (p === '/') throw new Error('루트는 삭제할 수 없습니다.');
    Object.keys(nodes).forEach(k => { if (k === p || k.startsWith(p + '/')) delete nodes[k]; });
    touchParents(p);
    persist();
  }

  function rename(path, newName) {
    const p = norm(path);
    const n = nodes[p];
    if (!n || p === '/') throw new Error('대상을 찾을 수 없습니다.');
    let nm = sanitizeName(newName);
    if (!nm) throw new Error('이름을 입력하세요.');
    if (n.type === 'file' && !/\.json$/i.test(nm)) nm += '.json';
    return moveTo(p, join(parentOf(p), nm));
  }

  function move(path, targetDir) {
    const p = norm(path);
    const t = norm(targetDir);
    if (t === p || t.startsWith(p + '/')) throw new Error('자기 자신 또는 하위 폴더로는 이동할 수 없습니다.');
    return moveTo(p, join(t, baseName(p)));
  }

  function moveTo(from, to) {
    if (from === to) return to;
    if (nodes[to]) throw new Error('대상 위치에 같은 이름의 항목이 있습니다.');
    const moved = {};
    Object.keys(nodes).forEach(k => {
      if (k === from || k.startsWith(from + '/')) {
        const nk = to + k.slice(from.length);
        moved[nk] = { ...nodes[k], path: nk, name: baseName(nk), updatedAt: now() };
        delete nodes[k];
      }
    });
    Object.assign(nodes, moved);
    const par = parentOf(to);
    if (par && !nodes[par]) mkdirRaw(par);
    touchParents(to);
    persist();
    return to;
  }

  function stats(dir) {
    const d = norm(dir || '/');
    let files = 0, folders = 0, bytes = 0;
    Object.values(nodes).forEach(n => {
      if (n.path === d || !(d === '/' || n.path.startsWith(d + '/'))) return;
      if (n.type === 'dir') folders++; else { files++; bytes += JSON.stringify(n.data || {}).length * 2; }
    });
    return { files, folders, bytes };
  }

  function usageBytes() {
    try { return (localStorage.getItem(KEY) || '').length * 2; } catch (_) { return 0; }
  }

  function exportAll() {
    return { kind: 'pmc-vfs-backup', version: 1, exportedAt: now(), nodes };
  }

  function importAll(backup, mode) {
    if (!backup || backup.kind !== 'pmc-vfs-backup' || !backup.nodes) throw new Error('올바른 백업 파일이 아닙니다.');
    if (mode === 'replace') nodes = {};
    Object.values(backup.nodes).forEach(n => {
      const p = norm(n.path);
      if (n.type === 'dir') mkdirRaw(p);
      else if (!nodes[p] || mode === 'replace') { mkdirRaw(parentOf(p)); nodes[p] = { ...n, path: p }; }
    });
    if (!nodes['/']) nodes['/'] = { path: '/', type: 'dir', name: '/', createdAt: now(), updatedAt: now() };
    persist();
  }

  function allFiles() { return Object.values(nodes).filter(n => n.type === 'file'); }
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  global.PMC = global.PMC || {};
  global.PMC.Store = {
    load, list, listDirsDeep, get, exists, mkdir, writeFile, remove, rename, move,
    stats, usageBytes, exportAll, importAll, allFiles, onChange,
    path: { norm, parentOf, baseName, join, sanitizeName }
  };
})(window);
