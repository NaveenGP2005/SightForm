/**
 * Blank forms this phone has seen: the empty page and its blueprint. No answers
 * are ever stored here (those are in vault/), so a second visit works offline.
 */
import type { Blueprint } from '../types';

const DB = 'sightform-forms';
const STORE = 'forms';
/** Each cached form costs time when scanning, so only the latest few are kept. */
export const KEEP = 3;

type Recording = { text: string; bytes: ArrayBuffer; type: string };
type Row = { layoutId: string; blueprint: Blueprint; image: ArrayBuffer; type: string; used: number; audio?: Recording[] };
/** `audio`: recorded sentences from the blank form, by their text. */
export type StoredForm = { blueprint: Blueprint; image: Blob; audio?: [string, Blob][] };

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function open(): Promise<IDBDatabase> {
  const request = indexedDB.open(DB, 1);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'layoutId' });
  return done(request);
}

const all = (db: IDBDatabase) => done(db.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Row[]>);

export async function saveForm(form: StoredForm, now = Date.now()): Promise<void> {
  const image = await form.image.arrayBuffer();
  const audio = await Promise.all(
    (form.audio ?? []).map(async ([text, sound]) => ({ text, bytes: await sound.arrayBuffer(), type: sound.type })),
  );
  const db = await open();
  const row: Row = { layoutId: form.blueprint.layoutId, blueprint: form.blueprint, image, type: form.image.type, used: now, audio };
  await done(db.transaction(STORE, 'readwrite').objectStore(STORE).put(row));
  const old = (await all(db)).sort((a, b) => b.used - a.used).slice(KEEP);
  for (const { layoutId } of old) await done(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(layoutId));
  db.close();
}

/** Newest first. */
export async function savedForms(): Promise<StoredForm[]> {
  const db = await open();
  const rows = await all(db);
  db.close();
  return rows
    .sort((a, b) => b.used - a.used)
    .map((r) => ({
      blueprint: r.blueprint,
      image: new Blob([r.image], { type: r.type }),
      audio: (r.audio ?? []).map((a): [string, Blob] => [a.text, new Blob([a.bytes], { type: a.type })]),
    }));
}
