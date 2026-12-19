/**
 * The trap test on the server's own models: the model alone, then with the
 * printed-word rule that the compile step also applies. Run on the server:
 *   node scripts/score.mjs qwen3.5:4b [more models]
 */
import { row, score, trapSet } from '../blueprint/score';
import { ollama } from '../blueprint/ollama';
import { soundsCostly } from '../shared/printed';

const cases = trapSet();
const ruleMissed = cases.filter((c) => c.trap && !soundsCostly(c.label)).map((c) => c.id);

console.log('| Model | Correct | Traps missed | False alarms |\n|---|---|---|---|');
for (const id of process.argv.slice(2)) {
  const started = Date.now();
  try {
    const result = await score(ollama(id, 3000));
    console.log(row(id, result));
    if (result) {
      const missed = result.missed.filter((m) => ruleMissed.includes(m));
      const alarms = new Set([...result.falseAlarms, ...cases.filter((c) => !c.trap && soundsCostly(c.label)).map((c) => c.id)]);
      console.log(row(`${id} + printed-word rule`, { ...result, missed, falseAlarms: [...alarms], correct: cases.length - missed.length - alarms.size }));
    }
  } catch (error) {
    console.log(`| ${id} | failed: ${String(error).slice(0, 150)} | | |`);
  }
  console.log(`(${Math.round((Date.now() - started) / 1000)}s)`);
}
