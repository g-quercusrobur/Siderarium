/* the Monday letter for a company: the week ahead read from the sky, for business and for creative work, the best days
   and what kind of work each one favours, and what to refrain from and when.
   usage: node tools/newsletter/weekly.mjs <out dir>        (run from the siderarium folder)
   environment:
     NEWSLETTER_PLACE  the city whose days, hours and horizon the letter reads (a town of data/places.txt, or "lat lon Zone/Name")
     COMPANY_NAME      what the letter calls the company (default "the studio")
     COMPANY_CHART     optional, the company's founding moment as a birth line ("YYYY-MM-DD HH:MM Town"): the week's transits to it
     WEEK_OF           optional, a day (YYYY-MM-DD) of the week to read, to look ahead; default: this week
     WEEKLY_CRON       the schedule that started the run (github.event.schedule); unset when started by hand
     CHROME_BIN        the browser (default: google-chrome)
   writes <out>/letter.html, letter.txt, subject.txt and sky.jpg (the sky at the week's key moment), the shape send.py sends.

   The reading is the tradition's, kept plain: the significations of the planets (Lilly's, for affairs of trade and of
   making), the Moon void of course as the time not to begin (Lilly, Christian Astrology p. 122), Mercury retrograde
   as the time to review rather than sign, the week's lunation and stations as its turning points, and the app's own
   verdict of each day at noon (time to work, to watch, to shelter). It prints nothing but "built" or the failed step. */
import fs from 'node:fs';
import path from 'node:path';
import { placeOf, fromLocal, chartOf, startApp, sentToday, due, inWindow } from './harness.mjs';

const OUT = process.argv[2];
let step = 'start';
const fail = e => { console.log(`weekly: failed at ${step}${e && e.safe ? ` (${e.safe})` : ''}`); process.exit(1); };   // the step, and for a line that could not be read which part: never its content
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);

step = 'place';
const here = placeOf(process.env.NEWSLETTER_PLACE);
step = 'clock';
/* an automatic start writes only on a Monday at the place: the schedule also runs on Sundays, since GitHub starts it most of a day late */
if ((process.env.WEEKLY_CRON || process.env.LETTER_AUTO === 'true') && new Intl.DateTimeFormat('en-US', { timeZone: here.tz, weekday: 'short' }).format(new Date()) !== 'Mon') { console.log('weekly: not Monday there'); process.exit(0); }
step = 'morning';
if ((process.env.WEEKLY_CRON || process.env.LETTER_AUTO === 'true') && !inWindow(here.tz, { h: 5, m: 30 }, { h: 9, m: 0 })) { console.log('weekly: too late for this morning'); process.exit(0); }
step = 'once a week';
if ((process.env.WEEKLY_CRON || process.env.LETTER_AUTO === 'true') && await sentToday(here.tz)) { console.log('weekly: already sent today'); process.exit(0); }
step = 'company';
const NAME = String(process.env.COMPANY_NAME || 'the studio').replace(/[<>&"]/g, '').trim().slice(0, 60) || 'the studio';
const company = process.env.COMPANY_CHART && String(process.env.COMPANY_CHART).trim() ? chartOf(process.env.COMPANY_CHART, 'firm1', NAME) : null;

/* the week: this Monday to Sunday at the place (a run on another day reads the week that holds it) */
step = 'week';
const asked = /^\d{4}-\d{2}-\d{2}$/.test(process.env.WEEK_OF || '') ? new Date(process.env.WEEK_OF + 'T12:00:00Z') : new Date();   // WEEK_OF: any day of another week, to look at it ahead
const ymd = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: here.tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(asked).map(x => [x.type, x.value]));
const back = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[ymd.weekday] || 0;
const monday = new Date(Date.UTC(+ymd.year, +ymd.month - 1, +ymd.day - back));
const days = [...Array(7).keys()].map(k => { const d = new Date(monday.getTime() + k * 864e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; });
const noons = days.map(x => fromLocal(x.y, x.m, x.d, 12, 0, here.tz).getTime());
const start = fromLocal(days[0].y, days[0].m, days[0].d, 0, 0, here.tz).getTime(), end = start + 7 * 864e5;

step = 'browser';
const { ORIGIN, go, run, view, cdp, close } = await startApp();
try {
  const at = `lat=${here.lat}&lon=${here.lon}&tz=${encodeURIComponent(here.tz)}&name=${encodeURIComponent(here.name)}&lang=en`;
  step = 'storage';
  await view(1280, 900);
  await go(`${ORIGIN}/index.html?wall=1`, 800);
  await run(c => { localStorage.clear(); localStorage.setItem('cw.lang', '"en"'); localStorage.setItem('cw.hint1', 'true');
    if (c) { localStorage.setItem('cw.natal', JSON.stringify(c)); localStorage.setItem('cw.charts', JSON.stringify([c])); } }, company);

  step = 'read';
  await go(`${ORIGIN}/index.html?mode=clock&${at}&t=${new Date(noons[0]).toISOString()}`, 1500);
  const W = await run(a => {
    const E = SD.engine, T = SD.talismans, C = SD.corr, i = SD.i18n, S = SD.app.S, place = S.place, tz = place.tz;
    const P = k => i.cap1(i.planet(k)), sign = lon => i.sign(Math.floor((((lon % 360) + 360) % 360) / 30));
    const fmt = (ms, o) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).format(ms);
    const dayW = ms => fmt(ms, { weekday: 'long' }), hm = ms => fmt(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const lon = (k, ms) => E.lonOf(k, new Date(ms)), spd = (k, ms) => { const d = lon(k, ms + 432e5) - lon(k, ms - 432e5); return ((d + 540) % 360) - 180; };
    /* what each planet's day and hour favour in a studio's work: the planets' significations of trade, writing and making */
    const WORK = { sun: 'visibility: presenting, leading, meeting the people who decide', moon: 'the public and the routine: outreach, social posts, tidying the studio',
      mercury: 'words and deals: writing, pitching, emails, negotiation, contracts, admin', venus: 'design and relations: aesthetic decisions, client care, partnerships',
      mars: 'drive: production, hard deadlines, decisive moves, competition', jupiter: 'growth: sales, money matters, legal, expansion, big asks',
      saturn: 'structure: planning, budgets, long commitments, clearing the backlog' };
    /* each day at noon: the app's verdict, the day's ruler, the Moon */
    const daysOut = a.noons.map(ms => {
      const st = E.compute(new Date(ms), place, { light: true, houses: S.houses }), pd = T.Days(place).of(ms);
      return { ms, name: dayW(ms), op: st.title.state, ruler: pd ? pd.ruler : st.hour.dayRuler, waxing: st.moon.waxing, moonSign: sign(st.bodies.moon.lon), verdict: st.moon.verdict };
    });
    /* the Moon void of course, every half hour of the week, joined into spans */
    const voids = []; let cur = null;
    for (let t = a.start; t < a.end; t += 18e5) {
      const v = E.compute(new Date(t), place, { light: true, houses: S.houses }).moon.verdict === 'void';
      if (v && !cur) cur = { from: t }; if (!v && cur) { cur.to = t; voids.push(cur); cur = null; }
    }
    if (cur) { cur.to = a.end; voids.push(cur); }
    /* the week's turning points: stations, ingresses of the personal planets, the lunation, an eclipse */
    const events = [];
    const refine = (f, t0, t1) => { const v0 = f(t0); for (let n = 0; n < 18; n++) { const tm = (t0 + t1) / 2; if (f(tm) === v0) t0 = tm; else t1 = tm; } return t1; };   // the minute a state changes, between two samples
    for (const k of ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']) {
      let ps = spd(k, a.start); for (let t = a.start + 6 * 3600e3; t <= a.end; t += 6 * 3600e3) { const s2 = spd(k, t); if (Math.sign(s2) !== Math.sign(ps)) { events.push({ t: refine(u => Math.sign(spd(k, u)), t - 6 * 3600e3, t), txt: `${P(k)} turns ${s2 < 0 ? 'retrograde' : 'direct'}`, k }); } ps = s2; } }
    for (const k of ['sun', 'mercury', 'venus', 'mars']) {
      let pz = Math.floor(lon(k, a.start) / 30); for (let t = a.start + 3 * 3600e3; t <= a.end; t += 3 * 3600e3) { const z = Math.floor(lon(k, t) / 30); if (z !== pz) events.push({ t: refine(u => Math.floor(lon(k, u) / 30), t - 3 * 3600e3, t), txt: `${P(k)} enters ${i.sign(z)}`, k }); pz = z; } }
    const AE = window.Astronomy;
    for (const [ph, nm] of [[0, 'New Moon'], [180, 'Full Moon']]) { const r = AE.SearchMoonPhase(ph, AE.MakeTime(new Date(a.start)), 7); if (r && r.date.getTime() < a.end) events.push({ t: r.date.getTime(), txt: `${nm} in ${sign(ph === 0 ? lon('sun', r.date.getTime()) : lon('moon', r.date.getTime()))}`, k: 'moon' }); }
    try { const se = AE.SearchGlobalSolarEclipse(new Date(a.start)); if (se.peak.date.getTime() < a.end) events.push({ t: se.peak.date.getTime(), txt: `${i.cap1(se.kind)} solar eclipse in ${sign(lon('sun', se.peak.date.getTime()))}`, k: 'eclipse' }); } catch (e) { /* none */ }
    try { const le = AE.SearchLunarEclipse(new Date(a.start)); if (le.peak.date.getTime() < a.end) events.push({ t: le.peak.date.getTime(), txt: `${i.cap1(le.kind)} lunar eclipse in ${sign(lon('moon', le.peak.date.getTime()))}`, k: 'eclipse' }); } catch (e) { /* none */ }
    events.sort((x, y) => x.t - y.t);
    /* the planets of the work, and how each stands this week */
    const mid = a.noons[3], stand = k => ({ k, sign: sign(lon(k, mid)), retro: spd(k, mid) < 0 || events.some(e => e.k === k && /retrograde/.test(e.txt)), tier: T.tierOf(k, lon(k, mid)) });
    const merc = stand('mercury'), ven = stand('venus'), jup = stand('jupiter'), sat = stand('saturn'), mar = stand('mars');
    const tierW = t => t === 1 ? ', strong in its own sign' : t === -1 ? ', weak in its sign' : '';   // said only when it matters
    /* the week's main aspects between the planets of the work, at their closest day */
    const pairs = new Map(), WK = ['sun', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
    a.noons.forEach(ms => { const st = E.compute(new Date(ms), place, { light: true, houses: S.houses });
      for (const x of st.aspects || []) { if (!WK.includes(x.a) || !WK.includes(x.b) || x.orb > 1.2) continue; const key = [x.a, x.b, x.aspect].join('|'), o = pairs.get(key);
        if (!o || x.orb < o.orb) pairs.set(key, { a: x.a, b: x.b, aspect: x.aspect, orb: x.orb, ms, power: x.power }); } });
    const aspects = [...pairs.values()].filter(x => ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'sun'].includes(x.a) || ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'sun'].includes(x.b)).sort((x, y) => y.power - x.power).slice(0, 3)
      .map(x => ({ txt: `${P(x.a)} ${i.aspect(x.aspect)} ${P(x.b)}`, day: dayW(x.ms), hard: x.aspect === 'square' || x.aspect === 'opposition' || (x.aspect === 'conjunction' && ['mars', 'saturn'].some(m => m === x.a || m === x.b)) }));
    /* the key moment of the week, the instant its art is drawn at: an eclipse first, then the lunation, a station of
       Mercury, Venus or Mars, a station of a slower planet, the Sun's ingress, another planet's ingress; with none of
       these, the week's leading aspect at the minute it is exact */
    const SIG = { sun: 'visibility and leadership', moon: 'the public and the mood', mercury: 'words, deals and contracts', venus: 'design, taste and relations', mars: 'drive, production and deadlines',
      jupiter: 'growth, money and the law', saturn: 'structure, budgets and commitments', uranus: 'the sudden and the new', neptune: 'imagination and the unclear', pluto: 'power and deep change' };
    const rank = e => e.k === 'eclipse' ? 100 : /New Moon/.test(e.txt) ? 85 : /Full Moon/.test(e.txt) ? 80 : /turns/.test(e.txt) ? (['mercury', 'venus', 'mars'].includes(e.k) ? 70 : 50) : /enters/.test(e.txt) ? (e.k === 'sun' ? 45 : 35) : 0;
    const meaning = e => e.k === 'eclipse' ? 'an eclipse: a hidden turn in affairs; launch nothing that day, watch what it uncovers.'
      : /New Moon/.test(e.txt) ? 'a beginning: the right moment to seed what the studio wants to grow this month.'
      : /Full Moon/.test(e.txt) ? 'a culmination: finish, present, deliver; what was started two weeks ago comes to light.'
      : /retrograde/.test(e.txt) ? `${P(e.k)} stands still and turns back: ${SIG[e.k]} go into review; rework rather than begin.`
      : /direct/.test(e.txt) ? `${P(e.k)} stands still and moves forward again: ${SIG[e.k]} are free to go ahead.`
      : /enters/.test(e.txt) ? `a change of tone in ${SIG[e.k]}.` : '';
    let key = [...events].filter(e => rank(e) > 0).sort((x, y) => rank(y) - rank(x) || x.t - y.t)[0];
    if (key) key = { t: key.t, what: key.txt, meaning: meaning(key) };
    else {
      const top = [...pairs.values()].sort((x, y) => y.power - x.power)[0];
      if (top) {   // the minute it is exact: the separation from the aspect's angle, smallest over the week, hour by hour then to the minute
        const ANG = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180, quincunx: 150 }, ang = ANG[top.aspect] ?? 0;
        const off = t => Math.abs(Math.abs(((lon(top.a, t) - lon(top.b, t) + 540) % 360) - 180) - ang);
        let bt = a.start, bo = 1e9; for (let t = a.start; t < a.end; t += 3600e3) { const o = off(t); if (o < bo) { bo = o; bt = t; } }
        for (let st2 = 1800e3; st2 >= 60e3; st2 /= 2) for (const t of [bt - st2, bt + st2]) { const o = off(t); if (o < bo) { bo = o; bt = t; } }
        const hard = top.aspect === 'square' || top.aspect === 'opposition';
        key = { t: bt, what: `${P(top.a)} ${i.aspect(top.aspect)} ${P(top.b)}`, meaning: `${hard ? 'a test between' : top.aspect === 'conjunction' ? 'a meeting of' : 'support between'} ${SIG[top.a]} and ${SIG[top.b]}.` };
      } else key = { t: a.noons[0], what: 'Monday noon', meaning: 'a quiet week in the sky.' };
    }
    key.when = `${dayW(key.t)} ${hm(key.t)}`;
    /* the best days: the day's verdict, its ruler, the Moon's light and whether it is free in working hours (9 to 18) */
    const workVoid = d => voids.reduce((n, v) => { const a9 = d.ms - 3 * 3600e3, b18 = d.ms + 6 * 3600e3; return n + Math.max(0, Math.min(v.to, b18) - Math.max(v.from, a9)); }, 0) / 3600e3;
    const scored = daysOut.map(d => ({ ...d, voidH: workVoid(d), score: ({ work: 3, watch: 1, shelter: -2 }[d.op] || 0) + (['jupiter', 'venus', 'sun', 'mercury'].includes(d.ruler) ? 1 : 0) + (d.waxing ? 1 : 0) - Math.min(3, workVoid(d) / 2) - (events.some(e => e.k === 'eclipse' && Math.abs(e.t - d.ms) < 864e5) ? 3 : 0) }));
    const weekdays = scored.slice(0, 5), best = [...weekdays].sort((x, y) => y.score - x.score).slice(0, 2).sort((x, y) => x.ms - y.ms);
    const worst = [...weekdays].sort((x, y) => x.score - y.score)[0];
    /* the week in a word, by its days */
    const ops = scored.reduce((o, d) => (o[d.op] = (o[d.op] || 0) + 1, o), {});
    const word = (ops.work || 0) >= 4 ? 'a week to build' : (ops.shelter || 0) >= 3 ? 'a week to protect and prepare' : (ops.work || 0) >= (ops.watch || 0) ? 'a week to build, with care' : 'a week to prepare';
    /* the company's own transits, at Monday noon, when its founding moment is given */
    let firm = null;
    if (a.company) { const ns = E.compute(new Date(a.company.date), a.company.place, { houses: S.houses }), now = E.compute(new Date(a.noons[0]), place, { houses: S.houses });
      // a young company's slow planets still sit on their own places: no news
      const tr = E.computeTransits(now, ns).filter(x => x.power > 0.04 && x.a !== 'moon' && !(x.a === x.b && ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'].includes(x.a) && x.aspect === 'conjunction')), inter = E.computeInteractions(now, ns, tr), gw = i.t('ui.grade');
      firm = { grade: i.cap1((gw && gw[inter.grade]) || inter.grade), top: tr.slice(0, 3).map(x => `${P(x.a)} ${i.aspect(x.aspect)} the founding ${i.planet(x.b)} · ${x.orb.toFixed(1)}°`) }; }
    return {
      key, range: `${fmt(a.noons[0], { day: 'numeric', month: 'long' })} to ${fmt(a.noons[6], { day: 'numeric', month: 'long' })}`, word,
      business: [
        merc.retro ? `Mercury is retrograde in ${merc.sign}: review, revise and renegotiate; hold new contracts and launches until it turns.` : `Mercury moves direct in ${merc.sign}${tierW(merc.tier)}: ${merc.tier === -1 ? 'words carry, details slip: read twice before you send or sign.' : 'words and deals carry: a good week to pitch, write and close.'}`,
        `Jupiter in ${jup.sign}${jup.retro ? ', retrograde' : ''}${tierW(jup.tier)}: ${jup.retro ? 'growth comes from what you already have: existing clients, old leads.' : 'growth is open: ask for the bigger budget.'}`,
        `Saturn in ${sat.sign}${sat.retro ? ', retrograde' : ''}${tierW(sat.tier)}: ${sat.retro ? 'revisit plans and commitments made earlier in the year.' : 'commitments made now hold.'}`,
      ],
      creative: [
        ven.retro ? `Venus is retrograde in ${ven.sign}: revisit, refine, return to old designs; no new identities or launches of looks.` : `Venus moves direct in ${ven.sign}${tierW(ven.tier)}: ${ven.tier === 1 ? 'taste is sure: decide on form, colour and finish.' : ven.tier === -1 ? 'taste wavers: sketch widely, decide later.' : 'a steady hand for design work.'}`,
        `Mars in ${mar.sign}${mar.retro ? ', retrograde' : ''}${tierW(mar.tier)}: ${mar.retro ? 'energy turns inward: finish, do not start.' : mar.tier === -1 ? 'energy runs hot or thin: pace production.' : 'production has drive.'}`,
      ],
      aspects, events: events.map(e => ({ txt: e.txt, day: dayW(e.t), at: hm(e.t) })),
      best: best.map(d => ({ day: d.name, work: WORK[d.ruler], op: d.op })),
      days: scored.map(d => ({ day: d.name, ruler: P(d.ruler), op: d.op, work: WORK[d.ruler] })),
      refrain: [
        ...voids.filter(v => v.to - v.from >= 3600e3).map(v => `${dayW(v.from)} ${hm(v.from)} to ${dayW(v.to) === dayW(v.from) ? '' : dayW(v.to) + ' '}${hm(v.to)}: the Moon is void of course, so do not begin anything new (send, sign, launch); carry on what is started.`),
        ...(merc.retro ? ['All week: no new contracts or launches while Mercury is retrograde.'] : []),
        ...events.filter(e => e.k === 'eclipse').map(e => `${dayW(e.t)}: ${e.txt}. No launches, no big decisions within a day of it.`),
        ...(worst && worst.score < 0 ? [`${worst.name} is the week's weakest working day (${worst.op === 'shelter' ? 'time to shelter' : 'little support'}): keep it for routine.`] : []),
        ...aspects.filter(x => x.hard).slice(0, 1).map(x => `${x.day}: ${x.txt}. Expect friction around ${/mercury/i.test(x.txt) ? 'words and deals' : /venus/i.test(x.txt) ? 'taste and relations' : /mars/i.test(x.txt) ? 'deadlines and tempers' : 'commitments'}; do not force it.`),
      ],
      firm,
    };
  }, { noons, start, end, company });

  /* Monday's sky at sunrise, as art */
  step = 'art';
  await view(1080, 1080);
  await go(`${ORIGIN}/index.html?wall=1&mode=clock&${at}&t=${new Date(W.key.t).toISOString()}`, 3500);   // the sky at the week's key moment
  const shot = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 86 });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'sky.jpg'), Buffer.from(shot.data, 'base64'));

  step = 'write';
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const F = '-apple-system,Segoe UI,Helvetica,Arial,sans-serif';
  const H = (t, b) => `<tr><td style="padding:18px 24px 0"><div style="font:600 11px/1.4 ${F};letter-spacing:.14em;text-transform:uppercase;color:#a39d8f">${esc(t)}</div>${b}</td></tr>`;
  const P1 = (t, big) => `<div style="font:${big ? '500 22px/1.25' : '400 15px/1.5'} ${F};color:${big ? '#f1ede4' : '#d9d4c8'};margin-top:${big ? 6 : 4}px">${t}</div>`;
  const li = arr => arr.map(t => `<div style="font:400 15px/1.5 ${F};color:#d9d4c8;margin-top:6px">· ${t}</div>`).join('');
  const opW = { work: 'time to work', watch: 'time to watch', shelter: 'time to shelter' };
  const subject = `Weekly from the macrocosmos · ${NAME} · the week of ${W.range}`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#000"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#000"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#0b0b0c">
<tr><td style="padding:22px 24px 6px;font:500 12px/1.3 ${F};letter-spacing:.24em;color:#f1ede4">${esc(NAME.toUpperCase())} <span style="letter-spacing:.04em;color:#a39d8f;font-weight:400">· the week of ${esc(W.range)}</span></td></tr>
<tr><td><img src="cid:sky" width="560" alt="${esc(`The sky at ${W.key.when}: ${W.key.what}`)}" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td style="padding:12px 24px 0"><div style="font:600 11px/1.4 ${F};letter-spacing:.14em;text-transform:uppercase;color:#e8c66a">The key moment · ${esc(W.key.when)}</div><div style="font:500 17px/1.35 ${F};color:#f1ede4;margin-top:4px">${esc(W.key.what)}</div><div style="font:400 14px/1.5 ${F};color:#a39d8f;margin-top:2px">${esc(W.key.meaning.charAt(0).toUpperCase() + W.key.meaning.slice(1))}</div></td></tr>
${H('The week', P1(esc(W.word.charAt(0).toUpperCase() + W.word.slice(1)), true) + (W.events.length ? li(W.events.map(e => esc(`${e.day} ${e.at}: ${e.txt}`))) : ''))}
${H('Business', li(W.business.map(esc)))}
${H('Creative', li(W.creative.map(esc)))}
${W.aspects.length ? H('Aspects of the week', li(W.aspects.map(x => esc(`${x.day}: ${x.txt}`)))) : ''}
${H('Best days', li(W.best.map(b => `<b>${esc(b.day)}</b> (${esc(opW[b.op] || b.op)}): ${esc(b.work)}`)))}
${H('Day by day', li(W.days.map(d => `<b>${esc(d.day)}</b>, ${esc(d.ruler)}, ${esc(opW[d.op] || d.op)}: ${esc(d.work.split(':')[0])}`)))}
${W.refrain.length ? H('Refrain from', li(W.refrain.map(esc))) : ''}
${W.firm ? H(`${NAME}'s own chart`, P1(`<b>${esc(W.firm.grade)}</b>`) + li(W.firm.top.map(esc))) : ''}
<tr><td style="padding:22px 24px 26px;font:400 12px/1.5 ${F};color:#6f6a60">Siderarium · the week read from the sky over the studio, each Monday at six.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [`${NAME.toUpperCase()} · THE WEEK OF ${W.range}`, '', `THE KEY MOMENT · ${W.key.when}: ${W.key.what}`, W.key.meaning, '', W.word, ...W.events.map(e => `${e.day} ${e.at}: ${e.txt}`), '',
    'BUSINESS', ...W.business, '', 'CREATIVE', ...W.creative, '', ...(W.aspects.length ? ['ASPECTS OF THE WEEK', ...W.aspects.map(x => `${x.day}: ${x.txt}`), ''] : []),
    'BEST DAYS', ...W.best.map(b => `${b.day} (${opW[b.op] || b.op}): ${b.work}`), '', 'DAY BY DAY', ...W.days.map(d => `${d.day}, ${d.ruler}, ${opW[d.op] || d.op}: ${d.work.split(':')[0]}`), '',
    ...(W.refrain.length ? ['REFRAIN FROM', ...W.refrain, ''] : []), ...(W.firm ? [`${NAME.toUpperCase()}'S OWN CHART`, W.firm.grade, ...W.firm.top, ''] : [])].join('\n');
  fs.writeFileSync(path.join(OUT, 'letter.html'), html);
  fs.writeFileSync(path.join(OUT, 'letter.txt'), text);
  fs.writeFileSync(path.join(OUT, 'subject.txt'), subject);
} finally {
  close();
}
due();
console.log('weekly: built');
process.exit(0);
