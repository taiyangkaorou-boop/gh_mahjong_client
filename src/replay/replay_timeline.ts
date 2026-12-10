import { clone, create } from "@bufbuild/protobuf";
import { ActionType as Act, GameSeatViewSchema, MeldViewSchema } from "../network/generated/gbmj_pb";
import type { S2CDeal, S2CGameEvent, S2CSettle } from "../network/generated/gbmj_pb";
import type { BoardPosition } from "../table/board_position";
import type { MatchRef, ReplayFrame } from "./match_history";

export type ReplayStep = ReplayFrame & { position: BoardPosition };

function tile(value: number) {
  const rank = value & 15, limit = [0, 9, 9, 9, 4, 3, 8][value >> 4] ?? 0;
  if (rank < 1 || rank > limit) throw new Error("牌值无效");
  return value;
}

function removeTiles(hand: number[], used: readonly number[]) {
  const remaining = hand.slice();
  for (const value of used) {
    const i = remaining.indexOf(value);
    if (i < 0) return undefined;
    remaining.splice(i, 1);
  }
  return remaining;
}

function startPosition(deal: S2CDeal, match: MatchRef, openingDraw?: number): BoardPosition {
  if ((match.seat !== undefined && deal.seat !== match.seat) || deal.seat > 3 || deal.banker > 3 || !deal.hand.length)
    throw new Error("发牌座位或手牌无效");
  deal.hand.forEach(tile);
  if (openingDraw !== undefined && (deal.seat !== deal.banker || !deal.hand.includes(tile(openingDraw))))
    throw new Error("庄家开局进张与手牌不符");
  const seats = Array.from({ length: 4 }, (_, seat) => create(GameSeatViewSchema, {
    handCount: seat === deal.seat ? deal.hand.length : seat === deal.banker ? 14 : 13,
  }));
  return { seat: deal.seat, banker: deal.banker, wind: deal.wind, turnId: deal.turnId, seats,
    hand: deal.hand, current: deal.banker, phase: 1, drawnTile: openingDraw ?? 0, offeredTile: 0 };
}

// Rust v0.1.0 masks every concealed-kong event, including the actor's. Carry all
// possible inventories and expose only tiles common to them until later frames disambiguate.
function applyOwnTiles(hands: number[][], event: S2CGameEvent, used: number[]) {
  if (event.type === Act.ACT_DRAW)
    return hands.map(hand => [...hand, tile(event.tile)].sort((a, b) => a - b));
  if (!used.length && event.type !== Act.ACT_GANG_AN) return hands;
  const unique = new Map<string, number[]>();
  for (const hand of hands) {
    const groups = event.type === Act.ACT_GANG_AN && !used.length ?
      [...new Set(hand)].map(t => [t, t, t, t]) : [used];
    for (const group of groups) {
      const remaining = removeTiles(hand, group);
      if (remaining) unique.set(remaining.join(","), remaining);
    }
  }
  if (!unique.size) throw new Error("动作与本人手牌不符");
  return [...unique.values()];
}

function knownHand(hands: number[][]) {
  let common = hands[0];
  for (const hand of hands.slice(1)) {
    const remainder = hand.slice();
    common = common.filter(t => {
      const i = remainder.indexOf(t);
      if (i < 0) return false;
      remainder.splice(i, 1);
      return true;
    });
  }
  return Uint8Array.from(common);
}

function commitAddedKong(p: BoardPosition) {
  const meld = p.seats[p.current].melds.find(m => m.type === Act.ACT_PENG && m.tiles[0] === p.offeredTile);
  if (!meld) throw new Error("找不到加杠对应的碰牌");
  meld.type = Act.ACT_GANG_JIA;
  meld.tiles = Uint8Array.of(...meld.tiles, p.offeredTile);
  meld.offer += 4;
}

function applyEvent(p: BoardPosition, event: S2CGameEvent, hands: number[][], initialTurn: number) {
  const seat = event.seat, actor = p.seats[seat];
  if (!actor || event.turnId < p.turnId) throw new Error("动作座位或回合无效");
  const kind = event.type;
  const isDraw = kind === Act.ACT_DRAW || kind === Act.ACT_BUHUA;
  if (p.phase === 3 && isDraw) commitAddedKong(p);
  let used: number[] = [];
  let removed = 0;
  const openingFlower = kind === Act.ACT_BUHUA && event.turnId === initialTurn;
  switch (kind) {
    case Act.ACT_DISCARD:
      used = [tile(event.tile)];
      actor.discards = Uint8Array.of(...actor.discards, event.tile);
      p.phase = 2;
      break;
    case Act.ACT_CHI:
    case Act.ACT_PENG:
    case Act.ACT_GANG_MING: {
      const river = p.seats[p.current].discards;
      if (p.phase !== 2 || !river.length || river[river.length - 1] !== event.tile ||
          event.tiles.length !== (kind === Act.ACT_GANG_MING ? 3 : 2)) throw new Error("副露与弃牌不符");
      p.seats[p.current].discards = river.slice(0, -1);
      used = Array.from(event.tiles, tile);
      const tiles = [tile(event.tile), ...used].sort((a, b) => a - b);
      const offer = kind === Act.ACT_CHI ? tiles.indexOf(event.tile) + 1 : (seat + 4 - p.current) % 4;
      actor.melds.push(create(MeldViewSchema, { type: kind, tiles: Uint8Array.from(tiles), offer }));
      p.phase = 1;
      break;
    }
    case Act.ACT_GANG_AN:
      if (event.tile) used = Array(4).fill(tile(event.tile));
      else removed = 4;
      actor.melds.push(create(MeldViewSchema, { type: kind, tiles: Uint8Array.from(used) }));
      p.phase = 1;
      break;
    case Act.ACT_GANG_JIA:
      used = [tile(event.tile)];
      p.phase = 3;
      break;
    case Act.ACT_BUHUA:
      actor.flowers = Uint8Array.of(...actor.flowers, tile(event.tile));
      p.phase = 1;
      break;
    case Act.ACT_DRAW:
      actor.handCount++;
      p.phase = 1;
      break;
    default: throw new Error("不支持的牌局动作");
  }
  actor.handCount -= removed + used.length;
  if (actor.handCount < 0) throw new Error("手牌张数无效");
  if (!openingFlower) p.current = seat;
  if (!openingFlower) p.drawnTile = kind === Act.ACT_DRAW && seat === p.seat ? event.tile : 0;
  p.offeredTile = p.phase === 1 ? 0 : event.tile;
  p.turnId = event.turnId;
  p.wallLeft = event.wallLeft;
  if (seat !== p.seat) return hands;
  const next = applyOwnTiles(hands, event, used);
  p.hand = knownHand(next);
  return next;
}

function finishPosition(p: BoardPosition, result: S2CSettle, id: string) {
  if ((result.matchId && result.matchId !== id) || result.scores.length !== 4) throw new Error("结算与对局不符");
  if (p.phase === 3 && result.huKind === 0) commitAddedKong(p);
  // hands is four variable-length hands, each terminated by 0xff, even when empty.
  let seat = 0, hand: number[] = [];
  for (const value of result.hands) {
    if (seat >= 4) throw new Error("终局手牌过长");
    if (value !== 255) { hand.push(tile(value)); continue; }
    p.seats[seat].handCount = hand.length;
    if (seat === p.seat) p.hand = Uint8Array.from(hand);
    hand = [];
    seat++;
  }
  if (seat !== 4) throw new Error("终局手牌不完整");
  p.phase = 4;
  p.drawnTile = p.offeredTile = 0;
  // The server can exhaust the wall without emitting a final draw frame.
  if (result.huKind === 0) p.wallLeft = 0;
}

export function buildTimeline(frames: ReplayFrame[], match: MatchRef): ReplayStep[] {
  const first = frames[0];
  if (first?.body.$typeName !== "gbmj.S2CDeal" || frames.at(-1)?.body.$typeName !== "gbmj.S2CSettle")
    throw new Error("回放缺少发牌或结算帧");
  let position = startPosition(first.body, match, first.privateTile);
  let hands = [Array.from(position.hand)];
  const result: ReplayStep[] = [{ ...first, position }];
  const initialTurn = position.turnId;
  for (const [i, frame] of frames.entries()) {
    if (i === 0) continue;
    position = { ...position, seats: position.seats.map(s => clone(GameSeatViewSchema, s)) };
    let body = frame.body;
    try {
      if (frame.privateTile !== undefined) {
        if (body.$typeName !== "gbmj.S2CGameEvent" || body.type !== Act.ACT_GANG_AN || body.seat !== position.seat)
          throw new Error("私有牌值与座位或动作不符");
        body = { ...body, tile: tile(frame.privateTile) };
      }
      if (body.$typeName === "gbmj.S2CGameEvent") hands = applyEvent(position, body, hands, initialTurn);
      else if (body.$typeName === "gbmj.S2CSettle" && i === frames.length - 1)
        finishPosition(position, body, match.match_id);
      else throw new Error("帧顺序无效");
    } catch (error) {
      throw new Error(`回放第 ${i + 1} 帧：${error instanceof Error ? error.message : "数据无效"}`);
    }
    result.push({ ...frame, body, position });
  }
  return result;
}
