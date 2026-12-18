/** Decides from loudness alone when the person has started and finished speaking. */
export type EndpointOptions = {
  sampleRate: number;
  silenceMs?: number;
  noSpeechMs?: number;
  maxMs?: number;
  preRollMs?: number;
  minSpeechMs?: number;
};

export type EndpointState = 'waiting' | 'speaking' | 'done' | 'silent';

export class Endpointer {
  private frames: Float32Array[] = [];
  private preRoll: Float32Array[] = [];
  private floor = 0.003;
  private elapsed = 0;
  private voiced = 0;
  private quiet = 0;
  private speaking = false;
  private readonly o: Required<EndpointOptions>;

  constructor(options: EndpointOptions) {
    this.o = { silenceMs: 1100, noSpeechMs: 8000, maxMs: 15000, preRollMs: 300, minSpeechMs: 120, ...options };
  }

  push(frame: Float32Array): EndpointState {
    const ms = (frame.length / this.o.sampleRate) * 1000;
    let sum = 0;
    for (const s of frame) sum += s * s;
    const rms = Math.sqrt(sum / frame.length);
    const loud = rms > Math.max(0.012, this.floor * 3);
    this.elapsed += ms;
    // Track the room's noise while nobody is speaking.
    if (!loud) this.floor = this.floor * 0.95 + rms * 0.05;

    if (!this.speaking) {
      this.preRoll.push(frame);
      while (this.preRoll.length > 1 && this.preRoll.length * ms > this.o.preRollMs) this.preRoll.shift();
      if (loud) {
        this.speaking = true;
        this.frames = [...this.preRoll];
        this.voiced = ms;
        this.quiet = 0;
      }
      return !this.speaking && this.elapsed >= this.o.noSpeechMs ? 'silent' : this.speaking ? 'speaking' : 'waiting';
    }

    this.frames.push(frame);
    if (loud) { this.voiced += ms; this.quiet = 0; } else this.quiet += ms;
    if (this.quiet >= this.o.silenceMs) {
      if (this.voiced >= this.o.minSpeechMs) return 'done';
      // A click or a bump, not speech: go back to waiting.
      this.speaking = false;
      this.frames = [];
      this.preRoll = [];
      return 'waiting';
    }
    return this.elapsed >= this.o.maxMs ? 'done' : 'speaking';
  }

  audio(): Float32Array {
    const out = new Float32Array(this.frames.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const f of this.frames) { out.set(f, at); at += f.length; }
    return out;
  }
}

/** Downsample to the 16 kHz that Whisper expects, averaging to avoid aliasing. */
export function resample(input: Float32Array, from: number, to = 16000): Float32Array {
  if (from === to) return input;
  const step = from / to;
  const out = new Float32Array(Math.floor(input.length / step));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.min(input.length, Math.floor((i + 1) * step)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j]!;
    out[i] = sum / (end - start);
  }
  return out;
}
