import { expect, it } from "vitest";
import { create } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import { analyzeTable, calcShanten, wireToIndex } from "../src/table/hand_advisor";

function countsOf(tiles: number[]) {
  const counts = new Uint8Array(34);
  for (const w of tiles) {
    const idx = wireToIndex(w);
    if (idx < 0) throw new Error(`bad tile ${w}`);
    counts[idx]++;
  }
  return counts;
}

it("calculates standard and MCR special-hand shanten accurately", () => {
  // 标准 0 向听（听一万/四万）
  expect(calcShanten(countsOf([
    0x12, 0x13, 0x24, 0x25, 0x26, 0x37, 0x38, 0x39, 0x41, 0x41, 0x41, 0x51, 0x51,
  ]), 0)).toBe(0);
  // 含 1 副露的 2 向听（3 搭子 + 1 雀头，还缺 3 组面子）
  expect(calcShanten(countsOf([
    0x12, 0x13, 0x24, 0x25, 0x37, 0x39, 0x41, 0x41, 0x51, 0x52,
  ]), 1)).toBe(2);
  // 七对 0 向听（允许四张相同算两对）
  expect(calcShanten(countsOf([
    0x11, 0x11, 0x11, 0x11, 0x12, 0x12, 0x23, 0x23, 0x34, 0x34, 0x41, 0x41, 0x51,
  ]), 0)).toBe(0);
  // 十三幺 0 向听
  expect(calcShanten(countsOf([
    0x11, 0x19, 0x21, 0x29, 0x31, 0x39, 0x41, 0x42, 0x43, 0x44, 0x51, 0x52, 0x53,
  ]), 0)).toBe(0);
  // 全不靠 0 向听（147万 258条 369饼 东南西北）
  expect(calcShanten(countsOf([
    0x11, 0x14, 0x17, 0x22, 0x25, 0x28, 0x33, 0x36, 0x39, 0x41, 0x42, 0x43, 0x44,
  ]), 0)).toBe(0);
  // 组合龙 0 向听（147万 258条 369饼 + 12万 东东，听三万）
  expect(calcShanten(countsOf([
    0x11, 0x14, 0x17, 0x22, 0x25, 0x28, 0x33, 0x36, 0x39, 0x12, 0x13, 0x41, 0x41,
  ]), 0)).toBe(0);
});

it("classifies 8-fan tenpai, cheap tenpai, discard efficiency and disables in ranked", () => {
  const seats = [{}, {}, {}, {}];
  // 13 张听牌，但服务端给出不足 8 番
  const cheapSnap = create(pb.S2CGameSnapshotSchema, {
    seat: 0, phase: 1, seats,
    hand: Uint8Array.of(0x11, 0x12, 0x13, 0x24, 0x25, 0x26, 0x36, 0x37, 0x38, 0x17, 0x18, 0x19, 0x42),
    waits: [{ discard: 0, tile: 0x42, remaining: 3, selfDraw: false, discardWin: false, discardFan: 1, selfDrawFan: 2 }],
  });
  const cheapAdvice = analyzeTable(cheapSnap);
  expect(cheapAdvice?.shanten).toBe(0);
  expect(cheapAdvice?.badgeLabel).toBe("听 · 不足8番");
  expect(cheapAdvice?.badgeTone).toBe("cheap");

  // 14 张满 8 番 1 面听
  const tenpaiSnap = create(pb.S2CGameSnapshotSchema, {
    seat: 0, current: 0, phase: 1, turnId: 5, awaitingAction: true, seats,
    hand: Uint8Array.of(0x11, 0x12, 0x13, 0x11, 0x12, 0x13, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x41, 0x41),
    legalActions: [{ type: pb.ActionType.ACT_DISCARD, tile: 0x41, turnId: 5 }],
    waits: [{ discard: 0x41, tile: 0x41, remaining: 2, selfDraw: true, discardWin: true, discardFan: 12, selfDrawFan: 13 }],
  });
  const tenpaiAdvice = analyzeTable(tenpaiSnap);
  expect(tenpaiAdvice?.badgeLabel).toBe("1面听");
  expect(tenpaiAdvice?.badgeTone).toBe("tenpai");
  expect(tenpaiAdvice?.tenpaiDiscards.has(0x41)).toBe(true);

  // 排位赛严格关闭
  const rankedSnap = create(pb.S2CGameSnapshotSchema, {
    ...tenpaiSnap,
    competition: create(pb.CompetitionViewSchema, { ranked: true }),
  });
  expect(analyzeTable(rankedSnap)).toBeUndefined();
});

it("evaluates peng and kong claims using server claimHints and shanten transitions", () => {
  const claimSnap = create(pb.S2CGameSnapshotSchema, {
    seat: 1, current: 0, phase: 2, turnId: 9, offeredTile: 0x52, awaitingAction: true,
    seats: [{ discards: Uint8Array.of(0x52) }, {}, {}, {}],
    hand: Uint8Array.of(
      0x11, 0x12, 0x13, 0x11, 0x12, 0x13, 0x11, 0x12, 0x13, 0x52, 0x52, 0x41, 0x41,
    ),
    legalActions: [
      { type: pb.ActionType.ACT_PASS, turnId: 9 },
      { type: pb.ActionType.ACT_PENG, tile: 0x52, turnId: 9 },
    ],
    claimHints: [{
      type: pb.ActionType.ACT_PENG,
      tile: 0x52,
      waits: [{ discard: 0x41, tile: 0x41, remaining: 2, discardWin: true, selfDraw: true, discardFan: 16, selfDrawFan: 17 }],
    }],
  });
  const advice = analyzeTable(claimSnap);
  expect(advice?.claims).toHaveLength(1);
  expect(advice?.claims[0].verdict).toBe("recommend");
  expect(advice?.claims[0].hasValid8Fan).toBe(true);
  expect(advice?.claims[0].reason).toContain("听牌且满8番");
});

it("ranks optimal 8-fan discard first using MCR potential and server 1-shanten hints", () => {
  const seats = [{}, {}, {}, {}];
  // 类似截图的 2 向听起手：东家东风圈，打客风南（0x42）保留门清/平和/无字路线
  const twoShanten = create(pb.S2CGameSnapshotSchema, {
    seat: 0, current: 0, phase: 1, wind: 0x41, turnId: 9, awaitingAction: true, seats,
    hand: Uint8Array.of(
      0x12, 0x13, 0x14, 0x15, 0x15,
      0x21, 0x22, 0x22, 0x28, 0x29,
      0x31, 0x33, 0x35,
      0x42,
    ),
    legalActions: [
      0x12, 0x13, 0x14, 0x15, 0x21, 0x22, 0x28, 0x29, 0x31, 0x33, 0x35, 0x42,
    ].map(tile => ({ type: pb.ActionType.ACT_DISCARD, tile, turnId: 9 })),
  });
  const adv2 = analyzeTable(twoShanten)!;
  expect(adv2.shanten).toBe(2);
  expect(adv2.recommendKind).toBe("best");
  expect(adv2.bestDiscards.has(0x42)).toBe(true);
  expect(adv2.discards[0].isBest).toBe(true);
  expect(adv2.discards[0].routeTags.length).toBeGreaterThan(0);

  // 1 向听：服务端 DiscardHint 确认打 0x43 有 8 番进听，打 0x11 虽然原始进张高但 0 进听
  const oneShanten = create(pb.S2CGameSnapshotSchema, {
    seat: 0, current: 0, phase: 1, wind: 0x41, turnId: 10, awaitingAction: true, seats,
    hand: Uint8Array.of(
      0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x18, 0x18, 0x12, 0x12, 0x15, 0x17, 0x19, 0x43,
    ),
    legalActions: [
      { type: pb.ActionType.ACT_DISCARD, tile: 0x43, turnId: 10 },
      { type: pb.ActionType.ACT_DISCARD, tile: 0x11, turnId: 10 },
    ],
    discardHints: [
      { discard: 0x11, shanten: 1, ukeire: 16, qualifyingUkeire: 0, maxFan: 5, verified8fan: true },
      { discard: 0x43, shanten: 1, ukeire: 8, qualifyingUkeire: 8, maxFan: 24, verified8fan: true },
    ],
  });
  const adv1 = analyzeTable(oneShanten)!;
  expect(adv1.shanten).toBe(1);
  expect(adv1.discards[0].discard).toBe(0x43);
  expect(adv1.discards[0].verified8Fan).toBe(true);
  expect(adv1.discards[0].qualifyingUkeire).toBe(8);
  expect(adv1.bestDiscards.has(0x43)).toBe(true);
  expect(adv1.bestDiscards.has(0x11)).toBe(false);
});
