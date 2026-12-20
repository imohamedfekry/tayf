import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { RedisService } from './redis.service.js';

export class AppIoAdapter extends IoAdapter {
  private pubClient?: ReturnType<RedisService['duplicate']>;
  private subClient?: ReturnType<RedisService['duplicate']>;

  constructor(
    app: object,
    private readonly redisService: RedisService,
    private readonly useRedis: boolean,
  ) {
    super(app);
  }

  async connect(): Promise<void> {
    if (!this.useRedis) return;
    this.pubClient = this.redisService.duplicate();
    this.subClient = this.redisService.duplicate();
    try {
      await Promise.all([this.pubClient.connect(), this.subClient.connect()]);
    } catch (error) {
      await Promise.all([
        this.closeRedisClient(this.pubClient),
        this.closeRedisClient(this.subClient),
      ]);
      throw error;
    }
  }

  override async close(server: Server): Promise<void> {
    try {
      await super.close(server);
    } finally {
      await Promise.all([
        this.closeRedisClient(this.pubClient),
        this.closeRedisClient(this.subClient),
      ]);
    }
  }

  override createIOServer(port: number | undefined, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options);
    if (this.useRedis) {
      if (!this.pubClient || !this.subClient) {
        throw new Error('Redis Socket.IO adapter has not connected');
      }
      server.adapter(createAdapter(this.pubClient, this.subClient));
    }
    return server;
  }

  private async closeRedisClient(client: RedisService['client'] | undefined): Promise<void> {
    if (!client || client.status === 'end') return;
    try {
      await client.quit();
    } catch {
      client.disconnect();
    }
  }
}
