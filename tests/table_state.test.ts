import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import type { ServerFrame } from "../src/network/protocol_codec";
import { TableState } from "../src/state/table_state";
import { AnimationQueue } from "../src/animation/animation_queue";

function setup() {
  vi.useFakeTimers();
  let seq = 0;
  const network = { send: vi.fn(() => ++seq), reconnect: vi.fn() };
  let now = 0;
  const effects = { stage: vi.fn(), confirm: vi.fn(), reset: vi.fn() };
  const state = new TableState(network, vi.fn(), () => now, effects);
  state.connectionChanged("online", "");
  function push(body: ServerFrame["body"], cmd: ServerFrame["cmd"], seq = 0, code = 0) {
    state.receive({ body, cmd, seq, code });
  }
  const room = create(pb.S2CRoomStateSchema, { roomId: "000123", seats: [{}, { uid: 20n }, {}, {}], phase: 2 });
  push(create(pb.S2CAuthSchema, { uid: 20n }), pb.Cmd.S2C_AUTH);
  push(room, pb.Cmd.S2C_ROOM_STATE);
  function snap(turnId: number, seq: number, awaitingAction = true) {
    const body = create(pb.S2CGameSnapshotSchema, { roomId: room.roomId, seat: 1, seats: [
      { discards: Uint8Array.of(17), melds: [{ type: pb.ActionType.ACT_GANG_AN }] },
      { handCount: 2, flowers: Uint8Array.of(97) }, {}, {}],
      hand: Uint8Array.of(18, 19), current: 0, phase: 2, turnId, awaitingAction, waitMs: 4000,
      legalActions: [{ turnId, type: pb.ActionType.ACT_PASS }, { turnId, type: pb.ActionType.ACT_CHI, tile: 17, chiMid: 18 }] });
    push(body, pb.Cmd.S2C_GAME_SNAPSHOT, seq);
    return body;
  }
  return { state, network, effects, room, push, snap, setNow: (t: number) => { now = t; } };
}
afterEach(() => vi.useRealTimers());

it("refreshes an active table on foreground, coalesces requests and locks old actions", () => {
  const { state, network, snap } = setup();
  snap(2,1);
  state.resume();
  state.resume();
  expect(network.send.mock.calls).toEqual([[84, { includeWaits: true }], [84, { includeWaits: true }]]);
  expect(state.legalActions).toEqual([]);
  snap(3,2);
  expect(state.snapshot?.turnId).toBe(3);
  state.connectionChanged("retrying","");
  state.resume();
  expect(network.send).toHaveBeenCalledTimes(2);
});

it("releases staged effects only after the matching current snapshot commits", () => {
  const { state, effects, push, snap } = setup();
  push(create(pb.S2CGameEventSchema, { turnId: 5 }), pb.Cmd.S2C_GAME_EVENT);
  push(create(pb.S2CGameEventSchema, { turnId: 4 }), pb.Cmd.S2C_GAME_EVENT);
  expect(effects.stage).toHaveBeenCalledTimes(1);
  snap(5, 8);
  snap(4, 1);
  expect(effects.confirm).not.toHaveBeenCalled();
  effects.confirm.mockImplementation(() => expect(state.snapshot?.turnId).toBe(5));
  snap(5, 2);
  expect(effects.confirm).toHaveBeenCalledTimes(1);
  effects.reset.mockClear();
  state.connectionChanged("retrying", "断线");
  expect(effects.reset).toHaveBeenCalledTimes(1);
});

it("restores the entire private snapshot including concealed melds, rejects forged and repeated claims", () => {
  const { state, network, snap } = setup();
  const view = snap(4, 1);
  expect(state.snapshot).toBe(view);
  expect(state.snapshot?.seats[0].melds[0].tiles).toHaveLength(0);
  const chi = state.legalActions[1];
  state.submit({ ...chi, chiMid: 19 });
  expect(network.send).toHaveBeenCalledTimes(1);
  state.submit(chi);
  state.submit(chi);
  expect(network.send.mock.calls).toEqual([[84, { includeWaits: true }], [80, chi], [84, { includeWaits: true }]]);
  expect(state.legalActions).toEqual([]);
  snap(4, 3, false);
  expect(state.legalActions).toEqual([]);
});

it("coalesces seq-zero event bursts, ignores stale responses and restores after reconnect", () => {
  const { state, network, room, push, snap } = setup();
  const event = (turnId: number) => push(create(pb.S2CGameEventSchema, { turnId }), pb.Cmd.S2C_GAME_EVENT);
  event(8); event(9); event(9); event(7);
  expect(network.send).toHaveBeenCalledTimes(1);
  snap(8, 1);
  expect(state.snapshot).toBeUndefined();
  snap(9, 1);
  expect(state.snapshot).toBeUndefined();
  snap(9, 2);
  expect(state.snapshot?.turnId).toBe(9);
  state.connectionChanged("retrying", "网络中断");
  snap(12, 2);
  expect(state.legalActions).toEqual([]);
  state.connectionChanged("online", "");
  push(create(pb.S2CAuthSchema, { uid: 20n }), pb.Cmd.S2C_AUTH);
  push(room, pb.Cmd.S2C_ROOM_STATE);
  snap(13, 3, false);
  expect(state.snapshot?.turnId).toBe(13);
  vi.advanceTimersByTime(10000);
  expect(network.reconnect).not.toHaveBeenCalled();
});

it("rejects expired actions and mismatched rooms, and recovers on missing replies", () => {
  const { state, network, setNow, push, snap } = setup();
  const view = snap(2, 1);
  setNow(4000);
  state.submit(view.legalActions[0]);
  expect(network.send).toHaveBeenCalledTimes(1);
  push(create(pb.S2CGameEventSchema, { turnId: 3 }), pb.Cmd.S2C_GAME_EVENT);
  expect(() => push({ ...view, roomId: "999999" }, pb.Cmd.S2C_GAME_SNAPSHOT, 2)).toThrow("不匹配");
  push(create(pb.S2CGameEventSchema, { turnId: 4 }), pb.Cmd.S2C_GAME_EVENT);
  vi.advanceTimersByTime(8000);
  expect(network.reconnect).toHaveBeenCalledOnce();
});

it("preserves settlement across the waiting-room broadcast and ignores old snapshots", () => {
  const { state, room, push, snap } = setup();
  const settled = create(pb.S2CSettleSchema, { scores: [-8, 24, -8, -8], matchId: "m" });
  push(settled, pb.Cmd.S2C_SETTLE);
  push({ ...room, phase: 0 }, pb.Cmd.S2C_ROOM_STATE);
  snap(2, 1);
  expect(state.snapshot).toBeUndefined();
  expect(state.settlement).toBe(settled);
  push({ ...room, roomId: "234567", inviteHint: "234567" }, pb.Cmd.S2C_ROOM_STATE);
  expect(state.room?.roomId).toBe("000123");
  state.roomCommand(pb.Cmd.C2S_ROOM_LEAVE, {});
  expect(state.isLeaving).toBe(true);
  push(create(pb.S2CMatchStateSchema), pb.Cmd.S2C_MATCH_STATE, 3);
  expect(state.room).toBeUndefined();
  expect(state.settlement).toBeUndefined();
});

it("ignores the final sync error after settlement and retains unrelated request errors", () => {
  const { state, push } = setup();
  push(create(pb.S2CSettleSchema), pb.Cmd.S2C_SETTLE);
  push(null, pb.Cmd.S2C_ERROR, 1, pb.Code.BAD_STATE);
  expect(state.notice).toBe("");
  push(null, pb.Cmd.S2C_ERROR, 5, pb.Code.BAD_STATE);
  expect(state.notice).toContain("当前状态");
});

it("limits chat by UTF-8 bytes and drops stale room messages and kicked seats", () => {
  const { state, network, push, room } = setup();
  expect(state.sendChat("牌".repeat(22), true)).toBe(false);
  expect(state.sendChat(" 你好 ", true)).toBe(true);
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_CHAT, { roomOnly: true, text: new TextEncoder().encode("你好") });
  for (const roomId of ["other", room.roomId, ""]) push(create(pb.S2CChatSchema, { uid: 42n, roomId, text: Uint8Array.of(97) }), pb.Cmd.S2C_CHAT);
  expect(state.messages).toHaveLength(2);
  push(create(pb.S2CFriendSyncSchema, { friends: [{ uid: 42n }] }), pb.Cmd.S2C_FRIEND_SYNC);
  push(create(pb.S2CRoomExitSchema, { roomId: room.roomId, kicked: true }), pb.Cmd.S2C_ROOM_EXIT);
  expect(state.room).toBeUndefined();
  expect(state.messages).toHaveLength(1);
  expect(state.friends?.friends[0].uid).toBe(42n);
  state.connectionChanged("idle", "");
  expect(state.friends).toBeUndefined();
  expect(state.messages).toHaveLength(0);
});

it("freezes actions during recovery, forbids ranked chat and preserves intermission", () => {
  const { state, push, room, snap } = setup();
  room.competition = create(pb.CompetitionViewSchema, { hand: 2, ranked: true });
  room.recoveryMs = 60000;
  push(room, pb.Cmd.S2C_ROOM_STATE);
  snap(2, 1);
  expect(state.legalActions).toHaveLength(0);
  expect(state.sendChat("a", false)).toBe(false);
  room.phase = 0;
  room.recoveryMs = 0;
  room.nextHandMs = 10000;
  push(room, pb.Cmd.S2C_ROOM_STATE);
  expect(state.betweenHands).toBe(true);
  expect(state.nextHandDeadline).toBe(10000);
  expect(state.sendChat("b", true)).toBe(true);
});

it("manages dissolve voting lifecycle, ranked queue state, bot difficulty and watch frames", () => {
  const { state, network, room, push } = setup();
  room.competition = create(pb.CompetitionViewSchema, { hand: 1, totalHands: 4, ranked: true });
  push(room, pb.Cmd.S2C_ROOM_STATE);
  state.isPlaying = true;

  state.requestDissolve();
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_DISSOLVE, { agree: true });
  const vote = create(pb.S2CDissolveStateSchema, {
    voteId: "vote1", roomId: room.roomId, proposer: 10n, eligible: [10n, 20n], agreed: [10n],
    status: pb.DissolveStatus.PENDING, remainingMs: 60000,
  });
  push(vote, pb.Cmd.S2C_DISSOLVE_STATE);
  expect(state.canVoteDissolve).toBe(true);
  state.respondDissolve(true);
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_DISSOLVE, { voteId: "vote1", agree: true });

  push({ ...vote, roomId: "other9", status: pb.DissolveStatus.REJECTED }, pb.Cmd.S2C_DISSOLVE_STATE);
  expect(state.dissolve?.voteId).toBe("vote1");
  push({ ...vote, agreed: [10n, 20n], status: pb.DissolveStatus.PASSED, remainingMs: 0 }, pb.Cmd.S2C_DISSOLVE_STATE);
  push(create(pb.S2CRoomExitSchema, { roomId: room.roomId }), pb.Cmd.S2C_ROOM_EXIT);
  expect(state.room).toBeUndefined();
  expect(state.notice).toBe("牌桌已协商解散");

  state.joinRanked(8);
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_RANKED_JOIN, { totalHands: 8 });
  push(create(pb.S2CMatchStateSchema, { queued: true, ranked: true, totalHands: 8 }), pb.Cmd.S2C_MATCH_STATE);
  expect(state.queuedRanked).toBe(true);
  expect(state.queuedTotalHands).toBe(8);

  state.watchRoom(pb.WatchMode.DELAYED, "123456");
  expect(network.send).toHaveBeenLastCalledWith(pb.Cmd.C2S_WATCH, { mode: pb.WatchMode.DELAYED, roomId: "123456" });
  push(create(pb.S2CWatchStateSchema, { mode: pb.WatchMode.DELAYED, delayMs: 15000, roomId: "123456" }), pb.Cmd.S2C_WATCH_STATE);
  expect(state.isWatching).toBe(true);
  push(create(pb.S2CWatchFrameSchema, { roomId: "123456", revision: 5n }), pb.Cmd.S2C_WATCH_FRAME);
  push(create(pb.S2CWatchFrameSchema, { roomId: "123456", revision: 3n }), pb.Cmd.S2C_WATCH_FRAME);
  expect(state.watchFrame?.revision).toBe(5n);
  push(create(pb.S2CWatchStateSchema, { mode: pb.WatchMode.OFF }), pb.Cmd.S2C_WATCH_STATE);
  expect(state.isWatching).toBe(false);
  expect(state.watchFrame).toBeUndefined();
});

it("locks chat while delayed watching, leaves room on lobby watch exit and handles room exit", () => {
  const { state, network, push } = setup();
  push(create(pb.S2CRoomExitSchema, { roomId: "000123" }), pb.Cmd.S2C_ROOM_EXIT);
  expect(state.room).toBeUndefined();

  push(create(pb.S2CWatchStateSchema, { mode: pb.WatchMode.DELAYED, delayMs: 15000, roomId: "654321" }), pb.Cmd.S2C_WATCH_STATE);
  expect(state.chatLocked).toBe(true);
  network.send.mockClear();
  state.stopWatching();
  expect(network.send.mock.calls).toEqual([
    [pb.Cmd.C2S_WATCH, { mode: pb.WatchMode.OFF, roomId: "" }],
    [pb.Cmd.C2S_ROOM_LEAVE, {}],
    [pb.Cmd.C2S_MATCH_CANCEL, {}],
  ]);

  push(create(pb.S2CWatchFrameSchema, { roomId: "654321", revision: 2n }), pb.Cmd.S2C_WATCH_FRAME);
  push(create(pb.S2CRoomExitSchema, { roomId: "654321" }), pb.Cmd.S2C_ROOM_EXIT);
  expect(state.watchState).toBeUndefined();
  expect(state.watchFrame).toBeUndefined();
});

it("captures settledSnapshot and winning tile for both discard-win and self-draw and clears on deal", () => {
  const { state, push, snap } = setup();
  const s = snap(4, 1);
  push(create(pb.S2CSettleSchema, { winner: 1, huKind: 2, scores: [-8, 24, -8, -8] }), pb.Cmd.S2C_SETTLE);
  expect(state.settledSnapshot).toBe(s);
  expect(state.settledTile).toBe(s.offeredTile);

  push(create(pb.S2CDealSchema, { seat: 1, turnId: 1 }), pb.Cmd.S2C_DEAL);
  expect(state.settledSnapshot).toBeUndefined();
  expect(state.settledTile).toBe(0);

  push(create(pb.S2CGameEventSchema, { turnId: 2, type: pb.ActionType.ACT_DRAW, seat: 1, tile: 35 }), pb.Cmd.S2C_GAME_EVENT);
  push(create(pb.S2CSettleSchema, { winner: 1, huKind: 1, scores: [-8, 24, -8, -8] }), pb.Cmd.S2C_SETTLE);
  expect(state.settledTile).toBe(35);

  push(create(pb.S2CRoomExitSchema, { roomId: "000123" }), pb.Cmd.S2C_ROOM_EXIT);
  expect(state.settledSnapshot).toBeUndefined();
  expect(state.settledTile).toBe(0);
});

it("fires own-seat chi, peng, and gang audio immediately even behind queued bot draw/discard events", () => {
  vi.useFakeTimers();
  let seq = 0;
  const network = { send: vi.fn(() => ++seq), reconnect: vi.fn() };
  const playSound = vi.fn();
  const silence = vi.fn();
  let state!: TableState;
  const queue = new AnimationQueue(vi.fn(), playSound, silence, () => state.seat);
  state = new TableState(network, vi.fn(), () => 0, queue);
  state.connectionChanged("online", "");
  const push = (body: ServerFrame["body"], cmd: ServerFrame["cmd"], frameSeq = 0) => {
    state.receive({ body, cmd, seq: frameSeq, code: 0 });
  };
  const room = create(pb.S2CRoomStateSchema, { roomId: "000123", seats: [{}, { uid: 20n }, {}, {}], phase: 2 });
  push(create(pb.S2CAuthSchema, { uid: 20n }), pb.Cmd.S2C_AUTH);
  push(room, pb.Cmd.S2C_ROOM_STATE);

  const sendSnap = (turnId: number) => {
    const reqSeq = seq;
    push(create(pb.S2CGameSnapshotSchema, {
      roomId: room.roomId, seat: 1, seats: [{}, {}, {}, {}], current: 1, phase: 1, turnId,
    }), pb.Cmd.S2C_GAME_SNAPSHOT, reqSeq);
  };

  let turn = 1;
  for (const callType of [
    pb.ActionType.ACT_CHI,
    pb.ActionType.ACT_PENG,
    pb.ActionType.ACT_GANG_MING,
    pb.ActionType.ACT_GANG_AN,
    pb.ActionType.ACT_GANG_JIA,
  ]) {
    push(create(pb.S2CGameEventSchema, { turnId: ++turn, type: pb.ActionType.ACT_DRAW, seat: 0 }), pb.Cmd.S2C_GAME_EVENT);
    push(create(pb.S2CGameEventSchema, { turnId: ++turn, type: pb.ActionType.ACT_DISCARD, seat: 0 }), pb.Cmd.S2C_GAME_EVENT);
    sendSnap(turn);

    const ownCall = create(pb.S2CGameEventSchema, { turnId: ++turn, type: callType, seat: 1, tile: 0x31 });
    push(ownCall, pb.Cmd.S2C_GAME_EVENT);
    sendSnap(turn);

    expect(playSound).toHaveBeenLastCalledWith(ownCall);
    expect(queue.current?.event).toBe(ownCall);
    vi.runAllTimers();
  }
});
