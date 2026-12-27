// Autosave to the server this page came from (the Docker setup in server/). Same shape as makeDisk in disk.js.
// It needs no browser permission, so it works in every browser and over plain http on a home network.
//
// The design on the NAS is the real one. Each browser remembers which NAS version its own copy came from and the time
// stamp (t) that copy had, so it knows whether it holds changes the NAS has not seen:
//   no changes of its own      -> the NAS version is shown, however old or new the local copy looks
//   changes on that version    -> they are saved
//   changes on an older one    -> the newer edit is used, the other is kept in Snapshots, and the user is told
// An open page asks every few seconds whether another computer has saved something.

const two = n => String(n).padStart(2, '0');
const now = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
const LOOK = 3000, RETRY = 5000, KEY = 'left-hand-tattoo-nas', wait = ms => new Promise(ok => setTimeout(ok, ms));
const timeOf = text => { try { return JSON.parse(text).t || 0; } catch { return 0; } };

// True when this page is served by the studio server, rather than opened as a file or hosted elsewhere.
export async function onNas() {
  if (!/^https?:$/.test(location.protocol)) return false;
  try { const r = await fetch('api/studio', { cache: 'no-store' }); return r.ok && (await r.json()).app === 'left-hand-tattoo'; } catch { return false; }
}

// current() gives the design as text, stamp() its time, blank() whether it is still the untouched starter drawing,
// idle() whether nothing is being drawn or dragged, adopt(text) shows a design and says if it could be read.
export function makeNas({ onState, current, stamp, blank, idle, adopt, tell }) {
  const d = { state: 'none', folder: 'NAS', at: null, error: '', nas: true };
  let base = null, busy = false, again = false, retry = 0;
  try { base = JSON.parse(localStorage.getItem(KEY)); } catch { /* nothing remembered */ }
  const set = (state, more) => { Object.assign(d, { state }, more); onState(d); };
  const mark = (v, t) => { base = { v, t }; d.at = new Date(); try { localStorage.setItem(KEY, JSON.stringify(base)); } catch { /* private window */ } };
  const unsaved = () => !blank() && stamp() !== 0 && stamp() !== base?.t;
  const ask = async (path, opt = {}, fine = []) => { const r = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(15000), ...opt }); if (!r.ok && !fine.includes(r.status)) throw new Error('error ' + r.status); return r; };
  const type = { 'content-type': 'application/json' };
  const putOpt = (body, v) => ({ method: 'PUT', body, headers: { ...type, ...(v ? { 'if-match': v } : { 'if-none-match': '*' }) } });
  const link = (path, keep) => `api/${path}?at=${encodeURIComponent(now())}${keep ? '&keep=1' : ''}`;

  // Saves on top of version v. False when the NAS holds another version by now.
  async function put(body, v, keep) { const r = await ask(link('design', keep), putOpt(body, v), [412]); if (r.status === 412) return false; mark(r.headers.get('etag'), timeOf(body)); return true; }

  async function sync() {
    for (let i = 0; i < 20; i++) {
      const r = await ask('api/design'), theirs = r.status === 204 ? null : await r.text(), v = r.headers.get('etag'), mine = current(), t = stamp();
      if (theirs === null) { if (await put(mine, null)) return; continue; }
      if (theirs === mine || (t && t === timeOf(theirs))) return mark(v, t);                 // the same edit
      const own = unsaved(), clash = own && base?.v !== v;
      if (own && (!clash || t > timeOf(theirs))) {
        if (!await put(mine, v, clash)) continue;
        if (clash) tell('The NAS had a different version from another computer. Your newer one is used, and the other is kept under Saved > snapshots.'); return;
      }
      if (!idle()) { await wait(300); i--; continue; }                                       // never swap the design mid-stroke
      if (clash) await ask(link('aside'), putOpt(mine, null));
      if (!adopt(theirs)) { if (await put(mine, v, true)) return; continue; }                 // unreadable file: kept as a snapshot
      mark(v, stamp()); if (clash) tell('Another computer saved a newer version, so that one is open. What you had here is kept under Saved > snapshots.'); return;
    }
    throw new Error('other computers keep saving');
  }
  async function run(check) {                            // one at a time; edits made meanwhile are saved at the end
    if (busy) { again = true; return; } busy = true; clearTimeout(retry);
    try {
      if (check) await sync();
      do { again = false; if (unsaved()) { set('saving'); if (!base || !await put(current(), base.v)) await sync(); } } while (again);
      set('ready', { error: '' });
    } catch (e) { set('error', { error: 'The NAS did not answer (' + e.message + '). Your changes are kept in this browser and go to the NAS as soon as it is back.' }); retry = setTimeout(resume, RETRY); }
    busy = false;
  }
  const resume = () => run(true), save = () => { if (d.state === 'error') resume(); else run(false); };

  async function look() {
    if (document.hidden || busy || d.state !== 'ready' || !idle()) return;
    try { if ((await ask('api/design', { headers: base ? { 'if-none-match': base.v } : {} }, [304])).status !== 304) resume(); } catch { resume(); }
  }
  // Closing the page right after a change: send it on the way out. Sent twice is harmless, it is the same edit.
  function leave() { if (unsaved() && base && d.state !== 'error') fetch(link('design'), { ...putOpt(current(), base.v), keepalive: true }).catch(() => {}); }
  const big = () => new Blob([current()]).size > 60000;  // browsers refuse larger saves from a closing page

  function start() {
    setInterval(look, LOOK); addEventListener('focus', look); addEventListener('online', resume);
    document.addEventListener('visibilitychange', () => document.hidden ? save() : look());
    addEventListener('pagehide', leave);
    addEventListener('beforeunload', e => { if (unsaved() && (d.state === 'error' || big())) e.preventDefault(); });
    return resume();
  }
  const snapshots = async () => (await ask('api/snapshots')).json();
  const open = async name => (await ask('api/snapshots/' + encodeURIComponent(name))).text();
  return { info: d, start, choose: resume, resume, save, snapshots, open };
}
