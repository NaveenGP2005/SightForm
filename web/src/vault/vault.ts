/**
 * Answers are kept only on this device, AES-GCM encrypted in IndexedDB.
 * The key is generated as non-extractable, so it can't be read back out.
 */
const KEYS = 'keys';
const ANSWERS = 'answers';

type Sealed = { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

export class Vault {
  private constructor(private db: IDBDatabase, private key: CryptoKey) {}

  static async open(name = 'sightform'): Promise<Vault> {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(KEYS);
      open.result.createObjectStore(ANSWERS);
    };
    const db = await done(open);
    const existing = (await done(db.transaction(KEYS).objectStore(KEYS).get('k'))) as CryptoKey | undefined;
    if (existing) return new Vault(db, existing);

    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const tx = db.transaction(KEYS, 'readwrite');
    tx.objectStore(KEYS).put(key, 'k');
    await committed(tx);
    return new Vault(db, key);
  }

  async put(fieldId: string, value: string): Promise<void> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(value));
    const tx = this.db.transaction(ANSWERS, 'readwrite');
    tx.objectStore(ANSWERS).put({ iv, data } satisfies Sealed, fieldId);
    await committed(tx);
  }

  async remove(fieldId: string): Promise<void> {
    const tx = this.db.transaction(ANSWERS, 'readwrite');
    tx.objectStore(ANSWERS).delete(fieldId);
    await committed(tx);
  }

  async getAll(): Promise<Record<string, string>> {
    const store = this.db.transaction(ANSWERS).objectStore(ANSWERS);
    const [ids, rows] = await Promise.all([done(store.getAllKeys()), done(store.getAll() as IDBRequest<Sealed[]>)]);
    const out: Record<string, string> = {};
    await Promise.all(
      ids.map(async (id, i) => {
        const { iv, data } = rows[i]!;
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, this.key, data);
        out[String(id)] = new TextDecoder().decode(plain);
      }),
    );
    return out;
  }

  async clear(): Promise<void> {
    const tx = this.db.transaction(ANSWERS, 'readwrite');
    tx.objectStore(ANSWERS).clear();
    await committed(tx);
  }

  close(): void {
    this.db.close();
  }
}
