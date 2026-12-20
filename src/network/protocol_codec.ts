import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import type { MessageInitShape } from "@bufbuild/protobuf";
import * as pb from "./generated/gbmj_pb";

const { Cmd } = pb;
const requests = {
  [Cmd.C2S_AUTH]: pb.C2SAuthSchema,
  [Cmd.C2S_CHAT]: pb.C2SChatSchema,
  [Cmd.C2S_FRIEND_ASK]: pb.C2SFriendAskSchema,
  [Cmd.C2S_FRIEND_RESP]: pb.C2SFriendRespSchema,
  [Cmd.C2S_FRIEND_LIST]: pb.C2SFriendListSchema,
  [Cmd.C2S_ROOM_INVITE]: pb.C2SRoomInviteSchema,
  [Cmd.C2S_ROOM_KICK]: pb.C2SRoomKickSchema,
  [Cmd.C2S_ROOM_CREATE]: pb.C2SRoomCreateSchema,
  [Cmd.C2S_PRACTICE_START]: pb.C2SPracticeStartSchema,
  [Cmd.C2S_ROOM_JOIN]: pb.C2SRoomJoinSchema,
  [Cmd.C2S_ROOM_SIT]: pb.C2SRoomSitSchema,
  [Cmd.C2S_ROOM_READY]: pb.C2SRoomReadySchema,
  [Cmd.C2S_ROOM_START]: pb.C2SRoomStartSchema,
  [Cmd.C2S_ROOM_LEAVE]: pb.C2SRoomLeaveSchema,
  [Cmd.C2S_MATCH_JOIN]: pb.C2SMatchJoinSchema,
  [Cmd.C2S_MATCH_CANCEL]: pb.C2SMatchCancelSchema,
  [Cmd.C2S_GAME_SYNC]: pb.C2SGameSyncSchema,
  [Cmd.C2S_ACTION]: pb.C2SActionSchema,
  [Cmd.C2S_DISSOLVE]: pb.C2SDissolveSchema,
  [Cmd.C2S_RANKED_JOIN]: pb.C2SRankedJoinSchema,
  [Cmd.C2S_BOT_DIFFICULTY]: pb.C2SBotDifficultySchema,
  [Cmd.C2S_ROOM_ADD_BOT]: pb.C2SRoomAddBotSchema,
  [Cmd.C2S_WATCH]: pb.C2SWatchSchema,
} as const;

export type RequestCmd = keyof typeof requests;
export type RequestBody<C extends RequestCmd> = MessageInitShape<(typeof requests)[C]>;

export function encodeRequest<C extends RequestCmd>(seq: number, cmd: C, fields: RequestBody<C>) {
  if (!Number.isInteger(seq) || seq < 1 || seq > 0xffffffff) throw new Error("请求序号无效");
  const schema = requests[cmd];
  const body = toBinary(schema, create(schema, fields));
  return toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, { seq, cmd, body }));
}

function decodeBody({ cmd, body, code }: pb.Envelope) {
  if (code !== 0) return null;
  switch (cmd) {
    case Cmd.S2C_AUTH: return fromBinary(pb.S2CAuthSchema, body);
    case Cmd.S2C_CHAT: return fromBinary(pb.S2CChatSchema, body);
    case Cmd.S2C_FRIEND_SYNC: return fromBinary(pb.S2CFriendSyncSchema, body);
    case Cmd.S2C_ROOM_EXIT: return fromBinary(pb.S2CRoomExitSchema, body);
    case Cmd.S2C_ROOM_STATE: return fromBinary(pb.S2CRoomStateSchema, body);
    case Cmd.S2C_MATCH_STATE: return fromBinary(pb.S2CMatchStateSchema, body);
    case Cmd.S2C_DEAL: return fromBinary(pb.S2CDealSchema, body);
    case Cmd.S2C_GAME_EVENT: return fromBinary(pb.S2CGameEventSchema, body);
    case Cmd.S2C_GAME_SNAPSHOT: return fromBinary(pb.S2CGameSnapshotSchema, body);
    case Cmd.S2C_SETTLE: return fromBinary(pb.S2CSettleSchema, body);
    case Cmd.S2C_DISSOLVE_STATE: return fromBinary(pb.S2CDissolveStateSchema, body);
    case Cmd.S2C_WATCH_STATE: return fromBinary(pb.S2CWatchStateSchema, body);
    case Cmd.S2C_WATCH_FRAME: return fromBinary(pb.S2CWatchFrameSchema, body);
    default: return null;
  }
}

export function decodeFrame(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > 65536) throw new Error("消息长度无效");
  const envelope = fromBinary(pb.EnvelopeSchema, bytes);
  if (!envelope.cmd) throw new Error("缺少消息类型");
  const { seq, cmd, code } = envelope;
  return { seq, cmd, code, body: decodeBody(envelope) };
}

export type ServerFrame = ReturnType<typeof decodeFrame>;
