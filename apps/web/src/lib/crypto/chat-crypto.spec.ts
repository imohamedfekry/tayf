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

  it('exposes matching canonical transcripts and complementary roles', async () => {
    const { a, b } = await pair();
    const first = a.publicKey.findIndex((value, index) => value !== b.publicKey[index]);
    const aFirst = first < 0 || a.publicKey[first]! < b.publicKey[first]!;
    const expected = new Uint8Array([
      ...(aFirst ? a.publicKey : b.publicKey),
      ...(aFirst ? b.publicKey : a.publicKey),
    ]);
    expect(a.transcript).toEqual(b.transcript);
    expect(a.myRole).not.toBe(b.myRole);
    expect(a.transcript).toEqual(expected);
  });

  it('transfers the non-extractable contact seed once and retains it through destroy', async () => {
    const a = await ChatCrypto.create();
    const b = await ChatCrypto.create();
    await a.establish(b.publicKey);
    a.destroy();
    const seed = a.takeContactSeed();
    expect(seed.algorithm.name).toBe('HKDF');
    expect(seed.extractable).toBe(false);
    expect(() => a.takeContactSeed()).toThrow(ChatCryptoError);
  });

  it('allows discarding an untaken contact seed', async () => {
    const a = await ChatCrypto.create();
    const b = await ChatCrypto.create();
    await a.establish(b.publicKey);
    a.discardContactSeed();
    expect(() => a.takeContactSeed()).toThrow(ChatCryptoError);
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

  it('round-trips proof messages without accepting them as text', async () => {
    const { a, b } = await pair();
    const proof = crypto.getRandomValues(new Uint8Array(32));
    const message = await a.encryptProof(proof);
    expect(await b.decryptProof(message)).toEqual(proof);
    await expect(b.decryptText(message)).rejects.toThrow(ChatCryptoError);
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

  it('round-trips voice bytes and preserves mime in both directions', async () => {
    const { a, b } = await pair();
    const audio = crypto.getRandomValues(new Uint8Array(4096));
    const message = await a.encryptVoice(audio, 'audio/webm;codecs=opus');
    const opened = await b.decryptVoice(message);
    expect(opened.mime).toBe('audio/webm;codecs=opus');
    expect(opened.audio).toEqual(audio);

    const reply = await b.encryptVoice(new Uint8Array([1, 2, 3]), 'audio/mp4');
    const openedReply = await a.decryptVoice(reply);
    expect(openedReply.mime).toBe('audio/mp4');
    expect(openedReply.audio).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('pads voice plaintext to hide small length differences', async () => {
    const { a } = await pair();
    const short = await a.encryptVoice(new Uint8Array(5), 'audio/webm');
    const longer = await a.encryptVoice(new Uint8Array(30), 'audio/webm');
    expect(short.ct.length).toBe(longer.ct.length);
  });

  it('detects voice tampering and rejects replayed voice messages', async () => {
    const { a, b } = await pair();
    const tampered = await a.encryptVoice(new Uint8Array([1, 2]), 'audio/ogg');
    tampered.ct[0] = tampered.ct[0]! ^ 1;
    await expect(b.decryptVoice(tampered)).rejects.toThrow(ChatCryptoError);

    const message = await a.encryptVoice(new Uint8Array([3, 4]), 'audio/ogg');
    await b.decryptVoice(message);
    await expect(b.decryptVoice(message)).rejects.toThrow(ChatCryptoError);
  });

  it('rejects out-of-order voice messages', async () => {
    const { a, b } = await pair();
    const first = await a.encryptVoice(new Uint8Array([1]), 'audio/webm');
    const second = await a.encryptVoice(new Uint8Array([2]), 'audio/webm');
    await expect(b.decryptVoice(second)).resolves.toMatchObject({ audio: new Uint8Array([2]) });
    await expect(b.decryptVoice(first)).rejects.toThrow(ChatCryptoError);
  });

  it('does not open text as voice or voice as text', async () => {
    const { a, b } = await pair();
    const text = await a.encryptText('not voice');
    await expect(b.decryptVoice(text)).rejects.toThrow(ChatCryptoError);
    const voice = await a.encryptVoice(new Uint8Array([1]), 'audio/webm');
    await expect(b.decryptText(voice)).rejects.toThrow(ChatCryptoError);
  });

  it('rejects oversized voice without consuming the next counter', async () => {
    const { a } = await pair();
    await expect(a.encryptVoice(new Uint8Array(400_000), 'audio/webm')).rejects.toThrow(
      ChatCryptoError,
    );
    expect((await a.encryptText('next')).n).toBe(0);
  });

  it('rejects malformed voice layouts and unsupported mime types', async () => {
    const { a, b } = await pair();
    const malformed = await a.seal(MsgType.Voice, new Uint8Array([8, 1, 2]));
    await expect(b.decryptVoice(malformed)).rejects.toThrow(ChatCryptoError);

    const unsupportedMime = new TextEncoder().encode('video/webm');
    const unsupported = await a.seal(
      MsgType.Voice,
      new Uint8Array([unsupportedMime.length, ...unsupportedMime, 1]),
    );
    await expect(b.decryptVoice(unsupported)).rejects.toThrow(ChatCryptoError);
  });

  it('rejects empty audio and invalid mime values', async () => {
    const { a } = await pair();
    await expect(a.encryptVoice(new Uint8Array(), 'audio/webm')).rejects.toThrow(ChatCryptoError);
    await expect(a.encryptVoice(new Uint8Array([1]), '')).rejects.toThrow(ChatCryptoError);
    await expect(a.encryptVoice(new Uint8Array([1]), 'application/octet-stream')).rejects.toThrow(
      ChatCryptoError,
    );
  });
});