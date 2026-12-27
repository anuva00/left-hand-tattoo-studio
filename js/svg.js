// Turns SVG artwork into plain outlines: a list of { pts: [[x, y], ...], closed, fill, width, ink }, in the SVG's own
// pixel units with y pointing down. The app then presses these onto the skin as ordinary editable lines.
// The SVG is only parsed and measured, never shown or run: scripts and event attributes are stripped first.

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

// "d" split into subpaths with absolute coordinates, so each piece can be measured on its own
function subpaths(d) {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [], out = []; let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cur = null;
  const num = () => +tok[i++];
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++]; else if (!cmd) break; else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const C = cmd.toUpperCase(), rel = cmd !== C, n = ARGS[C]; if (n === undefined) break;
    if (C === 'Z') { if (cur) cur.closed = true, cur.d += 'Z'; x = sx; y = sy; cur = null; cmd = ''; continue; }
    const a = []; for (let k = 0; k < n; k++) a.push(num()); if (a.some(Number.isNaN)) break;
    if (C === 'H') { x = a[0] += rel ? x : 0; } else if (C === 'V') { y = a[0] += rel ? y : 0; }
    else if (C === 'A') { if (rel) { a[5] += x; a[6] += y; } x = a[5]; y = a[6]; }
    else { if (rel) for (let k = 0; k < n; k += 2) { a[k] += x; a[k + 1] += y; } x = a[n - 2]; y = a[n - 1]; }
    if (C === 'M') { sx = x; sy = y; cur = { d: `M${x} ${y}`, closed: false }; out.push(cur); continue; }
    if (!cur) { cur = { d: `M${sx} ${sy}`, closed: false }; out.push(cur); }       // drawing resumes after a Z
    cur.d += C + a.join(' ');
  }
  return out;
}

function inkOf(css) {                                     // nearest of the four inks; null for white or see-through
  const m = /rgba?\(([^)]+)\)/.exec(css || ''); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).map(parseFloat); if (a < .1) return null;
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b); if (lo > 225) return null;
  if (hi - lo > 60) { if (r === hi && r > b * 1.4) return 'red'; if (b === hi && b > r * 1.2) return 'blue'; }
  return lo > 95 && hi - lo <= 60 ? 'grey' : 'black';
}

export function findSvg(text) {                           // the first <svg>…</svg> in pasted text or HTML, or an SVG data: address
  if (!text) return null; const m = /<svg[\s>][\s\S]*<\/svg\s*>/i.exec(text); if (m) return m[0];
  const u = /data:image\/svg\+xml(;[^,]*)?,([^"')\s]+)/i.exec(text); if (!u) return null;
  try { return findSvg(/base64/i.test(u[1] || '') ? atob(u[2]) : decodeURIComponent(u[2])); } catch { return null; }
}

export function readSvg(text) {
  const src = findSvg(text); if (!src) throw new Error('No SVG found');
  let doc = new DOMParser().parseFromString(src, 'image/svg+xml'); if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(src, 'text/html');
  const svg0 = doc.querySelector('svg'); if (!svg0) throw new Error('No SVG found');
  svg0.querySelectorAll('script,foreignObject,image,iframe').forEach(e => e.remove());
  for (const e of [svg0, ...svg0.querySelectorAll('*')]) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value) || (/href$/i.test(a.name) && !a.value.startsWith('#'))) e.removeAttribute(a.name);
  svg0.querySelectorAll('style').forEach(s => { if (/@import|url\(/i.test(s.textContent)) s.remove(); });
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1000px;height:1000px;opacity:0;pointer-events:none;overflow:hidden';
  const svg = document.importNode(svg0, true); if (svg.namespaceURI !== 'http://www.w3.org/2000/svg') throw new Error('No SVG found');
  if (!svg.getAttribute('viewBox')) { svg.setAttribute('width', parseFloat(svg.getAttribute('width')) || 1000); svg.setAttribute('height', parseFloat(svg.getAttribute('height')) || 1000); } else { svg.setAttribute('width', 1000); svg.setAttribute('height', 1000); }
  // Real size, when the file says how big it is in real units (Inkscape, Illustrator): millimetres per unit of the points returned
  let real = 0; { const U = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 }, w = /^\s*([\d.]+(?:e-?\d+)?)\s*(mm|cm|in|pt|pc)\s*$/i.exec(svg0.getAttribute('width') || ''), h = /^\s*([\d.]+(?:e-?\d+)?)\s*(mm|cm|in|pt|pc)\s*$/i.exec(svg0.getAttribute('height') || ''), vb = (svg0.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (w && h && vb.length === 4 && vb[2] > 0 && vb[3] > 0) { const mw = w[1] * U[w[2].toLowerCase()] / vb[2], mh = h[1] * U[h[2].toLowerCase()] / vb[3]; if (mw > 0 && Math.abs(mw / mh - 1) < .02) real = mw / Math.min(1000 / vb[2], 1000 / vb[3]); }
    else if (w && h && vb.length !== 4) real = 25.4 / 96; }
  host.append(svg); document.body.append(host); const out = [], NS = svg.namespaceURI; let elNo = 0;
  try {
    for (const el of svg.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse')) {
      if (el.closest('defs,clipPath,mask,pattern,symbol,marker')) continue;
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05) continue;
      const m = el.getCTM(); if (!m) continue; const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
      const fillInk = cs.fill === 'none' || +cs.fillOpacity < .05 ? null : inkOf(cs.fill), sw = parseFloat(cs.strokeWidth) || 0, lineInk = cs.stroke === 'none' || !sw || +cs.strokeOpacity < .05 ? null : inkOf(cs.stroke);
      const tag = el.tagName.toLowerCase(); if (!fillInk && !lineInk) continue; if (!lineInk && (tag === 'line')) continue;
      let parts; if (tag === 'path') parts = subpaths(el.getAttribute('d') || ''); else parts = [{ el, closed: tag !== 'line' && tag !== 'polyline' }];
      elNo++; const rule = cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero';
      for (const part of parts) {
        let p = part.el; if (!p) { p = document.createElementNS(NS, 'path'); p.setAttribute('d', part.d); svg.append(p); }
        let len = 0; try { len = p.getTotalLength(); } catch { /* not measurable */ }
        if (len > 0) {
          const n = Math.max(2, Math.min(700, Math.ceil(len * k / 1.2))), pts = [];
          for (let i = 0; i <= n; i++) { const q = p.getPointAtLength(len * i / n); pts.push([q.x * m.a + q.y * m.c + m.e, q.x * m.b + q.y * m.d + m.f]); }
          const closed = part.closed || !!fillInk; if (closed && pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < .5) pts.pop();
          out.push({ pts, closed, fill: !!fillInk, width: lineInk ? sw * k : 0, ink: fillInk || lineInk, el: elNo, rule });
        }
        if (!part.el) p.remove();
      }
      if (out.length > 1500) break;
    }
  } finally { host.remove(); }
  if (!out.length) throw new Error('Nothing to draw');
  if (real) out.mm = real;
  return out;
}

// fewer points, same outline (Ramer–Douglas–Peucker); returns indexes to keep
export function thin(pts, tol) {
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1;
  while (stack.length) { const [a, b] = stack.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, L = Math.hypot(dx, dy) || 1e-9; let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) { const d = L < 1e-8 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L; if (d > bd) { bd = d; best = i; } }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); } }
  return [...keep.keys()].filter(i => keep[i]);
}

// ---- compound shapes: a filled path made of several outlines, some of them holes (a letter O, a traced picture)
const area = R => { let a = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) a += (R[j][0] - R[i][0]) * (R[j][1] + R[i][1]); return a / 2; };
const within = (p, R) => { let k = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if ((R[i][1] > p[1]) !== (R[j][1] > p[1]) && p[0] < (R[j][0] - R[i][0]) * (p[1] - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) k = !k; return k; };
// A point of ring A that is not on ring B's edge, to ask "is A inside B" without a tie
const probe = (A, B) => { for (const p of A) { let on = false; for (let i = 0, j = B.length - 1; i < B.length && !on; j = i++) { const ex = B[j][0] - B[i][0], ey = B[j][1] - B[i][1], t = Math.max(0, Math.min(1, ((p[0] - B[i][0]) * ex + (p[1] - B[i][1]) * ey) / (ex * ex + ey * ey || 1))); on = Math.hypot(p[0] - B[i][0] - ex * t, p[1] - B[i][1] - ey * t) < 1e-7; } if (!on) return p; } return A[0]; };

// rings: [{ pts: [[x, y], ...] }] all from one filled path. Returns [{ outer: ringIndex, holes: [ringIndex, ...] }], following the
// path's fill rule, and leaves out outlines that change nothing (a shape wholly inside an already filled one).
export function nest(rings, rule) {
  const n = rings.length, sign = rings.map(r => Math.sign(area(r.pts)) || 1), size = rings.map(r => Math.abs(area(r.pts)));
  const inside = rings.map((a, i) => rings.map((b, j) => i !== j && size[j] > size[i] && within(probe(a.pts, b.pts), b.pts)));
  const kind = rings.map((_, i) => {
    const C = []; for (let j = 0; j < n; j++) if (inside[i][j]) C.push(j);
    if (rule === 'evenodd') return C.length % 2 ? 'hole' : 'outer';
    const out = C.reduce((s, j) => s + sign[j], 0), inn = out + sign[i]; return !out && inn ? 'outer' : out && !inn ? 'hole' : 'none';
  });
  const res = new Map(); rings.forEach((_, i) => { if (kind[i] === 'outer') res.set(i, { outer: i, holes: [] }); });
  rings.forEach((_, i) => {
    if (kind[i] !== 'hole') return; let best = -1; for (let j = 0; j < n; j++) if (inside[i][j] && kind[j] !== 'none' && (best < 0 || size[j] < size[best])) best = j;
    if (best >= 0 && res.has(best)) res.get(best).holes.push(i);
  });
  return [...res.values()];
}
// One outline that runs round the outside, and out to each hole and back along the same short cut. Filled even-odd, the
// cuts cancel and the holes stay open. The nearest hole is joined first, so a cut never crosses another hole.
// Points are [x, y, ...anything]; the two ends of every cut come back flagged in the Set `cuts` (by index in the result).
export function bridge(outer, holes) {
  let ring = outer.map(p => ({ p })); const left = holes.map(h => h.slice());
  while (left.length) {
    let bd = Infinity, bh = 0, bi = 0, bj = 0;
    left.forEach((H, h) => { for (let j = 0; j < H.length; j++) { const x = H[j][0], y = H[j][1]; for (let i = 0; i < ring.length; i++) { const dx = ring[i].p[0] - x, dy = ring[i].p[1] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; bh = h; bi = i; bj = j; } } } });
    const H = left.splice(bh, 1)[0], loop = []; for (let k = 0; k <= H.length; k++) loop.push({ p: H[(bj + k) % H.length], cut: k === 0 || k === H.length });
    ring = [...ring.slice(0, bi), { p: ring[bi].p, cut: true }, ...loop, { p: ring[bi].p, cut: true }, ...ring.slice(bi + 1)];
  }
  const cuts = new Set(); ring.forEach((r, i) => { if (r.cut) cuts.add(i); }); return { pts: ring.map(r => r.p), cuts };
}
