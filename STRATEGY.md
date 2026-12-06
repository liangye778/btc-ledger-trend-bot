# Strategy: confirmed-trend rider, BTC by default

## The scoring reality

Score = final BTC x (1 - worst drawdown). Two facts drive everything:

1. **Drawdown is forever.** The worst drawdown is the minimum of equity/peak over the
   whole run, so one bad dip early costs as much as one late. A strategy that churns
   in chop bleeds both ways: fees (0.3% per trade, 0.6% a round trip) and drawdown.
2. **The baseline momentum bot is terrible.** The kit's momentum baseline (buy 20% on
   every up candle, sell 100% on every down candle) scores **0.621 BTC** on the
   practice window: 440 trades, 0.232 BTC of fees, 21.2% worst drawdown, final
   0.788 BTC. Trading often on 15-minute candles loses; the fill lag (orders fill at
   the *next* candle's open) turns every whipsaw into a loss.

The practice window itself (2026-12-01 to 2026-12-04, 288 steps) is instructive:
ETH/SOL/RAY vs BTC are flat for ~2.5 days, then jump +7-10% in the last ~12 hours
as BTC falls faster than the alts in USD. A bot that trades the flat part loses;
a bot that catches the jump wins. The final window (2026-12-11 to 2026-12-14) is a
different three days, so the bot must not assume a jump is coming — it must sit in
BTC until a real trend proves itself, and then ride it.

## Rules

**Entry (per asset, 40% of total holdings).** All four must hold at the close:

- EMA(12) above EMA(48) by at least 0.3%, and the close above EMA(12) — trend
  alignment, not a one-candle spike.
- 12-candle (3h) return >= 2%, 24-candle (6h) return >= 4%, 48-candle (12h)
  return >= 3% — the move is sustained across three horizons, which flat-chop
  noise almost never satisfies (on the practice window's flat stretch, and on
  sign-flipped / flattened synthetic copies of it, this filter fires zero times).

**Exits (sell 100%).**

- EMA(12) crosses back below EMA(48), but only after holding at least 8 steps —
  the trend is genuinely over, not a one-candle wobble.
- Trailing stop: close 6% below the peak since entry — lets a winner run through
  normal pullbacks.
- Hard stop: close 3% below the entry fill price — caps the loss on a false breakout.

After an exit the asset rests 24 steps (6h) before it may re-enter, so a choppy
top cannot re-trigger entries again and again. No new buys are taken once an asset
has seen 280 lines: with 288 steps a later entry fills with only a few candles
left before the forced sale at the close, which cannot cover the 0.6% round-trip
fee. (This guard changes nothing on the practice window or any synthetic world —
no entry fires that late there — it only protects the unseen final window.)

**Position cap.** At most two assets held at once. Two 40% buys leave ~20% BTC;
a third 40% buy would be rejected by the replay for insufficient BTC, so the bot
never sends it (and never mistakes a rejected buy for a filled one).

## Backtest (exact replay of the harness engine, BigInt arithmetic)

| scenario | score | final BTC | worst DD | trades |
| --- | --- | --- | --- | --- |
| practice window | 1.022 | 1.039 | 1.68% | 2 |
| sign-flipped practice (alt downtrend) | 1.000 | 1.000 | 0.00% | 0 |
| half-volatility practice | 0.995 | 1.002 | 0.69% | 1 |
| 1.5x-volatility practice | 1.032 | 1.059 | 2.53% | 4 |
| flat-only (spike removed) | 1.000 | 1.000 | 0.00% | 0 |
| spike moved to mid-window | 1.014 | 1.032 | 1.72% | 4 |

For comparison on the practice window: hold = 1.000 (but 0 trades, so prize-ineligible),
momentum baseline = 0.621, buy-and-hold 30% in each asset = 1.050 (but that is a
single-window bet that loses ~5% in the sign-flipped world, where this bot stays flat).

The design trades a little practice-window upside for a much better worst case:
in every adverse synthetic world the bot is within ~0.5% of simply holding BTC,
while in a trending world it captures most of the move with only 2-5 trades.

## Implementation notes

- One file, `main.ts`, no imports, no network, no clock, no randomness: fully
  deterministic, so the grader's two runs agree byte for byte.
- The bot infers fills from the next candle: a pending order fills only if the
  asset's next line closes exactly 15 minutes later, at that candle's open.
  Entry price and peak are tracked from that fill open.
- Prices are compared as float64 pBTC values (far below 2^53), EMAs updated
  incrementally per candle, seeded at the first close.
