import { requestServer } from "./client_transport";

export type RankRow = { uid: number; name: string; games: number; level: number; rank: number; standard_twelfths: number };

export function parseUid(value: string): bigint | undefined {
  if (!/^[1-9]\d{0,18}$/.test(value)) return;
  const id = BigInt(value);
  if (id <= 9223372036854775807n) return id;
}

export function standardPoints(units: number) {
  // 需要展示三人并列的循环小数，排名始终使用服务器返回的名次。
  return (units / 12).toLocaleString("zh-CN", { maximumFractionDigits: 2 });
}

export async function playerRequest(path: string, token: string, signal: AbortSignal, body?: object): Promise<unknown> {
  const reply = await requestServer("/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    cache: "no-store", body: body && JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (reply.status === 401) throw new Error("登录已失效，请重新登录");
  if (reply.status === 404) throw new Error("牌谱未开放或分享码已失效");
  if (reply.status === 400) throw new Error("请求无效或已提交，请检查输入");
  if (!reply.ok) throw new Error("暂时无法完成请求，请稍后再试");
  return reply.json();
}

export async function loadRankings(token: string, signal: AbortSignal): Promise<RankRow[]> {
  const rows = await playerRequest("rankings", token, signal);
  if (!Array.isArray(rows) || !rows.every(r => r && typeof r.name === "string" &&
    [r.uid, r.games, r.level, r.rank, r.standard_twelfths].every(Number.isSafeInteger) &&
    r.level >= 1 && r.level <= 6 && r.uid > 0 && r.games > 0 && r.rank > 0 && r.standard_twelfths >= 0))
    throw new Error("排行榜格式无效");
  return rows;
}

export async function reportPlayer(token: string, signal: AbortSignal, uid: bigint, reason: string, matchId?: string) {
  if (uid <= 0n || uid > BigInt(Number.MAX_SAFE_INTEGER) || !reason.trim() || [...reason].length > 200)
    throw new Error("请检查玩家 UID 和举报理由");
  await playerRequest("reports", token, signal, { uid: Number(uid), reason: reason.trim(), match_id: matchId });
}
