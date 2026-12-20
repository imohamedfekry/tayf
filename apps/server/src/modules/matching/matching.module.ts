import { Module } from '@nestjs/common';
import { RedisModule } from '../../redis/redis.module.js';
import { MatchingGateway } from './matching.gateway.js';
import { MatchingService } from './matching.service.js';

@Module({
  imports: [RedisModule],
  providers: [MatchingService, MatchingGateway],
})
export class MatchingModule {}