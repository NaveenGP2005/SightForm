/** The back camera: small frames for guidance, one large photo for the form. */
import type { Frame } from './protocol';

const GUIDE_SIDE = 320;
const PHOTO_SIDE = 3200;

type PhotoTaker = { takePhoto(settings?: { fillLightMode: 'off' }): Promise<Blob> };
type PhotoTakerClass = new (track: MediaStreamTrack) => PhotoTaker;

export type Camera = {
  /** The video picture, shrunk so its longer side is at most `side`. */
  frame(side?: number): Frame | null;
  /** `usePhoto` asks the camera for a full photo; otherwise the video picture is used. */
  still(usePhoto: boolean): Promise<ImageBitmap>;
  close(): void;
};

export async function openCamera(video: HTMLVideoElement): Promise<Camera> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play();

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const photo = async (): Promise<ImageBitmap | null> => {
    const Taker = (window as unknown as { ImageCapture?: PhotoTakerClass }).ImageCapture;
    const track = stream.getVideoTracks()[0];
    if (!Taker || !track) return null;
    try {
      const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow camera')), 4000));
      const taker = new Taker(track);
      // No flash (it glares on paper), unless the camera rejects that setting.
      const shot = taker.takePhoto({ fillLightMode: 'off' }).catch(() => taker.takePhoto());
      const bitmap = await createImageBitmap(await Promise.race([shot, timeout]));
      const side = Math.max(bitmap.width, bitmap.height);
      if (side < Math.max(video.videoWidth, video.videoHeight)) return null;
      if (side <= PHOTO_SIDE) return bitmap;
      const small = await createImageBitmap(bitmap, {
        resizeWidth: Math.round((bitmap.width * PHOTO_SIDE) / side),
        resizeHeight: Math.round((bitmap.height * PHOTO_SIDE) / side),
        resizeQuality: 'high',
      });
      bitmap.close();
      return small;
    } catch {
      return null; // fall back to the video picture
    }
  };

  return {
    frame: (side = GUIDE_SIDE) => {
      const { videoWidth, videoHeight } = video;
      if (!videoWidth) return null;
      const scale = Math.min(1, side / Math.max(videoWidth, videoHeight));
      canvas.width = Math.round(videoWidth * scale);
      canvas.height = Math.round(videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return { width, height, data: data.buffer };
    },
    still: async (usePhoto) => (usePhoto ? await photo() : null) ?? createImageBitmap(video),
    close: () => {
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    },
  };
}
