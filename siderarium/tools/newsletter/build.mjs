/* the daily letter: the app itself, run in a headless Chrome, reads the day and writes it as an email.
   usage: node tools/newsletter/build.mjs <out dir>        (run from the siderarium folder)
   environment:
     NATAL_CHART       the birth moment and place, one line: "YYYY-MM-DD HH:MM Town" (local time of birth), or
                       "YYYY-MM-DD HH:MM Town, CC" (two-letter country), or "YYYY-MM-DD HH:MM lat lon Zone/Name"
     PARTNER_CHART     optional, a second person's birth line in the same form: their day, and the pair's day
     PAIR_TYPE         optional, what the two are to each other: partner (default), friend, colleague, parent, sibling, other
                       (a birth line may begin with a label and a colon, "AB: ...": the letter calls the person so)
     NEWSLETTER_PLACE  the city whose sky and hours the letter reads: a town of data/places.txt, or "lat lon Zone/Name"
     NEWSLETTER_LANG   en (default) or es
     CHROME_BIN        the browser (default: google-chrome)
     LETTER_CRON       the schedule that started the run (github.event.schedule); unset when started by hand
   writes <out>/letter.html, <out>/letter.txt, <out>/subject.txt and <out>/sky.jpg (the sky at sunrise).

   PRIVATE BY DESIGN. The birth data and the place come only from the environment (the repository's encrypted secrets)
   and never reach a file of the repository, a log or an artifact. This script prints nothing but the name of the step
   that failed: no value, no message from an error, no stack. Chrome's own output is thrown away. The browser loads
   the app from a server on this machine only, and the app makes no request elsewhere (its content policy). */
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2];
let step = 'start';
const fail = e => { console.log(`letter: failed at ${step}${e && e.safe ? ` (${e.safe})` : ''}`); process.exit(1); };   // the step, and for a line that could not be read which part: never its content
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const LANG = process.env.NEWSLETTER_LANG === 'es' ? 'es' : 'en';

/* ---------- places: the app's own gazetteer, read the way the app reads it ---------- */
import { APP, placeOf, fromLocal, chartOf, dueNow, startApp, sentToday, due } from './harness.mjs';
step = 'natal';
// without a label the reader's chart is called by a mark the letter turns into "you"
const natal = chartOf(process.env.NATAL_CHART, 'letter1', 'NATALMARK');
step = 'partner';
const partner = process.env.PARTNER_CHART && String(process.env.PARTNER_CHART).trim() ? chartOf(process.env.PARTNER_CHART, 'letter2', 'Partner') : null;
const PAIR_TYPE = ['partner', 'friend', 'colleague', 'parent', 'sibling', 'other'].includes(process.env.PAIR_TYPE) ? process.env.PAIR_TYPE : 'partner';
step = 'place';
const here = placeOf(process.env.NEWSLETTER_PLACE);
/* GitHub's clock knows only UTC: the workflow fires twice, an hour apart, and only the run whose UTC time is 5:45 at the
   letter's place today writes (summer or winter time decides which). a run started by hand always writes */
step = 'clock';
if (!dueNow(process.env.LETTER_CRON, here.tz, { h: 5, m: 45 })) { console.log('letter: not this run'); process.exit(0); }
step = 'once a day';
if ((process.env.LETTER_CRON || process.env.LETTER_AUTO === 'true') && await sentToday(here.tz)) { console.log('letter: already sent today'); process.exit(0); }

/* ---------- the app, served on this machine only ---------- */
step = 'browser';
const { ORIGIN, cdp, go, run, view, close } = await startApp();

try {
  /* the chart, in this browser's own storage, as the app keeps it; the clock at the letter's place */
  step = 'storage';
  await view(1280, 900);
  await go(`${ORIGIN}/index.html?wall=1`, 800);
  const setCharts = (first, second) => run(a => { localStorage.clear(); localStorage.setItem('cw.natal', JSON.stringify(a.first)); localStorage.setItem('cw.charts', JSON.stringify(a.second ? [a.first, a.second] : [a.first]));
    localStorage.setItem('cw.lang', JSON.stringify(a.lang)); localStorage.setItem('cw.hint1', 'true');
    if (a.second) { localStorage.setItem('cw.pair', JSON.stringify(a.second.id)); localStorage.setItem('cw.pairType:' + [a.first.id, a.second.id].sort().join('|'), JSON.stringify(a.type)); } }, { first, second, lang: LANG, type: PAIR_TYPE });
  await setCharts(natal, partner);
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

  /* the other person's day: their transits, as their own Transits view reads them; then the two of them: the day's sky
     against the pair's own chart (the composite), with the slow planets that stand on the pair's contacts */
  let her = null, pair = null;
  if (partner) {
    step = 'partner day';
    await setCharts(partner, natal);
    await go(`${ORIGIN}/index.html?mode=synastry&${at}`);
    her = await run(() => { const st = SD.app.S.state, c = SD.render.captionLines(st), plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      return { grade: plain(c.state), title: plain(c.title) }; });
    step = 'pair day';
    await setCharts(natal, partner);
    await go(`${ORIGIN}/index.html?mode=pair&${at}`);
    pair = await run(lang => {
      const E = SD.engine, i = SD.i18n, S = SD.app.S, st = S.state, comp = st.composite, plain = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const you = s => plain(s).replace(/NATALMARK[’']s/g, lang === 'es' ? 'tu' : 'your').replace(/NATALMARK/g, lang === 'es' ? 'tú' : 'you');
      const c = SD.render.captionLines(st);
      if (!comp) return { head: you(c.state), today: '', grade: '', active: [] };
      const cur = E.compute(new Date(), S.place, { houses: S.houses });
      const tr = E.computeTransits(cur, comp).filter(x => x.power > 0.04 && x.b !== 'ascendant' && x.b !== 'midheaven' && x.a !== 'moon');
      const inter = E.computeInteractions(cur, comp, tr);
      const words = i.t('ui.grade'), gw = g => (words && typeof words === 'object' && words[g]) || g;
      const P = k => i.cap1(i.planet(k)), pt = k => i.planet(k);
      const line = x => `${P(x.a)} ${i.aspect(x.aspect)} ${lang === 'es' ? 'el ' + pt(x.b) + ' compuesto' : 'the composite ' + pt(x.b)} · ${x.orb.toFixed(1)}°`;
      const act = (st.synActive || []).slice(0, 2).map(x => { const h = x.hits[0]; return `${P(x.planet)} ${i.aspect(h.aspect)} ${h.who === 'a' ? st.pair.a : st.pair.b}${lang === 'es' ? '' : '’s'} ${pt(h.key)}`; }).map(you);
      return { head: you(c.state), combo: you(c.title), grade: i.cap1(gw(inter.grade)), today: tr.slice(0, 2).map(line), active: act };
    }, LANG);
  }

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
    ? { stoneN: n => `La piedra de ${n} hoy`, youN: n => `Los tránsitos de ${n}`, herDay: n => `El día de ${n}`, pairDay: (a, b) => `${a} y ${b} hoy`, pairStill: 'Sobre vuestros puntos', sun: (r, s) => `Sale el sol ${r} · se pone ${s}`, artAt: r => `el cielo al amanecer, ${r}`, asp: 'Aspectos del día', sky: 'El cielo de hoy', good: 'Bueno para', open: 'La apertura del día', you: 'Tus tránsitos', stone: 'Tu piedra de hoy', events: 'Hoy', full: 'una ventana de talismán completa', rising: 'ascendiendo', culminating: 'culminando', own: 'en su domicilio o exaltación', terms: 'en sus términos o triplicidad', hourOf: p => `en su propia hora`, dayOf: (p, a) => `Día de ${p} (${a})`, openApp: 'Abrir en Siderarium', openTr: 'Ver tus tránsitos', foot: 'Siderarium · escrito cada mañana a partir de tu propio cielo.' }
    : { stoneN: n => `${n}’s stone today`, youN: n => `${n}’s transits`, herDay: n => `${n}’s day`, pairDay: (a, b) => `${a} and ${b} today`, pairStill: 'On your points', sun: (r, s) => `Sunrise ${r} · sunset ${s}`, artAt: r => `the sky at sunrise, ${r}`, asp: 'Aspects of the day', sky: 'The sky today', good: 'Good for', open: 'The opening of the day', you: 'Your transits', stone: 'Your stone today', events: 'Today', full: 'a full talisman window', rising: 'rising', culminating: 'culminating', own: 'in its own sign or exaltation', terms: 'in its terms or triplicity', hourOf: p => `in its own hour`, dayOf: (p, a) => `Day of ${p} (${a})`, openApp: 'Open in Siderarium', openTr: 'See your transits', foot: 'Siderarium · written each morning from your own sky.' };
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const o = sky.open;
  const openLine = o ? `${o.planet} · ${o.when}${o.dayOf !== sky.date ? ` (${o.dayOf})` : ''}` : '';
  const openWhy = o ? [o.full ? W.full : '', o.angle === 'asc' ? W.rising : o.angle === 'mc' ? W.culminating : '', W.hourOf(o.planet), o.tier === 1 ? W.own : o.tier === 2 ? W.terms : ''].filter(Boolean).join(', ') : '';
  const app = 'https://siderarium.com/app/';
  const subject = `${LANG === 'es' ? 'Diario del macrocosmos' : 'Daily from the macrocosmos'} · ${sky.date}`;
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
${H(natal.name === 'NATALMARK' ? W.you : W.youN(natal.name), P1(`<b>${esc(me.grade)}</b> · ${esc(me.title)}`) + (me.reason ? small(esc(me.reason)) : '') + (me.figure ? small(esc(me.figure)) : ''))}
${me.stone.length ? H(natal.name === 'NATALMARK' ? W.stone : W.stoneN(natal.name), P1(`<b>${esc(me.stone[0])}</b>`) + me.stone.slice(1).map(s => small(esc(s))).join('')) : ''}
${her ? H(W.herDay(partner.name), P1(`<b>${esc(her.grade)}</b> · ${esc(her.title)}`)) : ''}
${pair ? H(W.pairDay(natal.name === 'NATALMARK' ? (LANG === 'es' ? 'Tú' : 'You') : natal.name, partner.name), P1(`<b>${esc(pair.grade || pair.head)}</b>${pair.today.length ? ' · ' + esc(pair.today[0]) : ''}`) + (pair.today[1] ? small(esc(pair.today[1])) : '') + (pair.active.length ? small(`${esc(W.pairStill)}: ${esc(pair.active.join(' · '))}`) : '') + small(esc([pair.head, pair.combo].filter(Boolean).join(' · ')))) : ''}
<tr><td style="padding:22px 24px 8px"><a href="${app}" style="display:inline-block;padding:10px 16px;border:1px solid #5b574f;border-radius:3px;color:#f1ede4;text-decoration:none;font:500 14px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif">${esc(W.openApp)}</a>
<a href="${app}?mode=synastry" style="display:inline-block;margin-left:8px;padding:10px 16px;border:1px solid #5b574f;border-radius:3px;color:#f1ede4;text-decoration:none;font:500 14px/1 -apple-system,Segoe UI,Helvetica,Arial,sans-serif">${esc(W.openTr)}</a></td></tr>
<tr><td style="padding:14px 24px 26px;font:400 12px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#6f6a60">${esc(W.foot)}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`SIDERARIUM · ${sky.date}`, ...(sky.riseTxt ? [W.sun(sky.riseTxt, sky.setTxt)] : []), '', `${W.sky.toUpperCase()}`, `${sky.opLabel} ${sky.op}`, sky.title, sky.reason, ...(sky.asp.length > 1 ? [`${W.asp}: ${sky.asp.join(' · ')}`] : []), ...(sky.events.length ? [`${W.events}: ${sky.events.join(' · ')}`] : []), '',
    W.good.toUpperCase(), `${W.dayOf(sky.dayRuler, sky.dayAngel)}: ${sky.dayOffice}.`, '',
    ...(o ? [W.open.toUpperCase(), openLine, `${openWhy}. ${o.angel}: ${o.office}.`, ''] : []),
    (natal.name === 'NATALMARK' ? W.you : W.youN(natal.name)).toUpperCase(), `${me.grade} · ${me.title}`, me.reason, me.figure, '',
    ...(me.stone.length ? [(natal.name === 'NATALMARK' ? W.stone : W.stoneN(natal.name)).toUpperCase(), ...me.stone, ''] : []),
    ...(her ? [W.herDay(partner.name).toUpperCase(), `${her.grade} · ${her.title}`, ''] : []),
    ...(pair ? [W.pairDay(natal.name === 'NATALMARK' ? (LANG === 'es' ? 'Tú' : 'You') : natal.name, partner.name).toUpperCase(), [pair.grade || pair.head, ...pair.today].join(' · '), ...(pair.active.length ? [`${W.pairStill}: ${pair.active.join(' · ')}`] : []), [pair.head, pair.combo].filter(Boolean).join(' · '), ''] : []), app].filter(l => l !== undefined).join('\n');
  fs.writeFileSync(path.join(OUT, 'letter.html'), html);
  fs.writeFileSync(path.join(OUT, 'letter.txt'), text);
  fs.writeFileSync(path.join(OUT, 'subject.txt'), subject);
  step = 'done';
} finally {
  close();
}
due();
console.log('letter: built');
process.exit(0);
