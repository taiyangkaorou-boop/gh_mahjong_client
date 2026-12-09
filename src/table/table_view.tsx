import { useEffect, useState } from "preact/hooks";
import type { S2CSettle } from "../network/generated/gbmj_pb";
import type { TableState } from "../state/table_state";
import { HU_KINDS, tileName, WINDS } from "./table_labels";
import type { ActiveCue } from "../animation/animation_queue";
import { Board } from "./majiang_board";
import { choosePracticeAction } from "./practice_action";
export { Board, EventCue } from "./majiang_board";
export { Tile } from "./mahjong_tile";
export { tileName, WINDS } from "./table_labels";
const FANS = ("未知 大四喜 大三元 绿一色 九莲宝灯 四杠 连七对 十三幺 清幺九 小四喜 小三元 字一色 四暗刻 一色双龙会 " +
  "一色四同顺 一色四节高 一色四步高 三杠 混幺九 七对 七星不靠 全双刻 清一色 一色三同顺 一色三节高 全大 全中 全小 " +
  "清龙 三色双龙会 一色三步高 全带五 三同刻 三暗刻 全不靠 组合龙 大于五 小于五 三风刻 花龙 推不倒 三色三同顺 三色三节高 " +
  "无番和 妙手回春 海底捞月 杠上开花 抢杠和 碰碰和 混一色 三色三步高 五门齐 全求人 双暗杠 双箭刻 全带幺 不求人 双明杠 和绝张 " +
  "箭刻 圈风刻 门风刻 门前清 平和 四归一 双同刻 双暗刻 暗杠 断幺 一般高 喜相逢 连六 老少副 幺九刻 明杠 缺一门 无字 边张 坎张 单钓将 自摸 花牌 明暗杠").split(" ");

export function TableView({ model, cue, motion }: { model: TableState; cue?: ActiveCue; motion?: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick(n => n + 1), 250);
    return () => clearInterval(id);
  }, []);
  const snap = model.snapshot;
  const auto = model.isAutoPlaying;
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
  const seconds = Math.max(0, Math.ceil((model.deadline - performance.now()) / 1000));
  return <>{model.room?.practiceTest && <div class="section-title"><span>{auto ? "测试 AI 正在代打" : "正在手动操作"}</span>
    <button class="text-button" onClick={() => model.togglePracticeControl()}>{auto ? "手动接管" : "恢复自动"}</button></div>}
    <Board snap={snap} roomId={model.room?.roomId} names={model.room?.seats.map(s => s.name)}
    rackStatus={snap.awaitingAction && seconds > 0 ? `操作剩余 ${seconds} 秒` : "等待牌桌更新"}
    controls={auto ? undefined : { actions: model.legalActions, submit: a => model.submit(a) }} cue={cue} motion={motion}/></>;
}

export function Settlement({ result }: { result: S2CSettle }) {
  const hands: number[][] = [[]];
  for (const tile of result.hands) {
    if (tile === 255) hands.push([]);
    else hands[hands.length - 1].push(tile);
  }
  return <section class="panel settlement"><div class="section-title"><h2>本局结算</h2>
    <span>{HU_KINDS[result.huKind] ?? "已结束"} · {result.fan} 番</span></div>
    {result.huKind >= 1 && result.huKind <= 3 && <p>{WINDS[result.winner]}家和牌
      {result.huKind > 1 && ` · ${WINDS[result.discarder]}家供牌`}</p>}
    {result.fans.length > 0 && <p>{result.fans.map(f => `${FANS[f.id] ?? "番种 " + f.id} ${f.score} 番`).join("　")}</p>}
    {result.scores.map((score, i) => <div class="score" key={i}>
      <strong>{WINDS[i]}家</strong><span>{hands[i]?.map(tileName).join(" ")}</span>
      <b>{score > 0 ? "+" : ""}{score}</b></div>)}
  </section>;
}
