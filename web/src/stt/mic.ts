import { audioContext } from '../audio/context';
import { Endpointer, resample } from './endpoint';

export type Mic = {
  /** One utterance as 16 kHz audio, or null if nothing was said or it was cancelled. */
  capture(signal?: AbortSignal): Promise<Float32Array | null>;
  close(): void;
};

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
    capture: (signal) =>
      new Promise((resolve) => {
        const endpointer = new Endpointer({ sampleRate: ctx.sampleRate });
        const finish = (audio: Float32Array | null) => {
          node.port.onmessage = null;
          signal?.removeEventListener('abort', cancel);
          resolve(audio);
        };
        const cancel = () => finish(null);
        if (signal?.aborted) return resolve(null);
        signal?.addEventListener('abort', cancel);
        node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
          const state = endpointer.push(data);
          if (state === 'silent') finish(null);
          if (state === 'done') finish(resample(endpointer.audio(), ctx.sampleRate));
        };
      }),
    close: () => {
      source.disconnect();
      node.disconnect();
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}
