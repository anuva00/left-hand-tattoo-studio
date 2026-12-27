// The precise drawing tools: straight lines, shapes, guides, snapping, symmetry, repeats along a line, measuring, and sizes
// and places in millimetres. Everything made here is an ordinary line or group, so moving, undo, saving and export work on
// it as on anything else. Guides are lines marked `guide`: they show on screen and are never inked or exported.
import * as THREE from 'three';
import { makeStroke, makeGroup, cloneNode, cloneTree, leaves } from './ink.js';

const PI = Math.PI, DEG = PI / 180, TEAL = '#00808a', PINK = '#d0217f', VIOLET = '#6d4df0';
const rot = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
const icon = d => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const SHAPES = {
  circle: ['Circle or oval', 'M10 3a7 7 0 100 14 7 7 0 000-14z'], rect: ['Square or rectangle', 'M4 4h12v12H4z'], poly: ['Triangle, diamond or other even-sided shape', 'M10 3l7 5-2.700 8H5.700L3 8z'], star: ['Star', 'M10 2.500l2.200 4.800 5.300.6-4 3.600 1.100 5.200L10 14l-4.600 2.700 1.100-5.200-4-3.600 5.300-.6z'],
  moon: ['Crescent moon', 'M13 3a7.500 7.500 0 100 14A8.500 8.500 0 0113 3z'], drop: ['Drop', 'M10 2.500c3 4 5 6.400 5 9.200a5 5 0 01-10 0c0-2.800 2-5.200 5-9.200z'], dot: ['Dot', 'M10 7.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z'], band: ['Band around a finger', 'M3 10c0-2 3-3.500 7-3.500s7 1.500 7 3.500-3 3.500-7 3.500S3 12 3 10z']
};

export function makeKit(A) {
  const { $, surf, ui, style, say, clamp } = A, S = surf.sheet, onSkin = n => n.q || (n.q = surf.closest(n.p, n.n));
  ui.shape = clamp(Math.round(ui.shape), 0, 7); ui.sides = clamp(Math.round(ui.sides), 3, 16); ui.size = clamp(ui.size, .2, 150); ui.dot = clamp(ui.dot, .2, 20); ui.grid = clamp(ui.grid, .2, 50); ui.ang = clamp(ui.ang, 1, 90);
  const kinds = Object.keys(SHAPES), shape = () => kinds[ui.shape], toMm = cm => cm * A.mm(), toCm = m => m / A.mm(), f1 = (v, d = 1) => (Math.abs(v) < .5 * 10 ** -d ? 0 : v).toFixed(d);
  let snapAt = null, label = null, ruler = null, d = null, box = null;

  // ---------- directions: "along" is toward the fingertip when the place is on a finger, otherwise up the flat sheet
  function frameOf(q) { const h = ui.along && S.fingerAt(q); return h ? { ang: h.f.ang, o: h.f.tip, name: h.f.name.toLowerCase(), finger: true } : { ang: PI / 2, o: [0, 0], name: 'the flat sheet', finger: false }; }
  const inFrame = (v, F) => rot(v, PI / 2 - F.ang), outFrame = (v, F) => rot(v, F.ang - PI / 2);       // [across, along] <-> sheet
  const angleOf = (v, F) => { const [x, y] = inFrame(v, F); return Math.atan2(x, y) / DEG; };             // 0 = along, 90 = to the right

  // ---------- snapping
  let centres = { v: -1, m: new Map() };
  function middle(s) {                                 // centre of a closed shape, or halfway along a straight line
    if (centres.v !== A.version()) centres = { v: A.version(), m: new Map() }; if (centres.m.has(s.id)) return centres.m.get(s.id); let q = null; const N = s.nodes;
    if ((s.closed && N.length > 2 && N.length <= 60) || N.length === 2) { const c = new THREE.Vector3(), n = new THREE.Vector3(); for (const a of N) { c.add(a.p); n.add(a.n); } c.multiplyScalar(1 / N.length); q = n.lengthSq() > 1e-4 ? surf.closest(c, n.normalize()) : null; if (q && q.p.distanceTo(c) > .45) q = null; if (q && N.length === 2 && s.sheet) { const w = S.way(onSkin(N[0]), onSkin(N[1])); q = w && S.walk(N[0].q, w.x / 2, w.y / 2) || q; } }
    centres.m.set(s.id, q); return q;
  }
  function snap(q, side, { from, skip, force } = {}) {
    snapAt = null; if (!q) return q; const on = !!ui.snap, tol = 10 / A.pxPerCm(side, q.p); let best = null, bd = tol;
    const tryIt = (t, kind, bias = 1) => { if (!t || t.n.dot(q.n) < 0) return; const e = t.p.distanceTo(q.p) * bias; if (e < bd) { bd = e; best = { q: t, kind }; } };
    if (on && ui.snapPts) {
      for (const s of [...A.strokes(), ...A.guides()]) { if (skip?.has(s.id)) continue; for (const n of s.nodes) if (Math.abs(n.p.x - q.p.x) < tol && Math.abs(n.p.y - q.p.y) < tol && Math.abs(n.p.z - q.p.z) < tol) tryIt(onSkin(n), 'Point'); const m = middle(s); if (m) tryIt(m, s.closed ? 'Centre' : 'Midpoint', 1.15); }
      if (from) tryIt(from, 'Start');
    }
    if (on && ui.snapGuide && !best) {
      const G = A.guides().filter(g => !skip?.has(g.id));
      for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) tryIt(cross(G[i], G[j]), 'Crossing');
      if (!best) for (const g of G) tryIt(nearOn(g, q), g.axis ? 'Mirror line' : 'Guide');
    }
    if (!best && from && (force || (on && ui.snapAng))) {
      const w = S.way(from, q), F = frameOf(from), len = w && Math.hypot(w.x, w.y);
      if (len > 1e-3) { const a = angleOf([w.x, w.y], F), step = force ? 15 : ui.ang, b = Math.round(a / step) * step; let l = len * Math.cos((a - b) * DEG); if (on && ui.snapGrid && !force) l = Math.max(1, Math.round(toMm(l) / ui.grid)) * toCm(ui.grid);
        const v = outFrame([Math.sin(b * DEG) * l, Math.cos(b * DEG) * l], F), t = S.walk(from, v[0], v[1]); if (t && (force || t.p.distanceTo(q.p) < tol)) best = { q: t, kind: ((b % 360) + 360) % 180 + '°' }; }
    }
    if (on && ui.snapGrid && !best) { const F = frameOf(q), st = toCm(ui.grid), v = inFrame([q.u - F.o[0], q.v - F.o[1]], F), g = outFrame([Math.round(v[0] / st) * st, Math.round(v[1] / st) * st], F), t = surf.fromUv(F.o[0] + g[0], F.o[1] + g[1]); if (t && t.isl === q.isl) tryIt(t, 'Grid'); }
    if (!best) return q; snapAt = best; return best.q;
  }
  function nearOn(g, q) {                              // closest place on a guide
    let b = null, bd = 1e9; const P = A.ink.path(g); for (let i = 1; i < P.length; i++) { const a = P[i - 1], c = P[i]; if (a.isl !== q.isl || c.isl !== q.isl) continue; const x = c.u - a.u, y = c.v - a.v, t = clamp(((q.u - a.u) * x + (q.v - a.v) * y) / Math.max(1e-12, x * x + y * y), 0, 1), u = a.u + x * t, v = a.v + y * t, e = Math.hypot(u - q.u, v - q.v); if (e < bd) { bd = e; b = [u, v]; } }
    return b && surf.fromUv(b[0], b[1]);
  }
  function cross(g, h) {
    const P = A.ink.path(g), Q = A.ink.path(h);
    for (let i = 1; i < P.length; i++) for (let j = 1; j < Q.length; j++) { const a = P[i - 1], b = P[i], c = Q[j - 1], e = Q[j]; if (a.isl !== b.isl || a.isl !== c.isl || c.isl !== e.isl) continue; const x = b.u - a.u, y = b.v - a.v, X = e.u - c.u, Y = e.v - c.v, det = x * Y - y * X; if (Math.abs(det) < 1e-12) continue; const t = ((c.u - a.u) * Y - (c.v - a.v) * X) / det, r = ((c.u - a.u) * y - (c.v - a.v) * x) / det; if (t >= 0 && t <= 1 && r >= 0 && r <= 1) return surf.fromUv(a.u + x * t, a.v + y * t); }
    return null;
  }

  // ---------- laying out and transforming on the sheet, over the finger cuts where needed
  const nodeAt = (q, o = {}) => ({ p: q.p.clone(), n: q.n.clone(), w: o.w ?? 1, c: !!o.c, q });
  // pts: [{ x, y, c, ho: [x, y], hi: [x, y] }] in cm, y toward `ang`; null when part of it runs off the skin
  function lay(c, ang, pts) {
    const out = []; for (const a of pts) { const v = rot([a.x, a.y], ang - PI / 2), q = S.walk(c, v[0], v[1]); if (!q) return null; const n = nodeAt(q, a); for (const h of ['ho', 'hi']) if (a[h]) n[h] = S.toSpace(q, ...rot(a[h], ang - PI / 2 + q.turn)); out.push(n); } return out;
  }
  // Places every point of `items` (from grab) relative to c, sent through the linear map L and set down around c2.
  // 'done'; 'off' when part would leave this side of the sheet and wrapping is off, or runs off the wrist; 'no' when there is no exact way.
  function apply(items, c, c2, L, extra = 0) {
    let span = false; const land = [];
    if (items.c !== c) { items.c = c; for (const it of items) for (const o of it.from) { const q = o.q0 || (o.q0 = surf.closest(o.p, o.n)); if (q.isl === c.isl) o.v = [q.u - c.u, q.v - c.v, 0]; else { const w = S.way(c, q); if (!w) { items.c = null; return 'no'; } o.v = [w.x, w.y, w.turn]; } } }
    for (const it of items) for (const o of it.from) if (o.q0.isl !== c.isl) span = true;
    const map = v => rot(L([v[0], v[1]]), extra);
    for (const it of items) { const l = []; land.push(l); for (const o of it.from) {
      const v = map(o.v); let t = null; if (o.q0.isl === c.isl) { t = surf.fromUv(c2.u + v[0], c2.v + v[1]); if (t && t.isl !== c2.isl) t = null; if (t) t.turn = 0; }
      if (!t) { if (!span && !ui.wrap && c.isl === c2.isl) return 'off'; t = S.walk(c2, v[0], v[1]); if (!t) return 'off'; } l.push(t);
    } }
    items.forEach((it, i) => it.s.nodes.forEach((n, j) => { const o = it.from[j], t = land[i][j]; n.p.copy(t.p); n.n.copy(t.n); n.q = t; for (const h of ['ho', 'hi']) if (o[h]) n[h] = S.toSpace(t, ...rot(map(rot(S.toSheet(o.q0, o[h]), -o.v[2])), t.turn)); }));
    return 'done';
  }
  const asIs = v => v;
  function between(c, c2) {                            // how the sheet's directions turn from one place to another
    if (c.isl === c2.isl) return 0; const w = S.way(c, c2); if (w) return w.turn; const X = S.toSpace(c, 1, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(c.n, c2.n)), v = S.toSheet(c2, X); return Math.atan2(v[1], v[0]);
  }
  // Dragging: used by the app when a drawing lies over a cut, or when wrapping is on
  const slide = (items, a, b) => apply(items, a, b, asIs, between(a, b));
  const turn = (items, c, a, k) => apply(items, c, c, v => rot([v[0] * k, v[1] * k], a));

  // ---------- symmetry
  const axis = () => { let g = null; (function walk(n) { for (const k of n.kids) k.kids ? walk(k) : k.axis && (g = k); })(A.root()); return g; };
  function reflector() {
    const g = axis(); if (!g || g.nodes.length < 2) return null; const o = onSkin(g.nodes[0]), e = S.way(o, onSkin(g.nodes[g.nodes.length - 1])); if (!e) return null; const l = Math.hypot(e.x, e.y), dir = [e.x / l, e.y / l];
    return (q, hs) => {                                // measured square to the mirror line, from the nearest place on it
      const v = q.isl === o.isl ? { x: q.u - o.u, y: q.v - o.v } : S.way(o, q); if (!v) return null; const t = v.x * dir[0] + v.y * dir[1]; let F = S.walk(o, dir[0] * t, dir[1] * t); if (!F) return null; const D = rot(dir, F.turn), w = S.way(F, q); if (!w) return null;
      const flip = u => { const k = 2 * (u[0] * D[0] + u[1] * D[1]); return [D[0] * k - u[0], D[1] * k - u[1]]; }, m = flip([w.x, w.y]), r = S.walk(F, m[0], m[1]); if (!r) return null;
      return { q: r, hs: hs.map(h => h && S.toSpace(r, ...rot(flip(rot(S.toSheet(q, h), -w.turn)), r.turn))) };
    };
  }
  function mirrored(s, R = reflector()) {              // a mirrored copy of a line, or null if part of it has no place on the skin
    if (!R) return null; const N = []; for (const n of s.nodes) { const r = R(onSkin(n), [n.ho, n.hi]); if (!r) return null; const back = R(r.q, []); if (!back || back.q.p.distanceTo(n.p) > .05) return null; const c = nodeAt(r.q, { w: n.w, c: n.c }); if (r.hs[0]) c.ho = r.hs[0]; if (r.hs[1]) c.hi = r.hs[1]; if (n.split) c.split = true; N.push(c); }
    return makeStroke(N, { ...s, name: undefined });
  }
  function twins(list) {                               // after drawing with symmetry on: the other half, unless the drawing already is its own mirror image
    const R = reflector(); if (!R) return; let lost = 0;
    for (const s of list) { const t = mirrored(s, R); if (!t) { lost++; continue; } const P = A.ink.build(s); if (t.nodes.every(n => P.some(a => a.p.distanceTo(n.p) < .06))) continue; const g = A.parentOf.get(s) || A.root(); g.kids.splice(g.kids.indexOf(s) + 1, 0, t); }
    A.reflow(); if (lost) say('The mirrored half does not fit on the skin there, so only your side was drawn.');
  }
  const drafts = s => { if (!s || s.guide) return []; if (!s.nodes.length || !axis()) return [s]; const t = mirrored(s); ghost && A.ink.drop(ghost); ghost = null; if (t) { ghost = t.id; return [s, t]; } return [s]; }; let ghost = null;
  function setAxis(g) { (function walk(n) { for (const k of n.kids) k.kids ? walk(k) : delete k.axis; })(A.root()); if (g) g.axis = true; }

  // ---------- guides
  function guideGroup() { let g = A.root().kids.find(k => k.kids && k.name === 'Guides'); if (!g) { g = makeGroup('Guides'); A.root().kids.push(g); } g.open = true; return g; }
  function addGuide(nodes, name) { const g = makeStroke(nodes, { name, width: .02, taper: 0, gap: 0, ink: 'grey', sheet: true, guide: true }); guideGroup().kids.push(g); return g; }
  function fingerGuide(i) {
    const f = S.fingers[i]; if (!f) return null; const name = `${f.name}, ${f.side}`; let had = null; (function walk(n) { for (const k of n.kids) k.kids ? walk(k) : k.guide && k.name === name && (had = k); })(A.root()); if (had) return had;
    const at = e => { for (let t = e; ; t += e < 1 ? .02 : -.02) { const q = surf.fromUv(f.tip[0] - f.dir[0] * t, f.tip[1] - f.dir[1] * t); if (q || t > 8 || t < 0) return q; } }, a = at(.02), b = at(f.len); return a && b ? addGuide([nodeAt(a, { c: 1 }), nodeAt(b, { c: 1 })], name) : null;
  }

  // ---------- shapes, in units of their radius
  function outline(kind, w, h) {
    const k = 4 / 3 * Math.tan(PI / 16), pts = [], ring = (cx, cy, r, a0, a1, n) => { const s = (a1 - a0) / n, t = 4 / 3 * Math.tan(s / 4) * r; return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + s * i, c = Math.cos(a), z = Math.sin(a); return { x: cx + c * r, y: cy + z * r, ho: i < n ? [-z * t, c * t] : null, hi: i ? [z * t, -c * t] : null }; }); };
    if (kind === 'circle') for (let i = 0; i < 8; i++) { const a = i * PI / 4, c = Math.cos(a), s = Math.sin(a); pts.push({ x: c, y: s, ho: [-s * k, c * k], hi: [s * k, -c * k] }); }
    else if (kind === 'rect') for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) pts.push({ x, y, c: 1 });
    else if (kind === 'poly') for (let i = 0; i < ui.sides; i++) { const a = PI / 2 - i * 2 * PI / ui.sides; pts.push({ x: Math.cos(a), y: Math.sin(a), c: 1 }); }
    else if (kind === 'star') for (let i = 0; i < ui.sides * 2; i++) { const a = PI / 2 - i * PI / ui.sides, r = i % 2 ? .45 : 1; pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, c: 1 }); }
    else if (kind === 'moon') { const t = 62 * DEG, x = Math.cos(t), y = Math.sin(t), cx = .62, r = Math.hypot(x - cx, y), b = Math.atan2(y, x - cx), out = ring(0, 0, 1, t, 2 * PI - t, 6), inn = ring(cx, 0, r, 2 * PI - b, b, 4), A0 = out[0], A1 = out[6]; A0.hi = inn[4].hi; A1.ho = inn[0].ho; A0.c = A1.c = 1; pts.push(...out, ...inn.slice(1, 4)); }
    else { const r = .62, cy = -.38, t = 28 * DEG, out = ring(0, cy, r, PI - t, 2 * PI + t, 5), a = out[0], b = out[5]; const pull = p => { const X = -p.x * .55, Y = (1 - p.y) * .5; return [X * .35, Y]; }; a.hi = pull(a); b.ho = pull(b); pts.push({ x: 0, y: 1, c: 1, ho: [-.1, -.25], hi: [.1, -.25] }, ...out); }
    const sx = w / 2, sy = h / 2, m = v => v && [v[0] * sx, v[1] * sy]; for (const p of pts) { p.x *= sx; p.y *= sy; p.ho = m(p.ho); p.hi = m(p.hi); } return pts;
  }
  function band(q) {                                   // once round the finger, square to it
    const h = S.fingerAt(q); if (!h) return null; const F = h.f, a = surf.fromUv(F.tip[0] - F.dir[0] * Math.max(.3, h.along - .7), F.tip[1] - F.dir[1] * Math.max(.3, h.along - .7)), b = surf.fromUv(F.tip[0] - F.dir[0] * (h.along + .7), F.tip[1] - F.dir[1] * (h.along + .7)); if (!a || !b) return null;
    const ax = a.p.clone().sub(b.p); const c1 = surf.closest(a.p.clone().addScaledVector(a.n, -1.6), a.n.clone().negate()), c2 = surf.closest(b.p.clone().addScaledVector(b.n, -1.6), b.n.clone().negate()); ax.add(c1.p).sub(c2.p).normalize();   // the finger's own axis: mean of its two sides
    const l = S.loop(q, ax); if (!l) return null; const n = clamp(Math.round(l.length * .1), 8, 24); return Array.from({ length: n }, (_, k) => nodeAt(l[Math.floor(k * l.length / n)]));
  }
  const line = (nodes, more) => makeStroke(nodes, { ...style, closed: false, fill: false, sheet: true, ...more });
  function shapeStroke(q, w, h) { const pts = lay(q, frameOf(q).ang, outline(shape(), w, h)); return pts && line(pts, { taper: 0, closed: true, fill: style.fill }); }
  function add(s, own) { (A.home() || A.root()).kids.push(s); A.reflow(); if (!own) twins([s]); A.commit(); }

  // ---------- presses. Each returns true when it takes the press
  function down(e, x, y, side, q) {
    const t = A.tool(); if (!['line', 'shape', 'measure'].includes(t) || !q) return false; if (A.picked().size) A.pickNodes([]);
    const s = snap(q, side);
    if (t === 'shape' && shape() === 'dot') { add(makeStroke([nodeAt(s)], { ...style, width: toCm(ui.dot), taper: 0, closed: false, fill: false })); say(`Dot, ${f1(ui.dot)} mm`, 900); return true; }
    if (t === 'shape' && shape() === 'band') { const N = band(s); if (!N) say('Click on a finger to run a band around it.'); else add(makeStroke(N, { ...style, taper: 0, closed: true, fill: false }), true); return true; }
    d = { t, side, a: s, b: s, x, y }; ruler = null; if (t === 'measure') ruler = { a: s, b: s }; A.setDrag({ kind: 'kit', side }); return true;
  }
  function pressBox(x, y, side) { box = { side, x, y, x1: x, y1: y }; A.setDrag({ kind: 'kit', side }); }
  function viewLine(a, b) {                            // with "Straight in 3D view" on: straight as seen, dropped onto the skin
    const p = A.toSolid(a.p), q = A.toSolid(b.p), n = clamp(Math.ceil(a.p.distanceTo(b.p) / .4), 1, 40), N = []; for (let i = 0; i <= n; i++) { const r = i ? i === n ? b : A.pick(p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n, 'R') : a; if (!r) return null; N.push(nodeAt(r)); } return N;
  }
  function move(e, x, y, q) {
    if (box) { box.x1 = x; box.y1 = y; A.wake(); return; } if (!d) return; d.far = d.far || Math.hypot(x - d.x, y - d.y) > (e.pointerType === 'mouse' ? 3 : 7); if (!q || !d.far) return;
    const b = snap(q, d.side, { from: d.a, force: e.shiftKey }), w = S.way(d.a, b); if (!w) { say('There is no straight way over the skin to there.', 1600); return; } d.b = b; d.xy = [x, y];
    if (d.t === 'measure') ruler = { a: d.a, b };
    else if (d.t === 'line') { const N = (ui.decal && d.side === 'R' && !ui.guide && viewLine(d.a, b)); A.setDraft(ui.guide ? line([nodeAt(d.a, { c: 1 }), nodeAt(b, { c: 1 })], { width: .02, taper: 0, guide: true }) : N ? line(N, { sheet: false }) : line([nodeAt(d.a, { c: 1 }), nodeAt(b, { c: 1 })])); }
    else if (w) { const F = frameOf(d.a), v = inFrame([w.x, w.y], F); let W, H; if (ui.even) W = H = 2 * Math.hypot(...v); else { W = Math.max(.04, 2 * Math.abs(v[0])); H = Math.max(.04, 2 * Math.abs(v[1])); } if (ui.even && ui.snap && ui.snapGrid) W = H = Math.max(1, Math.round(toMm(W) / ui.grid)) * toCm(ui.grid); d.size = [W, H]; const s = shapeStroke(d.a, W, H); if (s) A.setDraft(s); label = `${f1(toMm(W))} × ${f1(toMm(H))} mm`; }
    if (d.t !== 'shape' && w) label = `${f1(toMm(w.len))} mm   ${f1(((angleOf([w.x, w.y], frameOf(d.a)) % 180) + 180) % 180, 0)}°`;
    A.wake(true);
  }
  function up(cancelled) {
    if (box) { const b = box; box = null; if (!cancelled) pickBox(b); A.wake(); return; }
    const o = d; d = null; label = null; snapAt = null; const s = A.takeDraft(); if (!o || cancelled) return;
    if (o.t === 'line' && s) { if (ui.guide) { const g = guideGroup(); g.kids.push(s); A.reflow(); A.commit(); } else add(s); }
    if (o.t === 'shape') { if (o.far && s) { ui.size = +toMm(ui.even ? o.size[0] : Math.max(...o.size)).toFixed(1); add(s); bar(); } else if (!o.far) { const c = shapeStroke(o.a, toCm(ui.size), toCm(ui.size)); c ? add(c) : say('That does not fit on the skin there.'); } }
    A.wake();
  }
  function pickBox(b) {
    const x0 = Math.min(b.x, b.x1), x1 = Math.max(b.x, b.x1), y0 = Math.min(b.y, b.y1), y1 = Math.max(b.y, b.y1); if (x1 - x0 < 4 && y1 - y0 < 4) return; const ids = new Set(), home = A.home();
    for (const s of [...A.strokes(), ...A.guides()]) { if (A.frozen.has(s.id)) continue; const P = A.ink.path(s); if (!P.every((q, i) => { const [x, y] = b.side === 'L' ? A.toFlat(q) : A.toSolid(q.p); return x >= x0 && x <= x1 && y >= y0 && y <= y1 && (b.side === 'L' || i % 6 || A.seen(q)); })) continue; let n = s; while (A.parentOf.get(n) !== A.root() && A.parentOf.get(n) !== home) n = A.parentOf.get(n); ids.add(n.id); }
    if (!ids.size) return say('Nothing lies fully inside that box.'); A.pickNodes([...new Set([...A.picked(), ...ids])]);
  }

  // Points tool: dragging away from a new point pulls out its curve handles
  function pull(n, q, alt) { const v = q.p.clone().sub(n.p); if (v.length() < .02) return; n.c = false; const o = onSkin(n), h = S.toSheet(o, v); n.ho = S.toSpace(o, h[0], h[1]); if (alt) { n.split = true; } else n.hi = S.toSpace(o, -h[0], -h[1]); }

  // ---------- repeats along a line. The group keeps the line and the repeated drawing (both hidden), so it can be changed later
  const kid = (g, r) => g.kids.find(k => k.role === r);
  function regen(g) {
    const path = kid(g, 1), src = kid(g, 2), o = g.rp; if (!path || !src) return 0; g.kids = g.kids.filter(k => k.role !== 3);
    const P = A.ink.build(path), L = P.len, cl = path.closed && path.nodes.length > 2; let n, st, s0 = 0;
    if (o.by === 'gap') { st = toCm(o.gap); if (cl) { n = Math.max(1, Math.round(L / st)); st = L / n; } else { n = Math.floor(L / st + 1e-4) + 1; s0 = (L - st * (n - 1)) / 2; } } else { n = o.n; st = cl ? L / n : n > 1 ? L / (n - 1) : 0; if (n === 1) s0 = L / 2; }
    n = Math.min(n, 400);
    const items = leaves(src), all = items.flatMap(s => s.nodes.map(onSkin)), one = items.length === 1 && items[0].nodes.length === 1; let c = all[0]; if (!one) { const v = new THREE.Vector3(), m = new THREE.Vector3(); for (const q of all) { v.add(q.p); m.add(q.n); } c = surf.closest(v.multiplyScalar(1 / all.length), m.normalize()); }
    const rel = new Map(); for (const s of items) for (const a of s.nodes) { const w = S.way(c, a.q); if (!w) { say('The drawing to repeat is spread too far round the hand.'); return 0; } rel.set(a, w); }
    let made = 0, lost = 0, j = 1; const F0 = frameOf(c);
    for (let i = 0; i < n; i++) {
      const at = Math.min(L, s0 + st * i); while (j < P.length - 1 && P[j].s < at) j++; const a = P[j - 1] || P[0], b = P[j] || a, w = b !== a && S.way(a, b), f = w ? clamp((at - a.s) / Math.max(1e-9, b.s - a.s), 0, 1) : 0, q = w ? S.walk(a, w.x * f, w.y * f) : a; if (!q) { lost++; continue; }
      const k = n > 1 ? o.a + (o.b - o.a) * i / (n - 1) : o.a, ang = (o.rot && w ? Math.atan2(w.y, w.x) + (q.turn || 0) - (F0.ang - PI / 2) : 0) - o.ang * DEG; let ok = true;
      const copy = cloneTree(src); copy.role = 3; copy.hide = false; copy.name = undefined; const from = leaves(src);
      leaves(copy).forEach((s, x) => { s.width = Math.max(.02, s.width * k); s.nodes.forEach((m, y) => { const z = from[x].nodes[y], r = rel.get(z), v = rot([r.x * k, r.y * k], ang), t = S.walk(q, v[0], v[1]); if (!t) { ok = false; return; } m.p.copy(t.p); m.n.copy(t.n); m.q = t; for (const h of ['ho', 'hi']) if (z[h]) { const u = rot(S.toSheet(z.q, z[h]), -r.turn); m[h] = S.toSpace(t, ...rot([u[0] * k, u[1] * k], ang + t.turn)); } }); });
      if (!ok) { lost++; continue; } g.kids.push(copy); made++;
    }
    if (lost) say(`${lost} of them ran off the skin and were left out.`); return made;
  }
  function repeat() {
    const T = [...A.picked()].map(id => A.byId.get(id)).filter(n => !A.isLocked(n)), isLine = n => !n.kids && !n.guide && n.nodes.length > 1; const path = [...T].reverse().find(isLine) || [...T].reverse().find(n => n.guide); if (!path) return say('Choose a line first. To repeat a drawing, choose the drawing, then Ctrl+click the line it should follow.', 5000);
    const rest = A.tops().filter(n => n !== path && !A.inside(n, path) && !n.guide), par = path.guide ? A.root() : A.parentOf.get(path); let line = path, src;
    const L = A.ink.path(path).len; if (rest.length) { rest.forEach(A.detach); src = rest.length === 1 ? rest[0] : makeGroup('Original', rest); } else { const n = path.nodes[0]; src = makeStroke([cloneNode(n)], { ...path, name: undefined, guide: false, sheet: false, width: clamp(path.guide ? toCm(ui.dot) : Math.max(path.width, toCm(.5)), .02, 1), taper: 0, gap: path.gap, closed: false, fill: false, ink: path.guide ? style.ink : path.ink }); }
    if (path.guide) { line = cloneTree(path); line.guide = false; delete line.axis; line.width = .1; }
    const at = path.guide ? par.kids.length : par.kids.indexOf(path); if (!path.guide) A.detach(path);
    line.role = 1; line.hide = true; line.name = 'Line to follow'; src.role = 2; src.hide = true; src.name = 'Repeated drawing';
    const g = makeGroup(rest.length ? 'Repeat' : 'Dots along line', [line, src]); g.open = false; g.rp = { by: 'n', n: clamp(Math.round(L / (rest.length ? 1.2 : .35)), 2, 60), gap: +toMm(rest.length ? 1.2 : .35).toFixed(1), a: 1, b: 1, rot: rest.length ? 1 : 0, ang: 0 };
    par.kids.splice(at, 0, g); regen(g); A.reflow(); A.pickNodes([g.id]); A.commit(); say('Set the number, spacing and size in "Size and place" on the left.', 4200);
  }
  function settle(list) {                              // a line that repeats follow was reshaped, or the repeated drawing restyled
    const G = new Set(); for (const s of list) for (let n = s; n && n !== A.root(); n = A.parentOf.get(n)) if ((n.role === 1 || n.role === 2) && A.parentOf.get(n)?.rp) G.add(A.parentOf.get(n)); let any = false;
    for (const g of G) if (![...A.picked()].some(id => { const n = A.byId.get(id); return n === g || A.inside(n, g) && n.kids; })) { regen(g); any = true; } if (any) A.reflow();
  }
  // hidden parts of chosen repeats have to travel with them
  function hidden() { const out = []; for (const id of A.picked()) (function walk(n) { if (!n.kids) return; for (const k of n.kids) { if (n.rp && (k.role === 1 || k.role === 2)) out.push(...leaves(k).filter(s => !A.sel().has(s.id) && !A.frozen.has(s.id))); else walk(k); } })(A.byId.get(id)); return out; }
  function restyle(k, v, done) { for (const id of A.picked()) (function walk(n) { if (!n.kids) return; if (n.rp) { const s = kid(n, 2); if (s) for (const l of leaves(s)) l[k] = v; if (done) { regen(n); A.reflow(); } } else n.kids.forEach(walk); })(A.byId.get(id)); }

  // ---------- size and place, in millimetres
  let info = { key: '' };
  function measure() {
    const key = [...A.sel()].join() + '|' + A.version() + '|' + ui.hand + ui.along; if (info.key === key) return info; const C = A.chosen(); info = { key }; if (!C.length) return info;
    let P = C.flatMap(s => A.ink.path(s)); const step = Math.max(1, Math.floor(P.length / 900)); if (step > 1) P = P.filter((_, i) => i % step === 0); const c = A.centre(); if (!c) return info; const F = frameOf(c); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const q of P) { let v; if (q.isl === c.isl) v = [q.u - c.u, q.v - c.v]; else { const w = S.way(c, q); if (!w) return info; v = [w.x, w.y]; } const [x, y] = inFrame(v, F), r = P.length === 1 ? q.r : 0; x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); }
    const m = outFrame([(x0 + x1) / 2, (y0 + y1) / 2], F), mid = S.walk(c, m[0], m[1]) || c; Object.assign(info, { ok: true, F, c: mid, w: x1 - x0, h: y1 - y0 });
    const at = mid.isl === c.isl ? inFrame([mid.u - F.o[0], mid.v - F.o[1]], F) : null; info.at = at && (F.finger ? [at[0], -at[1]] : at);
    if (C.length === 1 && C[0].nodes.length === 2) { const w = S.way(onSkin(C[0].nodes[0]), onSkin(C[0].nodes[1])); if (w) info.line = { len: Math.hypot(w.x, w.y), ang: ((angleOf([w.x, w.y], F) % 180) + 180) % 180 }; }
    if (C.length === 1) info.along = A.ink.path(C[0]).len; return info;
  }
  function transform(L, c2) {
    const m = measure(); if (!m.ok) return say('This drawing goes too far round the hand to size it by numbers. Move, turn and resize it with the mouse.', 5000); const items = A.grab(), over = c2 && c2.isl !== m.c.isl && !ui.wrap, r = over ? 'off' : apply(items, m.c, c2 || m.c, L);
    if (r !== 'done') { say(r === 'off' ? 'That would run over the edge of this side, so it was left as it was. Turn on "Wrap around finger sides" under Snap to allow it.' : 'This drawing goes too far round the hand for that.', 5600); fill(); return false; }
    A.touch(items.map(i => i.s)); settle(items.map(i => i.s)); A.commit(); fill(); return true;
  }
  const inF = (F, f) => v => outFrame(f(inFrame(v, F)), F);
  function nudge(dx, dy) { const m = measure(); if (!m.ok) return; const v = [toCm(dx), toCm(dy)], c = S.walk(m.c, v[0], v[1]); if (c) transform(asIs, c); }

  // ---------- controls: the options bar in the footer, "Size and place" in the side panel, and the Snap menu
  const opt = $('kitBar'), props = $('props'), menu = $('snapPop');
  const num = (k, lab, v, o = {}) => `<label class="kn">${lab ? `<span>${lab}</span>` : ''}<input type="number" data-k="${k}" value="${v}" min="${o.min ?? ''}" max="${o.max ?? ''}" step="${o.step ?? .1}"${o.title ? ` title="${o.title}"` : ''}><i>${o.unit ?? 'mm'}</i></label>`;
  const chk = (k, lab, v, title = '') => `<label class="chk" title="${title}"><input type="checkbox" data-k="${k}"${v ? ' checked' : ''}> ${lab}</label>`;
  function bar() {
    const t = A.tool(); let h = '';
    if (t === 'move') h = `<button data-a="box" aria-pressed="${!!ui.box}" title="Drag a box to choose everything inside it. Without this button: hold Ctrl and drag on empty skin">Box select</button>`;
    if (t === 'line') h = `<div class="seg"><button data-a="ink" aria-pressed="${!ui.guide}">Line</button><button data-a="guide" aria-pressed="${!!ui.guide}" title="A construction line to snap to. Never inked, never exported">Guide</button></div>`;
    if (t === 'shape') { const s = shape(); h = `<div class="shapes" role="group" aria-label="Shape">${kinds.map((k, i) => `<button data-shape="${i}" aria-pressed="${i === ui.shape}" title="${SHAPES[k][0]}" aria-label="${SHAPES[k][0]}">${icon(SHAPES[k][1])}</button>`).join('')}</div>` + (s === 'dot' ? num('dot', 'Dot', ui.dot, { min: .2, max: 20 }) : s === 'band' ? '' : num('size', 'Size', ui.size, { min: .2, max: 150, title: 'A click places the shape at this size. Dragging sets its size' }) + (s === 'poly' || s === 'star' ? num('sides', s === 'star' ? 'Points' : 'Sides', ui.sides, { min: 3, max: 16, step: 1, unit: '' }) : '') + chk('even', 'Even', ui.even, 'On: equal width and height. Off: drag sets them separately, for ovals and rectangles')); }
    if (t === 'measure' && ruler) h = '<button data-a="clear">Clear measurement</button>';
    opt.innerHTML = h; opt.hidden = !h; $('snapBtn').setAttribute('aria-pressed', !!ui.snap); $('snapBtn').textContent = axis() ? 'Snap + symmetry' : 'Snap'; $('repeat').disabled = !A.picked().size;
  }
  function fill() {
    const C = A.chosen(), foc = props.contains(document.activeElement) && document.activeElement.dataset.k; props.hidden = !C.length || A.tool() !== 'move'; $('treeTip').hidden = !props.hidden; if (props.hidden) return; const m = measure(), one = C.length === 1 ? C[0] : null, isGuide = C.every(s => s.guide); let h = '';
    if (m.ok) {
      const on = m.F.finger; h += `<p class="where">${on ? `Measured along the ${m.F.name}` : 'Measured on the flat sheet'}</p>`;
      if (m.line) h += num('len', 'Length', f1(toMm(m.line.len), 2), { min: .1, step: .1 }) + num('lang', 'Angle', f1(m.line.ang), { step: 1, unit: '°', title: on ? '0 runs along the finger, 90 across it' : '0 runs up the sheet, 90 across it' });
      else if (!(one && one.nodes.length === 1)) h += num('w', 'Width', f1(toMm(m.w), 2), { min: .1, title: 'To the middle of the outermost lines' }) + num('h', 'Height', f1(toMm(m.h), 2), { min: .1, title: 'To the middle of the outermost lines' }) + chk('prop', 'Keep proportions', ui.prop);
      if (m.at) h += num('x', on ? 'From centre' : 'Across', f1(toMm(m.at[0]), 2), { title: on ? 'How far the middle sits from the centre line of the finger' : 'Position of the middle on the sheet' }) + num('y', on ? 'From tip' : 'Up', f1(toMm(m.at[1]), 2), { title: on ? 'How far the middle sits from the fingertip' : 'Position of the middle on the sheet' });
      h += num('turn', 'Turn by', 0, { step: 1, unit: '°', title: 'Turns clockwise by this much' });
    } else h += '<p class="where">Goes round the hand</p>';
    if (!isGuide) h += num('lw', C.every(s => s.guide || s.nodes.length === 1) ? 'Dot size' : 'Line width', f1(toMm(C.find(s => !s.guide).width), 2), { min: .1, max: 60, step: .05 });
    if (one && !isGuide && one.nodes.length > 2 && m.along) h += `<p class="where">Length along the line: ${f1(toMm(m.along))} mm</p>`;
    const act = A.act(); if (one && act && act.s === one && one.nodes[act.i] && one.nodes.length > 2) h += `<div class="pr"><span>Point</span><button data-a="corner" aria-pressed="${!!one.nodes[act.i].c}">Corner</button><button data-a="smooth" aria-pressed="${!one.nodes[act.i].c}">Smooth</button></div>`;
    const g = A.picked().size === 1 && A.byId.get([...A.picked()][0]);
    if (g && g.rp) { const o = g.rp; h += `<h3>Repeat</h3><label class="kn"><span>Set by</span><select data-k="rby"><option value="n"${o.by === 'n' ? ' selected' : ''}>Number</option><option value="gap"${o.by === 'gap' ? ' selected' : ''}>Spacing</option></select></label>` + (o.by === 'gap' ? num('rgap', 'Every', o.gap, { min: .2 }) : num('rn', 'Number', o.n, { min: 1, max: 400, step: 1, unit: '' })) + num('ra', 'First size', Math.round(o.a * 100), { min: 5, max: 500, step: 5, unit: '%' }) + num('rb', 'Last size', Math.round(o.b * 100), { min: 5, max: 500, step: 5, unit: '%' }) + (leaves(kid(g, 2) || { kids: [] }).some(s => s.nodes.length > 1) ? chk('rrot', 'Turn with the line', o.rot) + num('rang', 'Tilt', o.ang, { step: 5, unit: '°' }) : '') + '<button data-a="apart" title="Makes the copies ordinary drawings that no longer follow the line">Break apart</button>'; }
    if (isGuide && one) h += `<button data-a="axis" aria-pressed="${!!one.axis}" title="Everything you draw on one side of this line is drawn on the other side too">Mirror across this</button>`;
    else if (!isGuide && axis()) h += '<button data-a="flip" title="Adds a mirrored copy on the other side of the mirror line">Copy to other side</button>';
    if (one && !isGuide && one.nodes.length > 1) h += '<button data-a="toguide" title="Turns this line into a construction line: something to snap to, never inked or exported">Make it a guide</button>';
    props.innerHTML = '<h2>Size and place</h2><div class="pg" title="Arrow keys nudge by 0.5 mm, Shift + arrow by 0.1 mm">' + h + '</div>'; if (foc) props.querySelector(`[data-k="${foc}"]`)?.focus();
  }
  function snapMenu() {
    const names = S.fingers.map((f, i) => `<option value="f${i}">${f.name}, ${f.side}</option>`).join(''), ax = axis(), G = []; (function walk(n) { for (const k of n.kids) k.kids ? walk(k) : k.guide && G.push(k); })(A.root()); const esc = t => String(t).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    menu.innerHTML = `${chk('snap', '<b>Snap while drawing and moving</b>', ui.snap)}<div class="sub">${chk('snapPts', 'Points, middles and ends', ui.snapPts)}${chk('snapGuide', 'Guides', ui.snapGuide)}<div class="two">${chk('snapGrid', 'Grid', ui.snapGrid)}${num('grid', '', ui.grid, { min: .2, max: 50 })}</div><div class="two">${chk('snapAng', 'Angles', ui.snapAng)}${num('ang', '', ui.ang, { min: 1, max: 90, step: 1, unit: '°' })}</div></div>
${chk('along', 'Line up with the finger', ui.along, 'On a finger, shapes, grid and angles follow the finger instead of the sheet')}${chk('wrap', 'Wrap around finger sides', ui.wrap, 'Off: a drawing stops at the edge of the back or palm side. On: it carries on around the side of the finger')}
<label class="kn">Symmetry<select data-k="axis"><option value="">Off</option>${G.length ? `<optgroup label="Your guides">${G.map(g => `<option value="${g.id}"${g === ax ? ' selected' : ''}>${esc(g.name || 'Guide')}</option>`).join('')}</optgroup>` : ''}<optgroup label="Middle of a finger">${names}</optgroup></select></label>
<label class="kn">Add guide<select data-k="addg"><option value="">Middle of a finger…</option>${names}</select></label><p>Guides, grid and mirror line are never inked or exported.</p>`;
  }
  const again = () => { A.store(); bar(); if (!menu.hidden) snapMenu(); A.wake(); };
  function set(k, el) {
    const v = el.type === 'checkbox' ? +el.checked : el.value, n = +v, m = measure(), F = m.F, bad = el.type === 'number' && (el.value === '' || !Number.isFinite(n)); if (bad) { fill(); bar(); return; }
    if (['snap', 'snapPts', 'snapGuide', 'snapGrid', 'snapAng', 'along', 'wrap', 'even', 'prop'].includes(k)) { ui[k] = n; again(); if (k === 'along') fill(); return; }
    const lim = { grid: [.2, 50], ang: [1, 90], size: [.2, 150], dot: [.2, 20], sides: [3, 16] }[k]; if (lim) { ui[k] = clamp(k === 'sides' ? Math.round(n) : n, ...lim); again(); return; }
    if (k === 'axis' || k === 'addg') { if (v === '') { if (k === 'axis') setAxis(null); } else { const g = v[0] === 'f' ? fingerGuide(+v.slice(1)) : A.byId.get(+v); if (g && k === 'axis') { setAxis(g); say('Symmetry is on: what you draw on one side of the pink line is drawn on the other side too.', 4600); } } A.reflow(); A.commit(); again(); return; }
    if (k === 'w' || k === 'h') { const now = toMm(m[k]); if (now < 1e-3 || n <= 0) return fill(); const r = n / now, a = ui.prop || k === 'w' ? r : 1, b = ui.prop || k === 'h' ? r : 1; transform(inF(F, z => [z[0] * a, z[1] * b])); }
    else if (k === 'len') { if (n <= 0) return fill(); const r = toCm(n) / m.line.len; transform(z => [z[0] * r, z[1] * r]); } else if (k === 'lang') transform(z => rot(z, -(n - m.line.ang) * DEG)); else if (k === 'turn') { if (n) transform(z => rot(z, -n * DEG)); }
    else if (k === 'x' || k === 'y') { const s = k === 'y' && F.finger ? -1 : 1, e = toCm(n) - m.at[+(k === 'y')], w = outFrame(k === 'x' ? [e, 0] : [0, e * s], F), c = S.walk(m.c, w[0], w[1]); c ? transform(asIs, c) : fill(); }
    else if (k === 'lw') { A.change('width', clamp(toCm(n), .02, 3), true); fill(); }
    else { const g = A.byId.get([...A.picked()][0]), o = g?.rp; if (!o) return; if (k === 'rby') { const P = A.ink.build(kid(g, 1)); if (v === 'gap') o.gap = Math.max(.2, +toMm(P.len / Math.max(1, kid(g, 1).closed ? o.n : o.n - 1)).toFixed(2)); else o.n = Math.max(1, g.kids.filter(x => x.role === 3).length); o.by = v; } if (k === 'rn') o.n = clamp(Math.round(n), 1, 400); if (k === 'rgap') o.gap = clamp(n, .2, 100); if (k === 'ra') o.a = clamp(n / 100, .05, 5); if (k === 'rb') o.b = clamp(n / 100, .05, 5); if (k === 'rrot') o.rot = n; if (k === 'rang') o.ang = clamp(n, -360, 360); regen(g); A.reflow(); A.commit(); fill(); }
  }
  function act(a) {
    if (a === 'box') { ui.box = ui.box ? 0 : 1; again(); } if (a === 'ink' || a === 'guide') { ui.guide = +(a === 'guide'); again(); } if (a === 'clear') { ruler = null; bar(); A.wake(); }
    const one = A.chosen()[0];
    if (a === 'corner' || a === 'smooth') { const p = A.act(), n = p.s.nodes[p.i]; n.c = a === 'corner'; delete n.ho; delete n.hi; delete n.split; A.touch([p.s]); settle([p.s]); A.commit(); fill(); }
    if (a === 'apart') { const g = A.byId.get([...A.picked()][0]); g.kids = g.kids.filter(k => k.role === 3 || !k.role); for (const k of g.kids) delete k.role; delete g.rp; A.reflow(); A.commit(); fill(); }
    if (a === 'axis') { setAxis(one.axis ? null : one); A.reflow(); A.commit(); fill(); bar(); }
    if (a === 'toguide') { A.detach(one); one.guide = true; one.fill = false; one.width = .02; one.taper = 0; one.name = undefined; guideGroup().kids.push(one); A.pickNodes([one.id]); A.commit(); fill(); }
    if (a === 'flip') { const T = A.tops().filter(n => !n.guide), ids = []; const R = reflector(); for (const t of T) { const c = cloneTree(t); let ok = true; leaves(c).forEach(s => { const m = mirrored(s, R); if (!m) ok = false; else s.nodes = m.nodes; }); if (!ok) { say('The mirrored copy does not fit on the skin there.'); continue; } c.name = c.kids && c.name ? c.name + ' mirrored' : undefined; const g = A.parentOf.get(t); g.kids.splice(g.kids.indexOf(t) + 1, 0, c); ids.push(c.id); } if (ids.length) { A.reflow(); A.pickNodes(ids); A.commit(); } }
  }
  for (const host of [opt, props, menu]) {
    host.addEventListener('change', e => { const k = e.target.dataset.k; if (k) set(k, e.target); });
    host.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.shape) { ui.shape = +b.dataset.shape; again(); } else if (b.dataset.a) act(b.dataset.a); });
    host.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
  }
  $('snapBtn').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; if (!menu.hidden) { snapMenu(); const b = $('snapBtn').getBoundingClientRect(); menu.style.left = Math.min(b.left, innerWidth - 316) + 'px'; menu.style.top = b.bottom + 6 + 'px'; menu.style.maxHeight = innerHeight - b.bottom - 20 + 'px'; } };
  addEventListener('pointerdown', e => { if (!menu.hidden && !e.target.closest('#snapPop,#snapBtn')) menu.hidden = true; });
  $('repeat').onclick = repeat;

  // ---------- drawn over both views, never into the ink
  function overlay(cx, side, at, k) {
    const poly = (P, col, w, dash) => { let on = false, last = null; cx.beginPath(); for (const q of P) { if (side === 'R' && !A.front(q)) { on = false; last = q; continue; } if (side === 'L' && last && last.isl !== q.isl) on = false; const [x, y] = at(q); on ? cx.lineTo(x, y) : cx.moveTo(x, y); on = true; last = q; } cx.setLineDash([]); cx.lineWidth = w + 1.8; cx.strokeStyle = '#ffffffa0'; cx.stroke(); cx.setLineDash(dash || []); cx.lineWidth = w; cx.strokeStyle = col; cx.stroke(); cx.setLineDash([]); };
    for (const g of A.guides()) poly(A.ink.path(g), g.axis ? PINK : TEAL, g.axis ? 1.8 : 1.3, g.axis ? null : [7, 5]);
    const hv = A.hover(), t = A.tool(), q0 = d ? d.b : hv?.q;
    if (ui.snap && ui.snapGrid && q0 && ['line', 'shape', 'pen', 'measure', 'move'].includes(t)) {
      const F = frameOf(q0), st = toCm(ui.grid), n = 6, v = inFrame([q0.u - F.o[0], q0.v - F.o[1]], F), i0 = Math.round(v[0] / st), j0 = Math.round(v[1] / st);
      if (st * k(q0) > 5) { cx.lineWidth = 1; cx.strokeStyle = '#00808a70'; for (const flip of [0, 1]) for (let i = -n; i <= n; i++) { let on = false; cx.beginPath(); for (let j = -n; j <= n; j++) { const c = outFrame([(i0 + (flip ? j : i)) * st, (j0 + (flip ? i : j)) * st], F), q = surf.fromUv(F.o[0] + c[0], F.o[1] + c[1]); if (!q || q.isl !== q0.isl || (side === 'R' && !A.front(q))) { on = false; continue; } const [x, y] = at(q); on ? cx.lineTo(x, y) : cx.moveTo(x, y); on = true; } cx.stroke(); } }
    }
    if (snapAt && (side === 'L' || A.seen(snapAt.q))) { const [x, y] = at(snapAt.q); cx.beginPath(); cx.moveTo(x - 7, y); cx.lineTo(x + 7, y); cx.moveTo(x, y - 7); cx.lineTo(x, y + 7); cx.lineWidth = 4; cx.strokeStyle = '#fff'; cx.stroke(); cx.lineWidth = 2; cx.strokeStyle = TEAL; cx.stroke(); }
    if (d && d.t === 'line' && ui.guide && A.draft()) poly(A.ink.path(A.draft()), TEAL, 1.5, [7, 5]);
    if (ruler) { const w = S.way(ruler.a, ruler.b), P = []; if (w) for (let i = 0; i <= 40; i++) { const q = S.walk(ruler.a, w.x * i / 40, w.y * i / 40); if (q) P.push(q); } if (P.length > 1) { poly(P, VIOLET, 2); if (!d) { const flat = Math.hypot(w.x, w.y), q = P[P.length >> 1]; if (side === 'L' || A.seen(q)) tag(cx, at(q)[0], at(q)[1] - 24, `${f1(toMm(w.len))} mm` + (Math.abs(flat - w.len) > .03 * w.len && toMm(Math.abs(flat - w.len)) > .15 ? ` on skin, ${f1(toMm(flat))} on the flat stencil` : '')); } for (const q of [ruler.a, ruler.b]) if (side === 'L' || A.seen(q)) { const [x, y] = at(q); cx.beginPath(); cx.arc(x, y, 4, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = VIOLET; cx.stroke(); } } }
    if (d && d.side === side && d.xy && label) tag(cx, d.xy[0], d.xy[1] - 26, label + (snapAt ? `   ${snapAt.kind}` : ''));
    if (box && box.side === side) { cx.beginPath(); cx.rect(box.x, box.y, box.x1 - box.x, box.y1 - box.y); cx.fillStyle = '#6d4df022'; cx.fill(); cx.lineWidth = 1.4; cx.strokeStyle = VIOLET; cx.setLineDash([5, 4]); cx.stroke(); cx.setLineDash([]); }
  }
  function tag(cx, x, y, t) { cx.font = '600 13px Archivo,Arial,sans-serif'; const w = cx.measureText(t).width + 14; cx.fillStyle = '#1d1a1de8'; cx.beginPath(); cx.roundRect(x - w / 2, y - 12, w, 23, 6); cx.fill(); cx.fillStyle = '#f1ebe4'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(t, x, y); cx.textBaseline = 'alphabetic'; }

  // Moving a drawing: the point you hold it by (or its middle) is what snaps
  function holdSnap(items, a, q, side) {
    if (!ui.snap) return q; if (!items.holds) { let b = null, bd = 8 / A.pxPerCm(side, a.p); for (const it of items) for (const n of it.from) { const e = n.p.distanceTo(a.p); if (e < bd) { bd = e; b = surf.closest(n.p, n.n); } } items.holds = [b, measure().c || A.centre()].filter(Boolean); items.skip = new Set(items.map(i => i.s.id)); }
    for (const h of items.holds) { if (h.isl !== a.isl || q.isl !== a.isl) continue; const want = surf.fromUv(h.u + q.u - a.u, h.v + q.v - a.v); if (!want || want.isl !== a.isl) continue; const s = snap(want, side, { skip: items.skip }); if (s !== want && s.isl === a.isl) return surf.fromUv(a.u + s.u - h.u, a.v + s.v - h.v) || q; }
    return q;
  }
  return { down, move, up, pressBox, snap, holdSnap, slide, turn, pull, twins, drafts, hidden, restyle, settle, overlay, nudge, transform, measure, refresh() { bar(); fill(); }, clear() { snapAt = null; }, axis, setAxis, fingerGuide, repeat, regen, act, mirrored, reflector, set, apply, frameOf, get ruler() { return ruler; }, tag, get busy() { return !!(d || box); } };
}
