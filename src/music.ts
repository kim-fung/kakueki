const BEAT = 0.92;
const BEATS_PER_CHORD = 8;

/** Slow chord loops in D, as MIDI notes with the bass first. */
const LOOPS = [
  [[43, 59, 62, 66, 69], [45, 57, 61, 64, 71], [42, 57, 61, 64, 69], [47, 59, 62, 66, 69]],
  [[43, 59, 62, 66, 69], [42, 57, 61, 64, 69], [40, 55, 59, 62, 66], [45, 57, 62, 64, 71]],
  [[47, 57, 62, 66, 69], [43, 57, 59, 62, 66], [38, 57, 61, 66, 69], [45, 59, 61, 64, 69]],
];
/** Five-note scale, so any melody sits comfortably over any chord. */
const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86];

const pitch = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Quiet, endless music made up as it goes along. */
export class Music {
  private ctx: AudioContext;
  private bus: GainNode;
  private tone: BiquadFilterNode;
  private playing = false;
  private nextBeat = 0;
  private beat = 0;
  private loop = 0;
  private step = 4;
  /** Beats left before the melody rests or returns. */
  private phrase = 0;
  private singing = false;

  constructor(ctx: AudioContext, output: AudioNode, room: AudioBuffer) {
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(output);
    const reverb = ctx.createConvolver();
    reverb.buffer = room;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.bus.connect(reverb).connect(wet).connect(output);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = "lowpass";
    this.tone.frequency.value = 1100;
    this.tone.connect(this.bus);
  }

  setPlaying(playing: boolean) {
    if (playing === this.playing) return;
    this.playing = playing;
    const now = this.ctx.currentTime;
    this.bus.gain.setTargetAtTime(playing ? 0.8 : 0, now, playing ? 1.2 : 0.35);
    if (playing) this.nextBeat = Math.max(this.nextBeat, now + 0.2);
  }

  /** Writes the next beat or two. Call every frame. */
  update() {
    if (!this.playing) return;
    const now = this.ctx.currentTime;
    if (this.nextBeat < now) this.nextBeat = now + 0.05;
    while (this.nextBeat < now + 0.6) {
      this.play(this.nextBeat);
      this.nextBeat += BEAT;
      this.beat++;
    }
  }

  private play(time: number) {
    const bar = Math.floor(this.beat / BEATS_PER_CHORD);
    if (this.beat % (BEATS_PER_CHORD * 8) === 0) this.loop = Math.floor(Math.random() * LOOPS.length);
    const [bass, ...chord] = LOOPS[this.loop][bar % 4];
    if (this.beat % BEATS_PER_CHORD === 0) {
      const length = BEATS_PER_CHORD * BEAT;
      this.pad(bass, time, length, 0.13, "sine");
      for (const note of chord) this.pad(note, time, length, 0.032, "triangle");
    }
    if (this.beat % BEATS_PER_CHORD === 4) this.pluck(bass + 12, time, 0.06);

    if (this.phrase-- <= 0) {
      this.singing = !this.singing;
      this.phrase = this.singing ? 7 + Math.floor(Math.random() * 9) : 3 + Math.floor(Math.random() * 6);
    }
    if (!this.singing) return;
    for (const half of [0, 0.5]) {
      if (Math.random() > (half ? 0.32 : 0.62)) continue;
      this.step += Math.floor(Math.random() * 5) - 2;
      this.step = Math.min(Math.max(this.step, 0), SCALE.length - 1);
      // A little unevenness sounds more like hands than a machine
      const late = Math.random() * 0.03;
      this.pluck(SCALE[this.step], time + half * BEAT + late, 0.05 + Math.random() * 0.035);
    }
  }

  private pad(note: number, time: number, length: number, volume: number, type: OscillatorType) {
    for (const detune of [-5, 5]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = pitch(note);
      osc.detune.value = detune;
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(volume, time + 2.4);
      gain.gain.setValueAtTime(volume, time + length - 0.8);
      gain.gain.linearRampToValueAtTime(0, time + length + 2.4);
      osc.connect(gain).connect(this.tone);
      osc.start(time);
      osc.stop(time + length + 2.5);
    }
  }

  /** A soft plucked string. */
  private pluck(note: number, time: number, volume: number) {
    for (const [multiple, share, length] of [[1, 1, 2.6], [2, 0.32, 1.3], [3.01, 0.12, 0.5]]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = pitch(note) * multiple;
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(volume * share, time + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
      osc.connect(gain).connect(this.bus);
      osc.start(time);
      osc.stop(time + length);
    }
  }
}
