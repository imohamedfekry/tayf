import type { AddressInfo } from 'node:net';
import { Test } from '@nestjs/testing';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { io, type Socket } from 'socket.io-client';
import type { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/modules/app.module.js';
import { RedisService } from '../src/redis/redis.service.js';
import { randomBytes } from 'node:crypto';
import { MAX_TEXT_CT_BYTES } from '@tayf/shared';

let app: NestNodeApplication;
let redis: Redis;
let url: string;
let clients: Socket[] = [];

const connect = () =>
  
  new Promise<Socket>((resolve, reject) => {
    const c = io(url, { transports: ['websocket'], forceNew: true });
    clients.push(c);
    c.once('connect', () => resolve(c));
    c.once('connect_error', reject);
  });

const waitFor = (c: Socket, ev: string, ms = 2000) =>
  new Promise<any>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout: ${ev}`)), ms);
    c.once(ev, (p) => { clearTimeout(t); resolve(p); });
  });

const noEvent = (c: Socket, ev: string, ms = 500) =>
  new Promise<void>((resolve, reject) => {
    const h = () => reject(new Error(`unexpected: ${ev}`));
    c.once(ev, h);
    setTimeout(() => { c.off(ev, h); resolve(); }, ms);
  });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
  await app.listen(0);
  const { port } = app.getHttpServer().address() as AddressInfo;
  url = `http://127.0.0.1:${port}`;
  redis = app.get(RedisService).client;
});

beforeEach(async () => {
  const keys = await redis.keys('w:*');
  await redis.del('q:wait', ...keys);
});

afterEach(() => {
  clients.forEach((c) => c.disconnect());
  clients = [];
});

afterAll(async () => {
  await app.close();
});

describe('matching', () => {
  it('A waits, B matches A, C waits', async () => {
    const a = await connect();
    const b = await connect();
    const c = await connect();

    let w = waitFor(a, 'waiting');
    a.emit('find_partner');
    await w;

    const fa = waitFor(a, 'partner_found');
    const fb = waitFor(b, 'partner_found');
    b.emit('find_partner');
    const [pa, pb] = await Promise.all([fa, fb]);
    expect(pa.roomId).toBe(pb.roomId);

    w = waitFor(c, 'waiting');
    c.emit('find_partner');
    await w;
  });

  it('leave notifies the partner', async () => {
    const a = await connect();
    const b = await connect();
    let w = waitFor(a, 'waiting');
    a.emit('find_partner');
    await w;
    const found = Promise.all([waitFor(a, 'partner_found'), waitFor(b, 'partner_found')]);
    b.emit('find_partner');
    await found;

    const left = waitFor(a, 'partner_left');
    b.emit('leave');
    await left;
  });

  it('abrupt disconnect notifies the partner', async () => {
    const a = await connect();
    const b = await connect();
    let w = waitFor(a, 'waiting');
    a.emit('find_partner');
    await w;
    const found = Promise.all([waitFor(a, 'partner_found'), waitFor(b, 'partner_found')]);
    b.emit('find_partner');
    await found;

    const left = waitFor(b, 'partner_left');
    a.disconnect();
    await left;
  });

  it('never matches with a disconnected (ghost) user', async () => {
    const a = await connect();
    let w = waitFor(a, 'waiting');
    a.emit('find_partner');
    await w;
    a.disconnect();
    await new Promise((r) => setTimeout(r, 200));

    const d = await connect();
    w = waitFor(d, 'waiting');
    d.emit('find_partner');
    await w;
    await noEvent(d, 'partner_found');
  });
});
async function pair() {
  const a = await connect();
  const b = await connect();
  const w = waitFor(a, 'waiting');
  a.emit('find_partner');
  await w;
  const found = Promise.all([waitFor(a, 'partner_found'), waitFor(b, 'partner_found')]);
  b.emit('find_partner');
  await found;
  return { a, b };
}

const pub = () => Buffer.concat([Buffer.from([4]), randomBytes(64)]);

async function withKey(a: Socket, b: Socket) {
  const got = waitFor(b, 'key_exchange');
  a.emit('key_exchange', { pub: pub() });
  await got;
}

describe('chat relay', () => {
  it('relays the public key to the partner only', async () => {
    const { a, b } = await pair();
    const key = pub();
    const got = waitFor(b, 'key_exchange');
    const echo = noEvent(a, 'key_exchange');
    a.emit('key_exchange', { pub: key });
    expect(Buffer.from((await got).pub).equals(key)).toBe(true);
    await echo;
  });

  it('ignores a second key_exchange in the same chat', async () => {
    const { a, b } = await pair();
    await withKey(a, b);
    const none = noEvent(b, 'key_exchange');
    a.emit('key_exchange', { pub: pub() });
    await none;
  });

  it('drops a key with the wrong size', async () => {
    const { a, b } = await pair();
    const none = noEvent(b, 'key_exchange');
    a.emit('key_exchange', { pub: randomBytes(64) });
    await none;
  });

  it('relays ciphertext untouched and adds nothing', async () => {
    const { a, b } = await pair();
    await withKey(a, b);
    const iv = randomBytes(12);
    const ct = randomBytes(40);
    const got = waitFor(b, 'message');
    a.emit('message', { iv, ct, n: 7, extra: 'x' });
    const m = await got;
    expect(Object.keys(m).sort()).toEqual(['ct', 'iv', 'n']);
    expect(m.n).toBe(7);
    expect(Buffer.from(m.iv).equals(iv)).toBe(true);
    expect(Buffer.from(m.ct).equals(ct)).toBe(true);
  });

  it('drops a message sent before the sender exchanged a key', async () => {
    const { a, b } = await pair();
    const none = noEvent(b, 'message');
    a.emit('message', { iv: randomBytes(12), ct: randomBytes(40), n: 0 });
    await none;
  });

  it.each([
    ['bad iv length', () => ({ iv: randomBytes(8), ct: randomBytes(40), n: 0 })],
    ['ct too short', () => ({ iv: randomBytes(12), ct: randomBytes(8), n: 0 })],
    ['ct too large', () => ({ iv: randomBytes(12), ct: randomBytes(MAX_TEXT_CT_BYTES + 1), n: 0 })],
    ['negative counter', () => ({ iv: randomBytes(12), ct: randomBytes(40), n: -1 })],
    ['non-binary ct', () => ({ iv: randomBytes(12), ct: 'hello', n: 0 })],
  ])('drops an invalid message: %s', async (_name, make) => {
    const { a, b } = await pair();
    await withKey(a, b);
    const none = noEvent(b, 'message');
    a.emit('message', make());
    await none;
  });

  it('never leaks to another chat', async () => {
    const p1 = await pair();
    const p2 = await pair();
    const nk = noEvent(p2.a, 'key_exchange');
    const nk2 = noEvent(p2.b, 'key_exchange');
    await withKey(p1.a, p1.b);
    await Promise.all([nk, nk2]);

    const nm = noEvent(p2.a, 'message');
    const nm2 = noEvent(p2.b, 'message');
    p1.a.emit('message', { iv: randomBytes(12), ct: randomBytes(40), n: 0 });
    await Promise.all([nm, nm2]);
  });

  it('rate-limits message bursts', async () => {
    const { a, b } = await pair();
    await withKey(a, b);
    let received = 0;
    b.on('message', () => received++);
    for (let i = 0; i < 40; i++) {
      a.emit('message', { iv: randomBytes(12), ct: randomBytes(40), n: i });
    }
    await new Promise((r) => setTimeout(r, 700));
    expect(received).toBe(30);
  });
});