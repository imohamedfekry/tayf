type Environment = Record<string, unknown>;

export function validateEnvironment(environment: Environment): Environment {
  const port = Number(environment.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const redisUrlValue = environment.REDIS_URL ?? 'redis://127.0.0.1:6379';
  if (typeof redisUrlValue !== 'string') {
    throw new Error('REDIS_URL must be a valid Redis URL');
  }

  let redisUrl: URL;
  try {
    redisUrl = new URL(redisUrlValue);
  } catch {
    throw new Error('REDIS_URL must be a valid Redis URL');
  }
  if (redisUrl.protocol !== 'redis:' && redisUrl.protocol !== 'rediss:') {
    throw new Error('REDIS_URL must use the redis: or rediss: protocol');
  }

  const webOriginValue = environment.WEB_ORIGIN ?? 'http://localhost:3000';
  if (typeof webOriginValue !== 'string') {
    throw new Error('WEB_ORIGIN must be an origin URL');
  }

  let webOrigin: URL;
  try {
    webOrigin = new URL(webOriginValue);
  } catch {
    throw new Error('WEB_ORIGIN must be an origin URL');
  }
  if (
    (webOrigin.protocol !== 'http:' && webOrigin.protocol !== 'https:') ||
    webOrigin.origin !== webOriginValue
  ) {
    throw new Error('WEB_ORIGIN must be an HTTP(S) origin without a path');
  }

  return {
    ...environment,
    PORT: port,
    REDIS_URL: redisUrl.toString(),
    WEB_ORIGIN: webOrigin.origin,
  };
}
