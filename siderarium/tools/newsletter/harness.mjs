/* what the two letters share: the app's gazetteer, birth lines, and the app itself served on this machine and driven in a
   headless Chrome over its own debugging protocol, with no package from npm. PRIVATE BY DESIGN: nothing here prints. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

export const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const fold = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const gaz = (() => {
  const L = fs.readFileSync(path.join(APP, 'data', 'places.txt'), 'utf8').split('\n'), tz = L[1].split('\t');
  return L.slice(4).map(l => l.split('\t')).filter(f => f.length >= 8).map(f => ({ name: f[0], alt: f[1], cc: f[2], lat: +f[4], lon: +f[5], tz: tz[+f[6]], pop: +f[7] }));
})();
const validZone = z => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch (e) { return false; } };
export function placeOf(txt) {
  const t = String(txt || '').trim();
  const m = t.match(/^(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)\s+([A-Za-z_]+\/[A-Za-z_/+-]+)$/);
  if (m && validZone(m[3])) return { name: 'here', lat: +m[1], lon: +m[2], tz: m[3] };
  const [nm, cc] = t.split(',').map(s => s.trim()), k = fold(nm);
  const hits = gaz.filter(r => (fold(r.name) === k || (r.alt && fold(r.alt) === k)) && (!cc || r.cc === cc.toUpperCase()));
  if (!hits.length) throw new Error('place');
  const r = hits.sort((a, b) => b.pop - a.pop)[0];          // the largest town of that name
  return { name: r.name, lat: r.lat, lon: r.lon, tz: r.tz };
}
/* a local wall time in a zone, as an instant: two corrections through the zone's own clock */
export function fromLocal(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms; };
  let t = guess - off(guess); t = guess - off(t); return new Date(t);
}
/* a birth line, as people write it: an optional label and a colon ("AB: "), then 1975-04-23 or 23/04/1975 (also with
   - or .), 15:30 or 15.30, an optional "at" or comma, then the town. the label is what the letter calls that person;
   it lives in the secret with the rest, never in the repository */
export function chartOf(line, id, fallback) {
  let t = String(line || '').trim(), label = fallback;
  const lm = t.match(/^([^:\d][^:]{0,23}):\s*(.+)$/); if (lm) { label = lm[1].trim(); t = lm[2]; }
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T,]+(?:at\s+)?(\d{1,2})[:.h](\d{2})[\s,]+(.+)$/i);
  const dmy = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})[ ,]+(?:at\s+)?(\d{1,2})[:.h](\d{2})[\s,]+(.+)$/i);
  const m = iso ? [iso[1], iso[2], iso[3], iso[4], iso[5], iso[6]] : dmy ? [dmy[3], dmy[2], dmy[1], dmy[4], dmy[5], dmy[6]] : null;
  if (!m || +m[1] < 1 || +m[1] > 12 || +m[2] < 1 || +m[2] > 31 || +m[3] > 23 || +m[4] > 59) throw new Error('chart');
  const [y, mo, d, h, mi, where] = [+m[0], +m[1], +m[2], +m[3], +m[4], m[5]];
  const place = placeOf(where);
  const date = fromLocal(y, mo, d, h, mi, place.tz);
  return { id, name: label.replace(/[<>&"]/g, ''), date: date.toISOString(), place: { name: 'birthplace', lat: place.lat, lon: place.lon, tz: place.tz } };
}

/* the hour the letter is due: GitHub's clock knows only UTC, so a workflow fires once for each of the place's two times
   of year and only the run whose UTC time is the wanted local time today goes on. a run started by hand always goes */
export function dueNow(cron, tz, want) {
  if (!cron) return true;
  const [mi, hr] = String(cron).trim().split(/\s+/).map(Number), now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hr, mi))).map(x => [x.type, x.value]));
  return +p.hour === want.h && +p.minute === want.m;
}

/* the app on a server of this machine only, and a Chrome to read it with */
export async function startApp() {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(APP, u === '/' ? 'index.html' : u);
    if (!f.startsWith(APP + path.sep) && f !== APP) { res.writeHead(403).end(); return; }
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(b); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const ORIGIN = `http://127.0.0.1:${server.address().port}`;

  /* ---------- a headless Chrome, driven over its own debugging protocol: no package from npm ---------- */
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'letter-'));
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${prof}`, 'about:blank'], { stdio: 'ignore' });
  const port = await (async () => { for (let i = 0; i < 100; i++) { try { return +fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch (e) { await new Promise(r => setTimeout(r, 100)); } } throw new Error('port'); })();
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let seq = 0; const waits = new Map(), loads = [];
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && waits.has(m.id)) { const w = waits.get(m.id); waits.delete(m.id); m.error ? w.no(new Error('cdp')) : w.ok(m.result); } else if (m.method === 'Page.loadEventFired') loads.splice(0).forEach(f => f()); };
  const cdp = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; waits.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  await cdp('Page.enable');
  const go = async (url, settle = 2500) => { const loaded = new Promise(r => loads.push(r)); await cdp('Page.navigate', { url }); await loaded; await sleep(settle); };
  const run = async (fn, arg) => { const r = await cdp('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg)})`, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error('eval'); return r.result.value; };
  const view = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });

  const close = () => { try { ws.close(); } catch (e) { /* closed */ } try { chrome.kill('SIGKILL'); } catch (e) { /* gone */ } server.close(); try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* the runner is thrown away anyway */ } };
  return { ORIGIN, cdp, go, run, view, sleep, close };
}
