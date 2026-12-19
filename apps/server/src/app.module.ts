import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { ThrottlerModule } from '@nestjs/throttler';
import { ChatModule } from './chat/chat.module.js';
import { validateEnvironment } from './config/validate-environment.js';
import { HealthController } from './health/health.controller.js';
import { MatchingModule } from './matching/matching.module.js';
import { ModerationModule } from './moderation/moderation.module.js';
import { RedisModule } from './redis/redis.module.js';
import { PingGateway } from './websocket/ping.gateway.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        // autoLogging: false,
        redact: {
          paths: [
            'req.remoteAddress',
            'req.ip',
            'req.ips',
            'req.socket.remoteAddress',
            'req.headers.x-forwarded-for',
            'req.headers.x-real-ip',
            'req.headers.cf-connecting-ip',
            'req.body',
            'res.body',
          ],
          censor: '[Redacted]',
        },
      },
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    MatchingModule,
    ChatModule,
    ModerationModule,
    RedisModule,
  ],
  controllers: [HealthController],
  providers: [PingGateway],
})
export class AppModule {}
