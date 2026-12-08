/**
 * Generative ambient hum, synthesised with the Web Audio API.
 * No audio files: a detuned drone on A, a filtered noise bed, a generated
 * reverb tail and sparse pentatonic notes that drift in and out.
 *
 * It also reacts to the particles (see `setMotion`): transitions make the air
 * rush and the drone sag in pitch, the black hole adds a sub rumble, and
 * stirring the particles with the cursor adds a glassy shimmer and sparkles.
 * Every layer eases back to the resting hum when the particles settle.
 */

const ROOT = 55; // A1
const NOTES = [220, 261.63, 293.66, 329.63, 392, 440, 523.25]; // A minor pentatonic

type Voice = { osc: OscillatorNode; lfo: OscillatorNode; detune: number; spread: number };

export type Motion = { transition: number; vortex: number; hole: number; stir: number };

export class Hum {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private wet: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private bins: Uint8Array<ArrayBuffer> | null = null;
  private voices: Voice[] = [];
  private noteTimer: number | null = null;
  private suspendTimer: number | null = null;
  // reactive layers
  private band: BiquadFilterNode | null = null;
  private bedGain: GainNode | null = null;
  private shimmer: BiquadFilterNode | null = null;
  private shimmerGain: GainNode | null = null;
  private rumbleGain: GainNode | null = null;
  private depth = 0;
  private lastSparkle = 0;
  playing = false;

  /** True once the browser actually lets audio play. */
  get running() {
    return this.ctx?.state === "running";
  }

  private build() {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new Ctx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.ratio.value = 6;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.86;
    master.connect(limiter).connect(analyser).connect(ctx.destination);
    this.master = master;
    this.analyser = analyser;
    this.bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    // Generated reverb: stereo noise with an exponential tail.
    const seconds = 4.5;
    const impulse = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
      }
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    wet.connect(reverb).connect(master);
    this.wet = wet;

    // The drone runs through one slow-breathing low-pass.
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    filter.connect(master);
    filter.connect(wet);
    this.filter = filter;

    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.045;
    const sweepDepth = ctx.createGain();
    sweepDepth.gain.value = 140;
    sweep.connect(sweepDepth).connect(filter.detune);
    sweep.start();

    // [ratio to root, wave, level, detune cents, tremolo rate]
    const partials: [number, OscillatorType, number, number, number][] = [
      [1, "sine", 0.34, 0, 0.05],
      [1.5, "sine", 0.16, 3, 0.07],
      [2, "triangle", 0.11, -6, 0.033],
      [2, "triangle", 0.11, 7, 0.041],
      [3, "sine", 0.05, 4, 0.09],
      [4, "sine", 0.03, -3, 0.061],
    ];
    partials.forEach(([ratio, type, level, detune, rate], i) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = ROOT * ratio;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = level;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = level * 0.55;
      lfo.connect(depth).connect(gain.gain);
      osc.connect(gain).connect(filter);
      osc.start();
      lfo.start();
      // alternate voices spread apart in opposite directions when things move
      this.voices.push({ osc, lfo, detune, spread: i % 2 === 0 ? 1 : -1 });
    });

    // Noise: brown-ish, shared by the air bed and the shimmer.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const noise = noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < noise.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      noise[i] = last * 3.5;
    }
    const whiteBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const white = whiteBuffer.getChannelData(0);
    for (let i = 0; i < white.length; i++) white[i] = Math.random() * 2 - 1;

    // Air bed: band-passed so it reads as room air; opens into a rush in transit.
    const bed = ctx.createBufferSource();
    bed.buffer = noiseBuffer;
    bed.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 480;
    band.Q.value = 0.4;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.09;
    bed.connect(band).connect(bedGain).connect(master);
    bedGain.connect(wet);
    bed.start();
    this.band = band;
    this.bedGain = bedGain;

    // Shimmer: thin high band of white noise, silent until the cursor stirs.
    const sh = ctx.createBufferSource();
    sh.buffer = whiteBuffer;
    sh.loop = true;
    const shimmer = ctx.createBiquadFilter();
    shimmer.type = "bandpass";
    shimmer.frequency.value = 4200;
    shimmer.Q.value = 6;
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.value = 0;
    sh.connect(shimmer).connect(shimmerGain);
    shimmerGain.connect(wet);
    shimmerGain.connect(master);
    sh.start();
    this.shimmer = shimmer;
    this.shimmerGain = shimmerGain;

    // Rumble: two close sub sines that beat slowly, for the black hole.
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0;
    const rumbleLp = ctx.createBiquadFilter();
    rumbleLp.type = "lowpass";
    rumbleLp.frequency.value = 120;
    for (const f of [36.7, 38.2]) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      o.connect(rumbleLp);
      o.start();
    }
    const growl = ctx.createOscillator();
    growl.type = "sawtooth";
    growl.frequency.value = 27.5;
    const growlGain = ctx.createGain();
    growlGain.gain.value = 0.25;
    growl.connect(growlGain).connect(rumbleLp);
    growl.start();
    rumbleLp.connect(rumbleGain).connect(master);
    this.rumbleGain = rumbleGain;
  }

  private scheduleNote = () => {
    if (!this.playing || !this.ctx || !this.wet) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freq = NOTES[Math.floor(Math.random() * NOTES.length)];
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 1.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 6.5);
    osc.connect(gain).connect(this.wet);
    osc.start(now);
    osc.stop(now + 7);
    this.noteTimer = window.setTimeout(
      this.scheduleNote,
      3500 + Math.random() * 5500,
    );
  };

  async start() {
    if (!this.ctx) this.build();
    const ctx = this.ctx!;
    if (this.suspendTimer !== null) window.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
    await ctx.resume();
    this.playing = true;
    const g = this.master!.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(0.5, ctx.currentTime + 2.4);
    if (this.noteTimer !== null) window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(this.scheduleNote, 2200);
  }

  stop() {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    this.playing = false;
    if (this.noteTimer !== null) window.clearTimeout(this.noteTimer);
    this.noteTimer = null;
    const g = this.master.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(0, ctx.currentTime + 0.7);
    this.suspendTimer = window.setTimeout(() => {
      if (!this.playing) void ctx.suspend();
    }, 900);
  }

  /** How far down the page we are: 0 at the top, 1 at the bottom. */
  setDepth(progress: number) {
    this.depth = progress;
  }

  /**
   * Follow the particles. Call every frame; with all values at 0 the sound
   * glides back to the resting hum.
   */
  setMotion(m: Motion) {
    const ctx = this.ctx;
    if (!ctx || !this.playing || !this.filter || !this.band || !this.bedGain || !this.shimmer || !this.shimmerGain || !this.rumbleGain) return;
    const t = ctx.currentTime;
    const glide = (p: AudioParam, v: number, tc = 0.18) => p.setTargetAtTime(v, t, tc);
    const { transition: tr, vortex: vx, hole, stir } = m;

    // drone: opens up with depth, transitions and stirring
    glide(this.filter.frequency, 380 + this.depth * 520 + tr * 900 + stir * 320, 0.3);
    glide(this.filter.Q, 0.7 + tr * 3.5 + vx * 2, 0.3);

    // voices sag in pitch into the hole and smear apart while in transit
    for (const v of this.voices) {
      glide(v.osc.detune, v.detune - vx * 220 + v.spread * (tr * 18 + stir * 6), 0.35);
    }

    // air rushes past during a transition, whistles near the hole
    glide(this.band.frequency, 480 + tr * 1700 + vx * 900 + stir * 500, 0.25);
    glide(this.band.Q, 0.4 + tr * 2.2 + vx * 3, 0.25);
    glide(this.bedGain.gain, 0.09 + tr * 0.24 + stir * 0.07, 0.2);

    // glassy shimmer follows the cursor through the particles
    glide(this.shimmer.frequency, 3200 + stir * 3600 + tr * 1200, 0.12);
    glide(this.shimmerGain.gain, stir * 0.05 + tr * 0.012, stir > 0.05 ? 0.06 : 0.35);

    // black hole: sub rumble, a quieter one while parked at contact
    glide(this.rumbleGain.gain, Math.max(vx * 0.55, hole * 0.22), 0.4);

    // sparkles: tiny high notes while particles are being stirred
    const now = performance.now();
    if (stir > 0.12 && now - this.lastSparkle > 70 && Math.random() < stir * 0.35) {
      this.lastSparkle = now;
      this.sparkle(0.4 + stir * 0.6);
    }
  }

  private sparkle(level: number) {
    if (!this.ctx || !this.wet) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = NOTES[Math.floor(Math.random() * NOTES.length)] * (Math.random() < 0.5 ? 4 : 8);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.012 * level, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    osc.connect(gain).connect(pan).connect(this.wet);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  /** A short, quiet tick for hover feedback. */
  tick() {
    if (!this.ctx || !this.wet || !this.playing) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.08);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.03, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain).connect(this.wet);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  /** Fills `out` with band levels in 0..1 and returns the overall level. */
  levels(out: number[]) {
    if (!this.analyser || !this.bins || !this.playing) {
      out.fill(0);
      return 0;
    }
    this.analyser.getByteFrequencyData(this.bins);
    let total = 0;
    for (let i = 0; i < out.length; i++) {
      // The energy sits low, so sample the first bins on a gentle curve.
      const bin = Math.round(1 + i ** 1.6 * 1.4);
      out[i] = this.bins[bin] / 255;
      total += out[i];
    }
    return total / out.length;
  }

  destroy() {
    if (this.noteTimer !== null) window.clearTimeout(this.noteTimer);
    if (this.suspendTimer !== null) window.clearTimeout(this.suspendTimer);
    this.playing = false;
    void this.ctx?.close();
    this.ctx = null;
  }
}
