import { useRef, useState } from 'react';
import { loadSampleForm } from '../api/sample';
import { audioContext } from '../audio/context';
import { createSpeaker, loadVoices, pickVoice, type Speaker } from '../audio/tts';
import type { ScanOutcome } from '../capture/protocol';
import { S } from '../interview/strings';
import type { Blueprint } from '../types';
import { Scan } from './Scan';

type Attempt = { outcome: ScanOutcome; ms: number; url?: string };

/** `?capturetest`: scan again and again, with the numbers needed to tune it. */
export function CaptureTest() {
  const form = useRef<{ blueprint: Blueprint; image: Blob; speaker: Speaker }>(undefined);
  const [scanning, setScanning] = useState(0); // 0 = not scanning; otherwise the attempt number
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [error, setError] = useState('');

  const start = async () => {
    audioContext(); // must be unlocked inside the tap
    setError('');
    try {
      form.current ??= { ...(await loadSampleForm()), speaker: createSpeaker(pickVoice(await loadVoices(), 'en-IN')) };
      setScanning(attempts.length + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const latest = attempts.at(-1);
  return (
    <main>
      <header>
        <h1>Capture test</h1>
        <p>Nothing leaves this device. <a href="./">Back to the app</a></p>
        <p>The printed sample form is recognised; any other page shows as new_form. Nothing is sent from here.</p>
      </header>
      {error && <div className="error" role="alert">{error}</div>}

      {scanning > 0 && form.current ? (
        <Scan
          key={scanning}
          forms={[{ blueprint: form.current.blueprint, image: form.current.image, source: 'builtin' }]}
          speaker={form.current.speaker}
          intro={scanning === 1 ? S.scan.intro : S.scan.again}
          onOutcome={(outcome, ms, scanner) => {
            scanner.close();
            const picture = outcome.image ?? outcome.fresh?.image;
            const url = picture && URL.createObjectURL(picture);
            setAttempts((old) => [...old, { outcome, ms, url }]);
            setScanning(0);
          }}
          onError={(message) => { setError(message); setScanning(0); }}
        />
      ) : (
        <button className="primary big" onClick={() => void start()}>{attempts.length ? 'Scan again' : 'Start scanning'}</button>
      )}

      {attempts.length > 0 && (
        <table className="attempts">
          <thead>
            <tr><th>#</th><th>Result</th><th>Seconds</th><th>Sharp</th><th>Marks</th><th>Written in</th></tr>
          </thead>
          <tbody>
            {attempts.map(({ outcome, ms }, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td data-testid="result">{outcome.status}</td>
                <td>{(ms / 1000).toFixed(1)}</td>
                <td>{outcome.sharp.toFixed(3)}</td>
                <td>{outcome.anchors} anchors, {outcome.report?.extraInk ?? '-'} outside</td>
                <td>{outcome.report?.written.join(', ') || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!scanning && latest?.url && (
        <section className="page">
          <img src={latest.url} alt="Straightened page" />
        </section>
      )}
    </main>
  );
}
