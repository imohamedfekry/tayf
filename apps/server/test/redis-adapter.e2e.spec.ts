import { randomBytes } from 'node:crypto';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppIoAdapter } from '../src/redis/app-io.adapter.js';
import { RedisService } from '../src/redis/redis.service.js';
import { AppModule } from '../src/modules/app.module.js';
import { storageKeys } from '../src/storage/storage.constants.js';

let apps: NestNodeApplication[] = [];
let urls: string[] = [];
let clients: Socket[] = [];

async function createServer(): Promise<{ app: NestNodeApplication; url: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(
    new NodeAdapter(),
  );
  const adapter = new AppIoAdapter(app, app.get(RedisService), true);
  await adapter.connect();
  app.useWebSocketAdapter(adapter);
  await app.listen(0);
  const address = app.getHttpServer().address();
  if (!address || typeof address === 'string') {
    throw new Error('The test server did not bind to a TCP port');
  }
  const { port } = address;
  return { app, url: `http://127.0.0.1:${port}` };
}

function connect(url: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const client = io(url, { transports: ['websocket'], forceNew: true });
    clients.push(client);
    client.once('connect', () => resolve(client));
    client.once('connect_error', reject);
  });
}

function waitFor(client: Socket, event: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`timeout: ${event}`)), 3000);
    client.once(event, (payload) => {
      clearTimeout(timeout);
      resolve(payload as Record<string, unknown>);
    });
  });
}

const publicKey = () =>
  Buffer.concat([Buffer.from([4]), randomBytes(64)]);

beforeAll(async () => {
  const redisUrl =
    process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:16379';
  process.env.REDIS_URL = redisUrl;
  process.env.STORE_DRIVER = 'redis';
  process.env.SOCKET_ADAPTER = 'redis';

  const first = await createServer();
  const second = await createServer();
  apps = [first.app, second.app];
  urls = [first.url, second.url];
});

afterEach(() => {
  clients.forEach((client) => client.disconnect());
  clients = [];
});

afterAll(async () => {
  await Promise.all(apps.map((app) => app.close()));
});

describe('Redis Socket.IO adapter', () => {
  it('matches clients across servers and relays encrypted chat payloads', async () => {
    const [a, b] = await Promise.all([connect(urls[0]!), connect(urls[1]!)]);
    const waiting = waitFor(a, 'waiting');
    a.emit('find_partner');
    await waiting;

    const found = Promise.all([
      waitFor(a, 'partner_found'),
      waitFor(b, 'partner_found'),
    ]);
    b.emit('find_partner');
    const [pairA, pairB] = await found;
    expect(pairA.roomId).toBe(pairB.roomId);

    const attached = Promise.all([
      waitFor(a, 'pair_attached'),
      waitFor(b, 'pair_attached'),
    ]);
    a.emit('pair_attach', pairA);
    b.emit('pair_attach', pairB);
    await attached;

    const keyReceived = waitFor(b, 'key_exchange');
    a.emit('key_exchange', { pub: publicKey() });
    await keyReceived;

    const iv = randomBytes(12);
    const ct = randomBytes(40);
    const message = waitFor(b, 'message');
    a.emit('message', { iv, ct, n: 0 });
    const received = await message;
    expect(received.n).toBe(0);
    expect(Buffer.from(received.iv as Uint8Array).equals(iv)).toBe(true);
    expect(Buffer.from(received.ct as Uint8Array).equals(ct)).toBe(true);
    const redis = apps[0]!.get(RedisService).client;
    await redis.del(storageKeys.pair(pairA.roomId as string));
  });
});
