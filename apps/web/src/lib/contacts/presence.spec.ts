import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESENCE_HEARTBEAT_MS } from '@tayf/shared';
import type { ContactRecord } from './contacts-db.js';
import {
  ContactPresenceManager,
  type PresencePayload,
  type PresenceSocket,
  type PresenceUpdate,
} from './presence.js';

class FakePresenceSocket implements PresenceSocket {
  connected = true;
  sent: Array<{ announce: string[]; watch: string[] }> = [];
  private readonly connects = new Set<() => void>();
  private readonly presences = new Set<(payload: PresencePayload) => void>();
  private readonly updates = new Set<(update: PresenceUpdate) => void>();

  emit(
    _event: 'presence_set',
    payload: { announce: string[]; watch: string[] },
  ): void {
    this.sent.push(payload);
  }

  on(event: 'connect', listener: () => void): void;
  on(event: 'presence', listener: (payload: PresencePayload) => void): void;
  on(event: 'presence_update', listener: (update: PresenceUpdate) => void): void;
  on(
    event: 'connect' | 'presence' | 'presence_update',
    listener:
      | (() => void)
      | ((payload: PresencePayload) => void)
      | ((update: PresenceUpdate) => void),
  ): void {
    if (event === 'connect') this.connects.add(listener as () => void);
    else if (event === 'presence') {
      this.presences.add(listener as (payload: PresencePayload) => void);
    } else {
      this.updates.add(listener as (update: PresenceUpdate) => void);
    }
  }

  off(event: 'connect', listener: () => void): void;
  off(event: 'presence', listener: (payload: PresencePayload) => void): void;
  off(event: 'presence_update', listener: (update: PresenceUpdate) => void): void;
  off(
    event: 'connect' | 'presence' | 'presence_update',
    listener:
      | (() => void)
      | ((payload: PresencePayload) => void)
      | ((update: PresenceUpdate) => void),
  ): void {
    if (event === 'connect') this.connects.delete(listener as () => void);
    else if (event === 'presence') {
      this.presences.delete(listener as (payload: PresencePayload) => void);
    } else {
      this.updates.delete(listener as (update: PresenceUpdate) => void);
    }
  }

  connectedAgain(): void {
    this.connected = true;
    this.connects.forEach((listener) => listener());
  }

  receivePresence(online: string[]): void {
    this.presences.forEach((listener) => listener({ online }));
  }

  receiveUpdate(update: PresenceUpdate): void {
    this.updates.forEach((listener) => listener(update));
  }
}

function makeContact(id: string, seed: CryptoKey, myRole: 0 | 1): ContactRecord {
  return {
    id,
    seed,
    myRole,
    addedAt: 0,
    lastChatAt: 0,
  };
}

async function seed(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new Uint8Array(32).fill(1),
    'HKDF',
    false,
    ['deriveBits'],
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe('ContactPresenceManager', () => {
  it('announces own-role tags and watches peer-role tags only', async () => {
    const socket = new FakePresenceSocket();
    const ownSeed = await seed();
    const otherSeed = await seed();
    const manager = new ContactPresenceManager(socket, {
      deriveTag: async (key, role, day) =>
        `${key === ownSeed ? 'a' : 'b'}${role}-${day}`,
      daysFor: () => [10],
      onError: (error) => {
        throw error;
      },
    });

    manager.start([
      makeContact('first', ownSeed, 0),
      makeContact('second', otherSeed, 1),
    ]);
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    expect(socket.sent[0]).toEqual({
      announce: ['a0-10', 'b1-10'],
      watch: ['a1-10', 'b0-10'],
    });
    manager.stop();
  });

  it('resyncs on reconnect, heartbeat and contact changes', async () => {
    vi.useFakeTimers();
    const socket = new FakePresenceSocket();
    let currentDay = 1;
    const manager = new ContactPresenceManager(socket, {
      deriveTag: async (_key, role, day) => `${role}-${day}`,
      daysFor: () => [currentDay],
      now: () => 86_400_000,
      onError: (error) => {
        throw error;
      },
    });
    const one = makeContact('one', await seed(), 0);
    const two = makeContact('two', await seed(), 1);
    manager.start([one]);
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));
    socket.connectedAgain();
    await vi.waitFor(() => expect(socket.sent).toHaveLength(2));
    currentDay = 2;
    await vi.advanceTimersByTimeAsync(PRESENCE_HEARTBEAT_MS);
    expect(socket.sent).toHaveLength(3);
    expect(socket.sent[2]?.announce).toEqual(['0-2']);
    expect(socket.sent[2]?.watch).toEqual(['1-2']);
    manager.updateContacts([one, two]);
    await vi.waitFor(() => expect(socket.sent).toHaveLength(4));
    expect(socket.sent[3]?.announce).toHaveLength(2);
    expect(socket.sent[3]?.watch).toHaveLength(2);
    manager.stop();
  });

  it('maps presence only to known contacts and reacts to watched tag updates', async () => {
    const socket = new FakePresenceSocket();
    const changed = vi.fn();
    const manager = new ContactPresenceManager(socket, {
      deriveTag: async (_key, role) => `${role}-known`,
      daysFor: () => [1],
      onChange: changed,
      onError: (error) => {
        throw error;
      },
    });
    manager.start([makeContact('contact-id', await seed(), 0)]);
    await vi.waitFor(() => expect(socket.sent).toHaveLength(1));

    socket.receivePresence(['1-known', 'unrelated-tag']);
    expect([...manager.onlineContactIds]).toEqual(['contact-id']);
    socket.receiveUpdate({ tag: '1-known', online: false });
    expect([...manager.onlineContactIds]).toEqual([]);
    socket.receiveUpdate({ tag: 'unrelated-tag', online: true });
    expect([...manager.onlineContactIds]).toEqual([]);
    manager.stop();
    expect(socket.sent.at(-1)).toEqual({ announce: [], watch: [] });
    expect(changed).toHaveBeenCalled();
  });
});
