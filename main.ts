// BTC Ledger trend bot: confirmed-trend entries, wide trailing exits, BTC by default.
//
// Strategy (see STRATEGY.md for the full reasoning): the bot sits in BTC unless an
// asset shows a *sustained* uptrend against BTC, then buys 40% of total holdings and
// rides it with a wide trailing stop. Entries need four confirmations at once, so the
// flat chop that fills most 15-minute windows produces no trades at all:
//
//   - EMA(12) above EMA(48) by at least 0.3%, and the close above EMA(12);
//   - 12-candle return >= 2%, 24-candle return >= 4%, 48-candle return >= 3%.
//
// Exits: EMA(12) crossing back below EMA(48) (only after holding at least 8 steps),
// a 6% trailing stop below the peak since entry, or a 3% hard stop below the entry
// fill price. After an exit the asset rests for 24 steps before it may re-enter.
// At most two assets are held at once (two 40% buys leave ~20% BTC; a third buy
// would be rejected by the replay for insufficient BTC, so the bot never sends it).
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   - In: {"asset":"ETH","t":<close, ms>,"open":"...","high":"...","low":"...",
//          "close":"...","volume":"0"} — prices are decimal integer strings in pBTC
//     per whole unit; one line per asset per 15-minute step, in the order ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//     (N a whole number 20 to 100). Any other answer counts as a hold.
//   - Read lines until end of input, then exit.
//
// What the bot tracks, and only what the replay lets it know:
//   - An order decided on an asset's line fills at the open of that asset's next
//     candle (t + 15 minutes). So when the asset's next line closes at exactly
//     t + 15 minutes the order filled: a buy leaves it holding (entry price = that
//     candle's open), a sell of 100% leaves it holding none. When the next line is
//     later (the asset had no candle at the next step) the order was rejected and
//     nothing changed.
//   - Prices are kept as plain numbers (float64): pBTC values are far below 2^53,
//     so ratios and EMA updates are exact enough that two runs on the same candles
//     decide identically. No clock, no randomness, no network, no I/O besides
//     stdin/stdout — the bot is fully deterministic.
//
// Laid out like the kit's baselines: the grader runs `node /bot/main.ts` with this
// directory mounted at /bot. One file, no import, erasable TypeScript (node 22 runs
// it as it is). Lines are split on "\n" alone; every line read is answered, an
// empty one or one it cannot read with a hold.

const STEP_MS = 15 * 60_000;
const FAST = 12;
const SLOW = 48;
const BUY_PCT = 40;
const EMA_MARGIN = 1.003; // fast EMA must clear slow EMA by 0.3%
const RET_12 = 0.02; // 12-candle (3h) return needed
const RET_24 = 0.04; // 24-candle (6h) return needed
const RET_48 = 0.03; // 48-candle (12h) return needed
const TRAIL = 0.06; // trailing stop: 6% below the peak since entry
const STOP = 0.03; // hard stop: 3% below the entry fill price
const MIN_HOLD = 8; // steps before an EMA-cross exit may fire
const COOLDOWN = 24; // steps to rest an asset after an exit
const MAX_ENTRY_STEP = 280; // no new buys once an asset has seen 280 lines:
// with 288 steps a later entry fills with only a few candles left before the
// forced sale at the close, which cannot cover the 0.6% round-trip fee.
const MAX_POSITIONS = 2; // at most two 40% buys (a third would be rejected)
const HOLD = { action: 'hold' } as const;

/** One asset's view: its close history, EMA state, and position state. */
interface AssetView {
  closes: number[];
  emaFast: number | null;
  emaSlow: number | null;
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number } | null;
  entry: number | null; // fill price (open of the fill candle), pBTC
  peak: number | null; // highest close/open seen while holding, pBTC
  holdSince: number; // per-asset line index at which the fill happened
  lastExit: number; // per-asset line index of the last exit fill
  seen: number; // per-asset line index (0-based) of the line being answered
}

const views = new Map<string, AssetView>();

function viewOf(asset: string): AssetView {
  let v = views.get(asset);
  if (v === undefined) {
    v = {
      closes: [],
      emaFast: null,
      emaSlow: null,
      held: false,
      pending: null,
      entry: null,
      peak: null,
      holdSince: 0,
      lastExit: -1e9,
      seen: 0,
    };
    views.set(asset, v);
  }
  return v;
}

/** How many assets are held or have a buy still waiting to fill. */
function openPositions(): number {
  let n = 0;
  for (const v of views.values()) {
    if (v.held) n += 1;
    else if (v.pending !== null && v.pending.side === 'buy') n += 1;
  }
  return n;
}

function ret(closes: number[], n: number): number {
  if (closes.length <= n) return -Infinity;
  return closes[closes.length - 1] / closes[closes.length - 1 - n] - 1;
}

/**
 * The decision for one candle line. A line it cannot read (not JSON, a price that
 * is not a U64 decimal of at most 20 digits) is answered hold, so it stays in
 * lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const v = viewOf(asset);
  const step = v.seen;
  v.seen += 1;

  // The order decided on this asset's previous line filled at this candle's open
  // only when this is the very next step; otherwise it was rejected (no candle).
  if (v.pending !== null) {
    if ((t as number) === v.pending.t + STEP_MS) {
      if (v.pending.side === 'buy') {
        v.held = true;
        v.entry = Number(open);
        v.peak = Number(open);
        v.holdSince = step;
      } else {
        v.held = false;
        v.entry = null;
        v.peak = null;
        v.lastExit = step;
      }
    }
    v.pending = null;
  }

  const closePx = Number(close);
  v.closes.push(closePx);
  const kFast = 2 / (FAST + 1);
  const kSlow = 2 / (SLOW + 1);
  v.emaFast = v.emaFast === null ? closePx : closePx * kFast + v.emaFast * (1 - kFast);
  v.emaSlow = v.emaSlow === null ? closePx : closePx * kSlow + v.emaSlow * (1 - kSlow);

  if (v.closes.length < SLOW + 2) return HOLD;
  const ef = v.emaFast;
  const es = v.emaSlow;

  if (v.held) {
    if (v.peak !== null && closePx > v.peak) v.peak = closePx;
    // EMA cross back down, only after the minimum hold: the trend is over.
    if (step - v.holdSince >= MIN_HOLD && ef < es) {
      v.pending = { side: 'sell', t: t as number };
      return { action: 'sell', pct: 100 };
    }
    // Trailing stop below the peak since entry.
    if (v.peak !== null && closePx < v.peak * (1 - TRAIL)) {
      v.pending = { side: 'sell', t: t as number };
      return { action: 'sell', pct: 100 };
    }
    // Hard stop below the entry fill price.
    if (v.entry !== null && closePx < v.entry * (1 - STOP)) {
      v.pending = { side: 'sell', t: t as number };
      return { action: 'sell', pct: 100 };
    }
    return HOLD;
  }

  // Not holding: enter only on a sustained, confirmed uptrend.
  if (step - v.lastExit < COOLDOWN) return HOLD;
  if (step >= MAX_ENTRY_STEP) return HOLD;
  if (openPositions() >= MAX_POSITIONS) return HOLD;
  if (!(ef > es * EMA_MARGIN && closePx > ef)) return HOLD;
  if (ret(v.closes, 12) < RET_12) return HOLD;
  if (ret(v.closes, 24) < RET_24) return HOLD;
  if (ret(v.closes, 48) < RET_48) return HOLD;
  v.pending = { side: 'buy', t: t as number };
  return { action: 'buy', pct: BUY_PCT };
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and a
 * last line with no newline is yielded too. Each is answered before the next is
 * read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
