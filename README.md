# btc-ledger-trend-bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/liangye778/btc-ledger-trend-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/liangye778/btc-ledger-trend-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A confirmed-trend trading bot for make.fun's "BTC Ledger: Trade 14 Assets, Keep the Most BTC" bounty. It starts with 1 BTC of paper money, trades ETH, SOL and RAY against BTC on 15-minute candles, and is scored on final BTC x (1 - worst drawdown).

The bot sits in BTC by default and only buys when an asset shows a sustained uptrend against BTC (EMA 12 above EMA 48, plus 12/24/48-candle returns of at least 2%/4%/3%). It exits on an EMA cross back down, a 6% trailing stop, or a 3% hard stop. See [STRATEGY.md](STRATEGY.md) for the full reasoning and backtest numbers: 1.022 score on the practice window with only 2 trades, and 1.000 (flat, no trades) in a sign-flipped downtrend world.

## Run it

```sh
node main.ts
```

The bot reads one JSON candle line per line on stdin and writes exactly one JSON decision line per line on stdout (`{"action":"hold"}`, `{"action":"buy","pct":40}`, or `{"action":"sell","pct":100}`), then exits at end of input. No dependencies, no network, no randomness — fully deterministic.

---

<sub>Entered on [make.fun](https://make.fun/?ref=0b7be4kx&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
