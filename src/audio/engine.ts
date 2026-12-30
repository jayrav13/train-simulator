/** Makes the running sounds of the train out of oscillators and noise. `mix.ts` decides how loud and how high. */
import { RUNNING, type Mix, type Running, type Strike } from './mix';

/** A five-note horn: D#, F#, G#, B, D#, the published tuning of the Nathan K5LA */
export const HORN = [311, 370, 415, 494, 622];
/** How loud each is at most. Alarms must still stand out: `Sounds` also turns the train down for them. */
const VOLUME: Record<Running, number> = {
  motor: 0.16, inverter: 0.09, hum: 0.2, fans: 0.2, roll: 0.85, roar: 1.1, sing: 0.36, wind: 0.4, air: 0.55, squeal: 0.08, flange: 0.07,
  compressor: 0.36, sand: 0.22, rain: 0.22, horn: 0.62,
};
const STRIKES = 2.6;
/** Seconds for a change to be mostly done */
const GLIDE = 0.05;

interface Voice {
  set: (loud: number, t: number) => void;
  tune: (hz: number, t: number) => void;
}

/** Noise with as much low as high sound in it, like most real rumbles (Paul Kellet's filter) */
function pink(data: Float32Array) {
  let [a, b, c] = [0, 0, 0];
  for (let i = 0; i < data.length; i++) {
    const w = Math.random() * 2 - 1;
    a = 0.99765 * a + w * 0.099046;
    b = 0.963 * b + w * 0.2965164;
    c = 0.57 * c + w * 1.0526913;
    data[i] = (a + b + c + w * 0.1848) * 0.2;
  }
}
function white(data: Float32Array) {
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
}

export class Engine {
  private readonly voices: Record<Running, Voice>;
  private readonly pan: StereoPannerNode;
  /** Echo from the surroundings, and how much of everything goes there */
  private readonly echo: GainNode;
  private readonly spill: GainNode;
  /** Turns with the wheels */
  private readonly wheel: OscillatorNode;
  private readonly white: AudioBuffer;
  private readonly pink: AudioBuffer;
  /** Slow, uneven changes, about four a second */
  private readonly wander: AudioBufferSourceNode;
  private quiet = true;

  constructor(private readonly ctx: BaseAudioContext, private readonly out: AudioNode) {
    this.pan = ctx.createStereoPanner();
    this.pan.connect(out);
    this.white = this.buffer(4, 1, white);
    this.pink = this.buffer(6, 1, pink);

    const room = ctx.createConvolver();
    room.buffer = this.buffer(2, 2, (data) => {
      let smooth = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / ctx.sampleRate;
        // Duller the longer it lasts; the first echoes come from about 10 m away.
        smooth += (Math.random() * 2 - 1 - smooth) * (0.15 + 0.6 * Math.exp(-t * 5));
        data[i] = t < 0.03 ? 0 : smooth * Math.exp(-t * 3.2);
      }
    });
    this.echo = ctx.createGain();
    this.echo.connect(room).connect(out);
    this.spill = ctx.createGain();
    this.spill.gain.value = 0.03;
    this.pan.connect(this.spill).connect(this.echo);

    this.wheel = ctx.createOscillator();
    this.wheel.frequency.value = 0.1;
    this.wheel.start();
    this.wander = ctx.createBufferSource();
    this.wander.buffer = this.buffer(8, 1, (data) => {
      const every = ctx.sampleRate / 4;
      const points = Array.from({ length: Math.ceil(data.length / every) }, () => Math.random() * 2 - 1);
      for (let i = 0; i < data.length; i++) {
        const k = Math.floor(i / every);
        const ease = (1 - Math.cos(Math.PI * (i / every - k))) / 2;
        data[i] = points[k] + (points[(k + 1) % points.length] - points[k]) * ease;
      }
    });
    this.wander.loop = true;
    this.wander.start();

    this.voices = {
      // Smooth tones only: buzzing ones that climb with speed sound like a car's engine.
      motor: this.tones([['sine', 1], ['sine', 1.007], ['sine', 2.01]], 1500, 0, 0.25),
      inverter: this.tones([['sine', 1], ['sine', 1.012], ['triangle', 2]], 1400, 0, 0.2),
      hum: this.tones([['sine', 1], ['sine', 2], ['triangle', 0.5]], 600),
      fans: this.fans(),
      roll: this.hiss({ noise: this.pink, type: 'lowpass', hz: 120, q: 0.7, uneven: 0.3, wide: true }),
      roar: this.hiss({ noise: this.pink, type: 'bandpass', hz: 400, q: 0.6, uneven: 0.25, beat: 0.18, wide: true }),
      sing: this.hiss({ noise: this.white, type: 'bandpass', hz: 2000, q: 1.6, uneven: 0.35, beat: 0.12, wide: true }),
      wind: this.hiss({ noise: this.pink, type: 'bandpass', hz: 700, q: 0.5, uneven: 0.45, wide: true }),
      air: this.hiss({ noise: this.white, type: 'bandpass', hz: 3200, q: 0.6 }),
      squeal: this.tones([['sine', 1], ['sine', 1.51], ['sine', 1.007]], 8000, 7),
      flange: this.tones([['sine', 1], ['sine', 1.34], ['triangle', 2.02]], 7000, 11, 0.35),
      compressor: this.tones([['sawtooth', 1], ['triangle', 2.03], ['triangle', 3]], 320, 9),
      sand: this.hiss({ noise: this.white, type: 'highpass', hz: 4500, q: 0.5 }),
      rain: this.hiss({ noise: this.white, type: 'highpass', hz: 2600, q: 0.3, uneven: 0.15, wide: true }),
      horn: this.horn(),
    };
  }

  private buffer(seconds: number, channels: number, fill: (data: Float32Array) => void) {
    const b = this.ctx.createBuffer(channels, this.ctx.sampleRate * seconds, this.ctx.sampleRate);
    for (let c = 0; c < channels; c++) fill(b.getChannelData(c));
    return b;
  }

  private gain(value: number, to?: AudioNode | AudioParam) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    if (to instanceof AudioParam) g.connect(to);
    else if (to) g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, hz: number, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }

  private voice(tune: Voice['tune']): { gain: GainNode; voice: Voice } {
    const gain = this.gain(0, this.pan);
    return { gain, voice: { tune, set: (loud, t) => { gain.gain.setTargetAtTime(loud, t, GLIDE); } } };
  }

  /** Oscillators at multiples of one pitch. `flutter` wavers the loudness that many times a second; `uneven` at random. */
  private tones(parts: [OscillatorType, number][], cut: number, flutter = 0, uneven = 0): Voice {
    const { ctx } = this;
    const all = parts.map(([type, times], i) => {
      const o = ctx.createOscillator();
      o.type = type;
      const g = this.gain(1 / (i + 1));
      o.connect(g);
      o.start();
      return { o, g, times };
    });
    const { gain, voice } = this.voice((hz, t) => {
      for (const { o, times } of all) o.frequency.setTargetAtTime(Math.max(hz, 1) * times, t, GLIDE);
    });
    const filter = this.filter('lowpass', cut);
    const body = this.gain(0.7, gain);
    filter.connect(body);
    for (const { g } of all) g.connect(filter);
    if (flutter) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = flutter;
      lfo.connect(this.gain(0.3, body.gain));
      lfo.start();
    }
    if (uneven) this.wander.connect(this.gain(uneven, body.gain));
    return voice;
  }

  private source(buffer: AudioBuffer) {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.start(0, Math.random() * buffer.duration);
    return s;
  }

  /** Filtered noise. `beat` is how much it pulses with the wheels, and `wide` makes left and right differ. */
  private hiss({ noise, type, hz, q, uneven = 0, beat = 0, wide = false }: {
    noise: AudioBuffer; type: BiquadFilterType; hz: number; q: number; uneven?: number; beat?: number; wide?: boolean;
  }): Voice {
    const sides = wide ? [-0.7, 0.7] : [0];
    const filters = sides.map(() => this.filter(type, hz, q));
    const { gain, voice } = this.voice((to, t) => { if (to) for (const f of filters) f.frequency.setTargetAtTime(to, t, 0.15); });
    const body = this.gain(wide ? 0.7 : 1, gain);
    filters.forEach((f, i) => {
      const p = this.ctx.createStereoPanner();
      p.pan.value = sides[i];
      this.source(noise).connect(f).connect(p).connect(body);
    });
    if (uneven) this.wander.connect(this.gain(uneven, body.gain));
    if (beat) this.wheel.connect(this.gain(beat, body.gain));
    return voice;
  }

  /** Air pushed by blades: a rush, and a soft note at the rate the blades pass. */
  private fans(): Voice {
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    const rush = this.filter('bandpass', 500, 0.8);
    const { gain, voice } = this.voice((hz, t) => {
      o.frequency.setTargetAtTime(hz, t, 0.1);
      rush.frequency.setTargetAtTime(hz * 3.2, t, 0.1);
    });
    o.connect(this.gain(0.22, gain));
    o.start();
    this.source(this.pink).connect(rush).connect(gain);
    return voice;
  }

  private horn(): Voice {
    const { ctx } = this;
    const gain = this.gain(1, this.pan);
    gain.connect(this.gain(0.5, this.echo));
    const filter = this.filter('lowpass', 3600);
    const bark = this.filter('peaking', 1250, 0.8);
    bark.gain.value = 5;
    // Air horns are driven so hard that the wave folds, which makes them brassy.
    const edge = ctx.createWaveShaper();
    edge.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 2.2) / Math.tanh(2.2));
    edge.connect(bark).connect(filter).connect(gain);
    const bells = HORN.map((hz, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const cents = [-5, 4, -3, 6, 2][i];
      const g = this.gain(0, edge);
      o.detune.value = cents;
      o.connect(g);
      o.start();
      return { o, g, hz, cents };
    });
    const breath = this.gain(0, filter);
    this.source(this.white).connect(breath);
    let was = 0;
    return {
      tune: (pitch, t) => { if (pitch) for (const { o, hz } of bells) o.frequency.setTargetAtTime(hz * pitch, t, 0.03); },
      set: (loud, t) => {
        if (loud === was) return;
        const start = !was && loud > 0;
        if (loud) gain.gain.setTargetAtTime(loud, t, start ? 0.001 : GLIDE);
        // Each bell speaks in its own time, a little flat until the air is up, and sags as it is shut off.
        if (start || !loud) bells.forEach(({ o, g, cents }, i) => {
          const at = t + (start ? [0.02, 0, 0.045, 0.03, 0.06][i] : i * 0.008);
          g.gain.setTargetAtTime(start ? 0.2 : 0, at, start ? 0.04 : 0.05);
          if (start) o.detune.setValueAtTime(cents - 90, t);
          o.detune.setTargetAtTime(start ? cents : cents - 70, at, start ? 0.05 : 0.08);
        });
        breath.gain.setTargetAtTime(loud ? 0.05 : 0, t, 0.05);
        was = loud;
      },
    };
  }

  /** `null` fades everything out. */
  play(mix: Mix | null, t = this.ctx.currentTime) {
    if (!mix) {
      if (!this.quiet) for (const k of RUNNING) this.voices[k].set(0, t);
      this.quiet = true;
      return;
    }
    this.quiet = false;
    this.pan.pan.setTargetAtTime(mix.pan, t, 0.1);
    this.spill.gain.setTargetAtTime(mix.under ? 0.3 : 0.03, t, 0.05);
    this.wheel.frequency.setTargetAtTime(Math.max(mix.wheel, 0.1), t, 0.1);
    for (const k of RUNNING) {
      const { loud, hz } = mix.levels[k];
      this.voices[k].set(loud * VOLUME[k], t);
      this.voices[k].tune(hz, t);
    }
    for (const s of mix.strikes) this.strike(s, t + s.after);
  }

  /** One short sound: sine tones that die away together for bells and knocks, or a burst of air. */
  private strike({ kind, loud, pan }: Strike, t: number) {
    const { ctx } = this;
    const out = this.gain(STRIKES);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    out.connect(panner).connect(this.out);
    panner.connect(this.gain(kind === 'puff' ? 0.05 : 0.2, this.echo));
    const fade = (share: number, length: number, rise = 0.002) => {
      const g = this.gain(0, out);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(loud * share, t + rise);
      g.gain.exponentialRampToValueAtTime(Math.max(loud * share, 1e-4) / 1000, t + length);
      return g;
    };
    const ring = (hz: number, length: number, share: number, bend = 1) => {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(hz * bend, t);
      if (bend !== 1) o.frequency.exponentialRampToValueAtTime(hz, t + 0.02);
      o.connect(fade(share, length));
      o.start(t);
      o.stop(t + length);
      return o;
    };
    const burst = (noise: AudioBuffer, hz: number, length: number, share: number, rise?: number) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.connect(this.filter('bandpass', hz, 0.6)).connect(fade(share, length, rise));
      s.start(t, Math.random() * (noise.duration - length), length);
      return s;
    };
    const last: AudioScheduledSourceNode = {
      joint: () => { burst(this.pink, 900, 0.04, 0.35); ring(310, 0.05, 0.07, 1.6); return ring(95, 0.1, 0.22, 1.5); },
      coupler: () => { burst(this.pink, 600, 0.09, 0.4); ring(190, 0.1, 0.12, 1.7); return ring(62, 0.25, 0.3, 1.5); },
      bell: () => { ring(2790, 0.2, 0.015); ring(1960, 0.35, 0.03); ring(1290, 0.6, 0.05); return ring(705, 1.1, 0.09); },
      crossing: () => { ring(3150, 0.16, 0.02); return ring(1480, 0.34, 0.07); },
      puff: () => burst(this.white, 2600, 0.35, 0.09, 0.02),
      blowoff: () => burst(this.white, 1900, 0.8, 0.2, 0.01),
    }[kind]();
    last.onended = () => { out.disconnect(); panner.disconnect(); };
  }
}
