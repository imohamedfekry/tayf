import {
  MAX_ANNOUNCE_TAGS,
  MAX_WATCH_TAGS,
  PRESENCE_HEARTBEAT_MS,
} from '@tayf/shared';
import { derivePresenceTag, presenceDaySet } from '../crypto/contact-crypto';
import type { ContactRecord } from './contacts-db.js';

export type PresencePayload = { online: string[] };
export type PresenceUpdate = { tag: string; online: boolean };
export type PresenceSocket = {
  connected: boolean;
  emit: (
    event: 'presence_set',
    payload: { announce: string[]; watch: string[] },
  ) => unknown;
  on(event: 'connect', listener: () => void): unknown;
  on(event: 'presence', listener: (payload: PresencePayload) => void): unknown;
  on(event: 'presence_update', listener: (update: PresenceUpdate) => void): unknown;
  off(event: 'connect', listener: () => void): unknown;
  off(event: 'presence', listener: (payload: PresencePayload) => void): unknown;
  off(event: 'presence_update', listener: (update: PresenceUpdate) => void): unknown;
};

type PresenceDependencies = {
  deriveTag?: (
    seed: CryptoKey,
    role: 0 | 1,
    dayNumber: number,
  ) => Promise<string>;
  daysFor?: (now: number) => number[];
  now?: () => number;
  onChange?: (onlineContactIds: ReadonlySet<string>) => void;
  onError: (error: unknown) => void;
};

export class ContactPresenceManager {
  private contacts: ContactRecord[] = [];
  private watchTags = new Map<string, string>();
  private onlineIds = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private generation = 0;
  private contactSignature = '';
  private daySignature = '';
  private readonly seedIds = new WeakMap<CryptoKey, number>();
  private nextSeedId = 0;
  private readonly deriveTag: NonNullable<PresenceDependencies['deriveTag']>;
  private readonly daysFor: NonNullable<PresenceDependencies['daysFor']>;
  private announce: string[] = [];
  private watch: string[] = [];
  private readonly now: () => number;
  private readonly onConnect = () => this.requestPublish();
  private readonly onPresence = (payload: PresencePayload) => {
    const next = new Set<string>();
    for (const tag of payload.online) {
      const id = this.watchTags.get(tag);
      if (id) next.add(id);
    }
    this.setOnline(next);
  };
  private readonly onPresenceUpdate = ({ tag, online }: PresenceUpdate) => {
    const id = this.watchTags.get(tag);
    if (!id) return;
    const next = new Set(this.onlineIds);
    if (online) next.add(id);
    else next.delete(id);
    this.setOnline(next);
  };

  constructor(
    private readonly socket: PresenceSocket,
    private readonly dependencies: PresenceDependencies,
  ) {
    this.now = dependencies.now ?? Date.now;
    this.deriveTag = dependencies.deriveTag ?? derivePresenceTag;
    this.daysFor = dependencies.daysFor ?? presenceDaySet;
  }

  get onlineContactIds(): ReadonlySet<string> {
    return this.onlineIds;
  }

  start(contacts: ContactRecord[]): void {
    if (this.running) this.stop();
    this.running = true;
    this.contacts = contacts;
    this.socket.on('connect', this.onConnect);
    this.socket.on('presence', this.onPresence);
    this.socket.on('presence_update', this.onPresenceUpdate);
    if (this.socket.connected) this.requestPublish();
    this.timer = setInterval(
      () => this.requestPublish(),
      PRESENCE_HEARTBEAT_MS,
    );
  }

  updateContacts(contacts: ContactRecord[]): void {
    this.contacts = contacts;
    this.contactSignature = '';
    this.daySignature = '';
    this.onlineIds = new Set();
    this.dependencies.onChange?.(this.onlineIds);
    if (this.socket.connected) this.requestPublish();
  }

  stop(): void {
    const wasRunning = this.running;
    this.running = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.socket.off('connect', this.onConnect);
    this.socket.off('presence', this.onPresence);
    this.socket.off('presence_update', this.onPresenceUpdate);
    this.generation += 1;
    if (wasRunning && this.socket.connected) {
      this.socket.emit('presence_set', { announce: [], watch: [] });
    }
    this.contacts = [];
    this.watchTags.clear();
    this.announce = [];
    this.watch = [];
    this.contactSignature = '';
    this.daySignature = '';
    this.setOnline(new Set());
  }

  private async publish(): Promise<void> {
    if (!this.socket.connected) return;
    const generation = ++this.generation;
    const days = [...new Set(this.daysFor(this.now()))];
    const daySignature = days.join(',');
    const contactSignature = this.contacts
      .map(({ id, seed, myRole }) => `${id}:${myRole}:${this.seedId(seed)}`)
      .join('|');

    if (
      daySignature !== this.daySignature ||
      contactSignature !== this.contactSignature
    ) {
      const announce = new Set<string>();
      const watch = new Map<string, string>();
      await Promise.all(
        this.contacts.flatMap((contact) =>
          days.flatMap((day) => [
            this.deriveTag(contact.seed, contact.myRole, day)
              .then((tag) => announce.add(tag)),
            this.deriveTag(contact.seed, contact.myRole === 0 ? 1 : 0, day)
              .then((tag) => watch.set(tag, contact.id)),
          ]),
        ),
      );
      if (generation !== this.generation || !this.socket.connected) return;
      this.announce = [...announce];
      this.watchTags = watch;
      this.watch = [...watch.keys()];
      if (
        this.announce.length > MAX_ANNOUNCE_TAGS ||
        this.watch.length > MAX_WATCH_TAGS
      ) {
        throw new Error('contact presence tag limit exceeded');
      }
      this.daySignature = daySignature;
      this.contactSignature = contactSignature;
    }

    this.socket.emit('presence_set', {
      announce: this.announce,
      watch: this.watch,
    });
  }

  private requestPublish(): void {
    void this.publish().catch((error: unknown) =>
      this.dependencies.onError(error),
    );
  }

  private setOnline(next: Set<string>): void {
    if (
      next.size === this.onlineIds.size &&
      [...next].every((id) => this.onlineIds.has(id))
    ) {
      return;
    }
    this.onlineIds = next;
    this.dependencies.onChange?.(this.onlineIds);
  }

  private seedId(seed: CryptoKey): number {
    let id = this.seedIds.get(seed);
    if (id === undefined) {
      id = this.nextSeedId++;
      this.seedIds.set(seed, id);
    }
    return id;
  }
}
