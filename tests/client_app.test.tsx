// @vitest-environment jsdom
import { render } from "preact";
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import { ClientApp } from "../src/app/client_app";
import { TableState } from "../src/state/table_state";

afterEach(() => render(null, document.body));
it("offers login before authentication and prevents room requests while queued", () => {
  const network = { send: vi.fn(() => 1), reconnect: vi.fn() };
  const model = new TableState(network, vi.fn());
  function draw() {
    render(<ClientApp model={model} token="test" login={vi.fn()} logout={vi.fn()} retry={vi.fn()}/>, document.body);
  }
  draw();
  expect(document.querySelector("h1")?.textContent).toBe("登录牌室");
  model.status = "online";
  model.user = create(pb.S2CAuthSchema, { uid: 1n, name: "甲" });
  model.isQueued = true;
  draw();
  const buttons = [...document.querySelectorAll("button")];
  expect(buttons.find(b => b.textContent === "创建房间")?.disabled).toBe(true);
  expect(buttons.find(b => b.textContent === "自动人机测试")?.disabled).toBe(true);
  buttons.find(b => b.textContent === "取消匹配")!.click();
  expect(network.send).toHaveBeenCalledWith(pb.Cmd.C2S_MATCH_CANCEL, {});
  model.isQueued = false;
  draw();
  const practice = [...document.querySelectorAll("button")].find(b => b.textContent === "自动人机测试")!;
  practice.click();
  practice.click();
  expect(network.send).toHaveBeenCalledTimes(2);
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_PRACTICE_START, {});
  model.receive({ seq: 1, cmd: pb.Cmd.S2C_ERROR, code: 6, body: null });
  expect(model.isStartingPractice).toBe(false);
  expect(model.notice).toContain("新版练习服");
});

it("enables start for the owner only after all four seats are ready", () => {
  const model = new TableState({ send: vi.fn(() => 1), reconnect: vi.fn() }, vi.fn());
  model.status = "online";
  model.user = create(pb.S2CAuthSchema, { uid: 1n });
  model.room = create(pb.S2CRoomStateSchema, { roomId: "000001", owner: 1n, seats: [
    { uid: 1n, ready: false }, { uid: 2n, ready: true }, { uid: 3n, ready: true }, { uid: 4n, ready: true }] });
  const start = () => {
    render(<ClientApp model={model} token="test" login={vi.fn()} logout={vi.fn()} retry={vi.fn()}/>, document.body);
    return [...document.querySelectorAll("button")].find(b => b.textContent === "开局");
  };
  expect(start()?.disabled).toBe(true);
  model.room.seats[0].ready = true;
  expect(start()?.disabled).toBe(false);
  model.user.uid = 2n;
  expect(start()).toBeUndefined();
});

it("selects separate competition and practice modes and accepts an invitation", () => {
  const network = { send: vi.fn(() => 1), reconnect: vi.fn() };
  const model = new TableState(network, vi.fn());
  model.status = "online";
  model.user = create(pb.S2CAuthSchema, { uid: 8n });
  model.invitation = create(pb.S2CRoomStateSchema, { inviteHint: "000012", sixteen: true });
  const draw = () => render(<ClientApp model={model} token="t" login={vi.fn()} logout={vi.fn()} retry={vi.fn()} />, document.body);
  draw();
  const click = (label: string) => [...document.querySelectorAll("button")].find(b => b.textContent === label)!.click();
  click("接受邀请");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_ROOM_JOIN, { roomId: "000012", acceptSixteen: true });
  const select = document.querySelector<HTMLSelectElement>(".rooms select")!;
  select.value = "16";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  draw();
  click("创建房间");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_ROOM_CREATE, { sixteen: true });
  click("开始练习");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_PRACTICE_START, { botLevel: 2 });
});

it("dispatches ranked 4-hand join, bot difficulty change and spectator room watch", () => {
  const network = { send: vi.fn(() => 1), reconnect: vi.fn() };
  const model = new TableState(network, vi.fn());
  model.status = "online";
  model.user = create(pb.S2CAuthSchema, { uid: 1n });
  const draw = () => render(<ClientApp model={model} token="t" login={vi.fn()} logout={vi.fn()} retry={vi.fn()} />, document.body);
  draw();
  const matchSelect = document.querySelector<HTMLSelectElement>(".match-card select")!;
  matchSelect.value = "ranked-4";
  matchSelect.dispatchEvent(new Event("change", { bubbles: true }));
  draw();
  [...document.querySelectorAll("button")].find(b => b.textContent === "开始匹配")!.click();
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_RANKED_JOIN, { totalHands: 4 });

  model.room = create(pb.S2CRoomStateSchema, { roomId: "000010", owner: 1n, seats: [{ uid: 1n }, {}, {}, {}] });
  draw();
  const botSelect = document.querySelector<HTMLSelectElement>('[aria-label="房间人机难度"]')!;
  botSelect.value = "3";
  botSelect.dispatchEvent(new Event("change", { bubbles: true }));
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_BOT_DIFFICULTY, { level: 3 });
});

it("lets the owner add, fill and kick bots only in single-hand waiting rooms", () => {
  const network = { send: vi.fn(() => 1), reconnect: vi.fn() };
  const model = new TableState(network, vi.fn());
  model.status = "online";
  model.user = create(pb.S2CAuthSchema, { uid: 1n });
  model.room = create(pb.S2CRoomStateSchema, {
    roomId: "000020", owner: 1n, botLevel: 0,
    seats: [{ uid: 1n, name: "房主", online: true }, {}, {}, {}],
  });
  const draw = () => render(<ClientApp model={model} token="t" login={vi.fn()} logout={vi.fn()} retry={vi.fn()} />, document.body);
  draw();
  const addButtons = [...document.querySelectorAll("button")].filter(b => b.textContent === "添加电脑");
  expect(addButtons).toHaveLength(3);
  addButtons[0].click();
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_ROOM_ADD_BOT, { seat: 1, fillAll: false, botLevel: 0 });
  [...document.querySelectorAll("button")].find(b => b.textContent === "补齐电脑")!.click();
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_ROOM_ADD_BOT, { seat: 0, fillAll: true, botLevel: 0 });

  model.room.seats[1] = create(pb.SeatInfoSchema, { uid: -5n, name: "电脑2", ready: true, online: true });
  draw();
  expect(document.body.textContent).toContain("电脑 · 已准备");
  [...document.querySelectorAll("button")].find(b => b.textContent === "移出 电脑2")!.click();
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_ROOM_KICK, { uid: -5n });

  model.user.uid = 2n;
  draw();
  expect([...document.querySelectorAll("button")].some(b => b.textContent === "添加电脑" || b.textContent === "补齐电脑")).toBe(false);

  model.user.uid = 1n;
  model.room.sixteen = true;
  draw();
  expect([...document.querySelectorAll("button")].some(b => b.textContent === "添加电脑" || b.textContent === "补齐电脑")).toBe(false);
});
