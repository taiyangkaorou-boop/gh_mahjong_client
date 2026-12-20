// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import { ActionType, S2CDealSchema, S2CGameEventSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
import { loadHistory, loadReplay } from "../src/replay/match_history";
import { ReplayArchive } from "../src/replay/replay_archive";

vi.mock("../src/replay/match_history", () => ({ loadHistory: vi.fn(), loadReplay: vi.fn() }));
afterEach(() => { render(null, document.body); vi.resetAllMocks(); });
const row = { match_id: "m", room_id: "000001", seat: 0, hu_kind: 0, score: 0, fan: 0 };
const button = (name: string) => [...document.querySelectorAll("button")].find(b => b.textContent === name)!;
it("looks up existing shares and favorites before offering actions from the settlement", async () => {
  vi.mocked(loadHistory).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([{ ...row, favorite: true, has_share: true, can_share: true }]);
  vi.mocked(loadReplay).mockResolvedValue([
    { atMs: 0, body: create(S2CDealSchema, { hand: Uint8Array.of(17), wind: 65 }) },
    { atMs: 1, body: create(S2CSettleSchema, { scores: [0, 0, 0, 0], hands: Uint8Array.of(17, 255, 255, 255, 255) }) },
  ]);
  await act(async () => render(<ReplayArchive initial={{ match_id: "m", room_id: "000001" }}
    token="t" back="返回房间" close={vi.fn()} />, document.body));
  await vi.waitFor(() => expect(button("重新读取收藏与分享状态")).toBeDefined());
  expect(button("生成分享码")).toBeUndefined();
  expect(button("播放")).toBeDefined();
  await act(async () => button("重新读取收藏与分享状态").click());
  await vi.waitFor(() => expect(button("撤销分享")).toBeDefined());
  expect(button("取消收藏")).toBeDefined();
  expect(loadReplay).toHaveBeenCalledTimes(1);
});
it("opens history in server order and steps to settlement without live action buttons", async () => {
  vi.mocked(loadHistory).mockResolvedValue([row]);
  vi.mocked(loadReplay).mockResolvedValue([
    { atMs: 0, body: create(S2CDealSchema, { hand: Uint8Array.of(17), wind: 65 }) },
    { atMs: 4000, body: create(S2CSettleSchema, { scores: [0,0,0,0], hands: Uint8Array.of(17,255,255,255,255) }) },
  ]);
  await act(async () => { render(<ReplayArchive back="返回大厅" token="t" close={vi.fn()}/>, document.body); });
  await vi.waitFor(() => expect(button("查看回放")).toBeDefined());
  await act(async () => { button("查看回放").click(); });
  await vi.waitFor(() => expect(button("下一帧")).toBeDefined());
  expect(document.querySelector(".hand button")).toBeNull();
  await act(async () => { button("下一帧").click(); });
  expect(document.querySelectorAll(".score")).toHaveLength(4);
  await act(async () => { button("上一帧").click(); });
  expect(document.querySelector(".settlement")).toBeNull();
  await act(async () => { button("返回战绩").click(); });
  await vi.waitFor(() => expect(button("查看回放")).toBeDefined());
});
it("offers retry on delayed persistence and aborts an in-flight request on exit", async () => {
  vi.mocked(loadReplay).mockRejectedValueOnce(new Error("尚未就绪")).mockReturnValue(new Promise(() => {}));
  await act(async () => { render(<ReplayArchive initial={row} back="返回房间" token="t" close={vi.fn()}/>, document.body); });
  await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toBe("尚未就绪"));
  await act(async () => { button("重试").click(); });
  const signal = vi.mocked(loadReplay).mock.calls[1][2];
  render(null, document.body);
  expect(signal.aborted).toBe(true);
});

it("switches between all seats at the exact frame, including tied timestamps, and reuses downloaded views", async () => {
  vi.mocked(loadReplay).mockImplementation(async (_id, _token, _signal, seat = 0) => [
    { atMs: 0, body: create(S2CDealSchema, { seat, hand: Uint8Array.of(17 + seat), wind: 65 }) },
    { atMs: 100, body: create(S2CGameEventSchema, { seat: 0, turnId: 2, type: ActionType.ACT_DISCARD, tile: 17 }) },
    { atMs: 100, body: create(S2CGameEventSchema, { seat: 1, turnId: 3, type: ActionType.ACT_DRAW, tile: seat === 1 ? 33 : 0 }) },
    { atMs: 200, body: create(S2CSettleSchema, { scores: [0,0,0,0], hands: Uint8Array.of(255,18,33,255,19,255,20,255) }) },
  ]);
  await act(async () => { render(<ReplayArchive initial={row} token="t" back="返回" close={vi.fn()}/>, document.body); });
  await act(async () => { button("下一帧").click(); });
  async function switchSeat(seat: number) {
    await act(async () => {
      const picker = document.querySelector<HTMLSelectElement>('[aria-label="回放视角"]')!;
      picker.value = String(seat); picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(document.querySelector(".playback input")?.getAttribute("max"), document.body.textContent ?? "").toBe("3"));
    expect(document.querySelector<HTMLInputElement>(".playback input")!.value).toBe("1");
  }
  for (const seat of [1,2,3,0,1]) await switchSeat(seat);
  expect(vi.mocked(loadReplay)).toHaveBeenCalledTimes(4);
  expect(document.querySelector('[aria-label="南家手牌"]')?.textContent).toBeDefined();
  expect(document.querySelector('[aria-label="南家"] strong')?.textContent).toBe("南家");
  await act(async () => { button("下一帧").click(); });
  expect(document.querySelector(".playback strong")?.textContent).toContain("南家摸牌");
  expect(document.querySelector('[aria-label="南家手牌"]')?.querySelectorAll("img")).toHaveLength(2);
});

it("reveals four matching frames and the actor's concealed kong only after opting in", async () => {
  vi.mocked(loadReplay).mockImplementation(async (_id, _token, _signal, seat = 0) => [
    { atMs: 0, body: create(S2CDealSchema, { seat, hand: seat === 1 ? Uint8Array.of(18, 18, 18, 18) : Uint8Array.of(17 + seat), wind: 65 }) },
    { atMs: 1, privateTile: seat === 1 ? 18 : undefined, body: create(S2CGameEventSchema, { seat: 1, turnId: 3, type: ActionType.ACT_GANG_AN }) },
    { atMs: 3, body: create(S2CSettleSchema, { scores: [0, 0, 0, 0], hands: Uint8Array.of(17, 255, 255, 19, 255, 20, 255) }) },
  ]);
  await act(async () => render(<ReplayArchive initial={row} token="t" back="返回" close={vi.fn()} />, document.body));
  expect(document.querySelectorAll(".hand")).toHaveLength(1);
  await act(async () => button("全明牌复盘").click());
  await vi.waitFor(() => expect(document.querySelectorAll(".hand")).toHaveLength(4));
  expect(document.querySelectorAll(".hand button")).toHaveLength(0);
  await act(async () => button("下一帧").click());
  expect(document.querySelector(".xiajia .fulou .mianzi")?.getAttribute("aria-label")).toContain("暗杠 二万");
  await act(async () => button("单家视角").click());
  expect(document.querySelectorAll(".hand")).toHaveLength(1);
  expect(document.querySelector(".xiajia .fulou .mianzi")?.getAttribute("aria-label")).toBe("暗杠");
});
it("refuses to combine streams with different actors at the same time", async () => {
  vi.mocked(loadReplay).mockImplementation(async (_id, _token, _signal, seat = 0) => [
    { atMs: 0, body: create(S2CDealSchema, { seat, hand: Uint8Array.of(17), wind: 65 }) },
    { atMs: 1, body: create(S2CGameEventSchema, { seat, turnId: 3, type: ActionType.ACT_DISCARD, tile: 17 }) },
    { atMs: 3, body: create(S2CSettleSchema, { scores: [0, 0, 0, 0], hands: Uint8Array.of(255, 255, 255, 255) }) },
  ]);
  await act(async () => render(<ReplayArchive initial={row} token="t" back="返回" close={vi.fn()} />, document.body));
  await act(async () => button("全明牌复盘").click());
  await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toContain("不一致"));
  expect(document.querySelector(".board")).toBeNull();
});

it("displays dynamic total_hands, mode label and dissolved state in history rows", async () => {
  vi.mocked(loadHistory).mockResolvedValue([{
    ...row, mode: 5, hand: 3, total_hands: 4, ranked: true, total: 12, placement: 1, dissolved: true,
  }]);
  await act(async () => render(<ReplayArchive back="返回大厅" token="t" close={vi.fn()} />, document.body));
  await vi.waitFor(() => expect(document.body.textContent).toContain("第 3 / 4 局"));
  expect(document.body.textContent).toContain("计分赛");
  expect(document.body.textContent).toContain("已解散");
});

it("hydrates total_hands from /v1/series when match history omits it", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: url.endsWith("/series"),
    status: url.endsWith("/series") ? 200 : 404,
    json: async () => [{
      series_id: "s4", room_id: "001234", ranked: true, total_hands: 4, completed_hands: 3,
      finished: false, dissolved: true, players: [1, 2, 3, 4], totals: [12, -4, -4, -4],
      ranks: [1, 2, 2, 2], table_points_x12: null,
    }],
  })));
  vi.mocked(loadHistory).mockResolvedValue([{
    ...row, competition_id: "s4", mode: 5, hand: 3, ranked: true, total: 12, placement: 1, dissolved: true,
  }]);
  await act(async () => render(<ReplayArchive back="返回大厅" token="t" close={vi.fn()} />, document.body));
  await vi.waitFor(() => expect(document.body.textContent).toContain("第 3 / 4 局"));
  vi.unstubAllGlobals();
});
