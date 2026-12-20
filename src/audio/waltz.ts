/**
 * A synthesized oom-pah-pah accompaniment: a bass note on one and soft
 * chords on two and three, scheduled against the dancers' own beat clock.
 */

// Semitones above the tonic (D) for each bar's chord: I I IV V V V7 I I.
const PROGRESSION: { root: number; chord: number[] }[] = [
  { root: 0, chord: [4, 7, 12] },
  { root: 0, chord: [4, 7, 12] },
  { root: 5, chord: [9, 12, 17] },
  { root: 7, chord: [11, 14, 19] },
  { root: 7, chord: [11, 14, 19] },
  { root: 7, chord: [11, 14, 17] },
  { root: 0, chord: [4, 7, 12] },
  { root: 0, chord: [4, 7, 12] },
];
const TONIC = 146.83; // D3
/** How far ahead of the beat clock notes are scheduled, in beats. */
const LOOKAHEAD = 0.5;

const frequency = (semitones: number) => TONIC * 2 ** (semitones / 12);

export class WaltzBand {
  private context?: AudioContext;
  private output?: GainNode;
  /** The last whole beat that has been scheduled. */
  private scheduled = -Infinity;
  enabled = true;

  /** Call from a user gesture: browsers only start audio after one. */
  wake(): void {
    if (!this.context) {
      // iOS plays Web Audio as ambient sound, muted by the silent switch.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';
      this.context = new AudioContext();
      this.output = this.context.createGain();
      this.output.gain.value = 0.22;
      this.output.connect(this.context.destination);
    }
    void this.context.resume();
  }

  /** Forget what was scheduled, after a pause or a jump. */
  reset(): void {
    this.scheduled = -Infinity;
  }

  /** Schedule the beats about to be reached and before `until`. `beatsPerSecond` includes playback speed. */
  update(beat: number, beatsPerSecond: number, until = Infinity): void {
    const ctx = this.context;
    if (!ctx || !this.enabled || ctx.state !== 'running') return;
    if (this.scheduled === -Infinity) this.scheduled = Math.ceil(beat - 1e-6) - 1;
    while (this.scheduled + 1 <= beat + LOOKAHEAD && this.scheduled + 1 < until) {
      const next = ++this.scheduled;
      const at = ctx.currentTime + Math.max(0, (next - beat) / beatsPerSecond);
      this.play(next, at, 1 / beatsPerSecond);
    }
  }

  private play(beat: number, at: number, beatLength: number): void {
    const bar = PROGRESSION[Math.floor(beat / 3) % PROGRESSION.length]!;
    if (beat % 3 === 0) {
      this.note(frequency(bar.root - 12), at, beatLength * 1.6, 0.9, 'triangle');
      this.note(frequency(bar.root), at, beatLength * 1.2, 0.25, 'sine');
    } else {
      // The second beat leans a little, the third lifts lighter.
      const level = beat % 3 === 1 ? 0.3 : 0.24;
      for (const step of bar.chord) this.note(frequency(step), at, beatLength * 0.45, level, 'triangle');
    }
  }

  private note(hz: number, at: number, length: number, level: number, type: OscillatorType): void {
    const ctx = this.context!;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.value = hz;
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(level, at + 0.012);
    env.gain.exponentialRampToValueAtTime(0.001, at + length);
    osc.connect(env).connect(this.output!);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}
