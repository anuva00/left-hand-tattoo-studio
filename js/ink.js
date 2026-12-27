// Lines stay as editable curves. Each one is painted into the skin texture by measuring real distance on the
// hand (in cm), so widths are true on every finger and a line runs cleanly across the join between the panels.
import * as THREE from 'three';

let nextId = 1;
export const INKS = ['black', 'grey', 'red', 'blue'];

export function makeStroke(nodes, style) {
  return { id: nextId++, name: style.name, nodes, width: style.width, taper: style.taper, gap: style.gap, ink: style.ink, closed: !!style.closed, fill: !!style.fill, ...(style.sheet ? { sheet: true } : {}), ...(style.guide ? { guide: true } : {}) };
}
// A group is a node with kids. Kids are kept in paint order, back to front.
export const makeGroup = (name, kids = []) => ({ id: nextId++, name, kids, open: true });
export const cloneNode = n => ({ p: n.p.clone(), n: n.n.clone(), w: n.w, c: n.c, ...(n.ho ? { ho: n.ho.clone() } : {}), ...(n.hi ? { hi: n.hi.clone() } : {}), ...(n.split ? { split: true } : {}) });
export const cloneStroke = s => ({ ...s, id: nextId++, nodes: s.nodes.map(cloneNode) });
export const cloneTree = n => n.kids ? { ...n, id: nextId++, ...(n.rp ? { rp: { ...n.rp } } : {}), kids: n.kids.map(cloneTree) } : cloneStroke(n);
export const leaves = (n, out = []) => { if (n.kids) n.kids.forEach(k => leaves(k, out)); else out.push(n); return out; };

// Extra marks a line can carry, all optional so files go both ways between versions:
//   sheet  its curve is worked out on the unwrapped sheet, so "straight" is exact there and runs on over the finger cuts (sh)
//   guide  a construction line: shown on screen, never inked or exported. Saved as hidden (h), so older versions never ink it (gd, and gh if really hidden)
//   axis   the guide that symmetry mirrors across (ax)
//   rp     on a group: its drawings repeat along a line, with these settings; role 1 = that line, role 2 = what is repeated (ro)
// Saved form. A group is { nm, k: [...] }; a line is { nm, w, t, g, i, c, f, n: [[x,y,z, nx,ny,nz, width, corner], ...] }.
const hv = v => v ? [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)] : 0;       // a direction handle, or 0 for automatic
const flags = s => ({ ...(s.name ? { nm: s.name } : {}), ...(s.hide || s.guide ? { h: 1 } : {}), ...(s.lock ? { l: 1 } : {}), ...(s.guide ? { gd: 1, ...(s.hide ? { gh: 1 } : {}), ...(s.axis ? { ax: 1 } : {}) } : {}), ...(s.sheet ? { sh: 1 } : {}), ...(s.role ? { ro: s.role } : {}), ...(s.rp ? { rp: s.rp } : {}) });
export const pack = L => L.map(s => s.kids ? { ...flags(s), o: +(s.open !== false), k: pack(s.kids) } : {
  ...flags(s), w: s.width, t: s.taper, g: s.gap, i: s.ink, c: +s.closed, f: +s.fill,
  n: s.nodes.map(a => [+a.p.x.toFixed(3), +a.p.y.toFixed(3), +a.p.z.toFixed(3), +a.n.x.toFixed(2), +a.n.y.toFixed(2), +a.n.z.toFixed(2), +(a.w ?? 1).toFixed(2), a.c ? 1 : 0, ...(a.ho || a.hi ? [hv(a.ho), hv(a.hi), a.split ? 1 : 0] : [])])
});
export function unpack(L, depth = 0) {
  if (!Array.isArray(L) || depth > 16) throw new Error('Not a design file');
  const num = (v, a, b, d) => Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d, out = [];
  for (const s of L) {
    if (!s || typeof s !== 'object') throw new Error('Not a design file');
    const base = { id: nextId++, name: typeof s.nm === 'string' && s.nm.trim() ? s.nm.slice(0, 80) : undefined, hide: s.gd ? !!s.gh : !!s.h, lock: !!s.l, ...(s.gd ? { guide: true, ...(s.ax ? { axis: true } : {}) } : {}), ...(s.sh ? { sheet: true } : {}), ...(s.ro === 1 || s.ro === 2 ? { role: s.ro } : {}) };
    if (Array.isArray(s.k)) { const g = { ...base, kids: unpack(s.k, depth + 1), open: s.o !== 0 }; if (s.rp && typeof s.rp === 'object') g.rp = { by: s.rp.by === 'gap' ? 'gap' : 'n', n: Math.round(num(s.rp.n, 1, 400, 8)), gap: num(s.rp.gap, .1, 100, 3), a: num(s.rp.a, .05, 5, 1), b: num(s.rp.b, .05, 5, 1), rot: s.rp.rot ? 1 : 0, ang: num(s.rp.ang, -360, 360, 0) }; out.push(g); continue; }
    if (!s.n.length) continue;
    out.push({
      ...base, width: num(s.w, .02, 3, .12), taper: num(s.t, 0, 1, 0), gap: num(s.g, 0, 1, 0), ink: INKS.includes(s.i) ? s.i : 'black', closed: !!s.c, fill: !!s.f,
      nodes: s.n.map(a => ({ p: new THREE.Vector3(num(a[0], -50, 50, 0), num(a[1], -50, 50, 0), num(a[2], -50, 50, 0)), n: new THREE.Vector3(num(a[3], -1, 1, 0), num(a[4], -1, 1, 0), num(a[5], -1, 1, 1)), w: num(a[6], .05, 3, 1), c: !!a[7], ...(Array.isArray(a[8]) ? { ho: new THREE.Vector3(num(a[8][0], -20, 20, 0), num(a[8][1], -20, 20, 0), num(a[8][2], -20, 20, 0)) } : {}), ...(Array.isArray(a[9]) ? { hi: new THREE.Vector3(num(a[9][0], -20, 20, 0), num(a[9][1], -20, 20, 0), num(a[9][2], -20, 20, 0)) } : {}), ...(a[10] ? { split: true } : {}) }))
    });
  }
  return out;
}

const cr = (a, b, c, d, t) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

// Segment i runs from node b to node c as a cubic Bezier with control points P1 and P2. A node's own direction
// handles (ho = out, hi = in, offsets from the point) are used when set; otherwise the neighbours shape the curve
// (Catmull-Rom), and at an open end or a corner the missing neighbour is extended as a parabola.
let SH = null; export const useSheet = surf => { SH = surf; };
const onSkin = n => n.q || (n.q = SH.closest(n.p, n.n));
// The same curve for a `sheet` line, in sheet centimetres from node i: { q, P1, P2, C, turn }, or null when there is no straight way
function ctlSheet(st, i) {
  const N = st.nodes, m = N.length, cl = st.closed && m > 2, get = i => cl ? N[(i + m) % m] : N[i], b = get(i), c = get(i + 1), qb = onSkin(b), qc = onSkin(c), S = SH.sheet, w = S.way(qb, qc); if (!w) return null;
  const C = [w.x, w.y], len = Math.hypot(...C), back = v => { const k = Math.cos(-w.turn), s = Math.sin(-w.turn); return [v[0] * k - v[1] * s, v[0] * s + v[1] * k]; }, lim = v => { const l = Math.hypot(...v), k = l > len * 1.6 ? len * 1.6 / l : 1; return [v[0] * k, v[1] * k]; };
  const a = b.c || b.ho ? null : get(i - 1), d = c.c || c.hi ? null : get(i + 2), wa = a && S.way(qb, onSkin(a)), wd = d && S.way(qc, onSkin(d));
  let A = wa ? lim([wa.x, wa.y]) : null, D = null; if (wd) { D = back(lim([wd.x, wd.y])); D = [D[0] + C[0], D[1] + C[1]]; }
  if (!A) A = lim(D ? [D[0] - 3 * C[0], D[1] - 3 * C[1]] : [-C[0], -C[1]]);
  if (!D) { D = wa ? [3 * C[0] + A[0] - C[0], 3 * C[1] + A[1] - C[1]] : [C[0], C[1]]; D = lim(D); D = [D[0] + C[0], D[1] + C[1]]; }
  const P1 = b.ho ? S.toSheet(qb, b.ho) : [(C[0] - A[0]) / 6, (C[1] - A[1]) / 6]; let P2; if (c.hi) { P2 = back(S.toSheet(qc, c.hi)); P2 = [P2[0] + C[0], P2[1] + C[1]]; } else P2 = [C[0] - D[0] / 6, C[1] - D[1] / 6];
  return { b, c, qb, qc, P1, P2, C, turn: w.turn, len };
}
export function ctl(st, i) {
  const N = st.nodes, m = N.length, cl = st.closed && m > 2, get = i => cl ? N[(i + m) % m] : N[i], b = get(i), c = get(i + 1), len = b.p.distanceTo(c.p);
  const A = new THREE.Vector3(), D = new THREE.Vector3(); let a = b.c ? null : get(i - 1), d = c.c ? null : get(i + 2);
  const lim = (V, from) => { V.sub(from); const l = V.length(); if (l > len * 1.6) V.multiplyScalar(len * 1.6 / l); return V.add(from); };
  if (a) lim(A.copy(a.p), b.p); if (d) lim(D.copy(d.p), c.p);
  if (!a) { d ? A.copy(b.p).sub(c.p).multiplyScalar(3).add(D) : A.copy(b.p).multiplyScalar(2).sub(c.p); lim(A, b.p); }
  if (!d) { a ? D.copy(c.p).sub(b.p).multiplyScalar(3).add(A) : D.copy(c.p).multiplyScalar(2).sub(b.p); lim(D, c.p); }
  const P1 = b.ho ? b.p.clone().add(b.ho) : c.p.clone().sub(A).multiplyScalar(1 / 6).add(b.p), P2 = c.hi ? c.p.clone().add(c.hi) : b.p.clone().sub(D).multiplyScalar(1 / 6).add(c.p);
  return { b, c, P1, P2, len };
}
// The two handle ends of node j as offsets from the point: { ho, hi }, either may be missing at an open end
export function handles(st, j) {
  const m = st.nodes.length, cl = st.closed && m > 2, n = st.nodes[j], out = {}; if (m < 2) return out;
  if (st.sheet) {
    const a = cl || j < m - 1 ? ctlSheet(st, j) : null, b = cl || j > 0 ? ctlSheet(st, (j - 1 + m) % m) : null, S = SH.sheet;
    if (a) out.ho = S.toSpace(a.qb, ...a.P1); if (b) { const x = b.P2[0] - b.C[0], y = b.P2[1] - b.C[1], c = Math.cos(b.turn), s = Math.sin(b.turn); out.hi = S.toSpace(b.qc, x * c - y * s, x * s + y * c); }
    if ((a || !(cl || j < m - 1)) && (b || !(cl || j > 0))) return out;
  }
  if (cl || j < m - 1) out.ho = ctl(st, j).P1.sub(n.p); if (cl || j > 0) out.hi = ctl(st, (j - 1 + m) % m).P2.sub(n.p);
  return out;
}
// Evaluate the curve on the skin: [{p,n,u,v,isl,s,r}]
export function trace(surf, st, raw) {
  const N = st.nodes, m = N.length, out = [];
  if (m === 1) { const q = surf.closest(N[0].p, N[0].n); q.s = 0; q.w = 1; q.r = st.width / 2; q.k = 0; q.f = 0; return Object.assign([q], { len: 0 }); }
  const cl = st.closed && m > 2, segs = cl ? m : m - 1;
  for (let i = 0; i < segs; i++) {
    const F = st.sheet && !raw ? ctlSheet(st, i) : null;
    if (F) {
      const { b, c, qb, P1, P2, C } = F, k = Math.max(1, Math.ceil(Math.max(F.len, (Math.hypot(...P1) + Math.hypot(P2[0] - P1[0], P2[1] - P1[1]) + Math.hypot(C[0] - P2[0], C[1] - P2[1])) * .9) / .085)), here = []; let ok = true;
      for (let j = 0; j < k + (i === segs - 1 ? 1 : 0); j++) {
        const t = j / k, u = 1 - t, x = 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * C[0], y = 3 * u * u * t * P1[1] + 3 * u * t * t * P2[1] + t * t * t * C[1], q = surf.sheet.walk(qb, x, y); if (!q) { ok = false; break; }
        q.w = (b.w ?? 1) * (1 - t) + (c.w ?? 1) * t; q.k = i; q.f = t; here.push(q);
      }
      if (ok) { out.push(...here); continue; }
    }
    const { b, c, P1, P2, len } = ctl(st, i), k = raw ? 1 : Math.max(1, Math.ceil(Math.max(len, (b.p.distanceTo(P1) + P1.distanceTo(P2) + P2.distanceTo(c.p)) * .8) / .085));
    for (let j = 0; j < k + (i === segs - 1 ? 1 : 0); j++) {
      const t = j / k, u = 1 - t, p = b.p.clone().multiplyScalar(u * u * u).addScaledVector(P1, 3 * u * u * t).addScaledVector(P2, 3 * u * t * t).addScaledVector(c.p, t * t * t);
      const n = b.n.clone().lerp(c.n, t).normalize(), q = surf.closest(p, n);
      q.w = (b.w ?? 1) * (1 - t) + (c.w ?? 1) * t; q.k = i; q.f = t; out.push(q);
    }
  }
  let s = 0; out[0].s = 0;
  for (let i = 1; i < out.length; i++) { s += out[i].p.distanceTo(out[i - 1].p); out[i].s = s; }
  const tl = Math.min(s * .5, .2 + st.taper * Math.min(s * .5, 6));
  for (const q of out) {
    let k = 1;
    if (!cl && st.taper > 0) { const e = Math.min(1, Math.min(q.s, s - q.s) / tl); k = 1 - st.taper * (1 - Math.sin(e * Math.PI / 2)); }
    q.r = Math.max(.006, st.width / 2 * q.w * k);
  }
  out.len = s; return out;
}

const VS = `precision highp float;
in vec3 position; in vec2 uv; in vec3 a; in vec3 b; in vec2 r; uniform vec2 cm;
out vec3 vP; flat out vec3 vA; flat out vec3 vB; flat out vec2 vR; out vec2 vL;
void main(){ vP=position; vA=a; vB=b; vR=r; vL=r; gl_Position=vec4(uv/cm*2.-1.,0.,1.); }`;
const FS_LINE = `precision highp float;
in vec3 vP; flat in vec3 vA; flat in vec3 vB; flat in vec2 vR; uniform float grow,aa; uniform vec4 ink; out vec4 o;
void main(){ vec3 d=vB-vA; float t=clamp(dot(vP-vA,d)/max(dot(d,d),1e-9),0.,1.);
 float e=distance(vP,vA+d*t)-mix(vR.x,vR.y,t)-grow, c=clamp(.5-e/aa,0.,1.); if(c<=0.) discard; o=ink*c; }`;
// The outline of a filled shape is handed over as a texture (one point per texel, POLY_W to a row), so it can have as
// many points as the artwork needs. Even-odd counting, so an outline that runs out to a hole and back cuts that hole.
// z = 1 marks an edge that is such a cut (walked once each way): it is counted but is not an edge of the shape, so no soft rim there.
const POLY_W = 1024, POLY_MAX = 8192;
const FS_FILL = `precision highp float; precision highp sampler2D;
in vec2 vL; uniform sampler2D poly; uniform int count; uniform float grow,aa; uniform vec4 ink; out vec4 o;
vec3 at(int i){ return texelFetch(poly,ivec2(i%${POLY_W},i/${POLY_W}),0).xyz; }
void main(){ float d=1e9,s=1.; vec2 pj=at(count-1).xy; for(int i=0;i<count;i++){ vec3 t=at(i); vec2 pi=t.xy,e=pj-pi,w=vL-pi,b=w-e*clamp(dot(w,e)/max(dot(e,e),1e-9),0.,1.);
  if(t.z<.5) d=min(d,dot(b,b)); bvec3 k=bvec3(vL.y>=pi.y,vL.y<pj.y,e.x*w.y>e.y*w.x); if(all(k)||all(not(k))) s=-s; pj=pi; }
 float c=clamp(.5-(s*sqrt(d)-grow)/aa,0.,1.); if(c<=0.) discard; o=ink*c; }`;
const INKV = { black: [1, 0, 0, 0], grey: [.42, 0, 0, 0], red: [0, 1, 0, 0], blue: [0, 0, 1, 0] };

export class InkLayer {
  constructor(renderer, surf, width) {
    this.r = renderer; this.surf = surf; this.cm = new THREE.Vector2(...surf.cm);
    this.w = width; this.h = Math.round(width * surf.cm[1] / surf.cm[0]); this.aa = 1.5 * surf.cm[0] / width;
    this.rt = new THREE.WebGLRenderTarget(this.w, this.h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.rt.texture.anisotropy = 8;
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.cam = new THREE.Camera(); this.items = new Map();
  }
  get texture() { return this.rt.texture; }
  mat(fs, erase, ink, grow, extra) {
    return new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true,
      blending: THREE.CustomBlending, blendEquation: erase ? THREE.AddEquation : THREE.MaxEquation, blendSrc: erase ? THREE.ZeroFactor : THREE.OneFactor, blendDst: erase ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
      uniforms: { cm: { value: this.cm }, aa: { value: this.aa }, grow: { value: grow }, ink: { value: new THREE.Vector4(...(erase ? [1, 1, 1, 1] : INKV[ink])) }, ...extra }
    });
  }
  geometry(tris, put) {
    const { index, pos, uv, rim } = this.surf, F = 13, n = tris.reduce((s, t) => s + 3 + 6 * (rim.get(t[0])?.length || 0), 0), D = new Float32Array(n * F);
    let o = 0; const pad = 3 * this.cm.x / this.w;
    const vert = (i, ex, ey, extra) => {
      D[o] = pos[i * 3]; D[o + 1] = pos[i * 3 + 1]; D[o + 2] = pos[i * 3 + 2]; D[o + 3] = uv[i * 2] + ex; D[o + 4] = uv[i * 2 + 1] + ey; put(D, o + 5, extra, D[o], D[o + 1], D[o + 2], uv[i * 2], uv[i * 2 + 1]); o += F;
    };
    for (const e of tris) {
      const t = e[0]; for (let k = 0; k < 3; k++) vert(index[t * 3 + k], 0, 0, e[1]);
      const R = rim.get(t);   // bleed a few pixels past the panel edge so no gap shows at the join
      if (R) for (const k of R) {
        const i = index[t * 3 + k], j = index[t * 3 + (k + 1) % 3], dx = uv[j * 2] - uv[i * 2], dy = uv[j * 2 + 1] - uv[i * 2 + 1], l = Math.hypot(dx, dy) || 1, ex = dy / l * pad, ey = -dx / l * pad;
        vert(i, 0, 0, e[1]); vert(j, 0, 0, e[1]); vert(j, ex, ey, e[1]); vert(i, 0, 0, e[1]); vert(j, ex, ey, e[1]); vert(i, ex, ey, e[1]);
      }
    }
    const g = new THREE.BufferGeometry(), ib = new THREE.InterleavedBuffer(D, F);
    [['position', 3, 0], ['uv', 2, 3], ['a', 3, 5], ['b', 3, 8], ['r', 2, 11]].forEach(([k, s, f]) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(ib, s, f)));
    return g;
  }
  build(st, raw) {
    this.drop(st.id);
    const surf = this.surf, path = trace(surf, st, raw), grp = [], mid = new THREE.Vector3(), nm = new THREE.Vector3(), list = [];
    const S = path.length === 1 ? [[path[0], path[0]]] : path.slice(1).map((q, i) => [path[i], q]);
    for (const sg of S) {
      const [a, b] = sg, L = a.p.distanceTo(b.p); mid.copy(a.p).add(b.p).multiplyScalar(.5); nm.copy(a.n).add(b.n).normalize();
      surf.near(mid, L / 2 + Math.max(a.r, b.r) + st.gap + this.aa, nm, .05, t => list.push([t, sg]));
    }
    const line = this.geometry(list, (D, o, [a, b]) => { D[o] = a.p.x; D[o + 1] = a.p.y; D[o + 2] = a.p.z; D[o + 3] = b.p.x; D[o + 4] = b.p.y; D[o + 5] = b.p.z; D[o + 6] = a.r; D[o + 7] = b.r; });
    let fill = null, fu = null;
    if (st.fill && path.length > 3) {
      const c = new THREE.Vector3(), n = new THREE.Vector3(); path.forEach(q => { c.add(q.p); n.add(q.n); }); c.multiplyScalar(1 / path.length); n.normalize();
      const x = new THREE.Vector3().crossVectors(Math.abs(n.y) < .9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), n).normalize(), y = new THREE.Vector3().crossVectors(n, x);
      const one = path.every(q => q.isl === path[0].isl), xy = q => one ? new THREE.Vector2(q.u, q.v) : new THREE.Vector2(q.p.clone().sub(c).dot(x), q.p.clone().sub(c).dot(y));
      let P = path; if (P.length > POLY_MAX) P = Array.from({ length: POLY_MAX }, (_, i) => path[Math.floor(i * path.length / POLY_MAX)]);
      const poly = P.map(xy), rad = path.reduce((m, q) => Math.max(m, q.p.distanceTo(c)), 0) + st.gap + .1, tl = [];
      const rows = Math.ceil(P.length / POLY_W), data = new Float32Array(POLY_W * rows * 4); poly.forEach((v, i) => { data[i * 4] = v.x; data[i * 4 + 1] = v.y; });
      { const N = st.nodes, m = N.length, key = (a, b) => [a.p.x, a.p.y, a.p.z, b.p.x, b.p.y, b.p.z].map(v => Math.round(v * 2e4)).join(), seen = new Set(), cut = new Set();
        for (let i = 0; i < m; i++) seen.add(key(N[i], N[(i + 1) % m])); for (let i = 0; i < m; i++) if (seen.has(key(N[(i + 1) % m], N[i]))) cut.add(i);
        if (cut.size && P === path) P.forEach((q, i) => { const prev = P[(i + P.length - 1) % P.length]; if (cut.has(q.f > 0 ? q.k : prev.k)) data[i * 4 + 2] = 1; }); }
      const tex = new THREE.DataTexture(data, POLY_W, rows, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      fu = { poly: { value: tex }, count: { value: P.length } };
      surf.near(c, rad, n, -.2, t => { if (!one || surf.isl[surf.index[t * 3]] === path[0].isl) tl.push([t, 0]); });
      fill = this.geometry(tl, (D, o, _, px, py, pz, u, v) => { if (one) { D[o + 6] = u; D[o + 7] = v; } else { mid.set(px, py, pz).sub(c); D[o + 6] = mid.dot(x); D[o + 7] = mid.dot(y); } });
      path.poly = poly.map(v => [v.x, v.y]); path.inside = q => {
        let w; if (one) { if (q.isl !== path[0].isl) return false; w = [q.u, q.v]; } else { if (q.p.distanceTo(c) > rad || q.n.dot(n) < -.2) return false; const v = q.p.clone().sub(c); w = [v.dot(x), v.dot(y)]; }
        let k = false; const G = path.poly; for (let i = 0, j = G.length - 1; i < G.length; j = i++) if ((G[i][1] > w[1]) !== (G[j][1] > w[1]) && w[0] < (G[j][0] - G[i][0]) * (w[1] - G[i][1]) / (G[j][1] - G[i][1]) + G[i][0]) k = !k; return k;
      };
    }
    const add = (g, fs, erase, u) => { const m = new THREE.Mesh(g, this.mat(fs, erase, st.ink, erase ? st.gap : 0, u)); m.frustumCulled = false; grp.push(m); };
    if (st.gap > 0) { if (fill) add(fill, FS_FILL, true, fu); add(line, FS_LINE, true); }
    if (fill) add(fill, FS_FILL, false, fu); add(line, FS_LINE, false);
    this.items.set(st.id, { grp, path }); return path;
  }
  drop(id) { const e = this.items.get(id); if (e) { e.grp.forEach(m => { m.geometry.dispose(); m.material.uniforms.poly?.value.dispose(); m.material.dispose(); }); this.items.delete(id); } }
  path(st) { return (this.items.get(st.id) || { path: this.build(st) }).path; }
  sync(strokes) {
    const keep = new Set(strokes.map(s => s.id)); for (const id of [...this.items.keys()]) if (!keep.has(id)) this.drop(id);
    for (const s of strokes) if (!this.items.has(s.id)) this.build(s);
  }
  paint(strokes) {
    this.scene.children.length = 0; let k = 0;
    for (const s of strokes) for (const m of this.items.get(s.id).grp) { m.renderOrder = k++; this.scene.children.push(m); }
    const r = this.r; r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(); r.render(this.scene, this.cam); r.setRenderTarget(null);
  }
}

// ---- turning a freehand trail into a few movable points
export function fit(trail, smooth) {
  if (trail.length < 2) return trail.map(q => ({ p: q.p.clone(), n: q.n.clone(), w: 1 }));
  const step = .06, R = [trail[0]]; let last = trail[0];
  for (let i = 1; i < trail.length; i++) {
    let d = last.p.distanceTo(trail[i].p);
    while (d > step) { const t = step / d; last = { p: last.p.clone().lerp(trail[i].p, t), n: last.n.clone().lerp(trail[i].n, t).normalize(), w: last.w + (trail[i].w - last.w) * t }; R.push(last); d = last.p.distanceTo(trail[i].p); }
  }
  R.push(trail[trail.length - 1]);
  const sg = (.05 + smooth * .4) / step, rad = Math.ceil(sg * 2.5);
  const S = R.map((q, i) => {
    const p = new THREE.Vector3(), n = new THREE.Vector3(); let W = 0, w = 0; const k = Math.min(rad, i, R.length - 1 - i);
    for (let j = -k; j <= k; j++) { const g = Math.exp(-j * j / (2 * sg * sg)); p.addScaledVector(R[i + j].p, g); n.addScaledVector(R[i + j].n, g); w += R[i + j].w * g; W += g; }
    return { p: p.multiplyScalar(1 / W), n: n.normalize(), w: w / W };
  });
  const tol = .018 + smooth * .05, keep = new Set([0, S.length - 1]), st = [[0, S.length - 1]], ln = new THREE.Line3(), t = new THREE.Vector3();
  while (st.length) {
    const [a, b] = st.pop(); if (b - a < 2) continue; ln.set(S[a].p, S[b].p); let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) { ln.closestPointToPoint(S[i].p, true, t); const d = t.distanceTo(S[i].p); if (d > m) { m = d; k = i; } }
    if (m > tol || (b - a) * step > 2.6) { if (m <= tol) k = (a + b) >> 1; keep.add(k); st.push([a, k], [k, b]); }
  }
  return [...keep].sort((a, b) => a - b).map(i => S[i]);
}
