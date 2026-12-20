"""Builds data/eclipses.js: Besselian elements for every solar eclipse 2026-2045.

Sun and Moon: JPL DE421 (pip package de421). Rotation: skyfield's IAU 2000A/2006.
Needs: pip install numpy skyfield de421. The app itself does not need this script.
"""
import json, sys
import numpy as np
import de421
from jplephem.ephem import Ephemeris
from skyfield.api import load

eph = Ephemeris(de421); ts = load.timescale(builtin=True)
C = 299792.458 * 86400; AU = 149597870.7; RE = 6378.137; D2R = np.pi / 180
KP, KU = 0.272488, 0.272281                       # Moon radii, as in NASA's canon
RS = np.sin(959.63 / 3600 * D2R) * AU / RE
EMR = eph.EMRAT

def bary(name, jd):
    p, v = eph.position_and_velocity(name, jd); return p.reshape(3), v.reshape(3)

def earth(jd):
    b, vb = bary('earthmoon', jd); m, vm = bary('moon', jd)
    return b - m / (1 + EMR), vb - vm / (1 + EMR)

def moon_b(jd): return earth(jd)[0] + bary('moon', jd)[0]
def sun_b(jd): return bary('sun', jd)[0]

def apparent(body, jd):
    e, ve = earth(jd); lt = 0
    for _ in range(4):
        r = body(jd - lt) - e; lt = np.linalg.norm(r) / C
    d = np.linalg.norm(r); u = r / d + ve / C
    return u / np.linalg.norm(u) * d

def delta_t(year):                                # TT-UT1, flat since 2020; slow growth assumed
    return 69.15 + 0.25 * max(0, year - 2027)

def elements(jd_tt, dt):
    t = ts.tt_jd(jd_tt); M = t.M
    S = M @ apparent(sun_b, jd_tt) / RE; m = M @ apparent(moon_b, jd_tt) / RE
    G = S - m; g = np.linalg.norm(G); a = np.arctan2(G[1], G[0]); d = np.arcsin(G[2] / g)
    ca, sa, cd, sd = np.cos(a), np.sin(a), np.cos(d), np.sin(d)
    x = -m[0]*sa + m[1]*ca
    y = -m[0]*sd*ca - m[1]*sd*sa + m[2]*cd
    z = m[0]*cd*ca + m[1]*cd*sa + m[2]*sd
    f1 = np.arcsin((RS + KP) / g); f2 = np.arcsin((RS - KU) / g)
    l1 = z*np.tan(f1) + KP/np.cos(f1); l2 = z*np.tan(f2) - KU/np.cos(f2)
    ut = jd_tt - dt / 86400
    du = ut - 2451545.0; T = (jd_tt - 2451545.0) / 36525
    era = 360 * ((0.7790572732640 + 0.00273781191135448 * du + ut % 1) % 1)
    gmst = era + (0.014506 + 4612.156534*T + 1.3915817*T*T) / 3600
    dpsi, _ = t._nutation_angles_radians; eps = t._mean_obliquity_radians
    mu = gmst + np.degrees(dpsi * np.cos(eps)) - np.degrees(a)
    return x, y, np.degrees(d), l1, l2, mu % 360, np.tan(f1), np.tan(f2)

def fit(t0, dt, offset):                          # polynomials in hours from t0
    h = np.linspace(-3.5, 3.5, 29)
    E = np.array([elements(t0 + (k*3600 + offset) / 86400, dt) for k in h])
    E[:, 5] = np.degrees(np.unwrap(np.radians(E[:, 5])))
    c = [np.polynomial.polynomial.polyfit(h, E[:, i], 4 if i < 2 else 2) for i in range(6)]
    return c, E[14, 6], E[14, 7], h, E

def newmoons(y0, y1):
    jd = 2461041.5 + (y0 - 2026) * 365.25 - 5; prev = None
    while jd < 2461041.5 + (y1 + 1 - 2026) * 365.25:
        def dl(j):
            s, m = apparent(sun_b, j), apparent(moon_b, j)
            return (np.arctan2(m[1], m[0]) - np.arctan2(s[1], s[0]) + np.pi) % (2*np.pi) - np.pi
        v = dl(jd)
        if prev is not None and prev < 0 <= v and v - prev < 2:
            lo, hi = jd - 1, jd
            for _ in range(30):
                mid = (lo + hi) / 2
                if dl(mid) < 0: lo = mid
                else: hi = mid
            yield lo
        prev = v; jd += 1

if __name__ == '__main__':
    # check against NASA's printed elements for 2026 Aug 12, t0 = 18:00 TDT
    e = elements(2461265.25, 71.4)
    print('mine', [round(v, 7) for v in e]); print('NASA  0.4755140 0.7711830 14.79667 0.5379550 -0.0081420 88.747787 0.0046141 0.0045911')
    out = []
    for nm in newmoons(2026, 2045):
        # refine to the closest approach of the shadow axis
        ks = np.arange(-150, 151, 5) / 1440
        g = [np.hypot(*elements(nm + k, 70)[:2]) for k in ks]; j = int(np.argmin(g))
        if g[j] > 1.58: continue
        t0utc = round((nm + ks[j] - 69.184 / 86400) * 24) / 24
        y, mo, d, h, mi, s = ts.tt_jd(t0utc + 1e-6).tt_calendar()
        dt = delta_t(y)
        c, tf1, tf2, hh, E = fit(t0utc, dt, 69.184)   # t counted in UTC; UTC = TT - 69.184 s
        err = max(np.abs(np.polynomial.polynomial.polyval(hh, c[i]) - E[:, i]).max() for i in (0, 1, 3, 4))
        assert err < 3e-6, err
        out.append(dict(id=f'{y}-{mo:02d}-{d:02d}', t0=f'{y}-{mo:02d}-{d:02d}T{h:02d}:00:00Z', g=float(min(g)),
            x=[round(v, 8) for v in c[0]], y=[round(v, 8) for v in c[1]], d=[round(v, 7) for v in c[2]],
            l1=[round(v, 8) for v in c[3]], l2=[round(v, 8) for v in c[4]], mu=[round(v, 7) for v in c[5]],
            f1=round(tf1, 8), f2=round(tf2, 8)))
    json.dump(out, open(sys.argv[1], 'w'))
    for o in out: print(o['id'], o['t0'], round(o['g'], 4))
