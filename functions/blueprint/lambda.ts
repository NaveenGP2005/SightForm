/**
 * The same handler as on the laptop, behind API Gateway. `api` answers requests;
 * `worker` does the slow compile, because a request may only take 30 seconds.
 */
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { live } from './aws';
import { awsStore } from './aws-store';
import { handle, runJob } from './handler';
import type { Deps } from './ports';

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

let ready: { deps: Deps; takeCompile: ReturnType<typeof awsStore>['takeCompile'] } | undefined;

function setUp() {
  if (ready) return ready;
  const { store, takeCompile } = awsStore(env('TABLE'), env('BUCKET'));
  const lambda = new LambdaClient({});
  const sqs = new SQSClient({});
  const deps: Deps = {
    store,
    ...live(),
    startJob: async (jobId, templateSignature) => {
      // A queue means the server reads the form; otherwise the worker Lambda does.
      if (process.env.QUEUE_URL) {
        await sqs.send(new SendMessageCommand({ QueueUrl: process.env.QUEUE_URL, MessageBody: JSON.stringify({ jobId, templateSignature }) }));
        return;
      }
      await lambda.send(
        new InvokeCommand({
          FunctionName: env('WORKER'),
          InvocationType: 'Event',
          Payload: new TextEncoder().encode(JSON.stringify({ jobId, templateSignature })),
        }),
      );
    },
    now: () => new Date(),
  };
  return (ready = { deps, takeCompile });
}

type HttpEvent = {
  rawPath: string;
  requestContext: { http: { method: string } };
  headers: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
};

export async function api(event: HttpEvent) {
  const { deps, takeCompile } = setUp();
  const method = event.requestContext.http.method;
  // CloudFront forwards /api/blueprint/...; the handler speaks /blueprint/...
  const path = event.rawPath.replace(/^\/api(?=\/)/, '');

  if (method === 'POST' && path === '/blueprint/compile') {
    const today = deps.now().toISOString().slice(0, 10);
    if (!(await takeCompile(today, Number(process.env.DAILY_COMPILES ?? 50)))) {
      return { statusCode: 429, headers: { 'content-type': 'application/json' }, body: '{"error":"daily limit reached"}' };
    }
  }

  const response = await handle(
    {
      method,
      path,
      contentType: event.headers['content-type'] ?? '',
      body: Buffer.from(event.body ?? '', event.isBase64Encoded ? 'base64' : 'utf8'),
    },
    deps,
  );
  const binary = typeof response.body !== 'string';
  return {
    statusCode: response.status,
    headers: { 'content-type': response.contentType, 'cache-control': 'no-store' },
    body: binary ? Buffer.from(response.body as Uint8Array).toString('base64') : (response.body as string),
    isBase64Encoded: binary,
  };
}

export async function worker({ jobId, templateSignature }: { jobId: string; templateSignature: string }) {
  await runJob(jobId, templateSignature, setUp().deps);
}
