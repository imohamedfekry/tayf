import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisModule } from '../redis/redis.module.js';
import { RedisService } from '../redis/redis.service.js';
import {
  CONSENT_STORE,
  INVITE_STORE,
  PRESENCE_STORE,
} from './storage.interfaces.js';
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

function useRedis(config: ConfigService): boolean {
  return config.getOrThrow<string>('STORE_DRIVER') === 'redis';
}

@Module({
  imports: [RedisModule],
  providers: [
    {
      provide: CONSENT_STORE,
      inject: [ConfigService, RedisService],
      useFactory: (config: ConfigService, redis: RedisService) =>
        useRedis(config) ? new RedisConsentStore(redis.client) : new MemoryConsentStore(),
    },
    {
      provide: PRESENCE_STORE,
      inject: [ConfigService, RedisService],
      useFactory: (config: ConfigService, redis: RedisService) =>
        useRedis(config) ? new RedisPresenceStore(redis.client) : new MemoryPresenceStore(),
    },
    {
      provide: INVITE_STORE,
      inject: [ConfigService, RedisService],
      useFactory: (config: ConfigService, redis: RedisService) =>
        useRedis(config) ? new RedisInviteStore(redis.client) : new MemoryInviteStore(),
    },
  ],
  exports: [CONSENT_STORE, PRESENCE_STORE, INVITE_STORE],
})
export class StoresModule {}
