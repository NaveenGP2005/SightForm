/** Everything that happens to the captured photo, from raw pixels to a verdict. */
import type { Blueprint } from '../types';
import { checkBlank, clearEdges, type BlankReport } from './blank';
import { detectPage } from './detect';
import { distance, homography, multiply, rotateQuad, type Quad } from './geometry';
import { flatten, shrink, warp, whitenOffPaper, type Gray } from './image';
import { align, corners, findOrientation, sharpness, type Template } from './match';
import { checkNewBlank, clearBorder, crispness, forOrientation, pageSignature, uprightScore, type NewReport } from './newform';

export type CaptureStatus =
  /** No whole sheet of paper in the photo. */
  | 'no_page'
  /** A page, but not the form we know. */
  | 'unknown_form'
  | 'blurry'
  | 'written'
  | 'blank';

export type CaptureResult = {
  status: CaptureStatus;
  /** Straightened, shadow-free page at the blueprint's size (when recognised). */
  page?: Gray;
  report?: BlankReport;
  score: number;
  anchors: number;
  sharp: number;
  ms: number;
};

export const MIN_ROUGH_SCORE = 0.3;
/**
 * Measured on generated photos: faint handwriting is still found down to 0.013
 * and missed from 0.009 down, so anything blurrier than this is retaken.
 */
export const MIN_SHARPNESS = 0.012;

/** The paper's outline in the photo, in photo pixels. */
export function findPaper(white: Gray): Quad | null {
  // A second, smaller size helps when fine detail in the background gets in the way.
  for (const side of [640, 320]) {
    const { image, scale } = shrink(white, side);
    const quad = detectPage(image).page?.quad;
    if (quad) return quad.map((p) => ({ x: p.x * scale, y: p.y * scale })) as Quad;
  }
  return null;
}

/** `white` shows how white each pixel of the photo is; a grey photo serves as its own. */
export function processPhoto(photo: Gray, template: Template, blueprint: Blueprint, white: Gray = photo): CaptureResult {
  const start = performance.now();
  const result = (status: CaptureStatus, extra: Partial<CaptureResult> = {}): CaptureResult => ({
    status, score: 0, anchors: 0, sharp: 0, ms: Math.round(performance.now() - start), ...extra,
  });

  const outline = findPaper(white);
  if (!outline) return result('no_page');

  const { quad, score } = findOrientation(photo, outline, template);
  if (score < MIN_ROUGH_SCORE) return result('unknown_form', { score });

  const { widthPx: width, heightPx: height } = blueprint.page;
  const rough = homography(corners(width, height), quad);
  if (!rough) return result('no_page');
  const straightened = (toPhoto: typeof rough) => whitenOffPaper(flatten(warp(photo, toPhoto, width, height)), toPhoto, outline);
  const aligned = align(straightened(rough), template);
  const inliers = aligned?.inliers.length ?? 0;
  if (!aligned || inliers < Math.max(12, template.anchors.length * 0.45)) {
    return result('unknown_form', { score, anchors: inliers });
  }

  // Straighten once more, directly from the photo, using the fitted alignment.
  const page = straightened(multiply(rough, aligned.correction));
  const ratios = aligned.inliers
    .map(({ anchor }) => sharpness(page, anchor.x, anchor.y) / anchor.detail)
    .sort((a, b) => a - b);
  const sharp = ratios[ratios.length >> 1] ?? 0;
  if (sharp < MIN_SHARPNESS) return result('blurry', { score, anchors: inliers, sharp });

  const report = checkBlank(page, template.page, blueprint);
  return result(report.blank ? 'blank' : 'written', { page: clearEdges(page, template.page), report, score, anchors: inliers, sharp });
}

/** The size a new form is straightened to: A4 at about 200 dots per inch. */
export const NEW_PAGE = { width: 1654, height: 2339 };
/**
 * On generated photos a sharp page measures about 0.1 and a clearly blurred one
 * under 0.015; below this it is retaken, so that AWS can still read the print.
 */
export const MIN_CRISPNESS = 0.02;

export type NewPageResult =
  | { status: 'no_page' | 'blurry'; sharp: number }
  | { status: 'blank' | 'written'; sharp: number; page: Gray; report: NewReport; signature: string };

/**
 * Straightens a page there is no template for. `blueness`, if given, is the
 * photo showing how much bluer than red each pixel is.
 */
export function processNewPhoto(photo: Gray, white: Gray = photo, blueness?: Gray): NewPageResult {
  const outline = findPaper(white);
  if (!outline) return { status: 'no_page', sharp: 0 };
  // Forms are taller than wide: if the sheet lies sideways, turn it.
  const across = distance(outline[0], outline[1]) + distance(outline[3], outline[2]);
  const down = distance(outline[0], outline[3]) + distance(outline[1], outline[2]);
  let turned: Quad = across > down ? rotateQuad(outline, 1) : outline;

  const { width, height } = NEW_PAGE;
  const straighten = (quad: Quad) => {
    const toPhoto = homography(corners(width, height), quad);
    return toPhoto && { toPhoto, page: whitenOffPaper(flatten(warp(photo, toPhoto, width, height)), toPhoto, outline) };
  };
  let flat = straighten(turned);
  if (flat && uprightScore(forOrientation(flat.page)) < 0) {
    turned = rotateQuad(turned, 2);
    flat = straighten(turned);
  }
  if (!flat) return { status: 'no_page', sharp: 0 };

  const sharp = crispness(flat.page);
  if (sharp < MIN_CRISPNESS) return { status: 'blurry', sharp };

  const report = checkNewBlank(flat.page, blueness && warp(blueness, flat.toPhoto, width, height));
  const page = clearBorder(flat.page);
  return { status: report.blank ? 'blank' : 'written', sharp, page, report, signature: pageSignature(page) };
}
