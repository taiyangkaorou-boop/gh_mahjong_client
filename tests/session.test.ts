import { afterEach, expect, it, vi } from "vitest";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "../src/network/generated/gbmj_pb";
import { authenticate, Session } from "../src/network/session";

function setup() {
  vi.useFakeTimers();
  const socket = () => ({ readyState: 1, send: vi.fn(), close: vi.fn(), onopen: () => {},
    onmessage: (_: { data: ArrayBufferLike }) => {}, onclose: () => {} });
  const sockets: ReturnType<typeof socket>[] = [];
  const frames = vi.fn();
  const session = new Session(vi.fn(), frames, () => {
    const ws = socket();
    sockets.push(ws);
    return ws as unknown as WebSocket;
  });
  session.start("secret");
  return { session, sockets, frames };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("authenticates first, drops obsolete sockets and cancels retries on stop", () => {
  const { session, sockets, frames } = setup();
  expect(() => session.send(pb.Cmd.C2S_GAME_SYNC, {})).toThrow();
  sockets[0].onopen();
  expect(fromBinary(pb.EnvelopeSchema, sockets[0].send.mock.calls[0][0]).cmd).toBe(pb.Cmd.C2S_AUTH);
  const env = create(pb.EnvelopeSchema, { seq: 1, cmd: pb.Cmd.S2C_AUTH,
    body: toBinary(pb.S2CAuthSchema, create(pb.S2CAuthSchema, { uid: 20n })) });
  const data = toBinary(pb.EnvelopeSchema, env).buffer;
  const late = sockets[0].onmessage;
  late({ data });
  expect(session.status).toBe("online");
  expect(session.send(pb.Cmd.C2S_GAME_SYNC, {})).toBe(2);
  sockets[0].onclose();
  expect(session.status).toBe("retrying");
  vi.advanceTimersByTime(500);
  late({ data });
  expect(frames).toHaveBeenCalledTimes(1);
  expect(sockets).toHaveLength(2);
  session.stop();
  vi.runAllTimers();
  expect(sockets).toHaveLength(2);
});

it("stops on rejected credentials and bounds retries after silence or invalid binary data", () => {
  const { session, sockets } = setup();
  sockets[0].onopen();
  sockets[0].onmessage({ data: Uint8Array.from([8, 1, 16, 2, 32, 1]).buffer });
  expect(session.status).toBe("expired");
  vi.runAllTimers();
  expect(sockets).toHaveLength(1);
  session.start("new");
  sockets[1].onmessage({ data: Uint8Array.from([128]).buffer });
  expect(session.status).toBe("retrying");
  vi.runAllTimers();
  expect(session.status).toBe("failed");
});

it("registers before login and surfaces duplicate accounts and missing tokens", async () => {
  const fetch = vi.fn().mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ token: "test" }) })
    .mockResolvedValueOnce({ ok: false, status: 409 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  await expect(authenticate("account", "pass", true, signal)).resolves.toBe("test");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/v1/register", "/v1/login"]);
  await expect(authenticate("account", "pass", true, signal)).rejects.toThrow("已存在");
  await expect(authenticate("account", "pass", false, signal)).rejects.toThrow("令牌");
});

it("bounds reconnections even if each short-lived replacement can authenticate", () => {
  const { session, sockets } = setup();
  for (let i = 0; i < 6; i++) {
    const current = sockets[i];
    current.onopen();
    const data = toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, {
      seq: i + 1, cmd: pb.Cmd.S2C_AUTH, body: toBinary(pb.S2CAuthSchema, create(pb.S2CAuthSchema, { uid: 1n })),
    })).buffer;
    current.onmessage({ data });
    current.onclose();
    vi.advanceTimersByTime(Math.min(500 * 2 ** i, 8000));
  }
  expect(session.status).toBe("failed");
  expect(sockets).toHaveLength(6);
});

it("stops reconnecting when the authenticated session is replaced", () => {
  const { session, sockets } = setup();
  sockets[0].onopen();
  const auth = (seq: number, code: number) => ({
data: toBinary(pb.EnvelopeSchema, create(pb.EnvelopeSchema, {
      seq, code, cmd: pb.Cmd.S2C_AUTH, body: toBinary(pb.S2CAuthSchema, create(pb.S2CAuthSchema, { uid: 1n })),
    })).buffer
});
  sockets[0].onmessage(auth(1, 0));
  sockets[0].onmessage(auth(0, 1));
  vi.runAllTimers();
  expect(session.status).toBe("expired");
  expect(sockets).toHaveLength(1);
});
