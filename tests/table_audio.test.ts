// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import { S2CGameEventSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
import { TableAudio, readPreferences, savePreferences } from "../src/audio/table_audio";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });
it("persists toggles and volume including zero and recovers from malformed settings", () => {
  const defaults = readPreferences();
  expect(defaults.sound).toBe(false);
  savePreferences({ volume: 0, motion: false, sound: true });
  expect(readPreferences()).toEqual({ volume: 0, motion: false, sound: true });
  localStorage.setItem("gbmj.table.preferences", '{"volume":120,"sound":"yes","motion":false}');
  expect(readPreferences()).toEqual({ ...defaults, motion: false });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.setItem("gbmj.table.preferences", "{");
  expect(readPreferences()).toEqual(defaults);
});
it("synthesizes only enabled cues after activation and stops active voices on disposal", () => {
  const tones: { stop: ReturnType<typeof vi.fn> }[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  class Context {
    state = "running"; currentTime = 0; destination = {}; close = close;
    createOscillator() {
      const tone = { frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      tones.push(tone); return tone;
    }
    createGain() { return { connect: vi.fn(), gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } }; }
  }
  vi.stubGlobal("AudioContext", Context);
  const audio = new TableAudio(), prefs = { sound: true, motion: false, volume: 50 };
  const discard = create(S2CGameEventSchema, { type: 2 });
  audio.play(discard, prefs); audio.unlock();
  audio.play(discard, { ...prefs, sound: false }); audio.play(discard, { ...prefs, volume: 0 });
  expect(tones).toHaveLength(0);
  audio.play(discard, prefs);
  audio.play(create(S2CSettleSchema, { huKind: 3 }), prefs);
  expect(tones).toHaveLength(4);
  audio.dispose(); audio.dispose();
  expect(close).toHaveBeenCalledTimes(1);
  expect(tones.every(t => t.stop.mock.calls.length === 2)).toBe(true);
});
