/**
 * The worker on the EC2 server (infra/worker.yaml): takes compile jobs off the
 * queue one at a time and runs the same code the Lambda runs, with Rekognition
 * in place of Textract and a model on this machine in place of Nova and Ergo.
 */
import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { live } from './aws';
import { awsStore } from './aws-store';
import { runJob } from './handler';
import { ollama } from './ollama';
import type { Deps } from './ports';
import { rekognitionReader } from './rekognition';

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const queue = env('QUEUE_URL');
const model = env('OLLAMA_MODEL');
const deps: Deps = {
  store: awsStore(env('TABLE'), env('BUCKET')).store,
  analyze: rekognitionReader(),
  writer: ollama(model, 3000),
  auditor: ollama(model, 2000),
  voice: live().voice!,
  // Rekognition cannot tell handwriting from print.
  holdForReview: true,
  startJob: async () => {
    throw new Error('this process only finishes jobs');
  },
  now: () => new Date(),
};

const sqs = new SQSClient({});
console.log(`reading forms from the queue with ${model}`);
for (;;) {
  try {
    const { Messages } = await sqs.send(new ReceiveMessageCommand({ QueueUrl: queue, MaxNumberOfMessages: 1, WaitTimeSeconds: 20 }));
    for (const message of Messages ?? []) {
      const { jobId, templateSignature } = JSON.parse(message.Body!) as { jobId: string; templateSignature: string };
      const started = Date.now();
      // Records failures itself, so the message is done either way.
      await runJob(jobId, templateSignature, deps);
      console.log(`job ${jobId} finished in ${Math.round((Date.now() - started) / 1000)}s`);
      await sqs.send(new DeleteMessageCommand({ QueueUrl: queue, ReceiptHandle: message.ReceiptHandle }));
    }
  } catch (error) {
    console.error('queue:', String(error));
    await new Promise((done) => setTimeout(done, 5000));
  }
}
