/* the daily letter: the app itself, run in a headless Chrome, reads the day and writes it as an email.
   usage: node tools/newsletter/build.mjs <out dir>        (run from the siderarium folder)
   environment:
     NATAL_CHART       the birth moment and place, one line: "YYYY-MM-DD HH:MM Town" (local time of birth), or
                       "YYYY-MM-DD HH:MM Town, CC" (two-letter country), or "YYYY-MM-DD HH:MM lat lon Zone/Name"
     NEWSLETTER_PLACE  the city whose sky and hours the letter reads: a town of data/places.txt, or "lat lon Zone/Name"
     NEWSLETTER_LANG   en (default) or es
     CHROME_BIN        the browser (default: google-chrome)
     LETTER_CRON       the schedule that started the run (github.event.schedule); unset when started by hand
   writes <out>/letter.html, <out>/letter.txt, <out>/subject.txt and <out>/sky.jpg (the sky at sunrise).

   PRIVATE BY DESIGN. The birth data and the place come only from the environment (the repository's encrypted secrets)
   and never reach a file of the repository, a log or an artifact. This script prints nothing but the name of the step
   that failed: no value, no message from an error, no stack. Chrome's own output is thrown away. The browser loads
   the app from a server on this machine only, and the app makes no request elsewhere (its content policy). */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

const OUT = process.argv[2];
const APP = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
let step = 'start';
const fail = () => { console.log(`letter: failed at ${step}`); process.exit(1); };   // the step's name only: never what it was working on
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const LANG = process.env.NEWSLETTER_LANG === 'es' ? 'es' : 'en';

/* ---------- places: the app's own gazetteer, read the way the app reads it ---------- */
step = 'places';
const fold = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const gaz = (() => {
  const L = fs.readFileSync(path.join(APP, 'data', 'places.txt'), 'utf8').split('\n'), tz = L[1].split('\t');
  return L.slice(4).map(l => l.split('\t')).filter(f => f.length >= 8).map(f => ({ name: f[0], alt: f[1], cc: f[2], lat: +f[4], lon: +f[5], tz: tz[+f[6]], pop: +f[7] }));
})();
const validZone = z => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch (e) { return false; } };
function placeOf(txt) {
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
function fromLocal(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms; };
  let t = guess - off(guess); t = guess - off(t); return new Date(t);
}
step = 'natal';
const natal = (() => {
  const t = String(process.env.NATAL_CHART || '').trim();
  /* forgiving, as people write it: 1975-04-23 or 23/04/1975 (also with - or .), 15:30 or 15.30, an optional "at" or
     comma, then the town */
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T,]+(?:at\s+)?(\d{1,2})[:.h](\d{2})[\s,]+(.+)$/i);
  const dmy = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})[ ,]+(?:at\s+)?(\d{1,2})[:.h](\d{2})[\s,]+(.+)$/i);
  const m = iso ? [iso[1], iso[2], iso[3], iso[4], iso[5], iso[6]] : dmy ? [dmy[3], dmy[2], dmy[1], dmy[4], dmy[5], dmy[6]] : null;
  if (!m || +m[1] < 1 || +m[1] > 12 || +m[2] < 1 || +m[2] > 31 || +m[3] > 23 || +m[4] > 59) throw new Error('natal');
  const [y, mo, d, h, mi, where] = [+m[0], +m[1], +m[2], +m[3], +m[4], m[5]];
  const place = placeOf(where);
  const date = fromLocal(y, mo, d, h, mi, place.tz);
  // the chart's name is a mark the letter replaces with "you": the app names charts by their names, the letter speaks to its reader
  return { id: 'letter1', name: 'NATALMARK', date: date.toISOString(), place: { name: 'birthplace', lat: place.lat, lon: place.lon, tz: place.tz } };
})();
step = 'place';
const here = placeOf(process.env.NEWSLETTER_PLACE);
/* GitHub's clock knows only UTC: the workflow fires twice, an hour apart, and only the run whose UTC time is 5:45 at the
   letter's place today writes (summer or winter time decides which). a run started by hand always writes */
step = 'clock';
const SEND_AT = { h: 5, m: 45 };
if (process.env.LETTER_CRON) {
  const [mi, hr] = process.env.LETTER_CRON.trim().split(/\s+/).map(Number), now = new Date();
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: here.tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hr, mi))).map(x => [x.type, x.value]));
  if (+p.hour !== SEND_AT.h || +p.minute !== SEND_AT.m) { console.log('letter: not this run'); process.exit(0); }
}

/* ---------- the app, served on this machine only ---------- */
step = 'server';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(APP, u === '/' ? 'index.html' : u);
  if (!f.startsWith(APP + path.sep) && f !== APP) { res.writeHead(403).end(); return; }
  fs.readFile(f, (e, b) => { if (e) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(b); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

/* ---------- a headless Chrome, driven over its own debugging protocol: no package from npm ---------- */
step = 'chrome';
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

try {
  /* the chart, in this browser's own storage, as the app keeps it; the clock at the letter's place */
  step = 'storage';
  await view(1280, 900);
  await go(`${ORIGIN}/index.html?wall=1`, 800);
  await run(a => { localStorage.clear(); localStorage.setItem('cw.natal', JSON.stringify(a.natal)); localStorage.setItem('cw.charts', JSON.stringify([a.natal])); localStorage.setItem('cw.lang', JSON.stringify(a.lang)); localStorage.setItem('cw.hint1', 'true'); }, { natal, lang: LANG });
  const at = `lat=${here.lat}&lon=${here.lon}&tz=${encodeURIComponent(here.tz)}&name=${encodeURIComponent(here.name)}&lang=${LANG}`;
  /* the day the letter is for: today at the place. its sky is read at noon, the middle of the day the reader has ahead,
     not at the minute the letter happens to be written (before dawn) */
  const today = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: here.tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const noon = fromLocal(+today.year, +today.month, +today.day, 12, 0, here.tz).toISOString();

  /* the sky of the day: the caption's words, the day's ruler and its angel, and the opening for a work */
  step = 'sky';
  await go(`${ORIGIN}/index.html?mode=clock&${at}&t=${noon}`);
  const sky = await run(() => {
    const i = SD.i18n, S = SD.app.S, st = S.state, c = SD.render.captionLines(st), plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const office = key => { const g = SD.glossary.byKey(key), t = g && g[i.lang] && g[i.lang][1]; const m = t && t.match(/(?:office|oficio)[^:]*:\s*([^.]+)/i); return m ? m[1].trim() : ''; };
    const ANGEL = { sun: 'michael', moon: 'gabriel', mercury: 'raphael', venus: 'anael', mars: 'samael', jupiter: 'sachiel', saturn: 'cassiel' };
    const P = k => i.cap1(i.planet(k)), tz = S.place.tz;
    const hm = ms => new Intl.DateTimeFormat(i.locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(ms);
    const dayName = ms => new Intl.DateTimeFormat(i.locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(ms);
    /* the opening: over the next day, each planet's own hours, and within them the minutes it rises or culminates; a
       window the talisman rules pass whole comes first; else the planet strongest in its sign (its own sign or
       exaltation, then its terms or triplicity), rising or culminating in its own hour; else the day ruler's first hour */
    /* the planetary day that holds noon: from today's sunrise to tomorrow's. its hours from now on are the ones offered */
    const T = SD.talismans, sky = T.Sky(), now = Date.now(), place = S.place, cands = [], pdays = [T.Days(place).of(st.date.getTime())].filter(Boolean);
    for (const pd of pdays) {
      for (const k of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']) for (const h of T.hoursFor(pd, k)) {
        if (h.end < now) continue;
        const tier = T.tierOf(k, SD.engine.lonOf(k, new Date((h.start + h.end) / 2)));
        const wins = T.angleWindows(k, h.start, h.end, place, sky).filter(w => w.end > now && w.end - w.start >= 8 * 6e4);
        for (const w of wins) { const j = T.judge(k, w.best, place, { houses: S.houses }); cands.push({ k, start: w.start, end: w.end, angle: w.which, tier, full: !!j.ok, day: k === pd.ruler }); }
        if (!wins.length) cands.push({ k, start: h.start, end: h.end, angle: null, tier, full: false, day: k === pd.ruler });
      } }
    const score = x => (x.full ? 100 : 0) + (x.tier === 1 ? 30 : x.tier === 2 ? 15 : x.tier === 0 ? 0 : -40) + (x.angle ? 12 : 0) + (x.day ? 6 : 0) - (k => k === 'mars' || k === 'saturn' ? 8 : 0)(x.k);
    cands.sort((a, b) => score(b) - score(a) || a.start - b.start);
    const best = cands[0];
    const open = best && { planet: P(best.k), when: `${hm(best.start)}–${hm(best.end)}`, dayOf: dayName(best.start), angle: best.angle, tier: best.tier, full: best.full, day: best.day, office: office(ANGEL[best.k]), angel: i.cap1(ANGEL[best.k]) };
    // events: the slow planets' exact aspects are left out, being already among the day's aspects
    const ruler = pdays.length ? pdays[0].ruler : st.hour.dayRuler;
    const asp = (st.aspects || []).filter(a => a.orb < 1.5 && !(a.a === 'moon' || a.b === 'moon')).slice(0, 3).map(a => `${P(a.a)} ${i.aspect(a.aspect)} ${P(a.b)}`);
    const pd0 = pdays[0], rise = pd0 ? pd0.rise : null, set = pd0 ? pd0.set : null;
    return { rise, riseTxt: rise ? hm(rise) : '', setTxt: set ? hm(set) : '', label: plain(c.label), op: plain(c.state), opLabel: plain(c.opLabel), title: plain(c.title), reason: plain(c.reason), l1: plain(c.l1), d1: plain(c.detail1), mansion: plain(c.mansion), decan: plain(c.decan),
      asp, dayRuler: P(ruler), dayAngel: i.cap1(ANGEL[ruler]), dayOffice: office(ANGEL[ruler]), events: (st.events || []).filter(e => e.type !== 'outer exact').map(e => plain(e.type === 'station' ? `${P(e.planet)} ${i.t('ui.kv.turning')[e.direction] || ''}` : e.type === 'cazimi' ? `${P(e.planet)} cazimi` : `${e.kind || ''} ${i.t('ui.kv.' + e.type) || ''}`).replace(/ui\.kv\.\w+/g, '')).filter(Boolean), open, date: dayName(now), stateKey: c.stateKey };
  });

  /* the transits to the chart, and the stone of the day, as the Transits view reads them */
  step = 'transits';
  await go(`${ORIGIN}/index.html?mode=synastry&${at}`);
  const me = await run(lang => {
    const i = SD.i18n, st = SD.app.S.state, c = SD.render.captionLines(st), plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const you = s => plain(s).replace(/NATALMARK[’']s/g, lang === 'es' ? 'tu' : 'your').replace(/NATALMARK/g, lang === 'es' ? 'ti' : 'you');
    const stone = document.querySelector('#readout [data-sec="transits.stone"]');
    return { grade: you(c.state), title: you(c.title), reason: you(c.reason), houses: you(c.detail1), figure: you(c.detail2),
      stone: stone ? [stone.querySelector('.verdict'), stone.querySelector('.note')].filter(Boolean).map(e => you(e.textContent)) : [] };
  }, LANG);

  /* the sky as art: the wallpaper's square, the place's horizon, the moment of the letter */
  step = 'art';
  await view(1080, 1080);
  await go(`${ORIGIN}/index.html?wall=1&mode=clock&${at}${sky.rise ? `&t=${new Date(sky.rise).toISOString()}` : `&t=${noon}`}`, 3500);   // the sky as it stood at sunrise
  const shot = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'sky.jpg'), Buffer.from(shot.data, 'base64'));

  /* ---------- the letter ---------- */
  step = 'write';
  const W = LANG === 'es'
    ? { sun: (r, s) => `Sale el sol ${r} · se pone ${s}`, artAt: r => `el cielo al amanecer, ${r}`, asp: 'Aspectos del día', sky: 'El cielo de hoy', good: 'Bueno para', open: 'La apertura del día', you: 'Tus tránsitos', stone: 'Tu piedra de hoy', events: 'Hoy', full: 'una ventana de talismán completa', rising: 'ascendiendo', culminating: 'culminando', own: 'en su domicilio o exaltación', terms: 'en sus términos o triplicidad', hourOf: p => `en su propia hora`, dayOf: (p, a) => `Día de ${p} (${a})`, openApp: 'Abrir en Siderarium', openTr: 'Ver tus tránsitos', foot: 'Siderarium · escrito cada mañana a partir de tu propio cielo.' }
    : { sun: (r, s) => `Sunrise ${r} · sunset ${s}`, artAt: r => `the sky at sunrise, ${r}`, asp: 'Aspects of the day', sky: 'The sky today', good: 'Good for', open: 'The opening of the day', you: 'Your transits', stone: 'Your stone today', events: 'Today', full: 'a full talisman window', rising: 'rising', culminating: 'culminating', own: 'in its own sign or exaltation', terms: 'in its terms or triplicity', hourOf: p => `in its own hour`, dayOf: (p, a) => `Day of ${p} (${a})`, openApp: 'Open in Siderarium', openTr: 'See your transits', foot: 'Siderarium · written each morning from your own sky.' };
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const o = sky.open;
  const openLine = o ? `${o.planet} · ${o.when}${o.dayOf !== sky.date ? ` (${o.dayOf})` : ''}` : '';
  const openWhy = o ? [o.full ? W.full : '', o.angle === 'asc' ? W.rising : o.angle === 'mc' ? W.culminating : '', W.hourOf(o.planet), o.tier === 1 ? W.own : o.tier === 2 ? W.terms : ''].filter(Boolean).join(', ') : '';
  const app = 'https://siderarium.com/app/';
  const subject = `Siderarium · ${sky.date} · ${sky.op}`;
  const H = (t, b) => `<tr><td style="padding:18px 24px 0"><div style="font:600 11px/1.4 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#a39d8f">${esc(t)}</div>${b}</td></tr>`;
  const P1 = (t, big) => `<div style="font:${big ? '500 22px/1.25' : '400 15px/1.5'} -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${big ? '#f1ede4' : '#d9d4c8'};margin-top:${big ? 6 : 4}px">${t}</div>`;
  const small = t => `<div style="font:400 13px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#a39d8f;margin-top:4px">${t}</div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#000"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#000"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#0b0b0c">
<tr><td style="padding:22px 24px 6px;font:500 12px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;letter-spacing:.32em;color:#f1ede4">SIDERARIUM <span style="letter-spacing:.04em;color:#a39d8f;font-weight:400">· ${esc(sky.date)}</span></td></tr>
<tr><td><a href="${app}"><img src="cid:sky" width="560" alt="${esc(sky.riseTxt ? W.artAt(sky.riseTxt) : sky.title)}" style="display:block;width:100%;height:auto;border:0"></a></td></tr>
${sky.riseTxt ? `<tr><td style="padding:10px 24px 0;font:500 14px/1.4 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#e8c66a">☉ ${esc(W.sun(sky.riseTxt, sky.setTxt))}</td></tr>` : ''}
${H(W.sky, P1(`${esc(sky.opLabel)} <b style="color:${sky.stateKey === 'work' ? '#6fcf8e' : sky.stateKey === 'avoid' ? '#ff7a5c' : '#e8c66a'}">${esc(sky.op)}</b>`, true) + P1(esc(sky.title)) + small(esc(sky.reason)) + (sky.asp.length > 1 ? small(`${esc(W.asp)}: ${esc(sky.asp.join(' · '))}`) : '') + (sky.events.length ? small(`${esc(W.events)}: ${esc(sky.events.join(' · '))}`) : ''))}
${H(W.good, P1(`<b>${esc(W.dayOf(sky.dayRuler, sky.dayAngel))}</b>: ${esc(sky.dayOffice)}.`))}
${o ? H(W.open, P1(`<b>${esc(openLine)}</b>`) + small(`${esc(openWhy)}. ${esc(o.angel)}: ${esc(o.office)}.`)) : ''}
${H(W.you, P1(`<b>${esc(me.grade)}</b> · ${esc(me.title)}`) + (me.reason ? small(esc(me.reason)) : '') + (me.figure ? small(esc(me.figure)) : ''))}
${me.stone.length ? H(W.stone, P1(`<b>${esc(me.stone[0])}</b>`) + me.stone.slice(1).map(s => small(esc(s))).join('')) : ''}
<tr><td style="padding:22px 24px 8px"><a href="${app}" style="display:inline-block;padding:10px 16px;border:1px solid #5b574f;border-radius:3px;color:#f1ede4;text-decoration:none;font:500 14px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif">${esc(W.openApp)}</a>
<a href="${app}?mode=synastry" style="display:inline-block;margin-left:8px;padding:10px 16px;border:1px solid #5b574f;border-radius:3px;color:#f1ede4;text-decoration:none;font:500 14px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif">${esc(W.openTr)}</a></td></tr>
<tr><td style="padding:14px 24px 26px;font:400 12px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#6f6a60">${esc(W.foot)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`SIDERARIUM · ${sky.date}`, ...(sky.riseTxt ? [W.sun(sky.riseTxt, sky.setTxt)] : []), '', `${W.sky.toUpperCase()}`, `${sky.opLabel} ${sky.op}`, sky.title, sky.reason, ...(sky.asp.length > 1 ? [`${W.asp}: ${sky.asp.join(' · ')}`] : []), ...(sky.events.length ? [`${W.events}: ${sky.events.join(' · ')}`] : []), '',
    W.good.toUpperCase(), `${W.dayOf(sky.dayRuler, sky.dayAngel)}: ${sky.dayOffice}.`, '',
    ...(o ? [W.open.toUpperCase(), openLine, `${openWhy}. ${o.angel}: ${o.office}.`, ''] : []),
    W.you.toUpperCase(), `${me.grade} · ${me.title}`, me.reason, me.figure, '',
    ...(me.stone.length ? [W.stone.toUpperCase(), ...me.stone, ''] : []), app].filter(l => l !== undefined).join('\n');
  fs.writeFileSync(path.join(OUT, 'letter.html'), html);
  fs.writeFileSync(path.join(OUT, 'letter.txt'), text);
  fs.writeFileSync(path.join(OUT, 'subject.txt'), subject);
  step = 'done';
} finally {
  try { ws.close(); } catch (e) { /* closed */ }
  try { chrome.kill('SIGKILL'); } catch (e) { /* gone */ }
  server.close();
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) { /* the runner is thrown away anyway */ }
}
console.log('letter: built');
process.exit(0);
