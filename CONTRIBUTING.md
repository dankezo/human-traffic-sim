# Contributing

## Ground rules

- Test only sites you own or are authorized to test. The simulator
  defaults to localhost and rate-caps everything.
- No captcha solving, stealth, fingerprint spoofing, proxy rotation,
  or credential material. Bot classes exist to measure defenses.
- Every realism claim needs a measurement: held-out data, market
  aggregate, or academic dataset, with license stated. Literature-only
  parameters are labeled as such and score lower in the trust table.
- Derived parameters only from non-redistributable datasets. Never
  bundle raw traces.

## Development

```bash
npm test                 # behavioural suite
node src/cli.js demo     # end-to-end pipeline on the bundled twin
node src/cli.js trust    # composite + per-layer table
npm run bench:10k        # 10,000-session plan benchmark
```

Core is zero-dependency ESM, Node 20+. Browser mode uses the optional
`playwright-core` dependency.

## Calibration changes

A parameter change must report before/after per layer on held-out
data, not just the composite. Gains below 0.3 composite points on a
multi-seed mean are treated as noise (see `docs/SATURATION.md`).
