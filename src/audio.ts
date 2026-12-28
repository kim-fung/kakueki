export class TrainAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private motor?: OscillatorNode;
  private motorGain?: GainNode;
  private rollGain?: GainNode;
  private rollFilter?: BiquadFilterNode;
  private rainGain?: GainNode;
  private lastJoint = 0;
  private lastBell = 0;
  muted = false;

  /** Must be called from a click or key press, or browsers keep the sound blocked. */
  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    this.motor = ctx.createOscillator();
    this.motor.type = "sawtooth";
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = "lowpass";
    motorFilter.frequency.value = 900;
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motor.connect(motorFilter).connect(this.motorGain).connect(this.master);
    this.motor.start();

    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    this.rollFilter = ctx.createBiquadFilter();
    this.rollFilter.type = "lowpass";
    this.rollGain = ctx.createGain();
    this.rollGain.gain.value = 0;
    noise.connect(this.rollFilter).connect(this.rollGain).connect(this.master);
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 2600;
    rainFilter.Q.value = 0.5;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    noise.connect(rainFilter).connect(this.rainGain).connect(this.master);
    noise.start();
  }

  suspend() {
    void this.ctx?.suspend();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.03);
  }

  update(position: number, velocity: number, notch: number, crossingNear: boolean, raining: boolean) {
    if (!this.ctx || !this.motor || !this.motorGain || !this.rollGain || !this.rollFilter) return;
    const now = this.ctx.currentTime;
    this.rainGain?.gain.setTargetAtTime(raining ? 0.07 : 0, now, 0.3);
    const working = velocity > 0.2 && notch !== 0;
    this.motor.frequency.setTargetAtTime(60 + velocity * 34, now, 0.08);
    this.motorGain.gain.setTargetAtTime(working ? 0.03 + Math.abs(notch) * 0.008 : 0, now, 0.15);
    this.rollFilter.frequency.setTargetAtTime(150 + velocity * 35, now, 0.1);
    this.rollGain.gain.setTargetAtTime(Math.min(velocity / 18, 1) * 0.3, now, 0.1);

    const joint = Math.floor(position / 25);
    if (joint !== this.lastJoint) {
      this.lastJoint = joint;
      const gap = Math.min(2.1 / Math.max(velocity, 1), 0.5);
      this.tone(95, 0, 0.06, 0.16, "triangle");
      this.tone(85, gap, 0.06, 0.13, "triangle");
    }
    if (crossingNear && now - this.lastBell > 0.5) {
      this.lastBell = now;
      this.tone(690, 0, 0.3, 0.05, "triangle");
    }
  }

  horn() {
    this.tone(311, 0, 0.7, 0.13, "sawtooth");
    this.tone(370, 0, 0.7, 0.13, "sawtooth");
  }

  chime(notes: number[]) {
    notes.forEach((n, i) => this.tone(n, i * 0.18, 0.5, 0.12, "sine"));
  }

  click() {
    this.tone(1500, 0, 0.025, 0.05, "square");
  }

  private tone(frequency: number, delay: number, length: number, volume: number, type: OscillatorType) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + length);
  }
}
