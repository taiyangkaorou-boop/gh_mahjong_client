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
