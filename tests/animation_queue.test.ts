import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import { S2CGameEventSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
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
