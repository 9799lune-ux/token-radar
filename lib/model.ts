// Token Launch Radar — value model "anchor-1.1".
//
// anchor-1.1 keeps anchor-1's ranking formula and every implied value byte-identical; it adds
// presentation and evidence around the same numbers: each category anchor now also carries the
// interquartile range of its live peers' multiples (the dashboard turns it into a model range
// beside the point estimate), the radar stats count why pre-token protocols were excluded, and
// every farm plan gains one step derived from the protocol's own 7d change, chains and age.
//
// The board ranks protocols that record no token (no market cap, no CoinGecko id, no symbol in the
// sealed DefiLlama snapshot) by an implied value: what a token might be worth if the protocol's
// record stayed as it is. It is the entry's own claim, derived only from the snapshot's figures:
//
//   anchor(cat)  = shrink(median mcap/TVL of live-token protocols in the same category,
//                         global median mcap/TVL, k = 4), clamped to [0.05, 1.25]; each peer's
//                         ratio is first capped at 2.0, because a token trading above twice its
//                         protocol's TVL is pricing more than TVL (fees, chain value, speculation)
//   damp(tvl)    = 1 / (1 + 0.07 * max(0, log10(tvl) - 8))     (token value rarely scales
//                         linearly with TVL at the top, so whale TVL is mildly discounted)
//   growth       = 1 + 0.35 * clamp(change_7d, -50, +100) / 100
//   age          = 0.78 + 0.22 * min(age_days, 1095) / 1095, with a zombie discount when a
//                         protocol has run tokenless for years while its TVL shrinks
//   implied      = round(anchor * tvl * damp * growth * age)
//
// The anchor is the model's spine: a pre-token protocol is priced the way the market already
// prices its live-token peers in the same category. Shrinkage keeps a one-sample category from
// dictating a multiple; the clamp keeps a single outlier (a prediction market at 400x) from
// pricing a whole category. No protocol name is ever special-cased: one function scores every row,
// and the dashboard prints every input so a reader can recompute any row by hand.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'anchor-1.1';

export const MODEL = {
  shrink_k: 4,
  ratio_cap: 2.0,
  anchor_floor: 0.05,
  anchor_cap: 1.25,
  damp_rate: 0.07,
  damp_pivot_log10: 8,
  growth_weight: 0.35,
  growth_floor: -50,
  growth_cap: 100,
  age_base: 0.78,
  age_span: 0.22,
  age_full_days: 1095,
  age_unknown: 0.86,
  zombie_old_days: 730,
  zombie_old_mult: 0.85,
  zombie_ancient_days: 1095,
  zombie_ancient_mult: 0.78,
} as const;

/** One category's valuation anchor: the market's own mcap/TVL for live peers, shrunk to the global. */
export interface CategoryAnchor {
  category: string;
  samples: number;
  median: number | null;
  /** Interquartile range of the capped peer multiples; null under 4 samples, where the dashboard falls back to ±25%. */
  q1: number | null;
  q3: number | null;
  anchor: number;
  source: 'category' | 'blended' | 'global';
}

export interface ModelBreakdown {
  anchor: number;
  anchor_samples: number;
  anchor_source: 'category' | 'blended' | 'global';
  damp: number;
  growth_pct: number;
  growth_mult: number;
  age_days: number | null;
  age_mult: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: typeof MODEL;
  global_median: number;
  stats: {
    scanned: number;
    pre_token: number;
    rankable: number;
    watchlist_size: number;
    watchlist_covered: number;
    board_size: number;
    live_reference: number;
    /** Why scanned protocols are not on the board; pre-token exclusions count the first matching reason. */
    excluded: {
      live_token: number;
      excluded_category: number;
      version_suffix: number;
      wrapped_staked_name: number;
      exchange_prefix: number;
    };
  };
  anchors: CategoryAnchor[];
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Linear-interpolation quantile (the common type-7 definition) of an ascending-sorted list. */
function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Whole days from listed_at to as_of; null when either date is missing or unparseable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol records no token when market cap, CoinGecko id and symbol are all absent. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

export type ExclusionReason = 'excluded_category' | 'version_suffix' | 'wrapped_staked_name' | 'exchange_prefix';

/**
 * Why a pre-token protocol is kept off the board, or null when it may rank: it is a wrapped,
 * staked or bridged product of a token that already trades — the house watchlist rule, applied
 * to every row. Reasons are tested in this order, so exclusion counts name the first match.
 */
export function exclusionReason(p: SnapshotProtocol): ExclusionReason | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return 'excluded_category';
  if (VERSIONED.test(p.name)) return 'version_suffix';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped_staked_name';
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return 'exchange_prefix';
  return null;
}

/** Whether the board may rank a protocol: it records no token and no exclusion reason applies. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

/**
 * Category anchors from the snapshot's live-token protocols: for each category, the median
 * mcap/TVL of peers whose token already trades, shrunk toward the global median with weight
 * k = 4 pseudo-samples (MODEL.shrink_k), then clamped. A category with no live peer prices at
 * the global median. With at least 4 peers the anchor also carries their multiples' interquartile
 * range, which the dashboard shrinks the same way to price a model range beside the point estimate.
 */
export function categoryAnchors(snapshot: Snapshot): { globalMedian: number; anchors: CategoryAnchor[]; byCategory: Map<string, CategoryAnchor> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    // Cap each peer's multiple before any median: above 2x TVL a token prices more than TVL.
    const ratio = Math.min(p.mcap_usd / p.tvl_usd, MODEL.ratio_cap);
    all.push(ratio);
    const key = p.category ?? '(uncategorised)';
    const list = ratiosByCategory.get(key);
    if (list) list.push(ratio);
    else ratiosByCategory.set(key, [ratio]);
  }
  const globalMedian = all.length > 0 ? median(all) : 0.2;
  const categories = new Set<string>();
  for (const p of snapshot.protocols) categories.add(p.category ?? '(uncategorised)');
  const anchors: CategoryAnchor[] = [];
  const byCategory = new Map<string, CategoryAnchor>();
  for (const category of [...categories].sort()) {
    const ratios = ratiosByCategory.get(category) ?? [];
    const n = ratios.length;
    const med = n > 0 ? median(ratios) : null;
    const sorted = [...ratios].sort((a, b) => a - b);
    const shrunk = med === null ? globalMedian : (n * med + MODEL.shrink_k * globalMedian) / (n + MODEL.shrink_k);
    const anchor: CategoryAnchor = {
      category,
      samples: n,
      median: med === null ? null : round4(med),
      q1: n >= 4 ? round4(quantile(sorted, 0.25)) : null,
      q3: n >= 4 ? round4(quantile(sorted, 0.75)) : null,
      anchor: round4(clamp(shrunk, MODEL.anchor_floor, MODEL.anchor_cap)),
      source: n === 0 ? 'global' : n >= 6 ? 'category' : 'blended',
    };
    anchors.push(anchor);
    byCategory.set(category, anchor);
  }
  return { globalMedian: round4(globalMedian), anchors, byCategory };
}

/** The full model breakdown and implied value for one protocol. Pure: same snapshot, same bytes. */
export function scoreProtocol(p: SnapshotProtocol, snapshot: Snapshot, byCategory: Map<string, CategoryAnchor>, globalMedian: number): { implied: number; breakdown: ModelBreakdown } {
  const cat = byCategory.get(p.category ?? '(uncategorised)');
  const anchor = cat ? cat.anchor : clamp(globalMedian, MODEL.anchor_floor, MODEL.anchor_cap);
  const damp = 1 / (1 + MODEL.damp_rate * Math.max(0, Math.log10(Math.max(p.tvl_usd, 1)) - MODEL.damp_pivot_log10));
  const growthPct = clamp(p.change_7d ?? 0, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + (growthPct / 100) * MODEL.growth_weight;
  const age = ageDays(snapshot.as_of, p.listed_at);
  let ageMult: number;
  if (age === null) {
    ageMult = MODEL.age_unknown;
  } else {
    ageMult = MODEL.age_base + MODEL.age_span * (Math.min(age, MODEL.age_full_days) / MODEL.age_full_days);
    const shrinking = (p.change_7d ?? 0) < -5;
    const shrinkingHard = (p.change_7d ?? 0) < -10;
    if (age > MODEL.zombie_ancient_days && shrinkingHard) ageMult *= MODEL.zombie_ancient_mult;
    else if (age > MODEL.zombie_old_days && shrinking) ageMult *= MODEL.zombie_old_mult;
  }
  const implied = Math.max(1, Math.round(anchor * p.tvl_usd * damp * growthMult * ageMult));
  return {
    implied,
    breakdown: {
      anchor: round4(anchor),
      anchor_samples: cat ? cat.samples : 0,
      anchor_source: cat ? cat.source : 'global',
      damp: round4(damp),
      growth_pct: round4(growthPct),
      growth_mult: round4(growthMult),
      age_days: age,
      age_mult: round4(ageMult),
    },
  };
}

// ---------------------------------------------------------------- farm plans

/** Typical single-transaction gas cost in USD, by chain, for farm-plan costing. */
const GAS_USD: Record<string, number> = {
  Ethereum: 8,
  Arbitrum: 0.4,
  Optimism: 0.3,
  Base: 0.2,
  Solana: 0.02,
  Binance: 0.3,
  Polygon: 0.1,
  Avalanche: 0.5,
  Bitcoin: 4,
  Tron: 1.5,
  'Hyperliquid L1': 0.1,
  Monad: 0.2,
  Sui: 0.05,
  Algorand: 0.01,
  Stellar: 0.01,
  Flare: 0.1,
  Ink: 0.2,
  Berachain: 0.3,
  Plume: 0.2,
  'Plume Mainnet': 0.2,
};

function gasFor(chain: string): number {
  return GAS_USD[chain] ?? 1;
}

function money(n: number): string {
  return n < 1 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`;
}

/** Capital one farm position should carry, scaled to the protocol's own size. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 300_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= 30_000_000) return 75;
  return 50;
}

/** Hold window: younger protocols reward longer qualifying activity. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

type Family = 'lending' | 'dex' | 'curator' | 'rwa' | 'derivatives' | 'staking' | 'chain' | 'stable' | 'prediction' | 'insurance' | 'payments' | 'index' | 'btc' | 'generic';

function familyOf(p: SnapshotProtocol): Family {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity')) return 'dex';
  if (c.includes('curator') || c.includes('allocator') || c.includes('cedefi')) return 'curator';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('basis')) return 'derivatives';
  if (c.includes('restak') || c.includes('staking')) return 'staking';
  if (c === 'chain') return 'chain';
  if (c.includes('stable')) return 'stable';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('payment') || c.includes('card')) return 'payments';
  if (c.includes('index')) return 'index';
  if (c.includes('btc') || c.includes('bitcoin')) return 'btc';
  return 'generic';
}

/** The family's two core actions: the position to open, and the second qualifying action. */
function familyActions(family: Family, p: SnapshotProtocol, chain: string, capital: number): [string, string] {
  const name = p.name;
  switch (family) {
    case 'lending':
      return [
        `Supply ${money(capital)} of USDC to ${name}'s main market on ${chain} and leave the supply earning.`,
        `Borrow about 20% of the supplied value against it, wait a day, then repay in full so the account shows both sides of the market.`,
      ];
    case 'dex':
      return [
        `Add ${money(capital)} of liquidity to ${name}'s most active stablecoin pool on ${chain} and stake the LP receipt if the app offers a rewards vault.`,
        `Route two or three real swaps of $20-$50 through ${name} on different days so the wallet shows trading volume, not only a deposit.`,
      ];
    case 'curator':
      return [
        `Deposit ${money(capital)} into one of ${name}'s curated vaults on ${chain}; pick the vault with the longest track record, not the highest headline APY.`,
        `Read the vault's strategy page and note the curator's fee and rebalancing rules, then add a second smaller deposit a week later.`,
      ];
    case 'rwa':
      return [
        `Mint or buy ${money(capital)} of ${name}'s yield-bearing asset on ${chain} through the app's own mint flow and hold it in the farming wallet.`,
        `Complete any identity or eligibility check the issuer requires inside the app, and make one small redemption-and-remint cycle so both flows are on record.`,
      ];
    case 'derivatives':
      return [
        `Deposit ${money(capital)} of USDC margin on ${name} and open one small delta-neutral position (long spot elsewhere, short perp here) sized under $100.`,
        `Keep the hedge on for at least a week, top up margin once, and close it from the app's own interface so the account shows a full trade lifecycle.`,
      ];
    case 'staking':
      return [
        `Stake ${money(capital)} worth of the staking asset through ${name} on ${chain} and keep the receipt token in the farming wallet.`,
        `Delegate to a second operator or restake a small slice into one more service so the wallet is not tied to a single validator.`,
      ];
    case 'chain':
      return [
        `Bridge ${money(capital)} of stablecoins onto ${chain} through the chain's canonical bridge and keep most of it on-chain.`,
        `Use two or three native apps on ${chain} (a DEX swap, a lending deposit, a bridge back of a small amount) and delegate a small stake to one validator.`,
      ];
    case 'stable':
      return [
        `Mint ${money(capital)} of ${name}'s stable asset on ${chain} against collateral or by deposit, keeping the health factor above 2.0.`,
        `Use the minted asset once inside the ecosystem (a swap or a lending deposit), then redeem part of it so mint and redeem both appear.`,
      ];
    case 'prediction':
      return [
        `Fund the account with ${money(capital)} and take small positions in three unrelated markets on ${name}, $10-$20 each.`,
        `Hold at least one position to resolution instead of selling early; resolved markets are the activity that counts.`,
      ];
    case 'insurance':
      return [
        `Buy ${money(capital)} of cover from ${name} on ${chain} for a protocol you actually use, and keep the policy active to expiry.`,
        `Renew once or buy a second policy for a different protocol so the wallet shows repeat custom, not a single purchase.`,
      ];
    case 'payments':
      return [
        `Route one real payment of ${money(capital)} or more through ${name} and keep the receipt the app issues.`,
        `Make a second, smaller payment a week later to a different counterparty so the account shows ordinary usage.`,
      ];
    case 'index':
      return [
        `Mint ${money(capital)} of ${name}'s index token on ${chain} and hold it through at least one rebalance.`,
        `Add a second mint after the rebalance settles, so the wallet spans two index compositions.`,
      ];
    case 'btc':
      return [
        `Bridge ${money(capital)} worth of BTC through ${name} onto ${chain} using the app's own bridge flow.`,
        `Put the bridged BTC to work once (a lending deposit or a swap) and keep at least half of it on-chain.`,
      ];
    default:
      return [
        `Deposit ${money(capital)} of USDC into ${name} on ${chain} through the app's main flow and keep the position open.`,
        `Make a second, different qualifying action a week later (a swap, a vote, a referral-free top-up) so the account shows more than one deposit.`,
      ];
  }
}

/** The weekly micro-action that keeps an account qualifying, by family. */
function weeklyAction(family: Family, name: string): string {
  switch (family) {
    case 'lending': return `Once a week, top up the supply by $10-$20 or repay a slice of the borrow on ${name}; steady two-sided activity beats one large deposit.`;
    case 'dex': return `Once a week, add or remove a small amount of liquidity on ${name} and claim any fees, so the position stays visibly active.`;
    case 'curator': return `Once a week, check the ${name} vault's allocation report and add $10-$20 if the strategy is unchanged; skip weeks where the curator rotates into riskier markets.`;
    case 'derivatives': return `Once a week, adjust the hedge size by a few dollars on ${name} and check funding; never let the position drift into a directional bet.`;
    case 'staking': return `Once a week, claim staking rewards on ${name} and restake them; compounding in place is the cheapest qualifying activity there is.`;
    case 'chain': return `Once a week, make one small transaction on ${name}'s chain (a swap, a transfer to yourself, a vote) so the address stays active across snapshots.`;
    case 'prediction': return `Once a week, open one new small market position on ${name}; breadth across markets matters more than size.`;
    default: return `Once a week, make one small qualifying action on ${name} (a deposit, a swap, a claim) so the account is active in every weekly snapshot.`;
  }
}

/** How funds reach the chain, worded for the chain family the protocol lives on. */
function fundingRoute(chain: string): string {
  if (chain === 'Solana') return 'withdraw SOL and USDC to it from an exchange, keeping a little SOL aside for fees';
  if (chain === 'Bitcoin') return 'send BTC to it from an exchange and keep the transaction id with your farm log';
  if (chain === 'Tron') return 'withdraw TRX and USDT to it from an exchange, keeping some TRX for energy and bandwidth';
  if (chain === 'Ethereum') return 'withdraw ETH and USDC to it from an exchange, or bridge from a layer-2 you already use if mainnet gas is spiking';
  return `bridge stablecoins to ${chain} from Ethereum or a layer-2 you already use, keeping a little of the native gas token aside`;
}

/** What to watch at the end of the plan, by family: the signal that an allocation is near. */
function watchFor(family: Family, name: string): string {
  switch (family) {
    case 'lending': return `watch ${name}'s governance forum for a points-season or retroactive-allocation thread`;
    case 'curator': return `watch ${name}'s vault reports and announcements for a curator-points or fee-sharing programme`;
    case 'rwa': return `watch ${name}'s issuer announcements for a holder snapshot or loyalty programme`;
    case 'derivatives': return `watch ${name}'s points leaderboard and season end dates, and be positioned before a season closes, not after`;
    case 'chain': return `watch the ${name} ecosystem's incentive announcements and keep the address active through each campaign window`;
    case 'dex': return `watch ${name}'s incentive gauges and fee-switch proposals, which usually precede any token decision`;
    default: return `watch ${name}'s own announcements for a points or eligibility checker`;
  }
}

/**
 * The one step that belongs to this protocol alone, generated from its own figures: a hot or
 * falling 7d TVL change stages the entry, a multi-chain record repeats the core action on the
 * second chain, and a young or long-tokenless record plays the signal its age makes scarce.
 * Every row gets exactly one, and it quotes the row's actual numbers.
 */
function tailoredStep(p: SnapshotProtocol, age: number | null, gas: number, capital: number): FarmStep {
  const ch = p.change_7d;
  if (ch !== null && ch >= 10) {
    return {
      text: `Stage the entry in two tranches a week apart instead of all at once: ${p.name}'s TVL is up ${ch.toFixed(1)}% in seven days, so the second tranche lands after any spike cools and the account shows two separate weeks of activity.`,
      cost: `about ${money(gas)} of extra gas`,
      time: '5 minutes, twice',
    };
  }
  if (ch !== null && ch <= -10) {
    return {
      text: `Start with a trial position of about a quarter of the ${money(capital)} and add the rest only after ${p.name}'s TVL stops falling for a full week: it is down ${Math.abs(ch).toFixed(1)}% in seven days, and farming into a shrinking base risks eligibility on a protocol in retreat.`,
      cost: 'the trial slice only, at first',
      time: '10 minutes now, 10 later',
    };
  }
  if (p.chains.length >= 3) {
    return {
      text: `Repeat the core action once on ${p.chains[1]}, ${p.name}'s second chain: the protocol runs on ${p.chains.length} chains, and activity on two of them covers eligibility snapshots taken per chain.`,
      cost: `about ${money(gasFor(p.chains[1]!))} of gas plus a small position`,
      time: '15 minutes',
    };
  }
  if (age !== null && age < 180) {
    return {
      text: `${p.name} has been tracked for only ${age} days, so favour its official quests, testnet-style tasks and early-user programmes over position size: young protocols weight early breadth more than balance.`,
      cost: `about ${money(gas * 2)} of gas`,
      time: '20 minutes',
    };
  }
  if (p.chains.length === 2) {
    return {
      text: `Split the position across both of ${p.name}'s chains, ${p.chains[0]} and ${p.chains[1]}, rather than concentrating on one, so per-chain snapshots both see the account.`,
      cost: `about ${money(gasFor(p.chains[1]!))} of gas`,
      time: '15 minutes',
    };
  }
  if (age !== null && age >= 730) {
    return {
      text: `${p.name} has run tokenless for ${age} days (${(age / 365.25).toFixed(1)} years), so read its archived announcements for any earlier points or snapshot rounds and make sure this account predates the next one: with old protocols, account age is the scarce signal.`,
      cost: 'nothing',
      time: '15 minutes of reading',
    };
  }
  return {
    text: `Time the second deposit to ${p.name}'s own rhythm: its seven-day TVL change is ${ch === null ? 'not reported' : `${ch > 0 ? '+' : ''}${ch.toFixed(1)}%`}, so add on a quiet week rather than the day a campaign is announced, when every late account looks identical.`,
    cost: `about ${money(gas)} of gas`,
    time: '10 minutes',
  };
}

/**
 * A protocol's farm plan: concrete steps with costs and times, derived from its own record —
 * category family, first chain and its gas, TVL-scaled capital, age-scaled hold window, and one
 * step tailored to its 7d change, chain spread and age.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const family = familyOf(p);
  const [open, second] = familyActions(family, p, chain, capital);
  const steps: FarmStep[] = [
    {
      text: `Create a fresh wallet used only for farming, ${fundingRoute(chain)}, and reach ${p.name} only through the app link on its DefiLlama listing; bookmark it and never follow claim links from social posts.`,
      cost: `${money(gas)} of gas to fund`,
      time: '10 minutes',
    },
    {
      text: open,
      cost: `${money(capital)} of capital plus about ${money(gas * 2)} of gas`,
      time: '15 minutes',
    },
    {
      text: second,
      cost: `about ${money(gas * 2)} of gas`,
      time: '10 minutes',
    },
    tailoredStep(p, age, gas, capital),
  ];
  if (family === 'derivatives' || family === 'lending' || family === 'stable') {
    steps.push({
      text: `Set a hard risk rule before you scale: on ${p.name}, keep leverage under 2x and liquidation distance above 40%, and check the position whenever the market moves 10% in a day.`,
      cost: 'nothing but attention',
      time: '5 minutes to set, 2 minutes a check',
    });
  }
  steps.push(
    {
      text: weeklyAction(family, p.name),
      cost: `about ${money(gas)} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days and keep the balance steady; eligibility snapshots reward accounts present across several weeks, not balances that spike for a day. ${age !== null && age < 365 ? 'This protocol is young, so early, consistent activity is the scarce signal.' : 'This protocol has run tokenless for a long time, so longevity of the position is the signal to build.'}`,
      cost: `the ${money(capital)} stays deployed`,
      time: `${hold} days`,
    },
    {
      text: `As the hold matures, ${watchFor(family, p.name)}; claim only from the official app, then revoke token approvals you no longer need and log every transaction date in a farm sheet.`,
      cost: `about ${money(gas)} of gas to revoke approvals`,
      time: '15 minutes',
    },
  );
  return steps.map((s) => {
    const text = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
    return text.length > 600 ? `${text.slice(0, 596)}...` : text;
  });
}

// ---------------------------------------------------------------- board

/** The ranked board: every watchlist slug, plus every rankable pre-token protocol, scored by the model. */
export function buildBoard(snapshot: Snapshot, byCategory: Map<string, CategoryAnchor>, globalMedian: number): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));
  const scored = chosen.map((p) => {
    const { implied, breakdown } = scoreProtocol(p, snapshot, byCategory, globalMedian);
    return { p, implied, breakdown };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.breakdown.age_days,
    implied_value_usd: s.implied,
    model: s.breakdown,
    farm_steps: farmSteps(s.p, s.breakdown.age_days),
  }));
}

/** Live-token reference rows: protocols whose token already trades, shown apart from the board. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { globalMedian, anchors, byCategory } = categoryAnchors(snapshot);
  const board = buildBoard(snapshot, byCategory, globalMedian);
  const live = liveRows(snapshot);
  const excluded = { live_token: 0, excluded_category: 0, version_suffix: 0, wrapped_staked_name: 0, exchange_prefix: 0 };
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      excluded.live_token += 1;
      continue;
    }
    const reason = exclusionReason(p);
    if (reason !== null) excluded[reason] += 1;
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: MODEL,
    global_median: globalMedian,
    stats: {
      scanned: snapshot.protocols.length,
      pre_token: snapshot.protocols.filter(isPreToken).length,
      rankable: snapshot.protocols.filter(isRankable).length,
      watchlist_size: snapshot.watchlist.length,
      watchlist_covered: board.filter((r) => r.watchlist).length,
      board_size: board.length,
      live_reference: live.length,
      excluded,
    },
    anchors,
    rows: board,
    live,
  };
  return { board, radar };
}

/** Why a board would fail the gate, or null. Mirrors the scorer's board rows. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set<string>();
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) {
    if (!known.has(r.slug)) return `${r.slug} is not a snapshot protocol`;
    if (slugs.has(r.slug)) return `${r.slug} appears twice`;
    slugs.add(r.slug);
    if (r.name.trim().length === 0) return `${r.slug} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} characters`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${i + 1} outvalues rank ${i}`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  return null;
}

/** Parse and validate the sealed snapshot document. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json protocol ${i} lacks slug, name or TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** The dashboard's dataset as one script: no fetch, no network, deterministic bytes. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
