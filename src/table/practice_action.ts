import { ActionType, type C2SAction } from "../network/generated/gbmj_pb";

const CLAIM_ORDER = [ActionType.ACT_HU, ActionType.ACT_GANG_AN, ActionType.ACT_GANG_JIA,
  ActionType.ACT_GANG_MING, ActionType.ACT_PENG, ActionType.ACT_CHI];

/** Callers pass the current seat's validated, unexpired server options. */
export function choosePracticeAction(actions: readonly C2SAction[], drawnTile: number) {
  for (const kind of CLAIM_ORDER) {
    const claim = actions.find(action => action.type === kind);
    if (claim) return claim;
  }
  const discards = actions.filter(action => action.type === ActionType.ACT_DISCARD);
  return discards.find(action => action.tile === drawnTile) ?? discards[0] ??
    actions.find(action => action.type === ActionType.ACT_PASS);
}
