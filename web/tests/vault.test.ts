import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Vault } from '../src/vault/vault';

describe('vault', () => {
  it('round-trips, stores only ciphertext, and clears', async () => {
    const vault = await Vault.open('t1');
    await vault.put('name', 'Shanta Devi');

    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open('t1'); q.onsuccess = () => r(q.result); });
    const row = await new Promise<{ data: ArrayBuffer }>((r) => {
      const q = db.transaction('answers').objectStore('answers').get('name');
      q.onsuccess = () => r(q.result);
    });
    expect(new TextDecoder().decode(row.data)).not.toContain('Shanta');

    const reopened = await Vault.open('t1');
    expect(await reopened.getAll()).toEqual({ name: 'Shanta Devi' });
    await reopened.clear();
    expect(await reopened.getAll()).toEqual({});
  });
});
