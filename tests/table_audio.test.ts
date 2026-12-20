// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { create } from "@bufbuild/protobuf";
import { S2CGameEventSchema, S2CSettleSchema } from "../src/network/generated/gbmj_pb";
import { TableAudio, readPreferences, savePreferences } from "../src/audio/table_audio";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });
it("persists toggles and volume including zero and recovers from malformed settings", () => {
  const defaults = readPreferences();
  expect(defaults.sound).toBe(true);
  expect(defaults.volume).toBe(75);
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

it("plays procedural foley buffers and MIT call voices when enabled and stops them on silence", () => {
  const sources: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = [];
  const clips: { src: string; volume: number; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> }[] = [];
  class FoleyContext {
    state = "running"; currentTime = 0; destination = {}; close = vi.fn().mockResolvedValue(undefined);
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      const src = { buffer: null, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(src); return src;
    }
    createGain() { return { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1 } }; }
  }
  class MockAudio {
    volume = 1; currentTime = 0;
    play = vi.fn().mockResolvedValue(undefined);
    pause = vi.fn();
    addEventListener = vi.fn();
    constructor(public src: string) { clips.push(this); }
  }
  vi.stubGlobal("AudioContext", FoleyContext);
  vi.stubGlobal("Audio", MockAudio);
  localStorage.setItem("gbmj.table.appearance", JSON.stringify({ theme: "auto", tileStyle: "red", voice: "male" }));

  const audio = new TableAudio(), prefs = { sound: true, motion: true, volume: 80 };
  audio.unlock();
  audio.play(create(S2CGameEventSchema, { type: 3 }), prefs);
  audio.play(create(S2CGameEventSchema, { type: 4 }), prefs);
  audio.play(create(S2CGameEventSchema, { type: 5 }), prefs);
  audio.play(create(S2CGameEventSchema, { type: 6 }), prefs);
  audio.play(create(S2CGameEventSchema, { type: 7 }), prefs);
  audio.play(create(S2CSettleSchema, { huKind: 1 }), prefs);
  expect(sources).toHaveLength(6);
  expect(clips.map(c => c.src)).toEqual([
    "/voice/male/chi.wav",
    "/voice/male/peng.m4a",
    "/voice/male/gang.m4a",
    "/voice/male/gang.m4a",
    "/voice/male/gang.m4a",
    "/voice/male/zimo.m4a",
  ]);

  localStorage.setItem("gbmj.table.appearance", JSON.stringify({ theme: "auto", tileStyle: "red", voice: "off" }));
  audio.play(create(S2CGameEventSchema, { type: 4 }), prefs);
  expect(clips).toHaveLength(6);

  audio.silence();
  expect(sources.every(s => s.stop.mock.calls.length === 1)).toBe(true);
  expect(clips.every(c => c.pause.mock.calls.length === 1)).toBe(true);
});

it("preloads and plays decoded WebAudio voice buffers synchronously and falls back to Audio on decode error", async () => {
  const startedBuffers: unknown[] = [];
  const clips: { src: string; play: ReturnType<typeof vi.fn> }[] = [];
  const decodedChi = { kind: "chi" };
  const decodedPeng = { kind: "peng" };
  const decodedGang = { kind: "gang" };
  const decodeAudioData = vi.fn(async (buf: ArrayBuffer) => {
    const tag = new TextDecoder().decode(buf);
    if (tag === "bad") throw new Error("decode failed");
    if (tag === "chi") return decodedChi;
    if (tag === "peng") return decodedPeng;
    return decodedGang;
  });
  class DecodeContext {
    state = "running"; currentTime = 0; destination = {};
    decodeAudioData = decodeAudioData;
    close = vi.fn().mockResolvedValue(undefined);
    createBuffer(_ch: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() {
      const src = { buffer: null as unknown, connect: vi.fn(), disconnect: vi.fn(), start: () => startedBuffers.push(src.buffer), stop: vi.fn(), onended: null };
      return src;
    }
    createGain() { return { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1 } }; }
  }
  class FallbackAudio {
    volume = 1; currentTime = 0;
    play = vi.fn().mockResolvedValue(undefined);
    pause = vi.fn();
    addEventListener = vi.fn();
    constructor(public src: string) { clips.push(this); }
  }
  const fetchMock = vi.fn(async (url: string) => {
    const text = url.includes("/chi.wav") ? "chi" : url.includes("/peng.m4a") ? "peng" : url.includes("/gang.m4a") ? "gang" : "bad";
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(text).buffer };
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("AudioContext", DecodeContext);
  vi.stubGlobal("Audio", FallbackAudio);
  vi.stubGlobal("fetch", fetchMock);
  localStorage.setItem("gbmj.table.appearance", JSON.stringify({ theme: "auto", tileStyle: "red", voice: "female" }));

  const audio = new TableAudio(), prefs = { sound: true, motion: true, volume: 80 };
  audio.unlock();
  await vi.waitFor(() => expect(decodeAudioData).toHaveBeenCalledTimes(5));
  startedBuffers.length = 0;

  audio.play(create(S2CGameEventSchema, { type: 3 }), prefs);
  audio.play(create(S2CGameEventSchema, { type: 4 }), prefs);
  audio.play(create(S2CGameEventSchema, { type: 5 }), prefs);
  expect(startedBuffers.includes(decodedChi)).toBe(true);
  expect(startedBuffers.includes(decodedPeng)).toBe(true);
  expect(startedBuffers.includes(decodedGang)).toBe(true);
  expect(clips).toHaveLength(0);

  audio.play(create(S2CSettleSchema, { huKind: 2 }), prefs);
  await vi.waitFor(() => expect(clips.map(c => c.src)).toEqual(["/voice/female/hu.m4a"]));
});

it("resumes a suspended AudioContext before playing queued cues", async () => {
  const started: number[] = [];
  class SuspendedContext {
    state = "suspended"; currentTime = 0; destination = {};
    resume = vi.fn(async () => { this.state = "running"; });
    close = vi.fn().mockResolvedValue(undefined);
    createBuffer(_ch: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() {
      return { buffer: null, connect: vi.fn(), disconnect: vi.fn(), start: (t: number) => started.push(t), stop: vi.fn(), onended: null };
    }
    createGain() { return { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1 } }; }
  }
  vi.stubGlobal("AudioContext", SuspendedContext);
  const audio = new TableAudio();
  audio.unlock();
  audio.play(create(S2CGameEventSchema, { type: 2 }), { sound: true, motion: true, volume: 75 });
  await Promise.resolve();
  expect(started).toHaveLength(1);
});
