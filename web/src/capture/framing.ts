/**
 * Turns what the camera sees into directions for someone who can't see the screen.
 * The phone is assumed to be held flat above the paper, its top pointing away.
 */
import type { Detection } from './detect';
import { distance, type Quad } from './geometry';

export type Cue =
  | 'dark' | 'search' | 'left' | 'right' | 'forward' | 'back'
  | 'raise' | 'lower' | 'level' | 'twist_left' | 'twist_right' | 'still' | 'ready';

export type Assessment = {
  cue: Cue;
  /** Where the paper is: -1 far left, 1 far right. */
  pan: number;
  /** 0 far away, 1 close enough. */
  closeness: number;
  /** 0 nothing right, 1 ready to capture. */
  quality: number;
};

/** `previous` is the quad from the last frame; `size` is the frame's size in pixels. */
export function assess(
  detection: Detection,
  previous: Quad | null,
  size: { width: number; height: number },
): Assessment {
  const { brightness, page } = detection;
  const result = (cue: Cue, pan = 0, closeness = 0, quality = 0): Assessment => ({ cue, pan, closeness, quality });

  if (brightness < 25) return result('dark');
  if (!page) return result(brightness < 45 ? 'dark' : 'search');

  const { touches, centre, area, quad } = page;
  const pan = Math.max(-1, Math.min(1, (centre.x - 0.5) * 3));
  const closeness = Math.max(0, Math.min(1, area / 0.45));
  const at = (cue: Cue, quality: number) => result(cue, pan, closeness, quality);

  // Paper running off the picture: move towards it.
  if ((touches.left && touches.right) || (touches.top && touches.bottom) || area > 0.92) return at('raise', 0.3);
  if (touches.left) return result('left', -1, closeness, 0.2);
  if (touches.right) return result('right', 1, closeness, 0.2);
  if (touches.top) return at('forward', 0.2);
  if (touches.bottom) return at('back', 0.2);

  if (centre.x < 0.37) return at('left', 0.4);
  if (centre.x > 0.63) return at('right', 0.4);
  if (centre.y < 0.37) return at('forward', 0.4);
  if (centre.y > 0.63) return at('back', 0.4);
  if (area < 0.28) return at('lower', 0.5);
  if (!quad) return at('search', 0.3);

  const [tl, tr, br, bl] = quad;
  const ratio = (a: number, b: number) => Math.min(a, b) / Math.max(a, b);
  if (ratio(distance(tl, tr), distance(bl, br)) < 0.82 || ratio(distance(tl, bl), distance(tr, br)) < 0.82) {
    return at('level', 0.6);
  }

  // Tilt of the top edge, ignoring whole quarter turns.
  const degrees = (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI;
  const twist = ((((degrees + 45) % 90) + 90) % 90) - 45;
  if (twist > 25) return at('twist_right', 0.7);
  if (twist < -25) return at('twist_left', 0.7);

  const moved = previous
    ? Math.max(...quad.map((p, i) => distance(p, previous[i]!))) / Math.max(size.width, size.height)
    : 1;
  return moved > 0.025 ? at('still', 0.85) : at('ready', 1);
}

export const GOOD_FRAMES_NEEDED = 10;

export type Guidance = {
  /** Words to say now, if any. */
  say: Cue | null;
  capture: boolean;
  tone: { pan: number; pitch: number; everyMs: number };
};

/** Decides when to speak, how to beep, and when the picture is good enough. */
export function createGuide() {
  let good = 0;
  let lastCue: Cue | null = null;
  let lastSaid = -Infinity;

  return (assessment: Assessment, now: number): Guidance => {
    good = assessment.cue === 'ready' ? good + 1 : 0;
    // "still" and "ready" both mean "hold it there", so don't say it twice.
    const words: Cue = assessment.cue === 'ready' ? 'still' : assessment.cue;
    const due = now - lastSaid > (words === lastCue ? 3000 : 1300);
    if (due) { lastCue = words; lastSaid = now; }
    return {
      say: due ? words : null,
      capture: good >= GOOD_FRAMES_NEEDED,
      tone: {
        pan: assessment.pan,
        pitch: 330 + 550 * assessment.closeness,
        everyMs: 900 - 700 * assessment.quality,
      },
    };
  };
}
