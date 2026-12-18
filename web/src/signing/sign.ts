/** From one video frame to "which way should the tip move". */
import { detectPage } from '../capture/detect';
import { assess, type Cue } from '../capture/framing';
import type { Quad } from '../capture/geometry';
import { resize, shrink, type Gray } from '../capture/image';
import { prepareTemplate } from '../capture/match';
import type { Box } from '../types';
import { acquire, follow, FOLLOW, type Placement } from './register';
import { findTip, prepareReference } from './tip';

export type SignView =
  /** Still looking for the whole page. */
  | { state: 'finding'; cue: Cue }
  /** The page is followed; nothing is on it yet. */
  | { state: 'no_tip' }
  /** Centimetres the tip has to move: `right` and `down` the page. */
  | { state: 'tip'; right: number; down: number; inside: boolean };

/** A4. */
const PAGE_CM = { width: 21, height: 29.7 };
/** Frames the page may be missed before it is looked for afresh. */
const PATIENCE = 4;

/** Where a signature starts: a little in from the left of the box, half way down. */
export function signingSpot(box: Box) {
  return { x: box.x + Math.min(box.w * 0.2, 1.5 / PAGE_CM.width), y: box.y + box.h / 2 };
}

function prepare({ page, box }: { page: Gray; box: Box }) {
  return {
    template: prepareTemplate(resize(page, FOLLOW.width, FOLLOW.height)),
    reference: prepareReference(page),
    spot: signingSpot(box),
    half: { x: 1.2, y: Math.max(0.8, (box.h * PAGE_CM.height) / 2) },
  };
}

/** `page` is a form as printed; `box` its signature box, as fractions of the page. */
export function createSigner(forms: { page: Gray; box: Box }[]) {
  const known = forms.map(prepare);
  let form = known[0]!;
  let placement: Placement | null = null;
  let missed = 0;
  let previous: Quad | null = null;

  return (grey: Gray, white: Gray): SignView => {
    if (placement) {
      const next = follow(grey, form.template, placement);
      if (next) {
        placement = next;
        missed = 0;
      } else if (++missed > PATIENCE) {
        placement = null;
      }
    }
    if (!placement) {
      // The one used last is tried first.
      for (const candidate of [form, ...known.filter((k) => k !== form)]) {
        placement = acquire(grey, white, candidate.template);
        if (placement) {
          form = candidate;
          break;
        }
      }
      missed = 0;
    }
    if (!placement) {
      const { image } = shrink(white, 320);
      const detection = detectPage(image);
      const { cue } = assess(detection, previous, image);
      previous = detection.page?.quad ?? null;
      return { state: 'finding', cue: cue === 'ready' ? 'still' : cue };
    }

    const tip = findTip(white, placement, form.reference);
    if (!tip) return { state: 'no_tip' };
    const { spot, half } = form;
    const right = (spot.x - tip.x / FOLLOW.width) * PAGE_CM.width;
    const down = (spot.y - tip.y / FOLLOW.height) * PAGE_CM.height;
    return { state: 'tip', right, down, inside: Math.abs(right) <= half.x && Math.abs(down) <= half.y };
  };
}
