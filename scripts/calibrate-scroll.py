#!/usr/bin/env python3
"""Reproduce OPeRA scroll calibration aggregates (dwell_scroll lane).

Download OPeRA-full from Hugging Face first (NEU-HAI/OPeRA, CC BY
4.0; raw data is never bundled with this package):

  OPeRA_full/action/train-*.parquet, test-*.parquet
  OPeRA_full/session/train/train.parquet, test/test.parquet

Usage:
  python3 scripts/calibrate-scroll.py --opera-dir DIR

DIR is the directory holding OPeRA_full/. Requires pyarrow (the
parquet files carry HTML/screenshot columns; only session_id,
timestamp, action_type, url, window_size, scroll_detail are read).
Split is by user: sorted user_id, every third user held out.
Pageviews group consecutive actions by URL; list = /s search,
product = /dp or /gp/product. Output is JSON aggregates matching
data/scroll-device-targets.json.
"""
import argparse, collections, glob, json, os, statistics
from datetime import datetime

try:
    import pyarrow.parquet as pq
except ImportError:
    raise SystemExit("pyarrow required: pip install pyarrow")


def page_type(url):
    url = url or ""
    if "/s?" in url or "/s/" in url:
        return "list"
    if "/dp/" in url or "/gp/product" in url:
        return "product"
    return "other"


def ts(value):
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except (ValueError, AttributeError):
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--opera-dir", required=True)
    args = ap.parse_args()
    base = os.path.join(args.opera_dir, "OPeRA_full")

    session_user = {}
    for path in glob.glob(os.path.join(base, "session", "*", "*.parquet")):
        for row in pq.read_table(path).to_pylist():
            session_user[row["session_id"]] = row["user_id"]

    by_session = collections.defaultdict(list)
    for path in sorted(glob.glob(os.path.join(base, "action", "*.parquet"))):
        rows = pq.read_table(path, columns=[
            "session_id", "timestamp", "action_type", "url",
            "window_size", "scroll_detail",
        ]).to_pylist()
        for row in rows:
            by_session[row["session_id"]].append(row)

    pageviews = []
    for session_id, rows in by_session.items():
        rows.sort(key=lambda r: r["timestamp"] or "")
        current = None
        for row in rows:
            url = (row["url"] or "").split("&URL_MASKED")[0]
            if current is None or row["action_type"] == "navigation" or url != current["url"]:
                current = {"user": session_user.get(session_id), "url": url,
                           "type": page_type(url), "scrolls": []}
                pageviews.append(current)
            if row["action_type"] == "scroll":
                try:
                    detail = json.loads(row["scroll_detail"])
                    window = json.loads(row["window_size"])
                    current["scrolls"].append({
                        "t": ts(row["timestamp"]),
                        "top": detail.get("scroll_current_top"),
                        "dy": detail.get("scroll_distance_y"),
                        "h": window.get("height"),
                    })
                except (ValueError, TypeError):
                    pass

    users = sorted(set(session_user.values()))
    held = set(users[::3])

    def report(label, keep):
        by_user = collections.defaultdict(list)
        for pv in pageviews:
            if pv["type"] in ("list", "product") and keep(pv["user"]):
                by_user[pv["user"]].append(pv)
        gaps, deltas, depths = [], [], []
        up = total = 0
        for pvs in by_user.values():
            for pv in pvs:
                scrolls = pv["scrolls"]
                if scrolls:
                    tops = [s["top"] for s in scrolls if s["top"] is not None and s["h"]]
                    if tops:
                        depths.append((max(tops) + scrolls[0]["h"]) / scrolls[0]["h"])
                for i, s in enumerate(scrolls):
                    if s["dy"] and s["h"]:
                        deltas.append(abs(s["dy"]) / s["h"])
                        total += 1
                        up += 1 if s["dy"] < 0 else 0
                    if i and s["t"] and scrolls[i - 1]["t"]:
                        gap = (s["t"] - scrolls[i - 1]["t"]) * 1000
                        if 0 < gap < 120000:
                            gaps.append(gap)
        return {
            "label": label,
            "users": len(by_user),
            "pageviews": sum(len(v) for v in by_user.values()),
            "scrolledSharePerUserMean": round(statistics.mean(
                [sum(bool(p["scrolls"]) for p in v) / len(v) for v in by_user.values()]), 4),
            "burstsMeanPerUserMean": round(statistics.mean(
                [statistics.mean([len(p["scrolls"]) for p in v if p["scrolls"]])
                 for v in by_user.values() if any(p["scrolls"] for p in v)]), 4),
            "gapMedianMs": round(statistics.median(gaps)),
            "deltaViewportMedian": round(statistics.median(deltas), 4),
            "upShare": round(up / total, 4),
            "maxDepthScreenfulsMedian": round(statistics.median(depths), 4),
            "maxDepthScreenfulsMean": round(statistics.mean(depths), 4),
        }

    print(json.dumps({
        "fit": report("fit", lambda u: u not in held),
        "heldOut": report("heldOut", lambda u: u in held),
    }, indent=1))


if __name__ == "__main__":
    main()
