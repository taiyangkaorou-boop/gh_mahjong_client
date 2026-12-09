import { tileName } from "./table_labels";

const SUITS = ["", "Man", "Sou", "Pin"];
const WINDS = ["Ton", "Nan", "Shaa", "Pei"];
const DRAGONS = ["Chun", "Hatsu"];

export function faceImage(value: number) {
  const suit = value >> 4, rank = value & 15;
  if (suit >= 1 && suit <= 3 && rank >= 1 && rank <= 9) return SUITS[suit] + rank;
  if (suit === 4) return WINDS[rank - 1];
  if (suit === 5) return DRAGONS[rank - 1];
}

export function Tile({ value, play, drawn = false }: { value: number; play?: () => void; drawn?: boolean }) {
  const name = tileName(value), image = faceImage(value);
  const cls = `tile suit-${value >> 4}${drawn ? " drawn" : ""}`;
  const face = image ? <img alt="" draggable={false} src={`${import.meta.env.BASE_URL}tiles/${image}.png`}/> :
    value === 0x53 ? <i class="white-dragon" aria-hidden="true"/> : <b aria-hidden="true">{name}</b>;
  return play ? <button type="button" class={cls} data-tile={value} title={name} aria-label={`打出${name}`} onClick={play}>{face}</button> :
    <span role="img" class={cls} data-tile={value} title={name} aria-label={name}>{face}</span>;
}

export function TileBack() { return <i class="tile-back" aria-hidden="true"/>; }
