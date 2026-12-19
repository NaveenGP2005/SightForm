/** Amazon Rekognition as the page's text reader, and the decoding of the upload. */
import { DetectTextCommand, RekognitionClient } from '@aws-sdk/client-rekognition';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { fromRgba, type Gray } from '../../web/src/capture/image';
import { readPage, type Line, type Ocr } from '../shared/reader';
import { imageSize } from './image';

/** The straightened page is 1654x2339; anything much larger is not from our app. */
const MAX_PIXELS = 12_000_000;

export function decode(bytes: Uint8Array): Gray {
  const size = imageSize(bytes);
  if (!size || size.width * size.height > MAX_PIXELS) throw new Error('not a page image');
  const { data, width, height } =
    size.type === 'image/png' ? PNG.sync.read(Buffer.from(bytes)) : jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
  return fromRgba(data, width, height);
}

function encode(picture: Gray): Uint8Array {
  const data = Buffer.alloc(picture.width * picture.height * 4);
  for (let i = 0, j = 0; i < picture.data.length; i++, j += 4) {
    data[j] = data[j + 1] = data[j + 2] = picture.data[i]!;
    data[j + 3] = 255;
  }
  return jpeg.encode({ data, width: picture.width, height: picture.height }, 95).data;
}

/** Textract's place in the compile step, filled by Rekognition and our line finder. */
export const rekognitionReader = (ocr: Ocr = rekognition()) => (image: Uint8Array) => readPage(decode(image), ocr);

export function rekognition(client = new RekognitionClient({ region: process.env.AWS_REGION ?? 'ap-south-1' })): Ocr {
  return async (picture) => {
    const reply = await client.send(new DetectTextCommand({ Image: { Bytes: encode(picture) } }));
    const found = reply.TextDetections ?? [];
    return found
      .filter((d) => d.Type === 'LINE' && d.Geometry?.BoundingBox)
      .map((d): Line => {
        const b = d.Geometry!.BoundingBox!;
        return {
          text: d.DetectedText ?? '',
          confidence: d.Confidence ?? 0,
          box: { x: b.Left!, y: b.Top!, w: b.Width!, h: b.Height! },
          words: found.filter((w) => w.Type === 'WORD' && w.ParentId === d.Id).map((w) => ({ text: w.DetectedText ?? '', confidence: w.Confidence ?? 0 })),
        };
      });
  };
}
