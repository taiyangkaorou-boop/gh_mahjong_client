export class PlaybackClock {
  index = 0;
  speed = 1;
  isPlaying = false;
  private elapsed: number;
  private anchor = 0;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly frames: readonly { atMs: number }[], private readonly changed: () => void,
    private readonly now = () => performance.now()) {
    if (!frames.length) throw new Error("回放为空");
    this.elapsed = frames[0].atMs;
  }

  play() {
    if (this.isPlaying || this.frames.length === 1) return;
    if (this.index === this.frames.length - 1) this.seek(0);
    this.isPlaying = true;
    this.anchor = this.now();
    this.advance();
  }

  pause() {
    if (!this.isPlaying) return;
    this.advance();
    this.stop();
    this.changed();
  }

  seek(index: number) {
    if (!Number.isInteger(index)) return;
    this.stop();
    this.index = Math.min(this.frames.length - 1, Math.max(0, index));
    this.elapsed = this.frames[this.index].atMs;
    this.changed();
  }

  setSpeed(speed: number) {
    if (![0.5, 1, 2, 4].includes(speed) || speed === this.speed) return;
    if (this.isPlaying) this.advance();
    this.speed = speed;
    if (this.isPlaying) this.advance();
    else this.changed();
  }

  stop() {
    clearTimeout(this.timer);
    this.isPlaying = false;
  }

  private advance() {
    clearTimeout(this.timer);
    const now = this.now();
    this.elapsed += (now - this.anchor) * this.speed;
    this.anchor = now;
    // Keep archived order at equal timestamps. Seeking still exposes each individual frame.
    while (this.index + 1 < this.frames.length && this.frames[this.index + 1].atMs <= this.elapsed) this.index++;
    const next = this.frames[this.index + 1];
    if (next) this.timer = setTimeout(() => this.advance(), (next.atMs - this.elapsed) / this.speed);
    else this.stop();
    this.changed();
  }
}
