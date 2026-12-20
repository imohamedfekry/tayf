import { describe, expect, it } from 'vitest';
import { ChatCrypto } from './chat-crypto.js';
import {
  createContactProof,
  derivePresenceTag,
  derivePresenceTags,
  presenceDaySet,
  verifyContactProof,
} from './contact-crypto.js';

async function pair() {
  const a = await ChatCrypto.create();
  const b = await ChatCrypto.create();
  await Promise.all([a.establish(b.publicKey), b.establish(a.publicKey)]);
  return { a, b };
}

describe('contact crypto', () => {
  it('uses the specified HKDF info strings and proof transcript bytes', async () => {
    const seed = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(32).fill(11),
      'HKDF',
      false,
      ['deriveBits', 'deriveKey'],
    );
    const day = 20_000;
    const role = 1;
    const info = new TextEncoder().encode(`tayf/v1/presence/${role}/${day}`);
    const expectedTag = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info },
        seed,
        128,
      ),
    );
    const actualTag = await derivePresenceTag(seed, role, day);
    expect(actualTag).toBe(
      [...expectedTag].map((byte) => byte.toString(16).padStart(2, '0')).join(''),
    );

    const transcript = new Uint8Array(130).map((_, index) => index % 256);
    const proofKey = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(),
        info: new TextEncoder().encode('tayf/v1/proof-key'),
      },
      seed,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign', 'verify'],
    );
    const message = new Uint8Array([
      ...new TextEncoder().encode('tayf/v1/proof'),
      role,
      ...transcript,
    ]);
    const expectedProof = new Uint8Array(
      await crypto.subtle.sign('HMAC', proofKey, message),
    );
    expect([...await createContactProof(seed, role, transcript)]).toEqual([
      ...expectedProof,
    ]);
  });

  it('derives matching role/day tags and shared presence tags for both peers', async () => {
    const { a, b } = await pair();
    const aSeed = a.takeContactSeed();
    const bSeed = b.takeContactSeed();
    const day = Math.floor(Date.UTC(2026, 11, 20) / 86_400_000);

    await expect(derivePresenceTag(aSeed, a.myRole, day)).resolves.toBe(
      await derivePresenceTag(bSeed, a.myRole, day),
    );
    await expect(derivePresenceTags(aSeed, a.myRole, Date.UTC(2026, 11, 20, 0, 5))).resolves.toEqual(
      await derivePresenceTags(bSeed, a.myRole, Date.UTC(2026, 11, 20, 0, 5)),
    );
  });

  it('separates tags by day, owner role, and shared secret', async () => {
    const { a, b } = await pair();
    const other = await pair();
    const seed = a.takeContactSeed();
    const peerSeed = b.takeContactSeed();
    const otherSeed = other.a.takeContactSeed();

    const day = Math.floor(Date.UTC(2026, 11, 20) / 86_400_000);
    const tag = await derivePresenceTag(seed, a.myRole, day);
    await expect(derivePresenceTag(peerSeed, b.myRole, day)).resolves.not.toBe(tag);
    await expect(derivePresenceTag(seed, a.myRole, day + 1)).resolves.not.toBe(tag);
    await expect(derivePresenceTag(otherSeed, a.myRole, day)).resolves.not.toBe(tag);
    expect(tag).toMatch(/^[0-9a-f]{32}$/);
  });

  it('includes adjacent UTC days only within 15 minutes of midnight', () => {
    const day = Math.floor(Date.UTC(2026, 11, 20) / 86_400_000);
    expect(presenceDaySet(Date.UTC(2026, 11, 20, 0, 15))).toEqual([day - 1, day]);
    expect(presenceDaySet(Date.UTC(2026, 11, 20, 0, 15, 0, 1))).toEqual([day]);
    expect(presenceDaySet(Date.UTC(2026, 11, 20, 23, 45))).toEqual([day, day + 1]);
    expect(presenceDaySet(Date.UTC(2026, 11, 20, 23, 44, 59, 999))).toEqual([day]);
  });

  it('creates peer-verifiable transcript and role-bound proofs and rejects replay', async () => {
    const { a, b } = await pair();
    const aSeed = a.takeContactSeed();
    const bSeed = b.takeContactSeed();
    const proof = await createContactProof(aSeed, a.myRole, a.transcript);
    const reverseProof = await createContactProof(bSeed, b.myRole, b.transcript);

    expect(await verifyContactProof(bSeed, a.myRole, b.transcript, proof)).toBe(true);
    expect(await verifyContactProof(bSeed, a.myRole, b.transcript, proof)).toBe(false);
    expect(await verifyContactProof(bSeed, b.myRole, b.transcript, proof)).toBe(false);
    expect(await verifyContactProof(aSeed, b.myRole, a.transcript, reverseProof)).toBe(true);
  });

  it('rejects proofs with another seed or modified bytes', async () => {
    const { a, b } = await pair();
    const other = await pair();
    const seed = a.takeContactSeed();
    const peerSeed = b.takeContactSeed();
    const wrongSeed = other.a.takeContactSeed();
    const proof = await createContactProof(seed, a.myRole, a.transcript);
    const wrongTranscript = await createContactProof(seed, a.myRole, other.a.transcript);
    const tampered = proof.slice();
    tampered[0] ^= 1;

    expect(await verifyContactProof(peerSeed, a.myRole, b.transcript, tampered)).toBe(false);
    expect(await verifyContactProof(wrongSeed, a.myRole, b.transcript, proof)).toBe(false);
    expect(await verifyContactProof(peerSeed, a.myRole, b.transcript, proof)).toBe(true);
    expect(await verifyContactProof(peerSeed, a.myRole, b.transcript, wrongTranscript)).toBe(false);
  });
});

