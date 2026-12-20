// @vitest-environment jsdom
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import { Community } from "../src/app/community";
import { TableState } from "../src/state/table_state";

afterEach(() => { render(null, document.body); vi.unstubAllGlobals(); });
function setup(ranked = false) {
  const network = { send: vi.fn(() => 1), reconnect: vi.fn() };
  const model = new TableState(network, vi.fn());
  model.status = "online";
  model.room = create(pb.S2CRoomStateSchema, { roomId: "012345", seats: [{ uid: 1n }, {}, {}, {}] });
  model.user = create(pb.S2CAuthSchema, { uid: 1n });
  if (ranked) {
    model.isPlaying = true;
    model.room.competition = create(pb.CompetitionViewSchema, { ranked: true });
  }
  model.friends = create(pb.S2CFriendSyncSchema, { pending: [{ uid: 2n, name: "player" }], friends: [{ uid: 3n, name: "other", online: true }] });
  act(() => render(<Community model={model} token="t" />, document.body));
  return { model, network };
}
function click(label: string) {
  act(() => [...document.querySelectorAll("button")].find(b => b.textContent === label)!.click());
}
it("loads friends, accepts requests, invites online users, and dismisses the panel", () => {
  const { network } = setup();
  click("牌友 (1)");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_FRIEND_LIST, {});
  click("接受");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_FRIEND_RESP, { peer: 2n, accept: true });
  click("邀请入房");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_ROOM_INVITE, { uid: 3n });
  click("关闭");
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
it("disables sending ranked chat and allows reporting a player", () => {
  setup(true);
  click("聊天");
  expect(document.body.textContent).toContain("禁止发送");
  expect(document.querySelector("[aria-label=聊天内容]")).toBeNull();
  click("举报");
  expect(document.querySelector("form button.primary")?.hasAttribute("disabled")).toBe(true);
});

it("loads personal stats, rating and series history in the stats tab", async () => {
  const handStats = {
    hands: 4, wins: 1, self_draws: 1, discard_wins: 0, rob_kong_wins: 0, draws: 0,
    dealt_in: 0, robbed_kongs: 0, false_hu: 0, total_score: 24, max_winning_fan: 8,
    average_winning_fan: 8, win_rate: 0.25, deal_in_rate: 0, self_draw_share: 1,
  };
  const series = [{
    series_id: "s1", room_id: "001234", ranked: true, total_hands: 4, completed_hands: 4,
    finished: true, dissolved: false, players: [1, 2, 3, 4], totals: [24, -8, -8, -8],
    ranks: [1, 2, 2, 2], table_points_x12: [48, 12, 12, 12],
  }];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/stats")) return { ok: true, json: async () => ({ overall: handStats, by_mode: [], completed_series: 1, first_places: 1, series_win_rate: 1 }) };
    if (url.endsWith("/rating")) return { ok: true, json: async () => ({ rating: 1524, tier: "silver", rated_series: 1, recent: [] }) };
    if (url.endsWith("/series")) return { ok: true, json: async () => series };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  setup();
  click("排行榜");
  click("战绩统计");
  await vi.waitFor(() => expect(document.body.textContent).toContain("1524 · 白银"));
  expect(document.body.textContent).toContain("计分赛 · 4/4 局 · 已完赛");
});
