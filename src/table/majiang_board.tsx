// Player template ported from kobalab/Majiang src/html/inc/player.pug (MIT).
// Each seat owns a nameplate, a hand with melds, a river and a presentation layer.
import { useEffect, useRef, useState } from "preact/hooks";
import { ActionType as Act } from "../network/generated/gbmj_pb";
import type { C2SAction, S2CGameEvent, WaitHint } from "../network/generated/gbmj_pb";
import type { ActiveCue } from "../animation/animation_queue";
import type { BoardPosition } from "./board_position";
import { ACTIONS, describeEvent, tileName, WINDS } from "./table_labels";
import { actionAdviceKey } from "./hand_advisor";
import type { HandAdvice, WaitDetail } from "./hand_advisor";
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
export type BoardCountdown = {
  turn: number;
  extra: number;
  total: number;
  inExtra: boolean;
  urgent: boolean;
};

export function summarizeWaits(hints: readonly WaitHint[]) {
  const groups = new Map<number, WaitHint[]>();
  for (const hint of hints) {
    if (!hint.selfDraw && !hint.discardWin) continue;
    groups.set(hint.discard, [...(groups.get(hint.discard) ?? []), hint]);
  }
  const counts = [...groups.values()].map(items => items.length);
  const minFaces = counts.length ? Math.min(...counts) : 0;
  const maxFaces = counts.length ? Math.max(...counts) : 0;
  const label = groups.size === 0 ? "" : minFaces === maxFaces ? `${maxFaces}面听` : `${minFaces}–${maxFaces}面听`;
  const tenpaiDiscards = new Set([...groups.keys()].filter(d => d > 0));
  return { groups, label, tenpaiDiscards };
}

function formatWaitDetailText(w: WaitDetail): string {
  if (w.canWin) {
    if (w.discardFan || w.selfDrawFan) {
      const parts: string[] = [];
      if (w.discardWin) parts.push(`点${w.discardFan}番`);
      if (w.selfDraw) parts.push(`摸${w.selfDrawFan}番`);
      return `${tileName(w.tile)} × ${w.remaining} · ${parts.join("/")}`;
    }
    return `${tileName(w.tile)} × ${w.remaining} · ${w.selfDraw && w.discardWin ? "摸和均可" : w.selfDraw ? "仅自摸" : "仅点和"}`;
  }
  if (w.discardFan || w.selfDrawFan) {
    return `${tileName(w.tile)} × ${w.remaining} · 不足8番(点${w.discardFan}/摸${w.selfDrawFan})`;
  }
  return `${tileName(w.tile)} × ${w.remaining} · 不足8番`;
}

const VERDICT_LABELS = { recommend: "推荐", caution: "谨慎", neutral: "参考" } as const;

function AdviceBadge({ advice }: { advice: HandAdvice }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
  const hasClaims = advice.claims.length > 0;
  return <div ref={boxRef} class="waits" aria-label="听牌提示">
    <button type="button" class="waits-toggle" data-tone={advice.badgeTone} aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <i class="waits-dot" aria-hidden="true">{advice.shanten <= 0 ? "听" : "效"}</i>
      <span>{advice.badgeLabel}{hasClaims ? " · 决策" : ""}</span>
    </button>
    {open && <div class="waits-popover" role="region" aria-label="听牌与牌效详情">
      {hasClaims && <div class="waits-claims">
        <small class="waits-note">吃碰杠决策建议（排位赛已关闭）</small>
        {advice.claims.map(c => <div class="waits-claim-row" key={actionAdviceKey(c.action)}>
          <span class="claim-verdict" data-verdict={c.verdict}>{VERDICT_LABELS[c.verdict]}</span>
          <b>{actionLabel(c.action)}</b>
          <span>{c.reason}</span>
        </div>)}
      </div>}
      {advice.shanten === 0 ? <>
        <small class="waits-note">八番听口 · 精确番数由服务端按常规条件计算</small>
        {advice.discards.map(d => <div class="waits-row" key={d.discard}>
          <b>{d.discard ? `打${tileName(d.discard)} 听` : "当前听"}{d.isBest && <span class="best-tag">推荐</span>}</b>
          <div class="waits-tiles">{d.waits.map(w => <span class="waits-chip" data-cheap={!w.canWin || undefined} key={w.tile}>
            <Tile value={w.tile}/>
            <span>{formatWaitDetailText(w)}</span>
          </span>)}</div>
          <strong>共 {d.totalRemaining} 张</strong>
        </div>)}
      </> : <>
        <small class="waits-note">{advice.discards.some(d => d.verified8Fan)
          ? `当前 ${advice.shanten}向听 · 已按国标 8 番起和校验进张`
          : `当前 ${advice.shanten}向听 · 国标 8 番牌效推荐（兼顾进张与做番路线）`}</small>
        {advice.discards.map(d => <div class="waits-row" key={d.discard}>
          <b>{d.discard ? `打${tileName(d.discard)}` : "当前进张"}{d.isBest && <span class="best-tag">推荐</span>}</b>
          {d.routeTags.length > 0 && <span class="route-tags">{d.routeTags.join(" · ")}</span>}
          <div class="waits-tiles">{d.effectiveTiles.slice(0, 8).map(t => <span class="waits-chip" key={t.tile}>
            <Tile value={t.tile}/>
            <span>{tileName(t.tile)} × {t.remaining}</span>
          </span>)}{d.effectiveTiles.length > 8 && <span class="waits-more">等 {d.effectiveTiles.length} 种</span>}</div>
          <strong data-cheap={(d.verified8Fan && d.qualifyingUkeire === 0) || undefined}>{d.verified8Fan
            ? `8番进听 ${d.qualifyingUkeire ?? 0}/${d.totalRemaining} 张${d.maxFan ? ` · 最高 ${d.maxFan} 番` : ""}`
            : `进张 ${d.totalRemaining} 张${d.estFan ? ` · 估 ${d.estFan} 番` : ""}`}</strong>
        </div>)}
      </>}
    </div>}
  </div>;
}

function WaitsBadge({ groups, label }: { groups: Map<number, WaitHint[]>; label: string }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (groups.size === 0) setOpen(false);
  }, [groups.size]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
  if (groups.size === 0) return null;
  return <div ref={boxRef} class="waits" aria-label="听牌提示">
    <button type="button" class="waits-toggle" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <i class="waits-dot" aria-hidden="true">听</i><span>{label}</span>
    </button>
    {open && <div class="waits-popover" role="region" aria-label="听牌详情">
      <small class="waits-note">八番听口 · 张数按本人手牌与桌面可见牌估算</small>
      {[...groups].map(([discard, items]) => <div class="waits-row" key={discard}>
        <b>{discard ? `打${tileName(discard)} 听` : "当前听"}</b>
        <div class="waits-tiles">{items.map(h => <span class="waits-chip" key={h.tile}>
          <Tile value={h.tile}/>
          <span>{tileName(h.tile)} × {h.remaining} · {h.selfDraw && h.discardWin ? "摸和均可" : h.selfDraw ? "仅自摸" : "仅点和"}</span>
        </span>)}</div>
        <strong>共 {items.reduce((n, h) => n + h.remaining, 0)} 张</strong>
      </div>)}
    </div>}
  </div>;
}

function OwnHand({ snap, controls, label, tenpaiDiscards, bestDiscards, recommendKind }: {
  snap: BoardPosition; controls?: Controls; label: string; tenpaiDiscards?: ReadonlySet<number>;
  bestDiscards?: ReadonlySet<number>; recommendKind?: "tenpai" | "best";
}) {
  const hand = Array.from(snap.hand);
  const drawn = snap.drawnTile ? hand.lastIndexOf(snap.drawnTile) : -1;
  if (drawn >= 0) hand.push(...hand.splice(drawn, 1));
  const unknown = snap.seats[snap.seat].handCount - hand.length;
  return <div class="bingpai hand" aria-label={label}>{hand.map((value, i) => {
    const action = controls?.actions.find(a => a.type === Act.ACT_DISCARD && a.tile === value);
    return <Tile key={i} value={value} drawn={drawn >= 0 && i === hand.length - 1}
      tenpai={!!(action && tenpaiDiscards?.has(value))}
      recommend={action && bestDiscards?.has(value) ? recommendKind : undefined}
      play={action && controls && (() => controls.submit(action))}/>;
  })}{unknown > 0 && <span class="unknown-hand">{unknown} 张牌值待确认</span>}</div>;
}

export function Board({ snap, roomId, names, rackStatus, controls, cue, motion, viewerSeat = snap.seat, revealed, countdown, waits, advice }: {
  snap: BoardPosition; roomId?: string; names?: string[]; rackStatus: string;
  controls?: Controls; cue?: ActiveCue; motion?: boolean; viewerSeat?: number;
  countdown?: BoardCountdown;
  waits?: readonly WaitHint[];
  advice?: HandAdvice;
  /** 只有赛后回放能提供四个座位的独立视角。 */
  revealed?: readonly BoardPosition[];
}) {
  const ended = snap.phase === 4;
  const waitsSummary = !advice && waits?.length ? summarizeWaits(waits) : undefined;
  const tenpaiDiscards = advice ? advice.tenpaiDiscards : waitsSummary?.tenpaiDiscards;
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
            {(own && (viewerSeat >= 0 || snap.hand.length > 0)) || personal ? <OwnHand snap={personal ?? snap} controls={own ? controls : undefined}
              tenpaiDiscards={own ? tenpaiDiscards : undefined}
              bestDiscards={own ? advice?.bestDiscards : undefined}
              recommendKind={own ? advice?.recommendKind : undefined}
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
        {countdown && <b
          class={`center-timer${countdown.urgent ? " urgent" : countdown.inExtra ? " overtime" : ""}`}
          aria-label={`本次剩余 ${countdown.turn} 秒，局内剩余 ${countdown.extra} 秒`}>
          <span class="timer-turn">{countdown.turn}</span>
          <span class="timer-sep">+</span>
          <span class="timer-extra">{countdown.extra}s</span>
        </b>}
      </div>
      <div class="table-controls">
        <div class="status-cluster">
          <span class="rack-status"
            data-active={countdown !== undefined || undefined}
            data-overtime={countdown?.inExtra || undefined}
            data-urgent={countdown?.urgent || undefined}>{rackStatus}</span>
          {advice ? <AdviceBadge advice={advice}/> : waitsSummary && waitsSummary.groups.size > 0 && <WaitsBadge groups={waitsSummary.groups} label={waitsSummary.label}/>}
        </div>
        {controls && <EventCue cue={cue} motion={motion}/>}
        <div class="actions">{controls?.actions.filter(a => a.type !== Act.ACT_DISCARD).map(a => {
          const claimAdvice = advice?.adviceByActionKey.get(actionAdviceKey(a));
          return <button key={`${a.type}-${a.tile}-${a.chiMid}`}
            data-action={a.type === Act.ACT_HU ? "hu" : a.type === Act.ACT_PASS ? "pass" : "claim"}
            data-advice={claimAdvice?.verdict}
            title={claimAdvice?.reason}
            onClick={() => controls.submit(a)}>{actionLabel(a)}</button>;
        })}</div>
      </div>
    </div></div>
  </section>;
}
