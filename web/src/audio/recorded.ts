/**
 * Plays the recordings made when a blank form was read (its questions and trap
 * warnings, spoken by Amazon Polly). Everything else, including every answer
 * read back, is spoken by the phone's own voice and leaves nothing behind.
 */
import type { Speaker } from './tts';

export type Recordings = ReadonlyMap<string, Blob>; // keyed by the exact sentence

type Player = { play(): Promise<void>; pause(): void; playbackRate?: number; src?: string; onended: (() => void) | null; onerror: (() => void) | null };

export function withRecordings(
  device: Speaker,
  recordings: () => Recordings | undefined,
  open: (audio: Blob) => Player = (audio) => new Audio(URL.createObjectURL(audio)) as unknown as Player,
): Speaker {
  let halt: (() => void) | undefined;
  let speed = 1;
  const stop = () => {
    halt?.();
    device.stop();
  };
  return {
    voiceName: device.voiceName,
    stop,
    setRate: (rate) => {
      speed = rate;
      device.setRate?.(rate);
    },
    speak: async (text) => {
      stop();
      const recording = recordings()?.get(text);
      if (!recording) return device.speak(text);
      const player = open(recording);
      player.playbackRate = speed;
      const played = await new Promise<boolean>((done) => {
        halt = () => {
          player.pause();
          done(true);
        };
        player.onended = () => done(true);
        player.onerror = () => done(false);
        player.play().catch(() => done(false));
      });
      halt = undefined;
      if (player.src?.startsWith('blob:')) URL.revokeObjectURL(player.src);
      if (!played) await device.speak(text);
    },
  };
}
