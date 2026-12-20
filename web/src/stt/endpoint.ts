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

/** The room's noise is the quietest moment in this long. */
const NOISE_WINDOW_MS = 2500;
/** Until this much has been heard, the room is assumed to be quiet. */
const LEARN_MS = 400;
/** Anything this far below the person's own voice is background. */
const OF_VOICE = 0.15;

/** Some laptop microphones are very faint, so this is low. The room's own noise raises it. */
const FAINTEST = 0.004;

export class Endpointer {
  private frames: { samples: Float32Array; rms: number }[] = [];
  private preRoll: { samples: Float32Array; rms: number }[] = [];
  private recent: number[] = [];
  private peak = 0;
  private elapsed = 0;
  private quiet = 0;
  private spoken = 0;
  private speaking = false;
  private readonly o: Required<EndpointOptions>;

  constructor(options: EndpointOptions) {
    this.o = { silenceMs: 1100, noSpeechMs: 8000, maxMs: 15000, preRollMs: 300, minSpeechMs: 120, ...options };
  }

  push(samples: Float32Array): EndpointState {
    const ms = (samples.length / this.o.sampleRate) * 1000;
    let sum = 0;
    for (const s of samples) sum += s * s;
    const rms = Math.sqrt(sum / samples.length);
    this.elapsed += ms;

    // A fan or a television never falls silent, so "quiet" is judged against what the room does.
    this.recent.push(rms);
    while (this.recent.length * ms > NOISE_WINDOW_MS) this.recent.shift();
    let floor = Math.min(...this.recent);
    if (this.elapsed < LEARN_MS) floor = Math.min(floor, 0.003);
    const threshold = () => Math.max(FAINTEST, floor * 2.5, this.peak * OF_VOICE);
    const loud = rms > threshold();
    // Fades, so one bang doesn't make the rest of the answer count as quiet.
    this.peak = Math.max(loud ? rms : 0, this.peak * 0.997);

    if (!this.speaking) {
      this.preRoll.push({ samples, rms });
      while (this.preRoll.length > 1 && this.preRoll.length * ms > this.o.preRollMs) this.preRoll.shift();
      if (loud) {
        this.speaking = true;
        this.frames = [...this.preRoll];
        this.quiet = 0;
        this.spoken = ms;
      }
      return !this.speaking && this.elapsed >= this.o.noSpeechMs ? 'silent' : this.speaking ? 'speaking' : 'waiting';
    }

    this.frames.push({ samples, rms });
    this.spoken += ms;
    if (loud) this.quiet = 0; else this.quiet += ms;
    if (this.quiet < this.o.silenceMs && this.spoken < this.o.maxMs) return 'speaking';

    // Judged again with what is now known about the room: was any of it a voice?
    const least = Math.max(FAINTEST, floor * 2.5);
    if (this.frames.filter((f) => f.rms > least).length * ms >= this.o.minSpeechMs) return 'done';
    // A click, a bump or the room itself: go back to waiting.
    this.speaking = false;
    this.frames = [];
    this.preRoll = [];
    this.peak = 0;
    return this.elapsed >= this.o.noSpeechMs ? 'silent' : 'waiting';
  }

  /** What has been said so far; empty if nothing has. */
  audio(): Float32Array {
    const out = new Float32Array(this.frames.reduce((n, f) => n + f.samples.length, 0));
    let at = 0;
    for (const f of this.frames) { out.set(f.samples, at); at += f.samples.length; }
    return out;
  }
}

/** Turn a faint recording up, which the recogniser needs. Loud ones are left alone. */
export function boost(audio: Float32Array, target = 0.5, most = 20): Float32Array {
  let peak = 0;
  for (const s of audio) peak = Math.max(peak, Math.abs(s));
  if (!peak || peak >= target) return audio;
  const gain = Math.min(most, target / peak);
  return audio.map((s) => s * gain);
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
