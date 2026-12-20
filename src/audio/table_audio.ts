import { ActionType as A } from "../network/generated/gbmj_pb";
import type { PresentationEvent } from "../animation/animation_queue";
import { readAppearance } from "../app/table_theme";

export type TablePreferences = { sound: boolean; volume: number; motion: boolean };
const KEY = "gbmj.table.preferences";
const DEFAULTS: TablePreferences = { sound: true, volume: 75, motion: true };
const RATE = 22050;
const TAU = Math.PI * 2;

export function readPreferences(): TablePreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { sound: typeof saved?.sound === "boolean" ? saved.sound : DEFAULTS.sound,
      volume: Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= 100 ? saved.volume : DEFAULTS.volume,
      motion: typeof saved?.motion === "boolean" ? saved.motion : DEFAULTS.motion };
  } catch (error) {
    console.warn("gbmj.preferences.read", error);
    return { ...DEFAULTS };
  }
}

export function savePreferences(value: TablePreferences) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); }
  catch (error) { console.warn("gbmj.preferences.write", error); }
}

// 拟真麻将音效合成算法移植自 huacnlee/mahjong ui/sound.ts（MIT）。
function noiseSource(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    return x / 0x3fffffff - 1;
  };
}

function bandpass(freq: number, q: number) {
  const w = (TAU * freq) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = alpha / a0;
  const b2 = -alpha / a0;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x: number) => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

function hit(opts: { at: number; pitch: number; gain: number; table: number; seed: number }) {
  const n = noiseSource(opts.seed);
  const shell = bandpass(opts.pitch, 2.2);
  const body = bandpass(opts.pitch * 0.48, 3);
  return (t: number) => {
    const u = t - opts.at;
    if (u < 0 || u > 0.12) return 0;
    const raw = n();
    const click = shell(raw) * 2.3 * Math.exp(-u / 0.006) + body(raw) * 1.15 * Math.exp(-u / 0.012);
    const ring = 0.25 * Math.sin(TAU * opts.pitch * 1.03 * u) * Math.exp(-u / 0.01);
    const thump = opts.table * Math.sin(TAU * 165 * u) * Math.exp(-u / 0.03);
    return opts.gain * (click + ring + thump);
  };
}

const sum = (parts: ((t: number) => number)[]) => (t: number) => parts.reduce((a, f) => a + f(t), 0);

const bell = (f: number, t: number, tau: number) =>
  t < 0 ? 0 : (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2.01 * t) + 0.12 * Math.sin(TAU * f * 3.02 * t)) * Math.exp(-t / tau);

function renderSamples(seconds: number, fn: (t: number) => number): Float32Array {
  const n = Math.floor(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, fn(i / RATE)));
  const edge = Math.floor(0.002 * RATE);
  for (let i = 0; i < edge; i++) {
    out[i] *= i / edge;
    out[n - 1 - i] *= i / edge;
  }
  return out;
}

const slap = (seed: number, pitch: number) => () =>
  renderSamples(0.16, hit({ at: 0.004, pitch, gain: 0.55, table: 0.45, seed }));

const FOLEY_SOURCES = {
  discard1: slap(11, 3100),
  discard2: slap(23, 2750),
  discard3: slap(37, 3450),
  draw: () => {
    const n = noiseSource(5);
    const slide = bandpass(2600, 0.9);
    const tick = hit({ at: 0.05, pitch: 3600, gain: 0.22, table: 0.08, seed: 41 });
    return renderSamples(0.14, (t) => 0.06 * slide(n()) * Math.sin(Math.PI * Math.min(1, t / 0.06)) + tick(t));
  },
  chi: () => renderSamples(0.24, sum([
    hit({ at: 0.005, pitch: 3650, gain: 0.50, table: 0, seed: 47 }),
    hit({ at: 0.11, pitch: 3150, gain: 0.62, table: 0.55, seed: 49 }),
  ])),
  peng: () => renderSamples(0.3, sum([
    hit({ at: 0.005, pitch: 3800, gain: 0.48, table: 0, seed: 51 }),
    hit({ at: 0.06, pitch: 3500, gain: 0.44, table: 0, seed: 52 }),
    hit({ at: 0.15, pitch: 2900, gain: 0.62, table: 0.60, seed: 53 }),
  ])),
  gang: () => renderSamples(0.42, sum([
    hit({ at: 0.005, pitch: 3900, gain: 0.38, table: 0, seed: 61 }),
    hit({ at: 0.065, pitch: 3600, gain: 0.36, table: 0, seed: 62 }),
    hit({ at: 0.13, pitch: 3300, gain: 0.34, table: 0, seed: 63 }),
    hit({ at: 0.24, pitch: 2700, gain: 0.6, table: 0.7, seed: 64 }),
  ])),
  buhua: () => renderSamples(0.32, (t) =>
    hit({ at: 0.004, pitch: 3500, gain: 0.25, table: 0.15, seed: 71 })(t) + 0.22 * bell(1175, t, 0.16)),
  win: () => renderSamples(1.1, (t) =>
    0.22 * [523, 659, 784, 1047].reduce((a, f, i) => a + bell(f, t - i * 0.09, 0.35), 0)),
  over: () => renderSamples(1.0, (t) =>
    0.2 * [784, 659, 523].reduce((a, f, i) => a + bell(f, t - i * 0.12, 0.4), 0)),
} as const;

type FoleyName = keyof typeof FOLEY_SOURCES;
type VoiceLine = "chi" | "peng" | "gang" | "zimo" | "hu";
const VOICE_FILES: Record<VoiceLine, string> = {
  chi: "chi.wav",
  peng: "peng.m4a",
  gang: "gang.m4a",
  zimo: "zimo.m4a",
  hu: "hu.m4a",
};

const NOTES: Partial<Record<A, number[]>> = {
  [A.ACT_DRAW]: [420], [A.ACT_DISCARD]: [250], [A.ACT_BUHUA]: [580, 740],
  [A.ACT_CHI]: [370, 495], [A.ACT_PENG]: [320, 320], [A.ACT_GANG_MING]: [285, 380, 480],
  [A.ACT_GANG_AN]: [285, 380, 480], [A.ACT_GANG_JIA]: [285, 380, 480],
};

function foleyFor(event: PresentationEvent): FoleyName | undefined {
  if (event.$typeName === "gbmj.S2CSettle") {
    return [1, 2, 3].includes(event.huKind) ? "win" : "over";
  }
  switch (event.type) {
    case A.ACT_DRAW: return "draw";
    case A.ACT_DISCARD: return (["discard1", "discard2", "discard3"] as const)[Math.floor(Math.random() * 3)];
    case A.ACT_BUHUA: return "buhua";
    case A.ACT_CHI: return "chi";
    case A.ACT_PENG: return "peng";
    case A.ACT_GANG_MING:
    case A.ACT_GANG_AN:
    case A.ACT_GANG_JIA: return "gang";
    default: return undefined;
  }
}

function voiceFor(event: PresentationEvent): VoiceLine | undefined {
  if (event.$typeName === "gbmj.S2CSettle") {
    if (event.huKind === 1) return "zimo";
    if (event.huKind === 2 || event.huKind === 3) return "hu";
    return undefined;
  }
  if (event.type === A.ACT_CHI) return "chi";
  if (event.type === A.ACT_PENG) return "peng";
  if (event.type === A.ACT_GANG_MING || event.type === A.ACT_GANG_AN || event.type === A.ACT_GANG_JIA) return "gang";
  return undefined;
}

export class TableAudio {
  private context?: AudioContext;
  private voices = new Set<OscillatorNode>();
  private sources = new Set<AudioBufferSourceNode>();
  private buffers = new Map<FoleyName, AudioBuffer>();
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voiceLoads = new Map<string, Promise<AudioBuffer | undefined>>();
  private voiceClips = new Set<HTMLAudioElement>();
  private playGen = 0;

  // Browsers may only start an audio context from a user gesture.
  unlock() {
    if (typeof AudioContext === "undefined") return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === "suspended")
        void this.context.resume().catch(error => console.warn("gbmj.audio.resume", error));
      this.preloadVoices();
    } catch (error) { console.warn("gbmj.audio.open", error); }
  }

  preview(prefs: TablePreferences) {
    if (!prefs.sound || !prefs.volume) return;
    this.unlock();
    this.play({ $typeName: "gbmj.S2CGameEvent", type: A.ACT_DISCARD } as PresentationEvent, prefs);
  }

  play(event: PresentationEvent, prefs: TablePreferences) {
    const ctx = this.context;
    if (!prefs.sound || !prefs.volume || !ctx) return;
    if (ctx.state === "running") {
      this.playNow(ctx, event, prefs.volume);
    } else if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().then(() => {
        if (this.context === ctx && ctx.state === "running") this.playNow(ctx, event, prefs.volume);
      }).catch(error => console.warn("gbmj.audio.resume", error));
    }
  }

  private playNow(ctx: AudioContext, event: PresentationEvent, volume: number) {
    if (typeof ctx.createBuffer === "function" && typeof ctx.createBufferSource === "function") {
      this.playFoley(ctx, event, volume);
    } else {
      this.playFallbackTone(ctx, event, volume);
    }
    this.playVoice(ctx, event, volume);
  }

  private playBuffer(ctx: AudioContext, buffer: AudioBuffer, gainLevel: number) {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = gainLevel;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.sources.delete(source);
    };
    this.sources.add(source);
    source.start(ctx.currentTime);
  }

  private playFoley(ctx: AudioContext, event: PresentationEvent, volume: number) {
    const name = foleyFor(event);
    if (!name) return;
    try {
      let buffer = this.buffers.get(name);
      if (!buffer) {
        const samples = FOLEY_SOURCES[name]();
        buffer = ctx.createBuffer(1, samples.length, RATE);
        buffer.getChannelData(0).set(samples);
        this.buffers.set(name, buffer);
      }
      this.playBuffer(ctx, buffer, Math.min(1, Math.max(0, (volume / 100) * 1.15)));
    } catch (error) { console.warn("gbmj.audio.foley", error); }
  }

  private playFallbackTone(ctx: AudioContext, event: PresentationEvent, volume: number) {
    const notes = event.$typeName === "gbmj.S2CSettle" ?
      ([1, 2, 3].includes(event.huKind) ? [523, 659, 784] : [392, 330]) : NOTES[event.type];
    try {
      notes?.forEach((frequency, i) => {
        const tone = ctx.createOscillator(), gain = ctx.createGain();
        const start = ctx.currentTime + i * 0.065;
        tone.type = "triangle";
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.12 * volume / 100, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
        tone.connect(gain);
        gain.connect(ctx.destination);
        tone.onended = () => {
          tone.disconnect();
          gain.disconnect();
          this.voices.delete(tone);
        };
        tone.start(start);
        this.voices.add(tone);
        tone.stop(start + 0.1);
      });
    } catch (error) { console.warn("gbmj.audio.play", error); }
  }

  private voiceUrl(mode: "female" | "male", line: VoiceLine): string {
    return `${import.meta.env.BASE_URL}voice/${mode}/${VOICE_FILES[line]}`;
  }

  private loadVoiceBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | undefined> {
    if (typeof ctx.decodeAudioData !== "function" || typeof fetch !== "function") return Promise.resolve(undefined);
    const cached = this.voiceBuffers.get(url);
    if (cached) return Promise.resolve(cached);
    const pending = this.voiceLoads.get(url);
    if (pending) return pending;
    const task = fetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then(data => ctx.decodeAudioData(data.slice(0)))
      .then(buffer => {
        if (this.context === ctx) this.voiceBuffers.set(url, buffer);
        return buffer;
      })
      .catch(error => {
        console.warn("gbmj.audio.voice.decode", url, error);
        this.voiceLoads.delete(url);
        return undefined;
      });
    this.voiceLoads.set(url, task);
    return task;
  }

  private preloadVoices() {
    const ctx = this.context;
    if (!ctx || typeof ctx.decodeAudioData !== "function" || typeof fetch !== "function") return;
    const mode = readAppearance().voice;
    if (mode === "off") return;
    for (const line of Object.keys(VOICE_FILES) as VoiceLine[]) {
      void this.loadVoiceBuffer(ctx, this.voiceUrl(mode, line));
    }
  }

  private playVoice(ctx: AudioContext, event: PresentationEvent, volume: number) {
    const mode = readAppearance().voice;
    if (mode === "off") return;
    const line = voiceFor(event);
    if (!line) return;
    const url = this.voiceUrl(mode, line);
    const gainLevel = Math.min(1.25, Math.max(0, (volume / 100) * 1.15));
    if (typeof ctx.decodeAudioData === "function" && typeof fetch === "function") {
      const cached = this.voiceBuffers.get(url);
      if (cached) {
        this.playBuffer(ctx, cached, gainLevel);
        return;
      }
      const gen = this.playGen;
      void this.loadVoiceBuffer(ctx, url).then(buf => {
        if (this.context !== ctx || this.playGen !== gen || ctx.state !== "running") return;
        if (buf) this.playBuffer(ctx, buf, gainLevel);
        else this.playVoiceElement(url, volume);
      });
      return;
    }
    this.playVoiceElement(url, volume);
  }

  private playVoiceElement(url: string, volume: number) {
    if (typeof Audio !== "function") return;
    try {
      const clip = new Audio(url);
      clip.volume = Math.min(1, Math.max(0, volume / 100));
      const cleanup = () => this.voiceClips.delete(clip);
      clip.addEventListener("ended", cleanup, { once: true });
      clip.addEventListener("error", cleanup, { once: true });
      this.voiceClips.add(clip);
      const pending = clip.play();
      if (pending && typeof pending.catch === "function") {
        void pending.catch(error => {
          console.warn("gbmj.audio.voice", url, error);
          cleanup();
        });
      }
    } catch (error) { console.warn("gbmj.audio.voice", error); }
  }

  silence() {
    this.playGen++;
    for (const tone of this.voices) tone.stop();
    this.voices.clear();
    for (const source of this.sources) source.stop();
    this.sources.clear();
    for (const clip of this.voiceClips) {
      clip.pause();
      clip.currentTime = 0;
    }
    this.voiceClips.clear();
  }

  dispose() {
    this.silence();
    this.buffers.clear();
    this.voiceBuffers.clear();
    this.voiceLoads.clear();
    const ctx = this.context;
    this.context = undefined;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(error => console.warn("gbmj.audio.close", error));
  }
}
