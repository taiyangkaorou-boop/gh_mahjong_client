// @vitest-environment jsdom
import { render } from "preact";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import { TableState } from "../src/state/table_state";
import { Board, Settlement, TableView, tileName } from "../src/table/table_view";

afterEach(() => render(null, document.body));
it("labels all suits, flowers and invalid tiles", () => {
  expect([17, 41, 49, 68, 83, 97, 104, 0, 26].map(tileName))
    .toEqual(["一万", "九条", "一饼", "北", "白", "梅", "冬", "未知牌", "未知牌"]);
});

it("renders four relative seats and exposes only the exact actionable hand tiles and claims", () => {
  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.status = "online";
  model.deadline = Infinity;
  model.snapshot = create(pb.S2CGameSnapshotSchema, { seat: 2, current: 2, phase: 1, turnId: 2,
    hand: Uint8Array.of(17, 18), drawnTile: 17, seats: [{}, {}, {}, {}], awaitingAction: true,
    legalActions: [{ type: 2, tile: 17, turnId: 2 }, { type: 1, turnId: 1 }, { type: 3, chiMid: 18, turnId: 2 }] });
  const submit = vi.spyOn(model, "submit").mockImplementation(() => {});
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".pos-0")?.getAttribute("aria-label")).toBe("西家");
  expect(document.querySelectorAll(".hand button")).toHaveLength(1);
  document.querySelector<HTMLButtonElement>(".drawn")!.click();
  expect(submit).toHaveBeenCalledWith(model.snapshot.legalActions[0]);
  expect(document.querySelector(".actions")?.textContent).toBe("吃 一万·二万·三万");
  model.snapshot.awaitingAction = false;
  render(<TableView model={model} />, document.body);
  expect(document.querySelectorAll("button")).toHaveLength(0);
});

it("shows signed settlement scores, final hands and the server fan list", () => {
  const result = create(pb.S2CSettleSchema, { scores: [-8, -8, -8, 24], huKind: 1, winner: 3,
    fan: 5, fans: [{ id: 82, score: 5 }], hands: Uint8Array.of(17, 255, 255, 255, 65, 255) });
  render(<Settlement result={result} />, document.body);
  expect(document.body.textContent).toContain("明暗杠 5 番");
  expect(document.body.textContent).toContain("北家和牌");
  expect(document.querySelector(".score:last-child")?.textContent).toBe("北家东+24");
});

it("keeps rivers, flowers, melds and concealed hands with their relative seats in replay", () => {
  const snap = create(pb.S2CGameSnapshotSchema, { seat: 1, current: 3, phase: 2, banker: 1,
    seats: [{ handCount: 13 }, { handCount: 3 }, { handCount: 7, flowers: Uint8Array.of(97, 104),
      discards: new Uint8Array(22).fill(49), melds: [{ type: pb.ActionType.ACT_PENG, offer: 1,
        tiles: Uint8Array.of(18, 18, 18) }] }, { handCount: 0 }],
    hand: Uint8Array.of(17, 35), drawnTile: 17 });
  render(<Board snap={snap} roomId="123456" rackStatus="回放"/>, document.body);
  expect(document.querySelector(".main .drawn")?.getAttribute("data-tile")).toBe("17");
  expect(document.querySelector(".main .unknown-hand")?.textContent).toContain("1 张");
  expect(document.querySelector(".xiajia .flowers")?.textContent).toContain("梅 冬");
  expect(document.querySelectorAll(".xiajia .river[data-long] .tile")).toHaveLength(22);
  expect(document.querySelector(".xiajia .fulou .rotate .tile")?.getAttribute("data-tile")).toBe("18");
  expect(document.querySelectorAll(".xiajia .concealed .tile-back")).toHaveLength(7);
  expect(document.querySelectorAll(".shangjia .concealed .tile-back")).toHaveLength(13);
  expect(document.querySelector(".duimian .current")).toBeTruthy();
  expect(document.querySelector(".duimian .tile-back, .concealed img, button")).toBeNull();
});

it("renders concealed-kong animation with four backs and a static label when motion is disabled", () => {
  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.snapshot = create(pb.S2CGameSnapshotSchema, { seat: 0, seats: [{}, {}, {}, {}] });
  const cue = { id: 1, event: create(pb.S2CGameEventSchema, { type: pb.ActionType.ACT_GANG_AN, seat: 2 }) };
  render(<TableView model={model} cue={cue} motion/>, document.body);
  expect(document.querySelectorAll(".pos-2 .tile-motion .tile-back")).toHaveLength(4);
  expect(document.querySelector(".event-cue")?.textContent).toBe("西家暗杠");
  render(<TableView model={model} cue={cue} motion={false}/>, document.body);
  expect(document.querySelector(".tile-motion")).toBeNull();
  expect(document.querySelector(".event-cue.animated")).toBeNull();
});

it("renders server waits, wind rotation and tied final standings", () => {
  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  const competition = create(pb.CompetitionViewSchema, {
players: [4n, 2n, 1n, 3n], hand: 16, ranked: true,
    ranks: [1, 1, 1, 4], totals: [1, 1, 1, -3], standardTwelfths: [28, 28, 28, 0], complete: true
});
  model.snapshot = create(pb.S2CGameSnapshotSchema, {
seat: 0, seats: [{}, {}, {}, {}], wind: 68, competition, turnId: (15 << 16) + 2,
    waits: [{ tile: 17, discard: 18, remaining: 2, selfDraw: true }, { tile: 19, discard: 18, remaining: 4 }]
});
  render(<TableView model={model} />, document.body);
  expect(document.body.textContent).toContain("第 2 回合");
  expect(document.body.textContent).toContain("北圈");
  expect(document.querySelector(".waits")?.textContent).toContain("打二万 听一万 × 2 · 仅自摸共 2 张");
  render(<Settlement result={create(pb.S2CSettleSchema, { competition })} />, document.body);
  expect(document.querySelectorAll(".standings .score")).toHaveLength(4);
  expect(document.body.textContent).toContain("2.33 标准分");
});
