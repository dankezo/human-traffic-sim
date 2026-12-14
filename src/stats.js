// Small statistics helpers shared by generator tests and the scorer.
// Kept dependency-free and deterministic.

export function mean(xs) {
  if (!xs.length) return NaN;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export function sd(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return Math.sqrt(s / (xs.length - 1));
}

export function quantile(sortedXs, q) {
  if (!sortedXs.length) return NaN;
  const pos = (sortedXs.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedXs[lo];
  return sortedXs[lo] + (sortedXs[hi] - sortedXs[lo]) * (pos - lo);
}

export function summarize(xs) {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    n: xs.length,
    mean: round4(mean(xs)),
    sd: round4(sd(xs)),
    min: round4(sorted[0]),
    p10: round4(quantile(sorted, 0.1)),
    p50: round4(quantile(sorted, 0.5)),
    p90: round4(quantile(sorted, 0.9)),
    p99: round4(quantile(sorted, 0.99)),
    max: round4(sorted[sorted.length - 1]),
  };
}

export function round4(x) {
  if (!Number.isFinite(x)) return x;
  return Math.round(x * 10000) / 10000;
}

export function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

export function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

// Kolmogorov-Smirnov distance between two samples.
export function ksDistance(a, b) {
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  let i = 0;
  let j = 0;
  let d = 0;
  while (i < sa.length && j < sb.length) {
    const v = Math.min(sa[i], sb[j]);
    while (i < sa.length && sa[i] <= v) i++;
    while (j < sb.length && sb[j] <= v) j++;
    d = Math.max(d, Math.abs(i / sa.length - j / sb.length));
  }
  return d;
}

// KS distance of a sample against a theoretical CDF function.
export function ksAgainstCdf(xs, cdf) {
  const s = [...xs].sort((a, b) => a - b);
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    const f = cdf(s[i]);
    d = Math.max(d, Math.abs((i + 1) / s.length - f), Math.abs(i / s.length - f));
  }
  return d;
}

export function weibullCdf(x, scale, shape) {
  if (x <= 0) return 0;
  return 1 - Math.exp(-((x / scale) ** shape));
}

// Ordinary least squares y = a + b*x with R2.
export function linregress(xs, ys) {
  const n = xs.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  const b = sxx === 0 ? 0 : sxy / sxx;
  const a = my - b * mx;
  const r2 = sxx === 0 || syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  return { a, b, r2, n };
}

export function correlation(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return 0;
  return sxy / Math.sqrt(sxx * syy);
}

// AUC of scores separating positives (label 1) from negatives (label 0).
// Rank-based, ties get average ranks.
export function auc(scores, labels) {
  const pairs = scores.map((s, i) => [s, labels[i]]).sort((a, b) => a[0] - b[0]);
  let rankSumPos = 0;
  let nPos = 0;
  let nNeg = 0;
  let i = 0;
  while (i < pairs.length) {
    let j = i;
    while (j < pairs.length && pairs[j][0] === pairs[i][0]) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (pairs[k][1] === 1) {
        rankSumPos += avgRank;
        nPos++;
      } else {
        nNeg++;
      }
    }
    i = j;
  }
  if (!nPos || !nNeg) return NaN;
  return (rankSumPos - (nPos * (nPos + 1)) / 2) / (nPos * nNeg);
}

// Total variation distance between two categorical distributions given as
// Maps or plain objects of counts.
export function totalVariation(countsA, countsB) {
  const totalA = Object.values(countsA).reduce((s, x) => s + x, 0);
  const totalB = Object.values(countsB).reduce((s, x) => s + x, 0);
  const keys = new Set([...Object.keys(countsA), ...Object.keys(countsB)]);
  let d = 0;
  for (const k of keys) {
    d += Math.abs((countsA[k] || 0) / totalA - (countsB[k] || 0) / totalB);
  }
  return d / 2;
}

export function countBy(items, keyFn) {
  const out = {};
  for (const item of items) {
    const k = keyFn(item);
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

// Shannon entropy in bits of a count object.
export function entropyBits(counts) {
  const total = Object.values(counts).reduce((s, x) => s + x, 0);
  let h = 0;
  for (const c of Object.values(counts)) {
    if (c > 0) {
      const p = c / total;
      h -= p * Math.log2(p);
    }
  }
  return h;
}
