import { ActionType as A } from "../network/generated/gbmj_pb";
import type { S2CGameEvent, S2CSettle } from "../network/generated/gbmj_pb";

export type PresentationEvent = S2CGameEvent | S2CSettle;
export type ActiveCue = { id: number; event: PresentationEvent };

function isCallEvent(event: PresentationEvent): boolean {
  return event.$typeName === "gbmj.S2CGameEvent" && (
    event.type === A.ACT_CHI ||
    event.type === A.ACT_PENG ||
    event.type === A.ACT_GANG_MING ||
    event.type === A.ACT_GANG_AN ||
    event.type === A.ACT_GANG_JIA
  );
}

function isRoutineEvent(event: PresentationEvent): boolean {
  return event.$typeName === "gbmj.S2CGameEvent" && (
    event.type === A.ACT_DRAW ||
    event.type === A.ACT_DISCARD ||
    event.type === A.ACT_BUHUA
  );
}

export class AnimationQueue {
  current?: ActiveCue;
  private staged: S2CGameEvent[] = [];
  private ready: PresentationEvent[] = [];
  private serial = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly changed: () => void, private readonly playSound: (event: PresentationEvent) => void,
    private readonly silence: () => void, private readonly ownSeat?: () => number) {}

  stage(event: S2CGameEvent) { this.staged.push(event); }

  confirm(settlement?: S2CSettle) {
    // A burst of frames may share one snapshot. Publish every cue in wire order after the board commits.
    const incoming = this.staged;
    this.staged = [];
    const seat = this.ownSeat?.() ?? -1;
    const hasOwnCall = seat >= 0 && incoming.some(e => e.seat === seat && isCallEvent(e));
    if (hasOwnCall) {
      // Bots can queue several routine draw/discard cues in 0ms; drop that backlog so the player's own call sounds immediately.
      this.ready = this.ready.filter(e => !isRoutineEvent(e));
      this.ready.push(...incoming);
      if (settlement) this.ready.push(settlement);
      if (!this.current || isRoutineEvent(this.current.event)) {
        clearTimeout(this.timer);
        this.advance();
      }
      return;
    }
    this.ready.push(...incoming);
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
