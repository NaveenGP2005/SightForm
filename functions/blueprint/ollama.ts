/**
 * An open model served by Ollama on the same machine, asked through Strands
 * Agents (AWS open source). Stands where Nova and Ergo stand.
 */
import { Agent } from '@strands-agents/sdk';
import { OpenAIModel } from '@strands-agents/sdk/models/openai';
import type { Model } from '../shared/llm';

const HOST = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434';
/** A CPU writes a few words a second; a whole form takes minutes. */
const TIMEOUT_MS = 8 * 60_000;

/** The prompt without its requests for Hindi: half as much to write, and this model writes Hindi badly. */
export const englishOnly = (system: string) =>
  `${system.split('\n').filter((line) => !/`(question|explanation)Hi`/.test(line)).join('\n')}\nWrite English only. Leave out questionHi and explanationHi.`;

export function ollama(modelId: string, maxTokens: number): Model {
  const model = new OpenAIModel({
    api: 'chat',
    modelId,
    apiKey: 'unused',
    clientConfig: { baseURL: `${HOST}/v1`, timeout: TIMEOUT_MS, maxRetries: 0 },
    maxTokens,
    temperature: 0,
    // Reasoning first would double the wait, and the answer is checked anyway.
    params: { response_format: { type: 'json_object' }, reasoning_effort: 'none' },
  });
  return {
    complete: async (system, user) => {
      // A new agent each time: one form's answers must not colour the next.
      const agent = new Agent({ model, systemPrompt: englishOnly(system), printer: false });
      const started = Date.now();
      const reply = (await agent.invoke(user)).toString();
      console.log(`${modelId}: answered in ${Math.round((Date.now() - started) / 1000)}s, ${reply.length} characters`);
      return reply;
    },
  };
}
