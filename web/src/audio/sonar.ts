/** Repeating beeps that come from the side the page is on (clearest with headphones). */
import { audioContext } from './context';

export type Tone = { pan: number; pitch: number; everyMs: number };
export type Sonar = {
  /** Null stops the beeping. */
  set(tone: Tone | null): void;
  shutter(): void;
};

export function createSonar(): Sonar {
  let tone: Tone | null = null;
  let timer: number | undefined;

  const beep = (pitch: number, pan: number, seconds: number, level: number) => {
    const ctx = audioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const panner = new PannerNode(ctx, {
      panningModel: 'HRTF',
      positionX: pan * 3,
      positionZ: -1,
      rolloffFactor: 0, // position gives direction only, never loudness
    });
    osc.frequency.value = pitch;
    gain.gain.setValueAtTime(level, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + seconds);
    osc.connect(gain).connect(panner).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + seconds);
  };

  const ping = () => {
    if (!tone) return;
    beep(tone.pitch, tone.pan, 0.09, 0.22);
    timer = window.setTimeout(ping, tone.everyMs);
  };

  return {
    set: (next) => {
      tone = next;
      if (!next) {
        clearTimeout(timer);
        timer = undefined;
      } else if (timer === undefined) ping();
    },
    shutter: () => {
      beep(1320, 0, 0.12, 0.25);
      setTimeout(() => beep(990, 0, 0.16, 0.25), 110);
    },
  };
}
