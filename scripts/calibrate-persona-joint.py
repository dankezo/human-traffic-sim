#!/usr/bin/env python3
"""Persona population + joint consistency calibration (persona/joint lane).

Sources, all license-clean for derived aggregates with attribution:
- UN DESA World Population Prospects 2024, population by single age and
  sex, medium variant, year 2024 (CC BY 3.0 IGO). Input file:
  WPP2024_PopulationBySingleAgeSex_Medium_2024-2100.csv.gz
- Eurostat isoc_ci_ifp_iu 2024, EU27 internet use last 3 months by age
  band and by education (published aggregates, CC BY 4.0 reuse policy).
- World Bank WDI IT.NET.USER.ZS (+ .FE/.MA) 2024 penetration levels
  (CC BY 4.0; underlying ITU). Levels only, no age shape.
- NVIDIA Nemotron-Personas full-population statistics via the HF
  datasets-server statistics endpoint (CC BY 4.0 per variant card;
  synthetic census-grounded). Used as held-out source agreement for the
  WPP base (VN/SG/FR/DE/BE/UK) and for education marginals. SEA has
  only Singapore + Vietnam variants; no ID/TH/PH/MY variant exists.
- OPeRA filtered (NEU-HAI/OPeRA, CC BY 4.0, arXiv:2506.05606): real
  Amazon shopping sessions with persona surveys. The dataset train/test
  split overlaps users (12 of 15 test users also in train), so joint
  stats use our own user-disjoint split of the pooled filtered sessions
  (sha256(user_id) order, every 3rd user held out).
- Pew Research 2023 US internet use by age and SingStat 2024 Singapore
  internet use by age: published aggregates, validation only, never
  fitted (shape-transfer check for the gradient model).

Model: internet-user age distribution = WPP 16-85 population reweighted
by an age-specific use rate. The rate shape is Eurostat EU 2024; other
regions scale EU non-use by k = (100 - penetration_region) /
(100 - penetration_EU_adult), penetration from World Bank 2024 (SEA is
population-weighted over 11 countries; Myanmar/Timor-Leste missing in
WDI 2024, imputed at 75, 8.0% of SEA population). This is a transfer
model, not a measurement: Pew (US) and SingStat (SG) errors are printed
in the output so the transfer error stays visible.

Usage:
  python3 scripts/calibrate-persona-joint.py \
    --wpp /path/WPP2024_PopulationBySingleAgeSex_Medium_2024-2100.csv.gz \
    --nemotron-dir /path/with/nemo-<Country>-stats.json \
    --opera-dir /path/with/OPeRA_filtered_*.parquet
Writes data/persona-joint-targets.json. Raw data is never bundled.
OPeRA reading needs pyarrow (pip install pyarrow in a venv).
"""

import argparse
import collections
import csv
import gzip
import hashlib
import json
import math
import os
import statistics as st
from datetime import datetime

BANDS = [(16, 24), (25, 34), (35, 44), (45, 54), (55, 64), (65, 85)]
SEA = ['IDN', 'THA', 'VNM', 'PHL', 'MYS', 'SGP', 'MMR', 'KHM', 'LAO', 'BRN', 'TLS']
EU27 = ['AUT', 'BEL', 'BGR', 'HRV', 'CYP', 'CZE', 'DNK', 'EST', 'FIN', 'FRA',
        'DEU', 'GRC', 'HUN', 'IRL', 'ITA', 'LVA', 'LTU', 'LUX', 'MLT', 'NLD',
        'POL', 'PRT', 'ROU', 'SVK', 'SVN', 'ESP', 'SWE']
# Eurostat isoc_ci_ifp_iu, EU27_2020, 2024, I_IU3, PC_IND (API 2026-12-14).
EU_RATES = [98.56, 97.72, 97.58, 95.67, 91.03, None]  # 65-85 derived below
EU_RATE_65_74 = 76.28
EU_RATE_75_85_PRIOR = 48.0  # no Eurostat I_IU3 75+ band; labeled prior
EU_EDU_RATES = {'low': 86.94, 'mid': 95.65, 'high': 99.07}  # Y25_64 LO/ME/HI
# World Bank WDI 2024 IT.NET.USER.ZS (API 2026-12-14).
WB_PEN = {'VNM': 84.15, 'USA': 94.69, 'SGP': 94.38, 'IDN': 72.78, 'THA': 90.87,
          'PHL': 67.26, 'MYS': 98.02, 'KHM': 68.48, 'LAO': 65.59, 'BRN': 96.3,
          'WLD': 71.2}
WB_PEN_IMPUTED = 75.0  # MMR, TLS missing in WDI 2024
# Female/male internet-use ratio 2024 (WB .FE/.MA; EU Eurostat F/M Y16_74).
SEX_USE_RATIO = {'vn': 82.23 / 86.08, 'us': 0.995, 'eu': 92.61 / 93.05,
                 'sea': 0.96, 'global': 68.2 / 74.2, 'sg': 93.81 / 94.96}
# Validation only, never fitted.
PEW_US_RATES = [97, 97.5, 98, 97, 96, 88]  # Pew 2023 mapped to BANDS
SINGSTAT_SG = {'18-39': 97.84, '40-59': 95.95, '60+': 77.28, '18+': 91.06}
OLD_BANDS = {'vn': [.24, .30, .22, .13, .07, .04],
             'global': [.22, .28, .21, .14, .09, .06],
             'us': [.18, .24, .22, .16, .11, .09],
             'eu': [.13, .20, .22, .18, .14, .13],
             'sea': [.26, .30, .21, .12, .07, .04]}


def r4(x):
    return round(float(x), 4)


def load_wpp(path):
    want = {'VNM': 'vn', 'USA': 'us', 'SGP': 'sg', 'FRA': 'fr', 'DEU': 'de',
            'BEL': 'be', 'GBR': 'uk'}
    groups = {k: collections.defaultdict(lambda: [0.0, 0.0])
              for k in ['vn', 'us', 'sg', 'fr', 'de', 'be', 'uk', 'sea', 'eu', 'global']}
    sea_pop = collections.Counter()
    with gzip.open(path, 'rt', encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            if row['Time'] != '2024':
                continue
            iso, age = row['ISO3_code'], int(row['AgeGrpStart'])
            m, fe = float(row['PopMale']), float(row['PopFemale'])
            targets = []
            if iso in want:
                targets.append(want[iso])
            if iso in SEA:
                targets.append('sea')
                sea_pop[iso] += m + fe
            if iso in EU27:
                targets.append('eu')
            if row['Location'] == 'World':
                targets.append('global')
            for t in targets:
                groups[t][age][0] += m
                groups[t][age][1] += fe
    return groups, sea_pop


def band_pop(g, lo, hi):
    m = sum(v[0] for a, v in g.items() if lo <= a <= hi)
    fe = sum(v[1] for a, v in g.items() if lo <= a <= hi)
    return m, fe


def dist(g, rates=None, sex_ratio=1.0):
    """Age-band shares, mean age, female share for ages 16-85.
    rates: per-band internet-use rate; None = general population."""
    weights, fweights, age_sum = [], [], 0.0
    for i, (lo, hi) in enumerate(BANDS):
        r = 1.0 if rates is None else rates[i] / 100.0
        bw = fw = 0.0
        for a in range(lo, hi + 1):
            m, fe = g.get(a, [0.0, 0.0])
            w = (m + fe * sex_ratio) * r
            bw += w
            fw += fe * sex_ratio * r
            age_sum += a * w
        weights.append(bw)
        fweights.append(fw)
    tot = sum(weights)
    return {'bands': [r4(w / tot) for w in weights],
            'ageMean': r4(age_sum / tot),
            'femaleShare': r4(sum(fweights) / tot)}


def nemotron_stats(nemo_dir, country):
    with open(os.path.join(nemo_dir, f'nemo-{country}-stats.json')) as f:
        d = json.load(f)
    cols = {c['column_name']: c['column_statistics'] for c in d['statistics']}
    return d['num_examples'], cols


def edu_target(nemo_dir):
    """Education marginals from Nemotron full-population statistics,
    reweighted by Eurostat education-specific internet use."""
    def freq(country, col='education_level'):
        n, cols = nemotron_stats(nemo_dir, country)
        return n, cols[col].get('frequencies', {})
    out = {}
    n, f = freq('Vietnam')
    out['vn'] = {'tertiary': (f.get('Đại học', 0) + f.get('Sau đại học', 0)) / n,
                 'vocational': f.get('Trung cấp / Cao đẳng', 0) / n, 'n': n}
    n, f = freq('USA')
    out['us'] = {'tertiary': (f.get('bachelors', 0) + f.get('graduate', 0)) / n,
                 'vocational': (f.get('associates', 0) + f.get('some_college', 0)) / n,
                 'n': n, 'caveat': 'Nemotron USA includes minors; adult tertiary is higher'}
    nfr, ffr = freq('France')
    nde, fde = freq('Germany')
    fr_t = (ffr.get('Bac+3 ou Bac+4', 0) + ffr.get('Bac+5 ou plus', 0)) / nfr
    fr_v = (ffr.get('CAP ou BEP', 0) + ffr.get('Bac+2', 0)) / nfr
    de_t = fde.get('Bachelor, Master, Diplom, Promotion', 0) / nde
    de_v = (fde.get('Lehre, Berufsausbildung im dualen System', 0)
            + fde.get('Fachschulabschluss', 0)) / nde
    out['eu'] = {'tertiary': (fr_t + de_t) / 2, 'vocational': (fr_v + de_v) / 2,
                 'n': nfr + nde}
    n, f = freq('Singapore')
    out['sg'] = {'tertiary': f.get('University', 0) / n,
                 'vocational': (f.get('Polytechnic', 0) + f.get('Other Diploma', 0)
                                + f.get('Post Secondary (Non-Tertiary)', 0)) / n, 'n': n}
    for k, v in out.items():
        rest = 1 - v['tertiary'] - v['vocational']
        denom = (v['tertiary'] * EU_EDU_RATES['high'] + v['vocational'] * EU_EDU_RATES['mid']
                 + rest * EU_EDU_RATES['low'])
        v['internetTertiary'] = r4(v['tertiary'] * EU_EDU_RATES['high'] / denom)
        v['internetVocational'] = r4(v['vocational'] * EU_EDU_RATES['mid'] / denom)
        v['tertiary'] = r4(v['tertiary'])
        v['vocational'] = r4(v['vocational'])
    # SEA/global: no Nemotron variant for most SEA countries; labeled
    # priors anchored on the VN (low) to SG (high) range / preset mean.
    out['sea'] = {'internetTertiary': 0.20, 'internetVocational': 0.20,
                  'caveat': 'prior anchored VN 0.186/SG tertiary range; no ID/TH/PH/MY Nemotron variant'}
    out['global'] = {'internetTertiary': 0.23, 'internetVocational': 0.26,
                     'caveat': 'prior: mean of vn/us/eu/sea internet targets'}
    return out


def corr(xs, ys):
    pairs = [(x, y) for x, y in zip(xs, ys) if x is not None and y is not None]
    if len(pairs) < 5:
        return None
    xs = [p[0] for p in pairs]
    ys = [p[1] for p in pairs]
    mx, my = st.mean(xs), st.mean(ys)
    den = math.sqrt(sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys))
    return r4(sum((x - mx) * (y - my) for x, y in pairs) / den) if den else None


def opera_joint(opera_dir):
    import pyarrow.parquet as pq  # local import: only joint part needs it
    base = opera_dir.rstrip('/') + '/'
    rows_all = []
    users = {}
    for split, files in [('train', ['OPeRA_filtered_action_train-00000-of-00002.parquet',
                                    'OPeRA_filtered_action_train-00001-of-00002.parquet']),
                         ('test', ['OPeRA_filtered_action_test-00000-of-00001.parquet'])]:
        sess_t = pq.read_table(base + f'OPeRA_filtered_session_{split}_{split}.parquet')
        sess = dict(zip(sess_t['session_id'].to_pylist(), sess_t['user_id'].to_pylist()))
        user_t = pq.read_table(base + f'OPeRA_filtered_user_{split}_{split}.parquet')
        for uid, survey in zip(user_t['user_id'].to_pylist(), user_t['survey'].to_pylist()):
            try:
                users[uid] = json.loads(survey)
            except Exception:
                users[uid] = {}
        acts = []
        for fn in files:
            t = pq.read_table(base + fn, columns=['session_id', 'timestamp',
                                                  'action_type', 'click_type'])
            acts.extend([{c: t[c][i].as_py() for c in t.column_names}
                         for i in range(t.num_rows)])
        by = collections.defaultdict(list)
        for a in acts:
            by[a['session_id']].append(a)
        for sid, aa in by.items():
            aa = sorted(aa, key=lambda a: a['timestamp'])
            ts = [datetime.fromisoformat(a['timestamp'].replace('Z', '+00:00')) for a in aa]
            types = collections.Counter(a['action_type'] for a in aa)
            clicks = collections.Counter(a['click_type'] for a in aa)
            rows_all.append({
                'uid': sess.get(sid, sid.split('_')[0]), 'split': split,
                'n': len(aa),
                'dur': (ts[-1] - ts[0]).total_seconds() if len(ts) > 1 else 0,
                'inputs': types.get('input', 0),
                'purchase': int(clicks.get('purchase', 0) > 0),
                'cart': int((clicks.get('cart_page_select', 0)
                             + clicks.get('cart_side_bar', 0)) > 0),
                'search': int(clicks.get('search', 0) > 0)})

    def stats(rows):
        ld = [math.log1p(r['dur']) for r in rows]
        ln = [math.log(r['n']) for r in rows]
        c = corr(ld, ln)
        slope = c * st.pstdev(ld) / st.pstdev(ln) if c is not None else None
        return {
            'sessions': len(rows), 'users': len(set(r['uid'] for r in rows)),
            'actionsMean': r4(st.mean([r['n'] for r in rows])),
            'actionsMedian': st.median([r['n'] for r in rows]),
            'durationMedianSec': r4(st.median([r['dur'] for r in rows])),
            'corrLogDurLogActions': c,
            'slopeLogDurLogActions': r4(slope),
            'sdLogDuration': r4(st.pstdev(ld)),
            'corrActionsInputs': corr([r['n'] for r in rows], [r['inputs'] for r in rows]),
            'inputPerAction': r4(sum(r['inputs'] for r in rows) / sum(r['n'] for r in rows)),
            'inputSessionShare': r4(st.mean([r['inputs'] > 0 for r in rows])),
            'searchSessionShare': r4(st.mean([r['search'] for r in rows])),
            'cartSessionShare': r4(st.mean([r['cart'] for r in rows])),
            'purchaseSessionShare': r4(st.mean([r['purchase'] for r in rows])),
            'purchaseGivenCart': r4(st.mean([r['purchase'] for r in rows if r['cart']])),
            'purchaseWithoutCartShare': r4(st.mean(
                [r['purchase'] and not r['cart'] for r in rows])),
        }

    pool_users = sorted(set(r['uid'] for r in rows_all),
                        key=lambda u: hashlib.sha256(u.encode()).hexdigest())
    held = set(pool_users[::3])
    level = {'Extremely low': 1, 'Low': 2, 'Medium': 3, 'High': 4, 'Extremely high': 5}
    per = collections.defaultdict(list)
    for r in rows_all:
        per[r['uid']].append(r)
    urows = []
    for uid, rr in per.items():
        surv = users.get(uid, {})
        bf = surv.get('Personality', {}).get('Big Five Scores', {})
        demo = surv.get('Demographic Information', {})
        urows.append({'uid': uid, 'held': uid in held, 'sessions': len(rr),
                      'actions': st.mean([r['n'] for r in rr]),
                      'purchase': st.mean([r['purchase'] for r in rr]),
                      'ageMid': {'18-24 years old': 21, '25-34 years old': 29.5,
                                 '35-44 years old': 39.5}.get(demo.get('Age')),
                      'female': {'Female': 1, 'Male': 0}.get(demo.get('Gender')),
                      **{k: level.get(v) for k, v in bf.items()}})

    def trait_corr(sub):
        return {t: {'actions': corr([u.get(t) for u in sub], [u['actions'] for u in sub]),
                    'purchase': corr([u.get(t) for u in sub], [u['purchase'] for u in sub]),
                    'sessions': corr([u.get(t) for u in sub], [u['sessions'] for u in sub])}
                for t in ['Extraversion', 'Agreeableness', 'Conscientiousness',
                          'Emotional Stability', 'Intellect', 'ageMid', 'female']}
    demo_all = [users[u].get('Demographic Information', {}) for u in users]
    return {
        'source': 'OPeRA filtered (NEU-HAI/OPeRA, CC BY 4.0, arXiv:2506.05606), '
                  'real Amazon shopping, desktop, mostly graduate students',
        'splitNote': 'Dataset train/test overlaps users; joint scoring uses our '
                     'user-disjoint split (sha256 order, every 3rd user held out).',
        'personaSample': {
            'usersWithSurvey': sum(1 for d in demo_all if d.get('Gender')),
            'femaleShare': r4(st.mean([d.get('Gender') == 'Female'
                                       for d in demo_all if d.get('Gender')])),
            'ageBands': dict(collections.Counter(d.get('Age') for d in demo_all)),
        },
        'fitUsers': stats([r for r in rows_all if r['uid'] not in held]),
        'heldOutUsers': stats([r for r in rows_all if r['uid'] in held]),
        'datasetTrain': stats([r for r in rows_all if r['split'] == 'train']),
        'datasetTest': stats([r for r in rows_all if r['split'] == 'test']),
        'traitUserLevelFit': trait_corr([u for u in urows if not u['held']]),
        'traitUserLevelHeldOut': trait_corr([u for u in urows if u['held']]),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--wpp', required=True)
    ap.add_argument('--nemotron-dir', required=True)
    ap.add_argument('--opera-dir', required=True)
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__),
                                                  '..', 'data', 'persona-joint-targets.json'))
    args = ap.parse_args()

    groups, sea_pop = load_wpp(args.wpp)
    m1, f1 = band_pop(groups['eu'], 65, 74)
    m2, f2 = band_pop(groups['eu'], 75, 85)
    EU_RATES[5] = (EU_RATE_65_74 * (m1 + f1) + EU_RATE_75_85_PRIOR * (m2 + f2)) / (m1 + f1 + m2 + f2)
    eu_pen = sum(sum(band_pop(groups['eu'], lo, hi)) * r
                 for (lo, hi), r in zip(BANDS, EU_RATES)) / \
        sum(sum(band_pop(groups['eu'], lo, hi)) for lo, hi in BANDS)
    sea_pen = sum(sea_pop[c] * WB_PEN.get(c, WB_PEN_IMPUTED) for c in SEA) / sum(sea_pop.values())
    pen = {'vn': WB_PEN['VNM'], 'us': WB_PEN['USA'], 'eu': eu_pen,
           'sea': sea_pen, 'global': WB_PEN['WLD'], 'sg': WB_PEN['SGP']}

    presets = {}
    for name in ['vn', 'us', 'eu', 'sea', 'global', 'sg']:
        k = (100 - pen[name]) / (100 - eu_pen)
        rates = [min(99.5, max(2.0, 100 - k * (100 - r))) for r in EU_RATES]
        internet = dist(groups[name], rates, SEX_USE_RATIO[name])
        adult = dist(groups[name])
        entry = {'penetration2024': r4(pen[name]), 'nonUseScaleK': r4(k),
                 'useRatesByBand': [r4(r) for r in rates],
                 'internet': internet, 'adult16to85': adult}
        if name in OLD_BANDS:
            tv = 0.5 * sum(abs(a - b) for a, b in zip(OLD_BANDS[name], internet['bands']))
            entry['oldPresetBands'] = OLD_BANDS[name]
            entry['oldVsTargetTV'] = r4(tv)
            entry['oldBandScore'] = r4(1 - 2 * tv)
            # Sensitivity: k x0.75 / x1.25 band TV against central target.
            sens = {}
            for label, kk in [('kTimes0.75', k * 0.75), ('kTimes1.25', k * 1.25)]:
                rr = [min(99.5, max(2.0, 100 - kk * (100 - r))) for r in EU_RATES]
                alt = dist(groups[name], rr, SEX_USE_RATIO[name])
                sens[label] = r4(0.5 * sum(abs(a - b) for a, b in
                                           zip(alt['bands'], internet['bands'])))
            entry['sensitivityTV'] = sens
        presets[name] = entry

    # Held-out source agreement: Nemotron full-pop vs WPP adult 18+.
    agreement = {}
    for country, key in [('Vietnam', 'vn'), ('Singapore', 'sg'), ('France', 'fr'),
                         ('Germany', 'de'), ('UK', 'uk')]:
        n, cols = nemotron_stats(args.nemotron_dir, country)
        sex = cols['sex'].get('frequencies', {})
        female = sum(v for kk, v in sex.items()
                     if kk in ('Female', 'Nữ', 'Femme', 'Weiblich')) / n
        g = groups[key]
        tot = sum(sum(v) for a, v in g.items() if a >= 18)
        wpp_mean = sum(a * sum(v) for a, v in g.items() if a >= 18) / tot
        wpp_female = sum(v[1] for a, v in g.items() if a >= 18) / tot
        agreement[country] = {'nemotronN': n,
                              'nemotronAgeMean': r4(cols['age']['mean']),
                              'wppAdult18AgeMean': r4(wpp_mean),
                              'nemotronFemaleShare': r4(female),
                              'wppAdult18FemaleShare': r4(wpp_female)}
    # Belgium: 4 language splits are the same 300k personas translated.
    n, cols = nemotron_stats(args.nemotron_dir, 'Belgium-en_BE')
    g = groups['be']
    tot = sum(sum(v) for a, v in g.items() if a >= 18)
    agreement['Belgium'] = {'nemotronN': n, 'nemotronAgeMean': r4(cols['age']['mean']),
                            'wppAdult18AgeMean': r4(sum(a * sum(v) for a, v in g.items() if a >= 18) / tot),
                            'nemotronFemaleShare': r4(cols['sex']['frequencies']['Female'] / n),
                            'wppAdult18FemaleShare': r4(sum(v[1] for a, v in g.items() if a >= 18) / tot)}

    pew = dist(groups['us'], PEW_US_RATES, SEX_USE_RATIO['us'])
    pew_tv = 0.5 * sum(abs(a - b) for a, b in zip(pew['bands'], presets['us']['internet']['bands']))
    # Singapore implied use rates vs SingStat (residents 18+; WPP is total pop).
    sg_rates = presets['sg']['useRatesByBand']
    sg_implied_60plus = None
    num = den = 0.0
    for (lo, hi), r in zip(BANDS, sg_rates):
        a, b = max(lo, 60), hi
        if a <= b:
            p = sum(band_pop(groups['sg'], a, b))
            num += p * r
            den += p
    sg_implied_60plus = r4(num / den)

    out = {
        'note': 'Derived aggregates only; raw WPP/Nemotron/OPeRA data not bundled. '
                'Reproduce with scripts/calibrate-persona-joint.py. See docs/CALIBRATION.md.',
        'bands': [list(b) for b in BANDS],
        'model': 'WPP2024 single-age 2024 population 16-85 reweighted by Eurostat EU2024 '
                 'age use-rate shape, non-use scaled by World Bank 2024 penetration. '
                 'Transfer model; Pew/SingStat validation errors below.',
        'euUseRatesByBand': [r4(r) for r in EU_RATES],
        'euAdultPenetrationImplied': r4(eu_pen),
        'seaPenetrationPopWeighted': r4(sea_pen),
        'presets': presets,
        'education': edu_target(args.nemotron_dir),
        'heldOutAgreementNemotronVsWpp': agreement,
        'validation': {
            'pewUs2023': {'bands': pew['bands'], 'ageMean': pew['ageMean'],
                          'tvVsModelTarget': r4(pew_tv)},
            'singstatSg2024': {'actual': SINGSTAT_SG,
                               'modelImplied60plusRate': sg_implied_60plus,
                               'caveat': 'SingStat residents 18+; WPP total population incl. '
                                         'non-resident workers; model overstates SG 60+ use'},
        },
        'operaJoint': opera_joint(args.opera_dir),
    }
    with open(args.out, 'w') as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
        f.write('\n')
    print(json.dumps({k: presets[k]['internet'] for k in presets}, indent=2))
    print('education', json.dumps(out['education'], indent=2))
    print('agreement', json.dumps(agreement, indent=2))
    print('validation', json.dumps(out['validation'], indent=2))
    print('opera held-out', json.dumps(out['operaJoint']['heldOutUsers'], indent=2))
    print('wrote', args.out)


if __name__ == '__main__':
    main()
