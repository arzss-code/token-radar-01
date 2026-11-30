# STRATEGY.md — Token Launch Radar (radar-3)

## Goal

Rank every pre-token protocol in the sealed snapshot by what a token launch
could be worth, in a way a judge can check: a model fitted from the snapshot
itself, blind-tested twice, with odds from launch cohorts, a full audit of all
758 protocols, and a farm verdict that is costed, not vibes.

## What the entry does

1. **Fit, don't hardcode.** log(market cap) = 6.9646 + 0.5223 · log(TVL),
   R² = 0.1939, fitted by least squares on the 128 live-token protocols with a
   market cap, on every run. No category multiple is fixed in advance.
2. **Test every term twice.** Walk-forward and leave-one-out, median fold
   error, against a flat-median baseline. Only the curve beats the curve-only
   model on both tests, so only the curve is kept. Category offsets (k = 10
   and k = 30), growth, age, growth + age, and a category-median multiple were
   all tried and all rejected, with the numbers shown. A 20-seed placebo
   control fails both tests, as it must.
3. **Rank by value, weight by odds.** Expected value = implied value × token
   odds, where odds come from age-bucket and category launch cohorts shrunk
   toward the global 54.9% rate. The board file is ordered by implied value
   (the gate requires it); expected-value rank is on every row.
4. **Account for all 758.** 226 ranked + 416 live-token + 116 excluded by
   stated rules. Bridges and wrapped/staked products are out; liquid-staking
   protocols stay in, because a trading receipt does not preclude a governance
   token.
5. **Cost the farm.** Every row gets FARM / THIN / SKIP from an all-in net
   (gas + opportunity cost + time at $5/hr) against a stated 0.001% reference
   farmer share, plus break-even odds and break-even share so the reader can
   substitute any assumption. 63 FARM, 86 THIN, 77 SKIP.
6. **Say how uncertain it is.** A 90% interval per row from leave-one-out
   residuals (×0.03 to ×15.5) and the rank range it implies. The fit is weak
   and the page says so.

## What it does not do

- No protocol is special-cased by name. No multiple is hardcoded.
- No term that failed a blind test is kept because it looked good in-sample.
- No screenshot, number, or interval is invented: everything is computed
  from the snapshot at run time.
