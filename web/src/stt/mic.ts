import { audioContext } from '../audio/context';
import { boost, Endpointer, resample } from './endpoint';

export type Mic = {
  /**
   * One utterance as 16 kHz audio, or null if nothing was said or it was cancelled.
   * `silenceMs` is how long a pause ends it; `maxMs` is the longest it can be.
   * Aborting `enough` ends it now and keeps what was said; `signal` throws it away.
   */
  capture(signal?: AbortSignal, silenceMs?: number, maxMs?: number, enough?: AbortSignal, onLevel?: (rms: number) => void): Promise<Float32Array | null>;
  close(): void;
};

/** How long to wait for someone to begin. Older people often need a while. */
const NO_SPEECH_MS = 12_000;

export async function openMic(): Promise<Mic> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = audioContext();
  await ctx.audioWorklet.addModule('/mic-worklet.js');
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'capture');
  source.connect(node);
  node.connect(ctx.destination); // silent, but keeps the node processing

  return {
    capture: (signal, silenceMs, maxMs, enough, onLevel) =>
      new Promise((resolve) => {
        const endpointer = new Endpointer({
          sampleRate: ctx.sampleRate, noSpeechMs: NO_SPEECH_MS, ...(silenceMs ? { silenceMs } : {}), ...(maxMs ? { maxMs } : {}),
        });
        const finish = (audio: Float32Array | null) => {
          node.port.onmessage = null;
          enough?.removeEventListener('abort', end);
          signal?.removeEventListener('abort', cancel);
          resolve(audio);
        };
        const cancel = () => finish(null);
        const end = () => {
          const said = endpointer.audio();
          finish(said.length ? boost(resample(said, ctx.sampleRate)) : null);
        };
        enough?.addEventListener('abort', end);
        if (signal?.aborted) return resolve(null);
        signal?.addEventListener('abort', cancel);
        node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
          onLevel?.(Math.sqrt(data.reduce((sum, s) => sum + s * s, 0) / data.length));
          const state = endpointer.push(data);
          if (state === 'silent') finish(null);
          if (state === 'done') finish(boost(resample(endpointer.audio(), ctx.sampleRate)));
        };
      }),
    close: () => {
      source.disconnect();
      node.disconnect();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
