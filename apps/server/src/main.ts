import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './modules/app.module.js';
import { AppIoAdapter } from './redis/app-io.adapter.js';
import { RedisService } from './redis/redis.service.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, new NodeAdapter(), {
    // logger: false,
  });
  const config = app.get(ConfigService);
  const useRedisAdapter = config.getOrThrow<string>('SOCKET_ADAPTER') === 'redis';
  const ioAdapter = new AppIoAdapter(
    app,
    app.get(RedisService),
    useRedisAdapter,
  );
  if (useRedisAdapter) await ioAdapter.connect();
  app.useWebSocketAdapter(ioAdapter);

  app.enableCors({ origin: config.getOrThrow<string>('WEB_ORIGIN') });
  app.enableShutdownHooks();

  await app.listen(config.getOrThrow<number>('PORT'));
}

await bootstrap();
