import assert from 'assert';
import E from '../data/eclipses.js';
import { local, sky } from '../engine.js';
import { DEFAULTS, VOICE, focusSteps, stages, stageAt, framing, driftLimit, clipsOf, PAUSE, cues, bare, filterAt, frames, events, eyesFree, exposure, calendar, adjust } from '../plan.js';
import fs from 'fs';
const get = (id) => E.find((e) => e.id === id), utc = (d, s) => Date.parse(`${d}T${s}Z`);
const near = (a, b, s, m) => assert(Math.abs(a - b) <= s * 1000, `${m}: ${(a - b) / 1000} s off`);

// Published times. Chefchaouen: timeanddate.com. Luxor: eclipseando.com. Burgos: eclipses.app; length from Spain's IGN.
const CHE = { lat: 35.1688, lon: -5.2636, alt: 600 };
const C = local(get('2027-08-02'), CHE);
for (const [k, s] of [['c1', '07:40:39'], ['c2', '08:45:28'], ['max', '08:47:34'], ['c3', '08:49:41'], ['c4', '10:01:23']]) near(C[k], utc('2027-08-02', s), 2, 'Chefchaouen ' + k);
assert(Math.abs(C.mag - 1.018) < 0.001); near(C.length, 253e3, 1, 'length');
const q = sky(C.e, C.o, C.c2); assert(Math.abs(q.alt - 38.1) < 0.2 && Math.abs(q.az - 94) < 1);
const X = local(get('2027-08-02'), { lat: 25.6989, lon: 32.6421, alt: 80 });
for (const [k, s] of [['c1', '08:40:19'], ['c2', '10:02:07'], ['c3', '10:08:27'], ['c4', '11:26:31']]) near(X[k], utc('2027-08-02', s), 3, 'Luxor ' + k);
const B = local(get('2026-08-12'), { lat: 42.3411, lon: -3.7018, alt: 863 });
for (const [k, s] of [['c1', '17:33:23'], ['c2', '18:28:25'], ['c3', '18:30:08']]) near(B[k], utc('2026-08-12', s), 3, 'Burgos ' + k);
near(B.length, 104e3, 1, 'Burgos length'); assert(B.set > B.c3 && B.set < B.c4, 'Burgos sunset during the eclipse');

// Types as in NASA's catalogue
const TYPES = { total: '2027-08-02 2028-07-22 2030-11-25 2033-03-30 2034-03-20 2035-09-02 2037-07-13 2038-12-26 2039-12-15 2041-04-30 2042-04-20 2043-04-09 2044-08-23 2045-08-12', annular: '2027-02-06 2028-01-26 2030-06-01 2031-05-21 2032-05-09 2034-09-12 2035-03-09 2038-01-05 2038-07-02 2039-06-21 2041-10-25 2042-10-14 2043-10-03 2044-02-28 2045-02-17', hybrid: '2031-11-14' };
for (const [t, ids] of Object.entries(TYPES)) for (const id of ids.split(' ')) assert.equal(get(id).type, t, id);

// Filter rules: the safety core. Checked over the whole world and all eclipses.
const lengths = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync('voice/voice.json'))).map(([k, v]) => [k, v[1]]));
for (const k of Object.keys(VOICE)) assert(lengths[k] > 0.25, 'recorded: ' + k);
let seen = { total: 0, annular: 0, partial: 0, none: 0 };
const check = (e, p) => {
  const L = local(e, p), w = bare(L, DEFAULTS), list = cues(L, DEFAULTS, lengths); seen[L.kind]++;
  if (L.kind !== 'total') {
    assert(!w && !list.some((c) => ['off', 'off10', 'off30', 'off60', 'now_off', 'c2_total'].includes(c.id)), `${e.id} never off unless total`);
    if (L.kind !== 'none') for (let t = L.c1; t < L.c4; t += 300e3) assert(filterAt(L, DEFAULTS, t).on && !eyesFree(L, t));
  } else {
    assert(sky(e, L.o, (L.c2 + L.c3) / 2).cover === 1);
    for (const [t, on] of [[L.c1, true], [w.from - 1, true], [w.from, false], [L.max, false], [w.to - 1, false], [w.to, true], [L.c4, true]]) assert.equal(filterAt(L, DEFAULTS, t).on, on);
    if (sky(e, L.o, w.from).alt > 0 && sky(e, L.o, w.to).alt > 0) { assert.equal(list.filter((c) => c.id === 'off').length, 1); assert.equal(list.filter((c) => c.id === 'on').length, 1); }
    for (const t of frames(L, DEFAULTS)) assert(t < w.from || t > w.to, 'partial photos only with the filter on');
  }
  const talk = list.filter((c) => !c.mute && (c.parts || lengths[c.id])), len = (c) => clipsOf(c).reduce((a, k) => a + lengths[k] + PAUSE, -PAUSE);                 // nobody talks over anybody
  for (let i = 1; i < talk.length; i++) assert(talk[i].t >= talk[i - 1].t + len(talk[i - 1]) * 1000, `${e.id} ${talk[i - 1].id}/${talk[i].id}`);
  assert(events(L, DEFAULTS).every((x, i, a) => !i || x.t >= a[i - 1].t));
};
for (const e of E) {
  for (let lat = -75; lat <= 75; lat += 15) for (let lon = -180; lon < 180; lon += 20) check(e, { lat, lon });
  if (e.path) for (const k of ['mid', 'north', 'south']) for (let i = 0; i < e.path[k].length; i += 5) check(e, { lat: e.path[k][i][0], lon: e.path[k][i][1] });
  // The band drawn on the map must agree with the local calculation
  if (e.type === 'total' && e.path) { const m = e.path.mid[Math.floor(e.path.mid.length / 2)]; assert.equal(local(e, { lat: m[0], lon: m[1] }).kind, 'total', e.id); }
}
console.log('places checked', seen);
// Every setting: 'Filter off' and 'Filter on' on the exact second, with the whole count before them.
for (const off of [0, 5, 15, 40]) for (const on of [0, 5, 20]) for (const n of [0, 3, 5, 10]) {
  const set = { ...DEFAULTS, off, on, offCount: n, onCount: n }, list = cues(C, set, lengths), w = bare(C, set);
  for (const [id, t] of [['off', w.from], ['on', w.to]]) {
    near(list.find((c) => c.id === id).t, t, 0.41, id);
    for (let i = n; i > 0; i--) assert(list.some((c) => c.id === 'n' + i && c.t === t - i * 1000), `${id} count ${i} with ${off}/${on}/${n}`);
  }
}
for (let i = 1; i <= 10; i++) assert(lengths['n' + i] < 0.93, 'number fits in its second');
const near2 = get('2027-08-02'); // a step inside and outside the edge
const edge = near2.path.north[50], inside = local(near2, { lat: edge[0] - 0.05, lon: edge[1] }), outside = local(near2, { lat: edge[0] + 0.05, lon: edge[1] });
assert.equal(inside.kind, 'total'); assert.equal(outside.kind, 'partial');
assert.equal(adjust(C, { c2: 2, c3: -1 }).length, C.length - 3000);

// Camera stages: always spoken, dials ready before the filter moves, partial photos always on partial settings
for (const p of [CHE, { lat: 25.6989, lon: 32.6421 }, { lat: edge[0] - 0.05, lon: edge[1] }]) for (const off of [0, 15, 40]) for (const every of [0, 2, 5]) for (const track of [false, true]) for (const f of [8, 5.6]) {
  const set = { ...DEFAULTS, off, every, track, f, iso: f === 8 ? 100 : 400 }, L = local(near2, p), st = stages(L, set), said = cues(L, set, lengths).filter((c) => c.id === 'cam');
  assert.equal(said.length, st.filter((x) => x.changed.length).length, 'every change is spoken');
  assert(st.slice(1).every((x) => x.changed.every((k) => k === 'shutter')), 'only the speed changes');
  assert(st.every((x, i) => !i || x.t > st[i - 1].t)); for (const c of said) for (const k of c.parts) assert(lengths[k], 'clip ' + k);
  const w = bare(L, set); assert.notEqual(stageAt(st, w.from).id, 'partial'); assert.notEqual(stageAt(st, w.to).id, 'partial');
  for (const t of frames(L, set)) assert.equal(stageAt(st, t).id, 'partial');
}
assert.deepEqual(stages(C, DEFAULTS).map((x) => x.shutter), ['1/800', '1/8000', '1/1600', '1/400', '1/25', '1/6', '1/3', '1/8000', '1/800']);
for (const focal of [200, 400, 600, 1200]) for (const x of stages(C, { ...DEFAULTS, focal })) if (x.id.startsWith('c') && x.id !== 'chromo') assert(exposure(x.id, DEFAULTS).t <= driftLimit(focal), 'fits a fixed tripod');
const a0 = framing(C, C.max), a1 = framing(C, C.c2 - 90e3), a2 = framing(C, C.c3); assert(Math.hypot(a0.x, a0.y) < 1e-6); assert(a1.x < 0 && a1.y < 0, 'morning Sun in Morocco moves up and right');
near(Math.hypot(a1.x, a1.y) * 1000, (C.max - C.c2 + 90e3) / 240e3 * Math.cos(17.7 * Math.PI / 180) * 1000, 0.02, 'drift 15 degrees an hour');
assert(Math.abs(a1.x) < 2.2 && Math.abs(a1.y) < 1.4 && Math.abs(a2.y) < 1.4, 'stays inside a 400 mm frame');
assert.equal(stages(local(near2, { lat: 42.7, lon: 23.3 }), DEFAULTS).length, 1);

import { suggestIso } from '../plan.js';
assert.equal(suggestIso(DEFAULTS, true), 200); assert.equal(suggestIso(DEFAULTS, false), 100); assert.equal(suggestIso({ ...DEFAULTS, track: true }, true), 100);

// Focus: last refocus well before the filter comes off, nothing between it and the filter going back on
for (const off of [0, 15, 40]) { const w = bare(C, { ...DEFAULTS, off }), ids = cues(C, { ...DEFAULTS, off }, lengths); for (const s of focusSteps(C)) { assert(s.end < w.from || s.t > w.to + 60e3); if (s.clip) assert(ids.some((c) => c.id === s.clip && !c.mute), s.clip); } }
assert.equal(focusSteps(local(near2, { lat: 42.7, lon: 23.3 })).length, 2);

// NASA TP-2004-212762 formula: f/8, ISO 100
const s = { ...DEFAULTS, iso: 100, f: 8 };
assert.equal(exposure('partial', s).label, '1/400'); assert.equal(exposure('prom', s).label, '1/800'); assert.equal(exposure('c05', s).label, '1/13'); assert.equal(exposure('c8', s).label, '5 s');
const ics = calendar(C, DEFAULTS, 'Chefchaouen, Morocco', 'Solar eclipse');
assert(ics.includes('DTSTART:20270802T084528Z') && ics.match(/^BEGIN:/gm).length === ics.match(/^END:/gm).length && ics.includes('Chefchaouen\\, Morocco'));
console.log('All tests passed');
