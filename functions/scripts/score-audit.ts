/**
 * Runs the trap test set against the live models and prints a table for the
 * README:  npm run score   (uses the `sightform` AWS profile; costs a few cents)
 */
import { bedrock } from '../blueprint/aws';
import { row, score } from '../blueprint/score';

process.env.AWS_PROFILE ??= 'sightform';

const MODELS: [string, string][] = [
  ['Ergo 1.0', process.env.AUDIT_MODEL ?? 'global.amazon.ergo-1.0'],
  ['Nova 2 Lite', process.env.WRITER_MODEL ?? 'global.amazon.nova-2-lite-v1:0'],
];

console.log('| Model | Correct | Traps missed | False alarms |\n|---|---|---|---|');
for (const [name, id] of MODELS) {
  try {
    console.log(row(name, await score(bedrock(id, 8000))));
  } catch (error) {
    console.log(`| ${name} | failed: ${String(error).slice(0, 120)} | | |`);
  }
}
