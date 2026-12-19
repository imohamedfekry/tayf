import { validateEnvironment } from './validate-environment.js';

describe('validateEnvironment', () => {
  it('applies local defaults and normalizes valid values', () => {
    expect(validateEnvironment({})).toMatchObject({
      PORT: 3001,
      REDIS_URL: 'redis://127.0.0.1:6379',
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('rejects a web URL that is not an origin', () => {
    expect(() =>
      validateEnvironment({ WEB_ORIGIN: 'http://localhost:3000/path' }),
    ).toThrow('WEB_ORIGIN must be an HTTP(S) origin without a path');
  });
});
