import { afterEach, expect, it, vi } from "vitest";
import { PlaybackClock } from "../src/replay/playback_clock";
afterEach(() => vi.useRealTimers());
function setup() {
  vi.useFakeTimers();
  return new PlaybackClock([0, 100, 100, 300].map(atMs => ({ atMs })), vi.fn(), Date.now);
}
it("preserves partial intervals across pause/resume and speed changes", () => {
  const p = setup();
  p.play();
  vi.advanceTimersByTime(40);
  p.pause();
  vi.advanceTimersByTime(1000);
  expect(p.index).toBe(0);
  p.play(); p.setSpeed(2);
  vi.advanceTimersByTime(29);
  expect(p.index).toBe(0);
  vi.advanceTimersByTime(1);
  expect(p.index).toBe(2);
  vi.advanceTimersByTime(100);
  expect([p.index, p.isPlaying]).toEqual([3, false]);
  p.play();
  expect(p.index).toBe(0);
  p.stop();
  expect(vi.getTimerCount()).toBe(0);
});
it("allows stepping to either equal-time frame and bounds invalid seeks", () => {
  const p = setup();
  p.play(); p.seek(1);
  expect(p.isPlaying).toBe(false);
  p.seek(2); p.setSpeed(0); p.seek(NaN);
  expect([p.index, p.speed]).toEqual([2, 1]);
  p.seek(999); expect(p.index).toBe(3);
  p.seek(-99); expect(p.index).toBe(0);
  expect(() => new PlaybackClock([], vi.fn())).toThrow();
});
