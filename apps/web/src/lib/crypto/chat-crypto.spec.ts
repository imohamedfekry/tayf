import { describe, expect, it } from 'vitest';
import { ChatCrypto, ChatCryptoError, MsgType } from './chat-crypto.js';

async function pair() {
  const a = await ChatCrypto.create();
  const b = await ChatCrypto.create();
  const [fa, fb] = await Promise.all([a.establish(b.publicKey), b.establish(a.publicKey)]);
  return { a, b, fa, fb };
}

describe('ChatCrypto', () => {
  it('derives the same fingerprint on both sides', async () => {
    const { fa, fb } = await pair();
    expect(fa).toBe(fb);
    expect(fa).toMatch(/^([0-9A-F]{4} ){5}[0-9A-F]{4}$/);
  });

  it('round-trips text in both directions (Arabic + emoji)', async () => {
    const { a, b } = await pair();
    const t1 = 'أهلاً يا غريب 👋';
    expect(await b.decryptText(await a.encryptText(t1))).toBe(t1);
    expect(await a.decryptText(await b.encryptText('hello'))).toBe('hello');
  });

  it('hides the message length (padding)', async () => {
    const { a } = await pair();
    const short = await a.encryptText('hi');
    const longer = await a.encryptText('x'.repeat(40));
    expect(short.ct.length).toBe(longer.ct.length);
  });

  it('rejects tampered ciphertext', async () => {
    const { a, b } = await pair();
    const m = await a.encryptText('secret');
    m.ct[0] = m.ct[0]! ^ 1;
    await expect(b.decryptText(m)).rejects.toThrow(ChatCryptoError);
  });

  it('rejects a changed counter (bound in AAD)', async () => {
    const { a, b } = await pair();
    const m = await a.encryptText('secret');
    await expect(b.decryptText({ ...m, n: m.n + 5 })).rejects.toThrow(ChatCryptoError);
  });

  it('rejects replays and out-of-order messages, allows gaps', async () => {
    const { a, b } = await pair();
    const m0 = await a.encryptText('0');
    const m1 = await a.encryptText('1');
    const m2 = await a.encryptText('2');
    expect(await b.decryptText(m0)).toBe('0');
    await expect(b.decryptText(m0)).rejects.toThrow(ChatCryptoError); // تكرار
    expect(await b.decryptText(m2)).toBe('2'); // فجوة مسموحة
    await expect(b.decryptText(m1)).rejects.toThrow(ChatCryptoError); // رجوع لورا
  });

  it('rejects a reflected message (own message sent back)', async () => {
    const { a } = await pair();
    const m = await a.encryptText('mine');
    await expect(a.decryptText(m)).rejects.toThrow(ChatCryptoError);
  });

  it('rejects the wrong message type', async () => {
    const { a, b } = await pair();
    const m = await a.encryptText('text');
    await expect(b.open(MsgType.Voice, m)).rejects.toThrow(ChatCryptoError);
  });

  it('cannot read messages from another chat', async () => {
    const p1 = await pair();
    const p2 = await pair();
    const m = await p1.a.encryptText('private');
    await expect(p2.b.decryptText(m)).rejects.toThrow(ChatCryptoError);
  });

  it('rejects our own key and malformed keys', async () => {
    const a = await ChatCrypto.create();
    await expect(a.establish(a.publicKey)).rejects.toThrow(ChatCryptoError);

    const b = await ChatCrypto.create();
    const junk = new Uint8Array(65);
    junk[0] = 4;
    crypto.getRandomValues(junk.subarray(1));
    await expect(b.establish(junk)).rejects.toThrow(ChatCryptoError);
    await expect(b.establish(new Uint8Array(64))).rejects.toThrow(ChatCryptoError);
  });

  it('refuses to seal before establishing and after destroy', async () => {
    const a = await ChatCrypto.create();
    await expect(a.encryptText('x')).rejects.toThrow(ChatCryptoError);

    const { a: p, b } = await pair();
    p.destroy();
    await expect(p.encryptText('x')).rejects.toThrow(ChatCryptoError);
    await expect(b.decryptText({ iv: new Uint8Array(12), ct: new Uint8Array(32), n: 0 })).rejects.toThrow(
      ChatCryptoError,
    );
  });

  it('rejects empty and oversized text', async () => {
    const { a } = await pair();
    await expect(a.encryptText('')).rejects.toThrow(ChatCryptoError);
    await expect(a.encryptText('x'.repeat(4001))).rejects.toThrow(ChatCryptoError);
  });
});