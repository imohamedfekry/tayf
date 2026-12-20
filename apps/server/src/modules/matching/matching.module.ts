import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisModule } from '../../redis/redis.module.js';
import { MatchingGateway } from './matching.gateway.js';
import { MatchingService } from './matching.service.js';
import { VoiceModule } from '../../voice/voice.module.js';
import { PairTicketService } from './pair-ticket.service.js';
import { StoresModule } from '../../storage/stores.module.js';

@Module({
  imports: [RedisModule, VoiceModule, StoresModule],
  providers: [
    MatchingService,
    MatchingGateway,
    {
      provide: PairTicketService,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new PairTicketService(config.getOrThrow<string>('PAIR_TICKET_SECRET')),
    },
  ],
})
export class MatchingModule {}