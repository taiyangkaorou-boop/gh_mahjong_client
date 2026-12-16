import { afterEach, expect, it, vi } from "vitest";
import { loadHistory, loadReplay, openShare, setFavorite, setShare } from "../src/replay/match_history";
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

it("uses body and header credentials for shared replays and validates generated codes", async () => {
  const code = "a".repeat(32);
  const row = { match_id: "one", room_id: "123456", hu_kind: 0, fan: 0, score: 0, seat: 0, shared: true };
  const open = response(row);
  const match = await openShare("t", signal, code);
  expect(open.mock.calls[0][0]).toBe("/v1/shares/open");
  expect(match.code).toBe(code);
  const view = response([{ at_ms: 0, envelope: [16, 82] }]);
  await loadReplay("one", "t", signal, 0, code);
  expect(view.mock.calls[0][0]).toBe("/v1/replays/one?seat=0");
  expect(view.mock.calls[0][1].headers["X-Replay-Code"]).toBe(code);
  const favorite = response({ ok: true });
  await setFavorite("t", signal, match, true);
  expect(JSON.parse(favorite.mock.calls[0][1].body)).toEqual({ match_id: "one", favorite: true, code });
  response({ code });
  await expect(setShare("t", signal, "one", false)).resolves.toBe(code);
  response({ code: null });
  await expect(setShare("t", signal, "one", true)).resolves.toBe("");
  await expect(openShare("t", signal, "bad")).rejects.toThrow("32 位");
});
