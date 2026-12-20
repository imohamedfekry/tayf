import { validateEnvironment } from './validate-environment.js';

describe('validateEnvironment', () => {
  it('applies local defaults and normalizes valid values', () => {
    expect(validateEnvironment({})).toMatchObject({
      PORT: 3001,
      REDIS_URL: 'redis://127.0.0.1:6379',
      STORE_DRIVER: 'redis',
      SOCKET_ADAPTER: 'redis',
      PAIR_TICKET_SECRET: expect.any(String),
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('rejects a web URL that is not an origin', () => {
    expect(() =>
      validateEnvironment({ WEB_ORIGIN: 'http://localhost:3000/path' }),
    ).toThrow('WEB_ORIGIN must be an HTTP(S) origin without a path');
  });

  it('requires a strong ticket secret in production', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'production' })).toThrow(
      'PAIR_TICKET_SECRET is required in production',
    );
    expect(() =>
      validateEnvironment({ NODE_ENV: 'production', PAIR_TICKET_SECRET: 'too-short' }),
    ).toThrow('PAIR_TICKET_SECRET must be at least 32 characters');
    expect(
      validateEnvironment({
        NODE_ENV: 'production',
        PAIR_TICKET_SECRET: 'x'.repeat(32),
      }).PAIR_TICKET_SECRET,
    ).toBe('x'.repeat(32));
  });

  it('validates storage and socket adapter drivers', () => {
    expect(() => validateEnvironment({ STORE_DRIVER: 'other' })).toThrow(
      'STORE_DRIVER must be either redis or memory',
    );
    expect(() => validateEnvironment({ SOCKET_ADAPTER: 'other' })).toThrow(
      'SOCKET_ADAPTER must be either redis or memory',
    );
    expect(validateEnvironment({ REDIS_URL: 'redis://localhost:6379' }).SOCKET_ADAPTER).toBe(
      'redis',
    );
  });
});
