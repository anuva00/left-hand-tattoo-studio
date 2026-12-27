// The drawings panel: every line and group as a tree. The top row is the front-most drawing.
// It only shows what the app gives it and reports what the person does; the app owns the data.

const SVG = {
  open: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  shut: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  group: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1.5 4.5h4l1.5 1.5h7.5v6.5h-13z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  line: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2 12c2-8 5-9 6-4s4 3 6-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  shape: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 1.5c4 2 6 5 5.5 8.5s-4 5-6.5 4S1.5 10 2.5 6 5 2 8 1.5z" fill="currentColor"/></svg>',
  guide: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M2.5 13.5l11-11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/></svg>',
  dot: '<svg viewBox="0 0 16 16" width="16" height="16"><circle cx="8" cy="8" r="3.4" fill="currentColor"/></svg>',
  eye: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1.5 8c2-3.5 4-5 6.5-5s4.5 1.5 6.5 5c-2 3.5-4 5-6.5 5s-4.5-1.5-6.5-5z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>',
  eyeOff: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1.5 8c2-3.5 4-5 6.5-5s4.5 1.5 6.5 5c-2 3.5-4 5-6.5 5s-4.5-1.5-6.5-5z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.6"/></svg>',
  lock: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3.5" y="7" width="9" height="6.5" rx="1" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  bin: '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.8 7v4M9.2 7v4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  unlock: '<svg viewBox="0 0 16 16" width="16" height="16"><rect x="3.5" y="7" width="9" height="6.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 014.600-1.300" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>'
};
const INK = { black: '#f1ebe4', grey: '#a39ca0', red: '#ef6a5e', blue: '#7fa2f2' };   // readable on the dark panel

export function makePanel(list, api) {
  let editing = null, drag = null, last = {};
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
  const btn = (cls, svg, label, on) => { const b = el('button', cls, svg); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); if (on !== undefined) b.setAttribute('aria-pressed', on); return b; };

  function render() {
    if (editing || drag?.moved) return;                // don't pull the row out from under a rename or a drag
    const root = api.root(), picked = api.picked(), home = api.home(), rows = [];
    (function walk(g, depth, hide, lock) {
      for (let i = g.kids.length - 1; i >= 0; i--) {
        const n = g.kids[i], h = hide || !!n.hide, l = lock || !!n.lock; rows.push({ n, depth, h, l });
        if (n.kids && n.open !== false) walk(n, depth + 1, h, l);
      }
    })(root, 0, false, false);
    list.textContent = '';
    if (!rows.length) { list.append(el('p', 'empty', 'Nothing drawn yet. Lines you draw show up here.')); return; }
    for (const { n, depth, h, l } of rows) {
      const row = el('div', 'row' + (picked.has(n.id) ? ' on' : '') + (h ? ' off' : '') + (n === home ? ' home' : ''));
      row.dataset.id = n.id; row.style.paddingLeft = 6 + depth * 16 + 'px'; row.tabIndex = 0;
      row.setAttribute('role', 'treeitem'); row.setAttribute('aria-level', depth + 1); row.setAttribute('aria-selected', picked.has(n.id));
      if (n.kids) { row.setAttribute('aria-expanded', n.open !== false); const t = btn('tw', n.open !== false ? SVG.open : SVG.shut, n.open !== false ? 'Fold' : 'Unfold'); t.dataset.act = 'fold'; row.append(t); }
      else row.append(el('span', 'tw'));
      const kind = n.kids ? 'group' : n.guide ? 'guide' : n.fill ? 'shape' : n.nodes.length === 1 ? 'dot' : 'line', ic = el('span', 'ic', SVG[kind]);
      if (n.guide) ic.style.color = n.axis ? '#ff7ac0' : '#5fd0d8'; else if (!n.kids) ic.style.color = INK[n.ink] || INK.black; row.append(ic);
      const nm = el('span', 'nm'); nm.textContent = n.name || 'Untitled'; row.append(nm);
      if (n === home) { const tag = el('span', 'tag'); tag.textContent = 'drawing here'; row.append(tag); }
      const eye = btn('eye', h ? SVG.eyeOff : SVG.eye, n.hide ? 'Show' : 'Hide', !!n.hide); eye.dataset.act = 'hide';
      const lock = btn('lock', l ? SVG.lock : SVG.unlock, n.lock ? 'Unlock' : 'Lock', !!n.lock); lock.dataset.act = 'lock';
      const bin = btn('bin', SVG.bin, 'Delete'); bin.dataset.act = 'delete'; if (l) bin.disabled = true;
      row.append(eye, lock, bin); list.append(row);
    }
  }

  function rename(id) {
    render(); const row = list.querySelector(`[data-id="${id}"]`), nm = row?.querySelector('.nm'); if (!nm) return;
    const input = el('input', 'nm'); input.value = nm.textContent; input.maxLength = 80; input.setAttribute('aria-label', 'Name'); nm.replaceWith(input); editing = input;
    row.scrollIntoView({ block: 'nearest' }); input.focus(); input.select();
    const done = keep => { if (editing !== input) return; editing = null; const v = input.value.trim(); api.rename(id, keep && v ? v : null); };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true)); input.addEventListener('pointerdown', e => e.stopPropagation());
  }

  // click to pick, drag to reorder or drop into a group
  const rowAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#treeList .row');
  const clear = () => list.querySelectorAll('.above,.below,.into').forEach(r => r.classList.remove('above', 'below', 'into'));
  list.addEventListener('pointerdown', e => {
    if (e.button !== 0 || editing) return; const row = e.target.closest('.row'), act = e.target.closest('[data-act]')?.dataset.act;
    if (!row) { api.pick([], {}); return; }
    const id = +row.dataset.id;
    if (act) { e.preventDefault(); if (!e.target.closest('[data-act]').disabled) api.act(id, act); return; }
    drag = { id, x: e.clientX, y: e.clientY, moved: false, add: e.ctrlKey || e.metaKey || e.shiftKey }; list.setPointerCapture(e.pointerId);
  });
  list.addEventListener('pointermove', e => {
    if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
    drag.moved = true; list.classList.add('dragging'); clear(); drag.to = null;
    const row = rowAt(e); if (!row) return; const b = row.getBoundingClientRect(), f = (e.clientY - b.top) / b.height, group = row.hasAttribute('aria-expanded');
    const where = group ? (f < .28 ? 'above' : f > .72 ? 'below' : 'into') : f < .5 ? 'above' : 'below';
    row.classList.add(where); drag.to = { id: +row.dataset.id, where };
  });
  const up = e => {
    if (!drag) return; const d = drag; drag = null; list.classList.remove('dragging'); clear();
    if (e.type === 'pointercancel') return render();
    if (!d.moved) { const now = e.timeStamp; if (!d.add && last.id === d.id && now - last.t < 500) { last = {}; rename(d.id); } else { last = { id: d.id, t: now }; api.pick([d.id], { add: d.add }); } }
    else if (d.to && d.to.id !== d.id) api.move(api.picked().has(d.id) ? [...api.picked()] : [d.id], d.to.id, d.to.where); else render();
  };
  list.addEventListener('pointerup', up); list.addEventListener('pointercancel', up);
  list.addEventListener('click', e => { const b = e.target.closest?.('[data-act]'); if (b && e.detail === 0) api.act(+b.closest('.row').dataset.id, b.dataset.act); });   // keyboard
  list.addEventListener('keydown', e => {
    const row = e.target.closest?.('.row'); if (!row || e.target !== row) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); api.pick([+row.dataset.id], { add: e.ctrlKey || e.shiftKey }); list.querySelector(`[data-id="${row.dataset.id}"]`)?.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling)?.focus(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { if (row.hasAttribute('aria-expanded') && (row.getAttribute('aria-expanded') === 'true') === (e.key === 'ArrowLeft')) { api.act(+row.dataset.id, 'fold'); list.querySelector(`[data-id="${row.dataset.id}"]`)?.focus(); } }
  });
  return { render, rename };
}
