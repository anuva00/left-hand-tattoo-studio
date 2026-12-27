// View cube: a small cube that turns with the hand. Click a face to look at that side, click a corner for the
// three-quarter (isometric) view from that corner, or drag it to turn the hand.
const FACES = [                                           // label, CSS placement, [yaw, pitch] of the camera
  ['Back', 'translateZ(var(--h))', [0, .05]], ['Palm', 'rotateY(180deg) translateZ(var(--h))', [Math.PI, .05]],
  ['Thumb', 'rotateY(90deg) translateZ(var(--h))', [Math.PI / 2, .05]], ['Little', 'rotateY(-90deg) translateZ(var(--h))', [-Math.PI / 2, .05]],
  ['Fingers', 'rotateX(90deg) translateZ(var(--h))', [0, 1.5]], ['Wrist', 'rotateX(-90deg) translateZ(var(--h))', [0, -1.5]]
];
const TITLE = { Back: 'Back of the hand', Palm: 'Palm', Thumb: 'Thumb side', Little: 'Little finger side', Fingers: 'Fingertips, from above', Wrist: 'From the wrist' };

const ISO = Math.atan(Math.SQRT1_2);                      // camera height for a view straight down a cube diagonal
const SIDE = { x: { 1: 'thumb side', [-1]: 'little finger side' }, y: { 1: 'wrist', [-1]: 'fingertips' }, z: { 1: 'back of the hand', [-1]: 'palm' } };

export function makeCube(box, { go, turn }) {
  const cube = document.createElement('div'); cube.className = 'cube'; box.append(cube);
  for (const [name, tf, view] of FACES) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = name; b.title = TITLE[name]; b.setAttribute('aria-label', TITLE[name]); b.style.transform = tf;
    b.addEventListener('click', () => { if (!moved) go(...view); }); cube.append(b);
  }
  const corners = [];                                      // x to the thumb, y down to the wrist, z out of the back of the hand
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const b = document.createElement('button'), label = `Corner view: ${SIDE.z[z]}, ${SIDE.x[x]}, ${SIDE.y[y]}`; b.type = 'button'; b.className = 'corner'; b.title = label; b.setAttribute('aria-label', label);
    b.addEventListener('click', () => { if (!moved) go(Math.atan2(x, z), -y * ISO); }); cube.append(b); corners.push({ b, at: `translate3d(calc(var(--h)*${x}),calc(var(--h)*${y}),calc(var(--h)*${z}))` });
  }
  let down = null, moved = false;
  box.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; moved = false; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', e => {
    if (!down) return; const dx = e.clientX - down[0], dy = e.clientY - down[1]; if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true; turn(dx, dy); down = [e.clientX, e.clientY];
  });
  const up = e => { if (!down) return; down = null; if (!moved) { const b = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.cube button'); if (b) b.click(); } setTimeout(() => { moved = false; }); };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', () => { down = null; });
  // e = the camera's world matrix (column-major). The cube shows the hand's axes as the camera sees them; CSS y points down.
  const F = [1, -1, 1], css = (e, inv) => { const m = []; for (let j = 0; j < 3; j++) { for (let i = 0; i < 3; i++) m.push((F[i] * F[j] * (inv ? e[j * 4 + i] : e[i * 4 + j])).toFixed(5)); m.push(0); } return `matrix3d(${m.join()},0,0,0,1)`; };
  return {
    set(e) {                                              // the corner dots are turned back so they always face the screen
      cube.style.transform = css(e); const back = ' ' + css(e, true) + ' translateZ(5px)';
      for (const c of corners) c.b.style.transform = c.at + back;
    }
  };
}
