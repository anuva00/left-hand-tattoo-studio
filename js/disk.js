// Autosave to a folder on this computer (File System Access API: Chrome and Edge).
// Every change rewrites one design file, and the same text goes into a snapshot named for today, so each day
// worked on keeps its last state. The folder is remembered; the browser may ask to allow it again each session.

export const FILE = 'Left hand tattoo.json', SNAPS = 'Snapshots';
const DB = 'left-hand-tattoo', day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function idb(mode, run) {
  return new Promise((ok, no) => {
    const open = indexedDB.open(DB, 1); open.onupgradeneeded = () => open.result.createObjectStore('kv'); open.onerror = () => no(open.error);
    open.onsuccess = () => { const tx = open.result.transaction('kv', mode), rq = run(tx.objectStore('kv')); tx.oncomplete = () => { open.result.close(); ok(rq.result); }; tx.onerror = () => no(tx.error); };
  });
}
const text = async h => (await h.getFile()).text();
async function write(dir, name, body) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(body); await w.close(); }
async function readIf(dir, name) { try { return await text(await dir.getFileHandle(name)); } catch (e) { if (e.name === 'NotFoundError') return null; throw e; } }

// onState(state, info) is called on every change. onConnect(textOnDisk | null) returns the text to keep on disk.
export function makeDisk({ onState, onConnect }) {
  const d = { state: 'none', folder: '', at: null, error: '' }; let dir = null, queued = null, busy = false;
  const set = (state, more) => { Object.assign(d, { state }, more); onState(d); };
  if (!('showDirectoryPicker' in window)) { d.state = 'unsupported'; }

  async function connect() {
    try {
      const old = await readIf(dir, FILE), keep = await onConnect(old);       // the app decides which version wins
      if (old && keep && keep !== old) await write(await dir.getDirectoryHandle(SNAPS, { create: true }), `Before ${day()} ${new Date().toTimeString().slice(0, 8).replace(/:/g, '.')}.json`, old);
      set('ready', { folder: dir.name, error: '' }); if (keep) save(keep);
    } catch (e) { set('error', { error: e.message }); }
  }
  async function start() {
    if (d.state === 'unsupported') return onState(d);
    try { dir = await idb('readonly', s => s.get('dir')); } catch { dir = null; }
    if (!dir) return set('none');
    d.folder = dir.name;
    if (await dir.queryPermission({ mode: 'readwrite' }) === 'granted') await connect(); else set('paused');
  }
  async function choose() {                              // must be called from a click
    let h; try { h = await window.showDirectoryPicker({ id: 'tattoo', mode: 'readwrite', startIn: 'documents' }); } catch { return; }
    dir = h; try { await idb('readwrite', s => s.put(h, 'dir')); } catch { /* still works for this session */ }
    await connect();
  }
  async function resume() {                              // must be called from a click
    if (!dir) return choose();
    try { if (await dir.requestPermission({ mode: 'readwrite' }) === 'granted') await connect(); } catch (e) { set('error', { error: e.message }); }
  }
  async function adopt(handle) { dir = handle; await connect(); }       // tests hand in a folder directly

  function save(body) {
    if (!dir || d.state === 'paused' || d.state === 'none' || d.state === 'unsupported') return;
    queued = body; if (busy) return; busy = true; set('saving');
    (async () => {
      try {
        while (queued !== null) { const b = queued; queued = null; await write(dir, FILE, b); await write(await dir.getDirectoryHandle(SNAPS, { create: true }), `${day()}.json`, b); }
        set('ready', { at: new Date(), error: '' });
      } catch (e) { queued = null; set(e.name === 'NotAllowedError' ? 'paused' : 'error', { error: e.message }); }
      busy = false;
    })();
  }
  async function snapshots() {
    const out = []; try { const s = await dir.getDirectoryHandle(SNAPS); for await (const [name, h] of s.entries()) if (h.kind === 'file' && name.endsWith('.json')) out.push(name); } catch { /* none yet */ }
    return out.sort().reverse();
  }
  const open = async name => text(await (await dir.getDirectoryHandle(SNAPS)).getFileHandle(name));
  return { info: d, start, choose, resume, adopt, save, snapshots, open };
}
