import { expect, it, vi } from "vitest";
import { NativeSocket, serverOrigin, wsAddress } from "../src/network/client_transport";
import type Socket from "@tauri-apps/plugin-websocket";
import type { Message } from "@tauri-apps/plugin-websocket";

it("normalizes IPv6, LAN and secure origins and rejects paths, credentials and non-HTTP schemes", () => {
  expect(serverOrigin(" http://192.168.1.10:8081/ ")).toBe("http://192.168.1.10:8081");
  expect(wsAddress("https://example.org")).toBe("wss://example.org/ws");
  expect(wsAddress("http://[::1]:8081")).toBe("ws://[::1]:8081/ws");
  for (const bad of ["file:///a","https://u:p@example.org","http://example.org/api","https://example.org/?token=q","invalid"])
    expect(() => serverOrigin(bad)).toThrow();
});
it("preserves binary send order, delivers frames and disposes a late native connection", async () => {
  let receive!: (msg: Message) => void;
  const connection = { addListener: (cb: typeof receive) => { receive = cb; return vi.fn(); },
    send: vi.fn().mockResolvedValue(undefined), disconnect: vi.fn().mockResolvedValue(undefined) };
  const connect = async () => connection as unknown as Socket;
  const socket = new NativeSocket("ws://host/ws", connect);
  await Promise.resolve();
  const frame = vi.fn(); socket.onmessage = frame;
  socket.send(Uint8Array.of(1)); socket.send(Uint8Array.of(2));
  receive({ type: "Binary", data: [4,8] });
  expect(new Uint8Array(frame.mock.calls[0][0].data)).toEqual(Uint8Array.of(4,8));
  await vi.waitFor(() => expect(connection.send.mock.calls).toEqual([[[1]],[[2]]]));
  socket.close();
  const late = new NativeSocket("ws://host/ws", connect); late.close();
  await Promise.resolve();
  expect(connection.disconnect).toHaveBeenCalledTimes(2);
  expect(() => late.send(new Uint8Array())).toThrow();
});
