/**
 * Plays the recordings made when a blank form was read (its questions and trap
 * warnings, spoken by Amazon Polly). Everything else, including every answer
 * read back, is spoken by the phone's own voice and leaves nothing behind.
 */
import type { Speaker } from './tts';

export type Recordings = ReadonlyMap<string, Blob>; // keyed by the exact sentence

type Player = { play(): Promise<void>; pause(): void; onended: (() => void) | null; onerror: (() => void) | null };

export function withRecordings(
  device: Speaker,
  recordings: () => Recordings | undefined,
  open: (audio: Blob) => Player = (audio) => new Audio(URL.createObjectURL(audio)) as unknown as Player,
): Speaker {
  let halt: (() => void) | undefined;
  const stop = () => {
    halt?.();
    device.stop();
  };
  return {
    voiceName: device.voiceName,
    stop,
    speak: async (text) => {
      stop();
      const recording = recordings()?.get(text);
      if (!recording) return device.speak(text);
      const player = open(recording);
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
      if (!played) await device.speak(text);
    },
  };
}
