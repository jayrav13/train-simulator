import type { Cue } from './cues';
import { Engine } from './engine';
import type { Mix } from './mix';

/** System sounds tell the driver something; train sounds come from the train and its controls. Each has its own volume and can be muted. */
export const GROUPS = ['system', 'train'] as const;
export type Group = (typeof GROUPS)[number];
const TRAIN: Cue[] = ['notch', 'end', 'switch', 'emergency', 'vent'];
export const groupOf = (cue: Cue): Group => (TRAIN.includes(cue) ? 'train' : 'system');
/** The train steps back for these */
const URGENT: Cue[] = ['drop', 'over', 'attention', 'penalty', 'arrive'];
/** Played on turning a group on */
const SAMPLE: Record<Group, Cue> = { system: 'tick', train: 'notch' };

/** How loud a group is at 100% */
const VOLUME = 0.6;

const key = (group: Group) => `train-simulator.sound.${group}.v1`;
const levelKey = (group: Group) => `train-simulator.volume.${group}.v1`;
/** Where one choice for all sounds was kept at first */
const OLD_KEY = 'train-simulator.sound.v1';

/** Builds short sounds out of short tones and noise; nothing is recorded. `at` is in seconds from the start. */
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
  soon: (m) => { m.note(587, 0, 0.26, 0.2); m.note(587, 0.16, 0.2, 0.3); },
  drop: (m) => { m.note(784, 0, 0.4); m.note(523, 0.13, 0.42, 0.34); },
  clear: (m) => { m.note(659, 0, 0.26); m.note(988, 0.1, 0.26, 0.32); },
  over: (m) => { m.note(740, 0, 0.42, 0.13); m.note(740, 0.13, 0.42, 0.2); },
  attention: (m) => { m.note(988, 0, 0.36, 0.16); m.note(784, 0.15, 0.36, 0.16); m.note(988, 0.3, 0.36, 0.24); },
  tick: (m) => m.knock(880, 0, 0.42, 0.05),
  hurry: (m) => m.knock(1250, 0, 0.5, 0.06),
  answered: (m) => { m.knock(600, 0, 0.32, 0.05); m.note(880, 0.03, 0.16, 0.16); },
  penalty: (m) => { m.note(523, 0, 0.45, 0.2); m.note(415, 0.14, 0.45, 0.2); m.note(311, 0.28, 0.5, 0.42); },
  vent: (m) => m.air(0.3, 0.45, 0.25, 1500),
  open: (m) => { [523, 659, 784].forEach((hz, i) => m.note(hz, i * 0.09, 0.28, i === 2 ? 0.45 : 0.25)); },
  close: (m) => m.note(784, 0, 0.28, 0.6),
  arrive: (m) => { [523, 659, 784, 1047].forEach((hz, i) => m.note(hz, i * 0.09, 0.32, i === 3 ? 0.6 : 0.3)); },
};

export const CUES = Object.keys(SOUNDS) as Cue[];

/** Says how loud a group now is, the same for both so that they can be compared */
const ding = (m: Maker) => m.note(1047, 0, 0.3, 0.4);

/** Add one sound to an audio graph. */
export const make = (cue: Cue, ctx: BaseAudioContext, out: AudioNode, start: number) => SOUNDS[cue](new Maker(ctx, out, start));

/** Plays sounds, each at the volume of its group, unless that is muted. The choices are kept in the browser's local storage. */
export class Sounds {
  private ctx: AudioContext | null = null;
  /** One volume for each group, so that muting also cuts what is still sounding */
  private out: Record<Group, GainNode> | null = null;
  private engine: Engine | null = null;
  private readonly quiet = new Set<Group>();
  /** From 0 to 1; kept while a group is muted */
  private readonly levels: Record<Group, number> = { system: 1, train: 1 };

  constructor(private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
    try {
      for (const g of GROUPS) {
        if ((storage().getItem(key(g)) ?? storage().getItem(OLD_KEY)) === 'off') this.quiet.add(g);
        const level = parseFloat(storage().getItem(levelKey(g)) ?? '');
        if (level >= 0 && level <= 1) this.levels[g] = level;
      }
    } catch { /* Not remembered then */ }
  }

  muted(group: Group) { return this.quiet.has(group); }

  level(group: Group) { return this.levels[group]; }

  /** What the group's sounds are multiplied by. Squared, as ears hear steps in loudness and not in pressure: 50% sounds about half as loud. */
  gain(group: Group) { return this.quiet.has(group) ? 0 : VOLUME * this.levels[group] ** 2; }

  private get silent() { return this.quiet.size === GROUPS.length; }

  toggle(group: Group) {
    const mute = !this.quiet.delete(group);
    if (mute) this.quiet.add(group);
    this.keep(key(group), mute ? 'off' : 'on');
    this.apply(group);
    if (this.silent) void this.ctx?.suspend();
    if (!mute) void this.wake().then(() => this.play(SAMPLE[group]));
  }

  /** Heard at once, also in what is already sounding. A muted group is turned on, as nobody sets a volume to hear nothing. */
  setLevel(group: Group, level: number) {
    this.levels[group] = level;
    this.keep(levelKey(group), String(level));
    if (this.quiet.has(group)) {
      this.quiet.delete(group);
      this.keep(key(group), 'on');
    }
    this.apply(group);
  }

  /** Let hear how loud a group is now. */
  sample(group: Group) {
    void this.wake().then(() => {
      // By then the group has come to its new volume.
      if (this.out && this.ctx?.state === 'running') ding(new Maker(this.ctx, this.out[group], this.ctx.currentTime + 0.08));
    });
  }

  private keep(name: string, value: string) {
    try { this.storage().setItem(name, value); } catch { /* Lasts until the page closes */ }
  }

  private apply(group: Group) {
    if (this.ctx) this.out?.[group].gain.cancelScheduledValues(0).setTargetAtTime(this.gain(group), this.ctx.currentTime, 0.02);
  }

  /** Browsers allow sound only after a click or key press, so call this on each one. */
  async wake() {
    if (this.silent || globalThis.document?.hidden) return;
    try {
      if (!this.ctx) {
        const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
        // Keeps a horn and an alarm together from overloading the speakers.
        const limiter = new DynamicsCompressorNode(ctx, { threshold: -8, ratio: 12, attack: 0.003, release: 0.2 });
        limiter.connect(ctx.destination);
        const bus = (group: Group) => {
          const g = new GainNode(ctx, { gain: this.gain(group) });
          g.connect(limiter);
          return g;
        };
        this.out = { system: bus('system'), train: bus('train') };
        this.engine = new Engine(ctx, this.out.train);
      }
      if (this.ctx.state !== 'running') await this.ctx.resume();
    } catch { /* The simulator works without sound */ }
  }

  /** While nobody is looking, pictures stop, and the running sounds would go on unchanged. */
  sleep() { void this.ctx?.suspend(); }

  /** Running sounds of the train, once for each picture; null for silence. */
  run(mix: Mix | null) {
    if (this.ctx?.state === 'running') this.engine?.play(this.quiet.has('train') ? null : mix);
  }

  play(cue: Cue) {
    // Sounds added while it is not running would all come out together later.
    if (this.quiet.has(groupOf(cue)) || !this.out || this.ctx?.state !== 'running') return;
    const { currentTime: now } = this.ctx;
    if (URGENT.includes(cue) && !this.quiet.has('train')) {
      this.out.train.gain.cancelScheduledValues(now).setTargetAtTime(this.gain('train') * 0.4, now, 0.03).setTargetAtTime(this.gain('train'), now + 0.7, 0.3);
    }
    make(cue, this.ctx, this.out[groupOf(cue)], this.ctx.currentTime);
  }
}
