import Dexie, { type Table } from 'dexie';
import { CONTACT_MAX, CONTACT_TTL_MS } from '@tayf/shared';

export type ContactRole = 0 | 1;

export type ContactRecord = {
  id: string;
  nickname?: string;
  country?: string;
  seed: CryptoKey;
  myRole: ContactRole;
  addedAt: number;
  lastChatAt: number;
};

export type NewContact = Omit<ContactRecord, 'id' | 'addedAt' | 'lastChatAt'> & {
  id?: string;
  addedAt?: number;
  lastChatAt?: number;
};

export interface ContactStore {
  readonly persistent: boolean;
  list(): Promise<ContactRecord[]>;
  add(contact: NewContact): Promise<ContactRecord>;
  rename(id: string, nickname: string | undefined): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  touch(id: string, lastChatAt?: number): Promise<boolean>;
  pruneExpired(now?: number): Promise<number>;
  close(): void;
}

export class ContactLimitError extends Error {
  constructor() {
    super('contact limit reached');
    this.name = 'ContactLimitError';
  }
}

export class ContactStorageUnsupportedError extends Error {
  constructor() {
    super('This browser cannot persist non-extractable contact keys in IndexedDB');
    this.name = 'ContactStorageUnsupportedError';
  }
}

export class ContactsDatabase extends Dexie {
  contacts!: Table<ContactRecord, string>;

  constructor(name = 'tayf-contacts') {
    super(name);
    this.version(1).stores({ contacts: '&id,lastChatAt' });
  }
}

function isDataCloneError(error: unknown): boolean {
  return error instanceof Error && error.name === 'DataCloneError';
}

function normalizeNickname(nickname: string | undefined): string | undefined {
  if (nickname === undefined) return undefined;
  const trimmed = nickname.trim();
  if (trimmed.length > 50) throw new RangeError('nickname must be 50 characters or fewer');
  return trimmed || undefined;
}

function validateSeed(seed: CryptoKey): void {
  if (
    seed.extractable ||
    seed.type !== 'secret' ||
    seed.algorithm.name !== 'HKDF' ||
    !seed.usages.includes('deriveKey') ||
    !seed.usages.includes('deriveBits')
  ) {
    throw new TypeError('contact seed must be a non-extractable HKDF key');
  }
}

export class DexieContactStore implements ContactStore {
  readonly persistent = true;

  constructor(private readonly db = new ContactsDatabase()) {}

  list(): Promise<ContactRecord[]> {
    return this.db.contacts.orderBy('lastChatAt').reverse().toArray();
  }

  async add(contact: NewContact): Promise<ContactRecord> {
    validateSeed(contact.seed);
    const now = Date.now();
    const record: ContactRecord = {
      ...contact,
      nickname: normalizeNickname(contact.nickname),
      id: contact.id ?? crypto.randomUUID(),
      addedAt: contact.addedAt ?? now,
      lastChatAt: contact.lastChatAt ?? now,
    };

    try {
      await this.db.transaction('rw', this.db.contacts, async () => {
        if ((await this.db.contacts.count()) >= CONTACT_MAX) throw new ContactLimitError();
        await this.db.contacts.add(record);
      });
    } catch (error) {
      if (isDataCloneError(error)) throw new ContactStorageUnsupportedError();
      throw error;
    }

    return record;
  }

  async rename(id: string, nickname: string | undefined): Promise<boolean> {
    const normalized = normalizeNickname(nickname);
    return (await this.db.contacts.update(id, { nickname: normalized })) > 0;
  }

  async remove(id: string): Promise<boolean> {
    const exists = await this.db.contacts.get(id);
    if (!exists) return false;
    await this.db.contacts.delete(id);
    return true;
  }

  async touch(id: string, lastChatAt = Date.now()): Promise<boolean> {
    return (await this.db.contacts.update(id, { lastChatAt })) > 0;
  }

  pruneExpired(now = Date.now()): Promise<number> {
    return this.db.contacts
      .where('lastChatAt')
      .belowOrEqual(now - CONTACT_TTL_MS)
      .delete();
  }

  close(): void {
    this.db.close();
  }
}

export class MemoryContactStore implements ContactStore {
  readonly persistent = false;

  private readonly contacts = new Map<string, ContactRecord>();

  async list(): Promise<ContactRecord[]> {
    return [...this.contacts.values()].sort((a, b) => b.lastChatAt - a.lastChatAt);
  }

  async add(contact: NewContact): Promise<ContactRecord> {
    if (this.contacts.size >= CONTACT_MAX) throw new ContactLimitError();
    validateSeed(contact.seed);
    const now = Date.now();
    const record: ContactRecord = {
      ...contact,
      nickname: normalizeNickname(contact.nickname),
      id: contact.id ?? crypto.randomUUID(),
      addedAt: contact.addedAt ?? now,
      lastChatAt: contact.lastChatAt ?? now,
    };
    this.contacts.set(record.id, record);
    return record;
  }

  async rename(id: string, nickname: string | undefined): Promise<boolean> {
    const contact = this.contacts.get(id);
    if (!contact) return false;
    const normalized = normalizeNickname(nickname);
    if (normalized === undefined) delete contact.nickname;
    else contact.nickname = normalized;
    return true;
  }

  async remove(id: string): Promise<boolean> {
    return this.contacts.delete(id);
  }

  async touch(id: string, lastChatAt = Date.now()): Promise<boolean> {
    const contact = this.contacts.get(id);
    if (!contact) return false;
    contact.lastChatAt = lastChatAt;
    return true;
  }

  async pruneExpired(now = Date.now()): Promise<number> {
    const expiry = now - CONTACT_TTL_MS;
    let removed = 0;
    for (const [id, contact] of this.contacts) {
      if (contact.lastChatAt <= expiry) {
        this.contacts.delete(id);
        removed += 1;
      }
    }
    return removed;
  }

  close(): void {}
}

export function createContactStore(): ContactStore {
  return typeof indexedDB === 'undefined'
    ? new MemoryContactStore()
    : new DexieContactStore();
}
