import { ActionType as A } from "../network/generated/gbmj_pb";
import type { PresentationEvent } from "../animation/animation_queue";

export type TablePreferences = { sound: boolean; volume: number; motion: boolean };
const KEY = "gbmj.table.preferences";
const DEFAULTS: TablePreferences = { sound: false, volume: 45, motion: true };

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

const NOTES: Partial<Record<A, number[]>> = {
  [A.ACT_DRAW]: [420], [A.ACT_DISCARD]: [250], [A.ACT_BUHUA]: [580, 740],
  [A.ACT_CHI]: [370, 495], [A.ACT_PENG]: [320, 320], [A.ACT_GANG_MING]: [285, 380, 480],
  [A.ACT_GANG_AN]: [285, 380, 480], [A.ACT_GANG_JIA]: [285, 380, 480],
};

export class TableAudio {
  private context?: AudioContext;
  private voices = new Set<OscillatorNode>();

  // Browsers may only start an audio context from a user gesture.
  unlock() {
    if (typeof AudioContext === "undefined") return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === "suspended")
        void this.context.resume().catch(error => console.warn("gbmj.audio.resume", error));
    } catch (error) { console.warn("gbmj.audio.open", error); }
  }

  play(event: PresentationEvent, prefs: TablePreferences) {
    const ctx = this.context;
    if (!prefs.sound || !prefs.volume || ctx?.state !== "running") return;
    const notes = event.$typeName === "gbmj.S2CSettle" ?
      ([1, 2, 3].includes(event.huKind) ? [523, 659, 784] : [392, 330]) : NOTES[event.type];
    try {
      notes?.forEach((frequency, i) => {
        const tone = ctx.createOscillator(), gain = ctx.createGain();
        const start = ctx.currentTime + i * 0.065;
        tone.type = "triangle";
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.12 * prefs.volume / 100, start + 0.008);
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

  silence() {
    for (const tone of this.voices) tone.stop();
    this.voices.clear();
  }

  dispose() {
    this.silence();
    const ctx = this.context;
    this.context = undefined;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(error => console.warn("gbmj.audio.close", error));
  }
}
