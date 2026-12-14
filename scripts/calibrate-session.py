#!/usr/bin/env python3
"""Reproduce v0.4 session/dwell calibration aggregates from local downloads.

Raw data is never bundled. Download from official sources first:
- Adressa one_week light version: https://reclab.idi.ntnu.no/dataset/
  (CC BY-NC-SA 4.0, non-commercial; derived aggregates only)
- MINDsmall: https://msnews.github.io/ (Microsoft Research License
  Terms, research only, no redistribution)
- WebQAmGaze fixation files: https://github.com/tfnribeiro/WebQAmGaze
  (CC BY 4.0)

Usage:
  python3 scripts/calibrate-session.py \
      --adressa-day path/to/one_week/20170102 \
      --mind-zip path/to/MINDsmall_dev.zip \
      --webqam-fix-dir path/to/fixation_data_per_part
Each argument is optional; only supplied sources are measured.
"""
import argparse
import collections
import csv
import glob
import io
import json
import math
import statistics as st
import zipfile
from datetime import datetime


def summ(xs):
    xs = sorted(xs)
    if not xs:
        return None
    q = lambda p: xs[min(len(xs) - 1, int(p * len(xs)))]
    return {
        "n": len(xs),
        "mean": round(st.mean(xs), 4),
        "median": round(st.median(xs), 4),
        "p90": round(q(0.9), 4),
        "under15Share": round(sum(1 for x in xs if x < 15) / len(xs), 4),
    }


def adressa(path, max_events=500000):
    users = collections.defaultdict(list)
    active = []
    n = 0
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if n >= max_events:
                break
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            n += 1
            if e.get("userId") and e.get("time"):
                users[e["userId"]].append((e["time"], e.get("sessionStart")))
            at = e.get("activeTime")
            if isinstance(at, (int, float)):
                active.append(at)
    pages, dur = [], []
    for ev in users.values():
        ev.sort()
        cur = [ev[0]]
        for prev, e in zip(ev, ev[1:]):
            if e[1] is True or e[0] - prev[0] > 1800:
                pages.append(len(cur))
                dur.append(cur[-1][0] - cur[0][0])
                cur = [e]
            else:
                cur.append(e)
        pages.append(len(cur))
        dur.append(cur[-1][0] - cur[0][0])
    return {
        "events": n, "users": len(users), "sessions": len(pages),
        "pagesPerSession": summ(pages),
        "singleShare": round(sum(1 for p in pages if p == 1) / len(pages), 4),
        "durationSec": summ(dur), "activeTimeSec": summ(active),
    }


def mind(zip_path):
    z = zipfile.ZipFile(zip_path)
    users = collections.defaultdict(list)
    clicks = []
    with z.open("behaviors.tsv") as f:
        reader = csv.reader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"), delimiter="\t")
        for row in reader:
            if len(row) < 5:
                continue
            try:
                ts = datetime.strptime(row[2], "%m/%d/%Y %I:%M:%S %p").timestamp()
            except ValueError:
                continue
            c = sum(1 for x in row[4].split() if x.endswith("-1"))
            users[row[1]].append((ts, c))
            clicks.append(c)
    sess_clicks, gaps = [], []
    for ev in users.values():
        ev.sort()
        cur = [ev[0]]
        for prev, e in zip(ev, ev[1:]):
            if e[0] - prev[0] > 1800:
                sess_clicks.append(sum(x[1] for x in cur))
                gaps.append((e[0] - prev[0]) / 3600)
                cur = [e]
            else:
                cur.append(e)
        sess_clicks.append(sum(x[1] for x in cur))
    return {
        "users": len(users), "impressions": len(clicks),
        "clicksPerImpression": summ(clicks),
        "sessions30m": len(sess_clicks),
        "clicksPerSession": summ(sess_clicks),
        "returnGapHours": summ(gaps),
    }


def webqam(fix_dir):
    files = sorted(glob.glob(f"{fix_dir}/*_EN_*_fix_dict.csv"))
    per_part = []
    for fn in files:
        texts = collections.defaultdict(lambda: [0, 0, 0.0])
        with open(fn, encoding="utf-8", errors="replace") as f:
            for row in csv.DictReader(f):
                a = texts[row.get("text_id", "")]
                a[0] += 1
                try:
                    fc = int(float(row.get("FixCount") or 0))
                except ValueError:
                    fc = 0
                try:
                    trt = float(row.get("TRT"))
                except (TypeError, ValueError):
                    trt = math.nan
                if fc > 0:
                    a[1] += 1
                    if not math.isnan(trt):
                        a[2] += trt
        rows = [v for v in texts.values() if v[0] >= 40]
        if rows:
            per_part.append(rows)

    def agg(parts):
        fix_share, trt_word = [], []
        for rows in parts:
            for words, fix, trt in rows:
                if trt > 0:
                    fix_share.append(fix / words)
                    trt_word.append(trt / words)
        return {"texts": len(fix_share), "fixatedWordShare": summ(fix_share),
                "trtMsPerWord": summ(trt_word)}

    half = len(per_part) // 2
    return {"participants": len(per_part), "fitHalf": agg(per_part[:half]),
            "heldOutHalf": agg(per_part[half:])}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--adressa-day")
    ap.add_argument("--mind-zip")
    ap.add_argument("--webqam-fix-dir")
    args = ap.parse_args()
    out = {}
    if args.adressa_day:
        out["adressa"] = adressa(args.adressa_day)
    if args.mind_zip:
        out["mind"] = mind(args.mind_zip)
    if args.webqam_fix_dir:
        out["webQAmGaze"] = webqam(args.webqam_fix_dir)
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
