// Autosave to the server this page came from (the Docker setup in server/). Same shape as makeDisk in disk.js.
// It needs no browser permission, so it works in every browser and over plain http on a home network.
// The server names each version of the design; a save says which version it replaces, so a second computer or tab
// cannot silently overwrite newer work: the newest edit wins and the other one is kept as a "Before" snapshot.

const two = n => String(n).padStart(2, '0');
const now = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
const RETRY = 10000;

// True when this page is served by the studio server, rather than opened as a file or hosted elsewhere.
export async function onNas() {
  if (!/^https?:$/.test(location.protocol)) return false;
  try { const r = await fetch('api/studio', { cache: 'no-store' }); return r.ok && (await r.json()).app === 'left-hand-tattoo'; } catch { return false; }
}

export function makeNas({ onState, onConnect }) {
  const d = { state: 'none', folder: 'NAS', at: null, error: '', nas: true };
  let version = null, synced = null, queued = null, busy = false, retry = 0;
  const set = (state, more) => { Object.assign(d, { state }, more); onState(d); };
  const fail = e => { set('error', { error: 'The NAS did not answer (' + e.message + '). Your design is still kept in this browser, and saving is retried by itself.' }); clearTimeout(retry); retry = setTimeout(resume, RETRY); };
  const get = async (path, headers) => { const r = await fetch(path, { cache: 'no-store', headers }); if (!r.ok && r.status !== 304) throw new Error('error ' + r.status); return r; };

  async function put(body, keepOld) {
    const r = await fetch(`api/design?at=${encodeURIComponent(now())}${keepOld ? '&keep=1' : ''}`, { method: 'PUT', body, headers: { 'content-type': 'application/json', ...(version ? { 'if-match': version } : { 'if-none-match': '*' }) } });
    if (r.status === 412) return false;                  // someone else saved in between
    if (!r.ok) throw new Error('error ' + r.status);
    version = r.headers.get('etag'); synced = body; return true;
  }
  // Reads the design on the NAS, lets the app decide which one wins, and writes ours if it does.
  async function sync() {
    for (let i = 0; i < 5; i++) {
      const r = await get('api/design'), old = r.status === 204 ? null : await r.text(); version = r.headers.get('etag'); synced = old;
      const keep = await onConnect(old); if (!keep || keep === old || await put(keep, !!old)) return;
    }
    throw new Error('another window keeps saving');
  }
  // One request chain at a time; whatever changed meanwhile is saved at the end.
  async function run(first) {
    if (busy) return; busy = true; clearTimeout(retry);
    try {
      if (first) await first();
      while (queued !== null) { const b = queued; queued = null; if (b !== synced && !await put(b)) await sync(); }
      set('ready', { at: new Date(), error: '' });
    } catch (e) { queued = null; fail(e); }
    busy = false;
  }
  function resume() { return run(sync); }
  function save(body) { queued = body; if (busy) return; if (body === synced) { queued = null; return; } set('saving'); run(d.at ? null : sync); }
  // Coming back to this window: pick up what another computer saved.
  function look() {
    if (document.hidden || busy || d.state !== 'ready') return;
    run(async () => { const r = await get('api/design', version ? { 'if-none-match': version } : {}); if (r.status === 200) await sync(); });
  }
  addEventListener('focus', look); document.addEventListener('visibilitychange', look);

  const snapshots = async () => (await get('api/snapshots')).json();
  const open = async name => (await get('api/snapshots/' + encodeURIComponent(name))).text();
  return { info: d, start: resume, choose: resume, resume, save, snapshots, open };
}
