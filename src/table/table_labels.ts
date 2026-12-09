import type { S2CGameEvent, S2CSettle } from "../network/generated/gbmj_pb";

export const WINDS = ["东", "南", "西", "北"];
export const ACTIONS = ["", "过", "出牌", "吃", "碰", "明杠", "暗杠", "加杠", "胡", "摸牌", "补花"];
export const HU_KINDS = ["荒庄", "自摸", "点炮", "抢杠", "错和"];
const SUITS = ["", "万", "条", "饼"];
const RANKS = "〇一二三四五六七八九";
const HONORS = ["", "", "", "", "东南西北", "中发白", "梅兰竹菊春夏秋冬"];

export function tileName(tile: number) {
  const suit = tile >> 4, rank = tile & 15;
  if (SUITS[suit] && rank >= 1 && rank <= 9) return RANKS[rank] + SUITS[suit];
  return HONORS[suit]?.[rank - 1] ?? "未知牌";
}

export function describeEvent(event: S2CGameEvent | S2CSettle) {
  if (event.$typeName === "gbmj.S2CSettle") {
    const kind = HU_KINDS[event.huKind] ?? "结算";
    return [1, 2, 3].includes(event.huKind) ? WINDS[event.winner] + "家和牌 · " + kind : kind;
  }
  return WINDS[event.seat] + "家" + (ACTIONS[event.type] ?? "动作") + (event.tile ? " · " + tileName(event.tile) : "");
}
