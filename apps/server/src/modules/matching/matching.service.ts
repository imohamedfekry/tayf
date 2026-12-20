import { Injectable, OnModuleInit } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service.js';
const QUEUE = 'q:wait';
const WAIT_TTL = 60; // seconds
const MATCH_OR_WAIT = `
-- KEYS[1] = اسم الـ ZSET (الطابور)
-- ARGV[1] = ID المستخدم الحالي
-- ARGV[2] = مدة الانتظار بالثواني (TTL)

-- الوقت من Redis نفسه (مش من الـ client) عشان مفيش مشاكل في اختلاف الساعات
local t   = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local ttl = tonumber(ARGV[2]) * 1000

-- 1) نضّف كل اللي انتهت صلاحيتهم
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)

-- 2) شيل نفسي لو كنت موجود (يمنع التكرار ومنع إني أتوصّل بنفسي)
redis.call('ZREM', KEYS[1], ARGV[1])

-- 3) هات أقدم واحد مستني (أقل score = أقرب انتهاء = أقدم دخول)
local r = redis.call('ZPOPMIN', KEYS[1])
if r[1] then
  return r[1]
end

-- 4) مفيش حد، يبقى أنا اللي أستنى
redis.call('ZADD', KEYS[1], now + ttl, ARGV[1])
return false
`;


@Injectable()
export class MatchingService implements OnModuleInit {
  constructor(private readonly redis: RedisService) {}

  onModuleInit() {
    this.redis.client.defineCommand('matchOrWait', {
      numberOfKeys: 1,
      lua: MATCH_OR_WAIT,
    });
  }

  /** returns the partner's ID if matched, or null if queued */
  async matchOrWait(id: string): Promise<string | null> {
    const client = this.redis.client as typeof this.redis.client & {
      matchOrWait: (queue: string, id: string, ttl: number) => Promise<string | null>;
    };
    const r = await client.matchOrWait(QUEUE, id, WAIT_TTL);
    return r || null;
  }

  async cancel(id: string): Promise<void> {
    await this.redis.client.multi().zrem(QUEUE, 0, id).del(`w:${id}`).exec();
  }
}