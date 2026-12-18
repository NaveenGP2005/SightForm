/** Everything that happens to the captured photo, from raw pixels to a verdict. */
import type { Blueprint } from '../types';
import { checkBlank, clearEdges, type BlankReport } from './blank';
import { detectPage } from './detect';
import { homography, multiply, type Quad } from './geometry';
import { flatten, shrink, warp, whitenOffPaper, type Gray } from './image';
import { align, corners, findOrientation, sharpness, type Template } from './match';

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
function findPaper(white: Gray): Quad | null {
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
