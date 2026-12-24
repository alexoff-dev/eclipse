// Screens. The astronomy is in engine.js, the plan in plan.js, the sound in sound.js.
import ECLIPSES from './data/eclipses.js';
import tzlookup from './lib/tz.js';
import { local, sky, observer, km, bearing } from './engine.js';
import { DEFAULTS, adjust, bare, filterAt, phaseAt, eyesFree, events, frames, stages, stageAt, cues, exposure, APERTURES, ISOS, suggestIso, framing, focusSteps, SUBJECTS, driftLimit, discSize, dimming, calendar } from './plan.js';
import { Player, awake, keepAwake } from './sound.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('eclipse.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('eclipse.' + k, JSON.stringify(v)); } catch {} },
};
const START = [{ name: 'Chefchaouen, Morocco', lat: 35.1688, lon: -5.2636, alt: 600 }, { name: 'Luxor, Egypt', lat: 25.6989, lon: 32.6421, alt: 80 }, { name: 'Sofia, Bulgaria', lat: 42.6977, lon: 23.3219, alt: 550 }];

const S = {
  set: { ...DEFAULTS, ...store.get('settings', {}) },
  places: store.get('places', START), place: store.get('place', START[0]),
  id: store.get('eclipse', null), adj: store.get('adjust', {}), done: store.get('checks', []),
  tab: 'live', guiding: false, practice: null, L: null, plan: [], cues: [],
};
// Once: the first version assumed a 600 mm lens.
if (!store.get('lens400', false)) { if (S.set.focal === 600) S.set.focal = 400; store.set('lens400', true); }
if (!store.get('noTracking', false)) { if (S.set.iso === 100) S.set.iso = 200; store.set('noTracking', true); store.set('settings', S.set); }
if (S.set.track && (!S.set.mount || S.set.mount === 'tripod')) S.set.mount = 'other';
if (S.set.mount !== 'tripod') S.set.track = true;
const upcoming = () => ECLIPSES.filter((e) => e.ms + 4 * 3600e3 > Date.now());
const eclipse = () => ECLIPSES.find((e) => e.id === S.id);
if (!eclipse() || eclipse().ms + 12 * 3600e3 < Date.now()) S.id = (upcoming().find((e) => local(e, S.place).kind === 'total') || upcoming()[0] || ECLIPSES.at(-1)).id;

const player = new Player();
player.setVolume(S.set.volume / 100);

// ---- time ----
const now = () => (S.practice ? S.practice.at + (Date.now() - S.practice.since) * S.practice.rate : Date.now());
const zone = () => { try { return tzlookup(S.place.lat, S.place.lon); } catch { return 'UTC'; } };
let tz = 'UTC';
const fmt = (o) => { try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }); } catch { return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }); } };
const hms = (t) => fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(Math.round(t / 1000) * 1000);
const hm = (t) => fmt({ hour: '2-digit', minute: '2-digit' }).format(t);
const day = (t, long) => fmt(long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(t);
const offset = (t) => (fmt({ timeZoneName: 'longOffset' }).formatToParts(t).find((p) => p.type === 'timeZoneName')?.value || 'GMT').replace('GMT', 'UTC').replace(/^UTC$/, 'UTC+0').replace(/([+-])0?(\d+):(\d\d)/, (_, a, h, m) => a + h + (m === '00' ? '' : ':' + m));
const span = (ms) => { const s = Math.round(ms / 1000), m = Math.floor(s / 60); return m ? `${m} min ${s % 60} s` : `${s} s`; };
const left = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000)), p = (n) => String(n).padStart(2, '0');
  if (s >= 172800) return `${Math.floor(s / 86400)} days`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
};
const WIND = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const wind = (az) => WIND[Math.round(az / 45) % 8];
// Never round 99.6% up to a full 100%.
const pc = (c) => (c >= 1 ? '100%' : `${Math.min(99.9, c * 100).toFixed(c > 0.99 ? 1 : 0)}%`);
const TYPE = { total: 'Total', annular: 'Annular', hybrid: 'Hybrid', partial: 'Partial' };
const verdict = (L) => (L.kind === 'none' ? 'Not visible here' : L.kind === 'total' ? `Total, ${span(L.length)}` : L.kind === 'annular' ? `Ring, ${span(L.length)}` : `Partial, ${pc(L.cover)}`);

// ---- state ----
const akey = () => `${S.id}@${S.place.lat.toFixed(2)},${S.place.lon.toFixed(2)}`;
function recompute() {
  tz = zone();
  S.L = adjust(local(eclipse(), S.place), S.adj[akey()]);
  S.plan = events(S.L, S.set); S.stages = stages(S.L, S.set);
  recue();
}
function recue() {
  S.cues = cues(S.L, S.set, player.lengths, S.practice?.rate || 1);
  player.silence(); last = now();
}
function save() { store.set('settings', S.set); store.set('place', S.place); store.set('places', S.places); store.set('eclipse', S.id); store.set('adjust', S.adj); }
function change() { save(); recompute(); render(); }
let noteTimer;
function note(text) { const n = $('note'); n.textContent = text; n.classList.add('show'); clearTimeout(noteTimer); noteTimer = setTimeout(() => n.classList.remove('show'), 4000); }

// ---- the Sun ----
const POLAR = (a, r) => [50 - r * Math.sin(a), 50 - r * Math.cos(a)];      // zenith up, east to the left
function sunSvg(t) {
  const q = sky(S.L.e, S.L.o, t), r = 26, k = r / q.rs, rm = q.rm * k, [mx, my] = POLAR(q.angle, q.m * k);
  const total = q.L2 < 0 && q.m < -q.L2, touching = q.m < q.L1;
  // The last sliver is thinner than a pixel, so it gets the glare the eye would see.
  const [gx, gy] = POLAR(q.angle + Math.PI, r), bead = q.cover > 0.97 ? `<circle cx="${gx.toFixed(2)}" cy="${gy.toFixed(2)}" r="${(5 + 160 * (1 - q.cover)).toFixed(2)}" fill="url(#bead)"/><circle cx="50" cy="50" r="${r}" fill="none" stroke="#ffe27a" stroke-opacity=".4" stroke-width=".6"/>` : '';
  return `<svg viewBox="0 0 100 100" role="img" aria-label="${total ? 'Totality' : `Sun ${pc(q.cover)} covered`}"><defs>
    <radialGradient id="cor"><stop offset=".5" stop-color="#fff"/><stop offset=".64" stop-color="#cfe0f5" stop-opacity=".5"/><stop offset="1" stop-color="#8fb4e0" stop-opacity="0"/></radialGradient>
    <radialGradient id="bead"><stop offset=".15" stop-color="#fffbe8"/><stop offset=".4" stop-color="#ffe27a" stop-opacity=".7"/><stop offset="1" stop-color="#ffe27a" stop-opacity="0"/></radialGradient>
    <clipPath id="disc"><circle cx="50" cy="50" r="${r}"/></clipPath></defs>
    ${total ? '<circle cx="50" cy="50" r="54" fill="url(#cor)"/>' : `<circle cx="50" cy="50" r="${r}" fill="#ffe27a"/>`}
    ${touching ? `<circle cx="${mx.toFixed(2)}" cy="${my.toFixed(2)}" r="${rm.toFixed(2)}" fill="${total ? '#020409' : 'var(--sky)'}" ${total ? '' : 'clip-path="url(#disc)"'}/>
      ${total ? '' : `<circle cx="${mx.toFixed(2)}" cy="${my.toFixed(2)}" r="${rm.toFixed(2)}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".5"/>${bead}`}` : ''}</svg>`;
}
const mix = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));
function paintSky(t) {
  const L = S.L, ph = phaseAt(L, t), c = ph === 'partial' || ph === 'annular' ? sky(L.e, L.o, t).cover : 0;
  const rgb = ph === 'total' ? [0, 0, 0] : mix([31, 92, 158], [8, 22, 50], c ** 2.2);
  const css = `rgb(${rgb})`;
  if (paintSky.css !== css) {
    paintSky.css = css; document.documentElement.style.setProperty('--sky', css);
    document.querySelector('meta[name=theme-color]').content = css; document.body.classList.toggle('dark', ph === 'total');
  }
}

// ---- Live ----
let tapped = false;
document.addEventListener('click', () => setTimeout(() => { tapped = true; }, 1500), { once: true });
function liveShell() {
  $('live').innerHTML = `
    <div class="pick"><button data-do="pickEclipse"><b id="l-date"></b><small id="l-kind"></small></button><button data-do="goPlace"><b id="l-place"></b><small id="l-zone"></small></button></div>
    <div class="stage"><div id="l-sun"></div><p id="l-cap"></p></div>
    <div id="filter"><b></b><span></span></div>
    <div class="next"><div id="l-next"></div><b id="l-count"></b></div>
    <div id="focus"></div>
    <div id="cam" class="cam"><small id="cam-t"></small><div class="shut"><b id="cam-s"></b><small id="cam-n"></small></div><p class="how" id="cam-h"></p>
      <div class="knobs"><label>Filter<select id="k-nd" data-live="nd">${NDS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
      <label>Aperture<select id="k-f" data-live="f">${APERTURES.map((v) => `<option value="${v}">f/${v}</option>`).join('')}</select></label>
      <label>ISO<select id="k-iso" data-live="iso">${ISOS.map((v) => `<option value="${v}">${v}</option>`).join('')}</select></label></div><div id="cam-i"></div></div>
    <div id="frame"></div>
    <p class="eyes" id="l-eyes"></p>
    <div class="facts" id="l-facts"></div>
    <div id="l-warn"></div>
    <div class="guide"><button class="main" data-do="guide" id="l-guide"></button><button data-do="practice" id="l-prac">Practice</button></div>
    <p class="soft" id="l-hint"></p>
    <h2 id="l-h">Coming up</h2><ol class="times" id="l-list"></ol>`;
}
const put = (id, html) => { const n = typeof id === 'string' ? $(id) : id; if (n && n._h !== html) { n._h = html; n.innerHTML = html; } };
function live() {
  const L = S.L, t = now(), ph = phaseAt(L, t), far = L.kind !== 'none' && L.c1 - t > 2 * 3600e3;
  put('l-date', day(eclipse().ms)); put('l-kind', verdict(L)); put('l-place', esc(S.place.name)); put('l-zone', `Local, ${offset(eclipse().ms)}`);
  const box = $('filter'), [big, side] = box.children;
  $('l-guide').hidden = $('l-prac').hidden = L.kind === 'none';
  if (L.kind === 'none') {
    put('l-sun', ''); put('l-cap', ''); box.hidden = true; put('l-eyes', ''); $('cam').hidden = true; put('frame', ''); put('focus', ''); put('l-count', ''); put('l-facts', ''); put('l-list', ''); put('l-hint', ''); put('l-warn', ''); $('l-h').hidden = true;
    put('l-next', L.below ? 'This eclipse happens while the Sun is below the horizon here. Choose another place or eclipse.' : 'This eclipse does not reach this place. Choose another place or eclipse.');
    return;
  }
  box.hidden = false; $('l-h').hidden = false;
  const shown = far || ph === 'after' ? L.best : t, q = sky(L.e, L.o, t), full = L.kind === 'total';
  put('l-sun', sunSvg(shown));
  put('l-cap', far ? `How it looks at maximum, ${hms(L.best)}` : ph === 'after' ? 'Maximum, as it was' : ph === 'total' ? 'Totality' : ph === 'annular' ? 'The ring' : ph === 'before' ? 'Not started yet' : `${pc(q.cover)} covered`);

  const f = filterAt(L, S.set, t), w = bare(L, S.set), soon = ((f.on ? S.set.offCount : S.set.onCount) || 5) * 1000;
  box.className = `${f.on ? '' : 'off'} ${f.next && f.next - t < soon ? 'soon' : ''}`;
  put(big, f.on ? 'Filter ON' : 'Filter OFF');
  put(side, f.next ? `${f.on ? 'Take off in' : 'Put back in'}<i>${f.next - t < soon ? Math.ceil((f.next - t) / 1000) : left(f.next - t)}</i>` : ph === 'after' ? 'Eclipse over' : w ? 'Until the end' : 'All the time');
  $('cam').hidden = ph === 'after'; if (ph !== 'after') camStrip(t);
  const fs = focusSteps(L).find((x) => t >= x.t && t < x.end);
  put('focus', fs ? `<div class="focus"><b>${fs.name}${fs.name === 'First focus' ? '' : ' now'}</b><ol><li>Filter on, edge of the Sun in the middle</li><li>Press the magnifier button + to enlarge it</li><li>Turn the ring slowly past the sharpest point, then back</li><li>Zoom the view out and let go</li></ol></div>` : '');
  put('frame', full && !fs && !S.set.track && t > L.c2 - 15 * 60e3 && t < L.c2 + 5e3 ? frameHelp(t) : '');
  const free = eyesFree(L, t);
  put('l-eyes', ph === 'after' ? '' : free ? 'Eyes: you can look without glasses' : 'Eyes: eclipse glasses on');

  const ev = S.plan.filter((e) => e.t > t && !['off', 'on'].includes(e.id)), n = ev[0];
  put('l-next', n ? `${n.name} at ${hms(n.t)}${far ? `, ${day(n.t)}` : ''}` : 'The eclipse is over'); put('l-count', n ? left(n.t - t) : '');
  const shot = frames(L, S.set).find((x) => x > t), top = far ? sky(L.e, L.o, L.best) : q;
  put('l-facts', `<span>Sun <b>${Math.round(top.alt)}°</b> high, <b>${wind(top.az)}</b> ${Math.round(top.az)}°${far ? ' at maximum' : ''}</span>${shot && ph !== 'after' ? `<span>Next partial photo <b>${hms(shot)}</b></span>` : ''}${awake() ? '<span>Screen stays <b>on</b></span>' : ''}`);

  const on = S.guiding, broken = on && !player.on;
  const warns = [];
  if (broken) warns.push('<p class="alarm">The sound has stopped. Tap “Turn sound back on”.</p>');
  if (!awake() && (tapped || on)) warns.push('<p class="alarm">This phone does not let the app keep the screen on. Set Settings, Display &amp; Brightness, Auto-Lock to Never for today.</p>');
  if (full && L.length < 45e3) warns.push(`<p class="alarm">You are near the edge of the path. Totality lasts only about ${span(L.length)} and can be a few seconds off. Watch the Sun itself before you take the filter off.</p>`);
  if (S.set.off > 0 && !f.on && t < L.c2) warns.push('<p class="alarm">The Sun is still out. Do not look through an optical viewfinder now.</p>');
  put('l-warn', warns.join(''));
  put('l-guide', broken ? 'Turn sound back on' : on ? 'Stop voice guidance' : 'Start voice guidance');
  put('l-hint', on ? (far ? 'Guidance is ready. Leave the app open in front, on the day.' : 'Keep this app open in front. Do not lock the phone or switch to another app.') : far ? 'On the day, start guidance before first contact. Try Practice first.' : 'Start it now to hear every step. The voice works with the silent switch on.');
  put('l-list', S.plan.filter((e) => e.t > t).slice(0, 5).map(li(t)).join(''));
}
// A picture of the camera's frame, to scale, with the Sun where it should be now.
function frameHelp(t, head = 'Frame it like this now') {
  const s = S.set, tall = s.sensor === 36 ? 24 : s.sensor === 23.5 ? 15.6 : 13, mm = s.focal * Math.PI / 180, p = framing(S.L, t), r = discSize(s.focal) / 2, x = s.sensor / 2 + p.x * mm, y = tall / 2 - p.y * mm, n = (v) => v.toFixed(2);
  if (x < r || y < r || x > s.sensor - r || y > tall - r) return '<p class="soft">Framing for totality: too early. The Sun still has to move closer.</p>';
  const w = (v) => `${(Math.abs(v) / 0.526).toFixed(1)}`;
  return `<div class="framing"><svg viewBox="0 0 ${s.sensor} ${tall}" role="img" aria-label="Camera frame"><rect width="${s.sensor}" height="${tall}" fill="#000"/><path d="M${s.sensor / 2 - 2} ${tall / 2}h4M${s.sensor / 2} ${tall / 2 - 2}v4" stroke="#fff" stroke-width=".25"/><line x1="${n(x)}" y1="${n(y)}" x2="${s.sensor / 2}" y2="${tall / 2}" stroke="#fff" stroke-width=".2" stroke-dasharray=".6 .6"/><circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="#ffe27a"/></svg>
    <p><b>${head}</b><br>${w(p.x)} Sun widths ${p.x < 0 ? 'left' : 'right'}, ${w(p.y)} ${p.y < 0 ? 'below' : 'above'} the middle. It drifts to the middle by itself.</p></div>`;
}
const NDS = [[5, 'NiSi ND 5.0'], [6, 'ND 6.0'], [4, 'ND 4.0'], [3.8, 'OD 3.8 film']];
// Settings to have on the camera right now, and the next change.
const VALUES = [['shutter', (s) => s.shutter], ['f', (s) => `f/${s.f}`], ['iso', (s) => `ISO ${s.iso}`]];
function camStrip(t) {
  const s = stageAt(S.stages, t), fresh = t >= s.t && t - s.t < 12e3, next = S.stages.find((x) => x.t > t && x.changed.length && x !== s);
  $('cam').classList.toggle('fresh', fresh);
  put('cam-t', `<span>${fresh ? 'Change now: ' : 'Camera: '}${s.name}</span><span class="mount ${S.set.track ? 'on' : ''}">${S.set.mount === 'sgp' ? 'SkyGuider · Solar' : S.set.track ? 'Tracking' : 'Fixed tripod'}</span>`);
  put('cam-s', s.shutter); $('cam-s').className = fresh && s.changed.includes('shutter') ? 'new' : '';
  put('cam-h', howText(s, t));
  put('cam-n', next ? `Next change in ${left(next.t - t)}<br>${VALUES.filter(([k]) => next.changed.includes(k)).map(([, f]) => f(next)).join(', ')}` : 'No more changes');
  for (const [id, v, k] of [['k-nd', S.set.nd], ['k-f', s.f, 'f'], ['k-iso', s.iso, 'iso']]) {
    const el = $(id); if (document.activeElement !== el && el.value !== String(v)) el.value = v;
    el.parentNode.className = fresh && s.changed.includes(k) ? 'new' : '';
  }
  const best = suggestIso(S.set, S.L.kind === 'total'), bad = S.stages.map((g) => exposure(g.id, S.set).note).find(Boolean);
  put('cam-i', bad ? `<small>${bad === 'too bright' ? 'Baily’s beads would need more than 1/8000. Use a lower ISO or a higher f-number, such as f/8.' : 'Too dark for a 30 s exposure. Use a lower f-number or a higher ISO.'}</small>${best < s.iso ? `<button data-do="bestIso">Use ISO ${best}, recommended</button>` : ''}` : best === s.iso ? '' : `<button data-do="bestIso">Use ISO ${best}, recommended</button>`);
}
// What to do with the release button right now.
function howText(s, t) {
  const L = S.L, b = (x) => `<b>${x}</b>`;
  if (s.how === 'single') return `${b('Single shot')} at each partial photo time. Bracketing off.`;
  if (s.how === 'bracket') return `${b('Bracketing')}: 3 shots, 1 EV. Press once, check, repeat.`;
  const end = t > L.max, edge = end ? L.c3 : L.c2;
  if (Math.abs(t - edge) <= 6e3) return `${b('Burst now!')} Hold the release. Bracketing off.`;
  return `${b('Burst')} on the 5 beeps ${end ? 'before totality ends' : 'before totality'}. Single shots until then. Bracketing off.`;
}
function dial(key, v) { S.set[key] = v; save(); recompute(); live(); }
const li = (t) => (e) => `<li class="${e.id === 'on' ? 'f' : e.id === 'off' ? 'f off' : ''} ${e.up ? '' : 'down'} ${e.t < t ? 'past' : ''}"><time>${hms(e.t)}</time><span>${e.name}${e.note ? `<br><span class="soft">${e.note}</span>` : ''}</span><span class="soft">${e.up ? `${pc(e.cover)}<br>${Math.round(e.alt)}° ${wind(e.az)}` : 'Sun is down'}</span></li>`;

// ---- Plan ----
function plan() {
  const L = S.L;
  if (L.kind === 'none') { $('plan').innerHTML = '<h1>Plan</h1><p>This eclipse is not visible from the chosen place.</p><button data-do="pickEclipse">Choose an eclipse</button>'; return; }
  const fr = frames(L, S.set), other = L.kind === 'total' ? '' : nearest();
  $('plan').innerHTML = `<h1>${day(L.max, true)}</h1>
    <p><b>${verdict(L)}</b> in ${esc(S.place.name)}. From ${hm(L.c1)} to ${hm(L.c4)}, local time (${offset(L.max)}).</p>${other}
    <ol class="times">${S.plan.map(li(now())).join('')}</ol>
    <p class="soft">Right column: how much of the Sun is covered, its height and direction.</p>
    <h2>Camera changes</h2>
    <table class="changes">${S.stages.filter((s) => s.changed.length).map((s) => `<tr><td><b>${hms(s.t)}</b></td><td>${s.name}<small>${{ single: 'Single shots', burst: 'Burst, bracketing off', bracket: 'Bracketing, 3 shots' }[s.how]}. ${VALUES.filter(([k]) => !s.changed.includes(k)).map(([, f]) => f(s)).join(', ')}${s.changed.length < 3 ? ' stays' : ''}</small></td><td>${VALUES.filter(([k]) => s.changed.includes(k)).map(([, f]) => f(s)).join('<br>')}</td></tr>`).join('')}</table>
    <p class="soft">${L.kind === 'total' ? 'The times are when the voice tells you. Only the speed changes; filter, aperture and ISO stay the same.' : 'One setting works from start to end. Change it under Camera.'}</p>
    <h2>Focus</h2>
    <table class="changes two">${focusSteps(L).map((s) => `<tr><td><b>${hms(s.t)}</b></td><td>${s.name}<small>${s.note}</small></td></tr>`).join('')}</table>
    <p class="soft">No refocusing when the filter comes off or goes back on. See Camera for how to focus.</p>
    <h2>Partial photos</h2>
    ${fr.length ? `<p>${fr.length} photos, one every ${S.set.every} min, the same distance from the middle on both sides. Same exposure for all of them gives an even composite.</p><ul class="chips">${fr.map((t) => `<li>${hms(t)}</li>`).join('')}</ul>` : '<p>Photo reminders are off.</p>'}
    ${choice('every', [[0, 'Off'], [2, '2 min'], [3, '3 min'], [5, '5 min'], [10, '10 min'], [15, '15 min']])}
    <h2>Clouds</h2><p id="cloud">${L.max - Date.now() > 15 * 864e5 ? 'The forecast appears here 15 days before the eclipse.' : 'Loading…'}</p>
    <h2>Take it with you</h2>
    <div class="btns"><button data-do="ics">Add to calendar</button><button data-do="share">Share times</button></div>
    <p class="soft">The calendar alerts ring even when this app is closed, but only to the nearest few seconds. Use voice guidance for the filter.</p>`;
  if (L.max - Date.now() <= 15 * 864e5 && L.c4 > Date.now()) clouds();
}
function nearest() {
  const p = eclipse().path; if (!p) return '';
  let best = null;
  for (const [lat, lon] of p.mid) { const d = km(S.place, { lat, lon }); if (!best || d < best.d) best = { d, lat, lon }; }
  return `<p class="soft">The middle of the ${eclipse().type === 'annular' ? 'ring' : 'totality'} path is ${Math.round(best.d).toLocaleString('en')} km away, to the ${wind(bearing(S.place, best))}.</p>`;
}
async function clouds() {
  const L = S.L, el = $('cloud');
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${S.place.lat.toFixed(2)}&longitude=${S.place.lon.toFixed(2)}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&timeformat=unixtime&forecast_days=16`);
    const h = (await r.json()).hourly, rows = h.time.map((x, i) => [x * 1000, h.cloud_cover[i], h.cloud_cover_low[i], h.cloud_cover_mid[i], h.cloud_cover_high[i]]).filter(([x, c]) => c != null && x > L.c1 - 36e5 && x < L.c4 + 36e5);
    if (S.L !== L || !$('cloud')) return;
    el.innerHTML = rows.length ? `${rows.map((x) => `${hm(x[0])}: <b>${x[1]}%</b> (low ${x[2]}, middle ${x[3]}, high ${x[4]})`).join('<br>')}<br><small>Forecast by Open-Meteo.com. High thin cloud still lets you photograph the corona’s inner part.</small>` : 'The forecast does not reach the eclipse yet.';
  } catch { if (el) el.textContent = 'No forecast without internet.'; }
}
const choice = (key, opts) => `<div class="btns" role="group">${opts.map(([v, n]) => `<button data-do="choose" data-key="${key}" data-v="${v}" aria-pressed="${S.set[key] === v}">${n}</button>`).join('')}</div>`;

// ---- Camera ----
const MOUNTS = [['tripod', 'Fixed tripod'], ['sgp', 'iOptron SkyGuider Pro'], ['other', 'Other tracking mount']];
// Setup for the iOptron SkyGuider Pro in daylight, for the chosen place.
function sgpHelp() {
  const lat = S.place.lat, north = lat >= 0, pole = north ? 'north' : 'south';
  return `<p>Track at the <b>Solar</b> rate. Your camera and lens weigh about 1.4 kg, well within its 5 kg.</p>
    <ol class="steps"><li>Charge it at home. A full charge lasts up to 20 hours.</li><li>Speed dial: <b>☉ Solar</b>. Hemisphere switch: <b>${north ? 'N' : 'S'}</b>.</li><li>Set the latitude scale on the base to <b>${Math.abs(lat).toFixed(0)}°</b>, the latitude of ${esc(S.place.name)}.</li><li>Point the mount’s axis to true ${pole}. Polaris cannot be seen in daylight: use the iPhone Compass with Settings, Compass, Use True North on, and keep it away from metal.</li><li>Balance the camera with the counterweight, so the axis does not strain.</li><li>Filter on. Centre the Sun with the ball head, then switch tracking on.</li><li>Check after 5 minutes. If the Sun has moved, nudge the base’s azimuth and latitude knobs (not the ball head) to bring it back, and check again.</li></ol>
    <p class="soft">An alignment within a few degrees is enough: at 400 mm it keeps a 2 s exposure sharp and the Sun near the middle through totality. Try it at home on any sunny day. Hold the lens when you pull the filter off, so the head does not twist.</p>`;
}
const CHECKS = ['NiSi 82 mm solar filter and the 77 mm ring, on the lens and shake-tested', 'Solar filter checked against a lamp for scratches', 'Eclipse glasses, ISO 12312-2', 'Manual exposure, raw files, fixed ISO and white balance', 'Manual focus on the Sun’s edge or a sunspot, rings taped', 'Save focus position set to On in the Setup menu', 'Flash and focus lamp off', 'Long-exposure noise reduction off', 'Image stabilisation off on a tripod', 'Bracketing and burst set up and tried', 'Full battery, empty card, remote release', 'Camera clock set to the phone’s', 'Tracker charged, on Solar rate, polar aligned and balanced (if used)', 'Phone on a power bank, shaded from the Sun: the screen stays on for hours', 'Filter for the finderscope or guide scope too', 'One full practice run with this app'];
const secs = (label) => (label.startsWith('1/') ? 1 / label.slice(2) : parseFloat(label));
function camera() {
  const s = S.set, L = S.L, alt = L.kind === 'none' ? 90 : sky(L.e, L.o, L.best).alt, dim = dimming(alt), limit = driftLimit(s.focal), size = discSize(s.focal), total = L.kind === 'total';
  const short = s.sensor === 36 ? 24 : s.sensor === 23.5 ? 15.6 : 13;
  const sel = (key, vals, f = (v) => v) => `<select data-set="${key}">${vals.map((v) => `<option value="${v}" ${s[key] === v ? 'selected' : ''}>${f(v)}</option>`).join('')}</select>`;
  const rows = SUBJECTS.filter(([id]) => total || id === 'partial');
  $('camera').innerHTML = `<h1>Camera</h1>
    <p>Live shows the speed to use now, and the voice tells you when to change it.</p>
    <p>Keep the same filter, aperture and ISO the whole time. Only the shutter speed changes.</p>
    <div class="fields"><label>Solar filter${sel('nd', NDS.map((x) => x[0]), (v) => NDS.find((x) => x[0] === v)[1])}</label><label>Aperture${sel('f', APERTURES, (v) => 'f/' + v)}</label><label>ISO${sel('iso', ISOS)}</label><label>Focal length, mm<input type="number" inputmode="numeric" min="10" max="5000" data-set="focal" value="${s.focal}"></label>
    <label>Sensor${sel('sensor', [36, 23.5, 17.3], (v) => ({ 36: 'Full frame (Z6 II)', 23.5: 'APS-C', 17.3: 'Micro 4/3' }[v]))}</label><label>Correction${sel('ev', [-2, -1, 0, 1, 2, 3, 4], (v) => (v > 0 ? `+${v} stops` : v === 0 ? 'None' : `${v} stops`))}</label></div>
    <h2>Mount</h2><div class="fields"><label>Camera sits on<select data-text="mount">${MOUNTS.map(([v, n]) => `<option value="${v}" ${s.mount === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
    ${s.mount === 'sgp' ? sgpHelp() : ''}
    ${total ? `
    <div class="fields"><label>At the diamond ring, set the speed for<select data-text="contact">${[['beads', 'Baily’s beads (fast)'], ['chromo', 'Chromosphere'], ['diamond', 'Diamond ring glow (slow)']].map(([v, n]) => `<option value="${v}" ${s.contact === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>` : ''}
    <table>${rows.map(([id, name, , tip]) => { const x = exposure(id, s), long = x.t > limit && !s.track; return `<tr><td>${name}<small>${id === 'partial' ? 'Filter on' : `Filter off${tip ? '. ' + tip : ''}`}</small></td><td>${x.label}${x.note ? `<small>${x.note}</small>` : long ? '<small>needs tracking</small>' : ''}</td></tr>`; }).join('')}</table>
    <p class="soft">${dim > 0.4 ? `The Sun is only ${Math.round(alt)}° high, so clear air dims it by about ${dim.toFixed(1)} stops. Add that in Correction. ` : ''}Starting points from NASA’s exposure guide. A thin crescent just before totality is dimmer at the edge: one extra shot a stop brighter is worth it. Bracket around them, and test the partial exposure through your filter on any clear day.</p>
    <p>At ${s.focal} mm the Sun is ${size.toFixed(1)} mm wide on the sensor, ${Math.round(size / short * 100)}% of the frame height.${size * 4 > short && total ? ' The outer corona will not fit in the frame.' : ''} On a fixed tripod, use ${limit >= 1 ? `${Math.floor(limit)} s` : `1/${Math.ceil(1 / limit)} s`} or faster.</p>
    <p>${s.track ? `<b>Tracking:</b> the Sun stays in the middle of the frame, and the plan adds longer exposures for the outer corona.` : `<b>No tracking needed.</b> Every speed in the plan is short enough. The Sun still drifts through the frame, about its own width every 2 minutes, so centre it again before each partial photo. Before totality, Live shows where to place the Sun so it crosses the middle by itself.`}</p>
    <h2>Your filter: NiSi JetMag Pro Solar</h2>
    <p><b>ND 100000</b>, shown in the app as ND 5.0 (16.6 stops), with UV and infrared cut, 82 mm magnetic. On the Z 28-400mm it goes on the <b>77 mm to 82 mm JetMag Pro ring</b>.</p>
    <ol class="steps"><li>At home, screw the ring onto the lens and leave it there.</li><li>Hold the filter up to a bright lamp, never the Sun. If you see a scratch or a point of light, do not use it.</li><li>Click it on before you point the camera at the Sun.</li><li>Tilt and gently shake the camera. Some buyers found the ring loose, so check this on the first day, and look at the filter before each partial photo.</li><li>On “Filter off”, hold the lens with one hand and pull the filter straight off with the other. It can be hot. Put it in an open pouch within reach.</li><li>On “Filter on”, click it back and check that it sits flat all around.</li></ol>
    <p>NiSi says to turn the camera away from the Sun while you attach or remove it. On a tripod at totality you cannot, so the strict way is to take it off only once totality has begun: Settings, Take it off before totality, 0 s.</p>
    <p>It protects the camera, not your eyes. Wear eclipse glasses marked ISO 12312-2.</p>
    <h2>Other filters</h2>
    <p><b>Any other ND 100000 gives the same speeds.</b> It is also written as ND 5.0, OD 5 or 16.6 stops, and lets through 1/100,000 of the light. Solar film such as Baader AstroSolar OD 5.0 is just as strong.</p>
    <p><b>Too weak:</b> ordinary ND 8 to ND 1000, and stacking them. They can damage the camera and your eyes.</p>
    <p><b>Stronger or weaker solar filters:</b> ND 1000000 (20 stops) also works, with longer exposures. ND 10000 and OD 3.8 film are only for photos, for people who know they need shorter exposures.</p>
    <h2>Which ISO?</h2>
    <p><b>ISO ${suggestIso(s, total)} the whole time</b>, for the lens above. It is high enough for sharp photos without tracking, and low enough to keep detail in the bright parts. Go one step higher only through thin cloud. Never use Auto ISO.</p>
    ${S.L.kind === 'total' && !s.track ? (() => { const ft = stages(S.L, s)[1].t + 7.5e3; return `<h2>Where to put the Sun for totality</h2>
    <p>At <b>${hms(ft)}</b>, when the voice says “Frame the Sun now”, place the Sun in the camera screen like this. It then drifts to the middle by itself during totality. Live shows the same picture from about 3 minutes before totality.</p>${frameHelp(ft, `At ${hms(ft)}`)}`; })() : ''}
    <h2>How to focus</h2>
    <p><b>When:</b> before first contact, once halfway, and the last time about 9 minutes before totality. After that, do not touch it until the filter is back on. The voice reminds you.</p>
    <p><b>Not when the filter comes off.</b> A flat filter on the front of the lens does not change the focus. What does change it is cooling air, zooming, or touching the ring while you pull the filter off.</p>
    <p><b>Manual focus, step by step</b></p>
    <ol class="steps"><li>Filter on. Zoom the lens to 400 mm first, because zooming changes the focus.</li><li>Press i, Focus mode, AF-S. Put the focus point on the edge of the Sun and half-press. This gets you close.</li><li>Press i, Focus mode, MF, so the camera never hunts during totality.</li><li>Press the magnifier button + until the Sun’s edge or a sunspot fills the screen.</li><li>Turn the focus ring slowly. Go a little past the sharpest point, then back to it.</li><li>Take a photo and enlarge it. The edge must be crisp.</li><li>Tape the zoom ring and the focus ring.</li></ol>
    <p><b>If totality looks soft:</b> enlarge the view and correct on the dark edge of the Moon, 10 seconds at most. Slightly soft photos are better than none.</p>
    <p class="soft">Focus peaking (Custom Setting d11) helps, but trust the enlarged view.</p>
    ${total ? `<h2>Bracketing in totality</h2>
    <p>The corona varies from eclipse to eclipse, so take three shots at each speed the voice gives: one stop darker, the speed itself, one stop brighter. ISO and aperture stay fixed.</p>
    <ol class="steps"><li>Photo shooting menu, Auto bracketing set: <b>AE bracketing</b>.</li><li>Custom Setting e6, Auto bracketing (mode M): <b>Flash/speed</b>, so only the shutter speed changes.</li><li>Press BKT and turn the dials to <b>3 shots, 1.0 EV</b>.</li><li>In Continuous H, one press of the release takes all three.</li></ol>
    <p class="soft">${(() => { const g = S.stages.filter((x) => /^c\d/.test(x.id)).at(-1); if (!g) return ''; const b = exposure(g.id, { ...s, ev: s.ev + 1 }); return b.t > limit && !s.track ? `In the ${g.name.toLowerCase()} stage, the brighter shot (${b.label}) is longer than a fixed tripod allows and may be slightly soft. ` : ''; })()} Turn bracketing off for the diamond ring and Baily’s beads, where speed matters more.</p>` : ''}
    <h2>Nikon Z6 II with Z 28-400mm</h2>
    <p><b>Zoom to 400 mm and stay there.</b> f/8 is the widest aperture at 400 mm, so leave it at f/8.</p>
    <p><b>Custom Setting d5, Shutter type: Auto</b> (or Mechanical). The electronic front-curtain option stops at 1/2000 s, too slow for Baily’s beads.</p>
    <p><b>Mode M,</b> Auto ISO off, NEF (RAW), white balance Direct sunlight.</p>
    <p><b>Setup menu, Save focus position: On.</b> Otherwise the camera forgets your manual focus when you switch it off. Best is not to switch it off at all after the last refocus.</p>
    <p><b>Continuous H</b> for the diamond ring. Take single photos after “Filter off”, then hold the release during the five beeps before totality. A longer burst can fill the buffer at the best moment.</p>
    <p><b>Use the screen or the viewfinder.</b> Both are electronic, so you never look at the Sun directly.</p>
    <p>The rear dial changes the speed, and one click is a third of a stop. From ${exposure('partial', s).label} to ${exposure(s.contact, s).label} is ${Math.round(Math.abs(Math.log2(secs(exposure('partial', s).label) / secs(exposure(s.contact, s).label))) * 3)} clicks.</p>
    <h2>Before you leave</h2>
    ${CHECKS.map((c, i) => `<label class="check"><input type="checkbox" data-check="${i}" ${S.done.includes(i) ? 'checked' : ''}>${c}</label>`).join('')}`;
}

// ---- Place ----
let map, pin, shape;
function place() {
  const p = S.place;
  $('place').innerHTML = `<h1>${esc(p.name)}</h1>
    <p id="pl-what"></p>
    <div class="btns"><button class="main" data-do="gps">Use my location</button></div>
    <form id="search"><input type="search" id="q" placeholder="Search for a town" aria-label="Search for a town" autocomplete="off" enterkeyhint="search"></form><div class="list" id="found"></div>
    <div id="map"></div>
    <p class="soft">${eclipse().path ? `Tap the map to choose a spot. The band is where the eclipse is ${eclipse().type === 'annular' ? 'a full ring' : 'total'}.` : 'Tap the map to choose a spot. This eclipse is partial everywhere.'}</p>
    <form id="coords"><div class="fields"><label>Latitude<input id="c-lat" inputmode="text" value="${p.lat.toFixed(5)}"></label><label>Longitude<input id="c-lon" inputmode="text" value="${p.lon.toFixed(5)}"></label><label>Height, m<input id="c-alt" inputmode="text" value="${Math.round(p.alt || 0)}"></label><label>Name<input id="c-name" value="${esc(p.name)}"></label></div>
    <p class="soft">South and west are negative.</p><div class="btns"><button type="submit">Use these</button><button type="button" data-do="keepPlace">Save place</button></div></form>
    <h2>Saved places</h2><div class="list">${S.places.map((x, i) => `<div class="saved"><button data-do="usePlace" data-i="${i}"><span>${esc(x.name)}</span><span><small>${verdict(local(eclipse(), x))}</small></span></button><button data-do="dropPlace" data-i="${i}" aria-label="Remove ${esc(x.name)}">Remove</button></div>`).join('') || '<p class="soft">None yet.</p>'}</div>`;
  placeInfo(); drawMap();
}
function placeInfo() {
  const p = S.place, gps = p.acc ? ` GPS, within ${Math.round(p.acc)} m.` : '';
  put('pl-what', `<b>${verdict(S.L)}</b> on ${day(eclipse().ms)}. Times are shown in ${tz.replace(/_/g, ' ')} (${offset(eclipse().ms)}).${gps}`);
}
function drawMap() {
  const Lf = window.L; map?.remove(); map = null;
  if (!Lf || S.tab !== 'place') return;
  map = Lf.map('map', { zoomControl: true, attributionControl: true, worldCopyJump: true }).setView([S.place.lat, S.place.lon], 5);
  Lf.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  const path = eclipse().path;
  if (path) {
    // keep each line continuous across the date line, near the chosen place
    const run = (pts, ref) => { let prev = ref; return pts.map(([a, b]) => { while (b - prev > 180) b -= 360; while (b - prev < -180) b += 360; prev = b; return [a, b]; }); };
    const mid = run(path.mid, path.mid[0][1]), n = run(path.north, mid[0][1]), s = run(path.south, mid[0][1]);
    const mlon = mid[Math.floor(mid.length / 2)][1], sh = Math.round((S.place.lon - mlon) / 360) * 360, mv = (l) => l.map(([a, b]) => [a, b + sh]);
    shape = Lf.layerGroup([Lf.polygon([...mv(n), ...mv(s).reverse()], { color: '#14213d', weight: 1.5, fillColor: '#14213d', fillOpacity: 0.3, interactive: false }), Lf.polyline(mv(mid), { color: '#c1121f', weight: 2, interactive: false })]).addTo(map);
  }
  pin = Lf.marker([S.place.lat, S.place.lon], { icon: Lf.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(map);
  map.on('click', (e) => { const c = e.latlng.wrap(); choosePlace({ name: `${c.lat.toFixed(3)}, ${c.lng.toFixed(3)}`, lat: c.lat, lon: c.lng, alt: 0 }, true); });
}
function choosePlace(p, fromMap) {
  if (S.practice) endPractice();
  S.place = p; save(); recompute();
  if (fromMap && map) {
    pin.setLatLng([p.lat, p.lon]); document.querySelector('#place h1').textContent = p.name; placeInfo();
    $('c-lat').value = p.lat.toFixed(5); $('c-lon').value = p.lon.toFixed(5); $('c-alt').value = Math.round(p.alt || 0); $('c-name').value = p.name; height(p);
  } else render();
}
// Height moves the times by about a second per kilometre or two, so it is nice to have, not needed.
async function height(p) {
  try { const h = (await (await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${p.lat.toFixed(4)}&longitude=${p.lon.toFixed(4)}`)).json()).elevation?.[0]; if (Number.isFinite(h) && S.place === p) { p.alt = h; if ($('c-alt')) $('c-alt').value = Math.round(h); save(); recompute(); } } catch {}
}
const locate = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no({ code: 2 });
  let best = null; const done = () => { navigator.geolocation.clearWatch(id); clearTimeout(timer); best ? ok(best) : no({ code: 3 }); };
  const timer = setTimeout(done, 15000);
  const id = navigator.geolocation.watchPosition((g) => { if (!best || g.coords.accuracy < best.coords.accuracy) best = g; if (best.coords.accuracy < 30) done(); }, (e) => { if (e.code === 1) { clearTimeout(timer); navigator.geolocation.clearWatch(id); no(e); } }, { enableHighAccuracy: true, maximumAge: 0 });
});
const asPlace = (g) => ({ name: 'My location', lat: g.coords.latitude, lon: g.coords.longitude, alt: g.coords.altitude || 0, acc: g.coords.accuracy });
async function search(q) {
  const box = $('found'), c = q.match(/^\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)\s*$/);
  if (c && Math.abs(c[1]) <= 90 && Math.abs(c[2]) <= 180) return choosePlace({ name: q.trim(), lat: +c[1], lon: +c[2], alt: 0 });
  box.innerHTML = '<p class="soft">Searching…</p>';
  try {
    const lang = /[а-я]/i.test(q) ? 'bg' : 'en';
    const r = (await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=${lang}&format=json`)).json()).results || [];
    S.found = r.map((x) => ({ name: [x.name, x.country].filter(Boolean).join(', '), more: x.admin1 || '', lat: x.latitude, lon: x.longitude, alt: x.elevation || 0 }));
    box.innerHTML = S.found.map((x, i) => `<button data-do="useFound" data-i="${i}"><span>${esc(x.name)}<small>${esc(x.more)}</small></span><span><small>${verdict(local(eclipse(), x))}</small></span></button>`).join('') || '<p class="soft">Nothing found. Try another spelling, or tap the map.</p>';
  } catch { box.innerHTML = '<p class="soft">Search needs internet. You can still type coordinates below.</p>'; }
}

// ---- Settings ----
const step = (key, min, max, by, text, f) => `<div class="row"><span>${text}</span><span class="step"><button data-do="step" data-key="${key}" data-by="${-by}" data-min="${min}" data-max="${max}" aria-label="Less">−</button><output>${f}</output><button data-do="step" data-key="${key}" data-by="${by}" data-min="${min}" data-max="${max}" aria-label="More">+</button></span></div>`;
const toggle = (key, a, b) => `<label class="row"><span>${a}<small>${b}</small></span><input type="checkbox" role="switch" data-toggle="${key}" ${S.set[key] ? 'checked' : ''}></label>`;
const COUNTS = [[0, 'None'], [3, '3 s'], [5, '5 s'], [10, '10 s']];
const MARK = { c1: 'first contact', c2: 'totality or ring begins', max: 'maximum', c3: 'totality or ring ends', c4: 'last contact' };
function settings() {
  const s = S.set, a = S.adj[akey()] || {}, sign = (v) => `${v > 0 ? '+' : ''}${v || 0} s`;
  $('settings').innerHTML = `<h1>Settings</h1>
    <h2>Filter</h2>
    ${step('off', 0, 40, 1, 'Take it off before totality<small>15 s is enough for the diamond ring. Some photographers use 30. Nikon advises 0: only once totality has begun</small>', `${s.off} s`)}
    ${step('on', 0, 20, 1, 'Put it back after totality<small>5 s catches the second diamond ring</small>', `${s.on} s`)}
    <div class="row"><span>Spoken count before “Filter off”</span></div>${choice('offCount', COUNTS)}
    <div class="row"><span>Spoken count before “Filter on”<small>With 10, you hear “Glasses on” and the count before totality ends</small></span></div>${choice('onCount', COUNTS)}
    <p class="soft">This is for the lens, with a mirrorless screen or electronic viewfinder. Your eyes need eclipse glasses until totality has begun. With an optical viewfinder, set both to 0.</p>
    <h2>Voice</h2>
    ${toggle('camCues', 'Camera settings', 'Says the new shutter speed when it changes')}${toggle('focusCues', 'Focus', 'Says when to check the focus, and when to leave it alone')}${toggle('photoCues', 'Partial photos', 'Says when to take each one')}${toggle('watchCues', 'Things to notice', 'Shadow bands, falling temperature, planets')}${toggle('beeps', 'Countdown beeps', 'Last five seconds before each contact')}
    <label class="row"><span>Volume<small>Also raise the phone’s own volume</small></span><input type="range" min="20" max="100" step="10" value="${s.volume}" data-range="volume" style="max-width:150px"></label>
    <div class="btns"><button data-do="testSound">Test the voice</button></div>
    <h2>My reminders</h2>
    <div class="list">${s.own.map((o, i) => `<div class="saved"><button disabled><span>${esc(o.text)}<small>${Math.abs(o.sec)} s ${o.sec < 0 ? 'before' : 'after'} ${MARK[o.from]}</small></span></button><button data-do="dropOwn" data-i="${i}">Remove</button></div>`).join('')}</div>
    <form id="own"><div class="fields"><label>Text<input id="o-text" maxlength="60" placeholder="Start the video"></label><label>Seconds<input id="o-sec" type="number" min="0" max="7200" inputmode="numeric" value="60"></label>
    <label>When<select id="o-side"><option value="-1">before</option><option value="1">after</option></select></label><label>Moment<select id="o-from">${Object.entries(MARK).map(([k, v]) => `<option value="${k}" ${k === 'c2' ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div><button type="submit">Add reminder</button></form>
    <p class="soft">Plays two notes and shows the text on the screen.</p>
    <h2>Fine tuning</h2>
    <div class="row"><span>Totality begins<small>For this eclipse and place only</small></span><span class="step"><button data-do="adj" data-k="c2" data-by="-0.5" aria-label="Earlier">−</button><output>${sign(a.c2)}</output><button data-do="adj" data-k="c2" data-by="0.5" aria-label="Later">+</button></span></div>
    <div class="row"><span>Totality ends</span><span class="step"><button data-do="adj" data-k="c3" data-by="-0.5" aria-label="Earlier">−</button><output>${sign(a.c3)}</output><button data-do="adj" data-k="c3" data-by="0.5" aria-label="Later">+</button></span></div>
    <p class="soft">Mountains and valleys on the Moon’s edge shift these by up to a few seconds. If you find a limb-corrected time for your spot, enter the difference here.</p>
    <h2>Phone clock</h2><p id="clock">Every second counts. Check this on the day, with internet.</p><div class="btns"><button data-do="clock">Check the clock</button></div>
    <h2>Screen</h2>
    <p>The screen stays on and the phone stays unlocked while this app is open. ${awake() ? 'This is working now.' : 'It starts with your first tap.'}</p>
    <p class="soft">To stop accidental touches and app switching, turn on Guided Access in Settings, Accessibility, then triple-click the side button in this app. Turn Low Power Mode off.</p>
    <h2>About</h2>
    <p>Times come from NASA JPL’s DE421 positions of the Sun and Moon, and are usually right to 1 or 2 seconds. Trust the Sun over the app: if any bright point of it is visible, glasses stay on.</p>
    <p class="soft">Everything stays on this phone. The internet is used only for the map, place search and cloud forecast, which receive the position you ask about.</p>`;
}
async function checkClock() {
  const el = $('clock'); el.textContent = 'Checking…'; let lo = -Infinity, hi = Infinity;
  try {
    for (let i = 0; i < 9; i++) {                          // many samples narrow a one-second stamp down
      const a = Date.now(), r = await fetch(`manifest.webmanifest?clock=${a}`, { method: 'HEAD', cache: 'no-store' }), b = Date.now(), d = Date.parse(r.headers.get('date'));
      if (!d) throw 0;
      lo = Math.max(lo, d - b); hi = Math.min(hi, d + 1000 - a); await new Promise((ok) => setTimeout(ok, 137));
    }
    if (lo > hi) [lo, hi] = [hi, lo];
    const off = (lo + hi) / 2, err = Math.max(0.2, (hi - lo) / 2000);
    if ($('clock')) $('clock').textContent = Math.abs(off) / 1000 <= Math.max(0.7, err) ? `Your clock is right, within about ${err.toFixed(1)} s.` : `Your clock is ${(Math.abs(off) / 1000).toFixed(1)} s ${off > 0 ? 'slow' : 'fast'}. Turn on Settings, General, Date & Time, Set Automatically.`;
  } catch { if ($('clock')) $('clock').textContent = 'Could not check. This needs internet.'; }
}

// ---- sheets ----
const sheet = (html) => { $('sheet').innerHTML = html; $('sheet').showModal(); $('sheet').scrollTop = 0; };
let allEclipses = false;
function pickEclipse() {
  const rows = upcoming().map((e) => [e, local(e, S.place)]).filter(([, L]) => allEclipses || L.kind !== 'none');
  sheet(`<h2>Eclipses seen from ${esc(S.place.name)}</h2><div class="list">${rows.map(([e, L]) => `<button data-do="useEclipse" data-id="${e.id}" class="${L.kind === 'none' ? 'faint' : ''}"><span>${day(e.ms)}<small>${TYPE[e.type]} eclipse</small></span><span>${verdict(L)}${L.kind === 'none' ? '' : `<small>${hm(L.best)}</small>`}</span></button>`).join('')}</div>
    <div class="btns"><button data-do="allEclipses">${allEclipses ? 'Only those seen from here' : 'Show all, worldwide'}</button><button data-do="close">Close</button></div>`);
}
function practiceSheet() {
  const L = S.L, w = bare(L, S.set), at = [['First contact', L.c1 - 15e3]];
  if (w) at.push(['Filter off', w.from - 40e3], ['End of totality', L.c3 - 35e3]); else at.push([L.c2 ? 'Ring begins' : 'Maximum', (L.c2 || L.max) - 20e3]);
  if (L.c2) at.splice(1, 0, ['Last refocus', L.c2 - 9 * 60e3 - 10e3]);
  if (w && !S.set.track) at.splice(2, 0, ['Framing', stages(L, S.set)[1].t - 5e3]);
  at.push(['Last contact', L.c4 - 20e3]);
  sheet(`<h2>Practice</h2><p>Hear the real thing with your camera in your hands. Start shortly before:</p><div class="btns">${at.map(([n, t], i) => `<button data-do="startPractice" data-t="${t}" class="${n === (w ? 'Filter off' : at[0][0]) ? 'main' : ''}">${n}</button>`).join('')}</div>
    <p>Or run through the whole eclipse quickly:</p><div class="btns"><button data-do="startPractice" data-t="${L.c1 - 60e3}" data-rate="20">20 times faster</button><button data-do="startPractice" data-t="${L.c1 - 60e3}" data-rate="60">60 times faster</button></div>
    <p class="soft">At higher speed the beeps are off and some phrases are skipped.</p><button data-do="close">Close</button>`);
}

// ---- guidance ----
let last = 0;
async function startGuide() {
  S.guiding = true; live();
  const [ok] = await Promise.all([player.wake(), keepAwake()]);
  if (!S.guiding) return;
  if (!Object.keys(player.clips).length) await player.load();
  recue();
  if (!ok) note('No sound yet. Tap “Turn sound back on”.'); else if (!S.practice) player.say('test');
  live();
  if (!S.practice && Math.abs(S.L.max - Date.now()) < 2 * 864e5) offerHere();
}
function stopGuide() { S.guiding = false; player.stop(); live(); }
function endPractice() { S.practice = null; player.silence(); $('practice').hidden = true; if (S.guiding && !S.wasGuiding) stopGuide(); recue(); }
// On the day, make sure the plan is for where you really are.
async function offerHere() {
  try { const p = asPlace(await locate()), d = km(p, S.place); if (d < 1 || !S.guiding) return; S.here = p; sheet(`<h2>You are ${d < 10 ? d.toFixed(1) : Math.round(d)} km from ${esc(S.place.name)}</h2><p>The times are for that place. Here it is: <b>${verdict(local(eclipse(), p))}</b>.</p><div class="btns"><button class="main" data-do="useHere">Use where I am</button><button data-do="close">Keep ${esc(S.place.name)}</button></div>`); } catch {}
}
function tick() {
  const t = now(), r = S.practice?.rate || 1;
  if (S.guiding && player.on) {
    const gap = (t - last) / r, ahead = t + 1500 * r;
    if (gap > 3000 || gap < -1000) {                       // the phone slept or the clock moved: say where we are, skip the past
      player.silence();
      const a = filterAt(S.L, S.set, last).on, b = filterAt(S.L, S.set, t).on;
      if (a !== b && phaseAt(S.L, t) !== 'before') player.say(b ? 'now_on' : 'now_off');
      for (const c of S.cues) c.sent = c.t < t;
    }
    for (const c of S.cues) if (!c.sent && c.t <= ahead) { c.sent = true; if (c.t > t - 1500 * r) { player.play(c, (c.t - t) / r / 1000); if (c.id === 'own') setTimeout(() => note(c.text), Math.max(0, (c.t - t) / r)); } }
    last = t;
  }
  if (S.practice) {
    put('p-clock', `${hms(t)}${r > 1 ? `, ${r} times faster` : ''}`);
    if (t > S.L.c4 + 60e3 * r) { endPractice(); note('Practice finished'); }
  }
  paintSky(t);
  if (S.tab === 'live' && document.visibilityState === 'visible') live();
}

// ---- actions ----
async function shareFile(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}
const ACT = {
  pickEclipse, allEclipses() { allEclipses = !allEclipses; $('sheet').close(); pickEclipse(); }, close() { $('sheet').close(); },
  bestIso() { dial('iso', suggestIso(S.set, S.L.kind === 'total')); },
  goPlace() { location.hash = 'place'; },
  useEclipse(b) { $('sheet').close(); if (S.practice) endPractice(); S.id = b.dataset.id; change(); },
  guide() { if (S.guiding && player.on) { if (S.practice) { S.wasGuiding = false; endPractice(); } else stopGuide(); } else startGuide(); },
  practice: practiceSheet,
  startPractice(b) {
    $('sheet').close(); S.wasGuiding = S.guiding && !S.practice ? true : S.practice ? S.wasGuiding : false;
    S.practice = { at: +b.dataset.t, since: Date.now(), rate: +(b.dataset.rate || 1) }; $('practice').hidden = false; recue(); scrollTo(0, 0); startGuide();
  },
  endPractice() { endPractice(); live(); },
  async gps(b) {
    b.disabled = true; b.textContent = 'Finding you…';
    try { choosePlace(asPlace(await locate())); note('Using your location'); }
    catch (e) { note(e.code === 1 ? 'Location is blocked. Allow it in Settings, Privacy & Security, Location Services, Safari Websites.' : 'Could not find you. Try again under open sky.'); b.disabled = false; b.textContent = 'Use my location'; }
  },
  useHere() { $('sheet').close(); choosePlace(S.here); },
  useFound(b) { const { more, ...p } = S.found[b.dataset.i]; choosePlace(p); },
  usePlace(b) { choosePlace({ ...S.places[b.dataset.i] }); scrollTo(0, 0); },
  dropPlace(b) { S.places.splice(b.dataset.i, 1); save(); const y = scrollY; place(); scrollTo(0, y); },
  keepPlace() { const p = readCoords(); if (!p) return; S.places = [p, ...S.places.filter((x) => x.name !== p.name)]; choosePlace(p); note('Saved'); },
  choose(b) { S.set[b.dataset.key] = +b.dataset.v; const y = scrollY; change(); scrollTo(0, y); },
  step(b) { const d = b.dataset; S.set[d.key] = Math.min(+d.max, Math.max(+d.min, S.set[d.key] + +d.by)); keepScroll(b); },
  adj(b) { const k = akey(), a = S.adj[k] || {}; a[b.dataset.k] = Math.min(10, Math.max(-10, (a[b.dataset.k] || 0) + +b.dataset.by)); S.adj[k] = a; keepScroll(b); },
  dropOwn(b) { S.set.own.splice(b.dataset.i, 1); keepScroll(b); },
  async testSound() { const ok = await player.wake(); if (ok) player.say('test'); else note('No sound. If the app is on the Home Screen, try opening it in Safari.'); },
  clock: checkClock,
  ics() { shareFile('eclipse.ics', 'text/calendar', calendar(S.L, S.set, S.place.name, `Solar eclipse (${verdict(S.L)})`)); },
  async share() {
    const text = `Solar eclipse, ${day(S.L.max, true)}\n${S.place.name} (${S.place.lat.toFixed(4)}, ${S.place.lon.toFixed(4)}), local time ${offset(S.L.max)}\n\n${S.plan.map((e) => `${hms(e.t)}  ${e.name}`).join('\n')}`;
    if (navigator.share) { try { await navigator.share({ text }); } catch {} } else { try { await navigator.clipboard.writeText(text); note('Copied'); } catch { note('Could not share'); } }
  },
};
function keepScroll(b) { const y = scrollY, sel = `[data-do="${b.dataset.do}"][data-by="${b.dataset.by}"]${b.dataset.key ? `[data-key="${b.dataset.key}"]` : ''}${b.dataset.k ? `[data-k="${b.dataset.k}"]` : ''}`; change(); scrollTo(0, y); document.querySelector(sel)?.focus({ preventScroll: true }); }
function readCoords() {
  const n = (id) => parseFloat($(id).value.replace(',', '.').replace('−', '-')), p = { name: $('c-name').value.trim() || 'My place', lat: n('c-lat'), lon: n('c-lon'), alt: n('c-alt') || 0 };
  if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) { note('Latitude goes from −90 to 90, longitude from −180 to 180.'); return null; }
  if (S.place.name === p.name && (Math.abs(S.place.lat - p.lat) > 1e-4 || Math.abs(S.place.lon - p.lon) > 1e-4)) p.name = `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;
  return p;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) ACT[b.dataset.do]?.(b); });
document.addEventListener('submit', (e) => {
  e.preventDefault(); const id = e.target.id;
  if (id === 'search' && $('q').value.trim()) { search($('q').value); $('q').blur(); }
  if (id === 'coords') { const p = readCoords(); if (p) choosePlace(p); }
  if (id === 'own') { const text = $('o-text').value.trim(); if (!text) return note('Write the reminder first.'); S.set.own = [...S.set.own, { text, sec: (Math.abs(+$('o-sec').value) || 0) * +$('o-side').value, from: $('o-from').value }]; const y = scrollY; change(); scrollTo(0, y); }
});
document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (d.toggle) { S.set[d.toggle] = e.target.checked; save(); recompute(); if (S.tab === 'camera') { const y = scrollY; camera(); scrollTo(0, y); } }
  if (d.live) { e.target.blur(); dial(d.live, +e.target.value); }
  if (d.text) { S.set[d.text] = e.target.value; if (d.text === 'mount') S.set.track = e.target.value !== 'tripod'; const y = scrollY; save(); recompute(); camera(); scrollTo(0, y); }
  if (d.set) { const v = +e.target.value; if (v > 0 || d.set === 'ev') S.set[d.set] = v; const y = scrollY; save(); recompute(); camera(); scrollTo(0, y); }
  if (d.check) { const i = +d.check; S.done = e.target.checked ? [...S.done, i] : S.done.filter((x) => x !== i); store.set('checks', S.done); }
});
document.addEventListener('input', (e) => { if (e.target.dataset.range) { S.set.volume = +e.target.value; player.setVolume(S.set.volume / 100); save(); } });
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) $('sheet').close(); });

const DRAW = { live() { live(); }, plan, camera, place, settings };
function render() { DRAW[S.tab](); }
function route() {
  const t = location.hash.slice(1); S.tab = DRAW[t] ? t : 'live';
  for (const m of document.querySelectorAll('main')) m.hidden = m.id !== S.tab;
  for (const a of document.querySelectorAll('#tabs a')) a.hash.slice(1) === S.tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  render(); scrollTo(0, 0);
}
addEventListener('hashchange', route);
player.onstate = () => { if (S.tab === 'live') live(); };
player.load().then(recue);
liveShell(); recompute(); route(); tick(); setInterval(tick, 200);
if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker?.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
window.__app = { S, now, player };   // for the tests
