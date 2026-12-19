// Entrypoint for Pump.fun Cap-Table Microstructure & Velocity Paper Trading Engine (v1).

import { BASE_QUANT_PARAMS, buildQuantEngine, type QuantParams } from './engine.ts';
import { runWireLoop } from './wire.ts';

const ACTIVE_PARAMS: QuantParams = {
  ...BASE_QUANT_PARAMS,
  minEntryRqSol: 18,
  maxEntryRqSol: 62,
  reentryMinStepRqSol: 9.0,
  reentryMinNet30Sol: -0.5,
  gradMinRqSol: 52,
  gradMinVelocitySol: 6.0,
  gradSprintTrailFrac: 0.09,
  basePositionTargetSol: 3.60,
  entryMaxSlipBps: 700,
  twapMaxSlipBps: 900,
  probeMaxSlipBps: 500,
  holderRetentionFloor: 0.90,
  driftTightStopFrac: 0.08,
  maxKellyScale: 1.45,
  ddDamperStart: 0.05,
  ddHardStop: 0.30,
};

async function startReplayBot(): Promise<void> {
  const engine = buildQuantEngine(ACTIVE_PARAMS);
  await runWireLoop(engine);
}

startReplayBot().catch((err: unknown) => {
  const msg = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`Fatal replay bot error: ${msg}\n`);
  process.exit(1);
});
