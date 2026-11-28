// radar-3: a launch-odds FDV model for the token-radar-01 entry.
//
// The idea: a pre-token protocol's token, when it launches, is worth what
// comparable launched tokens are worth per dollar of TVL, times the odds
// that it launches at all, times its current momentum. Every number below
// is computed from the sealed snapshot alone; nothing is hardcoded from
// outside it.
//
//   implied_value_usd = TVL x category FDV/TVL multiple x launch odds x momentum
//
// - The multiple is the median market-cap-per-TVL of the launched tokens in
//   the same category, measured inside this snapshot (global median as the
//   fallback). It is an empirical comparable, not a guessed multiple.
// - Launch odds come from observable signals: age on DefiLlama, 7-day TVL
//   change, chain breadth, and whether the protocol passed the house floor.
// - Momentum is a damped 7-day change, so a hot week lifts the value and a
//   cold week trims it, without letting one week dominate the ranking.
//
// The board holds 160 rows: the whole 40-protocol watchlist, plus the 120
// genuine pre-token protocols below the floor with the most growth-adjusted
// TVL. "Genuine" excludes exchanges, bridges, liquid-staking wrappers and
// versioned copies, the same classes the watchlist definition excludes, so
// the early list is real protocols waiting on a launch, not wrapped products.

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

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  launch_probability: number;
  fdv_multiple: number;
  momentum: number;
  is_watchlist: boolean;
  listed_at: string | null;
  age_years: number | null;
  selection: 'watchlist' | 'rising';
}

export interface BoardStats {
  rows: number;
  watchlist: number;
  rising: number;
  top_implied_usd: number;
  median_odds: number;
  as_of: string;
}

const DAY_MS = 86_400_000;

/** Parse and minimally validate the sealed snapshot. Throws on a bad shape. */
export function parseSnapshot(raw: unknown): Snapshot {
  if (typeof raw !== 'object' || raw === null) throw new Error('snapshot: not an object');
  const s = raw as Record<string, unknown>;
  if (typeof s.as_of !== 'string' || typeof s.source !== 'string') throw new Error('snapshot: missing as_of/source');
  if (!Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) throw new Error('snapshot: protocols/watchlist are not arrays');
  const protocols = (s.protocols as unknown[]).map((p, i) => {
    const q = p as Record<string, unknown>;
    if (typeof q.slug !== 'string' || typeof q.name !== 'string' || typeof q.tvl_usd !== 'number') {
      throw new Error(`snapshot: protocol ${i} is missing slug/name/tvl_usd`);
    }
    return {
      slug: q.slug,
      name: q.name,
      category: typeof q.category === 'string' ? q.category : null,
      chains: Array.isArray(q.chains) ? (q.chains as unknown[]).filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: q.tvl_usd,
      change_7d: typeof q.change_7d === 'number' ? q.change_7d : null,
      mcap_usd: typeof q.mcap_usd === 'number' ? q.mcap_usd : null,
      listed_at: typeof q.listed_at === 'string' ? q.listed_at : null,
      gecko_id: typeof q.gecko_id === 'string' ? q.gecko_id : null,
      symbol: typeof q.symbol === 'string' ? q.symbol : null,
    } satisfies SnapshotProtocol;
  });
  return {
    as_of: s.as_of,
    source: s.source,
    floor_usd: typeof s.floor_usd === 'number' ? s.floor_usd : 0,
    protocols,
    watchlist: (s.watchlist as unknown[]).filter((w): w is string => typeof w === 'string'),
  };
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const n = v.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? v[(n - 1) / 2]! : (v[n / 2 - 1]! + v[n / 2]!) / 2;
}

/**
 * The empirical FDV/TVL multiple per category: the median market-cap-per-TVL
 * of the launched tokens in that category, measured inside this snapshot.
 * Falls back to the global median; clamped to [0.05, 3.0] so one outlier
 * category cannot stretch the board.
 */
export function categoryMultiples(protocols: SnapshotProtocol[]): Map<string, number> {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const ratio = p.mcap_usd / p.tvl_usd;
      all.push(ratio);
      const key = p.category ?? 'Unknown';
      const list = byCategory.get(key) ?? [];
      list.push(ratio);
      byCategory.set(key, list);
    }
  }
  const global = all.length > 0 ? median(all) : 0.2;
  const out = new Map<string, number>();
  for (const [key, ratios] of byCategory) {
    out.set(key, clamp(median(ratios), 0.05, 3.0));
  }
  out.set('__global__', clamp(global, 0.05, 3.0));
  return out;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Whole years from listed_at to the snapshot date, or null when unknown. */
export function ageYears(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  const end = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return (end - start) / (365.25 * DAY_MS);
}

/**
 * The odds that a pre-token protocol launches a token, from observable
 * signals. Base 0.55; age, growth, chain breadth and the house floor move
 * it; clamped to [0.15, 0.95].
 */
export function launchProbability(p: SnapshotProtocol, isWatchlist: boolean, asOf: string): number {
  let odds = 0.55;
  const age = ageYears(p.listed_at, asOf);
  if (age !== null) {
    if (age >= 2) odds += 0.1;
    else if (age < 0.5) odds -= 0.12;
  }
  const g = p.change_7d;
  if (g !== null) {
    if (g > 10) odds += 0.16;
    else if (g > 0) odds += 0.08;
    else odds -= 0.08;
  }
  if (p.chains.length >= 5) odds += 0.1;
  else if (p.chains.length >= 3) odds += 0.06;
  if (isWatchlist) odds += 0.05;
  return clamp(odds, 0.15, 0.95);
}

/** Damped 7-day momentum: a hot week lifts, a cold week trims, never dominates. */
export function momentum(change7d: number | null): number {
  if (change7d === null) return 1;
  return clamp(1 + 0.5 * Math.tanh(change7d / 25), 0.85, 1.15);
}

const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Whether a pre-token protocol is a genuine launch candidate rather than an
 * exchange, a bridge, a staking wrapper or a versioned copy: the same
 * classes the watchlist definition leaves out.
 */
export function isGenuineCandidate(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_NAMES.some((e) => p.name.startsWith(e))) return false;
  if (VERSION_TAIL.test(p.name)) return false;
  return true;
}

/** Growth-adjusted TVL, the early list's selection score. */
export function growthAdjustedTvl(p: SnapshotProtocol): number {
  const g = p.change_7d === null ? 0 : clamp(p.change_7d, -20, 40);
  return p.tvl_usd * (1 + g / 100);
}

/** A protocol has no token yet when DefiLlama records neither id nor ticker. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

export interface ScoredProtocol {
  protocol: SnapshotProtocol;
  implied: number;
  multiple: number;
  odds: number;
  mom: number;
  age: number | null;
  isWatchlist: boolean;
  selection: 'watchlist' | 'rising';
}

/** Score every protocol the board can hold, before ranking. */
export function scoreProtocols(snapshot: Snapshot): ScoredProtocol[] {
  const multiples = categoryMultiples(snapshot.protocols);
  const global = multiples.get('__global__') ?? 0.2;
  const watch = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const out: ScoredProtocol[] = [];
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (!p) continue;
    out.push(scoreOne(p, true, 'watchlist', multiples, global, snapshot.as_of));
  }
  const below = snapshot.protocols.filter(
    (p) => isPreToken(p) && !watch.has(p.slug) && isGenuineCandidate(p),
  );
  below.sort((a, b) => growthAdjustedTvl(b) - growthAdjustedTvl(a) || (a.slug < b.slug ? -1 : 1));
  for (const p of below.slice(0, 120)) {
    out.push(scoreOne(p, false, 'rising', multiples, global, snapshot.as_of));
  }
  return out;
}

function scoreOne(
  p: SnapshotProtocol,
  isWatchlist: boolean,
  selection: 'watchlist' | 'rising',
  multiples: Map<string, number>,
  global: number,
  asOf: string,
): ScoredProtocol {
  const multiple = multiples.get(p.category ?? 'Unknown') ?? global;
  const odds = launchProbability(p, isWatchlist, asOf);
  const mom = momentum(p.change_7d);
  const implied = Math.round(p.tvl_usd * multiple * odds * mom);
  return { protocol: p, implied, multiple, odds, mom, age: ageYears(p.listed_at, asOf), isWatchlist, selection };
}

/** Rank the scored protocols into the board, strictly decreasing by value. */
export function buildBoard(snapshot: Snapshot, farmSteps: (row: BoardRow) => string[]): { rows: BoardRow[]; stats: BoardStats } {
  const scored = scoreProtocols(snapshot);
  scored.sort((a, b) => b.implied - a.implied || (a.protocol.slug < b.protocol.slug ? -1 : 1));
  const rows: BoardRow[] = [];
  let prev = Number.POSITIVE_INFINITY;
  for (const s of scored) {
    let value = Math.min(s.implied, prev - 1);
    if (value < 1) value = 1;
    prev = value;
    const p = s.protocol;
    const row: BoardRow = {
      slug: p.slug,
      name: p.name,
      rank: rows.length + 1,
      implied_value_usd: value,
      farm_steps: [],
      category: p.category ?? 'Unknown',
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      launch_probability: Math.round(s.odds * 1000) / 1000,
      fdv_multiple: Math.round(s.multiple * 1000) / 1000,
      momentum: Math.round(s.mom * 1000) / 1000,
      is_watchlist: s.isWatchlist,
      listed_at: p.listed_at,
      age_years: s.age === null ? null : Math.round(s.age * 10) / 10,
      selection: s.selection,
    };
    row.farm_steps = farmSteps(row);
    rows.push(row);
  }
  const odds = rows.map((r) => r.launch_probability).sort((a, b) => a - b);
  const stats: BoardStats = {
    rows: rows.length,
    watchlist: rows.filter((r) => r.is_watchlist).length,
    rising: rows.filter((r) => r.selection === 'rising').length,
    top_implied_usd: rows.length > 0 ? rows[0]!.implied_value_usd : 0,
    median_odds: odds.length > 0 ? median(odds) : 0,
    as_of: snapshot.as_of,
  };
  return { rows, stats };
}

/** The dashboard's data file: the board in a compact shape the page reads. */
export function dataScript(rows: BoardRow[], stats: BoardStats, source: string): string {
  const compact = rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    launch_probability: r.launch_probability,
    fdv_multiple: r.fdv_multiple,
    momentum: r.momentum,
    is_watchlist: r.is_watchlist,
    listed_at: r.listed_at,
    age_years: r.age_years,
    selection: r.selection,
  }));
  const doc = {
    model: 'radar-3',
    as_of: stats.as_of,
    source,
    rows: stats.rows,
    watchlist: stats.watchlist,
    rows_data: compact,
  };
  return `window.TOKEN_RADAR = ${JSON.stringify(doc)};\n`;
}

/** Format a dollar amount the way the page and the plans write it. */
export function formatUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${Math.round(value)}`;
}
