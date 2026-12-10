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
  const L = fs.readFileSync(path.join(APP, 'data', 'places.txt'), 'utf8').split('\n'), tz = L[1].split('\t'), a1 = {};
  const af = L[3].split('\t'); for (let i = 0; i + 1 < af.length; i += 2) a1[af[i]] = af[i + 1];   // regions: "US.WY" -> Wyoming
  return L.slice(4).map(l => l.split('\t')).filter(f => f.length >= 8).map(f => ({ name: f[0], alt: f[1], cc: f[2], a1: f[3], region: a1[f[2] + '.' + f[3]] || '', lat: +f[4], lon: +f[5], tz: tz[+f[6]], pop: +f[7] }));
})();
const validZone = z => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch (e) { return false; } };
/* a failure that names what could not be read and nothing of what was in it: safe for a public log */
export class Unread extends Error { constructor(what) { super(what); this.safe = what; } }
/* a place as people write it: "Town", "Town, CC" (country), "Town, ST" (a US state), a region alone ("Wyoming": its
   largest town), or "lat lon Zone/Name" */
export function placeOf(txt) {
  const t = String(txt || '').trim();
  const m = t.match(/^(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)\s+([A-Za-z_]+\/[A-Za-z_/+-]+)$/);
  if (m && validZone(m[3])) return { name: 'here', lat: +m[1], lon: +m[2], tz: m[3] };
  const parts = t.split(',').map(s => s.trim()).filter(Boolean), k = fold(parts[0] || ''), q = (parts[1] || '').toUpperCase(), q2 = fold(parts.slice(1).join(' '));
  const named = r => fold(r.name) === k || (r.alt && fold(r.alt) === k);
  const within = r => !q || r.cc === q || (r.cc === 'US' && r.a1 === q) || fold(r.region) === q2 || (q === 'USA' && r.cc === 'US') || (q === 'UK' && r.cc === 'GB');
  // a region named alone ("Wyoming", "Catalonia") is the region, not a small town of that name: its largest town stands for it
  let hits = k ? gaz.filter(r => fold(r.region) === k && within(r)) : [];
  if (!hits.length) hits = gaz.filter(r => named(r) && within(r));
  if (!hits.length) throw new Unread('place not found in the list of towns');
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
/* a birth line, as people write it: an optional label and a colon ("AB: "), then the date (1975-04-23, 23/04/1975 with
   / - or ., or 23 April 1975 and April 23, 1975 in English, Spanish or Italian), the time (15:30, 15.30, 3:30 pm; left
   out, noon), an optional "at" or comma, then the place. the label is what the letter calls that person or company;
   it lives in the secret with the rest, never in the repository */
const MONTHS = { jan: 1, ene: 1, gen: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, mag: 5, jun: 6, giu: 6, jul: 7, lug: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, ott: 10, nov: 11, dec: 12, dic: 12 };
export function chartOf(line, id, fallback) {
  let t = String(line || '').trim().replace(/\s+/g, ' '), label = fallback;
  const M = '([A-Za-zÀ-ÿ]{3,})\\.?', mon = w => MONTHS[fold(w).slice(0, 3)];
  // the date, wherever it stands in the line
  const forms = [
    [new RegExp('(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})'), x => [+x[1], +x[2], +x[3]]],                                  // 2026-10-16, 2026/10/16
    [new RegExp('(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4})'), x => +x[2] > 12 && +x[1] <= 12 ? [+x[3], +x[1], +x[2]] : [+x[3], +x[2], +x[1]]],   // 16/10/2026; 10/16/2026 when it can only be read so
    [new RegExp('(\\d{1,2})(?:st|nd|rd|th)? (?:de )?' + M + ',? (?:de )?(\\d{4})', 'i'), x => mon(x[2]) ? [+x[3], mon(x[2]), +x[1]] : null],   // 16 October 2026, 16 de octubre de 2026
    [new RegExp(M + ' (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})', 'i'), x => mon(x[1]) ? [+x[3], mon(x[1]), +x[2]] : null],   // October 16, 2026
  ];
  let y, mo, d, at = -1, len = 0;
  for (const [re, read] of forms) { const x = t.match(re); const v = x && read(x); if (v) { [y, mo, d] = v; at = x.index; len = x[0].length; break; } }
  if (at < 0) throw new Unread('date not understood (write it as 1975-04-23 or 23/04/1975)');
  if (mo < 1 || mo > 12 || d < 1 || new Date(Date.UTC(y, mo - 1, d)).getUTCDate() !== d) throw new Unread('date out of range');
  // before the date: the label ("AB:" or "AB"); after it: the time, if any, and the place
  const before = t.slice(0, at).replace(/[:,\s]+$/, '').trim();
  if (before) label = before;
  let rest = t.slice(at + len).replace(/^[\s,]+/, '').replace(/^(?:at|a las|alle|ore)\s+/i, '');
  let h = 12, mi = 0;
  const tm = rest.match(/^(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?=[\s,]|$)[\s,]*(.*)$/i);
  if (tm && (tm[2] || tm[3])) { h = +tm[1]; mi = +(tm[2] || 0); const ap = (tm[3] || '').toLowerCase().replace(/\./g, ''); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; rest = tm[4]; }
  if (h > 23 || mi > 59) throw new Unread('time out of range');
  const where = rest.replace(/^(?:in|en)\s+/i, '').replace(/^[\s,]+|[\s,.]+$/g, '').trim();
  if (!where) throw new Unread('no place after the date and time');
  const place = placeOf(where);
  const date = fromLocal(y, mo, d, h, mi, place.tz);
  return { id, name: label.replace(/[<>&"]/g, '').slice(0, 24), date: date.toISOString(), place: { name: 'birthplace', lat: place.lat, lon: place.lon, tz: place.tz } };
}

/* the hour the letter is due: GitHub's clock knows only UTC, so a workflow fires once for each of the place's two times
   of year and only the run whose UTC time is the wanted local time today goes on. a run started by hand always goes */
export function dueNow(cron, tz, want) {
  if (!cron) return true;
  const [mi, hr] = String(cron).trim().split(/\s+/).map(Number), now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hr, mi))).map(x => [x.type, x.value]));
  return +p.hour === want.h && +p.minute === want.m;
}

/* sent already today? GitHub's own schedule is late or skips runs, so a letter may be started by its clock, by an
   outside clock and by hand: any automatic start after the first that sent today stops here. it asks GitHub, with the
   run's own read-only token, for this workflow's runs of the day and looks for one whose send step succeeded. a start
   by hand (no LETTER_AUTO) always sends */
export async function sentToday(tz) {
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN, wf = process.env.LETTER_WORKFLOW, me = process.env.GITHUB_RUN_ID;
  if (!repo || !token || !wf) return false;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const since = new Date(new Date(day + 'T00:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);   // the day before in UTC: the local day may start then
  const api = async u => { const r = await fetch(`https://api.github.com/repos/${repo}/${u}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' } }); if (!r.ok) throw new Unread('could not ask GitHub for today\'s runs'); return r.json(); };
  const runs = (await api(`actions/workflows/${wf}/runs?created=%3E%3D${since}&per_page=50`)).workflow_runs || [];
  for (const run of runs) {
    if (String(run.id) === String(me)) continue;
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(run.created_at));
    if (local !== day) continue;
    const jobs = (await api(`actions/runs/${run.id}/jobs`)).jobs || [];
    if (jobs.some(j => (j.steps || []).some(s => s.name === 'send it' && s.conclusion === 'success'))) return true;
  }
  return false;
}
/* the run tells the workflow it has a letter to send: the send step runs only then */
export function due() { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'due=true\n'); }

/* is it still the letter's morning at the place? GitHub starts its scheduled runs hours late (in December 2026, 9 to
   16 hours), and a letter for 5:45 that comes at nine at night is worse than none: an automatic start sends only
   inside its window. a start by hand always sends */
export function inWindow(tz, from, to) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const m = +p.hour * 60 + +p.minute; return m >= from.h * 60 + from.m && m <= to.h * 60 + to.m;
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
