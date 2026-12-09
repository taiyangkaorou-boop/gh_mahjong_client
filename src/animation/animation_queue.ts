import type { S2CGameEvent, S2CSettle } from "../network/generated/gbmj_pb";

export type PresentationEvent = S2CGameEvent | S2CSettle;
export type ActiveCue = { id: number; event: PresentationEvent };

export class AnimationQueue {
  current?: ActiveCue;
  private staged: S2CGameEvent[] = [];
  private ready: PresentationEvent[] = [];
  private serial = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly changed: () => void, private readonly playSound: (event: PresentationEvent) => void,
    private readonly silence: () => void) {}

  stage(event: S2CGameEvent) { this.staged.push(event); }

  confirm(settlement?: S2CSettle) {
    // A burst of frames may share one snapshot. Publish every cue in wire order after the board commits.
    this.ready.push(...this.staged);
    this.staged = [];
    if (settlement) this.ready.push(settlement);
    if (!this.current && this.ready.length) this.advance();
  }

  reset() {
    clearTimeout(this.timer);
    this.staged = [];
    this.ready = [];
    this.current = undefined;
    this.silence();
  }

  private advance() {
    const event = this.ready.shift();
    this.current = event ? { id: ++this.serial, event } : undefined;
    if (event) {
      this.playSound(event);
      this.timer = setTimeout(() => this.advance(), this.ready.length > 2 ? 160 : 500);
    }
    this.changed();
  }
}
