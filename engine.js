// Eclipse geometry for one place on Earth (Besselian method). No screen code here.
const R = Math.PI / 180, HOUR = 3600e3;
const poly = (c, t) => { let v = 0; for (let i = c.length - 1; i >= 0; i--) v = v * t + c[i]; return v; };
const at = (e, t) => ({ x: poly(e.x, t), y: poly(e.y, t), d: poly(e.d, t) * R, l1: poly(e.l1, t), l2: poly(e.l2, t), mu: poly(e.mu, t) * R });
export const HORIZON = -0.6;            // Sun's altitude when half of it is below a sea horizon, degrees

export function observer({ lat, lon, alt = 0 }) {
  const u = Math.atan(0.99664719 * Math.tan(lat * R)), h = alt / 6378137;
  return { s: 0.99664719 * Math.sin(u) + h * Math.sin(lat * R), c: Math.cos(u) + h * Math.cos(lat * R), lat: lat * R, lon: lon * R };
}

// Everything about the Sun and Moon at time `ms` (UTC) as seen by observer `o`.
export function sky(e, o, ms) {
  const b = at(e, (ms - e.ms) / HOUR), H = b.mu + o.lon, sd = Math.sin(b.d), cd = Math.cos(b.d);
  const u = b.x - o.c * Math.sin(H), v = b.y - (o.s * cd - o.c * sd * Math.cos(H)), z = o.s * sd + o.c * cd * Math.cos(H);
  const L1 = b.l1 - z * e.f1, L2 = b.l2 - z * e.f2, m = Math.hypot(u, v);
  const rs = (L1 + L2) / 2, rm = (L1 - L2) / 2;          // apparent radii of Sun and Moon, same unit as m
  const alt = Math.asin(Math.sin(o.lat) * sd + Math.cos(o.lat) * cd * Math.cos(H)) / R;
  const az = (Math.atan2(-Math.sin(H) * cd, sd * Math.cos(o.lat) - cd * Math.sin(o.lat) * Math.cos(H)) / R + 360) % 360;
  const tilt = Math.atan2(Math.sin(H), Math.tan(o.lat) * cd - sd * Math.cos(H));   // north to zenith
  return { m, L1, L2, rs, rm, alt, az, mag: Math.max(0, (L1 - m) / (2 * rs)), cover: cover(rs, rm, m), angle: Math.atan2(u, v) - tilt };
}

// Share of the Sun's disc that is hidden, 0 to 1.
export function cover(rs, rm, m) {
  if (m >= rs + rm) return 0;
  if (m <= Math.abs(rm - rs)) return rm >= rs ? 1 : (rm / rs) ** 2;
  const a = Math.acos((m * m + rs * rs - rm * rm) / (2 * m * rs)), b = Math.acos((m * m + rm * rm - rs * rs) / (2 * m * rm));
  return (rs * rs * (a - Math.sin(2 * a) / 2) + rm * rm * (b - Math.sin(2 * b) / 2)) / (Math.PI * rs * rs);
}

const root = (f, a, b) => { const s = f(a) > 0; for (let i = 0; i < 40; i++) { const c = (a + b) / 2; (f(c) > 0) === s ? a = c : b = c; } return (a + b) / 2; };

// Contact times at a place. kind: 'total' | 'annular' | 'partial' | 'none' as it can really be seen there.
// c1..c4 are UTC milliseconds. up.* tells whether the Sun is above the horizon at that moment.
export function local(e, place) {
  const o = observer(place), S = (t) => sky(e, o, t), step = 60e3, from = e.ms - 3.5 * HOUR, to = e.ms + 3.5 * HOUR;
  let best = from, bm = 9;
  for (let t = from; t <= to; t += step) { const q = S(t); if (q.m - q.L1 < bm) { bm = q.m - q.L1; best = t; } }
  let a = best - step, b = best + step;
  for (let i = 0; i < 60; i++) { const p = a + (b - a) / 3, q = b - (b - a) / 3; S(p).m < S(q).m ? b = q : a = p; }
  const max = (a + b) / 2, M = S(max), out = { e, place, o, max, kind: 'none' };
  if (M.m >= M.L1) return out;
  const P = (t) => S(t).m - S(t).L1, U = (t) => S(t).m - Math.abs(S(t).L2);
  let p = max, q = max;
  while (P(p) < 0) p -= step;
  while (P(q) < 0) q += step;
  out.c1 = root(P, p, p + step); out.c4 = root(P, q - step, q);
  let deep = null;
  if (U(max) < 0) {
    p = max; q = max;
    while (U(p) < 0) p -= step;
    while (U(q) < 0) q += step;
    out.c2 = root(U, p, p + step); out.c3 = root(U, q - step, q);
    deep = M.L2 < 0 ? 'total' : 'annular';
  }
  // Sunrise and sunset during the eclipse
  const A = (t) => S(t).alt - HORIZON, rises = [], sets = [];
  for (let t = out.c1; t < out.c4; t += step) {
    const n = Math.min(t + step, out.c4);
    if (A(t) < 0 && A(n) >= 0) rises.push(root(A, t, n));
    if (A(t) >= 0 && A(n) < 0) sets.push(root(A, t, n));
  }
  out.rise = rises[0]; out.set = sets[0];
  out.up = {}; for (const k of ['c1', 'c2', 'max', 'c3', 'c4']) if (out[k]) out.up[k] = A(out[k]) >= 0;
  let seen = null;                                       // the deepest moment with the Sun up
  for (let t = out.c1; t <= out.c4; t += step) if (A(t) >= 0) { const g = S(t).mag; if (!seen || g > seen.mag) seen = { t, mag: g }; }
  if (out.up.max) seen = { t: max, mag: M.mag };
  if (!seen) return { ...out, kind: 'none', below: true };
  if (!out.up.max) for (const t of [out.rise, out.set]) if (t && S(t).mag > seen.mag) seen = { t, mag: S(t).mag };
  const inUmbra = deep && [out.c2, out.c3, max].some((t) => A(t) >= 0);
  out.kind = inUmbra ? deep : 'partial'; out.deep = deep;
  if (!inUmbra) { delete out.c2; delete out.c3; }
  out.best = seen.t; out.cover = S(seen.t).cover; out.mag = S(seen.t).mag;
  if (inUmbra) out.length = out.c3 - out.c2;
  return out;
}

// When the Sun is first (last) covered by `f` of its area.
export function coverTime(L, f, after) {
  const g = (t) => sky(L.e, L.o, t).cover - f;
  if (g(L.max) <= 0) return null;
  return after ? root(g, L.max, L.c4) : root(g, L.c1, L.max);
}

// Central line and edges of totality or annularity on the map, as [lat, lon] lists.
export function track(e, stepMin = 2) {
  const E1 = 0.99664719, mid = [], north = [], south = [];
  const ground = (b, x, y) => {
    const w = 1 / Math.sqrt(1 - 0.00669438 * Math.cos(b.d) ** 2), y1 = w * y, b1 = w * Math.sin(b.d), b2 = E1 * w * Math.cos(b.d), B2 = 1 - x * x - y1 * y1;
    if (B2 < 0) return null;
    const B = Math.sqrt(B2), phi = Math.asin(B * b1 + y1 * b2), H = Math.atan2(x, B * b2 - y1 * b1);
    let lon = ((H - b.mu) / R) % 360; if (lon > 180) lon -= 360; if (lon < -180) lon += 360;
    const lat = Math.atan(1.00336409 * Math.tan(phi)) / R;
    const o = observer({ lat, lon }), HH = b.mu + o.lon;
    return { lat, lon, z: o.s * Math.sin(b.d) + o.c * Math.cos(b.d) * Math.cos(HH) };
  };
  for (let t = -3.5; t <= 3.5; t += stepMin / 60) {
    const b = at(e, t), b2 = at(e, t + 0.001), c = ground(b, b.x, b.y);
    if (c) mid.push([c.lat, c.lon, c.z, e.ms + t * HOUR]);
    for (const [side, list] of [[1, north], [-1, south]]) {
      let g = c || { z: 0 }, ok = true;
      for (let i = 0; i < 8; i++) {
        const z = g.z, dmu = (b2.mu - b.mu) / 0.001, L = Math.abs(b.l2 - z * e.f2);
        const px = g.px ?? b.x, py = g.py ?? b.y;
        const vx = (b2.x - b.x) / 0.001 - dmu * (z * Math.cos(b.d) - py * Math.sin(b.d)), vy = (b2.y - b.y) / 0.001 - dmu * px * Math.sin(b.d), n = Math.hypot(vx, vy);
        const x = b.x - side * L * vy / n, y = b.y + side * L * vx / n, q = ground(b, x, y);
        if (!q) { ok = false; break; }
        g = { ...q, px: x, py: y };
      }
      if (ok) list.push([g.lat, g.lon]);
    }
  }
  return { mid, north, south };
}

export const km = (a, b) => {
  const s = Math.sin((b.lat - a.lat) * R / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin((b.lon - a.lon) * R / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
};
export const bearing = (a, b) => (Math.atan2(Math.sin((b.lon - a.lon) * R) * Math.cos(b.lat * R), Math.cos(a.lat * R) * Math.sin(b.lat * R) - Math.sin(a.lat * R) * Math.cos(b.lat * R) * Math.cos((b.lon - a.lon) * R)) / R + 360) % 360;
