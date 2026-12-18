/**
 * Records what the app will say about a blank form: each question and each trap
 * warning. Only the form's own words; nothing about a person exists here.
 */
import type { Blueprint } from '../../web/src/types';
import type { Deps } from './ports';

export async function addVoice(blueprint: Blueprint, deps: Deps): Promise<void> {
  if (!deps.voice) return;
  const record = async (key: string, text: string) => {
    try {
      await deps.store.saveImage(`${blueprint.layoutId}_${key}.mp3`, await deps.voice!(text));
      return { 'en-IN': `${blueprint.layoutId}/audio/${key}` };
    } catch (error) {
      // The phone's own voice reads anything that has no recording.
      console.warn('no recording:', String(error));
      return undefined;
    }
  };
  // One at a time: Polly limits how fast it may be asked.
  for (const field of blueprint.fields) {
    if (field.kind === 'signature') continue;
    const audio = await record(field.id, field.questions['en-IN']);
    if (audio) field.audio = audio;
  }
  for (const clause of blueprint.clauses) {
    if (!clause.trap) continue;
    const audio = await record(`warn-${clause.id}`, clause.explanation['en-IN']);
    if (audio) clause.audio = audio;
  }
}
