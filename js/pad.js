// Scratchpad: a strip of paper under the studio for trying strokes and sketching ideas without touching the design.
// A sketch is a list of strokes, each a flat list [x, y, w, x, y, w, ...] in CSS pixels from the pad's top-left
// corner, w being the pen pressure width factor. The app saves it with the design and can send it onto the hand.

export function makePad(canvas, { onChange, pressure }) {
  let strokes = [], cur = null, rubbing = false, penSeen = false, penAt = -1e9; const cx = canvas.getContext('2d');
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } return d; };
  function draw() {
    const d = size(); cx.setTransform(d, 0, 0, d, 0, 0); cx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight); cx.lineCap = cx.lineJoin = 'round'; cx.strokeStyle = cx.fillStyle = '#1b181b';
    for (const s of cur ? [...strokes, cur] : strokes) {
      if (s.length === 3) { cx.beginPath(); cx.arc(s[0], s[1], 1.3 * s[2], 0, 7); cx.fill(); continue; }
      for (let i = 3; i < s.length; i += 3) { cx.beginPath(); cx.moveTo(s[i - 3], s[i - 2]); cx.lineTo(s[i], s[i + 1]); cx.lineWidth = 2.4 * (s[i - 1] + s[i + 2]) / 2; cx.stroke(); }
    }
  }
  const at = e => { const b = canvas.getBoundingClientRect(); return [+(e.clientX - b.left).toFixed(1), +(e.clientY - b.top).toFixed(1)]; };
  const w = e => e.pointerType === 'pen' && pressure() ? +Math.min(2.2, Math.max(.3, .3 + 1.4 * (e.pressure || .5))).toFixed(2) : 1;
  function rub(x, y) {                                    // rubbing takes whole strokes away
    const n = strokes.length; strokes = strokes.filter(s => { for (let i = 0; i < s.length; i += 3) if (Math.hypot(s[i] - x, s[i + 1] - y) < 9) return false; return true; });
    if (strokes.length !== n) { draw(); return true; } return false;
  }
  let changed = false;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'pen') { penSeen = true; penAt = e.timeStamp; } else if (e.pointerType === 'touch' && penSeen) return;      // a resting palm does not draw
    if (cur || rubbing) return; canvas.setPointerCapture(e.pointerId); const [x, y] = at(e); changed = false;
    if (e.button === 5 || e.buttons & 32 || e.button === 2) { rubbing = e.pointerId; changed = rub(x, y); return; }
    if (e.button !== 0) return; cur = [x, y, w(e)]; cur.id = e.pointerId; draw();
  });
  canvas.addEventListener('pointermove', e => {
    if (rubbing === e.pointerId) { if (rub(...at(e))) changed = true; return; }
    if (!cur || cur.id !== e.pointerId) return;
    for (const ev of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const [x, y] = at(ev), n = cur.length; if (Math.hypot(x - cur[n - 3], y - cur[n - 2]) < 1.2) continue; cur.push(x, y, w(ev)); }
    draw();
  });
  const end = e => {
    if (rubbing === e.pointerId) { rubbing = false; if (changed) onChange(); return; }
    if (!cur || cur.id !== e.pointerId) return; const s = [...cur]; cur = null; strokes.push(s); draw(); onChange();
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  new ResizeObserver(draw).observe(canvas);
  const clean = list => Array.isArray(list) ? list.filter(s => Array.isArray(s) && s.length >= 3 && s.length % 3 === 0 && s.length <= 30000 && s.every(Number.isFinite)).slice(0, 2000).map(s => [...s]) : [];
  return {
    get: () => strokes, set(list) { strokes = clean(list); cur = null; draw(); },
    undo() { if (strokes.pop()) { draw(); onChange(); } }, clear() { if (strokes.length) { strokes = []; draw(); onChange(); } }, draw
  };
}
