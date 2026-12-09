import type { S2CGameSnapshot } from "../network/generated/gbmj_pb";

export type BoardPosition = Pick<S2CGameSnapshot, "seat" | "seats" | "hand" | "current" | "turnId" |
  "banker" | "wind" | "drawnTile" | "offeredTile" | "phase"> & { wallLeft?: number };
