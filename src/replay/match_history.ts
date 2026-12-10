import type { S2CDeal, S2CGameEvent, S2CSettle } from "../network/generated/gbmj_pb";
import { decodeFrame } from "../network/protocol_codec";
import { requestServer } from "../network/client_transport";
import { logEvent } from "../diagnostics/client_log";

export type MatchRef = { match_id: string; room_id: string; seat?: number };
export type MatchSummary = MatchRef & { seat: number; hu_kind: number; score: number; fan: number };
export type ReplayFrame = { atMs: number; body: S2CDeal | S2CGameEvent | S2CSettle; privateTile?: number };

async function loadJson(path: string, token: string, signal: AbortSignal): Promise<unknown> {
  const operation = path === "/v1/matches" ? "history" : "replay";
  let reply: Response;
  try {
    reply = await requestServer(path, { headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: "no-store" });
  } catch (e) {
    if (!signal.aborted) logEvent("error","http.failed",{ operation });
    throw e;
  }
  if (!reply.ok) logEvent(reply.status >= 500 ? "error" : "warning","http.failed",{ operation, code: reply.status });
  if (reply.status === 401) throw new Error("登录已失效，请重新登录");
  if (reply.status === 404) throw new Error("回放尚未就绪或不存在，请稍后重试");
  if (!reply.ok) throw new Error(`战绩服务暂时不可用（${reply.status}）`);
  return reply.json();
}

export async function loadHistory(token: string, signal: AbortSignal): Promise<MatchSummary[]> {
  const rows = await loadJson("/v1/matches", token, signal);
  if (!Array.isArray(rows) || !rows.every(r => r && typeof r.match_id === "string" && r.match_id &&
      typeof r.room_id === "string" && Number.isInteger(r.seat) && r.seat >= 0 && r.seat < 4 &&
      [r.hu_kind, r.score, r.fan].every(Number.isSafeInteger))) throw new Error("战绩格式无效");
  return rows;
}

export async function loadReplay(id: string, token: string, signal: AbortSignal, seat?: number): Promise<ReplayFrame[]> {
  const path = "/v1/replays/" + encodeURIComponent(id);
  const frames = await loadJson(seat === undefined ? path : path + "?seat=" + seat, token, signal);
  if (!Array.isArray(frames) || !frames.length) throw new Error("回放为空");
  let previous = 0;
  return frames.map((f, index) => {
    try {
      if (!f || !Number.isSafeInteger(f.at_ms) || f.at_ms < previous || !Array.isArray(f.envelope) ||
          f.envelope.length > 65536 || !f.envelope.every((b: number) => Number.isInteger(b) && b >= 0 && b <= 255))
        throw new Error("时间或消息字节无效");
      const { body } = decodeFrame(Uint8Array.from(f.envelope));
      if (body?.$typeName !== "gbmj.S2CDeal" && body?.$typeName !== "gbmj.S2CGameEvent" &&
          body?.$typeName !== "gbmj.S2CSettle") throw new Error("消息类型无效");
      if (index === 0 && seat !== undefined && body.$typeName === "gbmj.S2CDeal" && body.seat !== seat)
        throw new Error("服务器未提供所选座位的回放");
      if (f.private_tile !== undefined && (!Number.isInteger(f.private_tile) || f.private_tile < 1 || f.private_tile > 255))
        throw new Error("回放牌值无效");
      previous = f.at_ms;
      return { atMs: previous, body, privateTile: f.private_tile };
    } catch (err) {
      throw new Error(`回放第 ${index + 1} 帧无法读取：${err instanceof Error ? err.message : "数据无效"}`);
    }
  });
}
