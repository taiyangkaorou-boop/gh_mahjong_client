import { create } from "@bufbuild/protobuf";
import { expect, it } from "vitest";
import { C2SActionSchema, ActionType as A } from "../src/network/generated/gbmj_pb";
import { choosePracticeAction } from "../src/table/practice_action";

const action = (type: A, tile = 17, chiMid = 0) => create(C2SActionSchema, { type, tile, chiMid, turnId: 6 });
it("chooses the highest legal declaration and keeps its complete payload", () => {
  const chi = action(A.ACT_CHI, 19, 18);
  const options = [action(A.ACT_PASS), chi, action(A.ACT_CHI, 19, 19)];
  expect(choosePracticeAction(options, 0)).toBe(chi);
  for (const kind of [A.ACT_PENG, A.ACT_GANG_MING, A.ACT_GANG_JIA, A.ACT_GANG_AN, A.ACT_HU]) {
    const next = action(kind);
    options.push(next);
    expect(choosePracticeAction(options, 0)).toBe(next);
  }
});
it("discards the draw, falls back after a claim and passes only when offered", () => {
  const pass = action(A.ACT_PASS), first = action(A.ACT_DISCARD), drawn = action(A.ACT_DISCARD, 19);
  expect(choosePracticeAction([first, drawn], 19)).toBe(drawn);
  expect(choosePracticeAction([pass, first, drawn], 0)).toBe(first);
  expect(choosePracticeAction([pass], 0)).toBe(pass);
  expect(choosePracticeAction([], 19)).toBeUndefined();
  expect(choosePracticeAction([action(A.ACT_DRAW)], 19)).toBeUndefined();
});
