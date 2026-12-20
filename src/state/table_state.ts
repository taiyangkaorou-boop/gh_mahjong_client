import { ActionType, Cmd, DissolveStatus, WatchMode } from "../network/generated/gbmj_pb";
import type { C2SAction, S2CAuth, S2CDissolveState, S2CRoomState, S2CGameSnapshot, S2CSettle, S2CFriendSync, S2CWatchFrame, S2CWatchState } from "../network/generated/gbmj_pb";
import type { RequestBody, ServerFrame } from "../network/protocol_codec";
import type { LinkStatus, Session } from "../network/session";
import type { AnimationQueue } from "../animation/animation_queue";
import { logEvent } from "../diagnostics/client_log";

type RoomCommand = Cmd.C2S_ROOM_CREATE | Cmd.C2S_ROOM_JOIN | Cmd.C2S_ROOM_SIT | Cmd.C2S_ROOM_READY |
  Cmd.C2S_ROOM_INVITE | Cmd.C2S_ROOM_KICK | Cmd.C2S_FRIEND_ASK | Cmd.C2S_FRIEND_LIST | Cmd.C2S_FRIEND_RESP | Cmd.C2S_CHAT |
  Cmd.C2S_ROOM_START | Cmd.C2S_ROOM_LEAVE | Cmd.C2S_MATCH_JOIN | Cmd.C2S_MATCH_CANCEL | Cmd.C2S_PRACTICE_START |
  Cmd.C2S_DISSOLVE | Cmd.C2S_RANKED_JOIN | Cmd.C2S_BOT_DIFFICULTY | Cmd.C2S_ROOM_ADD_BOT | Cmd.C2S_WATCH;

const ERROR_LABELS = ["", "登录已失效", "请求过于频繁", "没有操作权限", "房间不存在",
  "当前状态无法执行此操作", "操作无效", "座位或房间已满", "请求已重复"];
const REPLY_TIMEOUT_MS = 8000;

export class TableState {
  status: LinkStatus = "idle";
  notice = "";
  user?: S2CAuth;
  room?: S2CRoomState;
  snapshot?: S2CGameSnapshot;
  settledSnapshot?: S2CGameSnapshot;
  settledTile = 0;
  settlement?: S2CSettle;
  friends?: S2CFriendSync;
  invitation?: S2CRoomState;
  messages: { uid: bigint; name: string; roomId: string; text: string }[] = [];
  queuedSixteen = false;
  queuedRanked = false;
  queuedTotalHands = 0;
  dissolve?: S2CDissolveState;
  dissolveDeadline = 0;
  watchState?: S2CWatchState;
  watchFrame?: S2CWatchFrame;
  recoveryDeadline = 0;
  nextHandDeadline = 0;
  isQueued = false;
  isPlaying = false;
  deadline = 0;
  private turnFloor = 0;
  private lastOfferedTile = 0;
  private lastDrawnTile = 0;
  private syncSeq = 0;
  private retiredSyncSeq = 0;
  private leaveCheckSeq = 0;
  private practiceSeq = 0;
  private manualRoom?: string;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly network: Pick<Session, "send" | "reconnect">,
    private readonly changed: () => void, private readonly now = () => performance.now(),
    private readonly effects?: Pick<AnimationQueue, "stage" | "confirm" | "reset">) {}

  get seat() { return this.room?.seats.findIndex((s) => s.uid === this.user?.uid) ?? -1; }
  get isLeaving() { return this.leaveCheckSeq !== 0; }
  get isWatching() { return !!this.watchState && this.watchState.mode !== WatchMode.OFF; }
  get isSpectator() { return !!this.room && this.seat < 0; }
  get canDissolve() {
    return !!(this.room && this.seat >= 0 && (this.isPlaying || this.betweenHands) &&
      !this.room.recoveryMs && !this.snapshot?.recoveryMs);
  }
  get canVoteDissolve() {
    return !!(this.dissolve && this.dissolve.status === DissolveStatus.PENDING &&
      this.user && this.dissolve.eligible.includes(this.user.uid) &&
      !this.dissolve.agreed.includes(this.user.uid));
  }
  get chatLocked() {
    return !!(this.isPlaying && this.room?.competition?.ranked) ||
      this.watchState?.mode === WatchMode.DELAYED ||
      (this.isSpectator && !!this.room?.competition?.ranked);
  }
  get betweenHands() { return !!this.room?.competition && !this.room.competition.complete && this.room.phase === 0; }
  requestDissolve() {
    if (!this.canDissolve || this.dissolve?.status === DissolveStatus.PENDING) return;
    this.roomCommand(Cmd.C2S_DISSOLVE, { agree: true });
  }
  respondDissolve(agree: boolean) {
    if (!this.canVoteDissolve || !this.dissolve) return;
    this.roomCommand(Cmd.C2S_DISSOLVE, { voteId: this.dissolve.voteId, agree });
  }
  setBotDifficulty(level: number) {
    if (!this.room || this.room.owner !== this.user?.uid || this.room.phase !== 0 || this.betweenHands || this.room.sixteen) return;
    if (!Number.isInteger(level) || level < 0 || level > 3) return;
    this.roomCommand(Cmd.C2S_BOT_DIFFICULTY, { level });
  }
  addBot(seat: number) {
    if (!this.room || this.room.owner !== this.user?.uid || this.room.phase !== 0 || this.betweenHands || this.room.sixteen) return;
    if (!Number.isInteger(seat) || seat < 0 || seat > 3 || this.room.seats[seat]?.uid !== 0n) return;
    this.roomCommand(Cmd.C2S_ROOM_ADD_BOT, { seat, fillAll: false, botLevel: this.room.botLevel });
  }
  fillBots() {
    if (!this.room || this.room.owner !== this.user?.uid || this.room.phase !== 0 || this.betweenHands || this.room.sixteen) return;
    if (!this.room.seats.some(s => s.uid === 0n)) return;
    this.roomCommand(Cmd.C2S_ROOM_ADD_BOT, { seat: 0, fillAll: true, botLevel: this.room.botLevel });
  }
  joinRanked(totalHands: 4 | 8 | 16) {
    if (this.room || this.isQueued) return;
    this.roomCommand(Cmd.C2S_RANKED_JOIN, { totalHands });
  }
  watchRoom(mode: WatchMode, roomId = "") {
    const trimmed = roomId.trim();
    if (mode !== WatchMode.OFF && !this.room && !/^\d{6}$/.test(trimmed)) return;
    this.roomCommand(Cmd.C2S_WATCH, { mode, roomId: trimmed });
  }
  stopWatching() {
    this.roomCommand(Cmd.C2S_WATCH, { mode: WatchMode.OFF, roomId: "" });
    // 从大厅直接带房号观战时没有房间快照；服务端退订不会自动退房，需补发离房释放成员状态。
    if (!this.room) {
      this.roomCommand(Cmd.C2S_ROOM_LEAVE, {});
    }
  }
  dismissInvitation() { this.invitation = undefined; this.notice = ""; this.changed(); }
  sendChat(value: string, roomOnly: boolean) {
    const text = new TextEncoder().encode(value.trim());
    if (this.chatLocked || (roomOnly && !this.room) || !text.length || text.length > 64) return false;
    this.roomCommand(Cmd.C2S_CHAT, { text, roomOnly });
    return true;
  }
  get isStartingPractice() { return this.practiceSeq !== 0; }
  get isAutoPlaying() { return !!this.room?.practiceTest && this.manualRoom !== this.room.roomId; }
  togglePracticeControl() {
    if (!this.room?.practiceTest) return;
    this.manualRoom = this.isAutoPlaying ? this.room.roomId : undefined;
    this.changed();
  }
  get legalActions(): C2SAction[] {
    const snap = this.snapshot;
    if (this.status !== "online" || this.syncSeq || !snap?.awaitingAction || snap.recoveryMs ||
      this.room?.recoveryMs || this.now() >= this.deadline) return [];
    return snap.legalActions.filter(a => a.turnId === snap.turnId &&
      a.type >= ActionType.ACT_PASS && a.type <= ActionType.ACT_HU);
  }

  connectionChanged(status: LinkStatus, reason: string) {
    logEvent(status === "failed" ? "error" : status === "expired" || status === "retrying" ? "warning" : "info",
      "connection.state", { user_id: this.user?.uid.toString(), room_id: this.room?.roomId, status });
    if (status !== "online") {
      this.resetRoom();
      this.retiredSyncSeq = 0;
      this.user = undefined;
      this.friends = this.invitation = undefined;
      this.messages = [];
      this.queuedSixteen = false;
      this.queuedRanked = false;
      this.queuedTotalHands = 0;
      this.isQueued = false;
    }
    this.status = status;
    this.notice = reason;
    this.changed();
  }

  roomCommand<C extends RoomCommand>(cmd: C, body: RequestBody<C>) {
    if (this.status !== "online" || this.isLeaving || this.isStartingPractice) return;
    if (cmd === Cmd.C2S_PRACTICE_START && (this.room || this.isQueued)) return;
    this.notice = "";
    try {
      const seq = this.network.send(cmd, body);
      if (cmd === Cmd.C2S_PRACTICE_START) {
        this.practiceSeq = seq;
        this.watchReply();
      }
      if (cmd === Cmd.C2S_ROOM_LEAVE) {
        // Leave has no success reply. MatchCancel is idempotent outside a room and
        // returns BadState while still a member. The socket dispatches these in order.
        this.leaveCheckSeq = this.network.send(Cmd.C2S_MATCH_CANCEL, {});
        this.watchReply();
      }
    } catch { this.network.reconnect("发送房间请求失败"); }
    this.changed();
  }

  submit(action: C2SAction) {
    if (!this.legalActions.includes(action)) return;
    try {
      this.network.send(Cmd.C2S_ACTION, action);
      // An accepted claim can produce zero frames until the other seats respond.
      this.requestSnapshot();
    } catch { this.network.reconnect("发送操作失败"); }
    this.changed();
  }

  receive({ seq, cmd, code, body }: ServerFrame) {
    if (this.status !== "online") return;
    const context = { user_id: this.user?.uid.toString(), room_id: this.room?.roomId, seq, cmd, code, turn_id: this.turnFloor };
    logEvent(code ? "warning" : "trace", code ? "protocol.rejected" : "protocol.frame", context);
    // Settlement and the waiting-room broadcast can precede BadState for the final sync.
    if (seq && seq === this.retiredSyncSeq) {
      this.retiredSyncSeq = 0;
      return;
    }
    if (code) {
      if (seq && seq === this.syncSeq) {
        this.network.reconnect("牌桌同步失败");
        return;
      }
      if (seq && seq === this.leaveCheckSeq) {
        this.leaveCheckSeq = 0;
        if (!this.syncSeq) clearTimeout(this.timer);
      }
      this.notice = ERROR_LABELS[code] ?? `服务端错误 ${code}`;
      if (seq && seq === this.practiceSeq) {
        clearTimeout(this.timer);
        this.practiceSeq = 0;
        if (code === 6) this.notice = "当前服务器不支持自动人机测试，请连接新版练习服";
      }
    } else {
      switch (body?.$typeName) {
        case "gbmj.S2CAuth": this.user = body; break;
        case "gbmj.S2CFriendSync": this.friends = body; break;
        case "gbmj.S2CChat": {
          if (body.roomId && body.roomId !== this.room?.roomId) break;
          const text = new TextDecoder().decode(body.text);
          this.messages = [...this.messages.slice(-99), { uid: body.uid, roomId: body.roomId, name: body.name, text }];
          break;
        }
        case "gbmj.S2CRoomExit":
          if (body.roomId === this.room?.roomId || body.roomId === this.watchState?.roomId) {
            const dissolved = this.dissolve?.status === DissolveStatus.PASSED;
            this.resetRoom();
            this.notice = dissolved ? "牌桌已协商解散" : body.kicked ? "房主已将你移出房间" : "房主已解散房间";
          }
          break;
        case "gbmj.S2CDissolveState":
          if (body.roomId && this.room && body.roomId !== this.room.roomId) break;
          this.applyDissolve(body);
          break;
        case "gbmj.S2CWatchState":
          if (body.mode === WatchMode.OFF) {
            this.watchState = undefined;
            this.watchFrame = undefined;
          } else {
            this.watchState = body;
          }
          break;
        case "gbmj.S2CWatchFrame":
          if (body.roomId && this.room && body.roomId !== this.room.roomId) break;
          if (!this.watchFrame || body.revision >= this.watchFrame.revision) {
            this.watchFrame = body;
          }
          break;
        case "gbmj.S2CMatchState":
          if (seq && seq === this.leaveCheckSeq && !body.queued) this.resetRoom();
          this.isQueued = body.queued;
          this.queuedSixteen = body.queued && body.sixteen;
          this.queuedRanked = body.queued && body.ranked;
          this.queuedTotalHands = body.queued ? (body.totalHands || (body.sixteen ? 16 : 1)) : 0;
          break;
        case "gbmj.S2CRoomState":
          if (body.inviteHint) { this.invitation = body; break; }
          if (!body.roomId || body.seats.length !== 4) throw new Error("房间座位信息无效");
          if (this.room?.roomId !== body.roomId) {
            this.resetRoom();
            logEvent("info","room.enter",{ ...context, room_id: body.roomId });
          }
          this.room = body;
          this.invitation = undefined;
          this.nextHandDeadline = body.nextHandMs ? this.now() + body.nextHandMs : 0;
          this.recoveryDeadline = body.recoveryMs ? this.now() + body.recoveryMs : 0;
          this.isQueued = false;
          this.queuedSixteen = false;
          this.queuedRanked = false;
          this.queuedTotalHands = 0;
          if (body.dissolve) {
            this.applyDissolve(body.dissolve);
          } else if (this.dissolve?.status === DissolveStatus.PENDING) {
            this.dissolve = undefined;
            this.dissolveDeadline = 0;
          }
          if (body.phase === 0) {
            if (this.isPlaying) this.effects?.reset();
            this.endRound();
          }
          else if (this.seat >= 0) { this.isPlaying = true; this.requestSnapshot(); }
          break;
        case "gbmj.S2CDeal":
          if (!this.room || this.seat !== body.seat) break;
          logEvent("info","round.deal", { ...context, turn_id: body.turnId });
          this.effects?.reset();
          this.isPlaying = true;
          this.settlement = undefined;
          this.settledSnapshot = undefined;
          this.settledTile = 0;
          this.lastOfferedTile = 0;
          this.lastDrawnTile = 0;
          this.turnFloor = Math.max(this.turnFloor, body.turnId);
          this.requestSnapshot();
          break;
        case "gbmj.S2CGameEvent":
          if (!this.isPlaying || body.turnId < this.turnFloor) break;
          if (body.type === ActionType.ACT_DISCARD || body.type === ActionType.ACT_GANG_JIA) {
            this.lastOfferedTile = body.tile;
          } else if (body.type === ActionType.ACT_DRAW && body.seat === this.seat && body.tile) {
            this.lastDrawnTile = body.tile;
          }
          this.turnFloor = body.turnId;
          this.effects?.stage(body);
          this.requestSnapshot();
          break;
        case "gbmj.S2CGameSnapshot":
          // Pushes use seq=0, whereas each requested snapshot echoes a unique seq.
          if (!this.isPlaying || !seq || seq !== this.syncSeq) break;
          this.syncSeq = 0;
          if (!this.leaveCheckSeq) clearTimeout(this.timer);
          if (body.roomId !== this.room?.roomId || body.seat !== this.seat ||
              body.seats.length !== 4 || body.current > 3 || body.banker > 3 ||
              body.phase < 1 || body.phase > 3) throw new Error("快照与当前牌桌不匹配");
          if (body.turnId < this.turnFloor || (body.recoveryMs && !this.room.recoveryMs)) { this.requestSnapshot(); break; }
          this.snapshot = body;
          logEvent("trace","snapshot.applied", { ...context, turn_id: body.turnId });
          this.turnFloor = body.turnId;
          this.deadline = this.now() + body.waitMs;
          this.effects?.confirm();
          break;
        case "gbmj.S2CSettle": {
          if (!this.room) break;
          logEvent("info","round.settle", context);
          const snap = this.snapshot;
          this.settledSnapshot = snap;
          if (body.huKind === 2 || body.huKind === 3) {
            this.settledTile = snap?.offeredTile || this.lastOfferedTile || 0;
          } else if (body.huKind === 1) {
            this.settledTile = (snap && body.winner === snap.seat ? snap.drawnTile : 0) ||
              (body.winner === this.seat ? this.lastDrawnTile : 0);
          } else {
            this.settledTile = 0;
          }
          this.endRound();
          this.settlement = body;
          // The board has closed. Old draw/discard cues no longer have a live seat to animate.
          this.effects?.reset();
          this.effects?.confirm(body);
          break;
        }
      }
    }
    this.changed();
  }

  resume() {
    if (this.status !== "online" || !this.isPlaying) return;
    this.effects?.reset();
    try { this.requestSnapshot(); }
    catch { this.network.reconnect("恢复牌桌失败"); }
    this.changed();
  }

  private requestSnapshot() {
    if (this.syncSeq) return;
    this.syncSeq = this.network.send(Cmd.C2S_GAME_SYNC, { includeWaits: true });
    this.watchReply();
  }

  private watchReply() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.network.reconnect("等待服务端回包超时"), REPLY_TIMEOUT_MS);
  }

  private endRound() {
    this.isPlaying = false;
    this.snapshot = undefined;
    if (this.syncSeq) this.retiredSyncSeq = this.syncSeq;
    this.turnFloor = this.syncSeq = this.deadline = 0;
    if (!this.leaveCheckSeq) clearTimeout(this.timer);
  }

  private applyDissolve(state: S2CDissolveState) {
    this.dissolve = state;
    if (state.status === DissolveStatus.PENDING) {
      this.dissolveDeadline = state.remainingMs ? this.now() + state.remainingMs : 0;
      return;
    }
    this.dissolveDeadline = 0;
    const labels: Partial<Record<DissolveStatus, string>> = {
      [DissolveStatus.PASSED]: "牌桌已协商解散",
      [DissolveStatus.REJECTED]: "解散投票被拒绝",
      [DissolveStatus.EXPIRED]: "解散投票已超时",
      [DissolveStatus.CANCELLED]: "解散投票已取消",
    };
    const label = labels[state.status];
    if (label) this.notice = label;
  }

  private resetRoom() {
    this.effects?.reset();
    this.leaveCheckSeq = 0;
    this.practiceSeq = 0;
    this.endRound();
    this.room = this.settlement = undefined;
    this.settledSnapshot = undefined;
    this.settledTile = 0;
    this.lastOfferedTile = 0;
    this.lastDrawnTile = 0;
    this.dissolve = undefined;
    this.dissolveDeadline = 0;
    this.watchState = undefined;
    this.watchFrame = undefined;
    this.recoveryDeadline = this.nextHandDeadline = 0;
    this.messages = this.messages.filter(m => !m.roomId);
  }
}
