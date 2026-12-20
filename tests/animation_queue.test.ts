import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import { ActionType as A, S2CGameEventSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
import { AnimationQueue } from "../src/animation/animation_queue";

afterEach(() => vi.useRealTimers());
it("waits for state confirmation and serializes overlapping batches and settlement", () => {
  vi.useFakeTimers();
  const sound = vi.fn();
  const queue = new AnimationQueue(vi.fn(), sound, vi.fn());
  const draw = create(S2CGameEventSchema, { type: 9 }), discard = create(S2CGameEventSchema, { type: 2 });
  const end = create(S2CSettleSchema);
  queue.stage(draw); queue.stage(discard);
  expect(queue.current).toBeUndefined();
  expect(sound).not.toHaveBeenCalled();
  queue.confirm(); queue.confirm(end);
  expect(queue.current?.event).toBe(draw);
  vi.runAllTimers();
  expect(sound.mock.calls.flat()).toEqual([draw, discard, end]);
  expect(queue.current).toBeUndefined();
});
it("clears active, staged and queued cues on reset, including a reset of an empty queue", () => {
  vi.useFakeTimers();
  const sound = vi.fn(), silence = vi.fn();
  const queue = new AnimationQueue(vi.fn(), sound, silence);
  const event = create(S2CGameEventSchema);
  queue.stage(event); queue.stage(event); queue.confirm(); queue.stage(event);
  queue.reset(); queue.reset(); queue.confirm(); vi.runAllTimers();
  expect(sound).toHaveBeenCalledTimes(1);
  expect(silence).toHaveBeenCalledTimes(2);
  expect(queue.current).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it("prioritizes own-seat chi, peng, and gang immediately past routine bot backlog", () => {
  vi.useFakeTimers();
  for (const callType of [A.ACT_CHI, A.ACT_PENG, A.ACT_GANG_MING, A.ACT_GANG_AN, A.ACT_GANG_JIA]) {
    const sound = vi.fn(), silence = vi.fn();
    const queue = new AnimationQueue(vi.fn(), sound, silence, () => 0);
    queue.stage(create(S2CGameEventSchema, { type: A.ACT_DRAW, seat: 1 }));
    queue.stage(create(S2CGameEventSchema, { type: A.ACT_DISCARD, seat: 1 }));
    queue.stage(create(S2CGameEventSchema, { type: A.ACT_BUHUA, seat: 2 }));
    queue.confirm();
    expect(queue.current?.event.$typeName === "gbmj.S2CGameEvent" && queue.current.event.type).toBe(A.ACT_DRAW);

    const ownCall = create(S2CGameEventSchema, { type: callType, seat: 0 });
    const replacementDraw = create(S2CGameEventSchema, { type: A.ACT_DRAW, seat: 0 });
    queue.stage(ownCall);
    if (callType === A.ACT_GANG_MING) queue.stage(replacementDraw);
    queue.confirm();

    expect(queue.current?.event).toBe(ownCall);
    expect(sound).toHaveBeenLastCalledWith(ownCall);
    expect(silence).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(sound.mock.calls.flat()).toEqual(
      callType === A.ACT_GANG_MING ? [expect.objectContaining({ type: A.ACT_DRAW, seat: 1 }), ownCall, replacementDraw]
        : [expect.objectContaining({ type: A.ACT_DRAW, seat: 1 }), ownCall],
    );
  }
});

it("does not interrupt an active opponent call when an own-seat call arrives", () => {
  vi.useFakeTimers();
  const sound = vi.fn(), silence = vi.fn();
  const queue = new AnimationQueue(vi.fn(), sound, silence, () => 0);
  const botPeng = create(S2CGameEventSchema, { type: A.ACT_PENG, seat: 2 });
  const botDiscard = create(S2CGameEventSchema, { type: A.ACT_DISCARD, seat: 2 });
  const ownChi = create(S2CGameEventSchema, { type: A.ACT_CHI, seat: 0 });
  queue.stage(botPeng);
  queue.stage(botDiscard);
  queue.confirm();
  expect(queue.current?.event).toBe(botPeng);

  queue.stage(ownChi);
  queue.confirm();
  expect(queue.current?.event).toBe(botPeng);
  expect(silence).not.toHaveBeenCalled();

  vi.runAllTimers();
  expect(sound.mock.calls.flat()).toEqual([botPeng, ownChi]);
});
