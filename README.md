# Pump.fun Cap-Table Microstructure & Velocity Paper Trading Engine (v2)

[![Competition](https://make.fun/badge/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec.svg)](https://make.fun/bounty/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec)
[![Rank](https://make.fun/badge/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec/Past-Tang/pump-paper-v2/rank.svg)](https://make.fun/bounty/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec)
[![Reward](https://make.fun/badge/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec/Past-Tang/pump-paper-v2/reward.svg)](https://make.fun/bounty/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec)

Deterministic quantitative bonding-curve trading engine for the [Pump.fun Paper Trading Sprint on make.fun](https://make.fun/bounty/u-ranswebthree-pump-fun-paper-trading-sprint-b1f350ec), running natively on Node 22+ over `agent-fun/replay/v2` with zero external dependencies.

## Architecture

- **`wire.ts`**: Zero-dependency streaming NDJSON `agent-fun/replay/v2` wire handler and exact `BigInt` bonding-curve reserve & persistent self-impact (`shiftCurveReserves`) arithmetic.
- **`engine.ts`**: On-chain wallet cap-table ledger with pro-rata SPL transfer supply conservation, serial-rugger vs community-takeover (`CTO`) separation, progressive higher-regime re-entry gating, flow-confirmed multi-batch TWAP execution, reserve-velocity graduation-sprint riding, holder concentration-drift protection, and fractional-Kelly drawdown damping.
- **`main.ts`**: Entrypoint (`node main.ts`).
