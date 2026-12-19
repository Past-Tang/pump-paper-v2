// On-chain wallet cap-table microstructure, CTO separation, and progressive higher-regime engine (v1).

import {
  computeNetBuyCurveQuote,
  computeReserveBuyCap,
  estimateNetCloseLamports,
  shiftCurveReserves,
  TEN_THOUSAND_BPS,
  type BatchPacket,
  type CurveReserves,
  type HelloPacket,
  type OutboundOrderWire,
  type ReplayBotHandler,
} from './wire.ts';

export interface QuantParams {
  readonly minCurveAgeSlots: number;
  readonly minEntryRqSol: number;
  readonly maxEntryRqSol: number;
  readonly minCurveTrades: number;
  readonly maxInsiderSupplyFrac: number;
  readonly ctoMaxInsiderFrac: number;
  readonly deployerMaxInsiderFrac: number;
  readonly minOverhangRatio: number;
  readonly maxOverhangRatio: number;
  readonly minActiveHolders: number;
  readonly holdersPerReserveSol: number;
  readonly maxLargestHolderFrac: number;
  readonly maxTopTenHolderFrac: number;
  readonly minTwoWayTurnover: number;
  readonly peakWindowSlots: number;
  readonly minWindowTradeCount: number;
  readonly maxElapsedFromPeakSlots: number;
  readonly minPullbackFrac: number;
  readonly maxPullbackFrac: number;
  readonly minNet60StandardSol: number;
  readonly minNet60HolderRewardSol: number;
  readonly reentryMinStepRqSol: number;
  readonly reentryMinNet30Sol: number;
  readonly microFlowWindowTicks: number;
  readonly minMicroBuyCount: number;
  readonly minMicroUniqueBuyers: number;
  readonly minMicroNetInflowSol: number;
  readonly basePositionTargetSol: number;
  readonly maxKellyScale: number;
  readonly ddDamperStart: number;
  readonly ddHardStop: number;
  readonly twapMaxSlots: number;
  readonly twapUpperBandFrac: number;
  readonly twapLowerBandFrac: number;
  readonly entryMaxSlipBps: number;
  readonly twapMaxSlipBps: number;
  readonly probeMaxSlipBps: number;
  readonly baseTakeProfitFrac: number;
  readonly baseStopLossFrac: number;
  readonly holderRetentionFloor: number;
  readonly driftTightStopFrac: number;
  readonly baseTrailArmFrac: number;
  readonly baseTrailDropFrac: number;
  readonly tightTrailDropFrac: number;
  readonly ceilingRqThresholdSol: number;
  readonly ceilingTrailDropFrac: number;
  readonly gradVelocityWindowSlots: number;
  readonly gradMinRqSol: number;
  readonly gradMinVelocitySol: number;
  readonly gradSprintTrailFrac: number;
  readonly maxPositionHoldSlots: number;
  readonly maxIdleSlots: number;
  readonly postWinCooldownSlots: number;
  readonly postStopCooldownSlots: number;
  readonly guardrailCoinGoal: number;
  readonly guardrailHorizonSec: number;
  readonly probeMinSlotFlowSol: number;
  readonly probeMinHolderCount: number;
}

export const BASE_QUANT_PARAMS: QuantParams = {
  minCurveAgeSlots: 35,
  minEntryRqSol: 18,
  maxEntryRqSol: 62,
  minCurveTrades: 50,
  maxInsiderSupplyFrac: 0.16,
  ctoMaxInsiderFrac: 0.05,
  deployerMaxInsiderFrac: 0.02,
  minOverhangRatio: 0.92,
  maxOverhangRatio: 1.45,
  minActiveHolders: 36,
  holdersPerReserveSol: 1.6,
  maxLargestHolderFrac: 0.12,
  maxTopTenHolderFrac: 0.45,
  minTwoWayTurnover: 0.50,
  peakWindowSlots: 200,
  minWindowTradeCount: 20,
  maxElapsedFromPeakSlots: 90,
  minPullbackFrac: 0.12,
  maxPullbackFrac: 0.31,
  minNet60StandardSol: 1.0,
  minNet60HolderRewardSol: -8.0,
  reentryMinStepRqSol: 9.0,
  reentryMinNet30Sol: -0.5,
  microFlowWindowTicks: 5,
  minMicroBuyCount: 3,
  minMicroUniqueBuyers: 3,
  minMicroNetInflowSol: 0.35,
  basePositionTargetSol: 3.60,
  maxKellyScale: 1.45,
  ddDamperStart: 0.05,
  ddHardStop: 0.30,
  twapMaxSlots: 25,
  twapUpperBandFrac: 0.12,
  twapLowerBandFrac: 0.03,
  entryMaxSlipBps: 700,
  twapMaxSlipBps: 900,
  probeMaxSlipBps: 500,
  baseTakeProfitFrac: 0.38,
  baseStopLossFrac: 0.13,
  holderRetentionFloor: 0.90,
  driftTightStopFrac: 0.08,
  baseTrailArmFrac: 0.14,
  baseTrailDropFrac: 0.08,
  tightTrailDropFrac: 0.06,
  ceilingRqThresholdSol: 64,
  ceilingTrailDropFrac: 0.05,
  gradVelocityWindowSlots: 25,
  gradMinRqSol: 52,
  gradMinVelocitySol: 6.0,
  gradSprintTrailFrac: 0.09,
  maxPositionHoldSlots: 240,
  maxIdleSlots: 60,
  postWinCooldownSlots: 55,
  postStopCooldownSlots: 300,
  guardrailCoinGoal: 22,
  guardrailHorizonSec: 16_200,
  probeMinSlotFlowSol: 0.10,
  probeMinHolderCount: 30,
};

interface TapeSample {
  readonly slot: number;
  readonly isBuy: boolean;
  readonly solAmt: number;
  readonly trader: string;
  readonly spotPrice: number;
  readonly rqSol: number;
}

interface CurveCapTable {
  readonly mint: string;
  readonly creator: string;
  readonly birthSlot: number;
  readonly holderRewardFlag: boolean;
  readonly initialRealTokens: bigint;
  vq: bigint;
  vt: bigint;
  rq: bigint;
  rt: bigint;
  botQuoteOffset: bigint;
  botTokenOffset: bigint;
  obsProtBps: bigint;
  obsCreaBps: bigint;
  walletTokens: Map<string, number>;
  walletCostSol: Map<string, number>;
  earlyInsiders: Set<string>;
  sumHeldTokens: number;
  sumHeldCostSol: number;
  sumInsiderTokens: number;
  grossBuySol: number;
  grossSellSol: number;
  highWaterRqSol: number;
  hadEarlyCollapse: boolean;
  graduated: boolean;
  lastActiveSlot: number;
  tape: TapeSample[];
  cooldownUntilSlot: number;
  stopLossHits: number;
  profitableExits: number;
  highestFilledEntryRqSol: number;
}

interface LiveHolding {
  readonly decisionSlot: number;
  readonly refEntryPrice: number;
  readonly plannedEntryRqSol: number;
  readonly entryHolderCount: number;
  readonly desiredSpendSol: number;
  readonly probeTrade: boolean;
  openingFillSlot: number;
  highWaterNetValSol: number;
  dispatchedSpendSol: number;
  accumCostSol: number;
  accumProceedsSol: number;
  twapClosed: boolean;
  hitStop: boolean;
}

export function buildQuantEngine(params: QuantParams = BASE_QUANT_PARAMS): ReplayBotHandler {
  let helloCfg!: HelloPacket;
  let initialBankrollSol = 10.0;
  let equityHighWaterSol = 10.0;
  let perOrderTxFee = 105_000n;
  let fallbackProtBps = 95n;
  let fallbackCreaBps = 30n;

  const ledgers = new Map<string, CurveCapTable>();
  const activeHoldings = new Map<string, LiveHolding>();
  const inflightOrders = new Map<string, OutboundOrderWire>();
  const creatorCollapses = new Map<string, number>();
  const creatorDeployCount = new Map<string, number>();
  const qualifiedGuardrailMints = new Set<string>();
  const openTripSpendLamp = new Map<string, bigint>();

  let orderIdCounter = 1;
  let windowStartUnix: number | null = null;
  let latestSeenUnix: number | null = null;

  const allocOrderId = (): string => `v${orderIdCounter++}`;

  const projectReserves = (ct: CurveCapTable): CurveReserves =>
    shiftCurveReserves({ vq: ct.vq, vt: ct.vt, rq: ct.rq, rt: ct.rt }, ct.botQuoteOffset, ct.botTokenOffset);

  return {
    handleHello(pkt: HelloPacket): void {
      helloCfg = pkt;
      initialBankrollSol = Number(BigInt(pkt.capital.lamports)) / 1e9;
      equityHighWaterSol = initialBankrollSol;
      perOrderTxFee = BigInt(pkt.fees.base_fee_lamports) + BigInt(pkt.fees.priority_fee_lamports);
      fallbackProtBps = BigInt(pkt.fees.protocol_bps_fallback);
      fallbackCreaBps = BigInt(pkt.fees.creator_bps_fallback);
    },

    handleBatch(batch: BatchPacket): OutboundOrderWire[] {
      const slotNow = batch.slot;
      const settledPos = new Map<string, { qty: bigint; basis: bigint }>();
      for (const p of batch.account.positions) {
        const qty = BigInt(p.token_amount);
        if (qty > 0n) settledPos.set(p.mint, { qty, basis: BigInt(p.cost_lamports) });
      }
      const settledCashLamp = BigInt(batch.account.cash_lamports);

      // 1. Reconcile fill resolutions and update persistent self-impact curve offsets
      for (const fill of batch.fills) {
        inflightOrders.delete(fill.client_id);
        const ct = ledgers.get(fill.mint);
        const pBps = ct ? ct.obsProtBps : fallbackProtBps;
        const cBps = ct ? ct.obsCreaBps : fallbackCreaBps;
        const netFeeComplement = TEN_THOUSAND_BPS - pBps - cBps;
        if (fill.status === 'filled') {
          const quoteLamp = BigInt(fill.quote_lamports);
          const tokQty = BigInt(fill.token_amount);
          if (fill.side === 'buy') {
            openTripSpendLamp.set(fill.mint, (openTripSpendLamp.get(fill.mint) ?? 0n) + quoteLamp);
            if (ct !== undefined) {
              ct.botQuoteOffset += computeNetBuyCurveQuote(quoteLamp, pBps, cBps);
              ct.botTokenOffset += tokQty;
            }
            const live = activeHoldings.get(fill.mint);
            if (live !== undefined) {
              if (live.openingFillSlot < 0) {
                live.openingFillSlot = fill.slot;
                if (!live.probeTrade && ct !== undefined && live.plannedEntryRqSol > ct.highestFilledEntryRqSol) {
                  ct.highestFilledEntryRqSol = live.plannedEntryRqSol;
                }
              }
              live.accumCostSol += Number(quoteLamp + BigInt(fill.tx_fee_lamports)) / 1e9;
            }
          } else {
            if (ct !== undefined) {
              const grossOut = netFeeComplement > 0n ? (quoteLamp * TEN_THOUSAND_BPS) / netFeeComplement : quoteLamp;
              ct.botQuoteOffset -= grossOut;
              ct.botTokenOffset -= tokQty;
            }
            const live = activeHoldings.get(fill.mint);
            if (live !== undefined) {
              live.accumProceedsSol += Number(quoteLamp - BigInt(fill.tx_fee_lamports)) / 1e9;
            }
            if (!settledPos.has(fill.mint)) {
              if ((openTripSpendLamp.get(fill.mint) ?? 0n) >= 10_000_000n) {
                qualifiedGuardrailMints.add(fill.mint);
              }
              openTripSpendLamp.delete(fill.mint);
            }
          }
        }
      }

      const markMap = new Map<string, CurveReserves>();
      for (const mk of batch.marks) {
        markMap.set(mk.mint, {
          vq: BigInt(mk.virtual_quote_reserves),
          vt: BigInt(mk.virtual_token_reserves),
          rq: BigInt(mk.real_quote_reserves),
          rt: BigInt(mk.real_token_reserves),
        });
      }

      // 2. Fold chain events into on-chain wallet cap-table ledgers with pro-rata transfer conservation
      const activeSlotMints: string[] = [];
      const slotSignedSolFlow = new Map<string, number>();

      for (const rec of batch.events) {
        if (rec.block_time !== null) {
          if (windowStartUnix === null) windowStartUnix = rec.block_time;
          if (latestSeenUnix === null || rec.block_time > latestSeenUnix) latestSeenUnix = rec.block_time;
        }
        if (rec.event === 'CreateEvent') {
          creatorDeployCount.set(rec.creator, (creatorDeployCount.get(rec.creator) ?? 0) + 1);
          const initRt = BigInt(rec.real_token_reserves);
          ledgers.set(rec.mint, {
            mint: rec.mint,
            creator: rec.creator,
            birthSlot: rec.slot,
            holderRewardFlag: rec.is_holder_reward,
            initialRealTokens: initRt,
            vq: BigInt(rec.virtual_quote_reserves),
            vt: BigInt(rec.virtual_token_reserves),
            rq: 0n,
            rt: initRt,
            botQuoteOffset: 0n,
            botTokenOffset: 0n,
            obsProtBps: fallbackProtBps,
            obsCreaBps: fallbackCreaBps,
            walletTokens: new Map<string, number>(),
            walletCostSol: new Map<string, number>(),
            earlyInsiders: new Set<string>([rec.creator, rec.user]),
            sumHeldTokens: 0,
            sumHeldCostSol: 0,
            sumInsiderTokens: 0,
            grossBuySol: 0,
            grossSellSol: 0,
            highWaterRqSol: 0,
            hadEarlyCollapse: false,
            graduated: false,
            lastActiveSlot: rec.slot,
            tape: [],
            cooldownUntilSlot: -1,
            stopLossHits: 0,
            profitableExits: 0,
            highestFilledEntryRqSol: 0,
          });
        } else if (rec.event === 'TradeEvent') {
          const ct = ledgers.get(rec.mint);
          if (ct === undefined) continue;
          ct.vq = BigInt(rec.virtual_quote_reserves);
          ct.vt = BigInt(rec.virtual_token_reserves);
          ct.rq = BigInt(rec.real_quote_reserves);
          ct.rt = BigInt(rec.real_token_reserves);
          ct.lastActiveSlot = rec.slot;
          const recProt = BigInt(rec.fee_basis_points);
          if (recProt > 0n) {
            ct.obsProtBps = recProt;
            ct.obsCreaBps = BigInt(rec.creator_fee_basis_points);
          }

          const rqSol = Number(ct.rq) / 1e9;
          const spotPrice = (Number(ct.vq) / 1e9) / Number(ct.vt);
          const solAmt = Number(rec.sol_amount) / 1e9;
          const tokAmt = Number(rec.token_amount);
          slotSignedSolFlow.set(rec.mint, (slotSignedSolFlow.get(rec.mint) ?? 0) + (rec.is_buy ? solAmt : -solAmt));

          if (rec.slot <= ct.birthSlot + 1 && rec.is_buy) {
            ct.earlyInsiders.add(rec.user);
          }

          const priorBal = ct.walletTokens.get(rec.user) ?? 0;
          const priorCost = ct.walletCostSol.get(rec.user) ?? 0;
          if (rec.is_buy) {
            ct.walletTokens.set(rec.user, priorBal + tokAmt);
            ct.walletCostSol.set(rec.user, priorCost + solAmt);
            ct.sumHeldTokens += tokAmt;
            ct.sumHeldCostSol += solAmt;
            if (ct.earlyInsiders.has(rec.user)) ct.sumInsiderTokens += tokAmt;
            ct.grossBuySol += solAmt;
          } else {
            const matchedTok = priorBal < tokAmt ? priorBal : tokAmt;
            const leftTok = priorBal - matchedTok;
            const releasedCost = priorBal > 0 ? priorCost * (matchedTok / priorBal) : 0;
            if (leftTok <= 1e6) {
              ct.walletTokens.delete(rec.user);
              ct.walletCostSol.delete(rec.user);
            } else {
              ct.walletTokens.set(rec.user, leftTok);
              ct.walletCostSol.set(rec.user, priorCost - releasedCost);
            }
            ct.sumHeldTokens = Math.max(0, ct.sumHeldTokens - matchedTok);
            ct.sumHeldCostSol = Math.max(0, ct.sumHeldCostSol - releasedCost);
            if (ct.earlyInsiders.has(rec.user)) {
              ct.sumInsiderTokens = Math.max(0, ct.sumInsiderTokens - matchedTok);
            }
            const transferredOut = tokAmt - matchedTok;
            if (transferredOut > 1e6 && ct.sumHeldTokens > 0) {
              const conserveScale = Math.max(0, (ct.sumHeldTokens - transferredOut) / ct.sumHeldTokens);
              ct.sumHeldTokens *= conserveScale;
              ct.sumHeldCostSol *= conserveScale;
              ct.sumInsiderTokens *= conserveScale;
              for (const [holder, bal] of ct.walletTokens) {
                const adjBal = bal * conserveScale;
                if (adjBal <= 1e6) {
                  ct.walletTokens.delete(holder);
                  ct.walletCostSol.delete(holder);
                } else {
                  ct.walletTokens.set(holder, adjBal);
                  ct.walletCostSol.set(holder, (ct.walletCostSol.get(holder) ?? 0) * conserveScale);
                }
              }
            }
            ct.grossSellSol += solAmt;
          }

          if (rqSol > ct.highWaterRqSol) ct.highWaterRqSol = rqSol;
          if (!ct.hadEarlyCollapse && ct.highWaterRqSol >= 6 && rqSol < ct.highWaterRqSol * 0.30) {
            ct.hadEarlyCollapse = true;
            creatorCollapses.set(ct.creator, (creatorCollapses.get(ct.creator) ?? 0) + 1);
          }

          ct.tape.push({ slot: rec.slot, isBuy: rec.is_buy, solAmt, trader: rec.user, spotPrice, rqSol });
          if (ct.tape.length > 400) ct.tape.splice(0, ct.tape.length - 400);
          if (!activeSlotMints.includes(rec.mint)) activeSlotMints.push(rec.mint);
        } else if (rec.event === 'CompleteEvent') {
          const ct = ledgers.get(rec.mint);
          if (ct !== undefined) ct.graduated = true;
        }
      }

      const inflightBuyMints = new Set<string>();
      const inflightSellMints = new Set<string>();
      let availCashLamp = settledCashLamp;
      for (const ord of inflightOrders.values()) {
        availCashLamp -= perOrderTxFee;
        if (ord.side === 'buy') {
          inflightBuyMints.add(ord.mint);
          availCashLamp -= BigInt(ord.quote_lamports);
        } else {
          inflightSellMints.add(ord.mint);
        }
      }

      // 3. Mark-to-market equity and Kelly risk sizing
      let markEquitySol = Number(settledCashLamp) / 1e9;
      for (const [mint, pos] of settledPos) {
        const ct = ledgers.get(mint);
        const res = markMap.get(mint) ?? (ct !== undefined ? projectReserves(ct) : undefined);
        if (res !== undefined) {
          const closeLamp = estimateNetCloseLamports(
            pos.qty,
            res,
            ct ? ct.obsProtBps : fallbackProtBps,
            ct ? ct.obsCreaBps : fallbackCreaBps,
            perOrderTxFee,
          );
          if (closeLamp > 0n) markEquitySol += Number(closeLamp) / 1e9;
        }
      }
      if (markEquitySol > equityHighWaterSol) equityHighWaterSol = markEquitySol;
      const runningDrawdown = equityHighWaterSol > 0 ? (equityHighWaterSol - markEquitySol) / equityHighWaterSol : 0;

      let riskMultiplier = Math.min(params.maxKellyScale, Math.max(0.85, markEquitySol / initialBankrollSol));
      if (runningDrawdown >= params.ddHardStop) {
        riskMultiplier = 0;
      } else if (runningDrawdown >= params.ddDamperStart) {
        const ratio = (runningDrawdown - params.ddDamperStart) / Math.max(0.01, params.ddHardStop - params.ddDamperStart);
        riskMultiplier *= Math.max(0.35, 1 - 0.65 * ratio);
      }

      const outbound: OutboundOrderWire[] = [];
      const batchOrderLimit = helloCfg.caps.max_orders_per_batch;
      const realReserveCapBps = BigInt(helloCfg.caps.max_order_bps_of_real_reserve);

      // 4. Manage exits and flow-confirmed multi-batch TWAP scaling on open positions
      for (const [mint, live] of [...activeHoldings.entries()]) {
        const pos = settledPos.get(mint);
        const ct = ledgers.get(mint);
        if (pos === undefined && !inflightBuyMints.has(mint)) {
          if (!inflightSellMints.has(mint)) {
            if (ct !== undefined && live.openingFillSlot > 0 && !live.probeTrade) {
              if (live.accumProceedsSol > live.accumCostSol) ct.profitableExits += 1;
              ct.cooldownUntilSlot = slotNow + (live.hitStop ? params.postStopCooldownSlots : params.postWinCooldownSlots);
            }
            activeHoldings.delete(mint);
          }
          continue;
        }
        if (ct === undefined || ct.graduated || inflightSellMints.has(mint)) continue;

        const curRes = markMap.get(mint) ?? projectReserves(ct);
        const rqSol = Number(curRes.rq) / 1e9;
        const markPrice = (Number(curRes.vq) / 1e9) / Number(curRes.vt);
        const concentrationDrifted =
          !live.probeTrade && ct.walletTokens.size < live.entryHolderCount * params.holderRetentionFloor;

        if (pos !== undefined) {
          const closeLamp = estimateNetCloseLamports(pos.qty, curRes, ct.obsProtBps, ct.obsCreaBps, perOrderTxFee);
          const netValSol = Number(closeLamp) / 1e9;
          const basisSol = Number(pos.basis) / 1e9;
          if (netValSol > live.highWaterNetValSol) live.highWaterNetValSol = netValSol;

          const pnlFrac = basisSol > 0 ? netValSol / basisSol - 1 : 0;
          const peakPnlFrac = basisSol > 0 ? live.highWaterNetValSol / basisSol - 1 : 0;
          const ageInPos = slotNow - (live.openingFillSlot > 0 ? live.openingFillSlot : live.decisionSlot);

          let triggerClose = false;
          if (live.probeTrade) {
            triggerClose = true;
          } else {
            let refRqThen = Number(ct.rq) / 1e9;
            let velNetSol = 0;
            for (let i = ct.tape.length - 1; i >= 0; i--) {
              const sample = ct.tape[i]!;
              if (slotNow - sample.slot > params.gradVelocityWindowSlots) break;
              refRqThen = sample.rqSol;
              velNetSol += sample.isBuy ? sample.solAmt : -sample.solAmt;
            }
            const reserveVelocitySol = Number(ct.rq) / 1e9 - refRqThen;
            const inGraduationSprint =
              rqSol >= params.gradMinRqSol &&
              (reserveVelocitySol >= params.gradMinVelocitySol || velNetSol >= params.gradMinVelocitySol);

            if (!inGraduationSprint && pnlFrac >= params.baseTakeProfitFrac) triggerClose = true;
            const activeStopFrac = concentrationDrifted
              ? Math.min(params.baseStopLossFrac, params.driftTightStopFrac)
              : params.baseStopLossFrac;
            if (pnlFrac <= -activeStopFrac) {
              triggerClose = true;
              live.hitStop = true;
              ct.stopLossHits += 1;
            }
            const armLevel = rqSol >= params.ceilingRqThresholdSol ? 0.08 : params.baseTrailArmFrac;
            let dropAllow =
              rqSol >= params.ceilingRqThresholdSol
                ? params.ceilingTrailDropFrac
                : peakPnlFrac >= 0.25
                  ? params.tightTrailDropFrac
                  : params.baseTrailDropFrac;
            if (inGraduationSprint) {
              dropAllow = params.gradSprintTrailFrac;
            }
            if (peakPnlFrac >= armLevel && netValSol <= live.highWaterNetValSol * (1 - dropAllow)) {
              triggerClose = true;
            }
            if (ageInPos >= params.maxPositionHoldSlots && pnlFrac < 0.15) triggerClose = true;
            if (slotNow - ct.lastActiveSlot >= params.maxIdleSlots && pnlFrac < 0.15) triggerClose = true;
          }

          if (triggerClose) {
            live.twapClosed = true;
            if (outbound.length < batchOrderLimit && availCashLamp >= perOrderTxFee) {
              const sellWire: OutboundOrderWire = {
                side: 'sell',
                client_id: allocOrderId(),
                mint,
                token_amount: pos.qty.toString(),
                max_slippage_bps: 10_000,
              };
              outbound.push(sellWire);
              inflightOrders.set(sellWire.client_id, sellWire);
              inflightSellMints.add(mint);
              availCashLamp -= perOrderTxFee;
            }
            continue;
          }
        }

        if (
          !live.probeTrade &&
          !live.twapClosed &&
          !concentrationDrifted &&
          live.dispatchedSpendSol < live.desiredSpendSol - 0.015 &&
          outbound.length < batchOrderLimit
        ) {
          const slotFlow = slotSignedSolFlow.get(mint) ?? 0;
          if (
            slotNow - live.decisionSlot <= params.twapMaxSlots &&
            markPrice <= live.refEntryPrice * (1 + params.twapUpperBandFrac) &&
            markPrice >= live.refEntryPrice * (1 - params.twapLowerBandFrac) &&
            rqSol <= params.maxEntryRqSol
          ) {
            if (slotFlow > 0) {
              const capLamp = computeReserveBuyCap(curRes, realReserveCapBps, 98n);
              const needLamp = BigInt(Math.floor((live.desiredSpendSol - live.dispatchedSpendSol) * 1e9));
              const trancheLamp = needLamp < capLamp ? needLamp : capLamp;
              if (trancheLamp >= 11_000_000n && trancheLamp + perOrderTxFee <= availCashLamp) {
                const buyWire: OutboundOrderWire = {
                  side: 'buy',
                  client_id: allocOrderId(),
                  mint,
                  quote_lamports: trancheLamp.toString(),
                  max_slippage_bps: params.twapMaxSlipBps,
                };
                outbound.push(buyWire);
                inflightOrders.set(buyWire.client_id, buyWire);
                inflightBuyMints.add(mint);
                availCashLamp -= trancheLamp + perOrderTxFee;
                live.dispatchedSpendSol += Number(trancheLamp) / 1e9;
              }
            }
          } else if (
            slotNow - live.decisionSlot > params.twapMaxSlots ||
            markPrice < live.refEntryPrice * (1 - params.twapLowerBandFrac)
          ) {
            live.twapClosed = true;
          }
        }
      }

      // 5. Screen and rank organic dislocation entries
      const occupiedMints = new Set<string>(settledPos.keys());
      for (const m of inflightBuyMints) occupiedMints.add(m);
      let freePositionSlots = helloCfg.caps.max_open_positions - occupiedMints.size;

      interface ScoredSetup {
        readonly mint: string;
        readonly spotPrice: number;
        readonly rqSol: number;
        readonly holderCount: number;
        readonly maxTrancheLamp: bigint;
        readonly alphaScore: number;
      }
      const setups: ScoredSetup[] = [];

      if (freePositionSlots > 0 && riskMultiplier > 0) {
        for (const mint of activeSlotMints) {
          if (settledPos.has(mint) || activeHoldings.has(mint) || inflightBuyMints.has(mint) || inflightSellMints.has(mint)) {
            continue;
          }
          const ct = ledgers.get(mint);
          if (ct === undefined || ct.graduated || slotNow < ct.cooldownUntilSlot || ct.stopLossHits >= 1) continue;

          const soldOutTokens = Math.max(1, Number(ct.initialRealTokens - ct.rt));
          const insiderFrac = ct.sumInsiderTokens / soldOutTokens;

          // Separate serial multi-coin ruggers from single-coin community takeovers (CTO)
          const priorOtherRugs = (creatorCollapses.get(ct.creator) ?? 0) - (ct.hadEarlyCollapse ? 1 : 0);
          if (priorOtherRugs > 0) continue;
          if (ct.hadEarlyCollapse && insiderFrac > params.ctoMaxInsiderFrac) continue;
          if ((creatorDeployCount.get(ct.creator) ?? 0) > 2 && insiderFrac > params.deployerMaxInsiderFrac) continue;

          if (slotNow - ct.birthSlot < params.minCurveAgeSlots) continue;
          const shifted = projectReserves(ct);
          const rqSol = Number(shifted.rq) / 1e9;
          const spotPrice = (Number(shifted.vq) / 1e9) / Number(shifted.vt);
          if (rqSol < params.minEntryRqSol || rqSol > params.maxEntryRqSol || ct.tape.length < params.minCurveTrades) {
            continue;
          }

          // Progressive higher-regime re-entry requirement
          if (ct.highestFilledEntryRqSol > 0 && rqSol < ct.highestFilledEntryRqSol + params.reentryMinStepRqSol) {
            continue;
          }

          if (insiderFrac > params.maxInsiderSupplyFrac) continue;
          const meanBasisPrice = ct.sumHeldTokens > 0 ? ct.sumHeldCostSol / ct.sumHeldTokens : spotPrice;
          const overhang = meanBasisPrice > 0 ? spotPrice / meanBasisPrice : 1;
          if (overhang < params.minOverhangRatio || overhang > params.maxOverhangRatio) continue;

          const sortedBals: number[] = [];
          for (const b of ct.walletTokens.values()) if (b > 0) sortedBals.push(b);
          sortedBals.sort((a, b) => b - a);
          const top1Frac = (sortedBals[0] ?? 0) / soldOutTokens;
          let top10Sum = 0;
          for (let i = 0; i < Math.min(10, sortedBals.length); i++) top10Sum += sortedBals[i]!;
          const top10Frac = top10Sum / soldOutTokens;

          if (sortedBals.length < Math.max(params.minActiveHolders, rqSol * params.holdersPerReserveSol)) continue;
          if (top1Frac > params.maxLargestHolderFrac || top10Frac > params.maxTopTenHolderFrac) continue;
          if (ct.grossBuySol <= 0 || ct.grossSellSol / ct.grossBuySol < params.minTwoWayTurnover) continue;

          let windowHighPrice = 0;
          let windowHighRqSol = 0;
          let windowHighSlot = -1;
          let windowSamples = 0;
          let netFlow60Sol = 0;
          let netFlow30Sol = 0;
          for (let i = ct.tape.length - 1; i >= 0; i--) {
            const sample = ct.tape[i]!;
            const age = slotNow - sample.slot;
            if (age <= 30) netFlow30Sol += sample.isBuy ? sample.solAmt : -sample.solAmt;
            if (age <= 60) netFlow60Sol += sample.isBuy ? sample.solAmt : -sample.solAmt;
            if (age > params.peakWindowSlots) break;
            windowSamples += 1;
            if (sample.spotPrice > windowHighPrice) {
              windowHighPrice = sample.spotPrice;
              windowHighRqSol = sample.rqSol;
              windowHighSlot = sample.slot;
            }
          }
          const reqPeakRq = Math.max(20, params.minEntryRqSol + 2);
          if (windowHighPrice <= 0 || windowHighRqSol < reqPeakRq || windowSamples < params.minWindowTradeCount) {
            continue;
          }
          if (slotNow - windowHighSlot > params.maxElapsedFromPeakSlots) continue;

          const pullback = 1 - spotPrice / windowHighPrice;
          if (pullback < params.minPullbackFrac || pullback > params.maxPullbackFrac) continue;

          const minNet60 = ct.holderRewardFlag ? params.minNet60HolderRewardSol : params.minNet60StandardSol;
          if (netFlow60Sol < minNet60) continue;
          if (ct.highestFilledEntryRqSol > 0 && netFlow30Sol < params.reentryMinNet30Sol) continue;

          if (!ct.tape[ct.tape.length - 1]!.isBuy) continue;

          let microBuys = 0;
          let microNetSol = 0;
          const microBuyers = new Set<string>();
          for (let i = ct.tape.length - params.microFlowWindowTicks; i < ct.tape.length; i++) {
            const sample = ct.tape[i]!;
            if (sample.isBuy) {
              microBuys += 1;
              microNetSol += sample.solAmt;
              microBuyers.add(sample.trader);
            } else {
              microNetSol -= sample.solAmt;
            }
          }
          if (
            microBuys < params.minMicroBuyCount ||
            microBuyers.size < params.minMicroUniqueBuyers ||
            microNetSol < params.minMicroNetInflowSol
          ) {
            continue;
          }

          const maxTrancheLamp = computeReserveBuyCap(shifted, realReserveCapBps, 99n);
          const alphaScore = microNetSol * Math.sqrt(sortedBals.length / Math.max(1, rqSol));
          setups.push({
            mint,
            spotPrice,
            rqSol,
            holderCount: sortedBals.length,
            maxTrancheLamp,
            alphaScore,
          });
        }
      }

      setups.sort((a, b) => (b.alphaScore !== a.alphaScore ? b.alphaScore - a.alphaScore : a.mint < b.mint ? -1 : 1));

      const scaledTargetSol = params.basePositionTargetSol * riskMultiplier;
      const desiredTotalLamp = BigInt(Math.floor(scaledTargetSol * 1e9));

      for (const setup of setups) {
        if (outbound.length >= batchOrderLimit || freePositionSlots <= 0) break;
        const initLamp = desiredTotalLamp < setup.maxTrancheLamp ? desiredTotalLamp : setup.maxTrancheLamp;
        if (initLamp < 11_000_000n || initLamp + perOrderTxFee > availCashLamp) continue;

        const buyWire: OutboundOrderWire = {
          side: 'buy',
          client_id: allocOrderId(),
          mint: setup.mint,
          quote_lamports: initLamp.toString(),
          max_slippage_bps: params.entryMaxSlipBps,
        };
        outbound.push(buyWire);
        inflightOrders.set(buyWire.client_id, buyWire);
        inflightBuyMints.add(setup.mint);
        availCashLamp -= initLamp + perOrderTxFee;
        activeHoldings.set(setup.mint, {
          decisionSlot: slotNow,
          refEntryPrice: setup.spotPrice,
          plannedEntryRqSol: setup.rqSol,
          entryHolderCount: setup.holderCount,
          desiredSpendSol: scaledTargetSol,
          probeTrade: false,
          openingFillSlot: -1,
          highWaterNetValSol: 0,
          dispatchedSpendSol: Number(initLamp) / 1e9,
          accumCostSol: 0,
          accumProceedsSol: 0,
          twapClosed: false,
          hitStop: false,
        });
        freePositionSlots -= 1;
      }

      // 6. Six-hour-safe distinct-coin guardrail pacer (>= 0.01 SOL round trips across >= 20 coins)
      if (
        freePositionSlots > 1 &&
        outbound.length < batchOrderLimit &&
        windowStartUnix !== null &&
        latestSeenUnix !== null &&
        qualifiedGuardrailMints.size < params.guardrailCoinGoal
      ) {
        const elapsedSec = Math.max(0, latestSeenUnix - windowStartUnix);
        const targetCountNow = Math.min(
          params.guardrailCoinGoal,
          Math.floor((elapsedSec / params.guardrailHorizonSec) * params.guardrailCoinGoal),
        );
        let liveProbes = 0;
        for (const h of activeHoldings.values()) if (h.probeTrade) liveProbes += 1;

        if (qualifiedGuardrailMints.size + liveProbes < targetCountNow && liveProbes === 0) {
          const probeSpendLamp = 10_600_000n;
          for (const mint of activeSlotMints) {
            if (
              qualifiedGuardrailMints.has(mint) ||
              activeHoldings.has(mint) ||
              settledPos.has(mint) ||
              inflightBuyMints.has(mint) ||
              inflightSellMints.has(mint)
            ) {
              continue;
            }
            const ct = ledgers.get(mint);
            if (
              ct === undefined ||
              ct.graduated ||
              slotNow - ct.birthSlot < 30 ||
              ct.walletTokens.size < params.probeMinHolderCount
            ) {
              continue;
            }
            if ((slotSignedSolFlow.get(mint) ?? 0) < params.probeMinSlotFlowSol) continue;
            const shifted = projectReserves(ct);
            const capLamp = computeReserveBuyCap(shifted, realReserveCapBps, 98n);
            if (capLamp < probeSpendLamp || availCashLamp < probeSpendLamp + perOrderTxFee * 3n) continue;

            const probeWire: OutboundOrderWire = {
              side: 'buy',
              client_id: allocOrderId(),
              mint,
              quote_lamports: probeSpendLamp.toString(),
              max_slippage_bps: params.probeMaxSlipBps,
            };
            outbound.push(probeWire);
            inflightOrders.set(probeWire.client_id, probeWire);
            inflightBuyMints.add(mint);
            availCashLamp -= probeSpendLamp + perOrderTxFee;
            activeHoldings.set(mint, {
              decisionSlot: slotNow,
              refEntryPrice: 0,
              plannedEntryRqSol: 0,
              entryHolderCount: ct.walletTokens.size,
              desiredSpendSol: 0.0106,
              probeTrade: true,
              openingFillSlot: -1,
              highWaterNetValSol: 0,
              dispatchedSpendSol: 0.0106,
              accumCostSol: 0,
              accumProceedsSol: 0,
              twapClosed: true,
              hitStop: false,
            });
            break;
          }
        }
      }

      return outbound;
    },
  };
}
