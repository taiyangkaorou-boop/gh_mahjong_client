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
