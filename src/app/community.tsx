import { useEffect, useRef, useState } from "preact/hooks";
import { Cmd } from "../network/generated/gbmj_pb";
import { loadRankings, parseUid, reportPlayer, standardPoints } from "../network/player_services";
import type { RankRow } from "../network/player_services";
import type { TableState } from "../state/table_state";

type Props = { model: TableState; token: string };
const pages = ["好友", "聊天", "排行榜", "举报"] as const;
type Page = typeof pages[number];

function Friends({ model }: { model: TableState }) {
  const [id, setId] = useState("");
  const [feedback, setFeedback] = useState("");
  const uid = parseUid(id);
  const canInvite = model.room?.phase === 0 && !model.betweenHands;
  return <>
    <form class="inline-form" onSubmit={e => {
      e.preventDefault();
      if (!uid || uid === model.user?.uid) return;
      model.roomCommand(Cmd.C2S_FRIEND_ASK, { peer: uid });
      setFeedback("已发送好友申请"); setId("");
    }}>
      <input aria-label="好友 UID" inputMode="numeric" placeholder="输入好友 UID" maxLength={19}
        value={id} onInput={e => setId(e.currentTarget.value)} />
      <button class="primary" disabled={!uid || uid === model.user?.uid}>添加好友</button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {model.friends?.pending.map(p => <div class="social-row" key={String(p.uid)}>
      <b>{p.name} 申请加好友</b>
      <button onClick={() => model.roomCommand(Cmd.C2S_FRIEND_RESP, { peer: p.uid, accept: true })}>接受</button>
      <button onClick={() => model.roomCommand(Cmd.C2S_FRIEND_RESP, { peer: p.uid, accept: false })}>拒绝</button>
    </div>)}
    {model.friends?.friends.map(p => <div class="social-row" key={String(p.uid)}>
      <b>{p.name} <small>UID {String(p.uid)}</small></b>
      <span>{p.online ? "在线" : "离线"}</span>
      {canInvite && <button disabled={!p.online || model.room?.seats.some(s => s.uid === p.uid)} onClick={() => {
        model.roomCommand(Cmd.C2S_ROOM_INVITE, { uid: p.uid }); setFeedback("已邀请 " + p.name);
      }}>邀请入房</button>}
    </div>)}
    {model.friends?.friends.length === 0 && <p>还没有好友。通过 UID 添加牌友后，可在等待室邀请入房。</p>}
    <button class="text-button" onClick={() => model.roomCommand(Cmd.C2S_FRIEND_LIST, {})}>刷新好友</button>
  </>;
}

function Chat({ model, report }: { model: TableState; report: (uid: bigint) => void }) {
  const [local, setLocal] = useState(!!model.room);
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const roomOnly = !!model.room && local;
  const messages = model.messages.filter(m => m.roomId === (roomOnly ? model.room?.roomId : ""));
  const bytes = new TextEncoder().encode(text.trim()).length;
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [model.messages, roomOnly]);
  return <>
    <div class="actions">
      <button aria-pressed={!roomOnly} onClick={() => setLocal(false)}>大厅频道</button>
      {model.room && <button aria-pressed={roomOnly} onClick={() => setLocal(true)}>房间频道</button>}
    </div>
    <div ref={list} class="chat-log" role="log">{messages.length === 0 && <p>暂无消息</p>}
      {messages.map((m, i) => <p key={i}><b>{m.name || "UID " + m.uid} </b>{m.text}
        {m.uid !== model.user?.uid && <button class="text-button" onClick={() => report(m.uid)}>举报</button>}</p>)}
    </div>
    {model.chatLocked ? <p>计分赛行牌期间禁止发送消息。</p> : <form class="inline-form" onSubmit={e => {
      e.preventDefault(); if (model.sendChat(text, roomOnly)) setText("");
    }}>
      <input aria-label="聊天内容" placeholder={roomOnly ? "发至本房间" : "发至全服大厅"} maxLength={64}
        value={text} onInput={e => setText(e.currentTarget.value)} />
      <small class={bytes > 64 ? "over-limit" : ""}>{bytes}/64 字节</small>
      <button class="primary" disabled={!bytes || bytes > 64}>发送</button>
    </form>}
  </>;
}

function Rankings({ model, token }: Props) {
  const [rows, setRows] = useState<RankRow[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    loadRankings(token, controller.signal).then(data => { if (!controller.signal.aborted) setRows(data); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [token]);
  const own = rows?.find(r => BigInt(r.uid) === model.user?.uid);
  const level = (n: number) => ["", "初段", "二段", "三段", "四段", "五段", "六段"][n];
  return <>
    <small>四真人匹配打完 16 局后，按名次记 4、2、1、0 标准分，并列均分。展示前 100 名及本人。</small>
    {error ? <p role="alert">{error}</p> : !rows ? <p>读取中…</p> : <>
      <b>我的段位 · {level(own?.level ?? 1)} · {standardPoints(own?.standard_twelfths ?? 0)} 分 · {own ? "第 " + own.rank + " 名" : "暂未上榜"}</b>
      <table class="rank-list"><thead><tr><th>排名</th><th>牌友</th><th>段位</th><th>场数</th><th>标准分</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.uid} class={r === own ? "own-rank" : ""}>
          <td>{r.rank}</td><td>{r.name}</td><td>{level(r.level)}</td><td>{r.games}</td><td>{standardPoints(r.standard_twelfths)}</td>
        </tr>)}</tbody></table>
      {!rows.length && <p>暂无完成计分赛的玩家。</p>}
    </>}
  </>;
}

function ReportForm({ model, token, initial }: Props & { initial: string }) {
  const [id, setId] = useState(initial);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const uid = parseUid(id);
  const players = model.room?.seats.filter(p => p.uid > 0n && p.uid !== model.user?.uid) ?? [];
  const result = model.settlement;
  const matchId = result?.competition?.players.includes(uid ?? 0n) ? result.matchId : undefined;
  return <form onSubmit={async e => {
    e.preventDefault();
    if (!uid || uid === model.user?.uid || busy) return;
    const controller = new AbortController();
    request.current = controller; setBusy(true);
    try {
      await reportPlayer(token, controller.signal, uid, reason, matchId);
      if (!controller.signal.aborted) { setStatus("举报已提交，等待管理员复核"); setReason(""); }
    } catch (err) { if (!controller.signal.aborted) setStatus(err instanceof Error ? err.message : "举报失败"); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }}>
    {players.length > 0 && <div class="actions">{players.map(p =>
      <button type="button" key={String(p.uid)} onClick={() => setId(String(p.uid))}>{p.name}</button>)}</div>}
    <label>玩家 UID<input inputMode="numeric" maxLength={19} required value={id} onInput={e => setId(e.currentTarget.value)} /></label>
    <label>举报理由<input required maxLength={200} value={reason} placeholder="请描述发生的情况" onInput={e => setReason(e.currentTarget.value)} /></label>
    <button class="primary" disabled={busy || !uid || uid === model.user?.uid || !reason.trim()}>提交举报</button>
    {status && <p role="status">{status}</p>}
  </form>;
}

export function Community({ model, token }: Props) {
  const [page, setPage] = useState<Page>();
  const [target, setTarget] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  // roomCommand 会同步刷新根视图，不能在渲染副作用中再次触发它。
  function show(next: Page) {
    if (next === "好友") model.roomCommand(Cmd.C2S_FRIEND_LIST, {});
    setTarget("");
    setPage(next);
  }
  useEffect(() => {
    if (!page) return;
    const previous = document.activeElement;
    panel.current?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setPage(undefined); };
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("keydown", escape); if (previous instanceof HTMLElement) previous.focus(); };
  }, [page]);
  useEffect(() => { if (model.isPlaying) setPage(undefined); }, [model.isPlaying]);
  return <>
    <button class="text-button" onClick={() => show("好友")}>牌友{model.friends?.pending.length ? " (" + model.friends.pending.length + ")" : ""}</button>
    <button class="text-button" onClick={() => setPage("聊天")}>聊天</button>
    {!model.isPlaying && <button class="text-button" onClick={() => setPage("排行榜")}>排行榜</button>}
    {page && <div class="community-backdrop" onClick={e => { if (e.target === e.currentTarget) setPage(undefined); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="牌友中心" class="panel community">
        <div class="section-title"><h2>牌友中心</h2><button onClick={() => setPage(undefined)}>关闭</button></div>
        <small>我的 UID {String(model.user?.uid)}</small>
        <nav>{pages.map(p => <button key={p} aria-pressed={p === page} onClick={() => show(p)}>{p}</button>)}</nav>
        {model.notice && <p role="status">{model.notice}</p>}
        {page === "好友" ? <Friends model={model} /> : page === "聊天" ?
          <Chat model={model} report={uid => { setTarget(String(uid)); setPage("举报"); }} /> :
          page === "排行榜" ? <Rankings model={model} token={token} /> : <ReportForm model={model} token={token} initial={target} />}
      </div>
    </div>}
  </>;
}
