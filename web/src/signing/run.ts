/** The spoken side of signing. No browser APIs, so it can be tested. */
import type { Tone } from '../audio/sonar';
import type { Frame } from '../capture/protocol';
import { S } from '../interview/strings';
import type { SignView } from './sign';

export type SigningIO = {
  say(text: string): Promise<void>;
  show(text: string): void;
  frame(): Frame | null;
  look(frame: Frame): Promise<SignView>;
  tone(tone: Tone | null): void;
  wait(ms: number): Promise<void>;
  now(): number;
};

/** Frames in a row on the spot before saying so. */
const SETTLED = 3;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

export async function runSigning(io: SigningIO, signal: AbortSignal): Promise<void> {
  let speaking = false;
  let said = '';
  let saidAt = -Infinity;
  // Directions are dropped, not queued, while one is still being spoken.
  const tell = (text: string, again = 2500) => {
    io.show(text);
    if (speaking || (text === said && io.now() - saidAt < again)) return false;
    speaking = true;
    said = text;
    saidAt = io.now();
    void io.say(text).finally(() => { speaking = false; });
    return true;
  };

  io.show(S.sign.intro);
  await io.say(S.sign.intro);
  let had = false;
  let settled = 0;
  let arrived = false;
  let recent: { right: number; down: number }[] = [];

  while (!signal.aborted) {
    const frame = io.frame();
    if (!frame) { await io.wait(100); continue; }
    const view = await io.look(frame);
    if (signal.aborted) break;

    if (view.state !== 'tip') {
      recent = [];
      settled = 0;
      arrived = false;
      io.tone(null);
      if (view.state === 'finding') tell(had ? S.sign.lost : S.scan.cue[view.cue], had ? 6000 : 3000);
      else {
        had = true;
        tell(S.sign.found, 9000);
      }
    } else {
      had = true;
      recent = [...recent.slice(-2), view];
      const right = median(recent.map((p) => p.right));
      const down = median(recent.map((p) => p.down));
      const far = Math.hypot(right, down);
      settled = view.inside ? settled + 1 : 0;
      if (settled >= SETTLED) {
        io.tone({ pan: 0, pitch: 880, everyMs: 120 });
        if (!arrived) arrived = tell(S.sign.arrived, 8000);
      } else {
        arrived = false;
        io.tone({ pan: Math.max(-1, Math.min(1, right / 5)), pitch: Math.max(330, 760 - far * 45), everyMs: Math.min(900, 180 + far * 70) });
        tell(view.inside ? S.sign.hold : S.sign.move(right, down));
      }
    }
    await io.wait(60);
  }
  io.tone(null);
}
