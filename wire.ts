// Streaming NDJSON wire protocol handler and exact BigInt bonding-curve math for agent-fun/replay/v2.

export const WIRE_PROTOCOL_ID = 'agent-fun/replay/v2';
export const INBOUND_LINE_CAP = 1_048_576;
export const OUTBOUND_LINE_CAP = 65_536;
export const TEN_THOUSAND_BPS = 10_000n;

export interface ReplayCapsWire {
  readonly max_open_positions: number; readonly max_order_bps_of_real_reserve: number;
  readonly max_orders_per_batch: number; readonly shorts: false; readonly leverage: false;
}

export interface ReplayFeesWire {
  readonly protocol_bps_fallback: number; readonly creator_bps_fallback: number;
  readonly base_fee_lamports: string; readonly priority_fee_lamports: string;
  readonly failed_tx_bps: number;
}

export interface HelloPacket {
  readonly type: 'hello'; readonly protocol: string; readonly seed: string;
  readonly universe: {
    readonly program: string; readonly quote: string; readonly mayhem: string;
    readonly exclude_cashback: boolean;
    readonly sample: { readonly hash: string; readonly modulus: number; readonly residue: number };
  };
  readonly capital: { readonly lamports: string };
  readonly caps: ReplayCapsWire; readonly latency_slots: number; readonly fees: ReplayFeesWire;
}

export interface CreateRecordWire {
  readonly event: 'CreateEvent'; readonly mint: string; readonly user: string; readonly creator: string;
  readonly virtual_token_reserves: string; readonly virtual_quote_reserves: string;
  readonly real_token_reserves: string; readonly creator_fee_bps: string;
  readonly is_holder_reward: boolean; readonly slot: number;
  readonly block_time: number | null; readonly chain_seq: number;
}

export interface TradeRecordWire {
  readonly event: 'TradeEvent'; readonly mint: string; readonly is_buy: boolean;
  readonly sol_amount: string; readonly quote_amount: string; readonly token_amount: string;
  readonly user: string; readonly creator: string;
  readonly virtual_token_reserves: string; readonly virtual_quote_reserves: string;
  readonly real_token_reserves: string; readonly real_quote_reserves: string;
  readonly fee_basis_points: string; readonly creator_fee_basis_points: string;
  readonly slot: number; readonly block_time: number | null; readonly chain_seq: number;
}

export interface CompleteRecordWire {
  readonly event: 'CompleteEvent'; readonly mint: string; readonly user: string;
  readonly slot: number; readonly block_time: number | null; readonly chain_seq: number;
}

export type ChainRecordWire = CreateRecordWire | TradeRecordWire | CompleteRecordWire;

export interface MarkRecordWire {
  readonly mint: string; readonly slot: number;
  readonly virtual_token_reserves: string; readonly virtual_quote_reserves: string;
  readonly real_token_reserves: string; readonly real_quote_reserves: string;
}

export interface FillRecordWire {
  readonly client_id: string; readonly mint: string; readonly side: 'buy' | 'sell';
  readonly status: 'filled' | 'rejected' | 'failed'; readonly reason: string | null;
  readonly decided_slot: number; readonly slot: number;
  readonly quote_lamports: string; readonly token_amount: string;
  readonly fee_lamports: string; readonly tx_fee_lamports: string; readonly fee_fallback: boolean;
}

export interface AccountPositionWire {
  readonly mint: string; readonly token_amount: string; readonly cost_lamports: string;
}

export interface AccountStateWire {
  readonly cash_lamports: string; readonly positions: AccountPositionWire[];
}

export interface BatchPacket {
  readonly type: 'batch'; readonly seq: number; readonly slot: number;
  readonly events: ChainRecordWire[]; readonly marks: MarkRecordWire[];
  readonly fills: FillRecordWire[]; readonly account: AccountStateWire;
}

export interface DonePacket {
  readonly type: 'done'; readonly seq: number;
  readonly reason: 'end_of_data' | 'aborted'; readonly account: AccountStateWire;
}

export interface BuyInstructionWire {
  readonly side: 'buy'; readonly client_id: string; readonly mint: string;
  readonly quote_lamports: string; readonly max_slippage_bps: number;
}

export interface SellInstructionWire {
  readonly side: 'sell'; readonly client_id: string; readonly mint: string;
  readonly token_amount: string; readonly max_slippage_bps: number;
}

export type OutboundOrderWire = BuyInstructionWire | SellInstructionWire;

export interface CurveReserves {
  readonly vq: bigint; readonly vt: bigint; readonly rq: bigint; readonly rt: bigint;
}

export interface ReplayBotHandler {
  handleHello(pkt: HelloPacket): void;
  handleBatch(pkt: BatchPacket): OutboundOrderWire[];
  handleDone?(pkt: DonePacket): void;
}

export function divCeilBig(num: bigint, den: bigint): bigint {
  return (num + den - 1n) / den;
}

/** Exact curve quote inflow moved by an exact-in buy after deducting protocol and creator fees. */
export function computeNetBuyCurveQuote(spendLamp: bigint, protFeeBps: bigint, creaFeeBps: bigint): bigint {
  const grossScale = TEN_THOUSAND_BPS + protFeeBps + creaFeeBps;
  const baseQ = (spendLamp * TEN_THOUSAND_BPS) / grossScale;
  const pCut = divCeilBig(baseQ * protFeeBps, TEN_THOUSAND_BPS);
  const cCut = divCeilBig(baseQ * creaFeeBps, TEN_THOUSAND_BPS);
  const excess = baseQ + pCut + cCut > spendLamp ? baseQ + pCut + cCut - spendLamp : 0n;
  return baseQ - excess;
}

/** Shift recorded bonding-curve reserves by the bot's persistent cumulative quote/token offset. */
export function shiftCurveReserves(rec: CurveReserves, quoteOff: bigint, tokenOff: bigint): CurveReserves {
  let scaleNum = 1n;
  let scaleDen = 1n;
  if (tokenOff > rec.rt) {
    scaleNum = rec.rt;
    scaleDen = tokenOff;
  }
  if (quoteOff < 0n && rec.rq * scaleDen < scaleNum * -quoteOff) {
    scaleNum = rec.rq;
    scaleDen = -quoteOff;
  }
  const projectSigned = (raw: bigint): bigint => {
    if (scaleNum === scaleDen) return raw;
    return raw >= 0n ? (raw * scaleNum) / scaleDen : -((-raw * scaleNum) / scaleDen);
  };
  const dQ = projectSigned(quoteOff);
  const dT = projectSigned(tokenOff);
  return { vq: rec.vq + dQ, rq: rec.rq + dQ, vt: rec.vt - dT, rt: rec.rt - dT };
}

/** Net lamports received if liquidating tokenQty against shifted reserves after curve and tx fees. */
export function estimateNetCloseLamports(
  tokenQty: bigint,
  shifted: CurveReserves,
  protFeeBps: bigint,
  creaFeeBps: bigint,
  netTxFee: bigint,
): bigint {
  if (tokenQty <= 0n || shifted.vt + tokenQty <= 0n) return 0n;
  let rawOut = (tokenQty * shifted.vq) / (shifted.vt + tokenQty);
  if (rawOut > shifted.rq) rawOut = shifted.rq;
  const pCut = divCeilBig(rawOut * protFeeBps, TEN_THOUSAND_BPS);
  const cCut = divCeilBig(rawOut * creaFeeBps, TEN_THOUSAND_BPS);
  return rawOut - pCut - cCut - netTxFee;
}

/** Per-batch safe buy spend ceiling in lamports relative to shifted real quote reserves. */
export function computeReserveBuyCap(
  shifted: CurveReserves,
  capBpsOfReal: bigint,
  marginPct: bigint,
): bigint {
  if (shifted.rq <= 0n || shifted.rt <= 0n) return 0n;
  return (((shifted.rq * capBpsOfReal) / TEN_THOUSAND_BPS) * marginPct) / 100n;
}

async function* readFramedLines(stream: AsyncIterable<Uint8Array | string>): AsyncGenerator<string> {
  const utf8Enc = new TextEncoder();
  const utf8Dec = new TextDecoder('utf-8', { fatal: true });
  let segments: Uint8Array[] = [];
  let pendingLen = 0;

  const assembleLine = (finalSlice: Uint8Array): string => {
    let joined: Uint8Array = finalSlice;
    if (segments.length > 0) {
      joined = new Uint8Array(pendingLen);
      let pos = 0;
      for (const seg of segments) {
        joined.set(seg, pos);
        pos += seg.byteLength;
      }
      joined.set(finalSlice, pos);
      segments = [];
    }
    pendingLen = 0;
    if (joined.byteLength > 0 && joined[joined.byteLength - 1] === 0x0d) {
      joined = joined.subarray(0, joined.byteLength - 1);
    }
    return utf8Dec.decode(joined);
  };

  for await (const item of stream) {
    const chunk = typeof item === 'string' ? utf8Enc.encode(item) : item;
    let startIdx = 0;
    for (;;) {
      const lfIdx = chunk.indexOf(0x0a, startIdx);
      if (lfIdx === -1) break;
      const part = chunk.subarray(startIdx, lfIdx);
      if (pendingLen + part.byteLength > INBOUND_LINE_CAP) {
        throw new Error(`Inbound frame exceeded ${INBOUND_LINE_CAP} bytes`);
      }
      pendingLen += part.byteLength;
      yield assembleLine(part);
      startIdx = lfIdx + 1;
    }
    if (startIdx < chunk.byteLength) {
      const tailCopy = new Uint8Array(chunk.subarray(startIdx));
      pendingLen += tailCopy.byteLength;
      if (pendingLen > INBOUND_LINE_CAP) {
        throw new Error(`Inbound frame exceeded ${INBOUND_LINE_CAP} bytes`);
      }
      segments.push(tailCopy);
    }
  }
  if (pendingLen > 0) {
    yield assembleLine(new Uint8Array(0));
  }
}

function emitReplyFrame(serialized: string): Promise<void> | void {
  if (!process.stdout.write(serialized)) {
    return new Promise<void>((done) => {
      process.stdout.once('drain', done);
    });
  }
}

export async function runWireLoop(bot: ReplayBotHandler): Promise<void> {
  const utf8Enc = new TextEncoder();
  let seenHello = false;

  for await (const rawLine of readFramedLines(process.stdin)) {
    if (rawLine.length === 0) continue;
    const pkt = JSON.parse(rawLine) as HelloPacket | BatchPacket | DonePacket;
    if (pkt.type === 'hello') {
      if (seenHello) throw new Error('Duplicate hello packet');
      if (pkt.protocol !== WIRE_PROTOCOL_ID) {
        throw new Error(`Protocol mismatch: ${pkt.protocol}`);
      }
      seenHello = true;
      bot.handleHello(pkt);
    } else if (pkt.type === 'batch') {
      if (!seenHello) throw new Error('Batch arrived before hello');
      const orders = bot.handleBatch(pkt);
      const replyJson = JSON.stringify({ type: 'reply', seq: pkt.seq, orders });
      if (utf8Enc.encode(replyJson).byteLength > OUTBOUND_LINE_CAP) {
        throw new Error(`Outbound reply exceeded ${OUTBOUND_LINE_CAP} bytes at seq ${pkt.seq}`);
      }
      await emitReplyFrame(`${replyJson}\n`);
    } else if (pkt.type === 'done') {
      if (!seenHello) throw new Error('Done arrived before hello');
      bot.handleDone?.(pkt);
      return;
    }
  }
}
