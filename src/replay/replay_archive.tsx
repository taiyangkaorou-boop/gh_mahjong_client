import { useLayoutEffect, useMemo, useReducer, useState } from "preact/hooks";
import { Board, Settlement } from "../table/table_view";
import { describeEvent, HU_KINDS, WINDS } from "../table/table_labels";
import { loadHistory, loadReplay } from "./match_history";
import type { MatchRef, MatchSummary } from "./match_history";
import { buildTimeline } from "./replay_timeline";
import type { ReplayStep } from "./replay_timeline";
import { ArchiveSearch, ArchiveActions } from "./archive_tools";
import { competitionTotalHands, loadSeriesHistory, matchModeLabel, standardPoints } from "../network/player_services";
import { PlaybackClock } from "./playback_clock";

// 不同座位的摸牌、暗杠牌值有意不同，核对同一动作、座位和序号后才允许合并。
function sameFrame(a: ReplayStep, b: ReplayStep) {
  if (a.atMs !== b.atMs || a.body.$typeName !== b.body.$typeName) return false;
  if (a.body.$typeName === "gbmj.S2CGameEvent" && b.body.$typeName === "gbmj.S2CGameEvent")
    return a.body.type === b.body.type && a.body.seat === b.body.seat &&
      a.body.turnId === b.body.turnId && a.body.wallLeft === b.body.wallLeft;
  if (a.body.$typeName === "gbmj.S2CDeal" && b.body.$typeName === "gbmj.S2CDeal")
    return a.body.turnId === b.body.turnId && a.body.wind === b.body.wind && a.body.banker === b.body.banker;
  return a.body.$typeName === "gbmj.S2CSettle" && b.body.$typeName === "gbmj.S2CSettle" &&
    a.body.matchId === b.body.matchId;
}

function Player({ initial, match, token }: { initial: ReplayStep[]; match: MatchRef; token: string }) {
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  // All four archives use the same frame order, including frames with equal timestamps.
  const clock = useMemo(() => new PlaybackClock(initial, () => refresh(0)), [initial]);
  useLayoutEffect(() => () => clock.stop(), [clock]);
  const own = initial[0].position.seat;
  const [seat, select] = useState(own);
  const [views, setViews] = useState(() => new Map([[own, initial]]));
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [all, setAll] = useState(false);
  const ready = views.has(seat) && (!all || views.size === 4);
  const steps = ready ? views.get(seat) : undefined;
  useLayoutEffect(() => {
    if (ready) return;
    const controller = new AbortController();
    const missing = (all ? [0, 1, 2, 3] : [seat]).filter(s => !views.has(s));
    async function loadSeats() {
      try {
        const collected = await Promise.all(missing.map(async s => {
          const frames = await loadReplay(match.match_id, token, controller.signal, s, match.code);
          const next = buildTimeline(frames, { ...match, seat: s });
          if (next.length !== initial.length || next.some((frame, i) => !sameFrame(frame, initial[i])))
            throw new Error("座位回放进度不一致");
          return [s, next] as const;
        }));
        if (!controller.signal.aborted) setViews(previous => new Map([...previous, ...collected]));
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "视角加载失败");
      }
    }
    void loadSeats();
    return () => controller.abort();
  }, [ready, all, views, match, token, seat, initial, attempt]);
  const index = clock.index, step = steps?.[index];
  const prevStep = index > 0 ? steps?.[index - 1] : undefined;
  const winTile = step?.body.$typeName === "gbmj.S2CSettle"
    ? (step.body.huKind === 2 || step.body.huKind === 3
      ? (prevStep?.position.offeredTile ?? 0)
      : step.body.huKind === 1
        ? (views.get(step.body.winner)?.[index - 1]?.position.drawnTile ??
          (step.body.winner === seat ? prevStep?.position.drawnTile : 0) ?? 0)
        : 0)
    : 0;
  const revealed = all && ready ? [0, 1, 2, 3].map(s => views.get(s)![index].position) : undefined;
  const event = all && step?.body.$typeName === "gbmj.S2CGameEvent" ?
    views.get(step.body.seat)?.[index].body : step?.body;
  const label = event?.$typeName === "gbmj.S2CDeal" ? "发牌" : event && describeEvent(event);
  return <>
    <ArchiveActions match={match} token={token} />
    <div class="panel playback">
      <button class="reveal-toggle" aria-pressed={all} onClick={() => {
        if (!all) clock.pause();
        setAll(!all); setError("");
      }}>{all ? "单家视角" : "全明牌复盘"}</button>
      <label>回放视角 <select aria-label="回放视角" value={seat} onChange={e => {
        const next = Number(e.currentTarget.value);
        if (!views.has(next)) clock.pause();
        setError(""); select(next);
      }}>{WINDS.map((wind, i) => <option key={i} value={i}>{wind}家{!match.shared && i === own && "（本人）"}</option>)}</select></label>
      {steps && step && <>
        <div class="section-title"><strong>{label}</strong><span>第 {index + 1} / {steps.length} 帧 · {(step.atMs / 1000).toFixed(1)} 秒</span></div>
        <input type="range" aria-label="回放进度" min={0} max={steps.length - 1} value={index}
          onInput={e => clock.seek(e.currentTarget.valueAsNumber)}/>
        <div class="actions"><button disabled={index === 0} onClick={() => clock.seek(index - 1)}>上一帧</button>
          <button class="primary" onClick={() => clock.isPlaying ? clock.pause() : clock.play()}>
            {clock.isPlaying ? "暂停" : index === steps.length - 1 ? "重新播放" : "播放"}</button>
          <button disabled={index === steps.length - 1} onClick={() => clock.seek(index + 1)}>下一帧</button>
          <select aria-label="播放速度" value={clock.speed} onChange={e => clock.setSpeed(Number(e.currentTarget.value))}>
            {[0.5, 1, 2, 4].map(rate => <option key={rate} value={rate}>{rate} 倍速</option>)}</select>
          <button class="text-button" disabled={index === steps.length - 1} onClick={() => clock.seek(steps.length - 1)}>跳至结算</button></div>
      </>}
      {!steps && (error ? <div><p role="alert">{error}</p><button onClick={() => { setError(""); retry(n => n + 1); }}>重试</button></div> :
        <p role="status">正在读取{all ? "四" : WINDS[seat]}家回放…</p>)}
    </div>
    {step && <Board snap={step.position} roomId={match.room_id} viewerSeat={match.shared ? -1 : own} revealed={revealed} rackStatus={all ? "四家全明牌" : WINDS[seat] + "家回放视角"} />}
    {step?.body.$typeName === "gbmj.S2CSettle" && <Settlement result={step.body} seats={step.position.seats} winningTile={winTile}/>}
  </>;
}

type Loaded = { kind: "history"; rows: MatchSummary[] } | { kind: "replay"; steps: ReplayStep[] } |
  { kind: "error"; message: string };

function ArchiveContent({ token, match, open, favorites }: { token: string; favorites: boolean; match?: MatchRef; open: (m: MatchRef) => void }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        let result: Loaded;
        if (match) {
          result = {
            kind: "replay",
            steps: buildTimeline(await loadReplay(match.match_id, token, controller.signal, undefined, match.code), match),
          };
        } else {
          const [rows, seriesList] = await Promise.all([
            loadHistory(token, controller.signal, favorites),
            favorites ? Promise.resolve([]) : loadSeriesHistory(token, controller.signal).catch(() => []),
          ]);
          const totalBySeries = new Map(seriesList.map(s => [s.series_id, s.total_hands]));
          result = {
            kind: "history",
            rows: rows.map(r => r.total_hands || !r.competition_id ? r : {
              ...r,
              total_hands: totalBySeries.get(r.competition_id),
            }),
          };
        }
        if (!controller.signal.aborted) setLoaded(result);
      } catch (err) {
        if (!controller.signal.aborted) setLoaded({ kind: "error", message: err instanceof Error ? err.message : "加载失败" });
      }
    }
    void load();
    return () => controller.abort();
  }, [match, token, attempt, favorites]);
  if (!loaded) return <p class="panel" role="status">正在读取{match ? "回放" : "战绩"}…</p>;
  if (loaded.kind === "error") return <div class="panel"><p role="alert">{loaded.message}</p>
    <button onClick={() => { setLoaded(undefined); retry(n => n + 1); }}>重试</button></div>;
  if (loaded.kind === "replay") return <Player initial={loaded.steps} match={match!} token={token}/>;
  return <div class="panel history">{loaded.rows.length ? loaded.rows.map(row =>
    <div class="history-row" key={row.match_id}><div><strong>房间 {row.room_id}</strong>
      <small>{row.shared ? "分享牌谱" : WINDS[row.seat] + "家"}{row.mode ? " · " + matchModeLabel(row.mode) : ""} · {HU_KINDS[row.hu_kind] ?? "结算"} · {row.fan} 番{row.favorite && " · 已收藏"}{row.dissolved && " · 已解散"}</small>
      {row.hand && <small>{row.ranked ? "计分赛" : "好友赛"} · 第 {row.hand} / {competitionTotalHands(row)} 局
        {!row.shared && <> · 累计 {row.total} 分 · 第 {row.placement} 名</>}
        {row.standard_twelfths != null && " · " + standardPoints(row.standard_twelfths) + " 标准分"}</small>}</div>
      {!row.shared && <b>{row.score > 0 ? "+" : ""}{row.score} 分</b>}<button onClick={() => open(row)}>查看回放</button></div>) :
    <p>{favorites ? "暂无收藏牌谱" : "暂无已结算对局"}</p>}</div>;
}

export function ReplayArchive({ token, initial, close, back }: { token: string; initial?: MatchRef;
  close: () => void; back: string }) {
  const [match, select] = useState<MatchRef | undefined>(initial);
  const [favorites, toggle] = useState(false);
  const fromHistory = match && !initial;
  return <section><div class="section-title"><h1>{match ? "对局回放" : "历史战绩"}</h1>
    <button class="text-button" onClick={() => fromHistory ? select(undefined) : close()}>
      {fromHistory ? "返回战绩" : back}</button></div>
    {!match && <ArchiveSearch token={token} favorites={favorites} toggle={toggle} open={select} />}
    <ArchiveContent favorites={favorites} key={JSON.stringify([token, match?.match_id, favorites])} token={token} match={match} open={select} />
  </section>;
}
