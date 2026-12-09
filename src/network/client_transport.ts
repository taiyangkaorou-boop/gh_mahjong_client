import { isTauri } from "@tauri-apps/api/core";
import NativeWebSocket from "@tauri-apps/plugin-websocket";
import { fetch as nativeFetch } from "@tauri-apps/plugin-http";

export const SERVER_KEY = "gbmj.server";
export function isInstalledApp() { return typeof window !== "undefined" && isTauri(); }

export function serverOrigin(value: string) {
  const url = new URL(value.trim());
  if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" || url.username || url.password ||
      url.search || url.hash) throw new Error("请输入完整的 HTTP 或 HTTPS 服务器地址，只填写主机和端口");
  return url.origin;
}

export function currentServer() {
  const saved = localStorage.getItem(SERVER_KEY);
  try { if (saved) return serverOrigin(saved); } catch { /* Use the practice endpoint for invalid old settings. */ }
  return "http://127.0.0.1:8083";
}

export function requestServer(path: string, options: RequestInit) {
  return isInstalledApp() ? nativeFetch(currentServer() + path, { ...options, maxRedirections: 0 }) : fetch(path, options);
}

export function wsAddress(origin: string) {
  const url = new URL("/ws", serverOrigin(origin));
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

// The native socket bypasses WebView-origin and mixed-content restrictions. Preserve
// browser send ordering even when multiple actions are queued before IPC completes.
export class NativeSocket {
  readyState = 0;
  binaryType = "arraybuffer";
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  private connection?: NativeWebSocket;
  private sends = Promise.resolve();
  private unlisten?: () => void;

  constructor(url: string, connect = NativeWebSocket.connect) {
    void connect(url, { maxMessageSize: 2 * 1024 * 1024 }).then(connection => {
      if (this.readyState === 3) { void connection.disconnect().catch(() => {}); return; }
      this.connection = connection;
      this.unlisten = connection.addListener(message => {
        if (message.type === "Binary") this.onmessage?.({ data: Uint8Array.from(message.data).buffer });
        else if (message.type === "Text") this.onerror?.();
        else if (message.type === "Close") this.onclose?.();
      });
      this.readyState = 1;
      this.onopen?.();
    }).catch(() => this.onerror?.());
  }

  send(bytes: Uint8Array) {
    const connection = this.connection;
    if (!connection || this.readyState !== 1) throw new Error("连接已中断");
    this.sends = this.sends.then(async () => {
      if (this.readyState === 1) await connection.send(Array.from(bytes));
    }).catch(() => this.onerror?.());
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.unlisten?.();
    void this.connection?.disconnect().catch(() => {});
  }
}

export function openGameSocket() {
  return isInstalledApp() ? new NativeSocket(wsAddress(currentServer())) : new WebSocket(wsAddress(location.origin));
}
