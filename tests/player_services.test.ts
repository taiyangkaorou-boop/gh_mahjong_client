import { afterEach, expect, it, vi } from "vitest";
import { loadRankings, parseUid, reportPlayer, standardPoints } from "../src/network/player_services";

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
