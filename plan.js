// What to do and when: filter, spoken cues, photo times, exposures, calendar file. No screen code here.
import { sky, coverTime, HORIZON } from './engine.js';
const S = 1000, M = 60 * S;

// Shutter speeds a camera offers, in third stops.
const THIRDS = [8000, 6400, 5000, 4000, 3200, 2500, 2000, 1600, 1250, 1000, 800, 640, 500, 400, 320, 250, 200, 160, 125, 100, 80, 60, 50, 40, 30, 25, 20, 15, 13, 10, 8, 6, 5, 4, 3, 2.5, 2, 1.6, 1.3]
  .map((d) => [1 / d, `1/${d}`]).concat([1, 1.3, 1.6, 2, 2.5, 3, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30].map((s) => [s, `${s} s`]));
export const APERTURES = [2.8, 4, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 16, 22], ISOS = [100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200];

// Spoken phrases. tools/build_voice.py turns them into voice/voice.mp3; keep the two in step.
export const VOICE = {
  test: 'Sound is on. I will tell you when to take the filter off, and when to put it back.',
  c1_10: 'Ten minutes to first contact. Solar filter on. Focus on the edge of the Sun.',
  c1_1: 'One minute to first contact.',
  c1_total: 'First contact. The partial phase has begun. Keep the filter on.',
  c1_keep: 'First contact. Keep the filter on for the whole eclipse.',
  half: 'Half of the Sun is covered.',
  t20: 'Twenty minutes to totality. Watch the light change, and feel the air cool.',
  t10: 'Ten minutes to totality. Check battery and memory card.',
  focus_mid: 'Check the focus on the edge of the Sun.',
  refocus: 'Focus now, on the edge of the Sun. After this, do not touch the focus.',
  focus_after: 'Check the focus again, with the filter on.',
  t5: 'Five minutes to totality. Do not zoom or refocus.',
  t2: 'Two minutes to totality. Look for shadow bands on plain ground.',
  off60: 'Filter off in one minute.',
  off30: 'Filter off in thirty seconds.',
  off10: 'Ten seconds to filter off.',
  off_in: 'Remove the filter, in',
  off: 'Filter off! Filter off!',
  c2_total: 'This is totality.',
  corona: 'Corona. Start your exposure bracket.',
  max_total: 'Maximum eclipse. Look up, and look around the horizon.',
  left60: 'One minute of totality left.',
  left30: 'Thirty seconds left.',
  left10: 'Ten seconds left.',
  c3_total: 'The Sun is back. Glasses on.',
  on_in: 'Put your glasses on. Filter back, in',
  on: 'Filter on! Filter on!',
  on_check: 'Check the lens. The solar filter must be on.',
  a10: 'Ten minutes to the ring. Check battery and memory card.',
  a1: 'One minute to the ring. Keep the filter on.',
  c2_annular: 'The ring is complete. Keep the filter on.',
  c3_annular: 'The ring is broken. Keep the filter on.',
  max: 'Maximum eclipse. Keep the filter on.',
  photo: 'Partial photo.',
  c4_1: 'One minute to last contact.',
  c4: 'Last contact. The eclipse is over.',
  now_on: 'The filter must be on now.',
  now_off: 'Totality now. The filter can be off.',
  n10: 'Ten.', n9: 'Nine.', n8: 'Eight.', n7: 'Seven.', n6: 'Six.', n5: 'Five.', n4: 'Four.', n3: 'Three.', n2: 'Two.', n1: 'One.',
  // Camera settings are put together from these: name, then whatever has to change.
  frame: 'Frame the Sun now, as the screen shows.',
  k_partial: 'Camera, for the partial phases.', k_contact: 'Camera, for the diamond ring.',
  k_prom: 'Camera, for prominences.', k_inner: 'Camera, for the inner corona.', k_mid: 'Camera, for the middle corona.', k_outer: 'Camera, for the outer corona.',
  how_single: 'Single shots.', how_burst: 'Burst mode. Bracketing off.', how_bracket: 'Bracketing on. Three shots.',
  set_s: 'Shutter speed,', set_f: 'Aperture,', set_i: 'I S O,',
  ...Object.fromEntries(THIRDS.map(([, n]) => ['s:' + n, n.startsWith('1/') ? `one over ${n.slice(2).replace('.', ' point ')}.` : `${n.replace(' s', '').replace('.', ' point ')} ${n === '1 s' ? 'second' : 'seconds'}.`])),
  ...Object.fromEntries(APERTURES.map((f) => ['f:' + f, `F ${String(f).replace('.', ' point ')}.`])),
  ...Object.fromEntries(ISOS.map((n) => ['i:' + n, `${n}.`])),
};

export const DEFAULTS = {
  off: 15, on: 5, offCount: 5, onCount: 10, every: 5, photoCues: true, watchCues: true, beeps: true, volume: 100,
  camCues: true, focusCues: true, track: false, mount: 'tripod', contact: 'beads',
  iso: 200, f: 8, nd: 5, ev: 0, focal: 400, sensor: 36, own: [],
};

// Lunar limb or personal correction, seconds. Moves the contact and everything tied to it.
export function adjust(L, a = {}) {
  const o = { ...L };
  if (o.c2 && (a.c2 || a.c3)) {
    o.c2 += (a.c2 || 0) * S; o.c3 += (a.c3 || 0) * S;
    if (o.c3 <= o.c2) return L;
    o.length = o.c3 - o.c2;
  }
  return o;
}

const up = (L, t) => sky(L.e, L.o, t).alt >= HORIZON;

// The window in which the filter may be off the lens. null: never.
export function bare(L, set) {
  return L.kind === 'total' ? { from: L.c2 - set.off * S, to: L.c3 + set.on * S } : null;
}

export function filterAt(L, set, t) {
  const w = bare(L, set);
  if (!w) return { on: true, next: null };
  if (t < w.from) return { on: true, next: w.from };
  if (t < w.to) return { on: false, next: w.to };
  return { on: true, next: null };
}

export function phaseAt(L, t) {
  if (L.kind === 'none') return 'none';
  if (t < L.c1) return 'before';
  if (t >= L.c4) return 'after';
  if (L.c2 && t >= L.c2 && t < L.c3) return L.kind;
  return 'partial';
}
// Eyes: bare eyes only well inside totality, with a few seconds kept in hand at both ends.
export const eyesFree = (L, t) => L.kind === 'total' && t >= L.c2 + 2 * S && t < L.c3 - 5 * S;

// The moments shown in the plan.
export function events(L, set) {
  if (L.kind === 'none') return [];
  const w = bare(L, set), list = [['c1', L.c1, 'First contact', 'The Moon touches the Sun']];
  const half = coverTime(L, 0.5, false);
  if (L.rise) list.push(['rise', L.rise, 'Sunrise', 'The eclipse comes up already in progress']);
  if (half) list.push(['half', half, 'Half covered', '']);
  if (w) list.push(['off', w.from, 'Filter off', `${set.off} s before totality`]);
  if (L.c2) list.push(['c2', L.c2, L.kind === 'total' ? 'Totality begins' : 'Ring begins', 'Second contact']);
  list.push(['max', L.max, 'Maximum', '']);
  if (L.c3) list.push(['c3', L.c3, L.kind === 'total' ? 'Totality ends' : 'Ring ends', 'Third contact']);
  if (w) list.push(['on', w.to, 'Filter on', `${set.on} s after totality`]);
  const half2 = coverTime(L, 0.5, true);
  if (half2) list.push(['half2', half2, 'Half covered', '']);
  if (L.set) list.push(['set', L.set, 'Sunset', 'The Sun goes down still eclipsed']);
  list.push(['c4', L.c4, 'Last contact', 'The Moon leaves the Sun']);
  return list.map(([id, t, name, note]) => { const q = sky(L.e, L.o, t); return { id, t, name, note, alt: q.alt, az: q.az, cover: q.cover, up: q.alt >= HORIZON || id === 'rise' || id === 'set' }; })
    .sort((a, b) => a.t - b.t);
}

// Evenly spaced partial photos, mirrored around the middle so they make a symmetrical composite.
export function frames(L, set) {
  if (L.kind === 'none' || !set.every) return [];
  const step = set.every * M, out = [], w = bare(L, set), a = L.c2 ?? L.max, b = L.c3 ?? L.max;
  for (let t = a - step; t >= L.c1 + 5 * S; t -= step) out.push(t);
  if (L.kind !== 'total') out.push(L.max);
  for (let t = b + step; t <= L.c4 - 5 * S; t += step) out.push(t);
  return out.filter((t) => up(L, t) && (!w || t < w.from - 5 * S || t > w.to + 5 * S)).sort((x, y) => x - y);
}

// When to focus, always with the filter on. Falling temperature moves the focus, taking a front filter off does not,
// so the last refocus is in the ten minutes before totality and nothing is touched after it.
export function focusSteps(L) {
  if (L.kind === 'none') return [];
  const mid = L.c2 ?? L.max, out = [{ t: L.c1 - 10 * M, end: L.c1, clip: null, name: 'First focus', note: 'On the edge of the Sun or a sunspot' },
    { t: (L.c1 + mid) / 2, clip: 'focus_mid', name: 'Check focus', note: 'Warm or cool air can move it' }];
  if (L.c2) out.push({ t: L.c2 - 9 * M, clip: 'refocus', name: 'Last refocus', note: `Then hands off until the ${L.kind === 'total' ? 'filter is back on' : 'ring is over'}` }, { t: L.c3 + 150 * S, clip: 'focus_after', name: 'Check focus again', note: 'You may have touched the lens' });
  return out.map((s) => ({ end: s.t + 3 * M, ...s })).filter((s) => up(L, s.t));
}

// How to press the release in each stage: partial photos one at a time, burst around second and third contact, bracketing in the corona.
const HOW = { partial: 'single', beads: 'burst', chromo: 'burst', diamond: 'burst' };

// Which camera settings to use when. Each stage starts early enough to turn the dials.
// Filter, aperture and ISO stay the same all the time; only the shutter speed changes.
const CORONA = [['prom', 'Prominences', 'k_prom'], ['c01', 'Inner corona', 'k_inner'], ['c02', 'Inner corona', 'k_inner'], ['c05', 'Middle corona', 'k_mid'], ['c1', 'Middle corona', 'k_mid'], ['c2', 'Outer corona', 'k_outer'], ['c4', 'Outer corona', 'k_outer'], ['c8', 'Outer streamers', 'k_outer']];
export function stages(L, set) {
  if (L.kind === 'none') return [];
  const out = [], w = bare(L, set), add = (t, id, name, clip) => {
    const s = { t, id, name, clip, shutter: exposure(id, set).label, f: set.f, iso: set.iso, how: HOW[id] || 'bracket' }, p = out.at(-1);
    s.changed = !p ? ['shutter', 'f', 'iso'] : ['shutter', 'f', 'iso'].filter((k) => s[k] !== p[k]);
    out.push(s);
  };
  add(L.c1 - 5 * M, 'partial', L.kind === 'annular' ? 'Partial phases and ring' : 'Partial phases', 'k_partial');
  if (!w) return out;
  const lastPhoto = Math.max(0, ...frames(L, set).filter((t) => t < w.from));
  add(Math.max(w.from - 90 * S, lastPhoto + 4 * S), set.contact, set.contact === 'diamond' ? 'Diamond ring' : 'Diamond ring and beads', 'k_contact');
  const from = L.c2 + 4 * S, to = L.c3 - 28 * S, room = Math.floor((to - from) / (20 * S));
  if (room >= 1) {
    const ok = CORONA.filter(([id]) => { const x = exposure(id, set); return !x.note && (set.track || x.t <= driftLimit(set.focal)); });
    const n = Math.min(room, ok.length, 5);
    for (let i = 0; i < n; i++) { const c = ok[n === 1 ? Math.floor(ok.length / 2) : Math.round(i * (ok.length - 1) / (n - 1))]; add(from + i * (to - from) / n, ...c); }
    if (n) add(to, set.contact, 'Second diamond ring', 'k_contact');
  }
  add(w.to + 4 * S, 'partial', 'Partial phases', 'k_partial');
  return out;
}
export const stageAt = (list, t) => list.filter((s) => s.t <= t).at(-1) || list[0];
const spoken = (s, p) => [s.clip, ...(!p || p.how !== s.how ? ['how_' + s.how] : []), ...s.changed.flatMap((k) => (k === 'shutter' ? ['set_s', 's:' + s.shutter] : k === 'f' ? ['set_f', 'f:' + s.f] : ['set_i', 'i:' + s.iso]))];
export const clipsOf = (c) => c.parts || [c.id];
export const PAUSE = 0.06;

// Everything that makes a sound. rank decides who speaks when two cues collide.
// `lengths` is the duration of each phrase in seconds, `rate` the practice speed.
export function cues(L, set, lengths = {}, rate = 1) {
  if (L.kind === 'none') return [];
  const list = [], say = (id, t, rank) => list.push({ id, t, rank }), w = bare(L, set), { watchCues: more } = set;
  say('c1_10', L.c1 - 10 * M, 5); say('c1_1', L.c1 - M, 4);
  say(w ? 'c1_total' : 'c1_keep', L.c1 + 400, 8);
  if (more) { const h = coverTime(L, 0.5, false); if (h) say('half', h, 1); }
  if (w) {
    if (more) { say('t20', L.c2 - 20 * M, 2); say('t2', L.c2 - 2 * M, 4); }
    say('t10', L.c2 - 10 * M, 5); say('t5', L.c2 - 5 * M, 6);
    say('off60', w.from - M, 7); say('off30', w.from - 30 * S, 8); say('off10', w.from - 10 * S, 9);
    say('off', w.from, 12); say('c2_total', L.c2 + 400, 10);
    // "Remove the filter, in … five, four, three, two, one, Filter off!" The lead-in ends as the count begins.
    const count = (t, n, lead) => { if (!n || rate !== 1) return; say(lead, t - n * S - (lengths[lead] ?? 2) * S - 200, 11); for (let i = n; i > 0; i--) say('n' + i, t - i * S, 11); };
    count(w.from, set.offCount, 'off_in'); count(w.to, set.onCount, 'on_in');
    if (L.length > 25 * S && !set.camCues) say('corona', L.c2 + 8 * S, 3);
    if (more && L.length > 40 * S) say('max_total', L.max, 2);
    if (L.length > 100 * S) say('left60', L.c3 - M, 6);
    if (L.length > 50 * S) say('left30', L.c3 - 30 * S, 7);
    if (L.length > 18 * S) say('left10', L.c3 - 10 * S, 8);
    say('c3_total', L.c3 + 400, 10); say('on', w.to + (set.on ? 0 : 400), 12); say('on_check', w.to + 25 * S, 9);
  } else if (L.kind === 'annular') {
    say('a10', L.c2 - 10 * M, 5); say('a1', L.c2 - M, 6); say('c2_annular', L.c2 + 400, 10);
    if (L.length > 30 * S) say('max', L.max, 4);
    say('c3_annular', L.c3 + 400, 10);
  } else say('max', L.max + 400, 8);
  say('c4_1', L.c4 - M, 4); say('c4', L.c4 + 400, 8);
  if (set.camCues) { const st = stages(L, set); st.forEach((s, i) => { if (s.changed.length) list.push({ id: 'cam', t: s.t, rank: 9, parts: spoken(s, st[i - 1]) }); }); }
  if (set.focusCues) for (const s of focusSteps(L)) if (s.clip) say(s.clip, s.t, s.clip === 'refocus' ? 8 : 4);
  if (w && !set.track) say('frame', stages(L, set)[1].t + 7.5 * S, 8);
  if (set.photoCues) for (const t of frames(L, set)) say('photo', t, 3);
  const marks = { c1: L.c1, c2: L.c2, max: L.max, c3: L.c3, c4: L.c4 };
  for (const o of set.own || []) if (marks[o.from]) list.push({ id: 'own', text: o.text, t: marks[o.from] + o.sec * S, rank: 3 });

  const len = (c) => (c.id === 'own' ? 0.8 : clipsOf(c).reduce((a, k) => a + (lengths[k] ?? 2) + PAUSE, -PAUSE)) * S * rate, kept = [];
  for (const c of list.filter((c) => up(L, c.t)).sort((a, b) => b.rank - a.rank || a.t - b.t)) {
    const clash = kept.some((k) => c.t < k.t + len(k) + 50 && k.t < c.t + len(c) + 50);
    // A photo or a personal reminder still shows on screen and clicks, it just loses its words.
    if (!clash) kept.push(c); else if (c.id === 'photo' || c.id === 'own') kept.push({ ...c, mute: true });
  }
  if (set.beeps && rate === 1) for (const k of ['c1', 'c2', 'c3', 'c4']) if (L[k] && up(L, L[k])) {
    // Beeps stay out of the way of the spoken count.
    for (let i = 5; i > 0; i--) { const t = L[k] - i * S; if (!kept.some((c) => /^n\d/.test(c.id) && Math.abs(c.t - t) < 900)) kept.push({ id: 'tick', t, rank: 0 }); }
    kept.push({ id: 'mark', t: L[k], rank: 0 });
  }
  return kept.sort((a, b) => a.t - b.t);
}

// Exposure time t = f² / (ISO × 2^Q). Q: F. Espenak, NASA/TP-2004-212762, table 23.
export const SUBJECTS = [
  ['partial', 'Partial phases and ring', 8, 'Filter on'],
  ['diamond', 'Diamond ring', 5, 'Last and first seconds around totality'],
  ['beads', 'Baily’s beads', 12, 'Burst mode, changes every second'],
  ['chromo', 'Chromosphere', 11, 'First and last seconds of totality'],
  ['prom', 'Prominences', 9, 'Best just after totality begins and just before it ends'],
  ['c01', 'Corona, 0.1 radius out', 7, ''], ['c02', 'Corona, 0.2 radius out', 5, ''], ['c05', 'Corona, 0.5 radius out', 3, ''],
  ['c1', 'Corona, 1 radius out', 1, ''], ['c2', 'Corona, 2 radii out', 0, ''], ['c4', 'Corona, 4 radii out', -1, ''], ['c8', 'Corona, 8 radii out', -3, 'Widest streamers'],
];
export function exposure(id, set) {
  let q = SUBJECTS.find((s) => s[0] === id)[2];
  const { f, iso } = set;
  if (id === 'partial') q += (5 - set.nd) * Math.log2(10);
  const t = f ** 2 / (iso * 2 ** q) * 2 ** set.ev;
  // Raw files forgive up to one stop of the beads' light
  if (t < 1 / 9000) return { t, label: '1/8000', note: t < 1 / 16500 ? 'too bright' : '' };
  if (t > 34) return { t, label: '30 s', note: 'too dim' };
  return { t, label: THIRDS.reduce((a, b) => (Math.abs(Math.log(b[0] / t)) < Math.abs(Math.log(a[0] / t)) ? b : a))[1], note: '' };
}
// Lowest ISO that does the whole eclipse on a fixed tripod: partial phases at 1/60 s or faster and, in totality,
// the corona one radius out with less than about a pixel of drift. Never so high that Baily's beads lose over a stop.
export function suggestIso(set, total) {
  const sec = (id, iso) => exposure(id, { ...set, iso, ev: 0 }).t;
  const fit = [100, 200, 400, 800, 1600].filter((iso) => !total || iso === 100 || sec('beads', iso) >= 1 / 16500);
  return fit.find((iso) => sec('partial', iso) <= 1 / 60 && (!total || set.track || sec('c1', iso) <= driftLimit(set.focal) / 2)) || fit.at(-1);
}
export const driftLimit = (focal) => 0.012 * 206265 / 15 / focal;     // seconds until the Sun moves 12 microns on the sensor
// Without tracking: where to put the Sun at time t so that it crosses the middle of the frame at maximum.
// Degrees right of and above the centre, camera level.
export function framing(L, t) {
  const R = Math.PI / 180, a = sky(L.e, L.o, t), c = sky(L.e, L.o, L.max), d = (a.az - c.az) * R, h = a.alt * R, k = c.alt * R;
  const z = Math.sin(k) * Math.sin(h) + Math.cos(k) * Math.cos(h) * Math.cos(d);
  return { x: Math.cos(h) * Math.sin(d) / z / R, y: (Math.cos(k) * Math.sin(h) - Math.sin(k) * Math.cos(h) * Math.cos(d)) / z / R };
}
export const discSize = (focal) => focal * 0.0093;                    // Sun's image, millimetres
export function dimming(alt) {                                        // stops lost in clear air compared with the Sun overhead
  const h = Math.max(alt, 0.5), air = 1 / (Math.sin((h + 244 / (165 + 47 * h ** 1.1)) * Math.PI / 180));
  return 0.25 * (air - 1) / 2.5 * Math.log2(10);
}

export function calendar(L, set, placeName, title) {
  const z = (t) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, ''), esc = (s) => s.replace(/([\\;,])/g, '\\$1');
  const item = (id, from, to, name, text, alarms) => ['BEGIN:VEVENT', `UID:${L.e.id}-${id}@eclipse`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(from)}`, `DTEND:${z(to)}`,
    `SUMMARY:${esc(name)}`, `LOCATION:${esc(placeName)}`, `GEO:${L.place.lat.toFixed(5)};${L.place.lon.toFixed(5)}`, `DESCRIPTION:${esc(text)}`,
    ...alarms.flatMap((a) => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(name)}`, `TRIGGER:-${a}`, 'END:VALARM']), 'END:VEVENT'];
  const rows = item('all', L.c1, L.c4, title, 'Solar filter on for all partial phases.', ['P1D', 'PT1H', 'PT10M']);
  if (L.kind === 'total') rows.push(...item('total', L.c2, L.c3, 'Totality', `Filter off ${set.off} s before, filter on ${set.on} s after. Use the app for the exact seconds.`, ['PT10M', 'PT2M']));
  if (L.kind === 'annular') rows.push(...item('ring', L.c2, L.c3, 'Ring phase', 'Keep the solar filter on.', ['PT10M', 'PT2M']));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//alexoff-dev//Eclipse//EN', ...rows, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
