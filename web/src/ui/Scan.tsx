import { useEffect, useRef, useState } from 'react';
import { createSonar } from '../audio/sonar';
import type { Speaker } from '../audio/tts';
import { openCamera, type Camera } from '../capture/camera';
import { loadScanner, type Scanner } from '../capture/client';
import type { KnownForm, ScanOutcome } from '../capture/protocol';
import { runScan } from '../capture/scan';

type Props = {
  /** The blank forms we know, to compare against. */
  forms: KnownForm[];
  speaker: Speaker;
  intro: string;
  /** The scanner still holds the photo; whoever takes it must close it. */
  onOutcome(outcome: ScanOutcome, ms: number, scanner: Scanner): void;
  onError(message: string): void;
};

/** The camera screen. The whole big button is the tap-to-capture target. */
export function Scan(props: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const tapped = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const [direction, setDirection] = useState('Starting the camera…');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const sonar = createSonar();
    let finished = false;
    let camera: Camera | undefined;
    let scanner: Scanner | undefined;
    let lock: { release(): Promise<void> } | undefined;
    const release = () => {
      sonar.set(null);
      camera?.close();
      scanner?.close();
      void lock?.release().catch(() => {});
    };

    void (async () => {
      const { forms, speaker, intro } = latest.current;
      try {
        const started = performance.now();
        camera = await openCamera(video.current!);
        if (signal.aborted) return release();
        scanner = await loadScanner(forms);
        if (signal.aborted) return release();
        // Keep the screen on while the user is lining up the page.
        lock = await navigator.wakeLock?.request('screen').catch(() => undefined);

        const outcome = await runScan(
          {
            say: speaker.speak,
            show: setDirection,
            frame: camera.frame,
            assess: scanner.assess,
            still: camera.still,
            process: scanner.process,
            tone: sonar.set,
            shutter: sonar.shutter,
            takeNow: () => {
              const was = tapped.current;
              tapped.current = false;
              return was;
            },
            wait: (ms) => new Promise((done) => setTimeout(done, ms)),
            now: () => performance.now(),
          },
          signal,
          intro,
        );
        const kept = outcome && !signal.aborted ? scanner : undefined;
        if (kept) scanner = undefined; // handed on, so not closed here
        release();
        finished = true;
        if (outcome && kept) latest.current.onOutcome(outcome, Math.round(performance.now() - started), kept);
      } catch (error) {
        release();
        finished = true;
        if (!signal.aborted) latest.current.onError(error instanceof Error ? error.message : String(error));
      }
    })();

    return () => {
      controller.abort();
      // Don't cut off whatever is said about the result.
      if (!finished) latest.current.speaker.stop();
      release();
    };
  }, []);

  return (
    <section className="scan">
      <p className="prompt" aria-live={latest.current.speaker.voiceName ? 'off' : 'assertive'}>{direction}</p>
      <button autoFocus className="primary shoot" onClick={() => { tapped.current = true; }}>Take the picture now</button>
      <video ref={video} aria-label="Camera view" />
    </section>
  );
}
