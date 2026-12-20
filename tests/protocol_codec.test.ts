import { expect, it } from "vitest";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { decodeFrame, encodeRequest } from "../src/network/protocol_codec";
import * as pb from "../src/network/generated/gbmj_pb";

it("encodes the exact protobuf auth frame and preserves chi_mid and turn_id", () => {
  expect([...encodeRequest(1, pb.Cmd.C2S_AUTH, { token: "x" })])
    .toEqual([8, 1, 16, 1, 26, 3, 10, 1, 120]);
  const action = { turnId: 7, type: pb.ActionType.ACT_CHI, tile: 17, chiMid: 18 };
  const env = fromBinary(pb.EnvelopeSchema, encodeRequest(91, pb.Cmd.C2S_ACTION, action));
  expect(env).toMatchObject({ seq: 91, cmd: 80 });
  expect(fromBinary(pb.C2SActionSchema, env.body)).toMatchObject(action);
});

it("decodes signed 64-bit bot and owner IDs losslessly on seq-zero broadcasts", () => {
  const room = create(pb.S2CRoomStateSchema, { owner: 9007199254740993n, seats: [{ uid: -8n }] });
  const body = toBinary(pb.S2CRoomStateSchema, room);
  const frame = toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, { cmd: 46, body }));
  expect(decodeFrame(frame)).toMatchObject({ seq: 0, body: room });
});

it("handles empty error bodies and rejects invalid framing and sequence numbers", () => {
  expect(decodeFrame(Uint8Array.from([8, 9, 16, 90, 32, 5]))).toMatchObject({ seq: 9, code: 5, body: null });
  for (const frame of [[], [0x80], [16, 2, 26, 1, 0x80], [8, 1]]) {
    expect(() => decodeFrame(Uint8Array.from(frame))).toThrow();
  }
  expect(() => decodeFrame(new Uint8Array(65537))).toThrow();
  for (const seq of [0, -1, NaN, 0x100000000]) {
    expect(() => encodeRequest(seq, pb.Cmd.C2S_GAME_SYNC, {})).toThrow();
  }
});

it("preserves signed IDs and the selected mode on extended requests", () => {
  const uid = 9007199254740993n;
  const req = fromBinary(pb.EnvelopeSchema, encodeRequest(1, pb.Cmd.C2S_ROOM_INVITE, { uid }));
  expect(fromBinary(pb.C2SRoomInviteSchema, req.body).uid).toBe(uid);
  const mode = fromBinary(pb.EnvelopeSchema, encodeRequest(2, pb.Cmd.C2S_MATCH_JOIN, { sixteen: true }));
  expect(fromBinary(pb.C2SMatchJoinSchema, mode.body).sixteen).toBe(true);
  const sync = create(pb.S2CFriendSyncSchema, { pending: [{ uid, name: "friend" }] });
  const body = toBinary(pb.S2CFriendSyncSchema, sync);
  expect(decodeFrame(toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, { cmd: pb.Cmd.S2C_FRIEND_SYNC, body }))).body).toEqual(sync);
});

it("round-trips v0.3.0 dissolve, ranked, bot difficulty and watch messages", () => {
  const dissolve = fromBinary(pb.EnvelopeSchema, encodeRequest(3, pb.Cmd.C2S_DISSOLVE, { voteId: "v1", agree: true }));
  expect(fromBinary(pb.C2SDissolveSchema, dissolve.body)).toMatchObject({ voteId: "v1", agree: true });
  const ranked = fromBinary(pb.EnvelopeSchema, encodeRequest(4, pb.Cmd.C2S_RANKED_JOIN, { totalHands: 8 }));
  expect(fromBinary(pb.C2SRankedJoinSchema, ranked.body).totalHands).toBe(8);
  const bot = fromBinary(pb.EnvelopeSchema, encodeRequest(5, pb.Cmd.C2S_BOT_DIFFICULTY, { level: 3 }));
  expect(fromBinary(pb.C2SBotDifficultySchema, bot.body).level).toBe(3);
  const addBot = fromBinary(pb.EnvelopeSchema, encodeRequest(8, pb.Cmd.C2S_ROOM_ADD_BOT, { seat: 2, fillAll: false, botLevel: 3 }));
  expect(addBot).toMatchObject({ seq: 8, cmd: pb.Cmd.C2S_ROOM_ADD_BOT });
  expect(fromBinary(pb.C2SRoomAddBotSchema, addBot.body)).toMatchObject({ seat: 2, fillAll: false, botLevel: 3 });

  const adviceSnap = create(pb.S2CGameSnapshotSchema, {
    seat: 0,
    waits: [{ discard: 0x41, tile: 0x41, remaining: 2, selfDraw: true, discardWin: false, discardFan: 7, selfDrawFan: 8 }],
    claimHints: [{
      type: pb.ActionType.ACT_PENG,
      tile: 0x52,
      waits: [{ discard: 0x41, tile: 0x41, remaining: 2, discardWin: true, discardFan: 10 }],
    }],
    discardHints: [{
      discard: 0x43, shanten: 1, ukeire: 12, qualifyingUkeire: 8, maxFan: 24, verified8fan: true,
    }],
  });
  expect(decodeFrame(toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, {
    cmd: pb.Cmd.S2C_GAME_SNAPSHOT, body: toBinary(pb.S2CGameSnapshotSchema, adviceSnap),
  }))).body).toEqual(adviceSnap);
  const watch = fromBinary(pb.EnvelopeSchema, encodeRequest(6, pb.Cmd.C2S_WATCH, { mode: pb.WatchMode.DELAYED, roomId: "001234" }));
  expect(fromBinary(pb.C2SWatchSchema, watch.body)).toMatchObject({ mode: pb.WatchMode.DELAYED, roomId: "001234" });

  const voteState = create(pb.S2CDissolveStateSchema, {
    voteId: "v1", roomId: "001234", proposer: 1n, eligible: [1n, 2n], agreed: [1n],
    status: pb.DissolveStatus.PENDING, remainingMs: 45000,
  });
  expect(decodeFrame(toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, {
    cmd: pb.Cmd.S2C_DISSOLVE_STATE, body: toBinary(pb.S2CDissolveStateSchema, voteState),
  }))).body).toEqual(voteState);

  const watchState = create(pb.S2CWatchStateSchema, { mode: pb.WatchMode.DELAYED, delayMs: 15000, roomId: "001234" });
  expect(decodeFrame(toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, {
    cmd: pb.Cmd.S2C_WATCH_STATE, body: toBinary(pb.S2CWatchStateSchema, watchState),
  }))).body).toEqual(watchState);

  const watchFrame = create(pb.S2CWatchFrameSchema, {
    roomId: "001234", revision: 7n, mode: pb.MatchMode.RANKED,
    competition: create(pb.CompetitionViewSchema, { hand: 2, totalHands: 4, ranked: true }),
  });
  expect(decodeFrame(toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, {
    cmd: pb.Cmd.S2C_WATCH_FRAME, body: toBinary(pb.S2CWatchFrameSchema, watchFrame),
  }))).body).toEqual(watchFrame);
});
