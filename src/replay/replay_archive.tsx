import { useLayoutEffect, useMemo, useReducer, useState } from "preact/hooks";
import { Board, Settlement } from "../table/table_view";
import { describeEvent, HU_KINDS, WINDS } from "../table/table_labels";
import { loadHistory, loadReplay } from "./match_history";
import type { MatchRef, MatchSummary } from "./match_history";
import { buildTimeline } from "./replay_timeline";
import type { ReplayStep } from "./replay_timeline";
import { PlaybackClock } from "./playback_clock";

function Player({ steps, room }: { steps: ReplayStep[]; room: string }) {
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const clock = useMemo(() => new PlaybackClock(steps, () => refresh(0)), [steps]);
  useLayoutEffect(() => () => clock.stop(), [clock]);
  const index = clock.index, step = steps[index];
  const label = step.body.$typeName === "gbmj.S2CDeal" ? "发牌" : describeEvent(step.body);
  return <>
    <div class="panel playback">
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
    </div>
    <Board snap={step.position} roomId={room} rackStatus={WINDS[step.position.seat] + "家回放视角"}/>
    {step.body.$typeName === "gbmj.S2CSettle" && <Settlement result={step.body}/>}
  </>;
}

type Loaded = { kind: "history"; rows: MatchSummary[] } | { kind: "replay"; steps: ReplayStep[] } |
  { kind: "error"; message: string };

function ArchiveContent({ token, match, open }: { token: string; match?: MatchRef; open: (m: MatchRef) => void }) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [attempt, retry] = useState(0);
  useLayoutEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result: Loaded = match ? { kind: "replay",
          steps: buildTimeline(await loadReplay(match.match_id, token, controller.signal), match) } :
          { kind: "history", rows: await loadHistory(token, controller.signal) };
        if (!controller.signal.aborted) setLoaded(result);
      } catch (err) {
        if (!controller.signal.aborted) setLoaded({ kind: "error", message: err instanceof Error ? err.message : "加载失败" });
      }
    }
    void load();
    return () => controller.abort();
  }, [match, token, attempt]);
  if (!loaded) return <p class="panel" role="status">正在读取{match ? "回放" : "战绩"}…</p>;
  if (loaded.kind === "error") return <div class="panel"><p role="alert">{loaded.message}</p>
    <button onClick={() => { setLoaded(undefined); retry(n => n + 1); }}>重试</button></div>;
  if (loaded.kind === "replay") return <Player steps={loaded.steps} room={match!.room_id}/>;
  return <div class="panel history">{loaded.rows.length ? loaded.rows.map(row =>
    <div class="history-row" key={row.match_id}><div><strong>房间 {row.room_id}</strong>
      <small>{WINDS[row.seat]}家 · {HU_KINDS[row.hu_kind] ?? "结算"} · {row.fan} 番</small></div>
      <b>{row.score > 0 ? "+" : ""}{row.score} 分</b><button onClick={() => open(row)}>查看回放</button></div>) :
    <p>暂无已结算对局</p>}</div>;
}

export function ReplayArchive({ token, initial, close, back }: { token: string; initial?: MatchRef;
  close: () => void; back: string }) {
  const [match, select] = useState<MatchRef | undefined>(initial);
  const fromHistory = match && !initial;
  return <section><div class="section-title"><h1>{match ? "对局回放" : "历史战绩"}</h1>
    <button class="text-button" onClick={() => fromHistory ? select(undefined) : close()}>
      {fromHistory ? "返回战绩" : back}</button></div>
    <ArchiveContent key={match?.match_id ?? "history"} token={token} match={match} open={select}/>
  </section>;
}
