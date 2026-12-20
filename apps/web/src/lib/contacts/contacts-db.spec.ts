import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONTACT_MAX,
  CONTACT_TTL_MS,
} from '@tayf/shared';
import {
  ContactLimitError,
  ContactsDatabase,
  DexieContactStore,
  type NewContact,
} from './contacts-db.js';

const databaseNames: string[] = [];

async function makeSeed(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new Uint8Array(32).fill(7),
    'HKDF',
    false,
    ['deriveKey', 'deriveBits'],
  );
}

async function makeStore(): Promise<DexieContactStore> {
  const name = `tayf-contacts-test-${crypto.randomUUID()}`;
  databaseNames.push(name);
  return new DexieContactStore(new ContactsDatabase(name));
}

function contact(seed: CryptoKey, overrides: Partial<NewContact> = {}): NewContact {
  return { seed, myRole: 0, ...overrides };
}

afterEach(async () => {
  await Promise.all(databaseNames.splice(0).map((name) => ContactsDatabase.delete(name)));
});

describe('DexieContactStore', () => {
  it('persists non-extractable CryptoKeys across a database reopen', async () => {
    const store = await makeStore();
    const seed = await makeSeed();
    const saved = await store.add(contact(seed));
    store.close();

    const reopened = new DexieContactStore(
      new ContactsDatabase(databaseNames.at(-1)),
    );
    const loaded = await reopened.list();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({ id: saved.id, myRole: 0 });
    expect(loaded[0]?.seed.extractable).toBe(false);
    await expect(
      crypto.subtle.exportKey('raw', loaded[0]!.seed),
    ).rejects.toThrow();
    reopened.close();
  });

  it('enforces the contact limit atomically and supports local edits', async () => {
    const store = await makeStore();
    const seed = await makeSeed();
    const contacts = await Promise.all(
      Array.from({ length: CONTACT_MAX }, (_, index) =>
        store.add(contact(seed, { id: `contact-${index}` })),
      ),
    );
    await expect(store.add(contact(seed))).rejects.toBeInstanceOf(ContactLimitError);

    await expect(store.rename(contacts[0]!.id, '  صديق  ')).resolves.toBe(true);
    await expect(store.rename(contacts[0]!.id, '   ')).resolves.toBe(true);
    const list = await store.list();
    expect(list.find(({ id }) => id === contacts[0]!.id)?.nickname).toBeUndefined();
    await expect(store.remove(contacts[0]!.id)).resolves.toBe(true);
    await expect(store.remove(contacts[0]!.id)).resolves.toBe(false);
    await expect(store.add(contact(seed))).resolves.toBeDefined();
    store.close();
  });

  it('touches contacts and prunes after the full inactivity TTL', async () => {
    const store = await makeStore();
    const seed = await makeSeed();
    await store.add(
      contact(seed, { id: 'expired', addedAt: 1, lastChatAt: 1 }),
    );
    await store.add(
      contact(seed, { id: 'active', addedAt: 1, lastChatAt: 1 }),
    );

    await expect(store.touch('active', CONTACT_TTL_MS + 2)).resolves.toBe(true);
    await expect(
      store.pruneExpired(CONTACT_TTL_MS + 1),
    ).resolves.toBe(1);
    await expect(store.list()).resolves.toMatchObject([{ id: 'active' }]);
    store.close();
  });

  it('rejects invalid local nicknames without changing stored data', async () => {
    const store = await makeStore();
    const seed = await makeSeed();
    const saved = await store.add(contact(seed, { nickname: 'Friend' }));
    await expect(store.rename(saved.id, 'x'.repeat(51))).rejects.toThrow(
      RangeError,
    );
    await expect(store.list()).resolves.toMatchObject([{ nickname: 'Friend' }]);
    store.close();
  });

  it('rejects keys that are not non-extractable HKDF contact seeds', async () => {
    const store = await makeStore();
    const seed = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 128 },
      true,
      ['encrypt', 'decrypt'],
    );
    await expect(store.add(contact(seed))).rejects.toThrow(
      'contact seed must be a non-extractable HKDF key',
    );
    store.close();
  });
});
