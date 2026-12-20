import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodeAdapter } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/modules/app.module.js';

describe('server wiring (e2e)', () => {
  let app: INestApplication;
  let config: ConfigService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication(new NodeAdapter());
    config = app.get(ConfigService);
    app.enableCors({ origin: config.getOrThrow<string>('WEB_ORIGIN') });
    await app.listen(0);
  });

  it('serves health with CORS restricted to the web origin', async () => {
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The test server did not bind to a TCP port');
    }

    const url = `http://127.0.0.1:${address.port}/health`;
    const webOrigin = config.getOrThrow<string>('WEB_ORIGIN');
    const response = await fetch(url, { headers: { Origin: webOrigin } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('access-control-allow-origin')).toBe(webOrigin);

    const rejectedOrigin =
      webOrigin === 'https://blocked.invalid'
        ? 'http://blocked.invalid'
        : 'https://blocked.invalid';
    const rejectedOriginResponse = await fetch(url, {
      headers: { Origin: rejectedOrigin },
    });
    expect(
      rejectedOriginResponse.headers.get('access-control-allow-origin'),
    ).not.toBe(rejectedOrigin);
    expect(
      rejectedOriginResponse.headers.get('access-control-allow-origin'),
    ).not.toBe('*');
  });

  afterAll(async () => {
    await app.close();
  });
});
