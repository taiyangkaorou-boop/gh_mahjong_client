// Player template ported from kobalab/Majiang src/html/inc/player.pug (MIT).
// Each seat owns a nameplate, a hand with melds, a river and a presentation layer.
import { ActionType as Act } from "../network/generated/gbmj_pb";
import type { C2SAction, S2CGameEvent } from "../network/generated/gbmj_pb";
import type { ActiveCue } from "../animation/animation_queue";
import type { BoardPosition } from "./board_position";
import { ACTIONS, describeEvent, tileName, WINDS } from "./table_labels";
import { Tile, TileBack } from "./mahjong_tile";
import { Meld } from "./majiang_meld";
import "./majiang_board.css";

function actionLabel(a: C2SAction) {
  if (a.type === Act.ACT_CHI) return `吃 ${[a.chiMid - 1, a.chiMid, a.chiMid + 1].map(tileName).join("·")}`;
  return [ACTIONS[a.type], a.tile ? tileName(a.tile) : ""].filter(Boolean).join(" ");
}

export function EventCue({ cue, motion }: { cue?: ActiveCue; motion?: boolean }) {
  return <div class="event-slot">{cue && <span key={cue.id} class={motion ? "event-cue animated" : "event-cue"}>
    {describeEvent(cue.event)}</span>}</div>;
}

function TileMotion({ event }: { event: S2CGameEvent }) {
  const tiles = event.type === Act.ACT_GANG_AN ? [0, 0, 0, 0] : [event.tile, ...event.tiles];
  const kind = event.type === Act.ACT_DISCARD ? "discard" : event.type === Act.ACT_DRAW ? "draw" : "meld";
  return <div aria-hidden="true" class={`tile-motion ${kind}`}>{tiles.map((value, i) =>
    value ? <Tile key={i} value={value}/> : <i key={i} class="tile-back"/>)}</div>;
}

const POSITIONS = ["main", "xiajia", "duimian", "shangjia"];
type Controls = { actions: C2SAction[]; submit: (action: C2SAction) => void };

function OwnHand({ snap, controls, label }: { snap: BoardPosition; controls?: Controls; label: string }) {
  const hand = Array.from(snap.hand);
  const drawn = snap.drawnTile ? hand.lastIndexOf(snap.drawnTile) : -1;
  if (drawn >= 0) hand.push(...hand.splice(drawn, 1));
  const unknown = snap.seats[snap.seat].handCount - hand.length;
  return <div class="bingpai hand" aria-label={label}>{hand.map((value, i) => {
    const action = controls?.actions.find(a => a.type === Act.ACT_DISCARD && a.tile === value);
    return <Tile key={i} value={value} drawn={drawn >= 0 && i === hand.length - 1}
      play={action && controls && (() => controls.submit(action))}/>;
  })}{unknown > 0 && <span class="unknown-hand">{unknown} 张牌值待确认</span>}</div>;
}

export function Board({ snap, roomId, names, rackStatus, controls, cue, motion, viewerSeat = snap.seat, revealed }: {
  snap: BoardPosition; roomId?: string; names?: string[]; rackStatus: string;
  controls?: Controls; cue?: ActiveCue; motion?: boolean; viewerSeat?: number;
  /** 只有赛后回放能提供四个座位的独立视角。 */
  revealed?: readonly BoardPosition[];
}) {
  const ended = snap.phase === 4;
  return <section class="majiang-table rack" aria-label="牌桌">
    <div class="section-title"><h2>房间 {roomId}</h2><span>第 {snap.turnId & 0xffff} 回合</span></div>
    <div class="table-frame"><div class="felt board">
      {snap.seats.map((publicView, seat) => {
        const personal = revealed?.[seat];
        const view = personal?.seats[seat] ?? publicView;
        const offset = (seat - snap.seat + 4) % 4;
        const own = seat === snap.seat;
        const current = !ended && seat === snap.current;
        return <section key={seat} class={`seat pos-${offset} ${POSITIONS[offset]}`} aria-label={WINDS[seat] + "家"}>
          <div class={`player${current ? " current" : ""}`}>
            <i class="wind">{WINDS[seat]}</i><div class="seat-info">
              <strong title={names?.[seat]}>{names?.[seat] || WINDS[seat] + "家"}{seat === viewerSeat && "（我）"}</strong>
              <small>{seat === snap.banker && "庄 · "}手牌 {view.handCount} 张</small>
            </div>
            {view.flowers.length > 0 && <span class="flowers" aria-label="花牌">花 · {Array.from(view.flowers, tileName).join(" ")}</span>}
          </div>
          <div class="shoupai">
            {own || personal ? <OwnHand snap={personal ?? snap} controls={own ? controls : undefined}
              label={seat === viewerSeat ? "我的手牌" : WINDS[seat] + "家手牌"} /> :
              <div class="bingpai concealed" aria-hidden="true">{Array.from({ length: Math.min(view.handCount, 14) },
                (_, i) => <TileBack key={i}/>)}</div>}
            <div class="fulou" aria-label="副露">{view.melds.map((m, i) => <Meld key={i} meld={m}/>)}</div>
          </div>
          <div class="he" aria-label="牌河"><div class="dapai river" data-long={view.discards.length > 18 || undefined}>
            {Array.from(view.discards, (value, i) => <Tile key={i} value={value}/>)}
          </div></div>
          {motion && cue?.event.$typeName === "gbmj.S2CGameEvent" && cue.event.seat === seat &&
            <div class="say"><TileMotion key={cue.id} event={cue.event}/></div>}
        </section>;
      })}
      <div class="score-center"><small>{tileName(snap.wind)}圈{snap.wallLeft !== undefined && ` · 余 ${snap.wallLeft} 张`}</small>
        <strong>{["", "行牌", "弃牌响应", "抢杠响应", "已结算"][snap.phase]}</strong>
        {!ended && <span>{WINDS[snap.current]}家 {snap.offeredTile ? tileName(snap.offeredTile) : ""}</span>}
      </div>
    </div></div>
    <div class="table-controls"><span>{rackStatus}</span>
      {controls && <EventCue cue={cue} motion={motion}/>}
      <div class="actions">{controls?.actions.filter(a => a.type !== Act.ACT_DISCARD).map(a =>
        <button key={`${a.type}-${a.tile}-${a.chiMid}`} onClick={() => controls.submit(a)}>{actionLabel(a)}</button>)}</div>
    </div>
  </section>;
}
