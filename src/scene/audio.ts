/**
 * Procedural Web Audio synthesizer for realistic cricket SFX:
 * leather-on-willow crack, clay pitch bounce thud, timber stump rattle,
 * crowd roar swell, and subtle umpiring chimes. Zero external audio files.
 */
export class CricketAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private master?: GainNode;
  private volume = 0.75;
  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  private muted = false;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      this.buildNoiseBuffer();
      const crowd = this.ctx.createBufferSource();
      crowd.buffer = this.noiseBuffer;
      crowd.loop = true;
      const stadium = this.ctx.createBiquadFilter();
      stadium.type = 'bandpass';
      stadium.frequency.value = 580;
      const bed = this.ctx.createGain();
      bed.gain.value = 0.038;
      crowd.connect(stadium).connect(bed).connect(this.master);
      crowd.start();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.setVolume(this.volume);
  }

  isMuted(): boolean {
    return this.muted;
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  footstep(z: number) {
    if (!this.ctx || !this.master || this.muted || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const thump = ctx.createBufferSource();
    thump.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.29, ctx.currentTime);
    level.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime + 0.11);
    const pan = ctx.createPanner();
    pan.refDistance = 8;
    pan.positionZ.value = z;
    pan.positionX.value = 0.7;
    thump.connect(filter).connect(level).connect(pan).connect(this.master);
    thump.start();
    thump.stop(ctx.currentTime + 0.12);
  }

  playBatHit(quality: number): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pitchVar = 0.94 + Math.random() * 0.12;

    // Sharp woody resonant body
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = quality > 0.7 ? 270 : 420;
    osc.frequency.setValueAtTime(baseFreq * pitchVar, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.085);

    const oscGain = this.ctx.createGain();
    const vol = Math.min(0.65, 0.22 + quality * 0.42);
    oscGain.gain.setValueAtTime(vol, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(oscGain).connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.1);

    // High leather-on-wood transient crack
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime((quality > 0.7 ? 1650 : 2800) * pitchVar, now);
    filter.Q.value = quality > 0.7 ? 1.8 : 3.2;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(vol * 0.85, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    noise.connect(filter).connect(nGain).connect(this.master!);
    noise.start(now);
    noise.stop(now + 0.065);
  }

  playPitchBounce(strength = 0.5): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145 * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.06);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.min(0.28, strength * 0.25), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain).connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /**
   * Iconic rattling wooden ash stumps & bails clatter.
   */
  playStumpRattle(): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const hits = [0, 0.045, 0.095, 0.17, 0.24];
    hits.forEach((delay, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      const freq = 520 + idx * 110 + Math.random() * 90;
      osc.frequency.setValueAtTime(freq, now + delay);
      osc.frequency.exponentialRampToValueAtTime(220, now + delay + 0.045);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 950;
      filter.Q.value = 2.4;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.26 * (1 - idx * 0.14), now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.05);

      osc.connect(filter).connect(gain).connect(this.master!);
      osc.start(now + delay);
      osc.stop(now + delay + 0.06);
    });
  }

  /**
   * Stadium crowd cheer crescendo for 4s, 6s, and Wickets.
   */
  playCrowdRoar(intensity: 'boundary' | 'wicket' | 'applause'): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const duration = intensity === 'applause' ? 1.1 : 2.6;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(intensity === 'wicket' ? 880 : 1080, now);
    filter.frequency.linearRampToValueAtTime(intensity === 'wicket' ? 1420 : 1280, now + duration * 0.35);
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    const peak = intensity === 'applause' ? 0.09 : 0.22;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter).connect(gain).connect(this.master!);
    src.start(now);
    src.stop(now + duration + 0.05);
  }

  playWhoosh(): void {
    if (this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1180, now + 0.14);
    filter.Q.value = 2.0;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    src.connect(filter).connect(gain).connect(this.master!);
    src.start(now);
    src.stop(now + 0.2);
  }

  dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
