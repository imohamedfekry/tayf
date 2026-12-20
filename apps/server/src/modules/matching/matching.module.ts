import { Module } from '@nestjs/common';
import { RedisModule } from '../../redis/redis.module.js';
import { MatchingGateway } from './matching.gateway.js';
import { MatchingService } from './matching.service.js';
import { VoiceModule } from '../../voice/voice.module.js';

@Module({
  imports: [RedisModule, VoiceModule],
  providers: [MatchingService, MatchingGateway],
})
export class MatchingModule {}