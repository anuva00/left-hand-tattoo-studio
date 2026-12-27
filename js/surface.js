// The hand surface: loading, picking in 3D and in the flat unwrap, and projecting points back onto the skin.
// All positions are in centimetres.
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

// The offline build carries its files inside the page; otherwise they load from assets/.
export const asset = n => globalThis.__assets?.[n] || 'assets/' + n;

export async function loadSurface(progress) {
  const meta = await (await fetch(asset('hand.json'))).json();
  const buf = Uint8Array.from(atob(meta.mesh), c => c.charCodeAt(0)).buffer;   // packed mesh, base64 inside the json
  progress && progress();
  const { verts: V, tris: T, lo, hi, cm } = meta;
  let o = 0;
  const take = (C, n) => { const a = new C(buf.slice(o, o + n * C.BYTES_PER_ELEMENT)); o += n * C.BYTES_PER_ELEMENT; return a; };
  const qp = take(Uint16Array, V * 3), qn = take(Int16Array, V * 3), qt = take(Int16Array, V * 3), qu = take(Uint16Array, V * 2);
  const index = take(Uint16Array, T * 3), ao = take(Uint8Array, V), thick = take(Uint8Array, V), triIsl = take(Uint8Array, T);
  const pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), uv = new Float32Array(V * 2), isl = new Uint8Array(V);
  for (let i = 0; i < V; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = lo[k] + qp[i * 3 + k] / 65535 * (hi[k] - lo[k]); nor[i * 3 + k] = qn[i * 3 + k] / 32767; }
    uv[i * 2] = qu[i * 2] / 65535 * cm[0]; uv[i * 2 + 1] = qu[i * 2 + 1] / 65535 * cm[1];
  }
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) isl[index[t * 3 + k]] = triIsl[t];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('tangent', new THREE.BufferAttribute(qt, 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('ao', new THREE.BufferAttribute(ao, 1, true));
  geo.setAttribute('thick', new THREE.BufferAttribute(thick, 1, true));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  const bvh = new MeshBVH(geo, { maxLeafSize: 6 });   // reorders the index, so everything below is built after it
  return new Surface(geo, bvh, cm, pos, nor, uv, isl, index, meta.pads);
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();

class Surface {
  constructor(geo, bvh, cm, pos, nor, uv, isl, index, pads) {
    Object.assign(this, { pads, geo, bvh, cm, pos, nor, uv, isl, index });
    this.tris = index.length / 3;
    this.faceN = new Float32Array(this.tris * 3);
    for (let t = 0; t < this.tris; t++) {
      this.tri(t, _a, _b, _c); _b.sub(_a); _c.sub(_a); _b.cross(_c).normalize();
      this.faceN.set([_b.x, _b.y, _b.z], t * 3);
    }
    this.buildUvGrid(); this.buildBorder();
  }
  tri(t, a, b, c) {
    const { pos, index } = this;
    a.fromArray(pos, index[t * 3] * 3); b.fromArray(pos, index[t * 3 + 1] * 3); c.fromArray(pos, index[t * 3 + 2] * 3);
  }
  buildUvGrid() {
    const g = this.g = { s: .2 }; g.w = Math.ceil(this.cm[0] / g.s); g.h = Math.ceil(this.cm[1] / g.s);
    const { uv, index } = this, count = new Uint32Array(g.w * g.h + 1);
    const cells = (t, f) => {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let k = 0; k < 3; k++) { const i = index[t * 3 + k] * 2; x0 = Math.min(x0, uv[i]); x1 = Math.max(x1, uv[i]); y0 = Math.min(y0, uv[i + 1]); y1 = Math.max(y1, uv[i + 1]); }
      for (let y = Math.max(0, y0 / g.s | 0); y <= Math.min(g.h - 1, y1 / g.s | 0); y++) for (let x = Math.max(0, x0 / g.s | 0); x <= Math.min(g.w - 1, x1 / g.s | 0); x++) f(y * g.w + x);
    };
    for (let t = 0; t < this.tris; t++) cells(t, c => count[c + 1]++);
    for (let i = 0; i < g.w * g.h; i++) count[i + 1] += count[i];
    const at = count.slice(), list = new Uint32Array(count[g.w * g.h]);
    for (let t = 0; t < this.tris; t++) cells(t, c => { list[at[c]++] = t; });
    g.start = count; g.list = list;
  }
  buildBorder() {
    // Edges used once are the rim of each flat panel.
    const seen = new Map(), { index } = this;
    for (let t = 0; t < this.tris; t++) for (let k = 0; k < 3; k++) {
      const a = index[t * 3 + k], b = index[t * 3 + (k + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a;
      if (seen.has(key)) seen.set(key, -1); else seen.set(key, t * 3 + k);
    }
    this.border = []; this.rim = new Map();
    for (const e of seen.values()) if (e >= 0) {
      const t = e / 3 | 0, k = e % 3; this.border.push(index[t * 3 + k], index[t * 3 + (k + 1) % 3]);
      if (!this.rim.has(t)) this.rim.set(t, []); this.rim.get(t).push(k);
    }
  }
  // point on triangle t with weights -> full surface sample
  sample(t, w0, w1, w2) {
    const { index, pos, nor, uv, isl } = this, a = index[t * 3], b = index[t * 3 + 1], c = index[t * 3 + 2];
    const m = (A, s, k) => A[a * s + k] * w0 + A[b * s + k] * w1 + A[c * s + k] * w2;
    const n = new THREE.Vector3(m(nor, 3, 0), m(nor, 3, 1), m(nor, 3, 2)).normalize();
    return { p: new THREE.Vector3(m(pos, 3, 0), m(pos, 3, 1), m(pos, 3, 2)), n, u: m(uv, 2, 0), v: m(uv, 2, 1), isl: isl[a], t };
  }
  fromUv(u, v) {
    const g = this.g, x = u / g.s | 0, y = v / g.s | 0;
    if (u < 0 || v < 0 || x >= g.w || y >= g.h) return null;
    const { uv, index } = this, c = y * g.w + x;
    for (let i = g.start[c]; i < g.start[c + 1]; i++) {
      const t = g.list[i], a = index[t * 3] * 2, b = index[t * 3 + 1] * 2, d = index[t * 3 + 2] * 2;
      const ax = uv[a], ay = uv[a + 1], bx = uv[b] - ax, by = uv[b + 1] - ay, cx = uv[d] - ax, cy = uv[d + 1] - ay, det = bx * cy - by * cx;
      const w1 = ((u - ax) * cy - (v - ay) * cx) / det, w2 = (bx * (v - ay) - by * (u - ax)) / det;
      if (w1 >= -1e-4 && w2 >= -1e-4 && w1 + w2 <= 1.0001) return this.sample(t, 1 - w1 - w2, w1, w2);
    }
    return null;
  }
  fromPoint(t, p) {
    this.tri(t, _a, _b, _c);
    THREE.Triangle.getBarycoord(p, _a, _b, _c, _q);
    return this.sample(t, _q.x, _q.y, _q.z);
  }
  fromRay(ray) {
    const h = this.bvh.raycastFirst(ray, THREE.FrontSide);
    return h ? this.fromPoint(h.faceIndex, h.point) : null;
  }
  // Closest skin point whose surface faces roughly the same way as n, so a line never jumps to the next finger.
  closest(p, n) {
    let best = Infinity, bt = -1; const bp = new THREE.Vector3(), N = this.faceN;
    this.bvh.shapecast({
      boundsTraverseOrder: b => b.distanceToPoint(p),
      intersectsBounds: (b, leaf, score) => score < best,
      intersectsTriangle: (tri, t) => {
        if (n && N[t * 3] * n.x + N[t * 3 + 1] * n.y + N[t * 3 + 2] * n.z < .15) return false;
        tri.closestPointToPoint(p, _p); const d = _p.distanceTo(p);
        if (d < best) { best = d; bt = t; bp.copy(_p); }
        return false;
      }
    });
    if (bt < 0) return n ? this.closest(p, null) : null;
    return this.fromPoint(bt, bp);
  }
  // Triangles touching a sphere and facing along n
  near(c, r, n, minDot, visit) {
    const N = this.faceN, s = _s.set(c, r);
    this.bvh.shapecast({
      intersectsBounds: b => b.intersectsSphere(s),
      intersectsTriangle: (tri, t) => {
        if (N[t * 3] * n.x + N[t * 3 + 1] * n.y + N[t * 3 + 2] * n.z < minDot) return false;
        tri.closestPointToPoint(c, _p); if (_p.distanceToSquared(c) <= r * r) visit(t);
        return false;
      }
    });
  }
}
const _s = new THREE.Sphere();
