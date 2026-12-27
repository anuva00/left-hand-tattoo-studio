// "Check detail": the stencil at its real size on this screen, plus a list of the smallest gaps and thinnest lines.
// The limits are the person's own numbers, to talk over with their artist. Nothing here changes the design or its exports.

// Every place where bare skin between two inked edges is narrower than `max` (cm). Lines that touch or cross are joins, not gaps.
export function gaps(strokes, path, max, budget = 1500) {
  const t0 = performance.now(), out = [], L = strokes.map(s => { const P = path(s), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const q of P) { const r = q.r; b[0] = Math.min(b[0], q.p.x - r); b[1] = Math.min(b[1], q.p.y - r); b[2] = Math.min(b[2], q.p.z - r); b[3] = Math.max(b[3], q.p.x + r); b[4] = Math.max(b[4], q.p.y + r); b[5] = Math.max(b[5], q.p.z + r); } return { s, P, b }; });
  const apart = (a, b) => Math.hypot(...[0, 1, 2].map(k => Math.max(0, a[k] - b[k + 3], b[k] - a[k + 3])));
  // bare skin from q to the nearest edge of path B; `self` skips the part of the same line close to q
  const near = (q, B, self) => { let best = 1e9, bq = null; const P = B.P, n = P.length, closed = B.s.closed && n > 2; for (let i = 0; i < Math.max(1, closed ? n : n - 1); i++) { const a = P[i], b = P[(i + 1) % n]; if (self) { let sep = Math.abs(a.s - q.s); if (closed) sep = Math.min(sep, P.len - sep); const d = a.p.distanceTo(q.p); if (sep < 3 * d + .3) continue; } const x = b.p.x - a.p.x, y = b.p.y - a.p.y, z = b.p.z - a.p.z, t = Math.min(1, Math.max(0, ((q.p.x - a.p.x) * x + (q.p.y - a.p.y) * y + (q.p.z - a.p.z) * z) / Math.max(1e-12, x * x + y * y + z * z))), e = Math.hypot(a.p.x + x * t - q.p.x, a.p.y + y * t - q.p.y, a.p.z + z * t - q.p.z) - q.r - (a.r + (b.r - a.r) * t); if (e < best) { best = e; bq = t < .5 ? a : b; } } return [best, bq]; };
  let cut = false;
  for (let i = 0; i < L.length && !cut; i++) for (let j = i; j < L.length; j++) {
    if (performance.now() - t0 > budget) { cut = true; break; } const A = L[i], B = L[j], self = i === j; if (self ? A.P.length < 8 : apart(A.b, B.b) > max) continue;
    const joins = [], runs = []; let run = null;
    if (!self) for (const q of B.P) { const [e] = near(q, A); if (e <= 0) joins.push(q); }
    for (const q of A.P) { const [e, o] = near(q, B, self); if (e <= 0) joins.push(q); if (e < max && e > 0 && o.n.dot(q.n) > 0) { if (!run) runs.push(run = { e: 1e9 }); if (e < run.e) Object.assign(run, { e, q, o }); } else run = null; }
    for (const r of runs) {
      if (joins.some(q => q.p.distanceTo(r.q.p) < r.q.r + r.o.r + r.e * 2.5 + max)) continue;
      const m = { p: r.q.p.clone().add(r.o.p).multiplyScalar(.5), n: r.q.n, u: (r.q.u + r.o.u) / 2, v: (r.q.v + r.o.v) / 2, isl: r.q.isl };
      if (r.q.isl === r.o.isl && [A, B].some(z => z.P.inside && z.P.inside(m)) && !(A.P.inside && B.P.inside && !self)) continue;      // the space is itself inside a filled shape
      out.push({ size: r.e, q: r.q, o: r.o });
    }
  }
  const kept = []; for (const g of out.sort((a, b) => a.size - b.size)) if (!kept.some(k => k.q.p.distanceTo(g.q.p) < max * .8 + .05)) kept.push(g); kept.cut = cut; return kept;
}
export const thinLines = (strokes, path, max) => strokes.filter(s => s.nodes.length > 1 && !s.fill || s.nodes.length === 1).map(s => { const P = path(s), a = P.slice(P.length * .25 | 0, Math.max(1, Math.ceil(P.length * .75))), q = a.reduce((m, z) => z.r < m.r ? z : m, a[0]); return { size: q.r * 2, q, dot: s.nodes.length === 1 }; }).filter(t => t.size < max).sort((a, b) => a.size - b.size);

export function makeDetail(A) {
  const { $, ui, clamp } = A, box = $('detail'); let url = null, found = [], pick = -1, size = null, timer = 0, seq = 0; const mm = v => (v * A.mm()).toFixed(2);
  ui.scr = clamp(ui.scr, 1, 40); ui.gapMin = clamp(ui.gapMin, .1, 5); ui.lineMin = clamp(ui.lineMin, .1, 5); ui.det = 0;
  box.innerHTML = `<div class="top"><h2>Check detail</h2><div class="seg"><button data-z="1" aria-pressed="true" title="As big as it will be on your hand, once the 50 mm bar matches a ruler">Real size</button><button data-z="3" aria-pressed="false">3×</button></div><button data-x aria-label="Close">Close</button></div>
<div class="see"><img alt="The stencil at its real size"></div>
<label class="fit">Hold a ruler to the 50 mm bar and slide until it matches <input type="range" min="2" max="16" step=".01" data-k="scr"></label>
<div class="lim"><label class="kn">Show gaps under<input type="number" min=".1" max="5" step=".1" data-k="gapMin">mm</label><label class="kn">Show lines under<input type="number" min=".1" max="5" step=".1" data-k="lineMin">mm</label></div>
<ol></ol><p>These are your own numbers, not a rule for tattoos. What stays clear depends on the skin, the spot, the needle and the artist, so go through the list with yours.</p>`;
  const img = box.querySelector('img'), list = box.querySelector('ol'); let zoom = 1;
  function scale() { if (size) { img.style.width = size.w * ui.scr * zoom + 'px'; } }
  const shown = () => !box.hidden;
  async function run() {
    const my = ++seq, S = A.strokes(); if (!S.length) { found = []; list.innerHTML = '<li>Nothing drawn yet.</li>'; img.removeAttribute('src'); return; }
    const G = gaps(S, s => A.ink.path(s), ui.gapMin / A.mm()), T = thinLines(S, s => A.ink.path(s), ui.lineMin / A.mm()); found = [...G.slice(0, 40).map(g => ({ ...g, kind: 'Gap' })), ...T.slice(0, 40).map(t => ({ ...t, kind: t.dot ? 'Dot' : 'Line' }))]; pick = -1;
    list.innerHTML = found.length ? found.map((f, i) => `<li><button data-i="${i}">${f.kind} ${mm(f.size)} mm</button></li>`).join('') : '<li>No gaps or lines under your numbers.</li>'; if (G.cut) list.insertAdjacentHTML('beforeend', '<li>This design is large, so only part of it was checked for gaps.</li>');
    const b = await A.png(); if (my !== seq || !shown()) return; const u = URL.createObjectURL(b); await new Promise(o => { img.onload = o; img.onerror = o; img.src = u; }); if (url) URL.revokeObjectURL(url); url = u; size = { w: img.naturalWidth / 10 }; scale(); A.wake();
  }
  const later = () => { if (!shown()) return; clearTimeout(timer); timer = setTimeout(run, 350); };
  function toggle(on = box.hidden) { box.hidden = !on; $('detailBtn').setAttribute('aria-pressed', on); if (on) { for (const k of ['scr', 'gapMin', 'lineMin']) box.querySelector(`[data-k="${k}"]`).value = ui[k]; run(); } else { seq++; found = []; } A.wake(); }
  box.addEventListener('input', e => { if (e.target.dataset.k === 'scr') { ui.scr = +e.target.value; scale(); } });
  box.addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; if (k !== 'scr') { const v = +e.target.value; ui[k] = clamp(Number.isFinite(v) && v > 0 ? v : 1, .1, 5); e.target.value = ui[k]; run(); } A.store(); });
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.z) { zoom = +b.dataset.z; box.querySelectorAll('[data-z]').forEach(x => x.setAttribute('aria-pressed', x === b)); scale(); } else if (b.dataset.i) { pick = +b.dataset.i; list.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); A.lookAt(found[pick].q); } else toggle(false); });
  $('detailBtn').onclick = () => toggle();
  function overlay(cx, side, at) {
    if (!shown()) return; found.forEach((f, i) => { if (side === 'R' && !A.seen(f.q)) return; const [x, y] = at(f.q), on = i === pick; cx.beginPath(); cx.arc(x, y, on ? 15 : 9, 0, 7); cx.lineWidth = on ? 5 : 4; cx.strokeStyle = '#fff'; cx.stroke(); cx.lineWidth = on ? 3 : 2; cx.strokeStyle = f.kind === 'Gap' ? '#c23a00' : '#1f5fbf'; cx.stroke(); });
  }
  return { toggle, later, overlay, get found() { return found; }, run };
}
