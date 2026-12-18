// Hands microphone samples to the page in blocks of about 40 ms.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(Math.round(sampleRate * 0.04));
    this.at = 0;
  }
  process([input]) {
    for (const sample of input[0] ?? []) {
      this.buffer[this.at++] = sample;
      if (this.at === this.buffer.length) {
        this.port.postMessage(this.buffer.slice());
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor('capture', Capture);
