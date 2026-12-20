import { afterEach, expect, it, vi } from "vitest";
import {
  competitionTotalHands,
  loadRankings,
  loadRating,
  loadSeriesDetail,
  loadSeriesHistory,
  loadStats,
  matchModeLabel,
  parseUid,
  reportPlayer,
  standardPoints,
  tierLabel,
} from "../src/network/player_services";

afterEach(() => vi.unstubAllGlobals());
it("keeps exact UID and points boundaries", () => {
  expect(parseUid("9223372036854775807")).toBe(9223372036854775807n);
  for (const id of ["0", "-1", "01", "1.5", "1e2", "9223372036854775808"]) expect(parseUid(id)).toBeUndefined();
  expect(standardPoints(21)).toBe("1.75");
  expect(standardPoints(28)).toBe("2.33");
});
it("rejects invalid ranks and sends reports in the authenticated body", async () => {
  const signal = new AbortController().signal;
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ uid: 1, level: 7 }] });
  vi.stubGlobal("fetch", fetch);
  await expect(loadRankings("t", signal)).rejects.toThrow("排行榜");
  await expect(reportPlayer("t", signal, 0n, "reason")).rejects.toThrow("UID");
  await reportPlayer("t", signal, 3n, "原因");
  expect(fetch).toHaveBeenLastCalledWith("/v1/reports", expect.objectContaining({ method: "POST", body: JSON.stringify({ uid: 3, reason: "原因" }) }));
});

it("formats v0.3.0 labels and validates stats, rating and series responses", async () => {
  expect(competitionTotalHands()).toBe(16);
  expect(competitionTotalHands({ totalHands: 0 })).toBe(16);
  expect(competitionTotalHands({ totalHands: 4 })).toBe(4);
  expect(competitionTotalHands({ total_hands: 8 })).toBe(8);
  expect(matchModeLabel(5)).toBe("计分赛");
  expect(matchModeLabel(99)).toBe("未分类");
  expect(tierLabel("platinum")).toBe("铂金");

  const signal = new AbortController().signal;
  const handStats = {
    hands: 4, wins: 1, self_draws: 1, discard_wins: 0, rob_kong_wins: 0, draws: 1,
    dealt_in: 0, robbed_kongs: 0, false_hu: 0, total_score: 24, max_winning_fan: 12,
    average_winning_fan: 12, win_rate: 0.25, deal_in_rate: 0, self_draw_share: 1,
  };
  const summary = {
    series_id: "s1", room_id: "001234", ranked: true, total_hands: 4, completed_hands: 4,
    finished: true, dissolved: false, players: [1, 2, 3, 4], totals: [24, -8, -8, -8],
    ranks: [1, 2, 2, 2], table_points_x12: [48, 12, 12, 12],
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ overall: handStats, by_mode: [{ ...handStats, mode: 5 }], completed_series: 1, first_places: 1, series_win_rate: 1 }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ rating: 1524, tier: "silver", rated_series: 1, recent: [{ series_id: "s1", place: 1, before: 1500, delta: 24, after: 1524 }] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => [summary] })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...summary, hands: [{ hand_no: 1, match_id: "m1", seat: 0, players: [1, 2, 3, 4], scores: [24, -8, -8, -8] }] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ rating: "bad" }) });
  vi.stubGlobal("fetch", fetch);

  expect((await loadStats("t", signal)).overall.wins).toBe(1);
  expect((await loadRating("t", signal)).rating).toBe(1524);
  expect((await loadSeriesHistory("t", signal))[0].total_hands).toBe(4);
  expect((await loadSeriesDetail("t", signal, "s1")).hands).toHaveLength(1);
  await expect(loadRating("t", signal)).rejects.toThrow("格式");
});
