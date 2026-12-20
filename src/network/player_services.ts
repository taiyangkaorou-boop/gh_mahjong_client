import { requestServer } from "./client_transport";

export type RankRow = { uid: number; name: string; games: number; level: number; rank: number; standard_twelfths: number };

export type HandStats = {
  mode?: number;
  hands: number;
  wins: number;
  self_draws: number;
  discard_wins: number;
  rob_kong_wins: number;
  draws: number;
  dealt_in: number;
  robbed_kongs: number;
  false_hu: number;
  total_score: number;
  max_winning_fan: number;
  average_winning_fan: number;
  win_rate: number;
  deal_in_rate: number;
  self_draw_share: number;
};

export type PlayerStats = {
  overall: HandStats;
  by_mode: HandStats[];
  completed_series: number;
  first_places: number;
  series_win_rate: number;
};

export type RatingChange = {
  series_id: string;
  place: number;
  before: number;
  delta: number;
  after: number;
};

export type PlayerRating = {
  rating: number;
  tier: string;
  rated_series: number;
  recent: RatingChange[];
};

export type SeriesSummary = {
  series_id: string;
  room_id: string;
  ranked: boolean;
  total_hands: number;
  completed_hands: number;
  finished: boolean;
  dissolved: boolean;
  players: number[];
  totals: number[];
  ranks: number[];
  table_points_x12: number[] | null;
};

export type SeriesHand = {
  hand_no: number;
  match_id: string;
  seat: number;
  players: number[];
  scores: number[];
};

export type SeriesDetail = SeriesSummary & {
  hands: SeriesHand[];
};

const MATCH_MODE_LABELS = ["未分类", "好友赛", "休闲", "练习", "人机混合", "计分赛"];
const TIER_LABELS: Record<string, string> = {
  bronze: "青铜",
  silver: "白银",
  gold: "黄金",
  platinum: "铂金",
  diamond: "钻石",
  master: "大师",
};

/** 兼容旧比赛：CompetitionView.total_hands 为 0 或缺失时按 16 盘处理。 */
export function competitionTotalHands(view?: { totalHands?: number; total_hands?: number }) {
  return view?.totalHands || view?.total_hands || 16;
}

export function matchModeLabel(mode?: number) {
  return MATCH_MODE_LABELS[mode ?? 0] ?? "未分类";
}

export function tierLabel(tier: string) {
  return TIER_LABELS[tier] ?? tier;
}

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
  if (reply.status === 404) throw new Error("记录不存在、未开放或分享码已失效");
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

function isHandStats(value: unknown): value is HandStats {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return [v.hands, v.wins, v.self_draws, v.discard_wins, v.rob_kong_wins, v.draws,
    v.dealt_in, v.robbed_kongs, v.false_hu, v.total_score, v.max_winning_fan].every(Number.isSafeInteger) &&
    [v.average_winning_fan, v.win_rate, v.deal_in_rate, v.self_draw_share].every(n => typeof n === "number" && Number.isFinite(n)) &&
    (v.mode === undefined || Number.isSafeInteger(v.mode));
}

function isSeriesSummary(value: unknown): value is SeriesSummary {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return typeof v.series_id === "string" && !!v.series_id &&
    typeof v.room_id === "string" &&
    typeof v.ranked === "boolean" &&
    typeof v.finished === "boolean" &&
    typeof v.dissolved === "boolean" &&
    [v.total_hands, v.completed_hands].every(Number.isSafeInteger) &&
    Array.isArray(v.players) && v.players.every(Number.isSafeInteger) &&
    Array.isArray(v.totals) && v.totals.every(Number.isSafeInteger) &&
    Array.isArray(v.ranks) && v.ranks.every(Number.isSafeInteger) &&
    (v.table_points_x12 === null || (Array.isArray(v.table_points_x12) && v.table_points_x12.every(Number.isSafeInteger)));
}

export async function loadStats(token: string, signal: AbortSignal): Promise<PlayerStats> {
  const data = await playerRequest("stats", token, signal);
  if (!data || typeof data !== "object") throw new Error("个人统计格式无效");
  const v = data as Record<string, unknown>;
  if (!isHandStats(v.overall) || !Array.isArray(v.by_mode) || !v.by_mode.every(isHandStats) ||
      ![v.completed_series, v.first_places].every(Number.isSafeInteger) ||
      typeof v.series_win_rate !== "number" || !Number.isFinite(v.series_win_rate))
    throw new Error("个人统计格式无效");
  return data as PlayerStats;
}

export async function loadRating(token: string, signal: AbortSignal): Promise<PlayerRating> {
  const data = await playerRequest("rating", token, signal);
  if (!data || typeof data !== "object") throw new Error("排位积分格式无效");
  const v = data as Record<string, unknown>;
  if (!Number.isSafeInteger(v.rating) || typeof v.tier !== "string" || !v.tier ||
      !Number.isSafeInteger(v.rated_series) || !Array.isArray(v.recent) ||
      !v.recent.every(item => item && typeof item.series_id === "string" &&
        [item.place, item.before, item.delta, item.after].every(Number.isSafeInteger)))
    throw new Error("排位积分格式无效");
  return data as PlayerRating;
}

export async function loadSeriesHistory(token: string, signal: AbortSignal): Promise<SeriesSummary[]> {
  const rows = await playerRequest("series", token, signal);
  if (!Array.isArray(rows) || !rows.every(isSeriesSummary)) throw new Error("比赛历史格式无效");
  return rows;
}

export async function loadSeriesDetail(token: string, signal: AbortSignal, seriesId: string): Promise<SeriesDetail> {
  if (!seriesId) throw new Error("缺少比赛编号");
  const data = await playerRequest("series/" + encodeURIComponent(seriesId), token, signal);
  if (!isSeriesSummary(data)) throw new Error("比赛详情格式无效");
  const v = data as Record<string, unknown>;
  if (!Array.isArray(v.hands) || !v.hands.every(h => h && typeof h.match_id === "string" &&
      [h.hand_no, h.seat].every(Number.isSafeInteger) &&
      Array.isArray(h.players) && h.players.every(Number.isSafeInteger) &&
      Array.isArray(h.scores) && h.scores.every(Number.isSafeInteger)))
    throw new Error("比赛详情格式无效");
  return data as SeriesDetail;
}
