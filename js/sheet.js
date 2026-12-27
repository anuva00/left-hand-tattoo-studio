// Exact geometry on the unwrapped skin. The flat side is two panels (back and palm) cut along the sides of the fingers.
// Here a straight step on the sheet simply continues on the other panel when it reaches a cut, turned to match, so lines
// and shapes run around the side of a finger the same way on the flat side and on the 3D hand.
// A place on the skin is a surface sample { p, n, u, v, isl, t }; steps and offsets are in sheet centimetres, y up.
import * as THREE from 'three';

export function makeSheet(surf) {
  const { index, uv, pos, tris } = surf, near = new Int32Array(tris * 3).fill(-1);      // near[t*3+k]: the edge (t*3+k) on the other side of edge k -> k+1
  {
    const open = new Map(), rim = new Map(), at = i => Math.round(pos[i * 3] * 2e3) + ',' + Math.round(pos[i * 3 + 1] * 2e3) + ',' + Math.round(pos[i * 3 + 2] * 2e3);
    for (let e = 0; e < tris * 3; e++) { const t = e / 3 | 0, a = index[e], b = index[t * 3 + (e % 3 + 1) % 3], k = b * 65536 + a, o = open.get(k); if (o !== undefined) { near[e] = o; near[o] = e; open.delete(k); } else open.set(a * 65536 + b, e); }
    for (const e of open.values()) { const t = e / 3 | 0, a = at(index[e]), b = at(index[t * 3 + (e % 3 + 1) % 3]), o = rim.get(b + '|' + a); if (o !== undefined) { near[e] = o; near[o] = e; } else rim.set(a + '|' + b, e); }
  }
  const U = (t, k) => index[t * 3 + k] * 2;

  // From sample q go (x, y) on the sheet. Returns the sample there with `turn`, how far the sheet direction has rotated by
  // crossing cuts, and `len`, the length really covered on the skin. null when it runs off the wrist.
  function walk(q, x, y) {
    let t = q.t, u = q.u, v = q.v, turn = 0, from = -1, left = 1, len = 0, px = q.p.x, py = q.p.y, pz = q.p.z;
    const w = [0, 0, 0], d = [0, 0, 0];
    for (let guard = 0; guard < 3000; guard++) {
      const a = U(t, 0), b = U(t, 1), c = U(t, 2), ax = uv[a], ay = uv[a + 1], bx = uv[b] - ax, by = uv[b + 1] - ay, cx = uv[c] - ax, cy = uv[c + 1] - ay, det = bx * cy - by * cx;
      w[1] = ((u - ax) * cy - (v - ay) * cx) / det; w[2] = (bx * (v - ay) - by * (u - ax)) / det; w[0] = 1 - w[1] - w[2];
      d[1] = (x * cy - y * cx) / det; d[2] = (bx * y - by * x) / det; d[0] = -d[1] - d[2];
      let f = left, out = -1;                        // vertex k is opposite edge k+1
      for (let k = 0; k < 3; k++) { if (d[k] >= -1e-12 || (k + 1) % 3 === from) continue; const g = Math.max(0, w[k] / -d[k]); if (g < f) { f = g; out = (k + 1) % 3; } }
      for (let k = 0; k < 3; k++) w[k] = Math.max(0, w[k] + d[k] * f); const s = w[0] + w[1] + w[2]; w[0] /= s; w[1] /= s; w[2] /= s;
      const i = index[t * 3] * 3, j = index[t * 3 + 1] * 3, k3 = index[t * 3 + 2] * 3, nx = pos[i] * w[0] + pos[j] * w[1] + pos[k3] * w[2], ny = pos[i + 1] * w[0] + pos[j + 1] * w[1] + pos[k3 + 1] * w[2], nz = pos[i + 2] * w[0] + pos[j + 2] * w[1] + pos[k3 + 2] * w[2];
      len += Math.hypot(nx - px, ny - py, nz - pz); px = nx; py = ny; pz = nz;
      if (out < 0) return Object.assign(surf.sample(t, w[0], w[1], w[2]), { turn, len });
      left -= f; const o = near[t * 3 + out]; if (o < 0) return null;
      const g = w[(out + 1) % 3] / Math.max(1e-12, w[out] + w[(out + 1) % 3]), t2 = o / 3 | 0, k2 = o % 3, A = U(t2, (k2 + 1) % 3), B = U(t2, k2), eA = U(t, out), eB = U(t, (out + 1) % 3);
      u = uv[A] + (uv[B] - uv[A]) * g; v = uv[A + 1] + (uv[B + 1] - uv[A + 1]) * g;
      if (surf.isl[index[t * 3]] !== surf.isl[index[t2 * 3]] || Math.abs(uv[A] - uv[eA]) + Math.abs(uv[A + 1] - uv[eA + 1]) > 1e-5) {   // over a cut: turn the direction by the angle between the two copies of the edge
        const r = Math.atan2(uv[B + 1] - uv[A + 1], uv[B] - uv[A]) - Math.atan2(uv[eB + 1] - uv[eA + 1], uv[eB] - uv[eA]), cs = Math.cos(r), sn = Math.sin(r); [x, y] = [x * cs - y * sn, x * sn + y * cs]; turn += r;
      }
      t = t2; from = k2;
    }
    return null;
  }

  // Sheet directions as directions in space at a sample, and back: an offset that lies on the skin <-> [x, y] on the sheet
  const E1 = new THREE.Vector3(), E2 = new THREE.Vector3();
  function basis(q) {
    const t = q.t, a = U(t, 0), b = U(t, 1), c = U(t, 2), bx = uv[b] - uv[a], by = uv[b + 1] - uv[a + 1], cx = uv[c] - uv[a], cy = uv[c + 1] - uv[a + 1], det = bx * cy - by * cx;
    const i = index[t * 3] * 3, j = index[t * 3 + 1] * 3, k = index[t * 3 + 2] * 3, P = E1.set(pos[j] - pos[i], pos[j + 1] - pos[i + 1], pos[j + 2] - pos[i + 2]), Q = E2.set(pos[k] - pos[i], pos[k + 1] - pos[i + 1], pos[k + 2] - pos[i + 2]);
    return [P.clone().multiplyScalar(cy / det).addScaledVector(Q, -by / det), P.clone().multiplyScalar(-cx / det).addScaledVector(Q, bx / det)];
  }
  function toSheet(q, V) { const [X, Y] = basis(q), a = X.dot(X), b = X.dot(Y), c = Y.dot(Y), e = V.dot(X), f = V.dot(Y), det = a * c - b * b; return [(e * c - f * b) / det, (f * a - e * b) / det]; }
  const toSpace = (q, x, y) => { const [X, Y] = basis(q); return X.multiplyScalar(x).addScaledVector(Y, y); };

  // The straight way on the sheet from sample a to sample b, over cuts if need be: { x, y, turn, len }, or null if none is found.
  function solve(a, b, x, y) {
    let best = null, damp = 1;
    for (let i = 0; i < 28; i++) {
      const w = walk(a, x, y); if (!w) { x *= .6; y *= .6; continue; }
      const D = b.p.clone().sub(w.p), e = D.length(); if (!best || e < best.e) best = { x, y, turn: w.turn, len: w.len, e }; else if (e > best.e * 1.5) damp *= .6;
      if (e < 2e-4) break; let g = w.isl === b.isl ? [b.u - w.u, b.v - w.v] : null; if (!g || Math.hypot(...g) > e * 2.2 + .02) g = toSheet(w, D);
      const c = Math.cos(-w.turn) * damp, s = Math.sin(-w.turn) * damp; x += g[0] * c - g[1] * s; y += g[0] * s + g[1] * c; if (damp < .02) break;
    }
    return best && best.e < .004 ? best : null;
  }
  function way(a, b) {
    const d = a.p.distanceTo(b.p); if (d < 1e-6 && a.isl === b.isl) return { x: 0, y: 0, turn: 0, len: 0 };
    if (a.isl === b.isl) { const x = b.u - a.u, y = b.v - a.v, w = walk(a, x, y); if (w && w.isl === b.isl && w.p.distanceTo(b.p) < 2e-3) return { x, y, turn: w.turn, len: w.len }; }
    const g = toSheet(a, b.p.clone().sub(a.p)), l = Math.hypot(...g) || 1; let r = solve(a, b, g[0], g[1]); if (r && r.len < d * 1.6) return r;
    for (let k = 0; k < 8; k++) { const h = Math.atan2(g[1], g[0]) + k * Math.PI / 4, z = solve(a, b, Math.cos(h) * d * 1.45, Math.sin(h) * d * 1.45); if (z && (!r || z.len < r.len)) r = z; }   // round the other side of a finger
    return r;
  }

  // ---------- fingers: a centre line for each finger on each panel, from the finger pads that come with the hand
  // { name, isl, tip: [u, v], dir: [x, y] pointing to the tip, ang, len }. The line is fitted to the middle of the finger.
  const NAMES = ['Little finger', 'Ring finger', 'Middle finger', 'Index finger', 'Thumb'], fingers = [];
  surf.pads.forEach(([pu, pv, pa], i) => {
    const q = surf.fromUv(pu, pv); if (!q) return; const deep = surf.fromUv(pu - Math.cos(pa) * 2.4, pv - Math.sin(pa) * 2.4) || q;
    const over = s => { const o = s.p.clone().addScaledVector(s.n, -1.6), r = surf.closest(o, s.n.clone().negate()); return r; };
    for (const [side, a, b] of [['palm side', q, deep], ['back', over(q), over(deep)]]) {
      if (!a || !b || a.isl !== b.isl) continue; let ang = side === 'back' ? Math.atan2(a.v - b.v, a.u - b.u) : pa, o = [b.u, b.v];
      const in_ = (x, y) => { const s = surf.fromUv(x, y); return s && s.isl === a.isl; };
      for (let pass = 0; pass < 4; pass++) {
        const c = Math.cos(ang), s = Math.sin(ang), M = [];
        for (let k = -1.6; k <= 2.2; k += .2) { const x = o[0] + c * k, y = o[1] + s * k; if (!in_(x, y)) continue; let l = 0, r = 0; while (l < 2 && in_(x - s * (l + .03), y + c * (l + .03))) l += .03; while (r < 2 && in_(x + s * (r + .03), y - c * (r + .03))) r += .03; if (l + r < 1 || l + r > 2.9) continue; M.push([k, (l - r) / 2]); }
        if (M.length < 5) break; const m = M.length, mk = M.reduce((z, e) => z + e[0], 0) / m, md = M.reduce((z, e) => z + e[1], 0) / m, sl = M.reduce((z, e) => z + (e[0] - mk) * (e[1] - md), 0) / M.reduce((z, e) => z + (e[0] - mk) ** 2, 0);
        o = [o[0] + c * mk - s * md, o[1] + s * mk + c * md]; ang += Math.atan(sl);
      }
      const dir = [Math.cos(ang), Math.sin(ang)]; let e = 0; while (in_(o[0] + dir[0] * (e + .02), o[1] + dir[1] * (e + .02))) e += .02;
      const tip = [o[0] + dir[0] * e, o[1] + dir[1] * e]; fingers.push({ name: NAMES[i], side, isl: a.isl, tip, dir, ang, len: i === 4 ? 4.6 : i === 0 ? 5 : 6 });
    }
  });
  // Once round a finger from sample q, square to the direction ax: evenly spaced samples, or null when it does not come round
  function loop(q, ax, st = .05) {
    let c = q; const out = [q]; for (let i = 0; i < 260; i++) { const t = ax.clone().cross(c.n).normalize(), p = c.p.clone().addScaledVector(t, st); p.addScaledVector(ax, -p.clone().sub(q.p).dot(ax)); c = surf.closest(p, c.n); if (i > 20 && c.p.distanceTo(q.p) < st * .8) return out; out.push(c); } return null;
  }
  // Move each line from the middle of its panel to the true middle of the finger: in the plane through the finger's axis
  // and the middle of the nail, so the back line runs down from the nail and the palm line is straight opposite.
  const NAILS = [[1.24, 22.01], [6.02, 27.44], [13.56, 28.54], [20.1, 24.42], [22.91, 14.07]];
  for (let i = 0; i < NAILS.length; i++) {
    const palm = fingers.find(f => f.name === NAMES[i] && f.side !== 'back'), back = fingers.find(f => f.name === NAMES[i] && f.side === 'back'), nail = surf.fromUv(...NAILS[i]); if (!palm || !back || !nail) continue;
    const at = (f, k) => surf.fromUv(f.tip[0] - f.dir[0] * k, f.tip[1] - f.dir[1] * k), far = Math.min(back.len, palm.len) - 1.4, b1 = at(back, 1.4), b2 = at(back, far), p1 = at(palm, 1.4), p2 = at(palm, far); if (!b1 || !b2 || !p1 || !p2) continue;
    const ax = b1.p.clone().add(p1.p).sub(b2.p).sub(p2.p).normalize(), mid = q => { const l = loop(q, ax); return l && l.reduce((m, s) => m.add(s.p), new THREE.Vector3()).multiplyScalar(1 / l.length); }, c1 = mid(b1), c2 = mid(b2); if (!c1 || !c2) continue;
    ax.copy(c1).sub(c2).normalize(); const L = c1.distanceTo(c2), up = nail.p.clone().sub(c1); up.addScaledVector(ax, -up.dot(ax)).normalize();
    for (const [f, s] of [[back, 1], [palm, -1]]) {
      const M = []; for (let k = 0; k <= 8; k++) { const o = c2.clone().addScaledVector(ax, L * k / 8), h = surf.bvh.raycastFirst(new THREE.Ray(o, up.clone().multiplyScalar(s)), THREE.DoubleSide); if (!h) continue; const q = surf.fromPoint(h.faceIndex, h.point); if (q.isl === f.isl) M.push([q.u, q.v]); }
      if (M.length < 5) continue; const n = M.length, mu = M.reduce((z, m) => z + m[0], 0) / n, mv = M.reduce((z, m) => z + m[1], 0) / n; let a = 0, b = 0, c = 0; for (const [u, v] of M) { a += (u - mu) ** 2; b += (u - mu) * (v - mv); c += (v - mv) ** 2; }
      let g = .5 * Math.atan2(2 * b, a - c); if (Math.cos(g) * f.dir[0] + Math.sin(g) * f.dir[1] < 0) g += Math.PI; f.ang = g; f.dir = [Math.cos(g), Math.sin(g)]; let e = 0; const on = k => { const q = surf.fromUv(mu + f.dir[0] * k, mv + f.dir[1] * k); return q && q.isl === f.isl; }; while (on(e + .02)) e += .02; f.tip = [mu + f.dir[0] * e, mv + f.dir[1] * e]; f.off = Math.max(...M.map(([u, v]) => Math.abs((u - mu) * f.dir[1] - (v - mv) * f.dir[0])));
    }
  }
  // The finger a sample lies on: { f, along (cm back from the tip), across (cm to the right when the tip points up) }
  function fingerAt(q) {
    let best = null; for (const f of fingers) { if (f.isl !== q.isl) continue; const x = q.u - f.tip[0], y = q.v - f.tip[1], along = -(x * f.dir[0] + y * f.dir[1]), across = x * f.dir[1] - y * f.dir[0]; if (along > -.4 && along < f.len && Math.abs(across) < 1.7 && (!best || Math.abs(across) < Math.abs(best.across))) best = { f, along, across }; } return best;
  }
  return { walk, way, basis, toSheet, toSpace, fingers, fingerAt, loop };
}
