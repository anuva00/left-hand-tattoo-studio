// A sample stencil on the back of the hand, so the tool opens with something to push around. New clears it.
import { makeStroke, makeGroup } from './ink.js';

export function starter(surf) {
  let out = []; const O = [10.95, 15.3], ang = -.245, c = Math.cos(ang), s = Math.sin(ang);
  const at = (x, y) => [O[0] + x * c - y * s, O[1] + x * s + y * c];
  const add = (pts, style) => { const n = pts.map(([u, v, k]) => { const q = surf.fromUv(u, v); return q && { p: q.p, n: q.n, w: 1, c: k }; }); if (n.every(Boolean)) out.push(makeStroke(n, { width: .1, taper: 0, gap: 0, ink: 'black', ...style })); };
  const L = (pts, st) => add(pts.map(([x, y, k]) => [...at(x, y), k]), st), solid = { width: .05, closed: true, fill: true };
  const group = (name, draw) => { const keep = out; out = []; draw(); const g = makeGroup(name, out); g.open = false; out = keep; out.push(g); };
  // a dagger through a broken ring, with rays, each part in its own named group
  const C = 1.1, ring = (r, w, name) => L(Array.from({ length: 12 }, (_, i) => [Math.sin(i * Math.PI / 6) * r, C + Math.cos(i * Math.PI / 6) * r]), { width: w, closed: true, name });
  group('Ring', () => { ring(1.95, .30, 'Outer ring'); ring(1.45, .07, 'Inner ring'); });
  group('Rays', () => {
  for (let i = 0; i < 16; i++) { if (i % 8 === 0) continue; const a = i * Math.PI / 8, x = Math.sin(a), y = Math.cos(a), long = i % 2 ? 2.95 : 3.5; L([[x * 2.4, C + y * 2.4], [x * long, C + y * long]], { width: i % 2 ? .11 : .17, taper: .9, name: 'Ray ' + (i > 8 ? i - 1 : i) }); }
  });
  group('Dagger', () => {
  L([[0, 5.9, 1], [.36, 4.6, 1], [.27, 3.3], [.36, -1.0, 1], [0, -4.4, 1], [-.36, -1.0, 1], [-.27, 3.3], [-.36, 4.6, 1]].map(([x, y, k]) => [x, C - .35 + (C - y) * 1.0, k]), { ...solid, gap: .14, name: 'Blade' });
  L([[-1.05, 3.05], [-.5, 2.72], [0, 2.66], [.5, 2.72], [1.05, 3.05]].map(([x, y]) => [x, C - .35 + (C - y)]), { width: .26, taper: .5, gap: .13, name: 'Guard' });
  L([[0, -4.75]], { width: .24 }); L([[0, -5.35]], { width: .15 });
  });
  group('Finger marks', () => {
  for (const [bx, by, tx, ty, w] of [[14.9, 20.6, 20.2, 24.3, .72], [12.6, 21.6, 13.85, 29, .74], [9.1, 21.35, 6.6, 27.5, .62]]) {
    const dx = tx - bx, dy = ty - by, l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l, P = (a, b, k) => [bx + ux * a - uy * b, by + uy * a + ux * b, k];
    add([P(1.35, -w), P(1.1, 0), P(1.35, w)], { width: .17, taper: .5 }); add([P(1.72, -w * .8), P(1.47, 0), P(1.72, w * .8)], { width: .07, taper: .8 });
    add([P(2.6, 0, 1), P(2.25, .2, 1), P(1.85, 0, 1), P(2.25, -.2, 1)], solid);
  }
  });
  return out;
}
