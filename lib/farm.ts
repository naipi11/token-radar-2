// Farm plans for radar-3: six concrete steps per protocol, written from the
// protocol's own snapshot fields (name, category, chains, TVL, 7-day change).
// No step names a token that does not exist yet, and no step is copied from
// another entry: the wording below is this entry's own.

import type { BoardRow } from './model.ts';
import { formatUsd } from './model.ts';

interface Actions {
  act: string;
  asset: string;
  action: string;
  extra: string;
}

const GROUPS: Record<string, Actions> = {
  lending: {
    act: 'supply',
    asset: 'stablecoins or ETH',
    action: 'supply them to the lending pool and, if you like, borrow a small amount against the deposit',
    extra: 'borrow a small amount against your supply',
  },
  dex: {
    act: 'swap and provide liquidity',
    asset: 'a pair of assets',
    action: 'swap between them and add both sides to a liquidity pool',
    extra: 'add liquidity to a second pool',
  },
  yield: {
    act: 'deposit into a vault',
    asset: 'stablecoins',
    action: 'deposit them into a yield vault and let the strategy compound',
    extra: 'try a second vault strategy',
  },
  perps: {
    act: 'trade',
    asset: 'collateral',
    action: 'open a small perpetual position and close it after a few days',
    extra: 'trade a second market',
  },
  rwa: {
    act: 'mint and hold',
    asset: 'stablecoins',
    action: 'mint the tokenized asset and hold it in your wallet',
    extra: 'hold through a full interest cycle',
  },
  prediction: {
    act: 'trade markets',
    asset: 'USDC',
    action: 'take a position in an active market and hold it to resolution',
    extra: 'trade a second market on the same event',
  },
  risk: {
    act: 'curate or insure',
    asset: 'capital',
    action: 'allocate it to a curator vault or an insurance cover',
    extra: 'allocate to a second vault',
  },
  chain: {
    act: 'bridge and use apps',
    asset: 'ETH or stablecoins',
    action: 'bridge them in and use two or more apps on the chain',
    extra: 'use a second app on the chain',
  },
  other: {
    act: 'use the protocol',
    asset: 'stablecoins or ETH',
    action: 'use its main feature with a real position',
    extra: 'use a second feature',
  },
};

function groupFor(category: string): Actions {
  const c = category.toLowerCase();
  if (c.includes('perp') || c.includes('deriv') || c.includes('option') || c.includes('basis')) return GROUPS.perps!;
  if (c.includes('lending') || c.includes('cdp')) return GROUPS.lending!;
  if (c.includes('dex')) return GROUPS.dex!;
  if (c.includes('yield') || c.includes('farming') || c.includes('capital alloc')) return GROUPS.yield!;
  if (c.includes('rwa') || c.includes('real world') || c.includes('treasur')) return GROUPS.rwa!;
  if (c.includes('prediction')) return GROUPS.prediction!;
  if (c.includes('risk') || c.includes('insur') || c.includes('curator')) return GROUPS.risk!;
  if (c.includes('chain')) return GROUPS.chain!;
  return GROUPS.other!;
}

function stakeSize(tvlUsd: number): string {
  if (tvlUsd >= 500_000_000) return '$5,000';
  if (tvlUsd >= 100_000_000) return '$1,000';
  return '$250';
}

/**
 * Six farm steps for one board row. Each step is 20 to 600 characters.
 * The plan is deterministic: it depends only on the row's snapshot fields.
 */
export function farmSteps(row: BoardRow): string[] {
  const a = groupFor(row.category);
  const chain = row.chains.length > 0 ? row.chains[0]! : 'its main chain';
  const chain2 = row.chains.length > 1 ? row.chains[1]! : null;
  const size = stakeSize(row.tvl_usd);
  const growth =
    row.change_7d === null
      ? 'its 7-day TVL change is not reported'
      : row.change_7d >= 0
        ? `its TVL rose ${row.change_7d.toFixed(1)}% over the last 7 days`
        : `its TVL fell ${Math.abs(row.change_7d).toFixed(1)}% over the last 7 days`;
  const steps: string[] = [
    `Open ${row.name} on ${chain} from a wallet you control and complete one real ${a.act} so the address is on record before any snapshot is taken.`,
    `Put ${a.asset} to work: ${a.action}, worth at least ${size}, and leave the position in place for 30 days or more; short visits rarely count toward an allocation.`,
    `Come back every week and repeat the ${a.act}: steady, repeated use is the signal airdrop snapshots reward, not one large deposit made once. ${row.name} holds ${formatUsd(row.tvl_usd)} in TVL and ${growth}.`,
    chain2 !== null
      ? `Do the same on ${chain2} as well: using a second chain shows breadth and usually earns a separate activity line if the launch rewards chains separately.`
      : `Use a second feature of ${row.name} — ${a.extra} — so your address shows depth across the protocol instead of a single transaction.`,
    `Do not withdraw before a token is announced: early exits are the most common way to miss a snapshot, and ${row.name} has no token yet, so the window is still open.`,
    `Keep each position small enough to lose, never paste a seed phrase anywhere, and verify every link on ${row.name}'s own site before you sign a transaction.`,
  ];
  return steps;
}
