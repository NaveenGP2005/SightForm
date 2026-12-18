import { useCallback, useEffect, useRef, useState } from 'react';
import { compileForm, formAudio, formImage, matchForm } from '../api/blueprint';
import { withRecordings, type Recordings } from '../audio/recorded';
import { loadSampleForm } from '../api/sample';
import { audioContext, earcon } from '../audio/context';
import { createSpeaker, loadVoices, pickVoice, type Speaker } from '../audio/tts';
import type { Scanner } from '../capture/client';
import type { KnownForm, ScanOutcome } from '../capture/protocol';
import { resolveForm } from '../forms/resolve';
import { savedForms, saveForm, type StoredForm } from '../forms/store';
import { runInterview, type DecisionLogEntry, type Expect, type Heard, type InterviewIO } from '../interview/interview';
import { parseCommand, parseYesNo } from '../interview/normalise';
import { S } from '../interview/strings';
import { loadPolicy } from '../policy/browser';
import { createGuard } from '../seal/guard';
import { offlineSupported, swSeal, swStatus, swUnseal } from '../seal/worker-client';
import { renderPage, toPdf } from '../stamp/stamp';
import { loadTranscriber, type Transcriber } from '../stt/client';
import { openMic, type Mic } from '../stt/mic';
import type { Blueprint, Field } from '../types';
import { Vault } from '../vault/vault';
import { cacheForOffline } from './setup';
import { DEFAULT_MODEL, MAX_SPELL_MS, PAUSE_MS } from './config';
import { Scan } from './Scan';
import { Sign } from './Sign';
import { startSigner, type SignForm, type Signer } from '../signing/client';

const guard = createGuard(window);
/** `?typed` answers a scanned form by keyboard, without loading speech recognition. */
const typedOnly = new URLSearchParams(location.search).has('typed');

type Phase = 'start' | 'preparing' | 'scan' | 'asking' | 'rescan' | 'interview' | 'done';
type Waiting = { expect: Expect; answer(text: string): void; typing(): void; listenAgain(): void };
type Session = { vault: Vault; speaker: Speaker; mic?: Mic; stt?: Transcriber; blueprint: Blueprint; image: Blob; forms: KnownForm[]; saved: StoredForm[]; recordings?: Recordings };

const asPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No page image'))), 'image/png'));

async function deviceSpeaker() {
  const voice = pickVoice(await loadVoices(), 'en-IN');
  return { voice, speaker: createSpeaker(voice) };
}

const REASON: Record<string, string> = {
  deny_low_confidence: 'the print is too unclear',
  deny_audit_failed: 'the safety check did not finish',
  deny_trap_unwarned: 'the warning was not read',
  deny_signature: 'only you may sign',
  not_confirmed: 'you did not say yes',
};

export function App() {
  const [phase, setPhase] = useState<Phase>('start');
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState('');
  const [heard, setHeard] = useState('');
  const [warning, setWarning] = useState('');
  const [error, setError] = useState('');
  const [log, setLog] = useState<DecisionLogEntry[]>([]);
  const [current, setCurrent] = useState<Field>();
  const [waiting, setWaiting] = useState<Waiting>();
  const [typed, setTyped] = useState('');
  const [turn, setTurn] = useState(0); // counts questions; also used by the browser tests
  const [sealed, setSealed] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [scans, setScans] = useState(0); // counts scans; each gets a fresh camera screen
  const [signing, setSigning] = useState<{ forms: SignForm[]; speaker: Speaker; signer: Signer }>();
  const [shareFile, setShareFile] = useState<File>();
  const [erased, setErased] = useState(0);
  const scanned = useRef<{ resolve(r: { outcome: ScanOutcome; scanner: Scanner }): void; reject(e: Error): void }>(undefined);
  const again = useRef<() => void>(undefined);
  const session = useRef<Session>(undefined);
  const preview = useRef<HTMLCanvasElement>(null);
  const page = useRef<HTMLCanvasElement>(null);
  const stopRequested = useRef(false);
  const workerBlocked = useRef(0);

  const redraw = useCallback(async () => {
    const s = session.current;
    if (!s) return;
    const canvas = await renderPage(s.blueprint, s.image, await s.vault.getAll());
    page.current = canvas;
    const target = preview.current;
    if (target) {
      target.width = canvas.width / 2;
      target.height = canvas.height / 2;
      target.getContext('2d')!.drawImage(canvas, 0, 0, target.width, target.height);
    }
  }, []);

  useEffect(() => { if (phase === 'interview' || phase === 'done') void redraw(); }, [phase, redraw]);

  // Live proof of the seal: attempts to reach the network since it closed.
  useEffect(() => {
    if (!sealed) return;
    const timer = setInterval(async () => {
      const fromWorker = offlineSupported() ? (await swStatus().catch(() => null))?.blocked ?? 0 : 0;
      setAttempts(guard.attempts() + workerBlocked.current + fromWorker);
    }, 1000);
    return () => clearInterval(timer);
  }, [sealed]);

  /** Wait for one answer, from the microphone or the keyboard, whichever comes first. */
  const listen = useCallback((expect: Expect) => {
    const s = session.current!;
    setTyped('');
    setTurn((n) => n + 1);
    if (stopRequested.current) return Promise.resolve<Heard>({ text: 'stop', source: 'typed' });

    return new Promise<Heard>((resolve) => {
      let done = false;
      let abort = new AbortController();
      const askedAt = Date.now();
      const settle = (value: Heard) => {
        if (done) return;
        done = true;
        abort.abort();
        setWaiting(undefined);
        setTyped('');
        setStatus('');
        setHeard(value.text);
        resolve(value);
      };

      const hear = async () => {
        if (!s.mic || !s.stt) return setStatus('Type your answer');
        abort.abort();
        abort = new AbortController();
        const { signal } = abort;
        await earcon('listen');
        if (signal.aborted) return;
        setStatus('Listening…');
        const audio = await s.mic.capture(signal, PAUSE_MS[expect], expect === 'spell' ? MAX_SPELL_MS : undefined);
        if (signal.aborted) return;
        if (!audio) return settle({ text: '', source: 'voice' });
        setStatus('Understanding on this device…');
        void earcon('heard');
        try {
          const result = await s.stt.transcribe(audio);
          workerBlocked.current = result.blocked;
          if (!signal.aborted) settle({ text: result.text, source: 'voice' });
        } catch {
          setError('Speech recognition failed. Type your answer instead.');
          setStatus('Type your answer');
        }
      };

      setWaiting({
        expect,
        // Ignore taps that arrive faster than anyone could have read the question.
        answer: (text) => { if (Date.now() - askedAt > 300) settle({ text, source: 'typed' }); },
        typing: () => { abort.abort(); setStatus('Type your answer'); },
        listenAgain: () => void hear(),
      });
      void hear();
    });
  }, []);

  const interview = useCallback(async (speaker: Speaker) => {
    const s = session.current!;
    const policy = await loadPolicy();
    const io: InterviewIO = {
      say: async (text) => {
        setPrompt(text);
        setStatus('Speaking…');
        await speaker.speak(text);
        setStatus('');
      },
      listen,
      onField: (field) => {
        setCurrent(field);
        setHeard('');
        const trap = s.blueprint.clauses.find((c) => c.trap && c.linkedFieldIds.includes(field.id));
        setWarning(trap?.explanation['en-IN'] ?? '');
        if (trap) void earcon('alert');
      },
      onDecision: (entry) => setLog((old) => [...old, entry]),
      onStored: () => void redraw(),
    };

    // Seal the network only now, when everything needed is already on the device.
    if (offlineSupported()) await swSeal();
    guard.seal();
    s.stt?.seal();
    setSealed(true);
    setPhase('interview');

    await runInterview(s.blueprint, io, s.vault, policy);
    setCurrent(undefined);
    setWarning('');
    s.mic?.close();
    await redraw();
    setPhase('done');
  }, [listen, redraw]);

  /** Show the camera until there is a photo worth acting on. */
  const scanOnce = () =>
    new Promise<{ outcome: ScanOutcome; scanner: Scanner }>((resolve, reject) => {
      scanned.current = { resolve, reject };
      setScans((n) => n + 1);
      setPhase('scan');
    });

  /** The one thing that is ever uploaded is the empty page, and only after a yes. */
  const confirmSend = useCallback(async () => {
    const { speaker } = session.current!;
    let text: string = S.scan.consent;
    for (let tries = 0; tries < 3; tries++) {
      setPrompt(text);
      setStatus('Speaking…');
      await speaker.speak(text);
      setStatus('');
      const reply = (await listen('yesno')).text;
      const command = parseCommand(reply);
      if (command === 'stop' || command === 'skip') return false;
      const answer = parseYesNo(reply);
      if (answer) return answer === 'yes';
      text = command === 'repeat' ? S.scan.consent : S.invalid.yesno;
    }
    return false;
  }, [listen]);

  /** Scan until there is an empty page and a blueprint for it. */
  const scanForm = useCallback(async () => {
    const s = session.current!;
    for (;;) {
      let why: string;
      let next: string = S.scan.rescan;
      let photo: Awaited<ReturnType<typeof scanOnce>> | undefined;
      try {
        photo = await scanOnce();
        const { outcome, scanner } = photo;
        setPrompt('');
        setStatus('Looking for this form…');
        setPhase('asking');
        const result = await resolveForm(outcome, s.forms, {
          match: matchForm,
          formImage,
          compile: compileForm,
          confirmSend,
          adopt: scanner.adopt,
          say: async (text) => {
            setPrompt(text);
            setStatus('Please wait…');
            await s.speaker.speak(text);
          },
          remember: async (form) => {
            const audio = await formAudio(form.blueprint);
            s.recordings = new Map(audio);
            await saveForm({ ...form, audio }).catch(() => {}); // a full disk only costs the cache
          },
        });
        if ('page' in result) {
          s.blueprint = result.blueprint;
          s.image = result.page;
          s.recordings ??= new Map(s.saved.find((f) => f.blueprint.layoutId === result.blueprint.layoutId)?.audio);
          setStatus('');
          return;
        }
        why = result.refused;
        // The camera screen has already said why for these two.
        if (outcome.status !== 'written' && outcome.status !== 'unknown_form') await s.speaker.speak(why);
      } catch (e) {
        why = photo ? S.scan.compileFailed : e instanceof Error ? e.message : String(e);
        if (!photo) next = S.scan.noCamera;
      } finally {
        photo?.scanner.close();
      }
      setError(why);
      setStatus('');
      setPhase('rescan');
      await new Promise<void>((tapped) => {
        again.current = tapped;
        void s.speaker.speak(next);
      });
      setError('');
    }
  }, [confirmSend]);

  // The file is made ahead of time: sharing must follow the tap at once.
  useEffect(() => {
    setShareFile(undefined);
    if (phase !== 'done' || !page.current) return;
    let current = true;
    void toPdf(page.current).then((pdf) => {
      const file = new File([pdf], 'filled-form.pdf', { type: 'application/pdf' });
      if (current && navigator.canShare?.({ files: [file] })) setShareFile(file);
    });
    return () => { current = false; };
  }, [phase, erased]);

  /** For the form just filled, or for one printed earlier. */
  const helpSign = async () => {
    audioContext();
    setError('');
    try {
      const s = session.current;
      if (phase === 'done' && s && page.current) {
        const box = s.blueprint.signatureBoxes[0]!;
        setSigning({ speaker: s.speaker, forms: [{ page: await asPng(page.current), box }], signer: await startSigner() });
        return;
      }
      const { speaker } = await deviceSpeaker();
      const cached = await savedForms().catch(() => []);
      const forms = [...cached, await loadSampleForm()].flatMap(({ blueprint, image }) =>
        blueprint.signatureBoxes[0] ? [{ page: image, box: blueprint.signatureBoxes[0] }] : [],
      );
      setSigning({ speaker, forms, signer: await startSigner() });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const start = useCallback(async (withVoice: boolean, scan = false) => {
    audioContext(); // must be unlocked inside the tap
    setError('');
    setPhase('preparing');
    try {
      const voice = pickVoice(await loadVoices(), 'en-IN');
      const speaker = withRecordings(createSpeaker(voice), () => session.current?.recordings);
      if (!voice) setError('No on-device voice was found, so prompts are shown but not spoken.');
      void speaker.speak('Getting ready. This takes longer the first time.');

      setStatus('Saving the app for offline use…');
      await cacheForOffline(withVoice ? DEFAULT_MODEL : null, (p) => setStatus(`Saving for offline use: ${p}%`));
      const { blueprint, image } = await loadSampleForm();
      const vault = await Vault.open();
      await vault.clear();
      const cached = scan ? await savedForms().catch(() => []) : [];
      const forms: KnownForm[] = [
        ...cached.map((f) => ({ ...f, source: 'cache' as const })),
        { blueprint, image, source: 'builtin' },
      ];
      session.current = { vault, speaker, blueprint, image, forms, saved: cached };

      if (withVoice) {
        setStatus('Allow the microphone…');
        session.current.mic = await openMic();
        setStatus('Loading speech recognition on this device…');
        session.current.stt = await loadTranscriber(DEFAULT_MODEL);
      }
      // The user's own page, straightened, takes the place of the sample.
      if (scan) await scanForm();
      await interview(speaker);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      setPhase('start');
      setStatus('');
      session.current?.mic?.close();
    }
  }, [interview, scanForm]);

  const stop = () => {
    stopRequested.current = true;
    session.current?.speaker.stop();
    waiting?.answer('stop');
  };

  const savePdf = async () => {
    const url = URL.createObjectURL(await toPdf(page.current!));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'filled-form.pdf' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    void session.current?.speaker.speak(S.pdfSaved);
  };

  /** Only when the person asks: it hands their filled form to another app. */
  const share = () => {
    void session.current?.speaker.speak(S.share.warning);
    navigator.share({ files: [shareFile!] }).catch(() => {}); // closing the share sheet is fine
  };

  const erase = async () => {
    await session.current?.vault.clear();
    await redraw();
    setErased((n) => n + 1);
    void session.current?.speaker.speak('Your answers are erased.');
  };

  const stopSigning = () => {
    signing?.signer.close();
    setSigning(undefined);
  };

  const startAgain = async () => {
    await session.current?.vault.clear();
    if (offlineSupported()) await swUnseal();
    location.reload();
  };

  const submit = (text: string) => {
    if (text.trim()) waiting?.answer(text);
  };
  const box = current?.box;

  return (
    <main data-turn={turn}>
      <header>
        <h1>SIGHTFORM</h1>
        <p>AWS reads the form. Only your device reads you.</p>
      </header>

      {sealed && (
        <div className={`seal ${attempts ? 'bad' : ''}`} role="status">
          🔒 Sealed · Requests since sealed: <strong>{attempts}</strong>
          {!offlineSupported() && <span> (dev server: page lock only)</span>}
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}

      {signing && (
        <Sign
          forms={signing.forms}
          signer={signing.signer}
          speaker={signing.speaker}
          onClose={stopSigning}
          onError={(message) => { stopSigning(); setError(message); }}
        />
      )}

      {phase === 'start' && !signing && (
        <section className="start">
          <p>Fill a paper form by voice. Your answers stay on this device.</p>
          <button className="primary big" onClick={() => void start(!typedOnly, true)}>Scan my paper form</button>
          <button className="big" onClick={() => void start(true)}>Try the sample form with voice</button>
          <button className="big" onClick={() => void start(false)}>Try it by typing</button>
          <button className="big" onClick={() => void helpSign()}>Help me sign a printed form</button>
          <p className="hint">The first start downloads the speech model to this device (about 100 MB).</p>
          <a href="?speechtest">Speech test</a>
          <a href="?capturetest">Capture test</a>
        </section>
      )}

      {phase === 'preparing' && <p className="status" role="status">{status}</p>}

      {phase === 'scan' && session.current && (
        <Scan
          key={scans}
          forms={session.current.forms}
          speaker={session.current.speaker}
          intro={scans === 1 ? S.scan.intro : S.scan.again}
          onOutcome={(outcome, _, scanner) => scanned.current?.resolve({ outcome, scanner })}
          onError={(message) => scanned.current?.reject(new Error(message))}
        />
      )}

      {phase === 'asking' && (
        <section className="talk">
          <p className="prompt" aria-live="polite">{prompt}</p>
          <p className="status" role="status">{status}</p>
          {waiting && (
            <>
              <div className="row">
                <button className="big" onClick={() => submit('yes')}>Yes, send it</button>
                <button className="big" onClick={() => submit('no')}>No</button>
              </div>
              <button disabled={!session.current?.mic} onClick={() => waiting.listenAgain()}>🎤 Listen</button>
            </>
          )}
        </section>
      )}

      {phase === 'rescan' && (
        <section className="scan">
          <button className="primary shoot" onClick={() => again.current?.()}>Scan again</button>
          <button className="big" onClick={() => location.reload()}>Back to the start</button>
        </section>
      )}

      {(phase === 'interview' || phase === 'done') && (
        <>
          {warning && <div className="warning" role="alert">⚠ {warning}</div>}
          <section className="talk">
            <p className="prompt" aria-live="polite">{prompt}</p>
            {phase === 'interview' && <p className="status">{status}</p>}
            {heard && phase === 'interview' && <p className="heard">Heard: “{heard}”</p>}
          </section>

          {phase === 'interview' && (
            <section className="answer">
              {waiting?.expect === 'yesno' && (
                <div className="row">
                  {/* On a trap box the safe answer is the highlighted one. */}
                  <button className={current?.trapFlag ? 'big' : 'primary big'} onClick={() => submit('yes')}>Yes</button>
                  <button className={current?.trapFlag ? 'primary big' : 'big'} onClick={() => submit('no')}>No</button>
                </div>
              )}
              <form
                autoComplete="off"
                onSubmit={(e) => { e.preventDefault(); submit(typed); }}
              >
                <input
                  aria-label="Type your answer"
                  placeholder={waiting?.expect === 'date' ? 'DD/MM/YYYY' : 'Or type here'}
                  inputMode={waiting?.expect === 'digits' ? 'numeric' : 'text'}
                  // Typed answers must not reach autofill or an online spell checker.
                  autoComplete="off" autoCorrect="off" spellCheck={false}
                  value={typed}
                  disabled={!waiting}
                  onFocus={() => waiting?.typing()}
                  onChange={(e) => setTyped(e.target.value)}
                />
                <button type="submit" disabled={!waiting || !typed.trim() || parseCommand(typed) === 'stop'}>Send</button>
              </form>
              <div className="row">
                <button disabled={!waiting} onClick={() => submit('skip')}>Skip</button>
                <button disabled={!waiting} onClick={() => submit('repeat')}>Repeat</button>
                <button disabled={!waiting || !session.current?.mic} onClick={() => waiting?.listenAgain()}>🎤 Listen</button>
                <button className="danger" onClick={stop}>Stop</button>
              </div>
            </section>
          )}

          {phase === 'done' && !signing && (
            <section className="answer">
              <button className="primary big" onClick={() => void savePdf()}>Save filled PDF</button>
              {shareFile && <button className="big" onClick={share}>Share it</button>}
              {session.current?.blueprint.signatureBoxes[0] && (
                <button className="big" onClick={() => void helpSign()}>Help me sign</button>
              )}
              <div className="row">
                <button onClick={() => void erase()}>Erase my answers</button>
                <button onClick={() => void startAgain()}>Start again</button>
              </div>
            </section>
          )}

          <section className="page">
            <canvas ref={preview} aria-label="Preview of the filled form" />
            {box && (
              <div
                className="highlight"
                style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
              />
            )}
          </section>

          <section className="log">
            <h2>Safety checks (Cedar)</h2>
            <ul>
              {log.map((e, i) => (
                <li key={i} className={e.allowed ? 'allow' : 'deny'}>
                  <b>{e.allowed ? 'ALLOW' : 'DENY'}</b> {e.action} · {e.label}
                  {e.reason && <span> — {REASON[e.reason]}</span>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
