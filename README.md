[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/arzss-code/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/arzss-code/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar — radar-4

Entry for the [make.fun token-radar-01 bounty](https://make.fun/bounty/token-radar-01): build the best token launch radar.

A ranked board of the pre-token protocols in the sealed DefiLlama snapshot
(2026-11-14, 758 protocols), priced by a curve fitted to the protocols that
already trade, weighted by launch odds, and finished with a costed farm
verdict per row. Static dashboard, no framework, no network.

## Headline numbers (fitted from the snapshot on every run)

- **Board:** 226 rows ranked · watchlist 40/40 · live tokens 416 set aside ·
  excluded by rule 116 · audit 226 + 416 + 116 = 758.
- **Total implied value:** $2,544,517,512 · **total expected value:** $1,161,170,173.
- **Top by implied value and by expected value:** Sentora Curator —
  $92,939,106 implied, odds 36.05%, $33,501,169 expected.
- **Verdicts:** FARM 56 · THIN 64 · SKIP 106.

## The model

Implied value comes from a quadratic log-log comparables curve, fitted by least
squares on the 128 live-token protocols that carry a market cap, in every run.
The quadratic term is centred at the training mean of log(TVL):

```
log(market cap) = 16.179965 + 0.502465 · (log(TVL) − 17.70947)
                + 0.008843 · (log(TVL) − 17.70947)²,  R² = 0.1942, n = 128
implied value   = exp(fitted log market cap)
```

Token odds come from launch cohorts: the share of protocols that already have
a token, by age bucket (70%) blended with the same share by category (30%),
both shrunk toward the global rate 54.9% with k = 20.

| Age bucket | Protocols | With token | Raw rate | Shrunk rate |
|---|---|---|---|---|
| 0–180d | 87 | 23 | 26.4% | 31.8% |
| 180–365d | 73 | 29 | 39.7% | 43.0% |
| 365–730d | 183 | 70 | 38.3% | 39.9% |
| 730–1100d | 140 | 77 | 55.0% | 55.0% |
| >1100d | 162 | 128 | 79.0% | 76.4% |
| unknown | 113 | 89 | 78.8% | 75.2% |

Expected value = implied value × odds. The board file is ordered by implied
value (the gate requires implied value non-increasing); every row also carries
its expected-value rank, and the dashboard sorts by expected value on demand.

## Held-out validation — median fold error (lower is better, 1 is perfect)

Every candidate term was tested twice: walk-forward (older protocols train,
newer protocols test) and leave-one-out refits. A term is kept only if it beats
the linear curve-only model on **both** tests. Only the quadratic log-TVL term
survived; its leave-one-out gain is small, so it is reported as a modest
improvement, not a breakthrough.

| Term | Leave-one-out | Walk-forward | Kept? |
|---|---|---|---|
| Flat median (baseline) | 4.0833× | 3.8727× | baseline |
| Log-log size curve | 3.4017× | 3.0592× | kept |
| Curve + quadratic log-TVL term | **3.3884×** | **2.6411×** | **kept** |
| Curve + category offsets, shrink k=10 | 3.7893× | 3.0592× | rejected |
| Curve + category offsets, shrink k=30 | 3.5703× | 2.9590× | rejected |
| Curve + 7-day growth term | 3.7706× | 2.7903× | rejected |
| Curve + protocol-age term | 3.8001× | 11.3058× | rejected |
| Curve + growth + age | 3.8908× | 21.8982× | rejected |
| Category-median multiple | 4.9917× | 5.7047× | rejected |
| Placebo noise term (median of 20 seeds) | 3.6417× | 3.1885× | rejected (control) |

Notes: the growth term looked good walk-forward (2.79×) but was worse
leave-one-out, so it is out. The age term is catastrophic walk-forward
(11.31×). The placebo is a control and fails both tests, as it must.

**Range honesty.** Each row carries a 90% interval from the quadratic curve's
leave-one-out residuals (5th percentile ×0.0301, 95th percentile ×16.3776)
and the rank range that interval implies. The fit is weak (R² = 0.1942) and the
intervals are wide on purpose.

## The 758 audit

Excluded by rule, never by name:

| Reason | Count |
|---|---|
| exchange | 42 |
| bridged product | 44 |
| wrapped/staked product | 18 |
| versioned pool | 11 |
| exchange-branded product | 1 |

Liquid-staking protocols stay rankable: their receipt token trading does not
preclude a governance token of their own (Lido, Rocket Pool and Frax all pair
a trading receipt with a governance token), so a pre-token staking protocol is
a genuine launch candidate. Bridges are out: the wrapped asset is the product
(WBTC is Bitcoin on Ethereum, not a protocol waiting on a launch).

## Farm verdict — reference assumptions

Capital $50–$250 by TVL tier; gas and time are itemised across each 10-step
plan; time is charged at $5 an hour; capital at 5% a year; one farmer is
assumed to capture 0.001% of implied value if a token launches (a 5% pool
split among ~5,000 farmers). Net = odds × 0.001% × implied − gas −
opportunity cost − time × $5. **FARM** means net ≥ $25 and at least $5/hour;
**THIN** means net > $0; otherwise **SKIP**. Break-even odds and break-even
airdrop share are shown per row so any assumption can be substituted.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
npm test
```

Node 22, standard library only. Writes `board.json`, `data.js`,
`dashboard/`, `screenshots/` (3 images) and `dossier.json` to the output
directory. The program refuses to write a board the gate will not take
(watchlist coverage, ranks 1..N, strictly decreasing distinct implied values,
farm steps 3–12 of 20–600 characters, implied value ≤ 1e14).

## Layout

- `main.ts` — entrypoint: snapshot in, board + dashboard data + dossier out.
- `lib/model.ts` — the model: fit, held-out tests, odds, audit, farm economics.
- `vendor/makefun-board.ts` — make.fun's dossier library, copied byte-identical
  from the kit starter (the only verbatim copy in this repo).
- `dashboard/` — `index.html`, `app.css`, `app.js`: the static page.
- `tests/model.test.ts` — node:test coverage for the curve, gate shape,
  determinism, farm plan, exclusions, and snapshot parsing.
- `screenshots/` — `1-board.png` (board), `2-detail.png` (detail view),
  `3-filtered.png` (filtered view).

Nothing here is investment advice. Implied values are a fitted comparables
estimate with a wide honest interval, not a price target; odds are cohort
frequencies, not a forecast for any single protocol.
