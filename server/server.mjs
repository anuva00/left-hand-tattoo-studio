// Serves the studio and keeps the design on disk. Plain Node, no packages.
//   DATA_DIR/Left hand tattoo.json          the live design
//   DATA_DIR/Snapshots/YYYY-MM-DD.json      the last state of each day worked on
//   DATA_DIR/Snapshots/Before <time>.json       a design that a newer one from another computer replaced
//   DATA_DIR/Snapshots/Other copy <time>.json   unsaved work on a computer where the NAS had something newer
// This is the same layout as the studio's own autosave folder, so an existing folder can be copied in.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const DATA = process.env.DATA_DIR || '/data', PAGE = process.env.PAGE || new URL('./studio.html', import.meta.url), PORT = +(process.env.PORT || 8080);
const LIVE = path.join(DATA, 'Left hand tattoo.json'), SNAPS = path.join(DATA, 'Snapshots'), MAX = 50e6;
const tag = b => `"${createHash('sha256').update(b).digest('hex').slice(0, 24)}"`;
const readIf = f => fs.readFile(f).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
// Written beside the target and renamed over it, so a power cut cannot leave half a design.
async function write(file, body) { const t = file + '.tmp'; const h = await fs.open(t, 'w'); try { await h.writeFile(body); await h.sync(); } finally { await h.close(); } await fs.rename(t, file); }

const page = await fs.readFile(PAGE), zipped = gzipSync(page), pageTag = tag(page);
await fs.mkdir(SNAPS, { recursive: true });

let line = Promise.resolve();                            // saves happen one after another
const inTurn = job => { const p = line.then(job); line = p.catch(() => {}); return p; };

async function bodyOf(req) { const parts = []; let n = 0; for await (const c of req) { if ((n += c.length) > MAX) throw Object.assign(new Error('Too large'), { status: 413 }); parts.push(c); } return Buffer.concat(parts); }
function send(res, status, body = '', headers = {}) { res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers }); res.end(body); }
const JSONT = { 'content-type': 'application/json; charset=utf-8' };

// A name that is not taken yet, so no kept copy ever replaces another.
async function spare(name) { for (let i = 1; ; i++) { const f = path.join(SNAPS, name + (i > 1 ? ` (${i})` : '') + '.json'); if (!await readIf(f)) return f; } }

async function save(req, res, url, aside) {
  const at = url.searchParams.get('at') || ''; if (!/^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d$/.test(at)) return send(res, 400, 'Bad time');
  if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, 'JSON only');
  const body = await bodyOf(req); let o = null; try { o = JSON.parse(body); } catch { /* checked below */ }
  if (!o || !(Array.isArray(o.tree) || Array.isArray(o.strokes))) return send(res, 400, 'Not a design');
  await inTurn(async () => {
    if (aside) { await write(await spare(`Other copy ${at}`), body); return send(res, 204); }
    const old = await readIf(LIVE), have = old && tag(old), want = req.headers['if-match'];
    if (want ? want !== have : old) return send(res, 412, 'The design changed', have ? { etag: have } : {});
    if (old && url.searchParams.has('keep')) await write(await spare(`Before ${at}`), old);
    await write(LIVE, body); await write(path.join(SNAPS, at.slice(0, 10) + '.json'), body);
    send(res, 204, '', { etag: tag(body) });
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://studio'), p = decodeURIComponent(url.pathname), get = req.method === 'GET';
  if (p === '/api/design' && req.method === 'PUT') return save(req, res, url);
  if (p === '/api/aside' && req.method === 'PUT') return save(req, res, url, true);
  if (!get && req.method !== 'HEAD') return send(res, 405, 'Not allowed');
  if (p === '/' || p === '/index.html') {
    const h = { etag: pageTag, 'cache-control': 'no-cache', vary: 'accept-encoding' }; if (req.headers['if-none-match'] === pageTag) return send(res, 304, '', h);
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || ''), b = gz ? zipped : page;
    return send(res, 200, get ? b : '', { ...h, 'content-type': 'text/html; charset=utf-8', 'content-length': b.length, ...(gz ? { 'content-encoding': 'gzip' } : {}) });
  }
  if (p === '/api/studio') return send(res, 200, '{"app":"left-hand-tattoo"}', JSONT);
  if (p === '/api/design') {
    const b = await readIf(LIVE); if (!b) return send(res, 204); const t = tag(b);
    return req.headers['if-none-match'] === t ? send(res, 304, '', { etag: t }) : send(res, 200, b, { ...JSONT, etag: t });
  }
  if (p === '/api/snapshots') return send(res, 200, JSON.stringify((await fs.readdir(SNAPS)).filter(n => n.endsWith('.json') && !n.startsWith('.')).sort().reverse()), JSONT);
  const snap = p.match(/^\/api\/snapshots\/([^/\\]+\.json)$/); if (snap) { const b = await readIf(path.join(SNAPS, snap[1])); if (b) return send(res, 200, b, JSONT); }
  send(res, 404, 'Not found');
}

const server = http.createServer((req, res) => handle(req, res).catch(e => { if (!e.status && !(e instanceof URIError)) console.error(e); if (!res.headersSent) send(res, e.status || (e instanceof URIError ? 400 : 500), e.message, { connection: 'close' }); else res.destroy(); }));
server.listen(PORT, () => console.log(`Tattoo studio on port ${PORT}, designs in ${DATA}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 3000).unref(); });
