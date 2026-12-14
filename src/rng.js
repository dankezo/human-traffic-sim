// Seeded deterministic RNG and distributions.
// Everything in the generator flows from one seed so a plan is reproducible
// byte for byte. No Math.random anywhere in src/.

// xmur3 string hash -> 32-bit seed material.
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function next() {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

// mulberry32: small, fast, good enough for population sampling.
function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  constructor(seed) {
    this.seedLabel = String(seed);
    const seedFn = xmur3(this.seedLabel);
    this.next = mulberry32(seedFn());
    this.spareGaussian = null;
  }

  // Fork an independent stream, e.g. one per session index. Forking by label
  // (not by draw count) means session i is identical no matter how many
  // sessions were generated before it - sharding and resume stay exact.
  fork(label) {
    return new Rng(`${this.seedLabel}:${label}`);
  }

  float() {
    return this.next();
  }

  range(min, max) {
    return min + this.next() * (max - min);
  }

  int(min, maxInclusive) {
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  chance(p) {
    return this.next() < p;
  }

  pick(items) {
    return items[Math.floor(this.next() * items.length)];
  }

  // items: [{ value, weight }, ...] weights need not sum to 1.
  weighted(items) {
    let total = 0;
    for (const item of items) total += item.weight;
    let roll = this.next() * total;
    for (const item of items) {
      roll -= item.weight;
      if (roll <= 0) return item.value;
    }
    return items[items.length - 1].value;
  }

  gaussian(mean = 0, sd = 1) {
    if (this.spareGaussian !== null) {
      const value = this.spareGaussian;
      this.spareGaussian = null;
      return mean + value * sd;
    }
    let u = 0;
    let v = 0;
    while (u === 0) u = this.next();
    while (v === 0) v = this.next();
    const magnitude = Math.sqrt(-2 * Math.log(u));
    this.spareGaussian = magnitude * Math.sin(2 * Math.PI * v);
    return mean + magnitude * Math.cos(2 * Math.PI * v) * sd;
  }

  // Lognormal with a given median and multiplicative spread (sigma in log space).
  // Human timings (dwell, typing, scroll pauses) are lognormal-shaped:
  // a hard floor near zero and a long right tail.
  lognormal(median, sigma, min = 0, max = Infinity) {
    const value = median * Math.exp(this.gaussian(0, sigma));
    return Math.min(max, Math.max(min, value));
  }

  // Weibull: hazard rises with time already spent - a decent model for
  // "probability of leaving the page grows the longer you stay".
  weibull(scale, shape, min = 0, max = Infinity) {
    const u = Math.max(1e-12, 1 - this.next());
    const value = scale * Math.pow(-Math.log(u), 1 / shape);
    return Math.min(max, Math.max(min, value));
  }
}

export function round(value, decimals = 0) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
