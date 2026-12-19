import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodeAdapter } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import type { ClientToServerEvents, ServerToClientEvents } from '@tayf/shared';
import { io, type Socket } from 'socket.io-client';
import { AppModule } from '../src/app.module.js';

describe('server wiring (e2e)', () => {
  let app: INestApplication;
  let client: Socket<ServerToClientEvents, ClientToServerEvents> | undefined;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication(new NodeAdapter());
    await app.listen(0);
  });

  it('serves health and responds to a Socket.IO ping', async () => {
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The test server did not bind to a TCP port');
    }

    const response = await fetch(`http://127.0.0.1:${address.port}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });

    const config = app.get(ConfigService);
    const webOrigin = config.getOrThrow<string>('WEB_ORIGIN');
    const pollingUrl = `http://127.0.0.1:${address.port}/socket.io/?EIO=4&transport=polling`;
    const allowedOriginResponse = await fetch(pollingUrl, {
      headers: { Origin: webOrigin },
    });
    expect(
      allowedOriginResponse.headers.get('access-control-allow-origin'),
    ).toBe(webOrigin);
    await allowedOriginResponse.text();

    const rejectedOrigin =
      webOrigin === 'https://blocked.invalid'
        ? 'http://blocked.invalid'
        : 'https://blocked.invalid';
    const rejectedOriginResponse = await fetch(pollingUrl, {
      headers: { Origin: rejectedOrigin },
    });
    expect(
      rejectedOriginResponse.headers.get('access-control-allow-origin'),
    ).toBeNull();
    await rejectedOriginResponse.text();

    client = io(`http://127.0.0.1:${address.port}`, {
      transports: ['websocket'],
    }) as Socket<ServerToClientEvents, ClientToServerEvents>;
    const pong = new Promise<{ message: string }>((resolve, reject) => {
      client?.once('connect_error', reject);
      client?.once('pong', resolve);
    });

    await new Promise<void>((resolve, reject) => {
      client?.once('connect', resolve);
      client?.once('connect_error', reject);
    });
    client.emit('ping');
    expect(await pong).toEqual({ message: 'pong' });
  });

  afterAll(async () => {
    client?.disconnect();
    await app.close();
  });
});
