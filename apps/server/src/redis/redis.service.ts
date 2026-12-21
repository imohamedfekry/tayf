import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
    readonly client: Redis;

    constructor(config: ConfigService) {
        this.client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
            lazyConnect: true,
        });
        this.client.on('error', (e: any) => {
            const inner = e.errors
                ?.map((x: any) => `${x.address}:${x.port} ${x.code}`)
                .join(' | ');
            console.error('[redis]', e.code ?? '', inner ?? e.message);
        });
    }

    duplicate(): Redis {
        const client = this.client.duplicate({ lazyConnect: true });
        client.on('error', (error: Error) => {
            console.error('[redis]', error.message);
        });
        return client;
    }

    
    async onModuleDestroy(): Promise<void> {
        try {
            await this.client.quit();
        } catch {
            this.client.disconnect();
        }
    }
}