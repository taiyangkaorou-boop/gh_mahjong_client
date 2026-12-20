import type { S2CDeal, S2CGameEvent, S2CSettle } from "../network/generated/gbmj_pb";
import { decodeFrame } from "../network/protocol_codec";
import { requestServer } from "../network/client_transport";
import { logEvent } from "../diagnostics/client_log";
import { playerRequest } from "../network/player_services";

export type MatchRef = {
  match_id: string; room_id: string; seat?: number; code?: string; shared?: boolean;
  favorite?: boolean; can_share?: boolean; has_share?: boolean
};
export type MatchSummary = MatchRef & {
  seat: number; hu_kind: number; score: number; fan: number;
  mode?: number; dissolved?: boolean; total_hands?: number; competition_id?: string | null;
  hand?: number; ranked?: boolean; total?: number; placement?: number; standard_twelfths?: number
};
export type ReplayFrame = { atMs: number; body: S2CDeal | S2CGameEvent | S2CSettle; privateTile?: number };

async function loadJson(path: string, token: string, signal: AbortSignal, code?: string): Promise<unknown> {
  const operation = path === "/v1/matches" ? "history" : "replay";
  let reply: Response;
  try {
    reply = await requestServer(path, {
      headers: { Authorization: `Bearer ${token}`, ...(code ? { "X-Replay-Code": code } : {}) },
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

function summaries(rows: unknown): MatchSummary[] {
  if (!Array.isArray(rows) || !rows.every(r => r && typeof r.match_id === "string" && r.match_id &&
      typeof r.room_id === "string" && Number.isInteger(r.seat) && r.seat >= 0 && r.seat < 4 &&
      [r.hu_kind, r.score, r.fan].every(Number.isSafeInteger))) throw new Error("战绩格式无效");
  return rows;
}

export async function loadHistory(token: string, signal: AbortSignal, favorites = false) {
  return summaries(await loadJson(favorites ? "/v1/favorites" : "/v1/matches", token, signal));
}

export async function setFavorite(token: string, signal: AbortSignal, match: MatchRef, favorite: boolean) {
  await playerRequest("favorites", token, signal, { match_id: match.match_id, code: match.code, favorite });
}

export async function setShare(token: string, signal: AbortSignal, id: string, revoke: boolean) {
  const reply = await playerRequest("shares", token, signal, { match_id: id, revoke });
  if (!reply || typeof reply !== "object" || !("code" in reply)) throw new Error("分享响应无效");
  if (revoke && reply.code === null) return "";
  if (typeof reply.code !== "string" || !/^[a-f0-9]{32}$/.test(reply.code)) throw new Error("分享码无效");
  return reply.code;
}

export async function openShare(token: string, signal: AbortSignal, code: string): Promise<MatchSummary> {
  if (!/^[a-f0-9]{32}$/.test(code)) throw new Error("请填写 32 位分享码");
  const row = await playerRequest("shares/open", token, signal, { code });
  return { ...summaries([row])[0], code };
}

export async function loadReplay(id: string, token: string, signal: AbortSignal, seat?: number, code?: string): Promise<ReplayFrame[]> {
  const path = "/v1/replays/" + encodeURIComponent(id);
  const frames = await loadJson(seat === undefined ? path : path + "?seat=" + seat, token, signal, code);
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
