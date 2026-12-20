import {
  CONSENT_TTL_MS,
  INVITE_DECLINE_COOLDOWN_MS,
  INVITE_TTL_MS,
  MAX_ANNOUNCE_TAGS,
  MAX_WATCH_TAGS,
  PRESENCE_TTL_MS,
} from './storage.constants.js';
import type {
  ConsentResult,
  ConsentStore,
  InviteStore,
  PairSide,
  PresenceStore,
} from './storage.interfaces.js';

type ConsentState =
  | { kind: 'pending'; by: PairSide }
  | { kind: 'open' }
  | { kind: 'refused'; by: PairSide };
type Expiring<T> = { value: T; expiresAt: number };

export class MemoryConsentStore implements ConsentStore {
  private readonly rooms = new Map<string, Expiring<ConsentState>>();

  async request(room: string, side: PairSide): Promise<ConsentResult> {
    const state = this.get(room);
    if (!state) {
      this.set(room, { kind: 'pending', by: side });
      return 'sent';
    }
    if (state.kind === 'open' || (state.kind === 'pending' && state.by === side)) {
      return 'ignored';
    }
    if (state.kind === 'pending') {
      this.set(room, { kind: 'open' });
      return 'unlocked';
    }
    if (state.by === side) return 'declined';
    this.set(room, { kind: 'pending', by: side });
    return 'sent';
  }

  async respond(room: string, side: PairSide, accept: boolean): Promise<ConsentResult> {
    const state = this.get(room);
    if (state?.kind !== 'pending' || state.by === side) return 'ignored';
    if (accept) {
      this.set(room, { kind: 'open' });
      return 'unlocked';
    }
    this.set(room, { kind: 'refused', by: state.by });
    return 'declined';
  }

  async isOpen(room: string): Promise<boolean> {
    return this.get(room)?.kind === 'open';
  }

  async clear(room: string): Promise<void> {
    this.rooms.delete(room);
  }

  private get(room: string): ConsentState | undefined {
    const entry = this.rooms.get(room);
    if (entry && entry.expiresAt <= Date.now()) {
      this.rooms.delete(room);
      return undefined;
    }
    return entry?.value;
  }

  private set(room: string, value: ConsentState): void {
    this.rooms.set(room, {
      value,
      expiresAt: Date.now() + CONSENT_TTL_MS,
    });
  }
}

export class MemoryPresenceStore implements PresenceStore {
  private readonly tags = new Map<string, Map<string, number>>();

  async announce(
    tags: string[],
    socketId: string,
    ttlMs = PRESENCE_TTL_MS,
  ): Promise<void> {
    validateTags(tags, MAX_ANNOUNCE_TAGS);
    validateTtl(ttlMs, 'Presence TTL');
    const expiresAt = Date.now() + ttlMs;
    for (const tag of unique(tags)) {
      this.removeExpired(tag);
      let members = this.tags.get(tag);
      if (!members) {
        members = new Map();
        this.tags.set(tag, members);
      }
      members.set(socketId, expiresAt);
    }
  }

  async withdraw(tags: string[], socketId: string): Promise<void> {
    validateTags(tags, MAX_ANNOUNCE_TAGS);
    for (const tag of unique(tags)) {
      const members = this.tags.get(tag);
      members?.delete(socketId);
      if (members?.size === 0) this.tags.delete(tag);
    }
  }

  async online(tags: string[]): Promise<string[]> {
    validateTags(tags, MAX_WATCH_TAGS);
    const sockets = new Set<string>();
    for (const tag of unique(tags)) {
      this.removeExpired(tag);
      for (const socketId of this.tags.get(tag)?.keys() ?? []) sockets.add(socketId);
    }
    return [...sockets];
  }

  private removeExpired(tag: string): void {
    const members = this.tags.get(tag);
    if (!members) return;
    const now = Date.now();
    for (const [socketId, expiresAt] of members) {
      if (expiresAt <= now) members.delete(socketId);
    }
    if (members.size === 0) this.tags.delete(tag);
  }
}

export class MemoryInviteStore implements InviteStore {
  private readonly invites = new Map<string, Expiring<string>>();
  private readonly cooldowns = new Map<string, number>();

  async create(id: string, payload: string, ttlMs = INVITE_TTL_MS): Promise<void> {
    validateTtl(ttlMs, 'Invite TTL');
    this.invites.set(id, { value: payload, expiresAt: Date.now() + ttlMs });
  }

  async take(id: string): Promise<string | null> {
    const invite = this.invites.get(id);
    if (!invite || invite.expiresAt <= Date.now()) {
      this.invites.delete(id);
      return null;
    }
    this.invites.delete(id);
    return invite.value;
  }

  async cooldown(fromTag: string, toTag: string): Promise<boolean> {
    const key = cooldownKey(fromTag, toTag);
    const expiresAt = this.cooldowns.get(key);
    if (expiresAt && expiresAt > Date.now()) return false;
    this.cooldowns.set(key, Date.now() + INVITE_DECLINE_COOLDOWN_MS);
    return true;
  }
}

function validateTags(tags: string[], max: number): void {
  if (tags.length > max) throw new Error(`At most ${max} tags are allowed`);
}

function validateTtl(ttlMs: number, name: string): void {
  if (!Number.isInteger(ttlMs) || ttlMs <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function cooldownKey(fromTag: string, toTag: string): string {
  return `${fromTag}\u0000${toTag}`;
}
