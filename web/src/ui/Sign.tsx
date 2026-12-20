import { useEffect, useRef, useState } from 'react';
import { createSonar } from '../audio/sonar';
import type { Speaker } from '../audio/tts';
import { openCamera, type Camera } from '../capture/camera';
import type { SignForm, Signer } from '../signing/client';
import { runSigning } from '../signing/run';

/** Large enough to follow the page's print. */
const FRAME_SIDE = 1280;

type Props = {
  /** The forms that may be in front of the camera. */
  forms: SignForm[];
  /** Already started; the caller closes it. */
  signer: Signer;
  speaker: Speaker;
  onClose(): void;
  onError(message: string): void;
};

/** Guides a finger or pen tip to the signature box. Nothing is saved or sent. */
export function Sign(props: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const [direction, setDirection] = useState('Starting the camera…');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const sonar = createSonar();
    let camera: Camera | undefined;
    let lock: { release(): Promise<void> } | undefined;
    const release = () => {
      sonar.set(null);
      camera?.close();
      void lock?.release().catch(() => {});
    };

    void (async () => {
      const { forms, signer, speaker } = latest.current;
      try {
        camera = await openCamera(video.current!);
        if (signal.aborted) return release();
        await signer.load(forms);
        if (signal.aborted) return release();
        lock = await navigator.wakeLock?.request('screen').catch(() => undefined);
        await runSigning(
          {
            say: speaker.speak,
            show: setDirection,
            frame: () => camera!.frame(FRAME_SIDE),
            look: signer.look,
            tone: sonar.set,
            wait: (ms) => new Promise((done) => setTimeout(done, ms)),
            now: () => performance.now(),
          },
          signal,
        );
      } catch (error) {
        release();
        if (!signal.aborted) latest.current.onError(error instanceof Error ? error.message : String(error));
      }
    })();

    return () => {
      controller.abort();
      latest.current.speaker.stop();
      release();
    };
  }, []);

  return (
    <section className="scan">
      <p className="prompt" aria-live={latest.current.speaker.voiceName ? 'off' : 'assertive'}>{direction}</p>
      <button autoFocus className="primary shoot" onClick={() => latest.current.onClose()}>I am done signing</button>
      <video ref={video} aria-label="Camera view" />
    </section>
  );
}
