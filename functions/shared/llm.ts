/** A language model that answers one prompt. Nova and Ergo sit behind this. */
export interface Model {
  complete(system: string, user: string): Promise<string>;
}

/**
 * Asks for JSON and checks it. One retry that says what was wrong, then null:
 * the caller must have a safe way to carry on without an answer.
 */
export async function askJson<T>(model: Model, system: string, user: string, check: (value: unknown) => T): Promise<T | null> {
  let question = user;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await model.complete(system, question);
      const json = reply.slice(reply.search(/[[{]/), Math.max(reply.lastIndexOf(']'), reply.lastIndexOf('}')) + 1);
      return check(JSON.parse(json));
    } catch (error) {
      // Only ever about a blank form, so it is safe to write down.
      console.warn('answer rejected:', String(error).slice(0, 300));
      question = `${user}\n\nYour last answer was rejected: ${String(error).slice(0, 300)}\nReply with JSON only.`;
    }
  }
  return null;
}
