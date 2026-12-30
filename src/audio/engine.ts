/** Makes the running sounds of the train out of oscillators and noise. `mix.ts` decides how loud and how high. */
import { RUNNING, type Mix, type Running, type Strike } from './mix';

/** A five-note horn: D#, F#, G#, B, D#, the published tuning of the Nathan K5LA */
export const HORN = [311, 370, 415, 494, 622];
/** How loud each is at most, so that alarms still stand out */
const VOLUME: Record<Running, number> = {
  motor: 0.3, inverter: 0.12, hum: 0.12, roll: 1, wind: 0.33, air: 0.42, squeal: 0.07, flange: 0.06,
  compressor: 0.3, sand: 0.18, rain: 0.18, horn: 0.9,
};
const STRIKES = 2.2;
/** Seconds for a change to be mostly done */
const GLIDE = 0.05;

interface Voice { gain: GainNode; tune: (hz: number, t: number) => void }

export class Engine {
  private readonly voices: Record<Running, Voice>;
  private readonly pan: StereoPannerNode;
  private readonly noise: AudioBuffer;
  private quiet = true;

  constructor(private readonly ctx: BaseAudioContext, private readonly out: AudioNode) {
    this.pan = ctx.createStereoPanner();
    this.pan.connect(out);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.voices = {
      motor: this.tones([['sawtooth', 1], ['triangle', 2.01]], 1800),
      inverter: this.tones([['square', 1], ['sine', 2]], 2600),
      hum: this.tones([['sine', 1], ['sine', 2], ['triangle', 0.5]], 600),
      roll: this.hiss('lowpass', 300, 0.4, (hz) => hz),
      wind: this.hiss('bandpass', 700, 0.5, (hz) => hz),
      air: this.hiss('bandpass', 3200, 0.6),
      squeal: this.tones([['sine', 1], ['sine', 1.51], ['sine', 1.007]], 8000, 7),
      flange: this.tones([['sine', 1], ['sine', 1.34], ['triangle', 2.02]], 7000, 11),
      compressor: this.tones([['sawtooth', 1], ['triangle', 2.03], ['triangle', 3]], 320, 9),
      sand: this.hiss('highpass', 4500, 0.5),
      rain: this.hiss('highpass', 2600, 0.3),
      horn: this.horn(),
    };
  }

  private voice(): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.connect(this.pan);
    return g;
  }

  /** Oscillators at multiples of one pitch. `flutter` wavers the loudness that many times a second. */
  private tones(parts: [OscillatorType, number][], cut: number, flutter = 0): Voice {
    const { ctx } = this;
    const gain = this.voice();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cut;
    const body = ctx.createGain();
    body.gain.value = 0.7;
    filter.connect(body).connect(gain);
    if (flutter) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = flutter;
      depth.gain.value = 0.3;
      lfo.connect(depth).connect(body.gain);
      lfo.start();
    }
    const all = parts.map(([type, times], i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      g.gain.value = 1 / (i + 1);
      o.connect(g).connect(filter);
      o.start();
      return { o, times };
    });
    return { gain, tune: (hz, t) => { for (const { o, times } of all) o.frequency.setTargetAtTime(Math.max(hz, 1) * times, t, GLIDE); } };
  }

  private source(offset = Math.random() * 4) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start(0, offset);
    return s;
  }

  private hiss(type: BiquadFilterType, hz: number, q: number, follow?: (hz: number) => number): Voice {
    const gain = this.voice();
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    this.source().connect(filter).connect(gain);
    return { gain, tune: (to, t) => { if (follow) filter.frequency.setTargetAtTime(follow(to), t, 0.15); } };
  }

  private horn(): Voice {
    const { ctx } = this;
    const gain = this.voice();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 2600;
    filter.connect(gain);
    const bells = HORN.map((hz, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      // Slightly out of tune with each other, as real ones are.
      o.detune.value = [-5, 4, -3, 6, 2][i];
      g.gain.value = 0.24;
      o.connect(g).connect(filter);
      o.start();
      return { o, hz };
    });
    // The rush of air behind the notes
    const breath = ctx.createGain();
    breath.gain.value = 0.05;
    this.source().connect(breath).connect(filter);
    return { gain, tune: (pitch, t) => { if (pitch) for (const { o, hz } of bells) o.frequency.setTargetAtTime(hz * pitch, t, 0.03); } };
  }

  /** `null` fades everything out. */
  play(mix: Mix | null, t = this.ctx.currentTime) {
    if (!mix) {
      if (!this.quiet) for (const k of RUNNING) this.voices[k].gain.gain.setTargetAtTime(0, t, GLIDE);
      this.quiet = true;
      return;
    }
    this.quiet = false;
    this.pan.pan.setTargetAtTime(mix.pan, t, 0.1);
    for (const k of RUNNING) {
      const { loud, hz } = mix.levels[k];
      const { gain, tune } = this.voices[k];
      gain.gain.setTargetAtTime(loud * VOLUME[k], t, k === 'horn' ? 0.035 : GLIDE);
      tune(hz, t);
    }
    for (const s of mix.strikes) this.strike(s, t + s.after);
  }

  /** Sine tones that die away together: a bell, or a knock if low and short. */
  private strike({ kind, loud, pan }: Strike, t: number) {
    const { ctx } = this;
    const out = ctx.createGain();
    out.gain.value = STRIKES;
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    out.connect(panner).connect(this.out);
    const ring = (hz: number, length: number, share: number, bend = 1) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(hz * bend, t);
      if (bend !== 1) o.frequency.exponentialRampToValueAtTime(hz, t + 0.02);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(loud * share, t + 0.002);
      g.gain.exponentialRampToValueAtTime(loud * share / 1000, t + length);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + length);
      return o;
    };
    let last: OscillatorNode;
    if (kind === 'joint') { ring(310, 0.05, 0.07, 1.6); last = ring(95, 0.09, 0.2, 1.5); }
    else if (kind === 'coupler') { ring(190, 0.1, 0.12, 1.7); last = ring(62, 0.22, 0.3, 1.5); }
    else if (kind === 'bell') { ring(1960, 0.3, 0.03); ring(1290, 0.5, 0.05); last = ring(705, 0.9, 0.09); }
    else { ring(3150, 0.16, 0.02); last = ring(1480, 0.34, 0.07); }
    last.onended = () => { out.disconnect(); panner.disconnect(); };
  }
}
