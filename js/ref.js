// Reference photos laid over the flat hand for tracing.
// They are a guide only: they are never part of the design. Nothing here goes into the design file, the autosave folder,
// the NAS, undo, stencils or exports. The photos and where you put them are kept in this browser (IndexedDB) so they are
// still there next time on this computer.

const DB = 'left-hand-tattoo-refs';
function idb(mode, run) {
  return new Promise((ok, no) => {
    const open = indexedDB.open(DB, 1); open.onupgradeneeded = () => { open.result.createObjectStore('img'); open.result.createObjectStore('kv'); }; open.onerror = () => no(open.error);
    open.onsuccess = () => { const tx = open.result.transaction(['img', 'kv'], mode), rq = run(tx.objectStore('img'), tx.objectStore('kv')); tx.oncomplete = () => { open.result.close(); ok(rq && rq.result); }; tx.onerror = tx.onabort = () => { open.result.close(); no(tx.error); }; };
  });
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), uid = () => Math.random().toString(36).slice(2, 10);
const HANDLE = 22;                                   // px: how close a press must be to the round handle

// view() gives the flat pane in CSS px and its zoom: { x, y, w, h, s (px per cm), fx, fy (sheet cm at the pane centre) }
export function makeRefs({ layer, panel, button, view, say, redraw }) {
  let items = [], imgs = new Map(), on = false, adjust = false, pick = null, cropping = false, drag = null, saveT = 0, kept = true, last = '';
  // item: { id, img, name, crop: [x, y, w, h] as fractions of the photo, u, v (centre, sheet cm), w (cm wide), rot (radians, clockwise on screen), op, hide }
  const frame = el('div', 'refFrame'), knob = el('div', 'refKnob'), band = el('div', 'refBand'); frame.hidden = knob.hidden = band.hidden = true;
  const nodes = new Map();
  const cur = () => items.find(i => i.id === pick) || null;
  const ratio = it => { const m = imgs.get(it.img); return m ? (m.h * it.crop[3]) / (m.w * it.crop[2]) : 1; };
  const toPx = (V, u, v) => [V.x + V.w / 2 + (u - V.fx) * V.s, V.y + V.h / 2 - (v - V.fy) * V.s];
  const toCm = (V, x, y) => [(x - V.x - V.w / 2) / V.s + V.fx, -(y - V.y - V.h / 2) / V.s + V.fy];
  // A press in pane px -> the photo's own frame, in cm from its centre (x right, y down, before it was turned)
  const local = (it, V, x, y) => { const [cx, cy] = toPx(V, it.u, it.v), dx = (x - cx) / V.s, dy = (y - cy) / V.s, c = Math.cos(-it.rot), s = Math.sin(-it.rot); return [dx * c - dy * s, dx * s + dy * c]; };
  const inside = (it, V, x, y) => { const [lx, ly] = local(it, V, x, y), h = it.w * ratio(it); return Math.abs(lx) <= it.w / 2 && Math.abs(ly) <= h / 2; };
  const knobAt = (it, V) => { const [cx, cy] = toPx(V, it.u, it.v), hw = it.w / 2 * V.s, hh = hw * ratio(it), c = Math.cos(it.rot), s = Math.sin(it.rot); return [cx + hw * c + hh * s, cy + hw * s - hh * c]; };   // top right corner

  function keep() {
    clearTimeout(saveT); saveT = setTimeout(async () => {
      try { await idb('readwrite', (im, kv) => kv.put({ items, on, v: 1 }, 'state')); kept = true; }
      catch { if (kept) say('This browser would not store the reference photos, so they will be gone when the page closes.', 5000); kept = false; }
    }, 300);
  }
  function node(it) {
    let n = nodes.get(it.id); if (n) return n; const m = imgs.get(it.img); if (!m) return null;
    n = el('div', 'refItem'); const i = el('img'); i.src = m.url; i.alt = ''; i.draggable = false; n.append(i); layer.insertBefore(n, frame); nodes.set(it.id, n); return n;
  }
  // Put every photo where the flat view currently shows its piece of the sheet. Called on every frame of the app.
  function place() {
    const V = view(), key = JSON.stringify([V, items, on, adjust, pick, cropping, drag && drag.box]); if (key === last) return; last = key;
    layer.hidden = !on; if (!on) return;
    Object.assign(layer.style, { left: V.x + 'px', top: V.y + 'px', width: V.w + 'px', height: V.h + 'px' });
    for (const [id, n] of nodes) if (!items.some(i => i.id === id)) { n.remove(); nodes.delete(id); }
    for (const it of items) {
      const n = node(it); if (!n) continue; n.hidden = !!it.hide; if (it.hide) continue;
      const [cx, cy] = toPx(V, it.u, it.v), w = it.w * V.s, h = w * ratio(it), i = n.firstChild, [a, b, c, d] = it.crop;
      Object.assign(n.style, { width: w + 'px', height: h + 'px', opacity: it.op, transform: `translate(${cx - V.x - w / 2}px,${cy - V.y - h / 2}px) rotate(${it.rot}rad)` });
      Object.assign(i.style, { width: w / c + 'px', height: h / d + 'px', left: -a * w / c + 'px', top: -b * h / d + 'px' });
      layer.insertBefore(n, frame);                  // list order = paint order
    }
    const it = adjust && cur(); frame.hidden = knob.hidden = !it || !!it.hide;
    if (it && !it.hide) {
      const [cx, cy] = toPx(V, it.u, it.v), w = it.w * V.s, h = w * ratio(it), [kx, ky] = knobAt(it, V);
      Object.assign(frame.style, { width: w + 'px', height: h + 'px', transform: `translate(${cx - V.x - w / 2}px,${cy - V.y - h / 2}px) rotate(${it.rot}rad)` });
      Object.assign(knob.style, { transform: `translate(${kx - V.x - 9}px,${ky - V.y - 9}px)` });
    }
    band.hidden = !(drag && drag.box);
    if (drag && drag.box) { const [x0, y0, x1, y1] = drag.box; Object.assign(band.style, { left: Math.min(x0, x1) - V.x + 'px', top: Math.min(y0, y1) - V.y + 'px', width: Math.abs(x1 - x0) + 'px', height: Math.abs(y1 - y0) + 'px' }); }
  }
  const changed = () => { keep(); list(); place(); redraw(); };

  // ---- pointer: the app hands over presses on the flat side while "Adjust photos" is on
  function grab(e, x, y) {
    if (!on || !adjust || e.button !== 0 || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
    const V = view(), it = cur();
    if (cropping) { if (it) drag = { kind: 'crop', id: e.pointerId, box: [x, y, x, y] }; }
    else if (it && !it.hide && Math.hypot(x - knobAt(it, V)[0], y - knobAt(it, V)[1]) <= HANDLE) { const [cx, cy] = toPx(V, it.u, it.v); drag = { kind: 'turn', id: e.pointerId, it, cx, cy, a: Math.atan2(y - cy, x - cx), d: Math.hypot(x - cx, y - cy) || 1, rot: it.rot, w: it.w }; }
    else {
      const hit = [...items].reverse().find(i => !i.hide && inside(i, V, x, y));          // the one on top
      const t = it && !it.hide && inside(it, V, x, y) ? it : hit; pick = t ? t.id : null;
      if (t) drag = { kind: 'move', id: e.pointerId, it: t, x, y, u: t.u, v: t.v }; list(); place();
    }
    if (drag) { addEventListener('pointermove', move, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true); }
    return true;                                     // even a press on nothing: no ink is drawn while adjusting
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return; const V = view(), b = layer.parentNode.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, it = drag.it;
    if (drag.kind === 'move') { it.u = clamp(drag.u + (x - drag.x) / V.s, -20, 65); it.v = clamp(drag.v - (y - drag.y) / V.s, -20, 50); }
    else if (drag.kind === 'turn') { const a = Math.atan2(y - drag.cy, x - drag.cx), d = Math.hypot(x - drag.cx, y - drag.cy); it.rot = drag.rot + a - drag.a; it.w = clamp(drag.w * d / drag.d, .3, 120); }
    else { drag.box[2] = x; drag.box[3] = y; }
    place(); nums();
  }
  function up(e) {
    if (!drag || e.pointerId !== drag.id) return; removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true);
    const d = drag; drag = null; if (d.kind === 'crop') cut(d.box); changed();
  }
  // A dragged box becomes its own photo piece, sitting exactly where it was, free to be moved on its own.
  function cut(box) {
    const it = cur(), V = view(); cropping = false; if (!it) return;
    const hw = it.w / 2, hh = hw * ratio(it), P = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]].map(p => local(it, V, p[0], p[1]));
    const x0 = clamp(Math.min(...P.map(p => p[0])), -hw, hw), x1 = clamp(Math.max(...P.map(p => p[0])), -hw, hw), y0 = clamp(Math.min(...P.map(p => p[1])), -hh, hh), y1 = clamp(Math.max(...P.map(p => p[1])), -hh, hh);
    if (x1 - x0 < .1 || y1 - y0 < .1) { say('Drag a box over the part of the photo you want as its own piece.'); return; }
    const [a, b, c, d] = it.crop, fx = (x0 + hw) / it.w, fw = (x1 - x0) / it.w, fy = (y0 + hh) / (2 * hh), fh = (y1 - y0) / (2 * hh), mx = (x0 + x1) / 2, my = (y0 + y1) / 2, cs = Math.cos(it.rot), sn = Math.sin(it.rot);
    const n = items.filter(i => i.img === it.img).length, piece = { id: uid(), img: it.img, name: it.name.replace(/ \(piece \d+\)$/, '') + ` (piece ${n})`, crop: [a + fx * c, b + fy * d, fw * c, fh * d], u: it.u + mx * cs - my * sn, v: it.v - (mx * sn + my * cs), w: x1 - x0, rot: it.rot, op: it.op, hide: 0 };
    items.push(piece); pick = piece.id; say('That piece is now its own photo. Move, turn and resize it on its own. The photo it came from is still in the list; untick it to hide it.', 5200);
  }

  // ---- loading
  async function add(files) {
    const V = view(); let n = 0;
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      let bmp; try { bmp = await createImageBitmap(f); } catch { say(`"${f.name}" is not a picture this browser can open.`); continue; }
      const id = uid(), m = { url: URL.createObjectURL(f), w: bmp.width, h: bmp.height }; bmp.close?.(); imgs.set(id, m);
      try { await idb('readwrite', im => im.put(f, id)); } catch { if (kept) say('This browser would not store the photo, so it will be gone when the page closes.', 5000); kept = false; }
      const w = clamp(Math.min(V.w * .45 / V.s, V.h * .6 / V.s * m.w / m.h), 1, 14), it = { id: uid(), img: id, name: f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || 'Photo', crop: [0, 0, 1, 1], u: V.fx + n * .6, v: V.fy - n * .6, w, rot: 0, op: .5, hide: 0 };
      items.push(it); pick = it.id; n++;
    }
    if (n) { on = true; adjust = true; cropping = false; changed(); say('Drag the photo into place. The round handle turns and resizes it. Click "Trace" when it sits right.', 4600); }
    return n;
  }
  async function start() {
    try {
      const st = await idb('readonly', (im, kv) => kv.get('state')); if (!st || !Array.isArray(st.items)) return;
      const ids = [...new Set(st.items.map(i => i.img))];
      for (const id of ids) { const f = await idb('readonly', im => im.get(id)); if (!f) continue; try { const bmp = await createImageBitmap(f); imgs.set(id, { url: URL.createObjectURL(f), w: bmp.width, h: bmp.height }); bmp.close?.(); } catch { /* a photo that no longer opens is dropped */ } }
      items = st.items.filter(i => imgs.has(i.img) && Array.isArray(i.crop) && [i.u, i.v, i.w, i.rot, i.op, ...i.crop].every(Number.isFinite)); on = !!st.on && items.length > 0; adjust = false; pick = null; list(); place(); redraw();
    } catch { /* no storage: start empty */ }
  }
  function drop(it) {
    items = items.filter(i => i !== it); if (pick === it.id) pick = null;
    if (!items.some(i => i.img === it.img)) { const m = imgs.get(it.img); if (m) URL.revokeObjectURL(m.url); imgs.delete(it.img); idb('readwrite', im => im.delete(it.img)).catch(() => {}); }
    if (!items.length) { adjust = false; cropping = false; } changed();
  }

  // ---- the little panel
  panel.innerHTML = `<div class="refTop"><b>Reference photos</b><span class="refWhere">Tracing guide only. Never saved into the design, stencil or exports.</span></div>
<div class="refRow"><button data-a="add">Add photo</button><input type="file" accept="image/*" multiple hidden>
<label class="refShow"><input type="checkbox" data-a="show"> Show</label></div>
<div class="refRow"><span class="refSeg" role="group" aria-label="What the pointer does on the flat hand"><button data-a="trace" title="Photos are locked: draw and edit straight through them">Trace</button><button data-a="adjust" title="Move, turn and resize the photos. Nothing is drawn while this is on">Adjust photos</button></span></div>
<ul class="refList"></ul>
<div class="refEdit"><label>See-through <input type="range" data-a="op" min=".05" max="1" step=".01"></label>
<label>Width <input type="number" data-a="w" min="3" max="1200" step="1"> mm</label><label>Turn <input type="number" data-a="rot" min="-360" max="360" step="1"> °</label>
<div class="refRow"><button data-a="crop" title="Drag a box on the photo to lift that part out as its own piece, for example one finger">Cut out a piece</button><button data-a="whole" title="Show the whole photo again instead of only this piece">Whole photo</button><button data-a="front" title="Put this photo on top of the others">To front</button></div></div>
<p class="refHelp"></p>`;
  const q = a => panel.querySelector(`[data-a="${a}"]`), file = panel.querySelector('input[type=file]'), ul = panel.querySelector('.refList');
  function nums() { const it = cur(); if (!it) return; if (document.activeElement !== q('w')) q('w').value = Math.round(it.w * 10); if (document.activeElement !== q('rot')) q('rot').value = Math.round(((it.rot * 180 / Math.PI) % 360 + 540) % 360 - 180); q('op').value = it.op; }
  function list() {
    ul.textContent = '';
    for (const it of [...items].reverse()) {                                              // top of the list is in front
      const li = el('li', it.id === pick ? 'on' : ''), eye = el('input'), name = el('button', 'refName', it.name), bin = el('button', 'refBin', '✕');
      eye.type = 'checkbox'; eye.checked = !it.hide; eye.title = 'Show or hide this photo'; eye.setAttribute('aria-label', 'Show ' + it.name); eye.onchange = () => { it.hide = eye.checked ? 0 : 1; changed(); };
      name.title = 'Choose this photo'; name.onclick = () => { pick = it.id; if (it.hide) it.hide = 0; changed(); };
      bin.title = 'Remove this photo from the studio (the file on your computer is not touched)'; bin.setAttribute('aria-label', 'Remove ' + it.name); bin.onclick = () => drop(it);
      li.append(eye, name, bin); ul.append(li);
    }
    const it = cur(); panel.querySelector('.refEdit').hidden = !it; q('trace').setAttribute('aria-pressed', !adjust); q('adjust').setAttribute('aria-pressed', adjust); q('adjust').disabled = q('trace').disabled = !items.length;
    q('crop').setAttribute('aria-pressed', cropping); if (it) q('whole').disabled = it.crop.join() === '0,0,1,1'; nums();
    panel.querySelector('.refHelp').textContent = !items.length ? 'Add a photo of the tattoo or hand you want to follow. It lies over the flat hand, under your lines.'
      : cropping ? 'Drag a box over the part you want as its own piece.'
      : adjust ? 'Drag a photo to move it. Drag the round handle to turn and resize, or type exact numbers above. Nothing is drawn while adjusting.'
      : 'Photos are locked. Draw and edit as usual; everything goes straight through them.';
    button.setAttribute('aria-pressed', !panel.hidden); q('show').checked = on; q('show').disabled = !items.length; layer.classList.toggle('adjust', adjust);
  }
  panel.addEventListener('click', e => {
    const a = e.target.dataset?.a, it = cur(); if (!a) return;
    if (a === 'add') file.click();
    else if (a === 'trace') { adjust = false; cropping = false; changed(); }
    else if (a === 'adjust') { adjust = true; on = true; if (!it) pick = items[items.length - 1]?.id || null; changed(); }
    else if (a === 'crop' && it) { cropping = !cropping; adjust = true; changed(); }
    else if (a === 'whole' && it) { const m = imgs.get(it.img), [x, y, c, d] = it.crop; if (m) { const k = it.w / c, mx = (.5 - (x + c / 2)) * k, my = (.5 - (y + d / 2)) * k * m.h / m.w, cs = Math.cos(it.rot), sn = Math.sin(it.rot); it.u += mx * cs - my * sn; it.v -= mx * sn + my * cs; it.w = k; it.crop = [0, 0, 1, 1]; } changed(); }
    else if (a === 'front' && it) { items = items.filter(i => i !== it).concat(it); changed(); }
  });
  panel.addEventListener('input', e => {
    const a = e.target.dataset?.a, it = cur(), v = +e.target.value; if (a === 'show') { on = e.target.checked && items.length > 0; if (!on) { adjust = false; cropping = false; } changed(); return; }
    if (!it || !Number.isFinite(v)) return;
    if (a === 'op') it.op = clamp(v, .05, 1); else if (a === 'w' && v > 0) it.w = clamp(v / 10, .3, 120); else if (a === 'rot') it.rot = v * Math.PI / 180; else return;
    keep(); place(); redraw();
  });
  file.onchange = async () => { const f = [...file.files]; file.value = ''; if (f.length && !(await add(f))) say('Choose a picture file, such as a JPG or PNG.'); };
  button.onclick = () => { panel.hidden = !panel.hidden; if (panel.hidden) adjust = false; cropping = false; changed(); };
  layer.append(frame, knob, band); list();

  return {
    place, grab, add, start,
    get adjusting() { return on && adjust; },
    get state() { return { on, adjust, pick, cropping, items: items.map(i => ({ ...i, crop: [...i.crop] })) }; },
    show(v) { on = !!v && items.length > 0; changed(); },
    knob() { const it = cur(); return it ? knobAt(it, view()) : null; }
  };
}
