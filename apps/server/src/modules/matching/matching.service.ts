import { Injectable, OnModuleInit } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service.js';
const QUEUE = 'q:wait';
const WAIT_TTL = 60; // seconds
const MATCH_OR_WAIT = `
for i = 1, 20 do
  local p = redis.call('LPOP', KEYS[1])
  if not p then break end
  if p ~= ARGV[1] and redis.call('EXISTS', 'w:' .. p) == 1 then
    redis.call('DEL', 'w:' .. p)
    return p
  end
end
redis.call('SET', 'w:' .. ARGV[1], '1', 'EX', ARGV[2])
redis.call('RPUSH', KEYS[1], ARGV[1])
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
    const r = await (this.redis.client as any).matchOrWait(QUEUE, id, WAIT_TTL);
    return r || null;
  }

  async cancel(id: string): Promise<void> {
    await this.redis.client.multi().lrem(QUEUE, 0, id).del(`w:${id}`).exec();
  }
}