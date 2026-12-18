/**
 * The live services: Textract reads the blank page, Nova writes the questions,
 * Ergo audits the tick boxes. Credentials come from the usual AWS chain.
 */
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import { AnalyzeDocumentCommand, TextractClient } from '@aws-sdk/client-textract';
import type { Model } from '../shared/llm';
import type { Block } from '../shared/textract';
import type { Deps } from './ports';

const region = process.env.AWS_REGION ?? 'ap-south-1';

export function bedrock(modelId: string, maxTokens: number, client = new BedrockRuntimeClient({ region })): Model {
  return {
    complete: async (system, user) => {
      const reply = await client.send(
        new ConverseCommand({
          modelId,
          system: [{ text: system }],
          messages: [{ role: 'user', content: [{ text: user }] }],
          inferenceConfig: { maxTokens },
        }),
      );
      // A reasoning model also returns its thinking; only the answer is wanted.
      const text = (reply.output?.message?.content ?? []).map((part) => part.text ?? '').join('');
      if (!text) throw new Error(`${modelId} returned no text (${reply.stopReason})`);
      console.log(`${modelId}: ${reply.usage?.inputTokens} tokens in, ${reply.usage?.outputTokens} out`);
      return text;
    },
  };
}

export function live(): Pick<Deps, 'analyze' | 'writer' | 'auditor' | 'voice'> {
  const textract = new TextractClient({ region });
  const runtime = new BedrockRuntimeClient({ region });
  const polly = new PollyClient({ region });
  return {
    analyze: async (image) => {
      const reply = await textract.send(
        new AnalyzeDocumentCommand({ Document: { Bytes: image }, FeatureTypes: ['FORMS', 'TABLES', 'SIGNATURES', 'LAYOUT'] }),
      );
      return (reply.Blocks ?? []) as Block[];
    },
    writer: bedrock(process.env.WRITER_MODEL ?? 'global.amazon.nova-2-lite-v1:0', 4000, runtime),
    auditor: bedrock(process.env.AUDIT_MODEL ?? 'global.amazon.ergo-1.0', 8000, runtime),
    voice: async (text) => {
      const reply = await polly.send(
        new SynthesizeSpeechCommand({
          Engine: 'neural',
          VoiceId: 'Kajal',
          LanguageCode: 'en-IN',
          OutputFormat: 'mp3',
          Text: text.replace(/₹\s?([\d,]+)/g, '$1 rupees'),
        }),
      );
      return reply.AudioStream!.transformToByteArray();
    },
  };
}
