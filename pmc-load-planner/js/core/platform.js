/**
 * js/core/platform.js
 * 실행 환경 어댑터
 *  - Android APK: window.AndroidBridge (Java @JavascriptInterface) 를 통해
 *      · 저장소 전체를 실제 디렉토리(앱 외부 저장소 /PMC_Data/...)로 미러링
 *      · 다운로드 폴더로 CSV/JSON 내보내기
 *  - PC 브라우저(Chrome/Edge): File System Access API 로 사용자가 선택한 로컬 폴더에 미러링
 *  - 기타 브라우저: Blob 다운로드
 */
(function (global) {
  'use strict';

  const bridge = global.AndroidBridge || null;
  const isAndroid = !!bridge;
  const canPickDir = !isAndroid && typeof global.showDirectoryPicker === 'function';
  const MIRROR_ROOT = 'PMC_Data';

  let dirHandle = null;
  let syncTimer = null;
  let lastSync = null;
  const statusListeners = new Set();

  function emitStatus() { statusListeners.forEach(fn => { try { fn(status()); } catch (_) {} }); }

  function status() {
    if (isAndroid) {
      let path = '';
      try { path = bridge.getMirrorPath(); } catch (_) {}
      return { mode: 'android', connected: true, label: path || '앱 저장소', lastSync };
    }
    if (dirHandle) return { mode: 'fsaccess', connected: true, label: `${dirHandle.name}/${MIRROR_ROOT}`, lastSync };
    return { mode: canPickDir ? 'fsaccess' : 'none', connected: false, label: canPickDir ? '로컬 폴더 미연결' : '브라우저 저장소(localStorage)만 사용', lastSync };
  }

  function buildFileList() {
    const store = global.PMC.Store;
    const dirs = store.listDirsDeep().filter(p => p !== '/');
    const files = store.allFiles().map(f => ({
      path: f.path,
      content: JSON.stringify({ kind: f.kind, savedAt: f.updatedAt, ...f.data }, null, 2)
    }));
    return { dirs, files };
  }

  async function syncNow() {
    const payload = buildFileList();
    if (isAndroid) {
      bridge.mirrorSync(JSON.stringify(payload));
    } else if (dirHandle) {
      try { await dirHandle.removeEntry(MIRROR_ROOT, { recursive: true }); } catch (_) {}
      const root = await dirHandle.getDirectoryHandle(MIRROR_ROOT, { create: true });
      const ensureDir = async (path) => {
        let h = root;
        for (const seg of path.split('/').filter(Boolean)) h = await h.getDirectoryHandle(seg, { create: true });
        return h;
      };
      for (const d of payload.dirs) await ensureDir(d);
      for (const f of payload.files) {
        const segs = f.path.split('/').filter(Boolean);
        const name = segs.pop();
        const h = await ensureDir(segs.join('/'));
        const fh = await h.getFileHandle(name, { create: true });
        const w = await fh.createWritable();
        await w.write(f.content);
        await w.close();
      }
    } else {
      return false;
    }
    lastSync = new Date();
    emitStatus();
    return true;
  }

  function scheduleSync() {
    if (!isAndroid && !dirHandle) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => { syncNow().catch(e => console.warn('mirror sync failed', e)); }, 600);
  }

  async function connectFolder() {
    if (!canPickDir) throw new Error('이 브라우저는 로컬 폴더 연결을 지원하지 않습니다. (Chrome / Edge 권장)');
    dirHandle = await global.showDirectoryPicker({ mode: 'readwrite' });
    await syncNow();
    return status();
  }

  function disconnectFolder() { dirHandle = null; emitStatus(); }

  /** 파일 내보내기 (CSV / JSON) */
  function saveFile(filename, mime, content) {
    if (isAndroid) {
      const r = bridge.saveToDownloads(filename, mime, content);
      if (!r) throw new Error('파일 저장에 실패했습니다.');
      return r;
    }
    const blob = new Blob([content], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return '다운로드 폴더/' + filename;
  }

  /** 바이너리(data URL) 저장 — 3D 캡처 PNG 등 */
  function saveDataUrl(filename, dataUrl) {
    const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
    if (!m) throw new Error('이미지 생성에 실패했습니다.');
    if (isAndroid) {
      const r = bridge.saveBase64ToDownloads(filename, m[1], m[2]);
      if (!r) throw new Error('파일 저장에 실패했습니다.');
      return r;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return '다운로드 폴더/' + filename;
  }

  /** JSON 파일 선택 읽기 */
  function pickJsonFiles(multiple) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.multiple = !!multiple;
      input.onchange = async () => {
        const out = [];
        for (const f of Array.from(input.files || [])) out.push({ name: f.name, text: await f.text() });
        resolve(out);
      };
      input.click();
    });
  }

  global.PMC = global.PMC || {};
  global.PMC.Platform = {
    isAndroid, canPickDir, status, syncNow, scheduleSync, connectFolder, disconnectFolder,
    saveFile, saveDataUrl, pickJsonFiles, onStatus: fn => { statusListeners.add(fn); return () => statusListeners.delete(fn); }
  };
})(window);
