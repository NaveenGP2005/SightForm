/** Measures speed and accuracy of on-device speech recognition on this phone. */
import { useRef, useState } from 'react';
import { audioContext, earcon } from '../audio/context';
import { parseDate, parseDigits, parseName, parseSpelling, parseYesNo, parseCommand } from '../interview/normalise';
import { loadTranscriber, type Transcriber } from '../stt/client';
import { openMic, type Mic } from '../stt/mic';
import { MAX_SPELL_MS, MODELS, PAUSE_MS } from './config';
import { cacheForOffline } from './setup';

type Item = { show: string; want: string; parse: (heard: string) => string | null };

const digits = (show: string): Item => ({ show, want: show.replace(/\D/g, ''), parse: parseDigits });
const ITEMS: Item[] = [
  digits('4 7 1 9'),
  digits('0 3 5 8'),
  digits('6 2 2 0'),
  digits('1 2 3 4 5 6 7 8 9 0 1 2'),
  digits('9 0 0 0 0 1 2 3 4 5'),
  digits('5 0 1 0 0 2 3 4 5 6 7 8'),
  { show: 'yes', want: 'yes', parse: parseYesNo },
  { show: 'skip', want: 'skip', parse: parseCommand },
  { show: '5 March 1952', want: '05/03/1952', parse: (t) => parseDate(t) },
  { show: 'Shanta Devi', want: 'Shanta Devi', parse: parseName },
  {
    show: 'N for Nagpur, A for apple, V for van, E for elephant, E for elephant, N for Nagpur',
    want: 'Naveen',
    parse: (t) => parseSpelling(t),
  },
];

type Row = { show: string; heard: string; ok: boolean; ms: number; seconds: number };

export function SpeechTest() {
  const [model, setModel] = useState(MODELS[0]!);
  const [status, setStatus] = useState('Choose a model and load it.');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const tools = useRef<{ mic: Mic; stt: Transcriber }>(undefined);
  const [ready, setReady] = useState(false);
  const item = ITEMS[rows.length];

  const load = async () => {
    setBusy(true);
    setReady(false);
    setRows([]);
    try {
      audioContext();
      tools.current?.stt.close();
      tools.current?.mic.close();
      await cacheForOffline(model, (p) => setStatus(`Downloading ${model}: ${p}%`));
      setStatus('Loading…');
      const started = performance.now();
      tools.current = { mic: await openMic(), stt: await loadTranscriber(model) };
      setStatus(`Loaded in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
      setReady(true);
    } catch (e) {
      setStatus(String(e));
    }
    setBusy(false);
  };

  const record = async () => {
    const { mic, stt } = tools.current!;
    setBusy(true);
    await earcon('listen');
    setStatus('Speak now…');
    const spelled = item!.show.includes(' for ');
    const expect = spelled ? 'spell' : /^[\d ]+$/.test(item!.show) ? 'digits' : /^(yes|skip)$/.test(item!.show) ? 'yesno' : 'text';
    const audio = await mic.capture(undefined, PAUSE_MS[expect], spelled ? MAX_SPELL_MS : undefined);
    if (!audio) setStatus('Nothing heard. Try again.');
    else {
      setStatus('Recognising…');
      const { text, ms } = await stt.transcribe(audio);
      setRows((old) => [...old, { show: item!.show, heard: text, ok: item!.parse(text) === item!.want, ms, seconds: audio.length / 16000 }]);
      setStatus('');
    }
    setBusy(false);
  };

  const average = rows.length ? Math.round(rows.reduce((n, r) => n + r.ms, 0) / rows.length) : 0;
  const summary =
    `${model} · ${rows.filter((r) => r.ok).length}/${rows.length} correct · average ${average} ms · ` +
    `cores ${navigator.hardwareConcurrency} · multi-thread ${crossOriginIsolated ? 'on' : 'off'}`;

  return (
    <main>
      <header><h1>Speech test</h1><p>Read each line aloud. Nothing leaves this device.</p></header>
      <div className="row">
        <select value={model} onChange={(e) => { setModel(e.target.value); setReady(false); }}>
          {MODELS.map((m) => <option key={m}>{m}</option>)}
        </select>
        <button onClick={() => void load()} disabled={busy}>Load</button>
      </div>
      <p className="status" role="status">{status}</p>
      {ready && item && (
        <section className="talk">
          <p className="hint">Line {rows.length + 1} of {ITEMS.length}</p>
          <p className="prompt">{item.show}</p>
          <button className="primary big" onClick={() => void record()} disabled={busy}>🎤 Record</button>
        </section>
      )}
      {rows.length > 0 && <p><strong>{summary}</strong></p>}
      <ul className="log">
        {rows.map((r, i) => (
          <li key={i} className={r.ok ? 'allow' : 'deny'}>
            <b>{r.ok ? 'OK' : 'WRONG'}</b> {r.show} → “{r.heard}” · {r.ms} ms for {r.seconds.toFixed(1)} s of audio
          </li>
        ))}
      </ul>
      <a href="/">Back</a>
    </main>
  );
}
