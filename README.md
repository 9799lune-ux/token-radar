# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/9799lune-ux/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/9799lune-ux/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for the make.fun bounty **"Build the best token launch radar"** (`token-radar-01`).

The radar scans the sealed DefiLlama snapshot (758 protocols, as of 2026-11-14), keeps the
protocols that **record no token** — no market cap, no CoinGecko id, no symbol — sets aside
wrapped, staked and bridged products of tokens that already trade, and ranks what remains by
what a token *might* be worth if one launched on that record. Every row carries a concrete
farm plan: what to do, in what order, what it costs, and how long it takes.

## The value model

Each pre-token protocol is priced the way the market already prices its live-token peers:

```
implied = anchor(category) × TVL × damp(TVL) × growth(7d) × age(days tokenless)
```

- **anchor(category)** — the median market-cap-to-TVL multiple of live-token protocols in the
  same category, computed from the snapshot itself (128 peers carry a market cap). Each peer's
  multiple is capped at 2×, because above that a token prices more than TVL. Categories with
  few peers blend toward the global median (0.21×) with shrinkage weight k = 4, and the anchor
  is clamped to 0.05×–1.25× so no single peer can dictate a price.
- **damp(TVL)** = 1 / (1 + 0.07 × max(0, log10(TVL) − 8)) — a mild logarithmic discount above
  $100M TVL so whale protocols cannot win on size alone.
- **growth(7d)** = 1 + 0.35 × clamp(change_7d, −50%, +100%) / 100 — seven-day TVL momentum at
  0.35 weight.
- **age(days tokenless)** = 0.78 + 0.22 × min(age, 1095) / 1095 — time run without a token
  earns up to +22%; old protocols whose TVL is shrinking are discounted as zombies
  (×0.85 past 2 years with 7d change below −5%, ×0.78 past 3 years below −10%). Unknown
  listing dates take a neutral 0.86.

The board ranks **198 protocols**: the full 40-protocol watchlist plus every other pre-token
protocol that passes the house eligibility rules. Ties break on TVL, then slug, so the board
is byte-for-byte reproducible.

### Worked example — rank #1, Steakhouse Financial

Every row can be recomputed by hand from the snapshot. Rank #1 (category Risk Curators,
TVL $2,753,981,495, 7d change −2.1935%, listed 2025-05-20, so 543 days tokenless at the
snapshot date):

- **anchor** — Risk Curators has one live peer, whose multiple caps at 2.0×. Shrunk toward
  the global median 0.2138× with k = 4: (1 × 2.0 + 4 × 0.2138) / 5 = 0.57104 → **0.571×**
- **damp** — log10(2,753,981,495) = 9.4400, so 1 / (1 + 0.07 × 1.4400) = **0.9084**
- **growth** — 1 + 0.35 × (−2.1935 / 100) = **0.9923**
- **age** — 0.78 + 0.22 × 543 / 1095 = **0.8891** (under two years old, so no zombie discount)

```
0.571 × 2,753,981,495          = 1,572,523,434
        × 0.9084 (damp)        = 1,428,531,370
        × 0.9923 (growth)      = 1,417,564,177
        × 0.8891 (age)         = 1,260,350,484   ← implied value, rounded once at the end
```

### How to read the range

Beside each point estimate the dashboard shows a **model range**. Where a category has at
least four live peers, the range reprices the protocol at the first and third quartiles of
those peers' multiples, shrunk toward the global median exactly like the anchor itself
(range = implied × quartile anchor ÷ anchor; every other factor is unchanged). With fewer
than four peers — rank #1's category has one — it falls back to ±25% of the point estimate
(Steakhouse: $945,262,863 – $1,575,438,105). The range expresses how much live peers
disagree about the multiple; it is a model range, not a prediction, and it never changes the
ranking, which always uses the point estimate.

Model version **anchor-1.1**: the ranking formula and every implied value are identical to
anchor-1; 1.1 adds the peer-quartile range, the exclusion funnel counts, and one farm-plan
step per protocol derived from its own 7d change, chain spread and age.

## Farm plans

Each row's plan is generated from its own record: the category family decides the actions
(curator vaults, lending supply/borrow, RWA mint-and-hold, derivatives seasons, DEX liquidity,
prediction markets, and so on), the first chain decides the funding route and gas estimate,
TVL scales the suggested capital ($50–$250), and the protocol's age scales the hold window
(30–60 days). One step in every plan is tailored to the protocol's own figures and quotes
them: a 7d TVL surge stages the entry in two tranches, a steep fall starts with a trial
position, a multi-chain record repeats the core action on its second chain, and a young or
long-tokenless record plays the signal its age makes scarce. Every step states its cost and
time. Plans assume one honest account per person and official app links only.

## The dashboard

`dashboard/` is a dependency-free dark terminal UI: the ranked board with implied-value bars,
search plus category/chain/watchlist filters, sorting by value, TVL, growth or age, a detail
panel showing each protocol's full model derivation (anchor source and peer count, damp,
growth and age factors, the arithmetic spelled out), its model range and its farm plan, the
category anchor table, a method-and-exclusions funnel (758 scanned → 342 record no token →
198 ranked, with every set-aside counted by reason), and a live-token reference set showing
the multiples the anchors came from. It renders fully offline from `data.js`.

## Run it

```
node main.ts            # reads /input/snapshot.json, writes /output
node main.ts --input path/to/snapshot.json   # local snapshot; MAKEFUN_OUTPUT_DIR sets output
```

Node 22+, standard library only, no network. Output: `board.json`, `data.js`, `dashboard/`,
`screenshots/`, `dossier.json`. Two runs produce byte-identical output.

## Honesty notes

"Records no token" is a statement about the snapshot, not proof that no token exists or will
launch. Implied values are the model's claim, not a prediction; a protocol may never launch a
token, and farming always risks the capital deployed. Nothing here is financial advice.

## License

MIT — see `LICENSE`.
