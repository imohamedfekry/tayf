import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CONSENT_TTL_MS,
  INVITE_DECLINE_COOLDOWN_MS,
  INVITE_TTL_MS,
  MAX_ANNOUNCE_TAGS,
  MAX_WATCH_TAGS,
  PRESENCE_TTL_MS,
  storageKeys,
} from './storage.constants.js';
import {
  MemoryConsentStore,
  MemoryInviteStore,
  MemoryPresenceStore,
} from './memory-stores.js';
import {
  RedisConsentStore,
  RedisInviteStore,
  RedisPresenceStore,
} from './redis-stores.js';
import type { ConsentStore, InviteStore, PresenceStore } from './storage.interfaces.js';

type StoreSet = {
  consent: ConsentStore;
  presence: PresenceStore;
  invite: InviteStore;
  close: () => Promise<void>;
};

const memoryStores = (): StoreSet => ({
  consent: new MemoryConsentStore(),
  presence: new MemoryPresenceStore(),
  invite: new MemoryInviteStore(),
  close: async () => {},
});

const testRedisUrl = process.env.TEST_REDIS_URL;
const redisStoreDescribe = testRedisUrl ? describe : describe.skip;

async function verifyStoreContracts(createStores: () => StoreSet): Promise<void> {
  const stores = createStores();
  const suffix = randomUUID();
  const voiceKey = `voice:voice-room:${suffix}`;
  const keepKey = `keep:keep-room:${suffix}`;
  try {
    expect(await stores.consent.request(voiceKey, 0)).toBe('sent');
    expect(await stores.consent.request(voiceKey, 0)).toBe('ignored');
    expect(await stores.consent.request(keepKey, 0)).toBe('sent');
    expect(await stores.consent.respond(voiceKey, 0, true)).toBe('ignored');
    expect(await stores.consent.respond(voiceKey, 1, false)).toBe('declined');
    expect(await stores.consent.request(voiceKey, 0)).toBe('declined');
    expect(await stores.consent.request(voiceKey, 1)).toBe('sent');
    expect(await stores.consent.request(voiceKey, 0)).toBe('unlocked');
    expect(await stores.consent.isOpen(voiceKey)).toBe(true);
    expect(await stores.consent.isOpen(keepKey)).toBe(false);
    await stores.consent.clear(voiceKey);
    expect(await stores.consent.isOpen(voiceKey)).toBe(false);

    const tagA = `tag-a:${suffix}`;
    const tagB = `tag-b:${suffix}`;
    await stores.presence.announce([tagA, tagB], 'socket-a', PRESENCE_TTL_MS);
    await stores.presence.announce([tagB], 'socket-b', PRESENCE_TTL_MS);
    expect((await stores.presence.online([tagA, tagB])).sort()).toEqual(
      ['socket-a', 'socket-b'],
    );
    await stores.presence.withdraw([tagA], 'socket-a');
    expect(await stores.presence.online([tagA])).toEqual([]);
    expect(await stores.presence.online([tagB])).toEqual(['socket-a', 'socket-b']);
    await stores.presence.withdraw([tagB], 'socket-a');
    expect(await stores.presence.online([tagB])).toEqual(['socket-b']);

    const inviteId = `invite:${suffix}`;
    await stores.invite.create(inviteId, 'invite-payload', INVITE_TTL_MS);
    expect(await stores.invite.take(inviteId)).toBe('invite-payload');
    expect(await stores.invite.take(inviteId)).toBeNull();
    expect(await stores.invite.cooldown(tagA, tagB)).toBe(true);
    expect(await stores.invite.cooldown(tagA, tagB)).toBe(false);
    expect(await stores.invite.cooldown(tagB, tagA)).toBe(true);
  } finally {
    await stores.close();
  }
}

describe('storage contracts', () => {
  it('implements consent, per-tag presence, and invite behavior in memory', async () => {
    await verifyStoreContracts(memoryStores);
  });

  it('expires memory presence members per socket', async () => {
    const presence = new MemoryPresenceStore();
    vi.useFakeTimers();
    try {
      await presence.announce(['tag'], 'socket-a', PRESENCE_TTL_MS);
      vi.advanceTimersByTime(PRESENCE_TTL_MS + 1);
      expect(await presence.online(['tag'])).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('expires memory invites and cooldowns', async () => {
    const invite = new MemoryInviteStore();
    vi.useFakeTimers();
    try {
      await invite.create('invite', 'value', 100);
      vi.advanceTimersByTime(101);
      expect(await invite.take('invite')).toBeNull();

      expect(await invite.cooldown('from', 'to')).toBe(true);
      vi.advanceTimersByTime(INVITE_DECLINE_COOLDOWN_MS + 1);
      expect(await invite.cooldown('from', 'to')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows only one concurrent invite take and cooldown acquisition in memory', async () => {
    const invites = new MemoryInviteStore();
    await invites.create('invite', 'value', INVITE_TTL_MS);
    const takes = await Promise.all([invites.take('invite'), invites.take('invite')]);
    expect(takes.filter(Boolean)).toHaveLength(1);

    const cooldowns = await Promise.all([
      invites.cooldown('from', 'to'),
      invites.cooldown('from', 'to'),
    ]);
    expect(cooldowns.filter(Boolean)).toHaveLength(1);
  });

  it('enforces announcement and watch tag limits', async () => {
    const presence = new MemoryPresenceStore();
    const excessTags = Array.from({ length: MAX_ANNOUNCE_TAGS + 1 }, (_, index) => `${index}`);
    await expect(presence.announce(excessTags, 'socket', PRESENCE_TTL_MS)).rejects.toThrow(
      'At most',
    );
    await expect(presence.online(Array.from({ length: MAX_WATCH_TAGS + 1 }, (_, index) => `${index}`)))
      .rejects.toThrow('At most');
  });

});

redisStoreDescribe('Redis storage contracts', () => {
  let redis: Redis;

  beforeAll(async () => {
    redis = new Redis(testRedisUrl!, { lazyConnect: true });
    await redis.connect();
  });

  afterAll(async () => {
    await redis.quit();
  });

  it('implements consent, per-tag presence, and invite behavior', async () => {
    await verifyStoreContracts(() => ({
      consent: new RedisConsentStore(redis),
      presence: new RedisPresenceStore(redis),
      invite: new RedisInviteStore(redis),
      close: async () => {},
    }));
  });

  it('atomically takes an invite once and acquires a decline cooldown once', async () => {
    const invites = new RedisInviteStore(redis);
    const suffix = randomUUID();
    const inviteId = `invite:${suffix}`;
    await invites.create(inviteId, 'value', INVITE_TTL_MS);
    const takes = await Promise.all([invites.take(inviteId), invites.take(inviteId)]);
    expect(takes.filter(Boolean)).toHaveLength(1);

    const cooldowns = await Promise.all([
      invites.cooldown(`from:${suffix}`, `to:${suffix}`),
      invites.cooldown(`from:${suffix}`, `to:${suffix}`),
    ]);
    expect(cooldowns.filter(Boolean)).toHaveLength(1);
  });

  it('expires presence and invite keys and applies TTLs to every created key', async () => {
    const suffix = randomUUID();
    const consent = new RedisConsentStore(redis);
    const presence = new RedisPresenceStore(redis);
    const invites = new RedisInviteStore(redis);
    const voiceKey = `voice:ttl-room:${suffix}`;
    const keepKey = `keep:ttl-room:${suffix}`;
    const tag = `tag:${suffix}`;
    const inviteId = `ttl-invite:${suffix}`;
    const fromTag = `from:${suffix}`;
    const toTag = `to:${suffix}`;

    await consent.request(voiceKey, 0);
    await consent.request(keepKey, 0);
    await presence.announce([tag], 'socket', 100);
    await invites.create(inviteId, 'value', 100);
    expect(await invites.cooldown(fromTag, toTag)).toBe(true);

    const liveKeys = [
      storageKeys.voice(`ttl-room:${suffix}`),
      storageKeys.keep(`ttl-room:${suffix}`),
      storageKeys.presence(tag),
      storageKeys.invite(inviteId),
      storageKeys.inviteCooldown(fromTag, toTag),
    ];
    const ttls = await Promise.all(liveKeys.map((key) => redis.pttl(key)));
    expect(ttls.every((ttl) => ttl > 0)).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(await presence.online([tag])).toEqual([]);
    expect(await invites.take(inviteId)).toBeNull();
    expect(await redis.exists(storageKeys.presence(tag))).toBe(0);
    expect(await redis.exists(storageKeys.invite(inviteId))).toBe(0);
  });

  it('uses the required consent TTL and disjoint voice/keep keys', async () => {
    const roomId = `same-room:${randomUUID()}`;
    const consent = new RedisConsentStore(redis);
    await consent.request(`voice:${roomId}`, 0);
    await consent.request(`keep:${roomId}`, 0);
    expect(storageKeys.voice(roomId)).not.toBe(storageKeys.keep(roomId));
    expect(await redis.pttl(storageKeys.voice(roomId))).toBeGreaterThan(CONSENT_TTL_MS - 1000);
    expect(await redis.pttl(storageKeys.keep(roomId))).toBeGreaterThan(CONSENT_TTL_MS - 1000);
  });
});
