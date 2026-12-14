#!/usr/bin/env python3
"""Reproduce BrainRun touch calibration (motor lane).

Download gestures_devices_users_games_data.zip from Zenodo 2598135
(CC0, 265 MB) first; raw data is never bundled with this package:

  python3 scripts/calibrate-touch.py --brainrun-zip ZIP

The zip holds mongodump BSON collections (devices/users/games/
gestures). This script streams them with a minimal stdlib BSON
decoder, joins gestures to users via devices, splits by user (every
third sorted user id held out - the same discipline as
calibrate-academic.py), and scores seeded sim touch draws against
fit and held-out users: KS on tap contact duration, swipe duration
and swipe peak velocity (swipe displacement sampled from the fit
split, so duration/peak are scored conditional on real displacement).
"""
import argparse, json, math, os, random, struct, subprocess, sys, zipfile
from statistics import median

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _cstring(buf, i):
    j = buf.index(b'\x00', i)
    return buf[i:j].decode('utf-8', 'replace'), j + 1


def decode_doc(buf, i=0):
    (length,) = struct.unpack_from('<i', buf, i)
    end = i + length
    i += 4
    out = {}
    while i < end - 1:
        t = buf[i]
        i += 1
        name, i = _cstring(buf, i)
        if t == 0x01:
            (v,) = struct.unpack_from('<d', buf, i); i += 8
        elif t in (0x02, 0x0D, 0x0E):
            (n,) = struct.unpack_from('<i', buf, i); i += 4
            v = buf[i:i + n - 1].decode('utf-8', 'replace'); i += n
        elif t == 0x03:
            v, i = decode_doc(buf, i)
        elif t == 0x04:
            d, i = decode_doc(buf, i)
            v = [d[k] for k in sorted(d, key=lambda k: int(k))]
        elif t == 0x05:
            (n,) = struct.unpack_from('<i', buf, i); i += 4
            sub = buf[i]; i += 1
            if sub == 0x02:
                i += 4; n -= 4
            v = buf[i:i + n]; i += n
        elif t == 0x07:
            v = buf[i:i + 12].hex(); i += 12
        elif t == 0x08:
            v = bool(buf[i]); i += 1
        elif t == 0x09:
            (v,) = struct.unpack_from('<q', buf, i); i += 8
        elif t == 0x0B:
            pat, i = _cstring(buf, i); opt, i = _cstring(buf, i); v = (pat, opt)
        elif t == 0x10:
            (v,) = struct.unpack_from('<i', buf, i); i += 4
        elif t in (0x11, 0x12):
            (v,) = struct.unpack_from('<q', buf, i); i += 8
        elif t == 0x13:
            v = buf[i:i + 16].hex(); i += 16
        elif t in (0x06, 0x0A, 0xFF, 0x7F):
            v = None
        else:
            raise ValueError(f'unknown bson type {t:#x}')
        out[name] = v
    return out, end


def stream_docs(fileobj):
    buf = b''
    while True:
        chunk = fileobj.read(1 << 20)
        if not chunk:
            break
        buf += chunk
        while len(buf) >= 4:
            (length,) = struct.unpack_from('<i', buf, 0)
            if len(buf) < length:
                break
            doc, _ = decode_doc(buf[:length], 0)
            yield doc
            buf = buf[length:]


def ks(a, b):
    a, b = sorted(a), sorted(b)
    i = j = 0
    d = 0.0
    for v in sorted(set(a + b)):
        while i < len(a) and a[i] <= v:
            i += 1
        while j < len(b) and b[j] <= v:
            j += 1
        d = max(d, abs(i / len(a) - j / len(b)))
    return round(d, 4)


def extract(zip_path):
    z = zipfile.ZipFile(zip_path)
    prefix = next(n for n in z.namelist() if n.endswith('devices.bson')).rsplit('/', 1)[0]
    device_user = {}
    with z.open(f'{prefix}/devices.bson') as f:
        for doc in stream_docs(f):
            device_user[doc['device_id']] = doc.get('user_id')
    users = sorted({u for u in device_user.values() if u})
    held = {u for i, u in enumerate(users) if i % 3 == 0}
    out = {'fit': {'tap': [], 'swipe': []}, 'heldOut': {'tap': [], 'swipe': []}}
    with z.open(f'{prefix}/gestures.bson') as f:
        for doc in stream_docs(f):
            user = device_user.get(doc.get('device_id'))
            typ = doc.get('type')
            pts = doc.get('data') or []
            dur = (doc.get('t_stop') or 0) - (doc.get('t_start') or 0)
            if not user or typ not in ('tap', 'swipe') or not pts or not (5 <= dur <= 5000):
                continue
            last = pts[-1]
            disp = math.hypot(last.get('dx', 0), last.get('dy', 0))
            peak = max(math.hypot(p.get('vx', 0), p.get('vy', 0)) for p in pts)
            split = 'heldOut' if user in held else 'fit'
            out[split][typ].append((dur, disp, peak, user))
    return out, len(users), len(held)


def sim_side(fit_displacements):
    code = """
import fs from 'node:fs';
import { Rng, generateTouchTap, generateTouchSwipe } from './src/index.js';
const disps = JSON.parse(fs.readFileSync(0, 'utf8'));
const rng = new Rng(42);
const taps = [], swipeDur = [], swipePeak = [];
for (let i = 0; i < 60000; i++) taps.push(generateTouchTap(rng.fork('t' + i)).contactMs);
for (let i = 0; i < 60000; i++) {
  const disp = disps[Math.floor(rng.next() * disps.length)];
  const s = generateTouchSwipe(rng.fork('s' + i), disp);
  swipeDur.push(s.durationMs); swipePeak.push(s.peakVelocityPxMs);
}
console.log(JSON.stringify({ taps, swipeDur, swipePeak }));
"""
    out = subprocess.run(['node', '--input-type=module', '-e', code], cwd=ROOT,
                         capture_output=True, text=True, check=True,
                         input=json.dumps(fit_displacements))
    return json.loads(out.stdout)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--brainrun-zip', required=True)
    args = ap.parse_args()
    data, n_users, n_held = extract(args.brainrun_zip)
    sim = sim_side([r[1] for r in data['fit']['swipe']])
    random.seed(7)
    result = {'users': n_users, 'heldOutUsers': n_held}
    for split in ('fit', 'heldOut'):
        tap = [r[0] for r in data[split]['tap']]
        swipe = data[split]['swipe']
        # Previous model, for the before/after: lognormal(92, 0.4)
        # clamped 35-340ms, no swipe kinematics.
        old_tap = [min(340, max(35, random.lognormvariate(math.log(92), 0.4)))
                   for _ in range(60000)]
        result[split] = {
            'taps': len(tap), 'swipes': len(swipe),
            'tapUsers': len({r[3] for r in data[split]['tap']}),
            'swipeUsers': len({r[3] for r in swipe}),
            'tapContactMedianMs': median(tap),
            'swipeDurationMedianMs': median([r[0] for r in swipe]),
            'swipeDisplacementMedianPx': round(median([r[1] for r in swipe]), 1),
            'swipePeakVelocityMedianPxMs': round(median([r[2] for r in swipe]), 3),
            'ks': {
                'tapContact': ks(random.sample(tap, min(120000, len(tap))), sim['taps']),
                'tapContactBefore': ks(random.sample(tap, min(120000, len(tap))), old_tap),
                'swipeDuration': ks(random.sample([r[0] for r in swipe], 60000), sim['swipeDur']),
                'swipePeakVelocity': ks(
                    random.sample([r[2] for r in swipe if r[2] > 0], 60000), sim['swipePeak']),
            },
        }
    result['sim'] = {
        'tapContactMedianMs': round(median(sim['taps']), 1),
        'swipeDurationMedianMs': round(median(sim['swipeDur']), 1),
        'swipePeakVelocityMedianPxMs': round(median(sim['swipePeak']), 3),
    }
    h = result['heldOut']['ks']
    result['touchScoreHeldOut'] = round(
        100 * (1 - (h['tapContact'] + h['swipeDuration'] + h['swipePeakVelocity']) / 3), 1)
    print(json.dumps(result, indent=1))


if __name__ == '__main__':
    main()
