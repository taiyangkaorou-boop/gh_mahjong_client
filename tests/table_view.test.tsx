// @vitest-environment jsdom
import { render } from "preact";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import { TableState } from "../src/state/table_state";
import { Board, computeCountdown, DissolvePanel, Settlement, summarizeWaits, TableView, tileName, WatchView } from "../src/table/table_view";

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
  expect(document.querySelector(".felt.board .table-controls")).toBeTruthy();
  expect(document.querySelector(".felt.board .actions")).toBeTruthy();
  document.querySelector<HTMLButtonElement>(".drawn")!.click();
  expect(submit).toHaveBeenCalledWith(model.snapshot.legalActions[0]);
  expect(document.querySelector(".actions")?.textContent).toBe("吃 一万·二万·三万");
  model.deadline = performance.now() + 4000;
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".felt.board .center-timer.urgent")).toBeTruthy();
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
  expect(summarizeWaits([
    create(pb.WaitHintSchema, { discard: 0, tile: 17, remaining: 2, selfDraw: true }),
    create(pb.WaitHintSchema, { discard: 0, tile: 18, remaining: 1, discardWin: true }),
    create(pb.WaitHintSchema, { discard: 0, tile: 19, remaining: 4 }),
  ]).label).toBe("2面听");
  expect(summarizeWaits([
    create(pb.WaitHintSchema, { discard: 17, tile: 20, remaining: 1, selfDraw: true }),
    create(pb.WaitHintSchema, { discard: 18, tile: 21, remaining: 2, selfDraw: true }),
    create(pb.WaitHintSchema, { discard: 18, tile: 22, remaining: 1, discardWin: true }),
    create(pb.WaitHintSchema, { discard: 18, tile: 23, remaining: 1, discardWin: true }),
  ]).label).toBe("1–3面听");
  expect(summarizeWaits([create(pb.WaitHintSchema, { discard: 0, tile: 19, remaining: 4 })]).label).toBe("");

  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.status = "online";
  model.deadline = Infinity;
  const competition = create(pb.CompetitionViewSchema, {
players: [4n, 2n, 1n, 3n], hand: 16, ranked: false,
    ranks: [1, 1, 1, 4], totals: [1, 1, 1, -3], standardTwelfths: [28, 28, 28, 0], complete: true
});
  model.snapshot = create(pb.S2CGameSnapshotSchema, {
seat: 0, current: 0, phase: 1, seats: [{}, {}, {}, {}], wind: 68, competition, turnId: (15 << 16) + 2,
    hand: Uint8Array.of(17, 18), awaitingAction: true,
    legalActions: [{ type: pb.ActionType.ACT_DISCARD, tile: 18, turnId: (15 << 16) + 2 }],
    waits: [{ tile: 17, discard: 18, remaining: 2, selfDraw: true }, { tile: 19, discard: 18, remaining: 4 }]
});
  render(<TableView model={model} />, document.body);
  expect(document.body.textContent).toContain("第 2 回合");
  expect(document.body.textContent).toContain("北圈");
  expect(document.querySelector(".hand button[data-tenpai]")?.getAttribute("data-tile")).toBe("18");
  const toggle = document.querySelector<HTMLButtonElement>(".felt.board .waits .waits-toggle")!;
  expect(toggle.textContent).toContain("1面听");
  expect(document.querySelector(".waits-popover")).toBeNull();
  toggle.click();
  render(<TableView model={model} />, document.body);
  const popover = document.querySelector(".waits-popover");
  expect(popover?.textContent).toContain("打二万 听");
  expect(popover?.textContent).toContain("一万 × 2 · 仅自摸");
  expect(popover?.textContent).toContain("共 2 张");
  expect(popover?.querySelector('.waits-chip .tile[data-tile="17"]')).toBeTruthy();
  toggle.click();
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".waits-popover")).toBeNull();

  // 排位赛严格隐藏听牌与决策提示
  model.snapshot.competition!.ranked = true;
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".felt.board .waits")).toBeNull();
  expect(document.querySelector(".hand button[data-tenpai]")).toBeNull();

  render(<Settlement result={create(pb.S2CSettleSchema, { competition })} />, document.body);
  expect(document.querySelectorAll(".standings .score")).toHaveLength(4);
  expect(document.body.textContent).toContain("2.33 标准分");
});

it("shows shanten efficiency, cheap tenpai and claim decision badges outside ranked", () => {
  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.status = "online";
  model.deadline = Infinity;
  model.snapshot = create(pb.S2CGameSnapshotSchema, {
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
  render(<TableView model={model} />, document.body);
  const toggle = document.querySelector<HTMLButtonElement>(".felt.board .waits .waits-toggle")!;
  expect(toggle.textContent).toContain("决策");
  expect(document.querySelector('.actions button[data-advice="recommend"]')?.textContent).toContain("碰");
  toggle.click();
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".waits-claims")?.textContent).toContain("推荐");
  expect(document.querySelector(".waits-claims")?.textContent).toContain("听牌且满8番");
});

it("highlights the optimal 8-fan discard tile with fluorescent glow outside ranked", () => {
  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.status = "online";
  model.deadline = Infinity;
  model.snapshot = create(pb.S2CGameSnapshotSchema, {
    seat: 0, current: 0, phase: 1, wind: 0x41, turnId: 9, awaitingAction: true,
    seats: [{}, {}, {}, {}],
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
  render(<TableView model={model} />, document.body);
  expect(document.querySelector('.hand button[data-recommend="best"]')?.getAttribute("data-tile")).toBe(String(0x42));
  const toggle = document.querySelector<HTMLButtonElement>(".felt.board .waits .waits-toggle")!;
  toggle.click();
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".waits-popover .best-tag")?.textContent).toBe("推荐");

  model.snapshot.competition = create(pb.CompetitionViewSchema, { ranked: true });
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".hand button[data-recommend]")).toBeNull();
  expect(document.querySelector(".felt.board .waits")).toBeNull();
});

it("renders dynamic total hands, dissolve controls and read-only watch view", () => {
  const network = { send: vi.fn(() => 1), reconnect: vi.fn() };
  const model = new TableState(network, vi.fn());
  model.status = "online";
  model.user = create(pb.S2CAuthSchema, { uid: 2n, name: "乙" });
  model.dissolve = create(pb.S2CDissolveStateSchema, {
    voteId: "v1", eligible: [1n, 2n], agreed: [1n],
    status: pb.DissolveStatus.PENDING, remainingMs: 30000,
  });
  model.dissolveDeadline = Infinity;
  render(<DissolvePanel model={model} />, document.body);
  expect(document.body.textContent).toContain("已同意 1/2");
  [...document.querySelectorAll("button")].find(b => b.textContent === "拒绝解散")!.click();
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_DISSOLVE, { voteId: "v1", agree: false });

  const competition = create(pb.CompetitionViewSchema, { hand: 2, totalHands: 4, ranked: true, totals: [0, 0, 0, 0], ranks: [1, 1, 1, 1] });
  model.watchState = create(pb.S2CWatchStateSchema, { mode: pb.WatchMode.DELAYED, delayMs: 15000, roomId: "001234" });
  model.watchFrame = create(pb.S2CWatchFrameSchema, {
    roomId: "001234", revision: 1n, players: [1n, 2n, 3n, 4n], competition,
    board: create(pb.PublicBoardSchema, { seats: [{ handCount: 13 }, { handCount: 13 }, { handCount: 13 }, { handCount: 13 }], wind: 65, phase: 1 }),
  });
  render(<WatchView model={model} />, document.body);
  expect(document.body.textContent).toContain("第 2 / 4 局");
  expect(document.body.textContent).toContain("延迟 15 秒");
  expect(document.querySelectorAll(".hand button")).toHaveLength(0);
  expect(document.querySelector(".main .unknown-hand")).toBeNull();
  expect(document.querySelectorAll(".main .concealed .tile-back")).toHaveLength(13);

  model.watchFrame = undefined;
  render(<WatchView model={model} />, document.body);
  expect(document.body.textContent).toContain("延迟模式约需等待 15 秒");
  expect([...document.querySelectorAll("button")].find(b => b.textContent === "退出观战")).toBeDefined();

  render(<Settlement result={create(pb.S2CSettleSchema, { competition: { ...competition, complete: true } })} />, document.body);
  expect(document.body.textContent).toContain("排位积分");
});

it("renders graphical WinShowcase with separated winning tile, melds, flowers, staggered fan plaques and skip toggle", () => {
  const result = create(pb.S2CSettleSchema, {
    scores: [-16, 48, -16, -16], huKind: 1, winner: 1, fan: 12,
    fans: [{ id: 81, score: 1 }, { id: 82, score: 5 }],
    hands: Uint8Array.of(17, 255, 18, 19, 20, 65, 255, 21, 255, 22, 255),
  });
  const seats = [
    create(pb.GameSeatViewSchema),
    create(pb.GameSeatViewSchema, {
      melds: [{ type: pb.ActionType.ACT_PENG, offer: 1, tiles: Uint8Array.of(33, 33, 33) }],
      flowers: Uint8Array.of(97),
    }),
    create(pb.GameSeatViewSchema),
    create(pb.GameSeatViewSchema),
  ];
  render(<Settlement result={result} seats={seats} winningTile={65} motion />, document.body);
  expect(document.querySelector(".win-showcase")).toBeTruthy();
  expect(document.querySelectorAll(".win-standing .tile")).toHaveLength(3);
  expect(document.querySelector(".win-tile .tile")?.getAttribute("data-tile")).toBe("65");
  expect(document.querySelectorAll(".win-melds .mianzi")).toHaveLength(1);
  expect(document.querySelectorAll(".win-flowers .tile")).toHaveLength(1);
  expect(document.querySelectorAll(".fan-plaque")).toHaveLength(2);
  expect(document.querySelector(".win-total")?.textContent).toContain("总计 12 番");
  expect(document.querySelector(".settle-all-hands")).toBeNull();
  expect(document.querySelectorAll(".settle-scores .tile")).toHaveLength(0);
  [...document.querySelectorAll("button")].find(b => b.textContent === "展开四家底牌")!.click();
  render(<Settlement result={result} seats={seats} winningTile={65} motion />, document.body);
  expect(document.querySelectorAll(".settle-all-hands .tile").length).toBeGreaterThanOrEqual(7);
  [...document.querySelectorAll("button")].find(b => b.textContent === "跳过动画")!.click();
  render(<Settlement result={result} seats={seats} winningTile={65} motion={false} />, document.body);
  expect(document.querySelector(".win-showcase.settled-instant")).toBeTruthy();

  const discardWin = create(pb.S2CSettleSchema, { ...result, huKind: 2, discarder: 0 });
  render(<Settlement result={discardWin} seats={seats} winningTile={81} motion={false} />, document.body);
  expect(document.querySelectorAll(".win-standing .tile")).toHaveLength(4);
  expect(document.querySelector(".win-tile .tile")?.getAttribute("data-tile")).toBe("81");
});

it("splits the decision countdown into turn and reserve time with overtime and urgent states", () => {
  expect(computeCountdown(Infinity, 60000, 1000)).toBeUndefined();
  expect(computeCountdown(1000, 60000, 1000)).toBeUndefined();
  expect(computeCountdown(76000, 60000, 1000)).toEqual({
    turn: 15, extra: 60, total: 75, inExtra: false, urgent: false,
  });
  expect(computeCountdown(46000, 60000, 1000)).toEqual({
    turn: 0, extra: 45, total: 45, inExtra: true, urgent: false,
  });
  expect(computeCountdown(5200, 60000, 1000)).toEqual({
    turn: 0, extra: 5, total: 5, inExtra: true, urgent: true,
  });

  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.status = "online";
  const now = performance.now();
  model.deadline = now + 79500;
  model.snapshot = create(pb.S2CGameSnapshotSchema, {
    seat: 0, current: 0, phase: 1, turnId: 1, awaitingAction: true,
    seats: [{}, {}, {}, {}], extraLeftMs: [60000, 60000, 60000, 60000], turnMs: 20000,
  });
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".center-timer")?.textContent).toBe("20+60s");
  expect(document.querySelector(".center-timer.overtime")).toBeNull();
  expect(document.querySelector(".center-timer.urgent")).toBeNull();
  expect(document.querySelector(".rack-status")?.textContent).toBe("本次 20s · 局内 60s");

  model.deadline = performance.now() + 44500;
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".center-timer.overtime")?.textContent).toBe("0+45s");
  expect(document.querySelector(".rack-status[data-overtime]")?.textContent).toBe("本次 0s · 消耗局内 45s");

  model.snapshot.awaitingAction = false;
  model.snapshot.extraLeftMs = [42000, 60000, 60000, 60000];
  render(<TableView model={model} />, document.body);
  expect(document.querySelector(".center-timer")).toBeNull();
  expect(document.querySelector(".rack-status")?.textContent).toBe("等待牌桌更新 · 局内余 42s");
});
