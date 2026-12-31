import type { EventId } from "./events.ts";
import type { HornId } from "./collection.ts";
import type { TrainId } from "./fleet.ts";
import { Music } from "./music.ts";

interface Voice {
  type: OscillatorType;
  base: number;
  /** Extra pitch for each metre per second. */
  slope: number;
  volume: number;
  joints: number;
  horn: [frequency: number, delay: number, length: number][];
  /** Sound of the horn, if it isn't a plain one. */
  tone?: OscillatorType;
  /** How loud the engine is when it isn't pulling. */
  idle?: number;
  /** Metres between puffs of steam. */
  chuff?: number;
}

const VOICES: Record<TrainId, Voice> = {
  local: { type: "sawtooth", base: 60, slope: 34, volume: 1, joints: 1, horn: [[311, 0, 0.7], [370, 0, 0.7]] },
  express: { type: "sawtooth", base: 90, slope: 40, volume: 0.8, joints: 0.7, horn: [[523, 0, 0.3], [659, 0.22, 0.3], [784, 0.44, 0.3], [1047, 0.66, 0.7]], tone: "triangle" },
  bullet: { type: "sawtooth", base: 150, slope: 46, volume: 0.5, joints: 0.35, horn: [[392, 0, 0.9], [494, 0, 0.9], [587, 0.02, 0.9]] },
  commuter: { type: "sawtooth", base: 110, slope: 37, volume: 0.6, joints: 0.7, horn: [[440, 0, 0.8], [554, 0, 0.8]], tone: "triangle" },
  metro: { type: "triangle", base: 66, slope: 41, volume: 1.7, joints: 1.1, horn: [[370, 0, 0.6], [466, 0, 0.6]] },
  railcar: { type: "sawtooth", base: 34, slope: 3.2, volume: 1.7, joints: 1.2, horn: [[349, 0, 0.9], [440, 0.03, 0.9]], idle: 0.02 },
  steam: { type: "sine", base: 40, slope: 0, volume: 0, joints: 1.4, horn: [[466, 0, 0.3], [587, 0, 0.3], [466, 0.42, 1.5], [587, 0.42, 1.5], [698, 0.45, 1.4]], tone: "sine", chuff: 1.26 },
  sleeper: { type: "square", base: 48, slope: 11, volume: 0.75, joints: 1.2, horn: [[277, 0, 1.3], [330, 0.05, 1.3], [415, 0.1, 1.2]] },
};
/** Horns that can be earned, which fit any train. */
const HORNS: Record<HornId, { notes: Voice["horn"]; type: OscillatorType }> = {
  melody: { type: "triangle", notes: [[659, 0, 0.24], [784, 0.17, 0.24], [988, 0.34, 0.24], [1319, 0.51, 0.3], [1175, 0.72, 0.24], [988, 0.89, 0.24], [1319, 1.06, 0.9], [988, 1.06, 0.9]] },
  whistle: { type: "sine", notes: [[523, 0, 0.35], [659, 0, 0.35], [784, 0.02, 0.35], [523, 0.5, 1.7], [659, 0.5, 1.7], [784, 0.52, 1.7], [932, 0.54, 1.6]] },
  // A deep note with the uneven overtones of bronze, each fading at its own pace
  bell: { type: "sine", notes: [[131, 0, 4.2], [262, 0, 3], [313, 0.01, 2.4], [393, 0.01, 1.5], [529, 0, 0.9], [703, 0, 0.4]] },
  // Don, don, dodon-don
  drum: { type: "triangle", notes: [0, 0.38, 0.76, 0.9, 1.14].flatMap((at) => [[92, at, 0.34], [61, at, 0.5], [184, at, 0.07]] as Voice["horn"]) },
};
/** The express motors climb a short scale as they pull away. */
const SCALE = [175, 196, 220, 233, 262, 294, 330, 349];

export class TrainAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private effects?: GainNode;
  private motor?: OscillatorNode;
  private motorGain?: GainNode;
  private rollGain?: GainNode;
  private rollFilter?: BiquadFilterNode;
  private rainGain?: GainNode;
  private echo?: GainNode;
  private hollow?: GainNode;
  private seaGain?: GainNode;
  private chuffGain?: GainNode;
  private lastChuff = 0;
  private music?: Music;
  private musicWanted = false;
  private lastJoint = 0;
  private nextCall = 0;
  private lastBell = 0;
  muted = false;
  private voice = VOICES.local;
  private special?: HornId;

  /** Must be called from a click or key press, or browsers keep the sound blocked. */
  /** Browsers only allow sound straight after a tap or key press. Starting quietly then lets it be heard later on. */
  start(quiet = false) {
    if (this.ctx && this.master) {
      void this.ctx.resume();
      this.master.gain.setTargetAtTime(quiet || this.muted ? 0 : 0.5, this.ctx.currentTime, 0.03);
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = quiet || this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);
    this.effects = ctx.createGain();
    this.effects.connect(this.master);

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
    const chuffFilter = ctx.createBiquadFilter();
    chuffFilter.type = "bandpass";
    chuffFilter.frequency.value = 540;
    chuffFilter.Q.value = 0.6;
    this.chuffGain = ctx.createGain();
    this.chuffGain.gain.value = 0;
    noise.connect(chuffFilter).connect(this.chuffGain).connect(this.effects);

    // Everything also feeds an echo that is only heard in tunnels
    const reverb = ctx.createConvolver();
    const seconds = 2.4;
    const impulse = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const tail = impulse.getChannelData(channel);
      for (let i = 0; i < tail.length; i++) tail[i] = (Math.random() * 2 - 1) * (1 - i / tail.length) ** 3;
    }
    reverb.buffer = impulse;
    this.echo = ctx.createGain();
    this.echo.gain.value = 0;
    for (const source of [this.rollGain, this.motorGain, this.effects]) source.connect(reverb);
    reverb.connect(this.echo).connect(this.master);

    // Steel bridges ring underneath the train
    const ring = ctx.createBiquadFilter();
    ring.type = "bandpass";
    ring.frequency.value = 170;
    ring.Q.value = 5;
    this.hollow = ctx.createGain();
    this.hollow.gain.value = 0;
    noise.connect(ring).connect(this.hollow).connect(this.master);

    const seaFilter = ctx.createBiquadFilter();
    seaFilter.type = "lowpass";
    seaFilter.frequency.value = 620;
    this.seaGain = ctx.createGain();
    this.seaGain.gain.value = 0;
    noise.connect(seaFilter).connect(this.seaGain).connect(this.master);

    this.music = new Music(ctx, this.master, impulse);
    this.music.setPlaying(this.musicWanted);
  }

  setTrain(id: TrainId) {
    this.voice = VOICES[id];
  }

  /** Swaps the train's own horn for one that was earned. */
  setHorn(id?: HornId) {
    this.special = id;
  }

  setMusic(playing: boolean) {
    this.musicWanted = playing;
    this.music?.setPlaying(playing);
  }

  suspend() {
    void this.ctx?.suspend();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.03);
  }

  update(position: number, velocity: number, notch: number, around: { crossing: boolean; rain: number; tunnel: boolean; bridge: boolean; sea: boolean }) {
    if (!this.ctx || !this.motor || !this.motorGain || !this.rollGain || !this.rollFilter) return;
    const now = this.ctx.currentTime;
    this.rainGain?.gain.setTargetAtTime(around.tunnel ? 0 : around.rain * 0.07, now, 0.3);
    // Waves break one after another, never quite evenly
    const swell = 0.5 + 0.5 * Math.sin(now * 0.75 + Math.sin(now * 0.21) * 1.6);
    this.seaGain?.gain.setTargetAtTime(around.sea && !around.tunnel ? 0.035 + 0.13 * swell ** 2 : 0, now, 0.3);
    this.music?.update();
    const pace = Math.min(velocity / 18, 1);
    this.echo?.gain.setTargetAtTime(around.tunnel ? 0.55 : 0, now, around.tunnel ? 0.15 : 0.4);
    this.hollow?.gain.setTargetAtTime(around.bridge ? pace * 0.9 : 0, now, 0.12);
    const working = velocity > 0.2 && notch !== 0;
    const { voice } = this;
    const step = Math.floor(velocity / 0.8);
    const singing = voice === VOICES.express && notch > 0 && step < SCALE.length;
    this.motor.type = voice.type;
    // Diesel engines rev with the power lever rather than the wheels
    const revs = voice.idle ? Math.max(notch, 0) * 13 : 0;
    this.motor.frequency.setTargetAtTime(singing ? SCALE[step] : voice.base + revs + velocity * voice.slope, now, singing ? 0.01 : voice.idle ? 0.35 : 0.08);
    this.motorGain.gain.setTargetAtTime((voice.idle ? voice.idle + Math.max(notch, 0) * 0.009 : working ? 0.03 + Math.abs(notch) * 0.008 : 0) * voice.volume, now, 0.15);
    const puff = voice.chuff ? Math.floor(position / voice.chuff) : 0;
    if (this.chuffGain && puff !== this.lastChuff) {
      this.lastChuff = puff;
      const { gain } = this.chuffGain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(notch > 0 ? 0.3 + notch * 0.12 : 0.07, now);
      gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.32, 1.15 / Math.max(velocity, 1)));
    }
    this.rollFilter.frequency.setTargetAtTime(150 + velocity * 35, now, 0.1);
    this.rollGain.gain.setTargetAtTime(pace * (around.tunnel ? 0.42 : 0.3), now, 0.1);

    const joint = Math.floor(position / 25);
    if (joint !== this.lastJoint) {
      this.lastJoint = joint;
      const gap = Math.min(2.1 / Math.max(velocity, 1), 0.5);
      this.tone(95, 0, 0.06, 0.16 * voice.joints, "triangle");
      this.tone(85, gap, 0.06, 0.13 * voice.joints, "triangle");
    }
    if (around.crossing && now - this.lastBell > 0.5) {
      this.lastBell = now;
      this.tone(690, 0, 0.3, 0.05, "triangle");
    }
  }

  horn() {
    if (this.special) {
      const { notes, type } = HORNS[this.special];
      for (const [frequency, delay, length] of notes) this.tone(frequency, delay, length, 0.14, type);
      return;
    }
    const { horn, tone = "sawtooth" } = this.voice;
    for (const [frequency, delay, length] of horn) this.tone(frequency, delay, length, 0.13, tone);
  }

  /** A distant thump that arrives a little after the flash. */
  firework() {
    this.tone(62, 0.9, 0.7, 0.2, "sine");
    this.tone(41, 0.93, 0.9, 0.16, "triangle");
  }

  /** What can be heard outside during an event at night: a temple bell far away at New Year, and crickets under the harvest moon. */
  evening(event: EventId | undefined, near: boolean) {
    if (!this.ctx || !near || (event !== "newyear" && event !== "tsukimi")) return;
    const now = this.ctx.currentTime;
    if (now < this.nextCall) return;
    if (event === "newyear") {
      this.nextCall = now + 13;
      for (const [frequency, delay, length] of HORNS.bell.notes) this.tone(frequency * 0.75, delay, length * 1.4, 0.035, "sine");
    } else {
      this.nextCall = now + 1.6 + Math.random() * 1.8;
      const pitch = 3900 + Math.random() * 500;
      for (let i = 0; i < 9; i++) this.tone(pitch, i * 0.055, 0.045, 0.006, "sine");
    }
  }

  chime(notes: number[]) {
    notes.forEach((n, i) => this.tone(n, i * 0.18, 0.5, 0.12, "sine"));
  }

  click() {
    this.tone(1500, 0, 0.025, 0.05, "square");
  }

  private tone(frequency: number, delay: number, length: number, volume: number, type: OscillatorType) {
    if (!this.ctx || !this.effects) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(this.effects);
    osc.start(t);
    osc.stop(t + length);
  }
}
