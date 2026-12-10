import { create } from "@bufbuild/protobuf";
import { expect, it } from "vitest";
import { ActionType as A, S2CDealSchema, S2CGameEventSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
import { buildTimeline } from "../src/replay/replay_timeline";
import type { ReplayFrame } from "../src/replay/match_history";

const match = { room_id: "000001", match_id: "game", seat: 1 };
const deal = (...hand: number[]): ReplayFrame => ({ atMs: 0, body: create(S2CDealSchema,
  { seat: 1, hand: Uint8Array.from(hand), banker: 0, turnId: 1 }) });
const event = (type: A, turnId: number, seat: number, tile: number, ...used: number[]): ReplayFrame =>
  ({ atMs: turnId * 100, body: create(S2CGameEventSchema, { type, turnId, seat, tile,
    tiles: Uint8Array.from(used), wallLeft: 20 }) });
const finish = (huKind: number, ...own: number[]): ReplayFrame =>
  ({ atMs: 1000, body: create(S2CSettleSchema, { matchId: "game", scores: [0, 0, 0, 0], huKind,
    hands: Uint8Array.of(255, ...own, 255, 255, 255) }) });

it("preserves each position across opening flowers, chi, discard and private draws", () => {
  const steps = buildTimeline([deal(17, 18, 33), event(A.ACT_BUHUA, 1, 3, 97),
    event(A.ACT_DISCARD, 2, 0, 19), event(A.ACT_CHI, 3, 1, 19, 17, 18),
    event(A.ACT_DISCARD, 4, 1, 33), event(A.ACT_DRAW, 5, 2, 0), finish(0)], match);
  expect(steps[0].position.wallLeft).toBeUndefined();
  expect(steps[1].position.current).toBe(0);
  expect([...steps[1].position.seats[3].flowers]).toEqual([97]);
  expect([...steps[2].position.seats[0].discards]).toEqual([19]);
  expect(steps[3].position.seats[0].discards).toHaveLength(0);
  expect(steps[3].position.seats[1].melds[0].offer).toBe(3);
  expect([...steps[3].position.hand]).toEqual([33]);
  expect(steps[5].position.drawnTile).toBe(0);
  expect(steps[5].position.seats[2].handCount).toBe(14);
});
it("preserves concealed kong ambiguity and narrows it only using subsequent visible events", () => {
  const hand = [17,17,17,17,18,18,18,18,19];
  const steps = buildTimeline([deal(...hand), event(A.ACT_GANG_AN, 2, 1, 0),
    event(A.ACT_DRAW, 2, 1, 33), event(A.ACT_DISCARD, 3, 1, 17), finish(0,17,17,17,19,33)], match);
  expect([...steps[1].position.hand]).toEqual([19]);
  expect(steps[1].position.seats[1].handCount).toBe(5);
  expect(steps[1].position.seats[1].melds[0].tiles.length).toBe(0);
  expect([...steps[2].position.hand]).toEqual([19,33]);
  expect([...steps[3].position.hand]).toEqual([17,17,17,19,33]);
  expect([...steps[0].position.hand]).toEqual(hand);
});
it("replays the exact concealed kong from two available quads and keeps the replacement draw separate", () => {
  const hand = [17,17,17,17,18,18,18,18,19];
  const kong = { ...event(A.ACT_GANG_AN, 2, 1, 0), privateTile: 18 };
  const steps = buildTimeline([deal(...hand), kong, event(A.ACT_DRAW, 2, 1, 33), finish(0)], match);
  expect([...steps[1].position.hand]).toEqual([17,17,17,17,19]);
  expect([...steps[1].position.seats[1].melds[0].tiles]).toEqual([18,18,18,18]);
  expect(steps[2].position.drawnTile).toBe(33);
  expect([...steps[2].position.hand]).toEqual([17,17,17,17,19,33]);
  expect(() => buildTimeline([deal(...hand), { ...kong, privateTile: 33 }, finish(0)], match)).toThrow("手牌");
  expect(() => buildTimeline([deal(...hand), { ...event(A.ACT_GANG_AN, 2, 2, 0), privateTile: 18 }, finish(0)], match)).toThrow("座位");
});
it("keeps the banker's opening draw through the opening flowers", () => {
  const first = { atMs: 0, body: create(S2CDealSchema, { seat: 1, banker: 1, turnId: 1,
    hand: Uint8Array.of(17,18) }), privateTile: 18 };
  const steps = buildTimeline([first, event(A.ACT_BUHUA, 1, 3, 97), event(A.ACT_DISCARD, 2, 1, 17), finish(0)], match);
  expect(steps.map(s => s.position.drawnTile)).toEqual([18,18,0,0]);
  expect(() => buildTimeline([{ ...first, privateTile: 33 }, finish(0)], match)).toThrow("进张");
});
it("upgrades a pung on a confirmed supplement and preserves it when the kong is robbed", () => {
  const frames = [deal(17,17,17), event(A.ACT_DISCARD, 2, 0, 17), event(A.ACT_PENG, 3, 1, 17,17,17),
    event(A.ACT_GANG_JIA, 4, 1, 17)];
  const robbed = buildTimeline([...frames, finish(3)], match);
  expect(robbed.at(-1)?.position.seats[1].melds[0].type).toBe(A.ACT_PENG);
  const made = buildTimeline([...frames, event(A.ACT_BUHUA, 5, 1, 97), event(A.ACT_DRAW, 5, 1, 18), finish(1,18)], match);
  expect(made[4].position.seats[1].melds[0]).toMatchObject({ type: A.ACT_GANG_JIA, offer: 5 });
  expect([...made[5].position.hand]).toEqual([18]);
});
it("removes three tiles for an exposed kong and rejects corrupt or mismatched frames", () => {
  const begin = [deal(17,17,17,18), event(A.ACT_DISCARD, 2, 0, 17)];
  const steps = buildTimeline([...begin, event(A.ACT_GANG_MING, 3, 1, 17,17,17,17), finish(0,18)], match);
  expect(steps[2].position.seats[1].handCount).toBe(1);
  expect(steps[2].position.seats[1].melds[0].tiles).toHaveLength(4);
  expect(() => buildTimeline(begin, match)).toThrow("结算");
  expect(() => buildTimeline([...begin, finish(0)], { ...match, seat: 0 })).toThrow("座位");
  expect(() => buildTimeline([...begin, finish(0)], { ...match, match_id: "wrong" })).toThrow("对局不符");
  expect(() => buildTimeline([...begin, event(A.ACT_PENG, 3, 1, 33,33,33), finish(0)], match)).toThrow("副露");
  expect(() => buildTimeline([...begin, event(A.ACT_DISCARD, 3, 1, 33), finish(0)], match)).toThrow("手牌");
});
