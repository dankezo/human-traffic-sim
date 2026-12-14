#!/usr/bin/env python3
"""Reproduce motor/typing academic calibration (v0.3).

Download the datasets from their official sources first (terms in
docs/DATA-SOURCES.md; raw data is never bundled with this package):

  Aalto 136M keystrokes: https://userinterfaces.aalto.fi/136Mkeystrokes/
    (research and non-commercial use with attribution; a subset of
    participant files is enough - pass the directory holding
    *_keystrokes.txt files)
  SapiMouse: http://www.ms.sapientia.ro/~manyi/sapimouse/sapimouse.html
    (pass sapimouse.zip)
  AdSERP mouse movements (CC BY 4.0, Zenodo 15236546,
    mouse-movement-data.zip; pass that zip). Same CSV format
    (timestamp,xpos,ypos,event,xpath, one file per participant-trial)
    is the self-measurement export format: a consenting panel on your
    own site/twin exporting mousemove/mousedown/mouseup in this shape
    scores through the identical segment extractor.

Usage:
  python3 scripts/calibrate-academic.py --aalto-dir DIR \
      --sapimouse-zip ZIP --adserp-zip ZIP

Splits are by typist/user, never by event: every third participant in
sorted order is held out. Sim side is generated fresh via node from
src/index.js. Output is JSON with held-out medians and KS distances.
Stdlib only.
"""
import argparse, csv, glob, io, json, math, os, re, subprocess, sys, zipfile
from statistics import median

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def ks(a, b):
    a, b = sorted(a), sorted(b)
    i = j = 0
    d = 0.0
    vals = sorted(set(a + b))
    for v in vals:
        while i < len(a) and a[i] <= v:
            i += 1
        while j < len(b) and b[j] <= v:
            j += 1
        d = max(d, abs(i / len(a) - j / len(b)))
    return round(d, 4)


def aalto_parts(directory):
    parts = []
    for fn in sorted(glob.glob(os.path.join(directory, '*_keystrokes.txt'))):
        rows = list(csv.DictReader(open(fn, encoding='utf-8', errors='replace'), delimiter='\t'))
        ikis, holds, bs, total = [], [], 0, 0
        prev, prev_sec = None, None
        for r in rows:
            try:
                press, rel = int(r['PRESS_TIME']), int(r['RELEASE_TIME'])
            except (ValueError, KeyError):
                continue
            total += 1
            if r['LETTER'].upper() in ('BACKSPACE', 'BKSP'):
                bs += 1
            if 10 <= rel - press <= 600:
                holds.append(rel - press)
            if prev is not None and r['TEST_SECTION_ID'] == prev_sec and 20 <= press - prev <= 3000:
                ikis.append(press - prev)
            prev, prev_sec = press, r['TEST_SECTION_ID']
        if len(ikis) > 100:
            parts.append({'ikis': ikis, 'holds': holds, 'bs': bs, 'total': total})
    return parts


def seg_features(pts, hold_ms):
    pts = [p for i, p in enumerate(pts) if i == 0 or p[0] > pts[i - 1][0]]
    if len(pts) < 6:
        return None
    mt = pts[-1][0] - pts[0][0]
    dist = math.hypot(pts[-1][1] - pts[0][1], pts[-1][2] - pts[0][2])
    if not (120 <= mt <= 2500 and dist >= 80):
        return None
    speeds, times = [], []
    path = 0.0
    for (t0, x0, y0), (t1, x1, y1) in zip(pts, pts[1:]):
        step = math.hypot(x1 - x0, y1 - y0)
        path += step
        speeds.append(step / max(1, t1 - t0) * 1000)
        times.append((t0 + t1) / 2)
    sm = [sum(speeds[max(0, i - 1):i + 2]) / len(speeds[max(0, i - 1):i + 2]) for i in range(len(speeds))]
    peak_i = max(range(len(sm)), key=lambda i: sm[i])
    ux, uy = (pts[-1][1] - pts[0][1]) / dist, (pts[-1][2] - pts[0][2]) / dist
    proj = [((x - pts[0][1]) * ux + (y - pts[0][2]) * uy) / dist for _, x, y in pts]
    peaks = []
    for i in range(1, len(sm) - 1):
        if sm[i] >= sm[i - 1] and sm[i] >= sm[i + 1] and sm[i] > 0.2 * sm[peak_i]:
            if not peaks or times[i] - times[peaks[-1]] >= 60:
                peaks.append(i)
    return {
        'mtMs': mt, 'distancePx': dist,
        'tPeakRatio': (times[peak_i] - pts[0][0]) / mt,
        'pathRatio': path / dist, 'submovements': max(1, len(peaks)),
        'overshoot': 1.0 if len(proj) > 2 and max(proj[:-1]) > 1.02 else 0.0,
        'holdMs': hold_ms,
    }


def sapi_segments(zip_path):
    z = zipfile.ZipFile(zip_path)
    out = []
    for name in z.namelist():
        if not (name.endswith('.csv') and '/user' in name):
            continue
        user = name.split('/')[1]
        rows = []
        reader = csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8', errors='replace'))
        for row in reader:
            try:
                rows.append((float(row['client timestamp']), row['button'], row['state'],
                             float(row['x']), float(row['y'])))
            except (ValueError, KeyError):
                pass
        rows.sort(key=lambda a: a[0])
        seg, pending = [], None
        for t, btn, state, x, y in rows:
            if state == 'Move':
                if seg and t - seg[-1][0] > 400:
                    seg = []
                seg.append((t, x, y))
            elif state == 'Pressed' and btn == 'Left':
                seg.append((t, x, y))
                pending = (list(seg), t)
                seg = []
            elif state == 'Released' and btn == 'Left':
                if pending:
                    pts, pt = pending
                    pending = None
                    f = seg_features(pts, t - pt)
                    if f:
                        f['user'] = user
                        out.append(f)
                seg = [(t, x, y)]
            elif state == 'Drag':
                seg = []
    return out

def adserp_segments(zip_path):
    """Click-terminated segments from AdSERP-format CSVs (also the
    self-measurement export format). Participant id from pNNN- prefix;
    scroll/wheel/blur reset the segment (viewport coordinates move)."""
    z = zipfile.ZipFile(zip_path)
    out = []
    for name in z.namelist():
        if not name.endswith('.csv'):
            continue
        m = re.search(r'p(\d+)-', name)
        if not m:
            continue
        user = int(m.group(1))
        rows = csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8', errors='replace'))
        seg, pending = [], None
        for r in rows:
            try:
                t, x, y = float(r['timestamp']), float(r['xpos']), float(r['ypos'])
            except (ValueError, KeyError):
                continue
            ev = r['event']
            if ev in ('mousemove', 'mouseover'):
                if seg and t - seg[-1][0] > 400:
                    seg = []
                seg.append((t, x, y))
            elif ev == 'mousedown':
                seg.append((t, x, y))
                pending = (list(seg), t)
                seg = []
            elif ev == 'mouseup':
                if pending:
                    pts, pt = pending
                    pending = None
                    f = seg_features(pts, t - pt)
                    if f:
                        f['user'] = user
                        out.append(f)
                seg = [(t, x, y)]
            elif ev in ('wheel', 'scroll', 'blur'):
                seg = []
    return out


def motor_report(segs, sim_mouse):
    """Fit/held-out split by user (every third user held out), sim
    distance-matched to the fit split. Score = 100 x (1 - mean KS)
    over logMt, tPeak, logPathRatio, submovements, logHold."""
    unum = lambda u: int(re.search(r'\d+', str(u)).group())
    fit = [s for s in segs if unum(s['user']) % 3 != 0]
    held = [s for s in segs if unum(s['user']) % 3 == 0]
    sim_segs = []
    for m in sim_mouse:
        f = seg_features([(p['t'], p['x'], p['y']) for p in m['points']], m['holdMs'])
        if f:
            sim_segs.append(f)
    def block(real):
        k = {
            'logMt': ks([math.log(s['mtMs']) for s in real], [math.log(s['mtMs']) for s in sim_segs]),
            'tPeak': ks([s['tPeakRatio'] for s in real], [s['tPeakRatio'] for s in sim_segs]),
            'logPathRatio': ks([math.log(s['pathRatio']) for s in real], [math.log(s['pathRatio']) for s in sim_segs]),
            'submovements': ks([s['submovements'] for s in real], [s['submovements'] for s in sim_segs]),
            'logHold': ks([math.log(max(1, s['holdMs'])) for s in real],
                          [math.log(max(1, s['holdMs'])) for s in sim_segs]),
        }
        return {
            'users': len({s['user'] for s in real}), 'segments': len(real),
            'mtMedianMs': median([s['mtMs'] for s in real]),
            'tPeakMedian': round(median([s['tPeakRatio'] for s in real]), 3),
            'pathRatioMedian': round(median([s['pathRatio'] for s in real]), 3),
            'submovementsMean': round(sum(s['submovements'] for s in real) / len(real), 2),
            'overshootShare': round(sum(s['overshoot'] for s in real) / len(real), 3),
            'holdMedianMs': median([s['holdMs'] for s in real]),
            'ks': k, 'score': round(100 * (1 - sum(k.values()) / len(k)), 1),
        }
    return {'fit': block(fit), 'heldOut': block(held),
            'simSegments': len(sim_segs),
            'simMtMedianMs': round(median([s['mtMs'] for s in sim_segs]), 1),
            'simTPeakMedian': round(median([s['tPeakRatio'] for s in sim_segs]), 3)}


def sim_side(mouse_distances=None):
    code = """
import fs from 'node:fs';
import { Rng, samplePersona, generateTyping, generateMouseMove } from './src/index.js';
const rng = new Rng(42);
const texts = ['Was wondering if you and Natalie connected?','The quick brown fox jumps over the lazy dog',
 'Please send the report before Friday morning','Running shoes are on sale this weekend only',
 'How to learn piano as an adult beginner','The hotel is near the central station square',
 'Cheap flights to Lisbon in early September','Wireless earbuds with good battery life review',
 'Coffee beans from a small farm in Vietnam','The meeting moved to three in the afternoon'];
const typing = [];
for (let i = 0; i < 600; i++) {
  const p = samplePersona(rng.fork('p' + i), 'global');
  const ikis = [], holds = []; let bs = 0, total = 0;
  for (let s = 0; s < 10; s++) {
    const t = generateTyping(rng.fork(`t${i}-${s}`), p.digital, texts[s], 'full');
    bs += t.backspaces; total += t.keystrokes;
    for (const e of t.events) { ikis.push(e.ikiMs); holds.push(e.dwellMs); }
  }
  typing.push({ ikis, holds, bs, total });
}
const widths = [28, 36, 44, 56, 72, 96, 128, 180];
const dists = JSON.parse(fs.readFileSync(0, 'utf8') || 'null');
const mouse = [];
for (let i = 0; i < 12000; i++) {
  const p = samplePersona(rng.fork('mp' + i), 'global');
  const d = dists ? dists[Math.floor(rng.next() * dists.length)]
    : 80 + 1100 * Math.pow(rng.next(), 1.6);
  const ang = rng.range(0, Math.PI * 2);
  const mv = generateMouseMove(rng.fork('m' + i), p.digital,
    { x: 600, y: 400 }, { x: 600 + d * Math.cos(ang), y: 400 + d * Math.sin(ang) },
    widths[i % widths.length], 'full');
  mouse.push({ points: mv.points, holdMs: mv.clickHoldMs });
}
console.log(JSON.stringify({ typing, mouse }));
"""
    out = subprocess.run(['node', '--input-type=module', '-e', code],
                         cwd=ROOT, capture_output=True, text=True, check=True,
                         input=json.dumps(mouse_distances))
    return json.loads(out.stdout)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--aalto-dir')
    ap.add_argument('--sapimouse-zip')
    ap.add_argument('--adserp-zip')
    args = ap.parse_args()
    if not args.aalto_dir and not args.sapimouse_zip and not args.adserp_zip:
        ap.error('pass --aalto-dir, --sapimouse-zip and/or --adserp-zip (see header)')
    sim = sim_side() if args.aalto_dir else None
    result = {}
    if args.aalto_dir:
        parts = aalto_parts(args.aalto_dir)
        held = [p for i, p in enumerate(parts) if i % 3 == 0]
        real_iki = [i for p in held for i in p['ikis']]
        sim_iki = [i for p in sim['typing'] for i in p['ikis']]
        real_hold = [h for p in held for h in p['holds']]
        sim_hold = [h for p in sim['typing'] for h in p['holds']]
        result['typing'] = {
            'heldOutTypists': len(held),
            'realIkiMedianMs': median(real_iki), 'simIkiMedianMs': round(median(sim_iki), 1),
            'realBackspaceShare': round(sum(p['bs'] for p in held) / sum(p['total'] for p in held), 4),
            'simBackspaceShare': round(sum(p['bs'] for p in sim['typing']) / sum(p['total'] for p in sim['typing']), 4),
            'ksLogIki': ks([math.log(v) for v in real_iki], [math.log(v) for v in sim_iki]),
            'ksLogHold': ks([math.log(v) for v in real_hold], [math.log(v) for v in sim_hold]),
        }
    for key, path, extractor in [('motorSapiMouse', args.sapimouse_zip, sapi_segments),
                                 ('motorAdSerp', args.adserp_zip, adserp_segments)]:
        if not path:
            continue
        segs = extractor(path)
        unum = lambda u: int(re.search(r'\d+', str(u)).group())
        fit_dists = [s['distancePx'] for s in segs if unum(s['user']) % 3 != 0]
        result[key] = motor_report(segs, sim_side(fit_dists)['mouse'])
    print(json.dumps(result, indent=1))


if __name__ == '__main__':
    main()
