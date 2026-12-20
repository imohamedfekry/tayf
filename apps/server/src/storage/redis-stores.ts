import { Redis } from 'ioredis';
import {
  CONSENT_TTL_MS,
  INVITE_DECLINE_COOLDOWN_MS,
  INVITE_TTL_MS,
  MAX_ANNOUNCE_TAGS,
  MAX_WATCH_TAGS,
  PRESENCE_TTL_MS,
  storageKeys,
} from './storage.constants.js';
import type {
  ConsentResult,
  ConsentStore,
  InviteStore,
  PairSide,
  PresenceStore,
} from './storage.interfaces.js';

const consentRequestScript = `
local state = redis.call('GET', KEYS[1])
local side = ARGV[1]
local ttl = tonumber(ARGV[2])
if not state then
redis.call('SET', KEYS[1], 'pending:' .. side, 'PX', ttl)
  return 1
end
if state == 'open' or state == 'pending:' .. side then return 4 end
if string.sub(state, 1, 8) == 'pending:' then
  redis.call('SET', KEYS[1], 'open', 'PX', ttl)
  return 2
end
if state == 'refused:' .. side then return 3 end
redis.call('SET', KEYS[1], 'pending:' .. side, 'PX', ttl)
return 1
`;

const consentRespondScript = `
local state = redis.call('GET', KEYS[1])
local side = ARGV[1]
local accept = ARGV[2]
local ttl = tonumber(ARGV[3])
if not state or string.sub(state, 1, 8) ~= 'pending:' or state == 'pending:' .. side then return 4 end
if accept == '1' then
  redis.call('SET', KEYS[1], 'open', 'PX', ttl)
  return 2
end
local requester = string.sub(state, 9)
redis.call('SET', KEYS[1], 'refused:' .. requester, 'PX', ttl)
return 3
`;

const presenceAnnounceScript = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local ttl = tonumber(ARGV[1])
local socketId = ARGV[2]
for i, key in ipairs(KEYS) do
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
  redis.call('ZADD', key, now + ttl, socketId)
  redis.call('PEXPIRE', key, ttl)
end
return 1
`;

const presenceOnlineScript = `
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local online = {}
for i, key in ipairs(KEYS) do
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
  local members = redis.call('ZRANGE', key, 0, -1)
  if #members == 0 then redis.call('DEL', key) end
  for _, socketId in ipairs(members) do online[socketId] = true end
end
local result = {}
for socketId, _ in pairs(online) do table.insert(result, socketId) end
return result
`;

const presenceWithdrawScript = `
local socketId = ARGV[1]
for i, key in ipairs(KEYS) do
  redis.call('ZREM', key, socketId)
  if redis.call('ZCARD', key) == 0 then redis.call('DEL', key) end
end
return 1
`;

const inviteTakeScript = `
local value = redis.call('GET', KEYS[1])
if not value then return false end
redis.call('DEL', KEYS[1])
return value
`;

const inviteCooldownScript = `
return redis.call('SET', KEYS[1], '1', 'PX', tonumber(ARGV[1]), 'NX')
`;

function consentResult(result: number): ConsentResult {
  switch (result) {
    case 1: return 'sent';
    case 2: return 'unlocked';
    case 3: return 'declined';
    default: return 'ignored';
  }
}

export class RedisConsentStore implements ConsentStore {
  constructor(private readonly redis: Redis) {}

  async request(logicalKey: string, side: PairSide): Promise<ConsentResult> {
    const result = await this.redis.eval(
      consentRequestScript,
      1,
      storageKeys.consent(logicalKey),
      String(side),
      String(CONSENT_TTL_MS),
    );
    return consentResult(Number(result));
  }

  async respond(logicalKey: string, side: PairSide, accept: boolean): Promise<ConsentResult> {
    const result = await this.redis.eval(
      consentRespondScript,
      1,
      storageKeys.consent(logicalKey),
      String(side),
      accept ? '1' : '0',
      String(CONSENT_TTL_MS),
    );
    return consentResult(Number(result));
  }

  async isOpen(logicalKey: string): Promise<boolean> {
    return (await this.redis.get(storageKeys.consent(logicalKey))) === 'open';
  }

  async clear(logicalKey: string): Promise<void> {
    await this.redis.del(storageKeys.consent(logicalKey));
  }
}

export class RedisPresenceStore implements PresenceStore {
  constructor(private readonly redis: Redis) {}

  async announce(
    tags: string[],
    socketId: string,
    ttlMs = PRESENCE_TTL_MS,
  ): Promise<void> {
    validateTags(tags, MAX_ANNOUNCE_TAGS);
    validateTtl(ttlMs, 'Presence TTL');
    const keys = unique(tags).map(storageKeys.presence);
    if (keys.length === 0) return;
    await this.redis.eval(
      presenceAnnounceScript,
      keys.length,
      ...keys,
      String(ttlMs),
      socketId,
    );
  }

  async withdraw(tags: string[], socketId: string): Promise<void> {
    validateTags(tags, MAX_ANNOUNCE_TAGS);
    const keys = unique(tags).map(storageKeys.presence);
    if (keys.length === 0) return;
    await this.redis.eval(
      presenceWithdrawScript,
      keys.length,
      ...keys,
      socketId,
    );
  }

  async online(tags: string[]): Promise<string[]> {
    validateTags(tags, MAX_WATCH_TAGS);
    const keys = unique(tags).map(storageKeys.presence);
    if (keys.length === 0) return [];
    const result = await this.redis.eval(
      presenceOnlineScript,
      keys.length,
      ...keys,
    );
    return result as string[];
  }
}

export class RedisInviteStore implements InviteStore {
  constructor(private readonly redis: Redis) {}

  async create(id: string, payload: string, ttlMs = INVITE_TTL_MS): Promise<void> {
    validateTtl(ttlMs, 'Invite TTL');
    await this.redis.set(storageKeys.invite(id), payload, 'PX', ttlMs);
  }

  async take(id: string): Promise<string | null> {
    const result = await this.redis.eval(
      inviteTakeScript,
      1,
      storageKeys.invite(id),
    );
    return typeof result === 'string' ? result : null;
  }

  async cooldown(fromTag: string, toTag: string): Promise<boolean> {
    const result = await this.redis.eval(
      inviteCooldownScript,
      1,
      storageKeys.inviteCooldown(fromTag, toTag),
      String(INVITE_DECLINE_COOLDOWN_MS),
    );
    return result === 'OK';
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
