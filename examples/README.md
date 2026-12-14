# Examples

Runnable, zero-dependency, localhost only.

| File | What it shows |
|---|---|
| `01-plan-and-count.js` | Seeded plan for a commerce site, actor counts per ground-truth class |
| `02-trust-score.js` | Composite trust score with the full per-layer table |

```bash
node examples/01-plan-and-count.js
node examples/02-trust-score.js
```

For the full pipeline (plan, bundled twin run, report, trust) use the CLI:

```bash
node src/cli.js demo
```
