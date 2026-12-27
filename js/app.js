import * as THREE from 'three';
import { loadSurface, asset } from './surface.js';
import { InkLayer, INKS, makeStroke, makeGroup, cloneTree, leaves, cloneNode, pack, unpack, fit, handles, useSheet } from './ink.js';
import { makePanel } from './tree.js';
import { makeDisk } from './disk.js';
import { makeNas, onNas } from './nas.js';
import { makeCube } from './cube.js';
import { readSvg, findSvg, thin, nest, bridge } from './svg.js';
import { makePad } from './pad.js';
import { makeRefs } from './ref.js';
import { makeSheet } from './sheet.js';
import { makeKit } from './kit.js';
import { makeDetail } from './detail.js';
import { SkinView } from './skin.js';
import { starter } from './starter.js';

const $ = id => document.getElementById(id), stage = $('stage'), gl = $('gl'), over = $('over'), cx = over.getContext('2d');
const KEY = 'left-hand-tattoo-v1', clamp = (x, a, b) => Math.min(b, Math.max(a, x)), V3 = (...a) => new THREE.Vector3(...a);
const say = (t, ms = 2600) => { const n = $('note'); n.textContent = t; n.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => n.classList.remove('on'), ms); };

// ---------- state
// The drawing is a tree of groups and lines (root.kids, back to front). `strokes` is what gets painted: every
// visible line in paint order. `picked` holds the ids chosen in the tree, `sel` the lines that follow from them.
let root = { kids: [] }, strokes = [], guides = [], kit = null, detail = null, sel = new Set(), picked = new Set(), home = null, tool = 'draw', undo = [], redo = [];
let stamp = 0, pristine = true, panel = null, disk = null, cube = null, drilled = 0;
const byId = new Map(), parentOf = new Map(), frozen = new Set();
const style = { width: .16, taper: .6, gap: 0, ink: 'black', closed: false, fill: false }, ui = { smooth: .35, brush: 1.4, tone: .28, light: 0, look: 1, paper: 0, split: .5, zones: 0, tree: 1, hand: 190, press: 1, pad: 1, decal: 0,
  snap: 0, snapPts: 1, snapGuide: 1, snapGrid: 0, grid: 1, snapAng: 0, ang: 15, along: 1, wrap: 0, prop: 1, box: 0, guide: 0, shape: 0, sides: 4, size: 6, dot: 1.5, even: 1, scr: 3.78, gapMin: 1, lineMin: .5 };
let surf, ink, view, ready = false, dirty = true, inkDirty = true, moving = 0, fast = 1, draft = null, hover = null, drag = null, pen = null;
const cam = new THREE.PerspectiveCamera(26, 1, 1, 200), facing = (yaw, pitch) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ')), orbit = { q: facing(0, .05), dist: 66, t: V3(2.6, 10.2, -.6) }, flat = { x: 22.5, y: 15, z: 1 };
let L = { x: 0, y: 0, w: 1, h: 1 }, R = { x: 0, y: 0, w: 1, h: 1 }, dpr = 1, stacked = false;

const snap = () => JSON.stringify(pack(root.kids));
let saved = '[]';
function commit() { // call after a finished change
  const now = snap(); if (now === saved) return;
  undo.push(saved); if (undo.length > 120) undo.shift(); redo.length = 0; saved = now; stamp = Date.now(); pristine = false; store(); toDisk(); buttons(); detail?.later();
}
function store() { try { localStorage.setItem(KEY, JSON.stringify({ strokes: JSON.parse(saved), pad: pad?.get() || [], ui, style, t: stamp })); } catch { /* private window: nothing to keep */ } }
function restore(s) { saved = s; root.kids = unpack(JSON.parse(s)); picked.clear(); home = null; pen = null; draft = null; stamp = Date.now(); reflow(); store(); toDisk(); }
function step(from, to) { if (!from.length) return; to.push(saved); restore(from.pop()); }

// ---------- the tree of drawings
const HAND0 = 18.2;                                  // cm from the wrist crease to the middle fingertip on the model
const mm = () => ui.hand / HAND0;                    // real millimetres per model centimetre, for the person's hand
const kindOf = n => n.kids ? 'Group' : n.guide ? 'Guide' : n.fill ? 'Shape' : n.nodes.length === 1 ? 'Dot' : 'Line';
function reflow() {                                  // call after any change to the tree or to what is picked
  strokes = []; guides = []; byId.clear(); parentOf.clear(); frozen.clear(); const used = {}, bare = [];
  (function walk(g, hide, lock) {
    for (const n of g.kids) {
      byId.set(n.id, n); parentOf.set(n, g); const h = hide || n.hide, l = lock || n.lock;
      if (n.name) { const m = /^(Group|Shape|Dot|Line|Guide) (\d+)$/.exec(n.name); if (m) used[m[1]] = Math.max(used[m[1]] || 0, +m[2]); } else if (n !== pen) bare.push(n);
      if (n.kids) walk(n, h, l); else { if (!h) (n.guide ? guides : strokes).push(n); if (l) frozen.add(n.id); }
    }
  })(root, false, false);
  for (const n of bare) { const k = kindOf(n); n.name = `${k} ${used[k] = (used[k] || 0) + 1}`; }
  for (const id of [...picked]) if (!byId.has(id)) picked.delete(id);
  if (home && byId.get(home.id) !== home) home = null;
  const shown = new Set([...strokes, ...guides].map(s => s.id)); sel = new Set();
  for (const id of picked) for (const s of leaves(byId.get(id))) if (shown.has(s.id) && !frozen.has(s.id)) sel.add(s.id);
  inkDirty = true; inkVersion++; panel?.render(); buttons(); detail?.later(); wake();
}
const detach = n => { const g = parentOf.get(n); g.kids.splice(g.kids.indexOf(n), 1); };
const inside = (g, n) => { for (let p = parentOf.get(n); p; p = parentOf.get(p)) if (p === g) return true; return false; };
const isLocked = n => { for (let p = n; p && p !== root; p = parentOf.get(p)) if (p.lock) return true; return false; };
// the picked nodes that are not inside another picked node, in paint order
const tops = (ids = picked) => { const out = []; (function walk(g) { for (const n of g.kids) { if (ids.has(n.id)) out.push(n); else if (n.kids) walk(n); } })(root); return out; };
function pickNodes(ids, { add } = {}) {
  if (add) for (const id of ids) picked.has(id) ? picked.delete(id) : picked.add(id); else picked = new Set(ids);
  const one = picked.size === 1 ? byId.get([...picked][0]) : null;       // new lines go into the group you are working in
  if (one) home = one.kids ? one : parentOf.get(one) === root ? null : parentOf.get(one); else if (!picked.size) home = null;
  if (home && (home.rp || home.role || (home.kids.length && leaves(home).every(s => s.guide)))) home = null;      // guides and repeats are not places to draw into
  reflow();
}
function drill(s) {                                  // a second click on a picked group goes one level in
  const path = [s]; while (parentOf.get(path[path.length - 1]) !== root) path.push(parentOf.get(path[path.length - 1]));
  const i = path.findIndex(n => picked.has(n.id)); if (i > 0) { pickNodes([path[i - 1].id]); drilled = performance.now(); }
}
function group() {
  const nodes = tops(); if (!nodes.length) return;
  const par = nodes.every(n => parentOf.get(n) === parentOf.get(nodes[0])) ? parentOf.get(nodes[0]) : root, last = nodes[nodes.length - 1];
  let at = parentOf.get(last) === par ? par.kids.indexOf(last) + 1 : par.kids.length;             // takes the place of the front-most one
  at -= nodes.filter(n => parentOf.get(n) === par && par.kids.indexOf(n) < at).length;
  nodes.forEach(detach); const g = makeGroup(undefined, nodes); par.kids.splice(at, 0, g);
  picked = new Set([g.id]); home = g; reflow(); panel.rename(g.id);      // saved as one step when the name box closes
}
function ungroup() {
  const gs = tops().filter(n => n.kids); if (!gs.length) return; const ids = [];
  for (const g of gs) { const p = parentOf.get(g); p.kids.splice(p.kids.indexOf(g), 1, ...g.kids); g.kids.forEach(k => ids.push(k.id)); }
  picked = new Set(ids); home = null; reflow(); commit();
}
function newGroup() { const g = makeGroup(); (home || root).kids.push(g); picked = new Set([g.id]); home = g; reflow(); panel.rename(g.id); }
function moveNodes(ids, targetId, where) {           // from dragging rows in the panel; "above" in the list is in front
  const t = byId.get(targetId), nodes = tops(new Set(ids)); if (!t || nodes.some(n => n === t || inside(n, t))) return panel.render();
  nodes.forEach(detach);
  if (where === 'into') { t.kids.push(...nodes); t.open = true; } else { const g = parentOf.get(t), i = g.kids.indexOf(t); g.kids.splice(where === 'above' ? i + 1 : i, 0, ...nodes); }
  reflow(); commit();
}
function treeAct(id, act) {
  const n = byId.get(id); if (!n) return;
  if (act === 'delete') { if (isLocked(n)) return say('That one is locked. Unlock it first.'); detach(n); reflow(); commit(); return; }
  if (act === 'fold') { n.open = n.open === false; panel.render(); saved = snap(); store(); return; }
  n[act] = !n[act]; reflow(); commit();
}
function renameNode(id, name) { const n = byId.get(id); if (n) { if (name) n.name = name; reflow(); commit(); } }
function adoptDesign(o) {                            // from a file, a snapshot or the autosave folder; throws if it is not a design
  const kids = unpack(o.tree || o.strokes);
  for (const s of kids.flatMap(n => leaves(n))) s.nodes.forEach(n => setNode(n, surf.closest(n.p, n.n)));
  if (Number.isFinite(o.hand)) ui.hand = clamp(Math.round(o.hand), 140, 240);
  root.kids = kids; picked.clear(); home = null; pen = null; if (Array.isArray(o.pad)) pad?.set(o.pad); reflow(); commit();
}

// ---------- layout
function layout() {
  const W = stage.clientWidth, H = stage.clientHeight, g = 10; if (!W || !H) return;
  dpr = Math.min(devicePixelRatio || 1, 2); stacked = W < 720 && H > W * .7;
  const s = $('split'); s.style.cssText = '';
  if (stacked) { const a = Math.round((H - g) * ui.split); L = { x: 0, y: 0, w: W, h: a }; R = { x: 0, y: a + g, w: W, h: H - a - g }; Object.assign(s.style, { left: 0, right: 0, top: a + 'px', height: g + 'px', cursor: 'row-resize' }); }
  else { const a = Math.round((W - g) * ui.split); L = { x: 0, y: 0, w: a, h: H }; R = { x: a + g, y: 0, w: W - a - g, h: H }; Object.assign(s.style, { top: 0, bottom: 0, left: a + 'px', width: g + 'px', cursor: 'col-resize' }); }
  s.className = stacked ? 'row' : 'col';
  const put = (e, st) => { e.style.cssText = ''; Object.assign(e.style, st); }, px = n => n + 'px';
  put($('hudL'), { left: px(L.x + 10), top: px(L.y + 10), maxWidth: px(L.w - 20) }); put($('refPanel'), { left: px(Math.max(L.x + 10, L.x + L.w - 290)), top: px(L.y + 10), maxHeight: px(Math.max(120, L.h - 76)) }); put($('cube'), { left: px(R.x + R.w - 104), top: px(R.y + 8) }); put($('zoneKey'), { left: px(L.x + 10), bottom: px(H - L.y - L.h + 10) }); put($('hudS'), { left: px(R.x + 10), bottom: px(H - R.y - R.h + 10), maxWidth: px(R.w - 20) });
  for (const c of [gl, over]) { const w = Math.round(W * dpr), h = Math.round(H * dpr); if (c === gl) { if (view) view.r.setSize(w, h, false); } else { c.width = w; c.height = h; } }
  if (view) { const k = Math.min(1, Math.sqrt(3.6e6 / (R.w * R.h * dpr * dpr))); view.resize(Math.max(2, Math.round(R.w * dpr * k)), Math.max(2, Math.round(R.h * dpr * k))); }
  wake();
}
const glRect = r => { const H = stage.clientHeight; return [Math.round(r.x * dpr), Math.round((H - r.y - r.h) * dpr), Math.round(r.w * dpr), Math.round(r.h * dpr)]; };

// ---------- cameras
const flatScale = () => Math.min(L.w / 46.5, (L.h - 20) / 31) * flat.z;            // css px per cm
function placeCam() {
  const o = orbit; cam.aspect = R.w / R.h; cam.fov = cam.aspect < .8 ? 26 * Math.min(1.7, .8 / cam.aspect) : 26;
  cam.quaternion.copy(o.q); cam.position.set(0, 0, o.dist).applyQuaternion(o.q).add(o.t); cam.updateProjectionMatrix(); cam.updateMatrixWorld();   // free camera: any orientation, no fixed up
}
function go(yaw, pitch) {
  const a = { q: orbit.q.clone(), dist: orbit.dist, t: orbit.t.clone() }, b = { q: facing(yaw, pitch), dist: 66, t: V3(2.6, 10.2, -.6) }, t0 = performance.now(), D = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 420;
  const f = () => { const k = clamp((performance.now() - t0) / D, 0, 1), e = k * k * (3 - 2 * k); orbit.q.slerpQuaternions(a.q, b.q, e); orbit.dist = a.dist + (b.dist - a.dist) * e; orbit.t.lerpVectors(a.t, b.t, e); wake(k < 1); if (k < 1) requestAnimationFrame(f); }; f();
}
const toFlat = q => { const s = flatScale(); return [L.x + L.w / 2 + (q.u - flat.x) * s, L.y + L.h / 2 - (q.v - flat.y) * s]; };
const _v = V3();
const toSolid = p => { _v.copy(p).project(cam); return [R.x + (_v.x + 1) / 2 * R.w, R.y + (1 - _v.y) / 2 * R.h]; };
const pane = (x, y) => (x >= R.x && x <= R.x + R.w && y >= R.y && y <= R.y + R.h) ? 'R' : (x >= L.x && x <= L.x + L.w && y >= L.y && y <= L.y + L.h) ? 'L' : null;
const rc = new THREE.Raycaster(), _m = new THREE.Vector2();
function pick(x, y, side) {
  if (side === 'L') { const s = flatScale(), u = (x - L.x - L.w / 2) / s + flat.x, v = -(y - L.y - L.h / 2) / s + flat.y; return surf.fromUv(u, v); }
  _m.set((x - R.x) / R.w * 2 - 1, 1 - (y - R.y) / R.h * 2); rc.setFromCamera(_m, cam); const q = surf.fromRay(rc.ray); return q && q.p.y > -3.4 ? q : null;
}
const pxPerCm = (side, p) => side === 'L' ? flatScale() : R.h / 2 * cam.projectionMatrix.elements[5] / Math.max(1, cam.position.distanceTo(p));
const seen = q => { _v.copy(cam.position).sub(q.p); const d = _v.length(); _v.divideScalar(d); if (_v.dot(q.n) < .03) return false; rc.ray.origin.copy(q.p).addScaledVector(q.n, .04); rc.ray.direction.copy(_v); return !surf.bvh.raycastFirst(rc.ray, THREE.DoubleSide); };

// ---------- drawing the frame
let raf = 0;
function wake(m) { dirty = true; if (m) moving = performance.now(); if (!raf) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0; if (!ready || !dirty) return; dirty = false; const t0 = performance.now(), busy = t0 - moving < 160;
  if (inkDirty) { const all = draft ? [...strokes, ...kit.drafts(draft)] : strokes; ink.sync([...all, ...guides]); ink.paint(all); inkDirty = false; }
  placeCam(); cube.set(cam.matrixWorld.elements); refs.place(); const s = flatScale(), m = new THREE.Matrix4().set(2 * s / L.w, 0, 0, -flat.x * 2 * s / L.w, 0, 2 * s / L.h, 0, -flat.y * 2 * s / L.h, 0, 0, 1, 0, 0, 0, 0, 1);
  view.r.setScissorTest(false); view.r.setRenderTarget(null); view.r.setClearColor(0x1d1a1d, 1); view.r.clear();
  view.draw2d(m, glRect(L), 0xe6dfd6); view.draw3d(cam, glRect(R), busy ? fast : 1); view.r.setScissorTest(false);
  overlay();
  if (busy) { const now = performance.now(); if (frame.last && now - frame.last < 400) { const d = now - frame.last; fast = clamp(fast * (d > 34 ? .92 : d < 20 ? 1.04 : 1), .45, 1); } frame.last = now; clearTimeout(frame.t); frame.t = setTimeout(() => wake(), 200); } else frame.last = 0;
}
function overlay() {
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, over.width, over.height); cx.lineJoin = cx.lineCap = 'round';
  const V = '#6d4df0';
  const clip = (r, f) => { cx.save(); cx.beginPath(); cx.rect(r.x, r.y, r.w, r.h); cx.clip(); f(); cx.restore(); };
  const curve = (P, side, cl) => { let on = false, last; cx.beginPath(); for (const q of cl ? [...P, P[0]] : P) { if (side === 'R' && _v.copy(cam.position).sub(q.p).dot(q.n) < 0) { on = false; continue; } if (side === 'L' && last && last.isl !== q.isl) on = false; const [x, y] = side === 'L' ? toFlat(q) : toSolid(q.p); on ? cx.lineTo(x, y) : cx.moveTo(x, y); on = true; last = q; } cx.lineWidth = 3.4; cx.strokeStyle = '#ffffffc0'; cx.stroke(); cx.lineWidth = 1.5; cx.strokeStyle = V; cx.stroke(); };
  for (const [side, r] of [['L', L], ['R', R]]) clip(r, () => {
    const at = q => side === 'L' ? toFlat(q) : toSolid(q.p);
    if (side === 'L') { cx.font = '600 14px Archivo,Arial,sans-serif'; cx.fillStyle = '#5a4b55'; cx.textAlign = 'center'; for (const [t, u] of [['Back of the hand', 9], ['Palm', 36.6]]) { const [x, y] = toFlat({ u, v: -.15 }); cx.fillText(t, x, y + 12); } }
    for (const s of [...strokes, ...guides]) if (sel.has(s.id)) {
      const P = ink.path(s); curve(P, side, s.closed);
      if (sel.size === 1 && tool === 'move') for (const n of s.nodes) dot(at, side, n, n.c);
    }
    if (pen) { for (const n of pen.nodes) dot(at, side, n, n.c); }
    kit.overlay(cx, side, at, q => pxPerCm(side, q.p)); detail.overlay(cx, side, at);
    const g = gizmo(side); if (g) { cx.beginPath(); cx.moveTo(...g.c); cx.lineTo(...g.h); cx.lineWidth = 1.5; cx.strokeStyle = V; cx.stroke(); for (const [p, rad] of [[g.c, 4], [g.h, 8]]) { cx.beginPath(); cx.arc(...p, rad, 0, 7); cx.fillStyle = rad > 5 ? V : '#fff'; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = rad > 5 ? '#fff' : V; cx.stroke(); } }
    if (hover) { // the same spot is marked on both sides
      const q = hover.q; if (side === 'R' && side !== hover.side && !seen(q)) return;
      const [x, y] = at(q), k = pxPerCm(side, q.p), rad = tool === 'push' || tool === 'erase' ? ui.brush * k : Math.max(2.5, style.width / 2 * k);
      cx.beginPath(); cx.arc(x, y, rad, 0, 7); cx.lineWidth = 3; cx.strokeStyle = '#ffffffb0'; cx.stroke(); cx.lineWidth = 1.3; cx.strokeStyle = V; cx.stroke();
    }
  });
  // direction handles of the point being edited, as in Illustrator
  { const s = sel.size === 1 && tool === 'move' && chosen()[0]; if (s && act && act.s === s && s.nodes[act.i]) for (const side of ['L', 'R']) { const n = s.nodes[act.i], q = n.q || (n.q = surf.closest(n.p, n.n)); if (side === 'R' && !seen(q)) continue; const o = side === 'L' ? toFlat(q) : toSolid(q.p);
    cx.save(); const P = side === 'L' ? L : R; cx.beginPath(); cx.rect(P.x, P.y, P.w, P.h); cx.clip();
    for (const e of handleEnds(s, act.i, side)) { cx.beginPath(); cx.moveTo(...o); cx.lineTo(...e.xy); cx.lineWidth = 1.5; cx.strokeStyle = V; cx.stroke(); cx.beginPath(); cx.arc(...e.xy, 4.5, 0, 7); cx.fillStyle = V; cx.fill(); cx.lineWidth = 1.5; cx.strokeStyle = '#fff'; cx.stroke(); }
    cx.restore(); } }
  function dot(at, side, n, corner) { const q = n.q || (n.q = surf.closest(n.p, n.n)); if (side === 'R' && !seen(q)) return; const [x, y] = at(q); cx.beginPath(); corner ? cx.rect(x - 5, y - 5, 10, 10) : cx.arc(x, y, 5.2, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = V; cx.stroke(); }
}

// ---------- selection helpers
const chosen = () => [...strokes, ...guides].filter(s => sel.has(s.id));
function centre() { const c = V3(), n = V3(); let k = 0; for (const s of chosen()) for (const q of ink.path(s)) { c.add(q.p); n.add(q.n); k++; } return k ? surf.closest(c.multiplyScalar(1 / k), n.normalize()) : null; }
let gz = null;
function gizmo(side) {
  if (tool !== 'move' || !sel.size) return null; const key = [...sel].join() + inkVersion; if (!gz || gz.key !== key) gz = { key, q: centre() }; const q = gz.q; if (!q || (side === 'R' && !seen(q))) return null;
  const c = side === 'L' ? toFlat(q) : toSolid(q.p); let r = 0; for (const s of chosen()) for (const p of ink.path(s)) { if (side === 'L' && p.isl !== q.isl) continue; const a = side === 'L' ? toFlat(p) : toSolid(p.p); r = Math.max(r, Math.hypot(a[0] - c[0], a[1] - c[1])); }
  r = clamp(r + 26, 44, 260); const a = drag && drag.kind === 'spin' ? drag.now : -.7; return { c, h: [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r], q };
}
let inkVersion = 0;
const touch = list => { for (const s of list) { s.nodes.forEach(n => delete n.q); ink.build(s); } inkVersion++; inkDirty = true; wake(true); };
function hit(q, side) { // topmost line near a skin point
  const tol = 9 / pxPerCm(side, q.p); let best = null, bd = 1e9;
  for (let i = strokes.length - 1; i >= 0; i--) { if (frozen.has(strokes[i].id)) continue; const P = ink.path(strokes[i]); for (const a of P) { const d = a.p.distanceTo(q.p) - a.r; if (d < tol + .05 && d < bd - .02) { bd = d; best = strokes[i]; } } if (best && bd < 0) return best; if (P.inside && P.inside(q)) return best || strokes[i]; }
  if (!best) for (const g of guides) if (!frozen.has(g.id)) for (const a of ink.path(g)) { const d = a.p.distanceTo(q.p); if (d < tol && d < bd) { bd = d; best = g; } }
  return best;
}
let act = null;                                      // the point whose handles are showing: { s, i }
const handleEnds = (s, i, side) => { const n = s.nodes[i], h = handles(s, i), out = []; for (const k of ['ho', 'hi']) if (h[k]) { const P = n.p.clone().add(h[k]); out.push({ k, v: h[k], xy: side === 'L' ? toFlat(surf.closest(P, n.n)) : toSolid(P) }); } return out; };
const hitHandle = (x, y, side, s) => act && act.s === s && s.nodes[act.i] ? handleEnds(s, act.i, side).find(e => Math.hypot(e.xy[0] - x, e.xy[1] - y) < 11) : null;
const hitNode = (x, y, side, nodes) => { let b = -1, d = 13; const at = nodes.map(n => { const q = n.q || (n.q = surf.closest(n.p, n.n)); return side === 'R' && !seen(q) ? null : side === 'L' ? toFlat(q) : toSolid(q.p); });
  for (let i = 1; i < at.length; i++) if (at[i] && at[i - 1]) d = Math.min(d, Math.max(5, Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]) * .4));      // small drawings keep room between their points to be held and moved
  nodes.forEach((n, i) => { if (!at[i]) return; const [a, c] = at[i], e = Math.hypot(a - x, c - y); if (e < d) { d = e; b = i; } }); return b; };
function setNode(n, q) { n.p.copy(q.p); n.n.copy(q.n); n.q = q; }

// Slide lines over the skin. On the flat side this is an exact shift; across panels or in 3D the design is
// carried along the surface and pressed back onto it.
// Moving, turning and resizing are done on the flat sheet whenever the whole selection lies on one panel (back of the
// hand or palm). The sheet is unwrapped at true size, so the drawing keeps its exact shape there and on the 3D hand.
// Returns 'done', 'off' when part of it would leave the skin (the caller then leaves it where it was), or 'no' when the
// selection spans both panels and has to be carried around the hand in 3D instead.
function carryFlat(items, c0, c1, turn, k) {
  if (c0.isl !== c1.isl) return 'no'; const cs = Math.cos(turn), sn = Math.sin(turn), to = [];
  for (const s of items) { const l = []; to.push(l); for (const n of s.from) {
    const q = n.q0 || (n.q0 = surf.closest(n.p, n.n)); if (q.isl !== c0.isl) return 'no';
    const x = (q.u - c0.u) * k, y = (q.v - c0.v) * k, t = surf.fromUv(c1.u + x * cs - y * sn, c1.v + x * sn + y * cs); if (!t || t.isl !== c0.isl) { say('It stops at the edge of the skin, so the shape stays intact. Make it smaller, or turn on "Wrap around finger sides" under Snap.'); return 'off'; } l.push(t);
  } }
  items.forEach((s, i) => s.s.nodes.forEach((n, j) => {
    const o = s.from[j], t = to[i][j]; setNode(n, t);
    if (o.ho || o.hi) { const Q = new THREE.Quaternion().setFromAxisAngle(t.n, turn).multiply(new THREE.Quaternion().setFromUnitVectors(o.n, t.n)); for (const h of ['ho', 'hi']) if (o[h]) n[h] = o[h].clone().applyQuaternion(Q).multiplyScalar(k); }
  }));
  return 'done';
}
// "Straight in 3D view" (optional, off by default). The ordinary way keeps a drawing rigid on the flat sheet, so on a
// curved part of the hand it wraps with the skin and can look bent from where you stand. With this on, a drawing moved,
// turned or resized in the 3D view is kept rigid in the picture you are looking at instead: every point is carried across
// the screen and dropped onto the skin under it, like a projected slide. The flat side then shows the compensated shape,
// which is what the stencil needs. Nothing is stored about it: it is ordinary geometry, so undo and files work as always.
// to(x, y) maps a point's place on screen (css px) at the start of the drag to where it should be now.
// Two points cannot follow curved skin, so long stretches get extra points first (on the line as it is, so nothing moves).
function addPoints(st, step = .45) {
  const P = ink.path(st), N = st.nodes, m = N.length, segs = st.closed && m > 2 ? m : m - 1; if (m < 2) return false; const out = []; let added = 0;
  for (let i = 0; i < m; i++) {
    out.push(N[i]); if (i >= segs) continue;
    const pts = P.filter(q => q.k === i && q.f > 0), end = N[(i + 1) % m]; let len = 0, prev = N[i].p; for (const q of pts) { len += q.p.distanceTo(prev); prev = q.p; } len += end.p.distanceTo(prev);
    const k = Math.min(24, Math.ceil(len / step)); if (k < 2 || !pts.length) continue;
    delete N[i].ho; delete end.hi; let last = -1;
    for (let j = 1; j < k; j++) { let b = 0; pts.forEach((q, x) => { if (Math.abs(q.f - j / k) < Math.abs(pts[b].f - j / k)) b = x; }); if (b <= last) continue; last = b; const q = pts[b]; out.push({ p: q.p.clone(), n: q.n.clone(), w: q.w ?? 1, c: false }); added++; }
  }
  if (!added) return false; st.nodes = out; ink.build(st); return true;
}
function carryView(items, to) {
  if (!items.dense) { for (const it of items) if (addPoints(it.s)) it.from = it.s.nodes.map(cloneNode); items.dense = true; }
  const land = [];
  for (const s of items) { const l = []; land.push(l); for (const o of s.from) { const a = o.sc || (o.sc = toSolid(o.p)), [x, y] = to(a[0], a[1]), q = pick(x, y, 'R'); if (!q) { say('It stops where the hand ends in this view. Turn the hand to carry it further round.'); return false; } l.push(q); } }
  items.forEach((s, i) => s.s.nodes.forEach((n, j) => { const o = s.from[j], q = land[i][j]; setNode(n, q); if (o.ho || o.hi) { const Q = new THREE.Quaternion().setFromUnitVectors(o.n, q.n); for (const h of ['ho', 'hi']) if (o[h]) n[h] = o[h].clone().applyQuaternion(Q); } }));
  return true;
}
// One click: lay the chosen drawings out again from their flat-sheet shape so that they look undistorted from the present view.
function straighten() {
  if (!chosen().length) { say('Choose a drawing first.'); return; } endPen(); for (const s of chosen()) addPoints(s); const items = grab();
  const c = centre(); if (!c || !seen(c)) { say('Turn the hand so the drawing faces you, then try again.'); return; }
  // The flat-sheet shape is the true shape. Find the turn, size and place that put it closest to where the drawing shows
  // on screen now (least squares), mirrored or not, then drop that undistorted picture back onto the skin.
  const Z = [], W = []; for (const s of items) for (const o of s.from) { const q = surf.closest(o.p, o.n); if (q.isl !== c.isl) { say('This works on a drawing that sits on one side of the flat sheet (back or palm).'); return; } Z.push([q.u, q.v]); W.push(toSolid(o.p)); }
  const m = Z.length, zm = [0, 0], wm = [0, 0]; for (let i = 0; i < m; i++) { zm[0] += Z[i][0] / m; zm[1] += Z[i][1] / m; wm[0] += W[i][0] / m; wm[1] += W[i][1] / m; }
  let best = null; for (const fl of [1, -1]) { let ar = 0, ai = 0, zz = 0; for (let i = 0; i < m; i++) { const x = Z[i][0] - zm[0], y = (Z[i][1] - zm[1]) * fl, u = W[i][0] - wm[0], v = W[i][1] - wm[1]; ar += x * u + y * v; ai += x * v - y * u; zz += x * x + y * y; } if (zz < 1e-9) { say('That is too small to straighten.'); return; } ar /= zz; ai /= zz;
    let err = 0; for (let i = 0; i < m; i++) { const x = Z[i][0] - zm[0], y = (Z[i][1] - zm[1]) * fl; err += Math.hypot(wm[0] + ar * x - ai * y - W[i][0], wm[1] + ai * x + ar * y - W[i][1]); } if (!best || err < best.err) best = { fl, ar, ai, err }; }
  const land = [];
  for (let i = 0, n = 0; i < items.length; i++) { const l = []; land.push(l); for (let j = 0; j < items[i].from.length; j++, n++) { const x = Z[n][0] - zm[0], y = (Z[n][1] - zm[1]) * best.fl, t = pick(wm[0] + best.ar * x - best.ai * y, wm[1] + best.ai * x + best.ar * y, 'R'); if (!t) { say('Part of it would fall off the hand in this view. Make it smaller or turn the hand.'); return; } l.push(t); } }
  items.forEach((s, i) => s.s.nodes.forEach((n, j) => { const o = s.from[j], q = land[i][j]; setNode(n, q); if (o.ho || o.hi) { const Q = new THREE.Quaternion().setFromUnitVectors(o.n, q.n); for (const h of ['ho', 'hi']) if (o[h]) n[h] = o[h].clone().applyQuaternion(Q); } }));
  touch(items.map(i => i.s)); commit(); say('Laid out straight for this view. The flat side shows the shape the stencil needs. Undo puts it back.', 4200);
}
function slide(items, a, b, side) {
  if (ui.decal && side === 'R') { const p = toSolid(a.p), q = toSolid(b.p); carryView(items, (x, y) => [x + q[0] - p[0], y + q[1] - p[1]]); return; }
  const w = ui.wrap ? kit.slide(items, a, b) : 'no'; if (w === 'done') return; const r = w === 'off' ? 'off' : carryFlat(items, a, b, 0, 1); if (r !== 'no') return;
  if (!ui.wrap && kit.slide(items, a, b) === 'done') return;                       // lies over a finger cut: carried exactly on the sheet, on both sides of it
  const Q = new THREE.Quaternion().setFromUnitVectors(a.n, b.n); carry(items, a.p, b.p, Q, 1);
}
function carry(items, c0, c1, Q, k) { for (const s of items) s.s.nodes.forEach((n, j) => { const o = s.from[j], p = o.p.clone().sub(c0).applyQuaternion(Q).multiplyScalar(k).add(c1), nn = o.n.clone().applyQuaternion(Q); setNode(n, surf.closest(p, nn)); for (const h of ['ho', 'hi']) if (o[h]) n[h] = o[h].clone().applyQuaternion(Q).multiplyScalar(k); }); }
const grab = () => [...chosen(), ...(kit?.hidden() || [])].map(s => ({ s, from: s.nodes.map(cloneNode), w: s.width }));

function eraseAt(q) {
  const r = ui.brush; let any = false;
  for (const s of strokes) {
    if (frozen.has(s.id)) continue;
    const P = ink.path(s), out = P.map(a => a.p.distanceTo(q.p) > r + a.r * .3 || a.n.dot(q.n) < 0);
    if (out.every(Boolean)) continue; any = true; ink.drop(s.id);
    let runs = [], cur = null; const pieces = []; P.forEach((a, i) => { if (out[i]) { if (!cur) runs.push(cur = []); cur.push(a); } else cur = null; });
    if (s.closed && out[0] && out[P.length - 1] && runs.length > 1) { runs[0] = runs.pop().concat(runs[0]); }
    for (const run of runs) if (run.length > 2 && run[0].p.distanceTo(run[run.length - 1].p) > .08) { const t = run.map(a => ({ p: a.p, n: a.n, w: Math.max(.05, a.r / (s.width / 2)) })); const N = fit(t, 0), solid = s.fill && N.length > 2; if (solid) N[0].c = N[N.length - 1].c = true; pieces.push(makeStroke(N, { ...s, taper: 0, closed: solid, fill: solid })); } // a cut through a filled shape leaves filled pieces
    const g = parentOf.get(s); g.kids.splice(g.kids.indexOf(s), 1, ...pieces);      // the pieces take its place and keep its name
  }
  if (any) reflow();
}
function pushAt(a, b, side) { // soft-edged nudge
  const r = ui.brush, Q = new THREE.Quaternion().setFromUnitVectors(a.n, b.n), D = b.p.clone().sub(a.p), ch = [];
  for (const s of strokes) { if (frozen.has(s.id)) continue; let m = false; for (const n of s.nodes) { const d = n.p.distanceTo(a.p); if (d < r && n.n.dot(a.n) > 0) { const k = Math.pow(1 - (d / r) ** 2, 2); setNode(n, surf.closest(n.p.clone().addScaledVector(D, k), n.n)); m = true; } } if (m) ch.push(s); }
  if (ch.length) touch(ch); return ch;
}
function densify(q) { // enough points under the push brush to bend smoothly
  const gap = Math.max(.35, ui.brush * .45); const ch = [];
  for (const s of strokes) { if (frozen.has(s.id)) continue; const P = ink.path(s); if (!P.some(a => a.p.distanceTo(q.p) < ui.brush * 1.15)) continue; const m = s.nodes.length, add = []; for (let i = 0; i < (s.closed ? m : m - 1); i++) { const seg = P.filter(a => a.k === i); if (!seg.length) continue; const len = (seg[seg.length - 1].s - seg[0].s) + .08; if (len < gap * 1.4 || !seg.some(a => a.p.distanceTo(q.p) < ui.brush * 1.15)) continue; const c = Math.round(len / gap); for (let j = 1; j < c; j++) { const a = seg[Math.min(seg.length - 1, Math.round(j / c * seg.length))]; add.push([i + j / c, { p: a.p.clone(), n: a.n.clone(), w: a.w }]); } } if (add.length) { s.nodes = [...s.nodes.map((n, i) => [i, n]), ...add].sort((x, y) => x[0] - y[0]).map(x => x[1]); ch.push(s); } }
  if (ch.length) touch(ch);
}

// ---------- pointer
const fingers = new Map(); let space = false, pinch = null, navKey = null, navUsed = false, midUp = 0;
const spot = e => { const b = over.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
const mark = (q, side) => { hover = q ? { q, side } : null; };
const _q = new THREE.Quaternion(), _x = V3(1, 0, 0), _y = V3(0, 1, 0), _z = V3(0, 0, 1);
function panBy(side, dx, dy, spin) {
  if (side === 'L') { const s = flatScale(); flat.x = clamp(flat.x - dx / s, -2, 47); flat.y = clamp(flat.y + dy / s, -2, 32); }
  else if (spin === 'roll') orbit.q.multiply(_q.setFromAxisAngle(_z, dx)).normalize();                 // dx is an angle here
  else if (spin) orbit.q.multiply(_q.setFromAxisAngle(_y, -dx * .0085)).multiply(_q.setFromAxisAngle(_x, -dy * .0085)).normalize();   // turns about the screen's own axes, so every direction is reachable
  else { const k = 1 / pxPerCm('R', orbit.t), e = cam.matrixWorld.elements; orbit.t.addScaledVector(V3(e[0], e[1], e[2]), -dx * k).addScaledVector(V3(e[4], e[5], e[6]), dy * k); orbit.t.clamp(V3(-5, -4, -4), V3(11, 23, 4)); }
  wake(true);
}
function zoomAt(side, x, y, k) {
  if (side === 'L') { const s = flatScale(), u = (x - L.x - L.w / 2) / s + flat.x, v = -(y - L.y - L.h / 2) / s + flat.y; flat.z = clamp(flat.z * k, .8, 24); const t = flatScale(); flat.x = clamp(u - (x - L.x - L.w / 2) / t, -2, 47); flat.y = clamp(v + (y - L.y - L.h / 2) / t, -2, 32); }
  else { const q = pick(x, y, 'R'), d = clamp(orbit.dist / k, 7, 95), f = 1 - d / orbit.dist; if (q && f > 0) orbit.t.lerp(q.p, f); orbit.dist = d; }
  wake(true);
}
// Pen: pressing harder makes the line wider, and laying the pen over (past about 35 degrees) widens it a little more.
// A pen with no pressure sensor reports 0.5, which gives the set width.
const trailW = e => { if (e.pointerType !== 'pen' || !ui.press) return 1; const tilt = Math.hypot(e.tiltX || 0, e.tiltY || 0); return clamp((.3 + 1.4 * (e.pressure || .5)) * (1 + clamp((tilt - 35) / 40, 0, 1) * .4), .25, 2); };
// Once a pen has been used, fingers never draw: a touch only moves the view, and a touch that lands while the pen is
// down or was near the screen a moment ago is a resting palm and is ignored altogether.
const penState = { seen: false, down: false, at: -1e9 }, palms = new Set();
const viewNow = () => ({ q: orbit.q.clone(), dist: orbit.dist, t: orbit.t.clone(), flat: { ...flat } }), viewBack = v => { orbit.q.copy(v.q); orbit.dist = v.dist; orbit.t.copy(v.t); Object.assign(flat, v.flat); };

over.addEventListener('contextmenu', e => e.preventDefault());
over.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });      // no browser auto-scroll on the middle button
const homeView = side => { if (side === 'L') { Object.assign(flat, { x: 22.5, y: 15, z: 1 }); wake(); } else go(0, .05); };
over.addEventListener('pointerup', e => { if (e.button !== 1) return; const [x, y] = spot(e), t = e.timeStamp; if (t - midUp < 400) { const s = pane(x, y); if (s) homeView(s); midUp = 0; } else midUp = t; });   // double middle click: zoom all
over.addEventListener('pointerdown', e => {
  if (!ready) return; over.setPointerCapture(e.pointerId); document.activeElement?.blur?.(); const [x, y] = spot(e), side = pane(x, y); if (!side) return;
  const isPen = e.pointerType === 'pen', isTouch = e.pointerType === 'touch';
  if (isPen) {                                       // the pen always wins: drop whatever a finger or palm was doing
    penState.seen = true; penState.down = true; penState.at = e.timeStamp; $('pressBox').hidden = false;
    if (pinch || (drag && drag.touch)) { if (drag?.view) viewBack(drag.view); else if (pinch?.view) viewBack(pinch.view); for (const id of fingers.keys()) palms.add(id); fingers.clear(); pinch = null; drag = null; }
  }
  if (isTouch && penState.seen && (penState.down || e.timeStamp - penState.at < 700 || (drag && !drag.touch))) { palms.add(e.pointerId); return; }
  if (isTouch) fingers.set(e.pointerId, [x, y]);
  if (isTouch && penState.seen && fingers.size === 1 && !drag) { drag = { kind: 'cam', side, spin: side === 'R', x, y, touch: true, view: viewNow() }; wake(); return; }
  if (e.pointerType === 'touch' && fingers.size === 2) { const view = drag?.view || viewNow(); if (drag?.touch) drag = null; cancel(); const [a, b] = [...fingers.values()]; pinch = { side, d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, view }; return; }
  if (drag) return;
  if (side === 'L' && !isTouch && !navKey && !space && !(isPen && (e.button === 5 || e.buttons & 32)) && refs.grab(e, x, y)) return;      // reference photos being adjusted take the press; they are never part of the design
  const q = pick(x, y, side), add = e.ctrlKey || e.metaKey;
  if (isPen && (e.button === 5 || e.buttons & 32)) { if (q) { drag = { kind: 'erase', side }; eraseAt(q); } return; }      // the eraser end of the pen rubs out, whatever tool is on
  // Navigation as in Autodesk Inventor: middle drag pans, Shift + middle orbits, Ctrl + middle zooms; hold F2 / F3 / F4
  // and drag with the left button to pan / zoom / orbit. Also: Shift + left drag or right drag orbits freely,
  // Alt + left drag rolls the view about the line of sight, Space + drag pans.
  { const mid = e.button === 1, held = e.button === 0 && (navKey || (space ? 'pan' : e.shiftKey ? 'spin' : e.altKey && tool !== 'pen' && !(tool === 'move' && sel.size === 1 && hitHandle(x, y, side, chosen()[0])) ? 'roll' : null));
    const mode = mid ? (e.shiftKey ? 'spin' : e.ctrlKey ? 'zoom' : 'pan') : e.button === 2 ? (e.shiftKey ? 'pan' : 'spin') : held;
    if (mode) { if (navKey) navUsed = true; drag = { kind: 'cam', side, spin: side === 'R' && (mode === 'roll' ? 'roll' : mode === 'spin'), zoom: mode === 'zoom', x, y, x0: x, y0: y }; over.style.cursor = mode === 'zoom' ? 'ns-resize' : mode === 'spin' && side === 'R' ? 'grabbing' : 'move'; return; } }
  if (tool === 'move') {
    const g = sel.size && gizmo(side); if (g && Math.hypot(x - g.h[0], y - g.h[1]) < 16) { drag = { kind: 'spin', side, g, items: grab(), a0: Math.atan2(y - g.c[1], x - g.c[0]), r0: Math.hypot(x - g.c[0], y - g.c[1]), now: -.7 }; return; }
    if (sel.size === 1) {
      const s = chosen()[0], h = hitHandle(x, y, side, s);
      if (h) { const n = s.nodes[act.i], all = handles(s, act.i), other = h.k === 'ho' ? 'hi' : 'ho'; drag = { kind: 'handle', side, s, n, k: h.k, other, len: all[other] ? all[other].length() : 0 }; return; }
      const i = hitNode(x, y, side, s.nodes); if (i >= 0) { act = { s, i }; drag = { kind: 'node', side, s, i }; wake(); return; }
    }
    const s = q && hit(q, side);
    if (s) {                                         // a click picks the whole outer group; click again to go inside it
      const was = sel.has(s.id);
      if (!was || add) { let n = s; while (parentOf.get(n) !== root) n = parentOf.get(n); pickNodes([n.id], { add }); }
      drag = { kind: 'slide', side, a: q, items: grab(), deeper: was && !add ? s : null, x0: x, y0: y }; wake(); return;
    }
    if (add || ui.box) { if (!add && picked.size) pickNodes([]); kit.pressBox(x, y, side); return; }
    if (!add && picked.size) pickNodes([]);
  }
  if (!q) { drag = { kind: 'cam', side, spin: side === 'R', x, y }; wake(); return; }
  if (tool === 'move') { drag = { kind: 'cam', side, spin: side === 'R', x, y }; wake(); return; }
  if (kit.down(e, x, y, side, q)) { wake(); return; }
  if (tool === 'draw') { if (picked.size) { picked.clear(); reflow(); } draft = makeStroke([{ p: q.p, n: q.n, w: trailW(e) }], { ...style, closed: false, fill: false }); drag = { kind: 'draw', side, trail: [{ p: q.p, n: q.n, w: trailW(e) }], x, y }; inkDirty = true; wake(true); }
  else if (tool === 'pen') {
    if (!pen) { picked.clear(); pen = makeStroke([], { ...style, closed: false, fill: false, sheet: true }); (home || root).kids.push(pen); reflow(); }
    const i = hitNode(x, y, side, pen.nodes);
    if (i === 0 && pen.nodes.length > 2) { pen.closed = true; pen.fill = style.fill; touch([pen]); endPen(); return; }
    if (i === pen.nodes.length - 1 && i >= 0) { endPen(); return; }
    const z = kit.snap(q, side, { from: pen.nodes.length ? pen.nodes[pen.nodes.length - 1].q || surf.closest(pen.nodes[pen.nodes.length - 1].p, pen.nodes[pen.nodes.length - 1].n) : null, skip: new Set([pen.id]) });
    pen.nodes.push({ p: z.p.clone(), n: z.n.clone(), w: 1, c: e.altKey }); drag = { kind: 'pull', side, s: pen, i: pen.nodes.length - 1, pen: true, x0: x, y0: y }; touch([pen]);
  }
  else if (tool === 'erase') { drag = { kind: 'erase', side }; eraseAt(q); }
  else if (tool === 'push') { drag = { kind: 'push', side, q }; densify(q); }
});
over.addEventListener('pointermove', e => {
  if (!ready || palms.has(e.pointerId)) return; const [x, y] = spot(e); if (e.pointerType === 'pen') penState.at = e.timeStamp;
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [x, y]);
  if (pinch) { if (fingers.size < 2) return; const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; panBy(pinch.side, mx - pinch.x, my - pinch.y, true); zoomAt(pinch.side, mx, my, d / pinch.d); Object.assign(pinch, { d, x: mx, y: my }); return; }
  if (!drag) { const s = pane(x, y); let h = s && pick(x, y, s); if (h && ['line', 'shape', 'measure', 'pen'].includes(tool)) h = kit.snap(h, s); else kit.clear(); mark(h, s); over.style.cursor = !hover ? 'grab' : tool === 'move' ? 'default' : 'crosshair'; wake(); return; }
  const d = drag, within = pane(x, y) === d.side; if (d.x0 !== undefined && Math.hypot(x - d.x0, y - d.y0) > (e.pointerType === 'mouse' ? 3 : 7)) d.moved = true;   // a pen tip slips a little on glass
  if (d.kind === 'cam') { if (d.zoom) zoomAt(d.side, d.x0, d.y0, Math.exp((d.y - y) * .008)); else if (d.spin === 'roll') { const cx = R.x + R.w / 2, cy = R.y + R.h / 2; let a = Math.atan2(y - cy, x - cx) - Math.atan2(d.y - cy, d.x - cx); a = Math.atan2(Math.sin(a), Math.cos(a)); panBy('R', a, 0, 'roll'); } else panBy(d.side, x - d.x, y - d.y, d.spin); d.x = x; d.y = y; hover = null; return; }
  if (d.kind === 'spin') { const c = d.g.c, a = Math.atan2(y - c[1], x - c[0]), r = Math.hypot(x - c[0], y - c[1]); d.now = a; let k = clamp(r / d.r0, .08, 8); if (Math.abs(k - 1) < .04) k = 1; let t = a - d.a0; if (e.shiftKey) t = Math.round(t / (Math.PI / 12)) * Math.PI / 12; if (ui.decal && d.side === 'R') { const cs = Math.cos(t) * k, sn = Math.sin(t) * k; carryView(d.items, (px, py) => [c[0] + (px - c[0]) * cs - (py - c[1]) * sn, c[1] + (px - c[0]) * sn + (py - c[1]) * cs]); } else if (!(ui.wrap && kit.turn(d.items, d.g.q, -t, k) !== 'no') && carryFlat(d.items, d.g.q, d.g.q, -t, k) === 'no' && kit.turn(d.items, d.g.q, -t, k) !== 'done') { const Q = new THREE.Quaternion().setFromAxisAngle(d.g.q.n, -t); carry(d.items, d.g.q.p, d.g.q.p, Q, k); } touch(d.items.map(i => i.s)); return; }
  if (d.kind === 'kit') { const q = within ? pick(x, y, d.side) : null; if (q) mark(q, d.side); kit.move(e, x, y, q); return; }
  const list = d.kind === 'draw' && e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of list.length ? list : [e]) {
    const [px, py] = spot(ev), q = within ? pick(px, py, d.side) : null; if (!q) continue; mark(q, d.side);
    if (d.kind === 'draw') { const l = d.trail[d.trail.length - 1], j = l.p.distanceTo(q.p); if (j < .025) continue; if (j > 3.2 && Math.hypot(px - d.x, py - d.y) < 60) continue; d.x = px; d.y = py; d.trail.push({ p: q.p, n: q.n, w: trailW(ev) }); }
    else if (d.kind === 'node') { setNode(d.s.nodes[d.i], kit.snap(q, d.side, { from: d.s.nodes.length === 2 ? d.o || (d.o = surf.closest(d.s.nodes[1 - d.i].p, d.s.nodes[1 - d.i].n)) : null, skip: new Set([d.s.id]), force: e.shiftKey && d.s.nodes.length === 2 })); touch([d.s]); }
    else if (d.kind === 'pull') { if (d.moved) { kit.pull(d.s.nodes[d.i], q, e.altKey); touch([d.s]); } }
    else if (d.kind === 'handle') {                    // the opposite handle follows to keep the curve smooth, unless Alt breaks them apart or the point is a corner
      const n = d.n, v = q.p.clone().sub(n.p); if (v.length() < .01) return; n[d.k] = v; if (e.altKey) n.split = true;
      if (!n.split && !n.c && d.len) n[d.other] = v.clone().normalize().multiplyScalar(-d.len);
      touch([d.s]);
    }
    else if (d.kind === 'slide') { if (d.moved) { slide(d.items, d.a, ui.decal && d.side === 'R' ? q : kit.holdSnap(d.items, d.a, q, d.side), d.side); touch(d.items.map(i => i.s)); } }
    else if (d.kind === 'erase') eraseAt(q);
    else if (d.kind === 'push') { if (q.p.distanceTo(d.q.p) < 3) pushAt(d.q, q, d.side); d.q = q; }
  }
  if (d.kind === 'draw' && d.trail.length > 1) { draft.nodes = fit(d.trail, ui.smooth); ink.build(draft); inkDirty = true; }
  wake(true);
});
function finish(e) {
  if (e.pointerType === 'pen') { penState.down = false; penState.at = e.timeStamp; }
  if (palms.delete(e.pointerId)) return;
  fingers.delete(e.pointerId); if (pinch) { if (!fingers.size) pinch = null; return; } if (!drag) return; const d = drag; drag = null; if (d.kind === 'kit') { kit.up(e.type === 'pointercancel'); return; }
  if (d.kind === 'draw') { const s = draft; draft = null; s.nodes = fit(d.trail, ui.smooth); const P = ink.build(s), a = d.trail[0].p, b = d.trail[d.trail.length - 1].p;
    if (P.len > 1.5 && a.distanceTo(b) < Math.max(.3, 12 / pxPerCm(d.side, a))) { s.nodes.pop(); s.closed = true; s.fill = style.fill; ink.build(s); } else if (style.closed && s.nodes.length > 2) { s.closed = true; s.fill = style.fill; ink.build(s); }
    (home || root).kids.push(s); reflow(); kit.twins([s]); }
  if (d.kind === 'slide' && d.deeper && !d.moved) drill(d.deeper);
  kit.clear(); if (['node', 'handle'].includes(d.kind)) kit.settle([d.s]); else if (d.items) kit.settle(d.items.map(i => i.s));
  if (d.kind !== 'cam' && !(d.pen)) commit();
  buttons();
  wake();
}
over.addEventListener('pointerup', finish); over.addEventListener('pointercancel', finish);
over.addEventListener('pointerleave', () => { if (!drag) { hover = null; wake(); } });
function cancel() { if (drag && drag.kind === 'kit') { kit.up(true); inkDirty = true; } else if (drag && drag.kind === 'draw') { ink.drop(draft.id); draft = null; inkDirty = true; } else if (drag && drag.kind !== 'cam') commit(); drag = null; }
over.addEventListener('wheel', e => { e.preventDefault(); if (!ready) return; const [x, y] = spot(e), s = pane(x, y); if (s) zoomAt(s, x, y, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016))); }, { passive: false });
over.addEventListener('dblclick', e => {
  if (tool !== 'move' || !ready || performance.now() - drilled < 500) return; const [x, y] = spot(e), side = pane(x, y); if (sel.size !== 1) return; const s = chosen()[0];
  if (hitHandle(x, y, side, s)) { const n = s.nodes[act.i]; delete n.ho; delete n.hi; delete n.split; touch([s]); commit(); return; }   // back to an automatic curve
  const i = hitNode(x, y, side, s.nodes);
  if (i >= 0) { if (s.nodes.length > 2) { s.nodes.splice(i, 1); act = null; touch([s]); commit(); } return; }
  const q = pick(x, y, side); if (!q) return; let b = null, bd = 1e9; for (const a of ink.path(s)) { const d = a.p.distanceTo(q.p); if (d < bd) { bd = d; b = a; } } if (b && bd < .4 + s.width) { s.nodes.splice(b.k + 1, 0, { p: b.p.clone(), n: b.n.clone(), w: b.w }); touch([s]); commit(); }
});
function endPen() { if (!pen) return; const s = pen; pen = null; if (s.nodes.length === 1) s.taper = 0; if (!s.nodes.length) detach(s); else touch([s]); reflow(); if (s.nodes.length) kit.twins([s]); commit(); }

// ---------- controls
const HINTS = {
  move: 'Drag a line to move it. Drag its points to reshape; click a point for its curve handles (Alt-drag moves one side only, double-click a handle resets). Double-click adds or removes a point. The violet handle turns and resizes.',
  draw: 'Draw on either side. Shift-drag turns the hand any way, Alt-drag rolls it, middle-drag pans, scroll zooms. Join the ends to close a shape.',
  pen: 'Click to place points, or press and drag to pull out a curve. Alt-click for a sharp corner. Click the first point to close, the last one or Enter to finish.',
  line: 'Drag from one end to the other. Hold Shift while dragging for 15° steps. Exact length and angle are in the side panel under Move.',
  shape: 'Click to place at the size shown, or drag out from the middle. On a finger, shapes line up with it.',
  measure: 'Drag between two places to measure along the skin. Nothing is added to the design.',
  push: 'Drag to bend every line under the brush.', erase: 'Rub over a line to cut it. The pieces stay editable.'
};
function setTool(t) { if (tool === 'pen' && t !== 'pen') endPen(); tool = t; if (t !== 'move' && picked.size) { picked.clear(); reflow(); } document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t)); kit?.clear(); $('hint').textContent = HINTS[t]; const br = t === 'push' || t === 'erase'; $('setBrush').hidden = !br; $('setSmooth').hidden = t !== 'draw'; buttons(); wake(); }
function buttons() {
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length; $('selActs').hidden = !picked.size; const s = chosen().find(z => !z.guide) || style, k = mm();
  $('grp').disabled = $('treeDel').disabled = !picked.size; $('ungrp').disabled = !tops().some(n => n.kids); $('press').checked = !!ui.press; $('decal').checked = !!ui.decal; $('straight').disabled = !picked.size; $('zones').checked = !!ui.zones; $('zoneKey').hidden = !ui.zones; $('treeBtn').setAttribute('aria-pressed', !!ui.tree); $('tree').hidden = !ui.tree; $('padBtn').setAttribute('aria-pressed', !!ui.pad); $('pad').hidden = !ui.pad; if (document.activeElement !== $('hand')) $('hand').value = ui.hand;
  $('width').value = s.width * 10; $('oWidth').textContent = (s.width * k).toFixed(1) + ' mm'; $('taper').value = s.taper; $('oTaper').textContent = Math.round(s.taper * 100) + '%'; $('gap').value = s.gap * 10; $('oGap').textContent = s.gap ? (s.gap * k).toFixed(1) + ' mm' : 'Off';
  $('smooth').value = ui.smooth; $('oSmooth').textContent = Math.round(ui.smooth * 100) + '%'; $('brush').value = ui.brush * 10; $('oBrush').textContent = Math.round(ui.brush * 2 * k) + ' mm';
  kit?.refresh(); $('closed').setAttribute('aria-pressed', s.closed); $('fill').setAttribute('aria-pressed', s.fill); document.querySelectorAll('#inks button').forEach(b => b.setAttribute('aria-pressed', b.dataset.ink === s.ink)); document.querySelectorAll('[data-look]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.look === ui.look)); $('paper').setAttribute('aria-pressed', !!ui.paper); $('tone').value = ui.tone; $('light').value = ui.light;
}
function change(k, v, done) { const c = chosen().filter(s => !s.guide); if (c.length) { c.forEach(s => { s[k] = v; if (k === 'fill' && v) s.closed = true; if (k === 'closed' && !v) s.fill = false; }); touch(c); kit.restyle(k, v, done); if (done) commit(); } else if (!chosen().length) { style[k] = v; if (k === 'fill' && v) style.closed = true; if (k === 'closed' && !v) style.fill = false; store(); } buttons(); wake(); }
for (const [id, f] of [['width', .1], ['taper', 1], ['gap', .1]]) { $(id).addEventListener('input', e => change(id, +e.target.value * f)); $(id).addEventListener('change', e => { change(id, +e.target.value * f, true); store(); }); }
$('smooth').oninput = e => { ui.smooth = +e.target.value; buttons(); }; $('brush').oninput = e => { ui.brush = e.target.value / 10; buttons(); };
$('tone').oninput = e => { ui.tone = +e.target.value; looks(); }; $('light').oninput = e => { ui.light = +e.target.value; looks(); };
for (const i of ['smooth', 'brush', 'tone', 'light']) $(i).addEventListener('change', store);
function looks() { view.shared.tone.value = ui.tone; view.light = ui.light; view.shared.look.value = ui.look; view.shared.zones.value = ui.zones; view.mFlat.uniforms.paper.value = ui.paper; buttons(); wake(true); }
$('inks').innerHTML = [['black', '#101012', 'Black'], ['grey', '#7c7a7d', 'Grey wash'], ['red', '#b3221d', 'Red'], ['blue', '#264a9c', 'Blue']].map(([k, c, n]) => `<button data-ink="${k}" title="${n}" aria-label="${n} ink"><i style="background:${c}"></i></button>`).join('');
$('inks').onclick = e => { const b = e.target.closest('button'); if (b) change('ink', b.dataset.ink, true); };
$('tools').onclick = e => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };
$('look').onclick = e => { const b = e.target.closest('button'); if (b) { ui.look = +b.dataset.look; looks(); store(); } };
$('press').onchange = e => { ui.press = +e.target.checked; store(); };
$('zones').onchange = e => { ui.zones = +e.target.checked; looks(); store(); };
$('treeBtn').onclick = () => { ui.tree = ui.tree ? 0 : 1; buttons(); store(); };
$('hand').onchange = e => { ui.hand = clamp(Math.round(+e.target.value) || 190, 140, 240); e.target.value = ui.hand; stamp = Date.now(); buttons(); store(); toDisk(); };
$('grp').onclick = group; $('ungrp').onclick = ungroup; $('newGrp').onclick = newGroup;
$('closed').onclick = () => change('closed', !(chosen()[0] || style).closed, true); $('fill').onclick = () => change('fill', !(chosen()[0] || style).fill, true);
$('paper').onclick = () => { ui.paper = ui.paper ? 0 : 1; looks(); store(); }; $('fit2').onclick = () => { Object.assign(flat, { x: 22.5, y: 15, z: 1 }); wake(); };
$('undo').onclick = () => { endPen(); step(undo, redo); }; $('redo').onclick = () => step(redo, undo);
const remove = () => { const nodes = tops().filter(n => !isLocked(n)); if (!nodes.length) return; nodes.forEach(detach); picked.clear(); reflow(); commit(); };
$('del').onclick = remove; $('treeDel').onclick = remove;
$('dup').onclick = () => {
  const nodes = tops(); if (!nodes.length) return;
  const copies = nodes.map(n => { const c = cloneTree(n), g = parentOf.get(n); c.name = /^(Group|Shape|Dot|Line) \d+$/.test(n.name) ? undefined : n.name + ' copy'; g.kids.splice(g.kids.indexOf(n) + 1, 0, c); return c; });
  picked = new Set(copies.map(c => c.id)); reflow(); ink.sync(strokes); const q = centre(), t = q && (surf.fromUv(q.u + .6, q.v - .6) || q); if (t) slide(grab(), q, t, 'L'); touch(chosen()); commit();
};
function order(d) {                                  // one step forward or back among its neighbours
  const nodes = tops(); for (const n of d > 0 ? [...nodes].reverse() : nodes) { const g = parentOf.get(n), i = g.kids.indexOf(n), j = i + d; if (j < 0 || j >= g.kids.length || picked.has(g.kids[j].id)) continue; g.kids.splice(i, 1); g.kids.splice(j, 0, n); }
  reflow(); commit();
}
$('up').onclick = () => order(1); $('down').onclick = () => order(-1);
$('mirror').onclick = () => {                        // flip left to right, across the line that runs along the fingers
  const c = chosen(); if (!c.length) return; ink.sync(strokes); const q = centre(); if (!q) return;
  const m = V3().crossVectors(q.n, V3(0, 1, 0)); if (m.lengthSq() < 1e-4) m.set(1, 0, 0); m.normalize();
  for (const s of c) for (const n of s.nodes) { setNode(n, surf.closest(n.p.clone().addScaledVector(m, -2 * n.p.clone().sub(q.p).dot(m)), n.n.clone().addScaledVector(m, -2 * n.n.dot(m)).normalize())); for (const h of ['ho', 'hi']) if (n[h]) n[h].addScaledVector(m, -2 * n[h].dot(m)); }
  touch(c); commit();
};
$('clear').onclick = () => { endPen(); if (!root.kids.length) return; root.kids = []; picked.clear(); home = null; reflow(); commit(); say('Cleared. Undo brings it back.'); };

// ---------- files
const design = () => JSON.stringify({ app: 'left-hand-tattoo', v: 2, t: stamp, hand: ui.hand, tree: pack(root.kids), pad: pad?.get() || [] });
let diskT = 0; function toDisk() { clearTimeout(diskT); diskT = setTimeout(() => disk?.save(design()), 250); }
let dl = null; try { window.claude?.use?.('downloads').then(d => { dl = d; }).catch(() => {}); } catch { /* opened outside claude.ai */ }
async function save(filename, data) {
  try { if (dl) return await dl.save({ filename, data }); const a = document.createElement('a'); a.href = URL.createObjectURL(data); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3); }
  catch { say('The file was not saved.'); }
}
$('save').onclick = () => { endPen(); save('hand-tattoo.json', new Blob([design()], { type: 'application/json' })); };
$('png').onclick = async () => { endPen(); ink.paint(strokes); const b = await inkPng(); save('hand-tattoo-sheet.png', b); inkDirty = true; wake(); };
$('print').onclick = async () => { endPen(); if (!strokes.length) return say('Nothing to print yet.'); ink.sync(strokes); ink.paint(strokes); const b = await inkPng(true); save('hand-tattoo-stencil-true-size.png', b); inkDirty = true; wake(); say('Print it at 100% scale (no "fit to page"), then check the 50 mm bar with a ruler.', 6000); };
// Black line art on white with the hand outline. Whole sheet at 200 px per inch, or with `real` only the part
// that has ink, at exactly 254 px per inch of the person's own hand, with a ruler bar to check the print against.
async function inkPng(real) {
  let box = [0, 0, surf.cm[0], surf.cm[1]], ppc = 200 / 2.54;
  if (real) {
    box = [1e9, 1e9, -1e9, -1e9]; for (const s of strokes) for (const a of ink.path(s)) { const u = [a.u, a.v], r = (a.r || 0) + 1; if (!Number.isFinite(a.u)) continue; box[0] = Math.min(box[0], u[0] - r); box[1] = Math.min(box[1], u[1] - r); box[2] = Math.max(box[2], u[0] + r); box[3] = Math.max(box[3], u[1] + r); }
    box = [Math.max(0, box[0]), Math.max(0, box[1]), Math.min(surf.cm[0], box[2]), Math.min(surf.cm[1], box[3])]; ppc = 10 * mm();     // 100 px per real cm
  }
  const bw = box[2] - box[0], bh = box[3] - box[1], W = Math.round(bw * ppc), H = Math.round(bh * ppc), rt = new THREE.WebGLRenderTarget(W, H), px = new Uint8Array(W * H * 4);
  const m = new THREE.Matrix4().set(2 / bw, 0, 0, -1 - 2 * box[0] / bw, 0, 2 / bh, 0, -1 - 2 * box[1] / bh, 0, 0, 1, 0, 0, 0, 0, 1);
  const r = view.r, f = view.mFlat.uniforms, p = f.paper.value, l = view.shared.look.value, z = view.shared.zones.value; f.paper.value = 1; view.shared.look.value = 3; view.shared.zones.value = 0; f.vp.value.copy(m); r.setRenderTarget(rt); r.setClearColor(0xffffff, 1); r.clear(); r.render(view.sFlat, view.cam); r.render(view.sEdge, view.cam); r.readRenderTargetPixels(rt, 0, 0, W, H, px); r.setRenderTarget(null); rt.dispose(); f.paper.value = p; view.shared.look.value = l; view.shared.zones.value = z;
  const foot = real ? 90 : 0, c = document.createElement('canvas'); c.width = W; c.height = H + foot; const k = c.getContext('2d'), im = k.createImageData(W, H); for (let y = 0; y < H; y++) im.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); k.fillStyle = '#fff'; k.fillRect(0, 0, W, H + foot); k.putImageData(im, 0, 0);
  if (real) {                                         // 50 mm is 500 px
    k.fillStyle = '#000'; k.fillRect(20, H + 30, 500, 4); for (let i = 0; i <= 5; i++) k.fillRect(20 + i * 100 - (i === 5 ? 3 : 0), H + 16, 3, 32);
    k.font = '600 22px Archivo, Arial, sans-serif'; k.textBaseline = 'middle'; const t = `50 mm. Print at 100%. Hand length ${ui.hand} mm.`; if (W > 560 + k.measureText(t).width) k.fillText(t, 540, H + 33); else { k.font = '600 18px Archivo, Arial, sans-serif'; k.fillText('50 mm at 100%', 20, H + 70); }
  }
  const blob = await new Promise(o => c.toBlob(o, 'image/png')); return real ? withDpi(blob, 10000) : blob;
}
async function withDpi(blob, perMetre) {              // adds the PNG "pHYs" record so print programs know the true size
  const b = new Uint8Array(await blob.arrayBuffer()), d = new Uint8Array(21), v = new DataView(d.buffer); v.setUint32(0, 9); d.set([112, 72, 89, 115], 4); v.setUint32(8, perMetre); v.setUint32(12, perMetre); d[16] = 1;
  let c = ~0; for (let i = 4; i < 17; i++) { c ^= d[i]; for (let j = 0; j < 8; j++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } v.setUint32(17, ~c >>> 0);
  return new Blob([b.subarray(0, 33), d, b.subarray(33)], { type: 'image/png' });
}
$('open').onclick = () => $('file').click();
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { endPen(); const t = await f.text(); if (/\.svg$/i.test(f.name) || f.type === 'image/svg+xml') return addSvg(t); adoptDesign(JSON.parse(t)); say('Design opened. Undo brings back what you had.'); } catch { say('That file is not a design saved from here.'); } };

// ---------- SVG artwork from the clipboard or a file becomes ordinary lines in a new group
function addSvg(text) {
  let shapes; try { shapes = readSvg(text); } catch (err) { console.warn('SVG import:', err); say('No SVG artwork found there. Copy the SVG code (or the .svg file), not a picture of it.', 6000); return false; }
  return place(shapes, 'Pasted SVG', 'That SVG has no outlines that fit on the hand.');
}
// outlines in flat pixel units (y down) become ordinary lines on the skin, in a new selected group
function place(shapes, name, none) {
  endPen(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const s of shapes) for (const [x, y] of s.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  // lands where the pointer is on the flat side, otherwise in the middle of the back of the hand: at its real size when
  // the file gives one (and it is a sensible size for a hand), otherwise about 6 cm across
  const big = Math.max(x1 - x0, y1 - y0, 1e-6), realMm = shapes.mm ? big * shapes.mm : 0, real = realMm >= 3 && realMm <= 200;
  const at = hover?.q && Number.isFinite(hover.q.u) ? hover.q : { u: 10.95, v: 15.3 }, k = real ? shapes.mm / mm() : 6 / mm() * 10 / big, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, made = []; let lost = 0, holes = 0;
  // every outline, scaled onto the sheet and thinned: points are [u, v, width factor]
  const rings = shapes.map(s => { const P = s.pts.map(([x, y]) => [at.u + (x - cx) * k, at.v - (y - cy) * k]); return { s, pts: thin(P, real ? .006 : .012).map(i => [P[i][0], P[i][1], s.w ? s.w[i] : 1]) }; });
  // a filled path made of several outlines becomes one shape per outside edge, with its holes cut into it
  const todo = [], byEl = new Map(); rings.forEach((r, i) => { r.at = i; if (r.s.fill && r.s.el && r.pts.length > 2) { if (!byEl.has(r.s.el)) byEl.set(r.s.el, []); byEl.get(r.s.el).push(r); } else todo.push({ s: r.s, pts: r.pts, cuts: new Set(), at: i }); });
  for (const G of byEl.values()) {
    if (G.length === 1) { todo.push({ s: G[0].s, pts: G[0].pts, cuts: new Set(), at: G[0].at }); continue; }
    for (const g of nest(G, G[0].s.rule)) { holes += g.holes.length; todo.push({ s: G[g.outer].s, ...bridge(G[g.outer].pts, g.holes.map(h => G[h].pts)), at: G[g.outer].at }); }
  }
  todo.sort((a, b) => a.at - b.at);                  // the file's own stacking order
  for (const { s, pts: P, cuts } of todo) {
    const nodes = [], N = P.length;
    P.forEach((pt, i) => {
      const q = surf.fromUv(pt[0], pt[1]); if (!q) { lost++; return; }
      const a = P[i - 1] ?? (s.closed ? P[N - 1] : pt), b = P[i + 1] ?? (s.closed ? P[0] : pt), t1 = Math.atan2(pt[1] - a[1], pt[0] - a[0]), t2 = Math.atan2(b[1] - pt[1], b[0] - pt[0]);
      const turn = a === pt || b === pt ? 0 : Math.abs(Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1)));
      nodes.push({ p: q.p.clone(), n: q.n.clone(), w: pt[2], c: turn > .6 || cuts.has(i) });
    });
    if (nodes.length < 2 || (s.fill && nodes.length < 3)) continue;
    made.push(makeStroke(nodes, { width: s.fill ? (real ? .02 : .04) : s.cm || clamp(s.width * k, .03, 1.2), taper: 0, gap: 0, ink: INKS.includes(s.ink) ? s.ink : 'black', closed: s.closed && nodes.length > 2, fill: s.fill }));
  }
  if (!made.length) { say(none); return false; }
  const g = makeGroup(name, made); g.open = made.length <= 12; (home || root).kids.push(g); setTool('move'); picked = new Set([g.id]); reflow(); commit();
  say(`Added ${made.length} ${made.length === 1 ? 'shape' : 'shapes'} as the group "${name}"` + (holes ? `, with ${holes} ${holes === 1 ? 'hole' : 'holes'} kept open` : '') + (real ? `, at its real size (${+(shapes.mm * (x1 - x0)).toFixed(1)} × ${+(shapes.mm * (y1 - y0)).toFixed(1)} mm)` : '') + '. Drag to place it; the violet handle turns and resizes.' + (lost ? ' Parts that fell off the skin were trimmed.' : ''), 7000); return true;
}

// ---------- scratchpad
// Reference photos for tracing. Kept apart from the design on purpose: not in design(), store(), undo or any export.
const refs = makeRefs({ layer: $('refs'), panel: $('refPanel'), button: $('refBtn'), say, redraw: () => wake(), view: () => ({ x: L.x, y: L.y, w: L.w, h: L.h, s: flatScale(), fx: flat.x, fy: flat.y }) });
const pad = makePad($('padArea'), { pressure: () => !!ui.press, onChange: () => { stamp = Date.now(); pristine = false; store(); toDisk(); } });
$('decal').onchange = () => { ui.decal = $('decal').checked ? 1 : 0; store(); if (ui.decal) say('On: in the 3D view, moving, turning and resizing keep the drawing straight as you see it. The flat side shows the compensated shape. The flat side itself works as before.', 5200); };
$('straight').onclick = straighten;
$('padBtn').onclick = () => { ui.pad = ui.pad ? 0 : 1; buttons(); store(); };
$('padUndo').onclick = () => pad.undo(); $('padClear').onclick = () => pad.clear();
$('padSend').onclick = () => {
  const list = pad.get().filter(s => s.length >= 6); if (!list.length) return say('The scratchpad is empty. Sketch something there first.');
  place(list.map(s => { const pts = [], w = []; for (let i = 0; i < s.length; i += 3) { pts.push([s[i], s[i + 1]]); w.push(s[i + 2]); } return { pts, w, closed: false, fill: false, cm: style.width, ink: style.ink }; }), 'From scratchpad', 'That sketch does not fit on the hand.');
};
addEventListener('paste', e => {
  if (e.target.matches?.('input,textarea') || !ready) return; const d = e.clipboardData; if (!d) return;
  const f = [...d.files].find(f => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)); if (f) { e.preventDefault(); f.text().then(addSvg); return; }
  const t = [d.getData('image/svg+xml'), d.getData('text/plain'), d.getData('text/html')].find(findSvg);
  if (t) { e.preventDefault(); addSvg(t); } else if (d.files.length || d.getData('text/plain')) say('That is not SVG artwork. Copy the SVG code or the .svg file itself; a copied picture is only pixels.', 6000);
});
$('pasteSvg').onclick = async () => { try { addSvg(await navigator.clipboard.readText()); } catch { say('The browser did not allow reading the clipboard. Click on the hand and press Ctrl+V instead.', 6000); } };
addEventListener('dragover', e => { if ([...e.dataTransfer?.types || []].includes('Files')) e.preventDefault(); });
addEventListener('drop', async e => { const f = [...e.dataTransfer?.files || []].find(f => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)); if (!f) return; e.preventDefault(); addSvg(await f.text()); });

// ---------- autosave to a folder on this computer
const clock = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function diskState(d) {
  const b = $('disk'), T = {
    unsupported: ['Saved in this browser only', navigator.brave ? 'Brave has folder saving switched off. Open brave://flags/#file-system-access-api, set it to Enabled, relaunch, then reopen this page. Your design is still kept in this browser.' : 'Saving to a folder needs Chrome, Edge or Brave. Your design is still kept in this browser.'],
    none: ['Autosave: choose a folder', 'Pick a folder on this computer. Every change is saved there, with one snapshot for each day you work.'],
    paused: ['Autosave paused. Click to resume', `The browser needs your OK to keep saving to the folder "${d.folder}".`],
    saving: [d.at ? 'Saved ' + clock(d.at) : 'Saving', ''], ready: [d.at ? 'Saved ' + clock(d.at) : 'Autosave on', d.nas ? 'Every change is saved on your NAS, and changes from your other computers show up here. Click for daily snapshots.' : `Every change is saved to the folder "${d.folder}". Click for daily snapshots.`],
    error: [d.nas ? 'NAS not reachable. Retrying' : 'Autosave failed. Click to retry', d.error]
  }[d.state];
  b.textContent = T[0]; b.title = T[1]; b.dataset.state = d.state;
}
async function diskConnect(text) {                   // the folder already has a design: keep whichever is newer
  let o = null; try { o = JSON.parse(text); } catch { /* no file yet, or not ours */ }
  if (o && (Array.isArray(o.tree) || Array.isArray(o.strokes))) {
    if ((JSON.stringify(o.tree) === saved && JSON.stringify(o.pad || []) === JSON.stringify(pad.get())) || (o.t && o.t === stamp)) return null;   // the same edit, already here
    if (pristine || (o.t || 0) > stamp) { try { endPen(); adoptDesign(o); clearTimeout(diskT); stamp = o.t || stamp; store(); say('Opened the design from your autosave folder.'); return null; } catch { /* unreadable: ours replaces it, the old file is kept as a snapshot */ } }
  }
  return design();
}
async function diskPop() {
  const pop = $('diskPop'), b = $('disk').getBoundingClientRect(); pop.textContent = ''; pop.hidden = false; pop.style.top = b.bottom + 6 + 'px'; pop.style.right = Math.max(8, innerWidth - b.right) + 'px';
  const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; pop.append(e); return e; };
  el('b', disk.info.nas ? 'Autosave: on your NAS' : 'Autosave folder: ' + disk.info.folder); el('p', `The live design is "Left hand tattoo.json". The Snapshots folder keeps one copy for each day you work.`);
  let names; try { names = await disk.snapshots(); } catch { el('p', 'The snapshots could not be read just now. Try again in a moment.'); return; } if (!names.length) el('p', 'No snapshots yet.');
  for (const n of names.slice(0, 60)) { const x = el('button', n.replace(/\.json$/, ''), 'snap'); x.onclick = async () => { pop.hidden = true; try { endPen(); adoptDesign(JSON.parse(await disk.open(n))); say('Snapshot opened. Undo brings back what you had.'); } catch { say('That snapshot could not be read.'); } }; }
  if (!disk.info.nas) el('button', 'Change folder').onclick = () => { pop.hidden = true; disk.choose(); };
}
$('disk').onclick = e => { e.stopPropagation(); const s = disk.info.state; if (!$('diskPop').hidden) $('diskPop').hidden = true; else if (s === 'unsupported') say($('disk').title, 12000); else if (s === 'none') disk.choose(); else if (s === 'paused' || s === 'error') disk.resume(); else diskPop(); };
addEventListener('pointerdown', e => { if (!$('diskPop').hidden && !e.target.closest('#diskPop,#disk')) $('diskPop').hidden = true; });

addEventListener('keydown', e => {
  if (e.target.matches('input,select') && e.key !== 'Escape') return; const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
  if (c && k === 'z') { e.preventDefault(); endPen(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if (c && k === 'y') { e.preventDefault(); step(redo, undo); }
  else if (c && k === 'g') { e.preventDefault(); e.shiftKey ? ungroup() : group(); } else if (c && k === 'd') { e.preventDefault(); $('dup').click(); } else if (c && k === 'a') { e.preventDefault(); setTool('move'); pickNodes(root.kids.map(n => n.id)); } else if (c) return;
  else if (k === 'f2' || k === 'f3' || k === 'f4') { e.preventDefault(); if (!e.repeat) { navKey = { f2: 'pan', f3: 'zoom', f4: 'spin' }[k]; navUsed = false; } }
  else if (k === 'f6') { e.preventDefault(); homeView('L'); homeView('R'); }
  else if (k === ' ' && !e.target.matches('button')) { space = true; e.preventDefault(); } else if (k === 'delete' || k === 'backspace') remove(); else if (k === 'enter' && pen) endPen(); else if (k === 'escape') { if (drag?.kind === 'kit') cancel(); $('snapPop').hidden = true; endPen(); $('diskPop').hidden = true; pickNodes([]); }
  else if (k === '[' || k === ']') { const d = k === ']' ? 1 : -1; if (tool === 'push' || tool === 'erase') { ui.brush = clamp(ui.brush + d * .2, .2, 6); buttons(); wake(); } else change('width', clamp((chosen()[0] || style).width + d * .02, .02, 1.2), true); }
  else if (/^arrow/.test(k) && tool === 'move' && sel.size && !e.target.closest?.('#tree,[role=menu]')) { e.preventDefault(); const m = e.shiftKey ? .1 : .5; kit.nudge(k === 'arrowleft' ? -m : k === 'arrowright' ? m : 0, k === 'arrowdown' ? -m : k === 'arrowup' ? m : 0); }
  else if (k === 'n') { ui.snap = ui.snap ? 0 : 1; store(); buttons(); wake(); say(ui.snap ? 'Snap is on' : 'Snap is off', 900); }
  else { const t = { v: 'move', l: 'line', s: 'shape', m: 'measure', b: 'draw', p: 'pen', g: 'push', e: 'erase' }[k]; if (t) setTool(t); }
});
addEventListener('keyup', e => { if (e.key === ' ') space = false; if (/^F[234]$/.test(e.key)) { if (e.key === 'F2' && !navUsed && picked.size === 1 && !e.target.matches('input')) panel.rename([...picked][0]); navKey = null; } });
addEventListener('blur', () => { navKey = null; space = false; });
{ const s = $('split'); let on = false; s.onpointerdown = e => { on = true; s.setPointerCapture(e.pointerId); }; s.onpointermove = e => { if (!on) return; const b = stage.getBoundingClientRect(); ui.split = clamp(stacked ? (e.clientY - b.top) / b.height : (e.clientX - b.left) / b.width, .2, .8); layout(); wake(true); }; s.onpointerup = () => { on = false; store(); }; }

// ---------- start
async function start() {
  let k = 0; const tick = () => { $('bar').style.width = (++k / 6 * 100) + '%'; };
  const img = (n, aniso) => new THREE.TextureLoader().loadAsync(asset(n + '.jpg')).then(t => { t.colorSpace = THREE.NoColorSpace; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; tick(); return t; });
  const [s, albedo, relief, masks, zones] = await Promise.all([loadSurface(tick), img('albedo', 8), img('relief', 8), img('masks', 1), img('zones', 1)]);
  surf = s; surf.sheet = makeSheet(surf); const r = new THREE.WebGLRenderer({ canvas: gl, antialias: false, powerPreference: 'high-performance' }); r.setPixelRatio(1); r.info.autoReset = true;
  const small = matchMedia('(pointer:coarse)').matches || r.capabilities.maxTextureSize < 8192, wide = window.__inkWidth || (small ? 3072 : 6144);
  ink = new InkLayer(r, surf, wide); view = new SkinView(r, surf, { albedo, relief, masks, zones }, surf.pads, ink.texture);
  let old = null; try { old = JSON.parse(localStorage.getItem(KEY)); } catch { /* start fresh */ }
  panel = makePanel($('treeList'), { root: () => root, picked: () => picked, home: () => home, pick: (ids, o) => { if (tool !== 'move' && ids.length) setTool('move'); pickNodes(ids, o); }, act: treeAct, rename: renameNode, move: moveNodes });
  cube = makeCube($('cube'), { go, turn: (dx, dy) => panBy('R', dx * 1.4, dy * 1.4, true) });
  useSheet(surf);
  // the settings are read before the tools start, so that they start from them
  if (old) for (const [k, v] of Object.entries(old.ui || {})) if (k in ui && Number.isFinite(v)) ui[k] = v;
  const app = {
    $, surf, ink, ui, style, mm, say, clamp, root: () => root, tool: () => tool, home: () => home, strokes: () => strokes, guides: () => guides, picked: () => picked, sel: () => sel, frozen, byId, parentOf, chosen, tops, inside, isLocked, detach, pickNodes, reflow, commit, store, touch, grab, centre, change,
    version: () => inkVersion, hover: () => hover, act: () => act, toFlat, toSolid, pxPerCm, seen, pick, wake, front: q => _v.copy(cam.position).sub(q.p).dot(q.n) > 0, setDrag: o => { drag = o; }, draft: () => draft,
    setDraft: s => { if (draft) ink.drop(draft.id); draft = s; inkDirty = true; }, takeDraft: () => { const s = draft; draft = null; if (s) ink.drop(s.id); inkDirty = true; return s; },
    png: async () => { ink.sync([...strokes, ...guides]); ink.paint(strokes); const b = inkPng(true); inkDirty = true; return b; },
    lookAt: q => { Object.assign(flat, { x: q.u, y: q.v, z: Math.max(flat.z, 6) }); orbit.t.copy(q.p); orbit.dist = Math.min(orbit.dist, 26); const back = V3(0, 0, 1).applyQuaternion(orbit.q); orbit.q.premultiply(new THREE.Quaternion().setFromUnitVectors(back, q.n)).normalize(); wake(true); }
  };
  kit = makeKit(app); detail = makeDetail(app);
  if (old && Array.isArray(old.strokes)) { try { root.kids = unpack(old.strokes); pad.set(old.pad); stamp = old.t || 0; pristine = false; for (const [k, v] of Object.entries(old.ui || {})) if (k in ui && Number.isFinite(v)) ui[k] = v; for (const k in style) if (old.style && typeof old.style[k] === typeof style[k]) style[k] = old.style[k]; if (!INKS.includes(style.ink)) style.ink = 'black'; } catch { root.kids = starter(surf); pristine = true; } } else { root.kids = starter(surf); if (innerWidth < 700) ui.tree = 0; }
  ui.look = [0, 1, 2, 4].includes(ui.look) ? ui.look : 1; ui.hand = clamp(Math.round(ui.hand) || 190, 140, 240); reflow();
  saved = snap(); setTool('draw'); looks(); ready = true; refs.start(); layout(); new ResizeObserver(layout).observe(stage); tick(); await new Promise(o => requestAnimationFrame(() => requestAnimationFrame(o))); $('load').hidden = true;
  disk = await onNas() ? makeNas({
    onState: diskState, current: design, stamp: () => stamp, blank: () => pristine, tell: t => say(t, 9000),
    idle: () => !document.activeElement?.matches('#props input,#kitBar input') && !drag && !pen && !draft && !pinch && !document.activeElement?.matches('#tree input, input[type=range]:active'),
    adopt: text => { try { const o = JSON.parse(text); if (!Array.isArray(o.tree) && !Array.isArray(o.strokes)) return false; adoptDesign(o); clearTimeout(diskT); stamp = o.t || stamp || Date.now(); pristine = false; store(); buttons(); return true; } catch { return false; } }
  }) : makeDisk({ onState: diskState, onConnect: diskConnect }); disk.start();
  window.__studio = { sheet: surf.sheet, kit, detail, change, get guides() { return guides; }, get tool() { return tool; }, get act() { return act; }, get drag() { return drag; }, hit, snap, commit, store, reflow, get strokes() { return strokes; }, get sel() { return sel; }, get root() { return root; }, get picked() { return picked; }, get home() { return home; }, get disk() { return disk; }, pad, refs, straighten, addPoints, pick, centre, chosen, pickNodes, group, ungroup, newGroup, moveNodes, treeAct, renameNode, design, adoptDesign, order, remove, inkPng, go, buttons, addSvg, handles, orbit, flat, ui, style, view, ink, surf, wake, toFlat, toSolid, setTool, cam, looks, render: () => { dirty = true; cancelAnimationFrame(raf); raf = 0; frame(); } };
}
start().catch(e => { console.error(e); $('load').innerHTML = '<b>The 3D hand could not start</b>'; const p = document.createElement('p'); p.style.cssText = 'font-size:16px;max-width:36ch;text-align:center;margin:0'; p.textContent = 'This page needs WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari with graphics acceleration on.'; $('load').append(p); });
