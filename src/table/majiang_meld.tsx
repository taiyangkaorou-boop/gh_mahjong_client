// Adapted from kobalab/majiang-ui, lib/mianzi.js (MIT, Satoshi Kobayashi).
// The display groups follow the upstream rotated/stacked layout. GBMJ supplies
// the constituent tiles and offer directly, including hidden kongs with no tile bytes.
import { ActionType as Act } from "../network/generated/gbmj_pb";
import type { MeldView } from "../network/generated/gbmj_pb";
import { Tile, TileBack } from "./mahjong_tile";
import { ACTIONS, tileName } from "./table_labels";

export function Meld({ meld }: { meld: MeldView }) {
  const tiles = Array.from(meld.tiles);
  const label = [ACTIONS[meld.type], ...tiles.map(tileName)].join(" ");
  const pieces = tiles.map((value, i) => <Tile key={i} value={value}/>);
  let layout = pieces;
  if (meld.type === Act.ACT_GANG_AN) {
    layout = [<TileBack/>, pieces[1] ?? <TileBack/>, pieces[2] ?? <TileBack/>, <TileBack/>];
  } else if (meld.type === Act.ACT_CHI && pieces.length === 3 && meld.offer >= 1 && meld.offer <= 3) {
    const claimed = pieces.splice(meld.offer - 1, 1)[0];
    layout = [<span class="rotate">{claimed}</span>, ...pieces];
  } else if ([Act.ACT_PENG, Act.ACT_GANG_MING, Act.ACT_GANG_JIA].includes(meld.type)) {
    const added = meld.type === Act.ACT_GANG_JIA;
    const direction = added ? meld.offer - 4 : meld.offer;
    if (pieces.length === (meld.type === Act.ACT_PENG ? 3 : 4) && direction >= 1 && direction <= 3) {
      const rotated = <span class={added ? "rotate stacked" : "rotate"}>{pieces.slice(added ? -2 : -1)}</span>;
      const upright = pieces.slice(0, added ? -2 : -1);
      // Upstream -, =, + correspond to the previous, opposite and next seat.
      const offset = direction === 3 ? upright.length : direction - 1;
      layout = [...upright.slice(0, offset), rotated, ...upright.slice(offset)];
    }
  }
  return <span class="mianzi" role="img" aria-label={label} title={label}>{layout}</span>;
}
