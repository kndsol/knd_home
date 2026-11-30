/**
 * js/ui/scene3d.js
 * Three.js 3D 뷰포트 — 팔레트 베이스, 한계선 케이지, 치수 라벨, CG 마커, 화물 박스
 * Three.js 좌표: X = W, Y = H(높이), Z = D(세로)
 */
(function (global) {
  'use strict';
  const THREE = global.THREE;

  let scene, camera, renderer, controls, container;
  let palletGroup, boxesGroup, labelsGroup, cage;
  let boxMeshes = [];
  let dims = { w: 300, d: 230, h: 160 };
  let selectedIdx = null;
  let handlers = { onHover: null, onSelect: null };
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let downPos = null;

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function makeLabel(text) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(15,23,42,0.88)';
    ctx.strokeStyle = 'rgba(59,130,246,0.75)';
    ctx.lineWidth = 3;
    roundRect(ctx, 16, 8, 224, 48, 12);
    ctx.fill(); ctx.stroke();
    ctx.font = 'bold 24px sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    sp.scale.set(56, 14, 1);
    return sp;
  }

  function disposeGroup(g) {
    while (g.children.length) {
      const o = g.children.pop();
      o.traverse(ch => {
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) {
          if (ch.material.map) ch.material.map.dispose();
          ch.material.dispose();
        }
      });
    }
  }

  function init(el, opts) {
    container = el;
    handlers = Object.assign(handlers, opts || {});
    const w = el.clientWidth || 800, h = el.clientHeight || 480;
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, w / h, 1, 6000);
    camera.position.set(420, 320, 440);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 + 0.05;
    controls.minDistance = 120;
    controls.maxDistance = 2200;

    scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const dl = new THREE.DirectionalLight(0xffffff, 0.7);
    dl.position.set(350, 550, 400);
    dl.castShadow = true;
    dl.shadow.mapSize.set(2048, 2048);
    scene.add(dl);
    const fl = new THREE.DirectionalLight(0x38bdf8, 0.35);
    fl.position.set(-300, 200, -300);
    scene.add(fl);

    palletGroup = new THREE.Group();
    boxesGroup = new THREE.Group();
    labelsGroup = new THREE.Group();
    scene.add(palletGroup, boxesGroup, labelsGroup);

    global.addEventListener('resize', resize);
    if (global.ResizeObserver) new ResizeObserver(resize).observe(el);

    const dom = renderer.domElement;
    dom.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return;
      const hit = pick(e);
      dom.style.cursor = hit ? 'pointer' : 'grab';
      if (handlers.onHover) handlers.onHover(hit ? hit.userData.item : null, e);
      if (selectedIdx === null) highlight(hit ? hit.userData.index : -1);
    });
    dom.addEventListener('pointerleave', () => handlers.onHover && handlers.onHover(null));
    dom.addEventListener('pointerdown', e => { downPos = { x: e.clientX, y: e.clientY }; });
    dom.addEventListener('pointerup', e => {
      if (!downPos) return;
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
      downPos = null;
      if (moved > 6) return; // 드래그(회전)는 선택으로 보지 않음
      const hit = pick(e);
      select(hit ? hit.userData.index : null);
    });

    (function loop() {
      requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    })();
  }

  function resize() {
    if (!container || !renderer) return;
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function pick(e) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(boxMeshes.filter(m => m.visible), false);
    return hits.length ? hits[0].object : null;
  }

  function highlight(idx) {
    boxMeshes.forEach((m, i) => m.material.emissive.setHex(i === idx ? 0x475569 : 0x000000));
  }

  function select(idx) {
    selectedIdx = (idx === null || idx === undefined) ? null : idx;
    highlight(selectedIdx === null ? -1 : selectedIdx);
    if (handlers.onSelect) handlers.onSelect(selectedIdx === null ? null : boxMeshes[selectedIdx].userData.item, selectedIdx);
  }

  function build(result, opts) {
    disposeGroup(palletGroup); disposeGroup(boxesGroup); disposeGroup(labelsGroup);
    boxMeshes = [];
    selectedIdx = null;
    dims = result.pmcDims;
    const { w: W, d: D, h: H } = dims;

    const grid = new THREE.GridHelper(Math.max(W, D) * 2.2, 24, 0x334155, 0x1e293b);
    grid.position.y = -4.2;
    palletGroup.add(grid);

    const baseGeo = new THREE.BoxGeometry(W + 6, 4, D + 6);
    const base = new THREE.Mesh(baseGeo, new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.3 }));
    base.position.set(0, -2, 0);
    base.receiveShadow = true;
    palletGroup.add(base);
    const baseLine = new THREE.LineSegments(new THREE.EdgesGeometry(baseGeo), new THREE.LineBasicMaterial({ color: 0x38bdf8 }));
    baseLine.position.copy(base.position);
    palletGroup.add(baseLine);

    cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, H, D)),
      new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.65 }));
    cage.position.set(0, H / 2, 0);
    palletGroup.add(cage);

    const lw = makeLabel(`W: ${W} cm`); lw.position.set(0, 6, D / 2 + 22);
    const ld = makeLabel(`D: ${D} cm`); ld.position.set(W / 2 + 26, 6, 0);
    const lh = makeLabel(`H: ${H} cm`); lh.position.set(-W / 2 - 24, H / 2, -D / 2);
    labelsGroup.add(lw, ld, lh);

    const ox = -W / 2, oz = -D / 2;
    const axes = new THREE.AxesHelper(65);
    axes.position.set(ox - 2, 0.2, oz - 2);
    palletGroup.add(axes);

    if (result.placed.length) {
      const cg = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 1.5, 24),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9 }));
      cg.position.set(ox + result.cg.x, 0.8, oz + result.cg.y);
      palletGroup.add(cg);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, Math.max(1, result.cg.z), 8),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.5 }));
      pole.position.set(ox + result.cg.x, result.cg.z / 2, oz + result.cg.y);
      palletGroup.add(pole);
    }

    const gap = 0.4;
    result.placed.forEach((item, index) => {
      const geo = new THREE.BoxGeometry(Math.max(1, item.w - gap), Math.max(1, item.h - gap), Math.max(1, item.d - gap));
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(item.color), roughness: 0.42, metalness: 0.1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ox + item.x + item.w / 2, item.z + item.h / 2, oz + item.y + item.d / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { index, item };
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0x020617, transparent: true, opacity: 0.85 })));
      boxesGroup.add(mesh);
      boxMeshes.push(mesh);
    });

    setGuides(opts ? opts.guides : true);
    setTransparent(opts ? opts.transparent : false);
    controls.target.set(0, H * 0.42, 0);
    controls.update();
  }

  function setGuides(on) { if (cage) cage.visible = !!on; if (labelsGroup) labelsGroup.visible = !!on; }
  function setTransparent(on) {
    boxMeshes.forEach(m => { m.material.transparent = !!on; m.material.opacity = on ? 0.72 : 1; m.material.needsUpdate = true; });
  }
  function showSteps(n) { boxMeshes.forEach((m, i) => { m.visible = i < n; }); }
  function count() { return boxMeshes.length; }

  function setCamera(preset) {
    const { w: W, d: D, h: H } = dims;
    const dist = Math.max(W, D, H) * 1.65 * Math.max(1, 0.9 / (camera.aspect || 1));
    controls.target.set(0, H * 0.42, 0);
    if (preset === 'front') camera.position.set(0, H * 0.6, dist);
    else if (preset === 'side') camera.position.set(dist, H * 0.6, 0);
    else if (preset === 'top') camera.position.set(0, dist * 1.25, 0.01);
    else camera.position.set(dist * 0.85, dist * 0.65, dist * 0.9);
    controls.update();
  }

  function snapshot() {
    try { renderer.render(scene, camera); return renderer.domElement.toDataURL('image/png'); } catch (_) { return null; }
  }

  global.PMC = global.PMC || {};
  global.PMC.Scene = { init, build, resize, select, highlight, setGuides, setTransparent, showSteps, count, setCamera, snapshot };
})(window);
