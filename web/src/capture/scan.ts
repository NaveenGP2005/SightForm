/**
 * The conversation that gets a blind user to a good photo: guide, capture, check,
 * and try again if the picture was no good. No browser APIs, so it can be tested.
 */
import type { Tone } from '../audio/sonar';
import { S } from '../interview/strings';
import { createGuide, type Assessment } from './framing';
import type { Frame, ScanOutcome } from './protocol';

export type ScanIO = {
  say(text: string): Promise<void>;
  /** Show the current direction on screen. */
  show(text: string): void;
  /** Null until the camera has a picture. */
  frame(): Frame | null;
  assess(frame: Frame): Promise<Assessment>;
  still(usePhoto: boolean): Promise<ImageBitmap>;
  process(photo: ImageBitmap): Promise<ScanOutcome>;
  tone(tone: Tone | null): void;
  shutter(): void;
  /** True once if the user asked to take the picture now. */
  takeNow(): boolean;
  wait(ms: number): Promise<void>;
  now(): number;
};

export const HINT_AFTER_MS = 20_000;

/** Returns the verdict on the first usable photo, or null if aborted. */
export async function runScan(io: ScanIO, signal: AbortSignal, intro: string): Promise<ScanOutcome | null> {
  const tell = (text: string) => {
    io.show(text);
    return io.say(text);
  };
  await tell(intro);

  for (let attempt = 0; !signal.aborted; attempt++) {
    const guide = createGuide();
    const started = io.now();
    let speaking = false;
    let hinted = false;
    // Directions are dropped, not queued, while one is still being spoken.
    const direct = (text: string) => {
      io.show(text);
      if (speaking) return false;
      speaking = true;
      void io.say(text).finally(() => { speaking = false; });
      return true;
    };

    while (!signal.aborted) {
      if (io.takeNow()) break;
      const frame = io.frame();
      if (frame) {
        const { say, capture, tone } = guide(await io.assess(frame), io.now());
        if (signal.aborted) break;
        io.tone(tone);
        if (capture) break;
        if (!hinted && io.now() - started > HINT_AFTER_MS) hinted = direct(S.scan.tapHint);
        else if (say) direct(S.scan.cue[say]);
      }
      await io.wait(50);
    }

    io.tone(null);
    if (signal.aborted) return null;
    io.shutter();
    // Every second attempt uses the video picture, in case the photo mode is the problem.
    const photo = await io.still(attempt % 2 === 0);
    io.show(S.scan.checking);
    void io.say(S.scan.checking);
    const outcome = await io.process(photo);
    if (signal.aborted) return null;

    if (outcome.status === 'no_page') await tell(S.scan.noPage);
    else if (outcome.status === 'blurry') await tell(S.scan.blurry);
    else {
      // A new form is talked about by whoever handles it next.
      if (outcome.status !== 'new_form') {
        await tell({ blank: S.scan.blank, written: S.scan.written, unknown_form: S.scan.unknown }[outcome.status]);
      }
      return outcome;
    }
  }
  return null;
}
