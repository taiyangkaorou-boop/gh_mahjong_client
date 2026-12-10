import { afterEach, expect, it, vi } from "vitest";
import { loadHistory, loadReplay } from "../src/replay/match_history";
const signal = new AbortController().signal;
function response(data: unknown, status = 200) {
  const fetch = vi.fn().mockResolvedValue({ ok: status === 200, status, json: async () => data });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());
it("fetches account history with bearer auth, preserving server order and signed scores", async () => {
  const rows = [{ match_id: "b", room_id: "000001", seat: 0, hu_kind: 1, fan: 12, score: -8 }];
  const fetch = response(rows);
  expect(await loadHistory("test", signal)).toEqual(rows);
  expect(fetch).toHaveBeenCalledWith("/v1/matches", expect.objectContaining({ headers: { Authorization: "Bearer test" } }));
  response([]);
  expect(await loadHistory("test", signal)).toEqual([]);
  response([{ ...rows[0], seat: 4 }]);
  await expect(loadHistory("test", signal)).rejects.toThrow("格式");
});
it("decodes seat frames in array order, including equal timestamps", async () => {
  const fetch = response([{ at_ms: 0, envelope: [16, 82] }, { at_ms: 0, envelope: [16, 81] }]);
  const frames = await loadReplay("a/b", "t", signal);
  expect(fetch.mock.calls[0][0]).toBe("/v1/replays/a%2Fb");
  expect(frames.map(f => f.body.$typeName)).toEqual(["gbmj.S2CDeal", "gbmj.S2CGameEvent"]);
});
it("requests the selected seat with authorization and detects servers that ignore the seat", async () => {
  const fetch = response([{ at_ms: 0, envelope: [16, 82], private_tile: 17 }]);
  expect((await loadReplay("a/b", "t", signal, 0))[0].privateTile).toBe(17);
  expect(fetch).toHaveBeenCalledWith("/v1/replays/a%2Fb?seat=0", expect.objectContaining({ headers: { Authorization: "Bearer t" } }));
  await expect(loadReplay("a/b", "t", signal, 1)).rejects.toThrow("所选座位");
  response([{ at_ms: 0, envelope: [16, 82], private_tile: 300 }]);
  await expect(loadReplay("x", "t", signal)).rejects.toThrow("牌值");
});
it("rejects expired sessions, unavailable replays, invalid bytes, types and regressing time", async () => {
  response(null, 401);
  await expect(loadHistory("t", signal)).rejects.toThrow("重新登录");
  response(null, 404);
  await expect(loadReplay("x", "t", signal)).rejects.toThrow("重试");
  for (const bad of [{ at_ms: 1, envelope: [16, 99] }, { at_ms: 1, envelope: [256] }, { at_ms: 0, envelope: [16, 82] }]) {
    response([{ at_ms: 1, envelope: [16, 82] }, bad]);
    await expect(loadReplay("x", "t", signal)).rejects.toThrow("第 2 帧");
  }
});
