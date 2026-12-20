import { useEffect, useMemo, useState } from "preact/hooks";
import { DissolveStatus, WatchMode } from "../network/generated/gbmj_pb";
import type { GameSeatView, S2CSettle } from "../network/generated/gbmj_pb";
import { competitionTotalHands, matchModeLabel, standardPoints } from "../network/player_services";
import type { TableState } from "../state/table_state";
import { ACTIONS, HU_KINDS, tileName, WINDS } from "./table_labels";
import type { BoardPosition } from "./board_position";
import type { ActiveCue } from "../animation/animation_queue";
import { Board } from "./majiang_board";
import type { BoardCountdown } from "./majiang_board";
import { Tile } from "./mahjong_tile";
import { Meld } from "./majiang_meld";
import { analyzeTable } from "./hand_advisor";
import { choosePracticeAction } from "./practice_action";
export { Board, EventCue, summarizeWaits } from "./majiang_board";
export { Tile } from "./mahjong_tile";
export { tileName, WINDS } from "./table_labels";
const FANS = ("未知 大四喜 大三元 绿一色 九莲宝灯 四杠 连七对 十三幺 清幺九 小四喜 小三元 字一色 四暗刻 一色双龙会 " +
  "一色四同顺 一色四节高 一色四步高 三杠 混幺九 七对 七星不靠 全双刻 清一色 一色三同顺 一色三节高 全大 全中 全小 " +
  "清龙 三色双龙会 一色三步高 全带五 三同刻 三暗刻 全不靠 组合龙 大于五 小于五 三风刻 花龙 推不倒 三色三同顺 三色三节高 " +
  "无番和 妙手回春 海底捞月 杠上开花 抢杠和 碰碰和 混一色 三色三步高 五门齐 全求人 双暗杠 双箭刻 全带幺 不求人 双明杠 和绝张 " +
  "箭刻 圈风刻 门风刻 门前清 平和 四归一 双同刻 双暗刻 暗杠 断幺 一般高 喜相逢 连六 老少副 幺九刻 明杠 缺一门 无字 边张 坎张 单钓将 自摸 花牌 明暗杠").split(" ");

export function DissolvePanel({ model }: { model: TableState }) {
  const vote = model.dissolve;
  const pending = vote?.status === DissolveStatus.PENDING;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!pending || !model.dissolveDeadline) return;
    const id = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(id);
  }, [pending, model.dissolveDeadline]);
  if (!pending && !model.canDissolve) return null;
  const seconds = Math.max(0, Math.ceil((model.dissolveDeadline - performance.now()) / 1000));
  return <div class="dissolve-bar" role="status">
    {pending && vote ? <>
      <span>协商解散投票中 · 已同意 {vote.agreed.length}/{vote.eligible.length} · 剩余 {seconds} 秒</span>
      {model.canVoteDissolve ? <div class="actions">
        <button class="primary" onClick={() => model.respondDissolve(true)}>同意解散</button>
        <button onClick={() => model.respondDissolve(false)}>拒绝解散</button>
      </div> : <small>{vote.agreed.includes(model.user?.uid ?? 0n) ? "已同意，等待其他玩家" : "等待在座真人投票"}</small>}
    </> : <button class="text-button" onClick={() => model.requestDissolve()}>申请解散</button>}
  </div>;
}

export function WatchView({ model }: { model: TableState }) {
  const frame = model.watchFrame;
  const state = model.watchState;
  if (!state) return <div class="panel" role="status">正在等待观战画面…</div>;
  const board = frame?.board;
  const series = frame?.competition;
  const names = frame?.players.map((uid, i) => model.room?.seats[i]?.name || (uid < 0n ? `电脑${i + 1}` : uid > 0n ? `UID ${uid}` : WINDS[i] + "家")) ?? [];
  const position: BoardPosition | undefined = board && board.seats.length === 4 ? {
    seat: 0,
    seats: board.seats,
    hand: new Uint8Array(),
    current: board.current,
    turnId: board.turnId,
    banker: board.banker,
    wind: board.wind,
    drawnTile: 0,
    offeredTile: board.offeredTile,
    phase: board.phase,
    wallLeft: board.wallLeft,
  } : undefined;
  const lastEvent = frame?.events.at(-1);
  const eventLabel = lastEvent ? `${WINDS[lastEvent.seat] ?? ""}家${ACTIONS[lastEvent.type] ?? "动作"}${lastEvent.tile ? " · " + tileName(lastEvent.tile) : ""}` : "等待最新动作";
  const delaySec = Math.round(state.delayMs / 1000);
  const ranked = !!series?.ranked;
  const roomId = frame?.roomId || state.roomId;
  return <section class="watch-view" aria-label="观战视图">
    <div class="section-title">
      <h2>观战房间 {roomId} · {state.mode === WatchMode.DELAYED ? `延迟 ${delaySec || 15} 秒` : "实时"}</h2>
      <div class="actions">
        {frame && !ranked && <button onClick={() => model.watchRoom(
          state.mode === WatchMode.LIVE ? WatchMode.DELAYED : WatchMode.LIVE,
        )}>{state.mode === WatchMode.LIVE ? "切换延迟" : "切换实时"}</button>}
        <button class="text-button" onClick={() => model.stopWatching()}>退出观战</button>
      </div>
    </div>
    {series && <div class="competition-strip"><b>{series.ranked ? "计分赛" : "好友赛"} · 第 {series.hand} / {competitionTotalHands(series)} 局</b>
      {series.totals.map((score, i) => <span key={i}>{WINDS[i]} · {names[i]} <b>{score}</b></span>)}</div>}
    {position ? <Board snap={position} roomId={roomId} names={names} viewerSeat={-1}
      rackStatus={`${frame?.mode ? matchModeLabel(frame.mode) + " · " : ""}${eventLabel}`} /> :
      <div class="panel" role="status">{state.mode === WatchMode.DELAYED ? `正在等待观战画面…（延迟模式约需等待 ${delaySec || 15} 秒）` : "等待公开牌面数据…"}</div>}
    {frame?.result && <div class="panel settlement">
      <div class="section-title"><h2>本局公开结算</h2>
        <span>{HU_KINDS[frame.result.huKind] ?? "已结束"} · {frame.result.fan} 番</span></div>
      {frame.result.scores.map((score, i) => <div class="score" key={i}>
        <strong>{WINDS[i]}家</strong><span>{names[i]}</span>
        <b class={score > 0 ? "gain" : score < 0 ? "loss" : undefined}>{score > 0 ? "+" : ""}{score}</b></div>)}
    </div>}
  </section>;
}

export function computeCountdown(deadline: number, reserveMs: number, now: number): BoardCountdown | undefined {
  if (!Number.isFinite(deadline)) return undefined;
  const totalLeftMs = Math.max(0, deadline - now);
  if (totalLeftMs <= 0) return undefined;
  const bankMs = Math.max(0, reserveMs);
  const turnLeftMs = Math.max(0, totalLeftMs - bankMs);
  const extraLeftMs = Math.min(totalLeftMs, bankMs);
  return {
    turn: Math.ceil(turnLeftMs / 1000),
    extra: Math.ceil(extraLeftMs / 1000),
    total: Math.ceil(totalLeftMs / 1000),
    inExtra: turnLeftMs <= 0 && extraLeftMs > 0,
    urgent: totalLeftMs <= 5000,
  };
}

export function TableView({ model, cue, motion }: { model: TableState; cue?: ActiveCue; motion?: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(id);
  }, []);
  const snap = model.snapshot;
  const auto = model.isAutoPlaying;
  const assistEnabled = !snap?.competition?.ranked;
  const advice = useMemo(() => (snap && assistEnabled ? analyzeTable(snap) : undefined), [snap, assistEnabled]);
  useEffect(() => {
    if (!auto || !snap?.awaitingAction) return;
    const timer = setTimeout(() => {
      if (!model.isAutoPlaying || model.snapshot !== snap) return;
      const action = choosePracticeAction(model.legalActions, snap.drawnTile);
      if (action) model.submit(action);
    }, 450);
    return () => clearTimeout(timer);
  }, [model, snap, auto]);
  if (!snap) return <div class="panel" role="status">正在同步牌桌…</div>;
  const now = performance.now();
  const paused = !!(snap.recoveryMs || model.room?.recoveryMs);
  const reserveMs = snap.extraLeftMs[snap.seat] ?? 0;
  const countdown = snap.awaitingAction && !paused ? computeCountdown(model.deadline, reserveMs, now) : undefined;
  const rackStatus = paused
    ? "对局暂停 · 等待重连"
    : countdown
      ? (countdown.inExtra
        ? `本次 0s · 消耗局内 ${countdown.extra}s`
        : `本次 ${countdown.turn}s · 局内 ${countdown.extra}s`)
      : snap.extraLeftMs.length > snap.seat
        ? `等待牌桌更新 · 局内余 ${Math.ceil(reserveMs / 1000)}s`
        : "等待牌桌更新";
  const recovery = Math.max(0, Math.ceil((model.recoveryDeadline - now) / 1000));
  const series = snap.competition;
  return <>{model.recoveryDeadline > 0 && <div class="notice" role="status">牌局已恢复，等待其他玩家重连 · {recovery} 秒后继续</div>}
    {series && <div class="competition-strip"><b>{series.ranked ? "计分赛" : "好友赛"} · 第 {series.hand} / {competitionTotalHands(series)} 局</b>
      {series.totals.map((score, i) => <span key={i}>{WINDS[i]} · {model.room?.seats[i]?.name} <b>{score}</b></span>)}</div>}
    <DissolvePanel model={model} />
    {model.room?.practiceTest && <div class="section-title"><span>{auto ? "测试 AI 正在代打" : "正在手动操作"}</span>
    <button class="text-button" onClick={() => model.togglePracticeControl()}>{auto ? "手动接管" : "恢复自动"}</button></div>}
    <Board snap={snap} roomId={model.room?.roomId} names={model.room?.seats.map(s => s.name)}
      countdown={countdown}
      advice={advice}
      waits={assistEnabled ? snap.waits : undefined}
      rackStatus={rackStatus}
      controls={auto ? undefined : { actions: model.legalActions, submit: a => model.submit(a) }} cue={cue} motion={motion} /></>;
}

function WinShowcase({ result, names, winnerHand, winnerSeat, winningTile = 0, motion }: {
  result: S2CSettle; names?: string[]; winnerHand: number[];
  winnerSeat?: GameSeatView; winningTile?: number; motion?: boolean;
}) {
  const [instant, setInstant] = useState(motion === false);
  const [playKey, setPlayKey] = useState(0);
  const standing = winnerHand.slice();
  let winTile = 0;
  if (winningTile > 0) {
    if (result.huKind === 1) {
      const idx = standing.lastIndexOf(winningTile);
      if (idx >= 0) {
        standing.splice(idx, 1);
        winTile = winningTile;
      }
    } else if (result.huKind === 2 || result.huKind === 3) {
      winTile = winningTile;
    }
  }
  const seal = result.huKind === 1 ? "自摸" : result.huKind === 3 ? "抢杠和" : "荣和";
  const winTag = result.huKind === 1 ? "自摸" : result.huKind === 3 ? "抢杠" : "荣和";
  const winnerName = names?.[result.winner];
  const melds = winnerSeat?.melds ?? [];
  const flowers = winnerSeat?.flowers ? Array.from(winnerSeat.flowers) : [];
  const winnerScore = result.scores[result.winner] ?? 0;
  const fanBaseMs = Math.min(standing.length + 2, 16) * 45 + 180;
  const totalDelayMs = fanBaseMs + result.fans.length * 280 + 160;
  const showInstant = instant || motion === false;
  let seq = 0;
  return <div key={playKey} class={`win-showcase felt${showInstant ? " settled-instant" : ""}`} aria-label="和牌展示">
    <div class="win-header">
      <div class="win-title">
        <span class="win-seal">{seal}</span>
        <div>
          <strong>{WINDS[result.winner]}家{winnerName ? " · " + winnerName : ""}和牌</strong>
          {result.huKind > 1 && <small>{WINDS[result.discarder]}家供牌</small>}
        </div>
      </div>
      <div class="win-actions">
        {!showInstant && <button type="button" class="text-button win-ctrl" onClick={() => setInstant(true)}>跳过动画</button>}
        <button type="button" class="text-button win-ctrl" onClick={() => { setInstant(false); setPlayKey(k => k + 1); }}>重播展示</button>
      </div>
    </div>
    <div class="win-hand-stage" aria-label="和牌牌型">
      <div class="win-standing">
        {standing.map((t, i) => <span class="reveal-tile" key={i} style={`--tile-i:${seq++}`}><Tile value={t}/></span>)}
      </div>
      {winTile > 0 && <span class="reveal-tile win-tile" style={`--tile-i:${seq++}`} data-win-tag={winTag}><Tile value={winTile}/></span>}
      {melds.length > 0 && <div class="win-melds">
        {melds.map((m, i) => <span class="reveal-tile" key={i} style={`--tile-i:${seq++}`}><Meld meld={m}/></span>)}
      </div>}
      {flowers.length > 0 && <div class="win-flowers">
        {flowers.map((f, i) => <span class="reveal-tile" key={i} style={`--tile-i:${seq++}`}><Tile value={f}/></span>)}
      </div>}
    </div>
    {result.fans.length > 0 && <div class="win-fans" aria-label="番种明细">
      {result.fans.map((f, idx) => <div class="fan-plaque" key={`${f.id}-${idx}`}
        style={`--fan-delay:${fanBaseMs + idx * 280}ms`}>
        <span>{FANS[f.id] ?? "番种 " + f.id}</span> <b>{f.score} 番</b>
      </div>)}
    </div>}
    <div class="win-total" style={`--total-delay:${totalDelayMs}ms`}>
      <strong>总计 {result.fan} 番</strong>
      <b class={winnerScore > 0 ? "gain" : winnerScore < 0 ? "loss" : undefined}>{winnerScore > 0 ? "+" : ""}{winnerScore} 分</b>
    </div>
  </div>;
}

export function Settlement({ result, names, seats, winningTile, motion }: {
  result: S2CSettle; names?: string[]; seats?: readonly GameSeatView[];
  winningTile?: number; motion?: boolean;
}) {
  const [showAllHands, setShowAllHands] = useState(false);
  const series = result.competition;
  const hands: number[][] = [[]];
  for (const tile of result.hands) {
    if (tile === 255) hands.push([]);
    else hands[hands.length - 1].push(tile);
  }
  const hasWinner = result.huKind >= 1 && result.huKind <= 3;
  const hasAnyHand = hands.some(h => h.length > 0) || !!seats?.some(s => s.melds.length > 0);
  return <section class="panel settlement"><div class="section-title"><h2>本局结算</h2>
    <span>{result.mode ? matchModeLabel(result.mode) + " · " : ""}{HU_KINDS[result.huKind] ?? "已结束"} · {result.fan} 番</span></div>
    {hasWinner && <WinShowcase result={result} names={names} winnerHand={hands[result.winner] ?? []}
      winnerSeat={seats?.[result.winner]} winningTile={winningTile} motion={motion} />}
    <div class="settle-scores">
      {result.scores.map((score, i) => <div class="score" key={i}>
        <strong data-role={hasWinner && i === result.winner ? "winner" : hasWinner && result.huKind > 1 && i === result.discarder ? "discarder" : undefined}>{WINDS[i]}家</strong>
        <span class="settle-hand"><span class="sr-only">{hands[i]?.map(tileName).join(" ")}</span></span>
        <b class={score > 0 ? "gain" : score < 0 ? "loss" : undefined}>{score > 0 ? "+" : ""}{score}</b></div>)}
    </div>
    {hasAnyHand && <button type="button" class="text-button settle-hands-toggle" onClick={() => setShowAllHands(v => !v)}>
      {showAllHands ? "收起四家底牌" : "展开四家底牌"}
    </button>}
    {showAllHands && <div class="settle-all-hands">
      {result.scores.map((_, i) => <div class="settle-hand-row" key={i}>
        <strong>{WINDS[i]}家</strong>
        <span class="settle-tiles" aria-label={`${WINDS[i]}家底牌`}>
          {hands[i]?.map((t, idx) => <Tile key={idx} value={t}/>)}
          {seats?.[i]?.melds.map((m, idx) => <Meld key={`m${idx}`} meld={m}/>)}
        </span>
      </div>)}
    </div>}
    {series && <div class="standings"><h2>{series.complete ? "最终排名" : "累计排名"} · 第 {series.hand} / {competitionTotalHands(series)} 局</h2>
      {series.players.map((uid, i) => ({ uid, i })).sort((a, b) => series.ranks[a.i] - series.ranks[b.i]).map(({ uid, i }) =>
        <div class="score" key={String(uid)}><strong>第 {series.ranks[i]} 名</strong>
          <span>{names?.[i] || "UID " + uid} · {WINDS[i]}家</span><b>{series.totals[i]} 分</b>
          {series.complete && <small>{standardPoints(series.standardTwelfths[i])} 标准分</small>}</div>)}
      {series.complete && <small>{series.ranked ? (competitionTotalHands(series) === 16 ? "本场成绩已计入排位积分与段位榜" : "本场成绩已计入排位积分（4/8 局不计入 16 局段位榜）") : "好友赛不计入段位"}</small>}
    </div>}
  </section>;
}
