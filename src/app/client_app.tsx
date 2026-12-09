import { useEffect, useRef, useState } from "preact/hooks";
import { Cmd } from "../network/generated/gbmj_pb";
import { authenticate } from "../network/session";
import { isInstalledApp, SERVER_KEY, serverOrigin } from "../network/client_transport";
import { ServerField } from "./server_field";
import type { TableState } from "../state/table_state";
import { EventCue, Settlement, TableView, Tile, WINDS } from "../table/table_view";
import type { ComponentChildren } from "preact";
import type { ActiveCue } from "../animation/animation_queue";
import { ReplayArchive } from "../replay/replay_archive";
import type { MatchRef } from "../replay/match_history";

function Login({ connected }: { connected: (token: string) => void }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  return <div class="entrance">
    <div class="felt cover" aria-hidden="true">
      <div class="compass"><i>西</i><i>北</i><i>东</i><i>南</i><b>雀</b></div>
      <div class="cover-hand"><Tile value={81}/><Tile value={82}/><Tile value={83}/></div>
    </div>
    <section class="login panel"><h1>{register ? "注册账号" : "登录牌室"}</h1>
      <form onSubmit={async e => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        const controller = new AbortController();
        request.current = controller;
        setBusy(true);
        setError("");
        try {
          if (isInstalledApp()) {
            const origin = serverOrigin(String(data.get("server")));
            localStorage.setItem(SERVER_KEY, origin);
          }
          const token = await authenticate(String(data.get("user")), String(data.get("pass")), register, controller.signal);
          if (!controller.signal.aborted) connected(token);
        } catch (err) {
          if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "连接失败");
        } finally {
          if (!controller.signal.aborted) setBusy(false);
        }
      }}>
        {isInstalledApp() && <ServerField/>}
        <label>账号<input name="user" required autoComplete="username" pattern="[a-zA-Z0-9_]{3,16}"
          maxLength={16} placeholder="3–16 位字母、数字或下划线"/></label>
        <label>密码<input type="password" name="pass" required autoComplete={register ? "new-password" : "current-password"}
          placeholder={register ? "4–64 字节" : "输入密码"}/></label>
        {error && <p role="alert">{error}</p>}
        <button class="primary" disabled={busy}>{busy ? "连接中…" : register ? "注册并登录" : "登录"}</button>
      </form>
      <button class="text-button" disabled={busy} onClick={() => { setRegister(!register); setError(""); }}>
        {register ? "已有账号，返回登录" : "创建新账号"}</button>
    </section>
  </div>;
}

function Lobby({ model, token }: { model: TableState; token: string }) {
  const [roomId, setRoomId] = useState("");
  const [history, setHistory] = useState(false);
  const queued = model.isQueued;
  if (history) return <ReplayArchive token={token} close={() => setHistory(false)} back="返回大厅"/>;
  return <section><div class="section-title"><h1>牌室大厅</h1>
    <button class="text-button" onClick={() => setHistory(true)}>历史战绩</button></div>
    <div class="lobby-grid"><div class="felt match-card">
      <div aria-hidden="true" class="lobby-tiles">{WINDS.map((_, i) => <Tile key={i} value={65 + i}/>)}</div>
      <h2>{queued ? "正在等待牌友" : "四人匹配"}</h2><p>{queued ? "凑齐四人后自动开局" : "自动入座，满四人开局"}</p>
      <button disabled={model.isStartingPractice} onClick={() => model.roomCommand(queued ? Cmd.C2S_MATCH_CANCEL : Cmd.C2S_MATCH_JOIN, {})}>
        {queued ? "取消匹配" : "开始匹配"}</button>
      <button disabled={queued || model.isStartingPractice} onClick={() => model.roomCommand(Cmd.C2S_PRACTICE_START, {})}>
        {model.isStartingPractice ? "正在开桌…" : "自动人机测试"}</button>
    </div><div class="panel rooms"><h2>好友房间</h2>
      <button disabled={queued} onClick={() => model.roomCommand(Cmd.C2S_ROOM_CREATE, {})}>创建房间</button>
      <form onSubmit={e => { e.preventDefault(); model.roomCommand(Cmd.C2S_ROOM_JOIN, { roomId }); }}>
        <label>房间号<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={roomId}
          onInput={e => setRoomId(e.currentTarget.value)} placeholder="输入 6 位房间号"/></label>
        <button class="primary" disabled={queued || !/^\d{6}$/.test(roomId)}>加入房间</button>
      </form>
    </div></div></section>;
}

type LiveEffects = { cue?: ActiveCue; motion: boolean; clear: () => void };

function WaitingRoom({ model, token, effects }: { model: TableState; token: string; effects?: LiveEffects }) {
  const [replay, setReplay] = useState<MatchRef>();
  const room = model.room!;
  const own = room.seats[model.seat];
  const waiting = room.phase === 0;
  if (replay) return <ReplayArchive token={token} initial={replay} close={() => setReplay(undefined)} back="返回房间"/>;
  return <section><div class="section-title"><h1>房间 {room.roomId}</h1>
    <button class="text-button" disabled={model.isLeaving} onClick={() => model.roomCommand(Cmd.C2S_ROOM_LEAVE, {})}>退出房间</button></div>
    <div class="panel waiting"><div class="section-title"><h2>{waiting ? "等候开局" : "对局进行中"}</h2>
      <span>每步 {room.turnSec} 秒 · 储备 {room.extraSec} 秒</span></div>
      <div class="seat-list">{room.seats.map((s, i) => <div class="seat-card" key={i}><b class="wind">{WINDS[i]}</b>
        <h3>{s.name || "空位"}</h3>
        {s.uid === 0n ? <button disabled={!waiting || model.isLeaving} onClick={() => model.roomCommand(Cmd.C2S_ROOM_SIT, { seat: i })}>坐{WINDS[i]}位</button>
          : <small>{s.uid === room.owner && "房主 · "}{!s.online ? "离线" : s.ready ? "已准备" : "待准备"}</small>}
      </div>)}</div>
      <div class="actions">{own && waiting && <button class="primary" disabled={model.isLeaving}
        onClick={() => model.roomCommand(Cmd.C2S_ROOM_READY, { ready: !own.ready })}>{own.ready ? "取消准备" : "准备"}</button>}
        {waiting && room.owner === model.user?.uid && <button disabled={model.isLeaving || room.seats.some(s => !s.uid || !s.ready)}
          onClick={() => model.roomCommand(Cmd.C2S_ROOM_START, {})}>开局</button>}</div>
    </div>
    {model.settlement && <Settlement result={model.settlement}/>}
    {model.settlement && effects?.cue && <EventCue cue={effects.cue} motion={effects.motion}/>}
    {model.settlement?.matchId && <button class="replay-link" onClick={() => {
      effects?.clear();
      setReplay({ room_id: room.roomId, match_id: model.settlement!.matchId });
    }}>回放本局</button>}
  </section>;
}

export function ClientApp({ model, token, login, logout, retry, settings, effects }: { model: TableState; token: string;
  settings?: ComponentChildren; effects?: LiveEffects; login: (token: string) => void;
  logout: () => void; retry: () => void }) {
  const status = { online: "已连接", idle: "未登录", connecting: "连接中", expired: "登录失效",
    retrying: "正在重连", failed: "连接中断" }[model.status];
  const showLogin = model.status === "idle" || model.status === "expired";
  return <><header><div class="brand"><i>麻</i>国标麻将</div><div class="account">
    {model.user && <b>{model.user.name}</b>}<span class={model.status === "online" ? "online" : ""}>{status}</span>
    {settings}{!showLogin && <button class="text-button" onClick={logout}>退出登录</button>}</div></header>
    <main>{model.notice && <div class="notice" role="status">{model.notice}</div>}
      {showLogin ? <Login connected={login}/> : model.status === "online" && model.user ?
        model.isPlaying ? <TableView model={model} cue={effects?.cue} motion={effects?.motion}/> : model.room ?
          <WaitingRoom key={model.room.roomId} model={model} token={token} effects={effects}/> : <Lobby model={model} token={token}/> :
        <section class="panel"><h2>{status}</h2>{model.status === "failed" && <button onClick={retry}>重新连接</button>}</section>}
    </main></>;
}
