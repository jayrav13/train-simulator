import type { Cue } from './cues';

const KEY = 'train-simulator.sound.v1';

/** Builds sounds out of short tones and noise; nothing is recorded. `at` is in seconds from the start. */
class Maker {
  constructor(private readonly ctx: BaseAudioContext, private readonly out: AudioNode, private readonly start: number) {}

  /** A gain that jumps up and dies away, silent after `length`. */
  private fade(at: number, length: number, loud: number, rise = 0.002) {
    const g = this.ctx.createGain();
    const t = this.start + at;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + rise);
    g.gain.exponentialRampToValueAtTime(loud / 1000, t + length);
    g.gain.linearRampToValueAtTime(0, t + length + 0.005);
    g.connect(this.out);
    return g;
  }

  private tone(hz: number, at: number, length: number, loud: number, from = hz) {
    const o = this.ctx.createOscillator();
    const t = this.start + at;
    o.frequency.setValueAtTime(from, t);
    if (from !== hz) o.frequency.exponentialRampToValueAtTime(hz, t + 0.015);
    o.connect(this.fade(at, length, loud));
    o.start(t);
    o.stop(t + length + 0.01);
  }

  /** Air, or the scrape at the start of a knock */
  air(at: number, length: number, loud: number, hz: number) {
    const { ctx } = this;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * (length + 0.01)), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = hz;
    band.Q.value = 0.7;
    source.connect(band).connect(this.fade(at, length, loud));
    source.start(this.start + at);
  }

  /** A small wooden piece set down on a board */
  knock(hz: number, at = 0, loud = 0.4, length = 0.07) {
    this.tone(hz, at, length, loud, hz * 1.7);
    this.air(at, 0.012, loud * 0.7, hz * 5);
  }

  /** A soft mallet on a wooden bar */
  note(hz: number, at = 0, loud = 0.3, length = 0.28) {
    this.tone(hz, at, length, loud);
    this.tone(hz * 4, at, length * 0.3, loud * 0.22);
  }
}

const SOUNDS: Record<Cue, (m: Maker) => void> = {
  notch: (m) => m.knock(430, 0, 0.3, 0.05),
  end: (m) => m.knock(270, 0, 0.45),
  switch: (m) => { m.knock(520, 0, 0.35, 0.05); m.knock(330, 0.07, 0.4); },
  emergency: (m) => { m.knock(140, 0, 0.6, 0.16); m.air(0.02, 0.55, 0.5, 1800); },
  drop: (m) => { m.note(784, 0, 0.4); m.note(523, 0.13, 0.42, 0.34); },
  clear: (m) => { m.note(659, 0, 0.26); m.note(988, 0.1, 0.26, 0.32); },
  over: (m) => { m.note(740, 0, 0.42, 0.13); m.note(740, 0.13, 0.42, 0.2); },
  attention: (m) => { m.note(988, 0, 0.36, 0.16); m.note(784, 0.15, 0.36, 0.16); m.note(988, 0.3, 0.36, 0.24); },
  tick: (m) => m.knock(880, 0, 0.42, 0.05),
  hurry: (m) => m.knock(1250, 0, 0.5, 0.06),
  answered: (m) => { m.knock(600, 0, 0.32, 0.05); m.note(880, 0.03, 0.16, 0.16); },
  penalty: (m) => { m.note(523, 0, 0.45, 0.2); m.note(415, 0.14, 0.45, 0.2); m.note(311, 0.28, 0.5, 0.42); m.air(0.3, 0.45, 0.25, 1500); },
  arrive: (m) => { [523, 659, 784, 1047].forEach((hz, i) => m.note(hz, i * 0.09, 0.32, i === 3 ? 0.6 : 0.3)); },
};

export const CUES = Object.keys(SOUNDS) as Cue[];

/** Add one sound to an audio graph. */
export const make = (cue: Cue, ctx: BaseAudioContext, out: AudioNode, start: number) => SOUNDS[cue](new Maker(ctx, out, start));

/** Plays sounds, unless muted. The choice is kept in the browser's local storage. */
export class Sounds {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private quiet = false;

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try { this.quiet = storage().getItem(KEY) === 'off'; } catch { /* Not remembered then */ }
  }

  get muted() { return this.quiet; }

  set muted(on: boolean) {
    this.quiet = on;
    try { this.storage().setItem(KEY, on ? 'off' : 'on'); } catch { /* Lasts until the page closes */ }
    if (on) void this.ctx?.suspend();
    else void this.wake().then(() => this.play('notch'));
  }

  /** Browsers allow sound only after a click or key press, so call this on each one. */
  async wake() {
    if (this.quiet) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.6;
        this.out.connect(this.ctx.destination);
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
    } catch { /* The simulator works without sound */ }
  }

  play(cue: Cue) {
    // Sounds added while it is not running would all come out together later.
    if (this.quiet || !this.out || this.ctx?.state !== 'running') return;
    make(cue, this.ctx, this.out, this.ctx.currentTime);
  }
}
