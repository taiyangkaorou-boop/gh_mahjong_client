import { useEffect, useRef, useState } from "preact/hooks";
import { Cmd, WatchMode } from "../network/generated/gbmj_pb";
import { authenticate } from "../network/session";
import { isInstalledApp, SERVER_KEY, serverOrigin } from "../network/client_transport";
import { competitionTotalHands } from "../network/player_services";
import { ServerField } from "./server_field";
import { Community } from "./community";
import type { TableState } from "../state/table_state";
import { DissolvePanel, EventCue, Settlement, TableView, Tile, WatchView, WINDS } from "../table/table_view";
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
  const [watchRoomId, setWatchRoomId] = useState("");
  const [watchMode, setWatchMode] = useState<WatchMode>(WatchMode.DELAYED);
  const [history, setHistory] = useState(false);
  const [matchMode, setMatchMode] = useState("casual");
  const [series, setSeries] = useState(false);
  const [roomBotLevel, setRoomBotLevel] = useState(0);
  const [botLevel, setBotLevel] = useState(2);
  const queued = model.isQueued;
  const queuedValue = model.queuedRanked ? `ranked-${model.queuedTotalHands || 16}` : model.queuedSixteen ? "16" : "casual";
  const selectedMode = queued ? queuedValue : matchMode;
  const modeHint = selectedMode === "casual" ? "自动入座，满四人开局"
    : selectedMode === "16" ? "四圈轮庄，完赛后按名次计标准分"
      : "按积分匹配，完赛后计入排位积分与段位";
  if (history) return <ReplayArchive token={token} close={() => setHistory(false)} back="返回大厅"/>;
  return <section><div class="section-title"><h1>牌室大厅</h1>
    <button class="text-button" onClick={() => setHistory(true)}>历史战绩</button></div>
    <div class="lobby-grid"><div class="felt match-card">
      <div aria-hidden="true" class="lobby-tiles">{WINDS.map((_, i) => <Tile key={i} value={65 + i}/>)}</div>
      <h2>{queued ? "正在等待牌友" : "四人匹配"}</h2>
      <label>匹配模式<select disabled={queued} value={selectedMode}
        onChange={e => setMatchMode(e.currentTarget.value)}>
        <option value="casual">单局 · 休闲</option>
        <option value="ranked-4">4 局 · 排位</option>
        <option value="ranked-8">8 局 · 排位</option>
        <option value="ranked-16">16 局 · 排位</option>
        <option value="16">16 局 · 计分赛</option>
      </select></label>
      <p>{modeHint}</p>
      <button disabled={model.isStartingPractice} onClick={() => {
        if (queued) model.roomCommand(Cmd.C2S_MATCH_CANCEL, {});
        else if (matchMode === "ranked-4") model.joinRanked(4);
        else if (matchMode === "ranked-8") model.joinRanked(8);
        else if (matchMode === "ranked-16") model.joinRanked(16);
        else model.roomCommand(Cmd.C2S_MATCH_JOIN, { sixteen: matchMode === "16" });
      }}>
        {queued ? "取消匹配" : "开始匹配"}</button>
    </div><div class="panel rooms"><h2>好友房间</h2>
        <label>房间模式<select value={series ? "16" : "1"} disabled={queued} onChange={e => setSeries(e.currentTarget.value === "16")}>
          <option value="1">单局</option><option value="16">16 局 · 四真人，不计段位</option>
        </select></label>
        {!series && <label>默认人机难度<select value={roomBotLevel} disabled={queued} onChange={e => setRoomBotLevel(Number(e.currentTarget.value))}>
          <option value={0}>自动</option><option value={1}>简单</option><option value={2}>普通</option><option value={3}>困难</option>
        </select></label>}
        <button disabled={queued} onClick={() => model.roomCommand(Cmd.C2S_ROOM_CREATE,
          series ? { sixteen: true } : roomBotLevel ? { sixteen: false, botLevel: roomBotLevel } : { sixteen: false })}>创建房间</button>
        <form onSubmit={e => { e.preventDefault(); model.roomCommand(Cmd.C2S_ROOM_JOIN, { roomId, acceptSixteen: true }); }}>
        <label>房间号<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={roomId}
          onInput={e => setRoomId(e.currentTarget.value)} placeholder="输入 6 位房间号"/></label>
        <button class="primary" disabled={queued || !/^\d{6}$/.test(roomId)}>加入房间</button>
      </form>
      <form onSubmit={e => { e.preventDefault(); model.watchRoom(watchMode, watchRoomId); }}>
        <label>观战房间号<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={watchRoomId}
          onInput={e => setWatchRoomId(e.currentTarget.value)} placeholder="输入 6 位房间号"/></label>
        <label>观战模式<select value={watchMode} onChange={e => setWatchMode(Number(e.currentTarget.value) as WatchMode)}>
          <option value={WatchMode.DELAYED}>延迟 15 秒（推荐）</option>
          <option value={WatchMode.LIVE}>实时（非排位）</option>
        </select></label>
        <button disabled={queued || !/^\d{6}$/.test(watchRoomId)}>进入观战</button>
      </form>
      </div></div>
    <div class="panel practice-row"><h2>单局人机</h2>
      <select aria-label="人机难度" value={botLevel} disabled={queued || model.isStartingPractice} onChange={e => setBotLevel(Number(e.currentTarget.value))}>
        <option value={1}>简单</option><option value={2}>普通</option><option value={3}>困难</option>
      </select>
      <button class="primary" disabled={queued || model.isStartingPractice} onClick={() => model.roomCommand(Cmd.C2S_PRACTICE_START, { botLevel })}>开始练习</button>
      <button disabled={queued || model.isStartingPractice} onClick={() => model.roomCommand(Cmd.C2S_PRACTICE_START, {})}>
        {model.isStartingPractice ? "正在开桌…" : "自动人机测试"}</button>
    </div></section>;
}

type LiveEffects = { cue?: ActiveCue; motion: boolean; clear: () => void };

function WaitingRoom({ model, token, effects }: { model: TableState; token: string; effects?: LiveEffects }) {
  const [replay, setReplay] = useState<MatchRef>();
  const room = model.room!;
  const own = room.seats[model.seat];
  const waiting = room.phase === 0 && !model.betweenHands;
  const isOwner = room.owner === model.user?.uid;
  const canManageBots = waiting && isOwner && !room.sixteen;
  const deadline = model.recoveryDeadline || model.nextHandDeadline;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const id = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(id);
  }, [deadline]);
  const seconds = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
  if (replay) return <ReplayArchive token={token} initial={replay} close={() => setReplay(undefined)} back="返回房间"/>;
  return <section><div class="section-title"><h1>房间 {room.roomId}</h1>
    <button class="text-button" disabled={model.isLeaving || (model.betweenHands && !!own)} onClick={() => model.roomCommand(Cmd.C2S_ROOM_LEAVE, {})}>退出房间</button></div>
    {model.settlement && <Settlement result={model.settlement} names={room.seats.map(s => s.name)}
      seats={model.settledSnapshot?.seats} winningTile={model.settledTile} motion={effects?.motion} />}
    {model.settlement && effects?.cue && <EventCue cue={effects.cue} motion={effects.motion}/>}
    {model.settlement?.matchId && !model.betweenHands && <button class="replay-link" onClick={() => {
      effects?.clear();
      setReplay({ room_id: room.roomId, match_id: model.settlement!.matchId });
    }}>回放本局</button>}
    <div class="panel waiting"><div class="section-title"><h2>{model.recoveryDeadline ? "等待重连 · " + seconds + " 秒" :
      model.betweenHands ? "下一局将在 " + seconds + " 秒后开始" : waiting ? "等候开局" : "对局进行中"}</h2>
      {room.competition ? <b>{room.competition.ranked ? "计分赛" : "好友赛"} · {competitionTotalHands(room.competition)} 局</b> :
        room.sixteen && <b>好友赛 · 16 局</b>}
      <span>本次 {room.turnSec} 秒 · 局内 {room.extraSec} 秒</span></div>
      {model.betweenHands && own && <DissolvePanel model={model} />}
      {canManageBots ? <div class="social-row">
        <label>人机难度<select aria-label="房间人机难度" value={room.botLevel} onChange={e => model.setBotDifficulty(Number(e.currentTarget.value))}>
          <option value={0}>默认</option><option value={1}>简单</option><option value={2}>普通</option><option value={3}>困难</option>
        </select></label>
        {room.seats.some(s => s.uid === 0n) && <button disabled={model.isLeaving} onClick={() => model.fillBots()}>补齐电脑</button>}
      </div> : room.botLevel > 0 && !room.sixteen && <div class="social-row">
        <span>人机难度：{["默认", "简单", "普通", "困难"][room.botLevel] ?? "默认"}</span>
      </div>}
      {model.isSpectator && <div class="actions">
        <button onClick={() => model.watchRoom(WatchMode.DELAYED)}>延迟观战</button>
        {!room.competition?.ranked && <button onClick={() => model.watchRoom(WatchMode.LIVE)}>实时观战</button>}
      </div>}
      <div class="seat-list">{room.seats.map((s, i) => <div class="seat-card" key={i}><b class="wind">{WINDS[i]}</b>
        <h3>{s.name || "空位"}</h3>
        {s.uid === 0n ? <div class="seat-actions">
            <button disabled={!waiting || model.isLeaving} onClick={() => model.roomCommand(Cmd.C2S_ROOM_SIT, { seat: i })}>坐{WINDS[i]}位</button>
            {canManageBots && <button class="text-button" disabled={model.isLeaving} onClick={() => model.addBot(i)}>添加电脑</button>}
          </div>
          : s.uid < 0n ? <small>电脑 · 已准备</small>
            : <small>{s.uid === room.owner && "房主 · "}{!s.online ? "离线" : s.ready ? "已准备" : "待准备"}</small>}
        {s.uid > 0n && <small>UID {String(s.uid)}</small>}
        {waiting && isOwner && s.uid !== 0n && s.uid !== room.owner &&
          <button class="text-button" onClick={() => model.roomCommand(Cmd.C2S_ROOM_KICK, { uid: s.uid })}>移出 {s.name}</button>}
      </div>)}</div>
      <div class="actions">{own && waiting && <button class="primary" disabled={model.isLeaving}
        onClick={() => model.roomCommand(Cmd.C2S_ROOM_READY, { ready: !own.ready })}>{own.ready ? "取消准备" : "准备"}</button>}
        {waiting && room.owner === model.user?.uid && <button disabled={model.isLeaving || room.seats.some(s => !s.uid || !s.ready)}
          onClick={() => model.roomCommand(Cmd.C2S_ROOM_START, {})}>开局</button>}</div>
    </div>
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
    {model.user && model.status === "online" && <Community model={model} token={token} />}
    {settings}{!showLogin && <button class="text-button" onClick={logout}>退出登录</button>}</div></header>
    <main>{model.notice && <div class="notice" role="status">{model.notice}</div>}
      {model.invitation && !model.room && <div class="panel social-row">
        <b>房间 {model.invitation.inviteHint} 邀请你加入{model.invitation.sixteen ? " 16 局好友赛" : ""}</b>
        <button disabled={model.isQueued} onClick={() => model.roomCommand(Cmd.C2S_ROOM_JOIN,
          { roomId: model.invitation!.inviteHint, acceptSixteen: true })}>接受邀请</button>
        <button onClick={() => model.dismissInvitation()}>忽略</button></div>}
      {showLogin ? <Login connected={login}/> : model.status === "online" && model.user ?
        model.isPlaying ? <TableView model={model} cue={effects?.cue} motion={effects?.motion}/> :
          model.isWatching ? <WatchView model={model}/> : model.room ?
          <WaitingRoom key={model.room.roomId} model={model} token={token} effects={effects}/> : <Lobby model={model} token={token}/> :
        <section class="panel"><h2>{status}</h2>{model.status === "failed" && <button onClick={retry}>重新连接</button>}</section>}
    </main></>;
}
