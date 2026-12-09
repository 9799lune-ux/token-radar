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

## Farm plans

Each row's plan is generated from its own record: the category family decides the actions
(curator vaults, lending supply/borrow, RWA mint-and-hold, derivatives seasons, DEX liquidity,
prediction markets, and so on), the first chain decides the funding route and gas estimate,
TVL scales the suggested capital ($50–$250), and the protocol's age scales the hold window
(30–60 days). Every step states its cost and time. Plans assume one honest account per
person and official app links only.

## The dashboard

`dashboard/` is a dependency-free dark terminal UI: the ranked board with implied-value bars,
search plus category/chain/watchlist filters, sorting by value, TVL, growth or age, a detail
panel showing each protocol's full model derivation (anchor source and peer count, damp,
growth and age factors, the arithmetic spelled out) and its farm plan, the category anchor
table, and a live-token reference set showing the multiples the anchors came from. It renders
fully offline from `data.js`.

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
