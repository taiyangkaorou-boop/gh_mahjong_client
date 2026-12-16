import { Cmd } from "./generated/gbmj_pb";
import { openGameSocket, requestServer } from "./client_transport";
import { logEvent } from "../diagnostics/client_log";
import { decodeFrame, encodeRequest } from "./protocol_codec";
import type { RequestBody, RequestCmd, ServerFrame } from "./protocol_codec";

export type LinkStatus = "idle" | "connecting" | "online" | "retrying" | "expired" | "failed";
const AUTH_TIMEOUT_MS = 8000;
const MAX_RECONNECT_ATTEMPTS = 5;
const STABLE_CONNECTION_MS = 30000;

export async function authenticate(user: string, pass: string, register: boolean, signal: AbortSignal) {
  const options = {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user, pass }), signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  };
  for (const route of register ? ["register", "login"] : ["login"]) {
    let reply: Response;
    try { reply = await requestServer("/v1/" + route, options); }
    catch (e) {
      if (signal.aborted) throw e;
      logEvent("error", "http.failed", { operation: route });
      throw new Error("无法连接账号服务，请检查服务器地址和网络");
    }
    if (!reply.ok) {
      logEvent(reply.status >= 500 ? "error" : "warning", "http.failed", { operation: route, code: reply.status });
      const errors: Record<number, string> = { 400: "账号或密码格式有误", 401: "账号或密码错误", 403: "账号已被封禁", 409: "账号已存在" };
      throw new Error(errors[reply.status] ?? "账号服务暂时不可用");
    }
    if (route === "login") {
      const data = await reply.json();
      if (typeof data?.token !== "string" || !data.token) throw new Error("登录响应缺少令牌");
      return data.token as string;
    }
  }
  throw new Error("登录未完成");
}

export class Session {
  status: LinkStatus = "idle";
  private token = "";
  private socket?: ReturnType<typeof openGameSocket>;
  private timer?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private connectedAt = 0;
  private seq = 0;

  constructor(
    private readonly onStatus: (status: LinkStatus, reason: string) => void,
    private readonly onFrame: (frame: ServerFrame) => void,
    private readonly openSocket = openGameSocket,
  ) {}

  start(token: string) {
    this.stop();
    this.token = token;
    this.attempt = 0;
    this.connect();
  }

  stop() {
    this.token = "";
    this.detach();
    this.setStatus("idle", "");
  }

  reconnect(reason: string) {
    // Repeatedly replaced, short-lived sessions must still exhaust the retry budget.
    if (this.status === "online" && Date.now() - this.connectedAt >= STABLE_CONNECTION_MS) this.attempt = 0;
    this.detach();
    if (!this.token) return;
    logEvent("warning", "connection.retry", { attempt: this.attempt + 1, operation:
      reason.includes("超时") ? "timeout" : reason.includes("断开") ? "closed" : reason.includes("快照") ? "snapshot" : "network" });
    if (++this.attempt > MAX_RECONNECT_ATTEMPTS) {
      this.setStatus("failed", reason + "，请重新连接");
      return;
    }
    this.setStatus("retrying", reason);
    this.timer = setTimeout(() => this.connect(), Math.min(500 * 2 ** (this.attempt - 1), 8000));
  }

  send<C extends RequestCmd>(cmd: C, body: RequestBody<C>) {
    if (this.status !== "online") throw new Error("连接尚未就绪");
    return this.write(cmd, body);
  }

  private write<C extends RequestCmd>(cmd: C, body: RequestBody<C>) {
    if (this.socket?.readyState !== 1) throw new Error("连接已中断");
    this.seq = (this.seq % 0xffffffff) + 1;
    this.socket.send(encodeRequest(this.seq, cmd, body));
    return this.seq;
  }

  private connect() {
    this.setStatus("connecting", "");
    let socket: ReturnType<typeof openGameSocket>;
    try {
      socket = this.openSocket();
    } catch {
      this.reconnect("无法建立连接");
      return;
    }
    this.socket = socket;
    socket.binaryType = "arraybuffer";
    let authSeq = 0;
    this.timer = setTimeout(() => this.reconnect("连接鉴权超时"), AUTH_TIMEOUT_MS);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      try { authSeq = this.write(Cmd.C2S_AUTH, { token: this.token }); }
      catch { this.reconnect("发送鉴权请求失败"); }
    };
    socket.onmessage = ({ data }: { data: unknown }) => {
      if (this.socket !== socket) return;
      try {
        if (!(data instanceof ArrayBuffer)) throw new Error("收到非二进制消息");
        const frame = decodeFrame(new Uint8Array(data));
        if (this.status === "online" && frame.cmd === Cmd.S2C_AUTH && frame.code === 1) {
          this.token = "";
          this.detach();
          this.setStatus("expired", "当前登录已失效或账号在其他设备登录");
          return;
        }
        if (this.status !== "online") {
          if (!authSeq || frame.cmd !== Cmd.S2C_AUTH || frame.seq !== authSeq) throw new Error("鉴权回包不匹配");
          if (frame.code !== 0) {
            this.token = "";
            this.detach();
            this.setStatus("expired", "登录已失效，请重新登录");
            return;
          }
          if (frame.body?.$typeName !== "gbmj.S2CAuth" || frame.body.uid <= 0n) throw new Error("鉴权身份无效");
          clearTimeout(this.timer);
          this.connectedAt = Date.now();
          this.setStatus("online", "");
        }
        this.onFrame(frame);
      } catch (error) {
        logEvent("error","protocol.decode_failed", { operation: "decode" });
        this.reconnect(error instanceof Error ? error.message : "消息解析失败");
      }
    };
    socket.onerror = () => { if (this.socket === socket) this.reconnect("网络连接异常"); };
    socket.onclose = () => { if (this.socket === socket) this.reconnect("连接已断开"); };
  }

  private detach() {
    clearTimeout(this.timer);
    const socket = this.socket;
    this.socket = undefined;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close();
    }
  }

  private setStatus(status: LinkStatus, reason: string) {
    this.status = status;
    this.onStatus(status, reason);
  }
}
