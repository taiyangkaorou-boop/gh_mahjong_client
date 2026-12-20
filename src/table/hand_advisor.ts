// 国标麻将客户端向听数、牌效与吃碰杠决策辅助（排位赛自动关闭）。
// 所有权威八番起和判定与精确番数均来自服务端 S2CGameSnapshot.waits / claimHints。
import { ActionType as Act } from "../network/generated/gbmj_pb";
import type { C2SAction, ClaimHint, DiscardHint, MeldView, S2CGameSnapshot, WaitHint } from "../network/generated/gbmj_pb";
import { tileName } from "./table_labels";

const TERMINAL_HONORS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
const SUIT_PERMS: readonly [number, number, number][] = [
  [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
];

export type WaitDetail = {
  tile: number;
  remaining: number;
  selfDraw: boolean;
  discardWin: boolean;
  discardFan: number;
  selfDrawFan: number;
  canWin: boolean;
};

export type DiscardAdvice = {
  discard: number;
  shanten: number;
  totalRemaining: number;
  effectiveTiles: { tile: number; remaining: number }[];
  waits: WaitDetail[];
  hasValid8Fan: boolean;
  maxFan: number;
  qualifyingUkeire?: number;
  verified8Fan: boolean;
  estFan: number;
  routeTags: string[];
  rankScore: number;
  isBest: boolean;
};

export type ClaimAdvice = {
  action: C2SAction;
  baseShanten: number;
  nextShanten: number;
  bestDiscard: number;
  nextRemaining: number;
  verdict: "recommend" | "caution" | "neutral";
  reason: string;
  waits: WaitDetail[];
  hasValid8Fan: boolean;
  maxFan: number;
};

export type HandAdvice = {
  shanten: number;
  badgeLabel: string;
  badgeTone: "tenpai" | "cheap" | "shanten";
  tenpaiDiscards: Set<number>;
  bestDiscards: Set<number>;
  recommendKind?: "tenpai" | "best";
  discards: DiscardAdvice[];
  claims: ClaimAdvice[];
  adviceByActionKey: Map<string, ClaimAdvice>;
};

export function actionAdviceKey(a: Pick<C2SAction, "type" | "tile" | "chiMid">): string {
  return `${a.type}-${a.tile}-${a.chiMid}`;
}

export function wireToIndex(wire: number): number {
  const suit = wire >> 4;
  const rank = wire & 15;
  if (suit >= 1 && suit <= 3 && rank >= 1 && rank <= 9) return (suit - 1) * 9 + (rank - 1);
  if (suit === 4 && rank >= 1 && rank <= 4) return 27 + (rank - 1);
  if (suit === 5 && rank >= 1 && rank <= 3) return 31 + (rank - 1);
  return -1;
}

export function indexToWire(index: number): number {
  if (index >= 0 && index < 27) return ((Math.floor(index / 9) + 1) << 4) | ((index % 9) + 1);
  if (index >= 27 && index < 31) return 0x40 | (index - 26);
  if (index >= 31 && index < 34) return 0x50 | (index - 30);
  return 0;
}

type MeldPair = { m: number; t: number };

function updateBestPairs(dst: number[], m: number, t: number, maxM: number) {
  const cm = Math.min(m, maxM);
  const ct = Math.min(t, maxM - cm);
  const prev = dst[cm];
  if (ct > prev) dst[cm] = ct;
}

/** 枚举单门数牌在所有面子/搭子拆解下，各面子数能达到的最大搭子数。 */
function suitPatterns(counts: Uint8Array, offset: number, maxM: number): number[] {
  const best = new Array<number>(maxM + 1).fill(-1);
  const work = Array.from({ length: 9 }, (_, i) => counts[offset + i]);

  function dfs(pos: number, m: number, t: number) {
    while (pos < 9 && work[pos] === 0) pos++;
    if (pos >= 9) {
      updateBestPairs(best, m, t, maxM);
      return;
    }
    const c = work[pos];
    // 1. 刻子
    if (c >= 3) {
      work[pos] -= 3;
      dfs(pos, m + 1, t);
      work[pos] += 3;
    }
    // 2. 顺子
    if (pos <= 6 && work[pos + 1] > 0 && work[pos + 2] > 0) {
      work[pos]--;
      work[pos + 1]--;
      work[pos + 2]--;
      dfs(pos, m + 1, t);
      work[pos]++;
      work[pos + 1]++;
      work[pos + 2]++;
    }
    // 3. 对子搭子
    if (c >= 2 && m + t < maxM) {
      work[pos] -= 2;
      dfs(pos, m, t + 1);
      work[pos] += 2;
    }
    // 4. 两面/边张搭子
    if (pos <= 7 && work[pos + 1] > 0 && m + t < maxM) {
      work[pos]--;
      work[pos + 1]--;
      dfs(pos, m, t + 1);
      work[pos]++;
      work[pos + 1]++;
    }
    // 5. 坎张搭子
    if (pos <= 6 && work[pos + 2] > 0 && m + t < maxM) {
      work[pos]--;
      work[pos + 2]--;
      dfs(pos, m, t + 1);
      work[pos]++;
      work[pos + 2]++;
    }
    // 6. 跳过当前牌
    work[pos]--;
    dfs(pos, m, t);
    work[pos]++;
  }

  dfs(0, 0, 0);
  return best;
}

function honorPair(counts: Uint8Array): MeldPair {
  let m = 0;
  let t = 0;
  for (let i = 27; i < 34; i++) {
    if (counts[i] >= 3) m++;
    else if (counts[i] === 2) t++;
  }
  return { m, t };
}

function standardShantenNoPair(counts: Uint8Array, need: number): number {
  const hon = honorPair(counts);
  const p0 = suitPatterns(counts, 0, need);
  const p1 = suitPatterns(counts, 9, need);
  const p2 = suitPatterns(counts, 18, need);
  let best = 2 * need;
  for (let m0 = 0; m0 <= need; m0++) {
    if (p0[m0] < 0) continue;
    for (let m1 = 0; m1 <= need - m0; m1++) {
      if (p1[m1] < 0) continue;
      for (let m2 = 0; m2 <= need - m0 - m1; m2++) {
        if (p2[m2] < 0) continue;
        const m = Math.min(need, m0 + m1 + m2 + hon.m);
        const t = Math.min(need - m, p0[m0] + p1[m1] + p2[m2] + hon.t);
        const s = 2 * (need - m) - t;
        if (s < best) best = s;
      }
    }
  }
  return best;
}

function standardShanten(counts: Uint8Array, meldCount: number): number {
  const need = 4 - meldCount;
  if (need <= 0) {
    for (let i = 0; i < 34; i++) if (counts[i] >= 2) return -1;
    return 0;
  }
  let best = standardShantenNoPair(counts, need);
  for (let i = 0; i < 34; i++) {
    if (counts[i] >= 2) {
      counts[i] -= 2;
      const s = standardShantenNoPair(counts, need) - 1;
      counts[i] += 2;
      if (s < best) best = s;
    }
  }
  return best;
}

function sevenPairsShanten(counts: Uint8Array): number {
  // 国标七对允许四张相同牌视为两对。
  let pairs = 0;
  for (let i = 0; i < 34; i++) pairs += counts[i] >> 1;
  return 6 - pairs;
}

function thirteenOrphansShanten(counts: Uint8Array): number {
  let unique = 0;
  let hasPair = 0;
  for (const idx of TERMINAL_HONORS) {
    if (counts[idx] >= 1) unique++;
    if (counts[idx] >= 2) hasPair = 1;
  }
  return 13 - unique - hasPair;
}

function knittedShanten(counts: Uint8Array): number {
  let honors = 0;
  for (let i = 27; i < 34; i++) if (counts[i] >= 1) honors++;
  let best = 13;
  for (const [s1, s2, s3] of SUIT_PERMS) {
    let suited = 0;
    for (const r of [0, 3, 6]) if (counts[s1 * 9 + r] >= 1) suited++;
    for (const r of [1, 4, 7]) if (counts[s2 * 9 + r] >= 1) suited++;
    for (const r of [2, 5, 8]) if (counts[s3 * 9 + r] >= 1) suited++;
    const s = 13 - (honors + suited);
    if (s < best) best = s;
  }
  return best;
}

function knittedStraightShanten(counts: Uint8Array, meldCount: number): number {
  if (meldCount > 1) return 99;
  let best = 99;
  for (const [s1, s2, s3] of SUIT_PERMS) {
    const removed: number[] = [];
    let matched = 0;
    for (const r of [0, 3, 6]) {
      const idx = s1 * 9 + r;
      if (counts[idx] >= 1) {
        counts[idx]--;
        removed.push(idx);
        matched++;
      }
    }
    for (const r of [1, 4, 7]) {
      const idx = s2 * 9 + r;
      if (counts[idx] >= 1) {
        counts[idx]--;
        removed.push(idx);
        matched++;
      }
    }
    for (const r of [2, 5, 8]) {
      const idx = s3 * 9 + r;
      if (counts[idx] >= 1) {
        counts[idx]--;
        removed.push(idx);
        matched++;
      }
    }
    // 组合龙占 3 组面子，剩余手牌需凑齐 (1 - meldCount) 组面子 + 1 雀头。
    const s = (9 - matched) + standardShanten(counts, meldCount + 3);
    for (const idx of removed) counts[idx]++;
    if (s < best) best = s;
  }
  return best;
}

/** 计算国标麻将向听数：-1 和牌、0 听牌、1+ N 向听。 */
export function calcShanten(counts: Uint8Array, meldCount: number): number {
  const work = counts.slice();
  let best = standardShanten(work, meldCount);
  if (meldCount === 0) {
    best = Math.min(
      best,
      sevenPairsShanten(work),
      thirteenOrphansShanten(work),
      knittedShanten(work),
    );
  }
  if (meldCount <= 1) {
    best = Math.min(best, knittedStraightShanten(work, meldCount));
  }
  return best;
}

function buildKnownCounts(snap: S2CGameSnapshot): Uint8Array {
  const known = new Uint8Array(34);
  const add = (wire: number) => {
    const idx = wireToIndex(wire);
    if (idx >= 0) known[idx] = Math.min(4, known[idx] + 1);
  };
  for (const w of snap.hand) add(w);
  for (let s = 0; s < snap.seats.length; s++) {
    const seat = snap.seats[s];
    for (const w of seat.discards) add(w);
    for (const m of seat.melds) {
      if (m.type === Act.ACT_GANG_AN && s !== snap.seat) continue;
      for (const w of m.tiles) add(w);
    }
  }
  if (snap.phase === 3 && snap.offeredTile) add(snap.offeredTile);
  return known;
}

function effectiveDraws(counts: Uint8Array, meldCount: number, baseShanten: number, known: Uint8Array) {
  const draws: { tile: number; remaining: number }[] = [];
  let totalRemaining = 0;
  for (let idx = 0; idx < 34; idx++) {
    const rem = 4 - known[idx];
    if (rem <= 0) continue;
    if (counts[idx] >= 4) continue;
    counts[idx]++;
    const next = calcShanten(counts, meldCount);
    counts[idx]--;
    if (next < baseShanten) {
      draws.push({ tile: indexToWire(idx), remaining: rem });
      totalRemaining += rem;
    }
  }
  return { draws, totalRemaining };
}

function mergeWaitDetails(
  effective: { tile: number; remaining: number }[],
  serverWaits: readonly WaitHint[] | undefined,
): WaitDetail[] {
  const byTile = new Map<number, WaitHint>();
  if (serverWaits) {
    for (const h of serverWaits) byTile.set(h.tile, h);
  }
  const out: WaitDetail[] = [];
  const seen = new Set<number>();
  for (const d of effective) {
    const h = byTile.get(d.tile);
    seen.add(d.tile);
    out.push({
      tile: d.tile,
      remaining: h ? h.remaining : d.remaining,
      selfDraw: h ? h.selfDraw : false,
      discardWin: h ? h.discardWin : false,
      discardFan: h ? h.discardFan : 0,
      selfDrawFan: h ? h.selfDrawFan : 0,
      canWin: h ? (h.selfDraw || h.discardWin) : false,
    });
  }
  if (serverWaits) {
    for (const h of serverWaits) {
      if (seen.has(h.tile)) continue;
      out.push({
        tile: h.tile,
        remaining: h.remaining,
        selfDraw: h.selfDraw,
        discardWin: h.discardWin,
        discardFan: h.discardFan,
        selfDrawFan: h.selfDrawFan,
        canWin: h.selfDraw || h.discardWin,
      });
    }
  }
  out.sort((a, b) => Number(b.canWin) - Number(a.canWin) || Math.max(b.discardFan, b.selfDrawFan) - Math.max(a.discardFan, a.selfDrawFan) || b.remaining - a.remaining);
  return out;
}

function summarizeWaitGroup(waits: WaitDetail[]) {
  const hasValid8Fan = waits.some(w => w.canWin);
  const maxFan = waits.reduce((m, w) => Math.max(m, w.discardFan, w.selfDrawFan), 0);
  const totalRemaining = waits
    .filter(w => !hasValid8Fan || w.canWin)
    .reduce((n, w) => n + w.remaining, 0);
  return { hasValid8Fan, maxFan, totalRemaining };
}

function isTerminalIdx(idx: number): boolean {
  if (idx >= 27) return false;
  const r = idx % 9;
  return r === 0 || r === 8;
}

function meldTileSuits(melds: readonly MeldView[]) {
  let hasHonors = false;
  let hasTerminals = false;
  let hasChi = false;
  let pungKongCount = 0;
  let dragonPungs = 0;
  let windPungs = 0;
  const suitsUsed = new Set<number>();
  for (const m of melds) {
    if (m.type === Act.ACT_CHI) hasChi = true;
    else pungKongCount++;
    const w = m.tiles[0] ?? m.tiles[1] ?? 0;
    const idx = wireToIndex(w);
    if (idx >= 27) {
      hasHonors = true;
      if (idx >= 31) dragonPungs++;
      else windPungs++;
    } else if (idx >= 0) {
      suitsUsed.add(Math.floor(idx / 9));
      for (const tw of m.tiles) {
        const ti = wireToIndex(tw);
        if (ti >= 0 && isTerminalIdx(ti)) hasTerminals = true;
      }
    }
  }
  return { hasHonors, hasTerminals, hasChi, pungKongCount, dragonPungs, windPungs, suitsUsed };
}

/** 评估弃牌后的国标 8 番起和路线潜力与牌效附加分。 */
export function evaluateMcrPotential(
  counts: Uint8Array,
  melds: readonly MeldView[],
  seat: number,
  wind: number,
): { estFan: number; score: number; tags: string[] } {
  const meldCount = melds.length;
  const info = meldTileSuits(melds);
  const suitTotals = [0, 0, 0];
  let honors = 0;
  let terminals = 0;
  let pairsOrMore = 0;
  let triplets = 0;
  let isolatedGuestWinds = 0;
  let isolatedTerminals = 0;
  let isolatedMiddle = 0;
  let valueHonorCount = 0;
  const seatIdx = 27 + (seat & 3);
  const windIdx = 27 + ((wind - 0x41) & 3);
  const tags: { label: string; weight: number }[] = [];
  let estFan = 0;
  let score = 0;

  for (let i = 0; i < 27; i++) {
    const c = counts[i];
    if (c === 0) continue;
    const s = Math.floor(i / 9);
    const r = i % 9;
    suitTotals[s] += c;
    if (r === 0 || r === 8) terminals += c;
    if (c >= 2) pairsOrMore++;
    if (c >= 3) triplets++;
    if (c === 1) {
      const left1 = r > 0 && counts[i - 1] > 0;
      const right1 = r < 8 && counts[i + 1] > 0;
      const left2 = r > 1 && counts[i - 2] > 0;
      const right2 = r < 7 && counts[i + 2] > 0;
      if (!left1 && !right1 && !left2 && !right2) {
        if (r === 0 || r === 8) isolatedTerminals++;
        else isolatedMiddle++;
      }
    }
  }
  for (let i = 27; i < 34; i++) {
    const c = counts[i];
    if (c === 0) continue;
    honors += c;
    if (c >= 2) pairsOrMore++;
    if (c >= 3) triplets++;
    const isDragon = i >= 31;
    const isValuable = isDragon || i === seatIdx || i === windIdx;
    if (isValuable && c >= 2) {
      valueHonorCount += c >= 3 ? 2 : 1;
      estFan += c >= 3 ? 2 : 1;
      score += c >= 3 ? 12 : 6;
    } else if (c === 1) {
      if (!isValuable) {
        isolatedGuestWinds++;
        score -= 10;
      } else {
        score -= 3;
      }
    }
  }

  // 特殊 ≥8 番牌型路线
  if (meldCount === 0) {
    const s7 = sevenPairsShanten(counts);
    if (s7 <= 2) {
      estFan = Math.max(estFan, 24);
      score += (3 - s7) * 8;
      tags.push({ label: "七对", weight: 24 });
    }
    const sk = knittedShanten(counts);
    if (sk <= 2) {
      estFan = Math.max(estFan, 12);
      score += (3 - sk) * 7;
      tags.push({ label: "全不靠", weight: 12 });
    }
    const so = thirteenOrphansShanten(counts);
    if (so <= 3) {
      estFan = Math.max(estFan, 88);
      score += (4 - so) * 8;
      tags.push({ label: "十三幺", weight: 88 });
    }
  }
  if (meldCount <= 1) {
    const sks = knittedStraightShanten(counts, meldCount);
    if (sks <= 2) {
      estFan = Math.max(estFan, 12);
      score += (3 - sks) * 7;
      tags.push({ label: "组合龙", weight: 12 });
    }
  }

  // 门前清 / 平和 / 断幺 / 无字 / 缺一门 组合番路线
  const suitsPresent = [0, 1, 2].filter(s => suitTotals[s] > 0 || info.suitsUsed.has(s));
  const maxSuit = Math.max(...suitTotals);
  const dominantSuit = suitTotals.indexOf(maxSuit);
  const hasOtherSuits = suitsPresent.some(s => s !== dominantSuit);
  const hasAnyHonor = honors > 0 || info.hasHonors;
  const hasAnyTerminal = terminals > 0 || info.hasTerminals;

  if (meldCount === 0) {
    estFan += 2;
    score += 4;
    tags.push({ label: "门清", weight: 6 });
  }
  if (info.dragonPungs > 0) {
    estFan += info.dragonPungs * 2;
    score += info.dragonPungs * 8;
    tags.push({ label: "箭刻", weight: 14 });
  } else if (valueHonorCount >= 2) {
    tags.push({ label: "箭风刻", weight: 10 });
  }
  if (info.windPungs > 0) {
    estFan += info.windPungs;
    score += info.windPungs * 4;
  }
  if (!hasAnyHonor && info.pungKongCount === 0 && triplets === 0) {
    estFan += 2;
    score += 5;
    tags.push({ label: "平和", weight: 8 });
  }
  if (!info.hasHonors && !info.hasTerminals && honors + terminals <= 1) {
    const bonus = honors + terminals === 0 ? 2 : 1;
    estFan += bonus;
    score += honors + terminals === 0 ? 7 : 3;
    tags.push({ label: "断幺", weight: honors + terminals === 0 ? 9 : 4 });
  }
  if (!hasAnyHonor) {
    estFan += 1;
    score += 4;
    tags.push({ label: "无字", weight: 5 });
  }
  if (suitsPresent.length <= 2) {
    estFan += 1;
    score += 3;
    if (suitsPresent.length === 1 && !hasAnyHonor && maxSuit >= 7) {
      estFan = Math.max(estFan, 24);
      score += 18;
      tags.push({ label: "清一色", weight: 25 });
    } else if (suitsPresent.length === 1 && maxSuit >= 6) {
      estFan += 6;
      score += 12;
      tags.push({ label: "混一色", weight: 16 });
    } else if (suitsPresent.length === 2) {
      tags.push({ label: "缺一门", weight: 3 });
    }
  } else if (!hasOtherSuits) {
    // covered above
  } else if (maxSuit >= 9 && !hasAnyHonor) {
    score += 6;
    tags.push({ label: "清一色倾向", weight: 11 });
  } else if (maxSuit >= 8 && hasAnyHonor) {
    score += 4;
    tags.push({ label: "混一色倾向", weight: 9 });
  }

  // 碰碰和路线
  if (!info.hasChi && info.pungKongCount + pairsOrMore >= 4) {
    estFan += 6;
    score += 9;
    tags.push({ label: "碰碰和", weight: 15 });
  }

  // 清龙 / 花龙 / 三色三步高 倾向
  for (let s = 0; s < 3; s++) {
    let distinctRanks = 0;
    for (let r = 0; r < 9; r++) if (counts[s * 9 + r] > 0) distinctRanks++;
    if (distinctRanks >= 7) {
      estFan = Math.max(estFan, 16);
      score += (distinctRanks - 5) * 4;
      tags.push({ label: "清龙", weight: 18 });
      break;
    }
  }
  if (suitsPresent.length === 3 && hasAnyHonor && hasAnyTerminal) {
    score += 2;
    tags.push({ label: "五门齐", weight: 6 });
  }

  // 孤张惩罚：客风孤张 > 幺九孤张 > 中张孤张
  score -= isolatedTerminals * 5;
  score -= isolatedMiddle * 2;

  tags.sort((a, b) => b.weight - a.weight);
  const uniqueTags: string[] = [];
  for (const t of tags) {
    if (!uniqueTags.includes(t.label)) uniqueTags.push(t.label);
    if (uniqueTags.length >= 3) break;
  }
  return { estFan, score, tags: uniqueTags };
}

function findBestStateAfterDiscard(
  counts: Uint8Array,
  meldCount: number,
  known: Uint8Array,
  serverWaitsByDiscard: Map<number, WaitHint[]>,
): DiscardAdvice {
  let best: DiscardAdvice | undefined;
  for (let idx = 0; idx < 34; idx++) {
    if (counts[idx] <= 0) continue;
    const wire = indexToWire(idx);
    counts[idx]--;
    const shanten = calcShanten(counts, meldCount);
    const { draws, totalRemaining } = effectiveDraws(counts, meldCount, shanten, known);
    counts[idx]++;
    const waits = shanten === 0 ? mergeWaitDetails(draws, serverWaitsByDiscard.get(wire)) : [];
    const summary = shanten === 0 ? summarizeWaitGroup(waits) : { hasValid8Fan: false, maxFan: 0, totalRemaining };
    const candidate: DiscardAdvice = {
      discard: wire,
      shanten,
      totalRemaining: summary.totalRemaining,
      effectiveTiles: draws,
      waits,
      hasValid8Fan: summary.hasValid8Fan,
      maxFan: summary.maxFan,
      verified8Fan: false,
      estFan: summary.maxFan,
      routeTags: [],
      rankScore: summary.totalRemaining,
      isBest: false,
    };
    if (!best
      || candidate.shanten < best.shanten
      || (candidate.shanten === best.shanten && Number(candidate.hasValid8Fan) > Number(best.hasValid8Fan))
      || (candidate.shanten === best.shanten && candidate.hasValid8Fan === best.hasValid8Fan && candidate.totalRemaining > best.totalRemaining)) {
      best = candidate;
    }
  }
  return best ?? {
    discard: 0,
    shanten: calcShanten(counts, meldCount),
    totalRemaining: 0,
    effectiveTiles: [],
    waits: [],
    hasValid8Fan: false,
    maxFan: 0,
    verified8Fan: false,
    estFan: 0,
    routeTags: [],
    rankScore: 0,
    isBest: false,
  };
}

function groupHintsByDiscard(hints: readonly WaitHint[] | undefined): Map<number, WaitHint[]> {
  const map = new Map<number, WaitHint[]>();
  if (!hints) return map;
  for (const h of hints) {
    const list = map.get(h.discard);
    if (list) list.push(h);
    else map.set(h.discard, [h]);
  }
  return map;
}

function claimHintMap(claimHints: readonly ClaimHint[] | undefined): Map<string, ClaimHint> {
  const map = new Map<string, ClaimHint>();
  if (!claimHints) return map;
  for (const c of claimHints) {
    map.set(actionAdviceKey(c), c);
  }
  return map;
}

function simulateClaim(
  action: C2SAction,
  baseCounts: Uint8Array,
  baseMelds: number,
  offeredTile: number,
): { counts: Uint8Array; meldCount: number; needsDiscard: boolean } | undefined {
  const counts = baseCounts.slice();
  const dec = (wire: number) => {
    const idx = wireToIndex(wire);
    if (idx < 0 || counts[idx] <= 0) return false;
    counts[idx]--;
    return true;
  };
  switch (action.type) {
    case Act.ACT_CHI: {
      if (!offeredTile || !action.chiMid) return undefined;
      for (const w of [action.chiMid - 1, action.chiMid, action.chiMid + 1]) {
        if (w !== offeredTile && !dec(w)) return undefined;
      }
      return { counts, meldCount: baseMelds + 1, needsDiscard: true };
    }
    case Act.ACT_PENG: {
      const t = offeredTile || action.tile;
      if (!t || !dec(t) || !dec(t)) return undefined;
      return { counts, meldCount: baseMelds + 1, needsDiscard: true };
    }
    case Act.ACT_GANG_MING: {
      const t = offeredTile || action.tile;
      if (!t || !dec(t) || !dec(t) || !dec(t)) return undefined;
      return { counts, meldCount: baseMelds + 1, needsDiscard: false };
    }
    case Act.ACT_GANG_AN: {
      if (!action.tile) return undefined;
      for (let i = 0; i < 4; i++) if (!dec(action.tile)) return undefined;
      return { counts, meldCount: baseMelds + 1, needsDiscard: false };
    }
    case Act.ACT_GANG_JIA: {
      if (!action.tile || !dec(action.tile)) return undefined;
      return { counts, meldCount: baseMelds, needsDiscard: false };
    }
    default:
      return undefined;
  }
}

function shantenLabel(s: number): string {
  if (s <= -1) return "和牌";
  if (s === 0) return "听牌";
  return `${s}向听`;
}

function buildClaimAdvice(
  snap: S2CGameSnapshot,
  baseCounts: Uint8Array,
  baseMelds: number,
  known: Uint8Array,
  baseShanten: number,
  baseHasValid8Fan: boolean,
): ClaimAdvice[] {
  if (!snap.awaitingAction) return [];
  const serverClaims = claimHintMap(snap.claimHints);
  const out: ClaimAdvice[] = [];
  for (const action of snap.legalActions) {
    if (action.type !== Act.ACT_CHI && action.type !== Act.ACT_PENG
      && action.type !== Act.ACT_GANG_MING && action.type !== Act.ACT_GANG_AN
      && action.type !== Act.ACT_GANG_JIA) {
      continue;
    }
    const sim = simulateClaim(action, baseCounts, baseMelds, snap.offeredTile);
    if (!sim) continue;
    const isKong = action.type === Act.ACT_GANG_MING || action.type === Act.ACT_GANG_AN || action.type === Act.ACT_GANG_JIA;
    const serverHint = serverClaims.get(actionAdviceKey(action));
    const waitsByDiscard = groupHintsByDiscard(serverHint?.waits);

    let result: DiscardAdvice;
    if (sim.needsDiscard) {
      result = findBestStateAfterDiscard(sim.counts, sim.meldCount, known, waitsByDiscard);
    } else {
      const shanten = calcShanten(sim.counts, sim.meldCount);
      const { draws, totalRemaining } = effectiveDraws(sim.counts, sim.meldCount, shanten, known);
      const waits = shanten === 0 ? mergeWaitDetails(draws, waitsByDiscard.get(0)) : [];
      const summary = shanten === 0 ? summarizeWaitGroup(waits) : { hasValid8Fan: false, maxFan: 0, totalRemaining };
      result = {
        discard: 0,
        shanten,
        totalRemaining: summary.totalRemaining,
        effectiveTiles: draws,
        waits,
        hasValid8Fan: summary.hasValid8Fan,
        maxFan: summary.maxFan,
        verified8Fan: false,
        estFan: summary.maxFan,
        routeTags: [],
        rankScore: summary.totalRemaining,
        isBest: false,
      };
    }

    const losesMenqing = baseMelds === 0 && (action.type === Act.ACT_CHI || action.type === Act.ACT_PENG || action.type === Act.ACT_GANG_MING);
    const tail = losesMenqing ? "（失门清）" : "";
    const ownMelds = snap.seats[snap.seat]?.melds ?? [];
    const postMelds: MeldView[] = isKong && action.type === Act.ACT_GANG_JIA
      ? ownMelds
      : [...ownMelds, {
        $typeName: "gbmj.MeldView",
        type: action.type,
        tiles: Uint8Array.of(action.chiMid || action.tile || snap.offeredTile),
        offer: 0,
      }];
    const postMcr = evaluateMcrPotential(sim.counts, postMelds, snap.seat, snap.wind);
    const routeHint = postMcr.tags.length ? `（${postMcr.tags.slice(0, 2).join("/")}）` : "";
    let verdict: ClaimAdvice["verdict"] = "neutral";
    let reason = "";
    if (result.shanten === 0 && result.hasValid8Fan) {
      if (!baseHasValid8Fan || result.shanten < baseShanten) {
        verdict = "recommend";
        reason = isKong
          ? `杠后仍听牌且满8番（最高 ${result.maxFan} 番）`
          : `后打${tileName(result.discard)}听牌且满8番（最高 ${result.maxFan} 番）`;
      } else {
        verdict = "neutral";
        reason = `后打${tileName(result.discard)}维持8番听口（最高 ${result.maxFan} 番）`;
      }
    } else if (baseHasValid8Fan && !result.hasValid8Fan) {
      verdict = "caution";
      reason = "当前已有8番听口，副露可能破坏起和";
    } else if (result.shanten === 0 && !result.hasValid8Fan) {
      verdict = "caution";
      reason = result.maxFan > 0
        ? `后听牌但常规不足8番（最高 ${result.maxFan} 番）${tail}`
        : `后听牌但暂未确认满8番${tail}`;
    } else if (result.shanten < baseShanten) {
      if (losesMenqing && postMcr.estFan < 6) {
        verdict = "caution";
        reason = `${shantenLabel(baseShanten)}→${shantenLabel(result.shanten)}，但破门清后难以凑满8番（估 ${postMcr.estFan} 番）`;
      } else {
        verdict = "recommend";
        reason = `${shantenLabel(baseShanten)}→${shantenLabel(result.shanten)}，进张 ${result.totalRemaining} 张${routeHint || tail}`;
      }
    } else if (isKong && result.shanten === baseShanten) {
      verdict = "neutral";
      reason = `保持${shantenLabel(result.shanten)}，可补牌并增加杠番`;
    } else {
      verdict = "caution";
      reason = `仍为${shantenLabel(result.shanten)}，未推进向听${tail}`;
    }

    out.push({
      action,
      baseShanten,
      nextShanten: result.shanten,
      bestDiscard: result.discard,
      nextRemaining: result.totalRemaining,
      verdict,
      reason,
      waits: result.waits,
      hasValid8Fan: result.hasValid8Fan,
      maxFan: result.maxFan,
    });
  }
  return out;
}

/** 分析当前非排位牌桌快照，返回向听数、牌效、8番听口与吃碰杠决策建议。 */
export function analyzeTable(snap: S2CGameSnapshot): HandAdvice | undefined {
  if (snap.competition?.ranked) return undefined;
  if (snap.phase === 4 || snap.hand.length === 0) return undefined;
  const ownSeat = snap.seats[snap.seat];
  if (!ownSeat) return undefined;
  const meldCount = ownSeat.melds.length;
  const totalCount = snap.hand.length + meldCount * 3;
  if (totalCount !== 13 && totalCount !== 14) return undefined;

  const counts = new Uint8Array(34);
  for (const w of snap.hand) {
    const idx = wireToIndex(w);
    if (idx < 0) return undefined;
    counts[idx]++;
  }
  const known = buildKnownCounts(snap);
  const waitsByDiscard = groupHintsByDiscard(snap.waits);
  const serverDiscardHints = new Map<number, DiscardHint>();
  if (snap.discardHints) {
    for (const dh of snap.discardHints) serverDiscardHints.set(dh.discard, dh);
  }

  let discards: DiscardAdvice[] = [];
  if (totalCount === 13) {
    const shanten = calcShanten(counts, meldCount);
    const { draws, totalRemaining } = effectiveDraws(counts, meldCount, shanten, known);
    const waits = shanten === 0 ? mergeWaitDetails(draws, waitsByDiscard.get(0)) : [];
    const summary = shanten === 0 ? summarizeWaitGroup(waits) : { hasValid8Fan: false, maxFan: 0, totalRemaining };
    const mcr = evaluateMcrPotential(counts, ownSeat.melds, snap.seat, snap.wind);
    const dh = serverDiscardHints.get(0);
    discards = [{
      discard: 0,
      shanten,
      totalRemaining: dh ? dh.ukeire : summary.totalRemaining,
      effectiveTiles: draws,
      waits,
      hasValid8Fan: summary.hasValid8Fan,
      maxFan: dh ? Math.max(summary.maxFan, dh.maxFan) : summary.maxFan,
      qualifyingUkeire: dh?.verified8fan ? dh.qualifyingUkeire : undefined,
      verified8Fan: !!dh?.verified8fan,
      estFan: mcr.estFan,
      routeTags: mcr.tags,
      rankScore: 0,
      isBest: false,
    }];
  } else {
    const legalDiscards = snap.legalActions
      .filter(a => a.type === Act.ACT_DISCARD && a.tile > 0)
      .map(a => a.tile);
    const candidateTiles = legalDiscards.length > 0
      ? [...new Set(legalDiscards)]
      : [...new Set(Array.from(snap.hand))];
    const evaluated: DiscardAdvice[] = [];
    for (const wire of candidateTiles) {
      const idx = wireToIndex(wire);
      if (idx < 0 || counts[idx] <= 0) continue;
      counts[idx]--;
      const shanten = calcShanten(counts, meldCount);
      const { draws, totalRemaining } = effectiveDraws(counts, meldCount, shanten, known);
      const mcr = evaluateMcrPotential(counts, ownSeat.melds, snap.seat, snap.wind);
      counts[idx]++;
      const waits = shanten === 0 ? mergeWaitDetails(draws, waitsByDiscard.get(wire)) : [];
      const summary = shanten === 0 ? summarizeWaitGroup(waits) : { hasValid8Fan: false, maxFan: 0, totalRemaining };
      const dh = serverDiscardHints.get(wire);
      const verified8Fan = shanten === 1 && !!dh?.verified8fan;
      const qualifyingUkeire = verified8Fan ? dh!.qualifyingUkeire : undefined;
      const effectiveRem = verified8Fan ? dh!.ukeire : summary.totalRemaining;
      const maxFan = verified8Fan ? Math.max(summary.maxFan, dh!.maxFan) : summary.maxFan;
      const rankScore = shanten === 0
        ? (summary.hasValid8Fan ? 100000 : 0) + summary.totalRemaining * 100 + maxFan
        : verified8Fan
          ? ((qualifyingUkeire ?? 0) > 0 ? 10000 : 0) + (qualifyingUkeire ?? 0) * 12 + effectiveRem * 2 + Math.min(maxFan, 24) + mcr.score
          : effectiveRem * 4 + mcr.score * 3;
      evaluated.push({
        discard: wire,
        shanten,
        totalRemaining: effectiveRem,
        effectiveTiles: draws,
        waits,
        hasValid8Fan: summary.hasValid8Fan,
        maxFan,
        qualifyingUkeire,
        verified8Fan,
        estFan: mcr.estFan,
        routeTags: mcr.tags,
        rankScore,
        isBest: false,
      });
    }
    evaluated.sort((a, b) =>
      a.shanten - b.shanten
      || b.rankScore - a.rankScore
      || (b.qualifyingUkeire ?? 0) - (a.qualifyingUkeire ?? 0)
      || b.totalRemaining - a.totalRemaining
      || b.estFan - a.estFan);
    const minShanten = evaluated[0]?.shanten ?? 99;
    discards = minShanten === 0
      ? evaluated.filter(d => d.shanten === 0)
      : evaluated.filter(d => d.shanten === minShanten).slice(0, 5);
  }

  const bestShanten = discards[0]?.shanten ?? calcShanten(counts, meldCount);
  const validGroups = discards.filter(d => d.shanten === 0 && d.hasValid8Fan);
  const baseHasValid8Fan = validGroups.length > 0;
  let badgeLabel = "";
  let badgeTone: HandAdvice["badgeTone"] = "shanten";
  if (bestShanten <= -1) {
    badgeLabel = "和牌型";
    badgeTone = "tenpai";
  } else if (bestShanten === 0) {
    if (validGroups.length > 0) {
      const faces = validGroups.map(g => g.waits.filter(w => w.canWin).length);
      const minFaces = Math.min(...faces);
      const maxFaces = Math.max(...faces);
      badgeLabel = minFaces === maxFaces ? `${maxFaces}面听` : `${minFaces}–${maxFaces}面听`;
      badgeTone = "tenpai";
    } else {
      badgeLabel = "听 · 不足8番";
      badgeTone = "cheap";
    }
  } else {
    badgeLabel = `${bestShanten}向听`;
    badgeTone = "shanten";
  }

  const tenpaiDiscards = new Set(
    validGroups.filter(d => d.discard > 0).map(d => d.discard),
  );
  const bestDiscards = new Set<number>();
  let recommendKind: HandAdvice["recommendKind"];
  if (totalCount === 14 && discards.length > 0) {
    if (bestShanten === 0 && validGroups.length > 0) {
      const topScore = validGroups[0].rankScore;
      for (const g of validGroups) {
        if (g.discard > 0 && g.rankScore === topScore) bestDiscards.add(g.discard);
      }
      if (bestDiscards.size > 0) recommendKind = "tenpai";
    } else if (bestShanten >= 1 && discards[0].totalRemaining > 0) {
      const topScore = discards[0].rankScore;
      for (const d of discards) {
        if (d.discard > 0 && d.rankScore === topScore) bestDiscards.add(d.discard);
      }
      if (bestDiscards.size > 0) recommendKind = "best";
    }
  }
  for (const d of discards) d.isBest = bestDiscards.has(d.discard);

  const claims = buildClaimAdvice(snap, counts, meldCount, known, bestShanten, baseHasValid8Fan);
  const adviceByActionKey = new Map<string, ClaimAdvice>();
  for (const c of claims) adviceByActionKey.set(actionAdviceKey(c.action), c);

  return {
    shanten: bestShanten,
    badgeLabel,
    badgeTone,
    tenpaiDiscards,
    bestDiscards,
    recommendKind,
    discards,
    claims,
    adviceByActionKey,
  };
}
