import { TAG_HEX_LEN } from '@tayf/shared';
import type { ChatRole } from './chat-crypto.js';

type U8 = Uint8Array<ArrayBuffer>;

const enc = new TextEncoder();
const DAY_MS = 86_400_000;
const MIDNIGHT_WINDOW_MS = 15 * 60_000;
const TAG_BYTES = TAG_HEX_LEN / 2;
const TRANSCRIPT_BYTES = 130;
const usedContactProofs = new WeakMap<CryptoKey, Set<string>>();

export class ContactCryptoError extends Error {}
export type ContactSeed = CryptoKey;

function bytes(input: ArrayBuffer | ArrayBufferView): U8 {
  if (input instanceof ArrayBuffer) return new Uint8Array(input.slice(0));
  const out = new Uint8Array(input.byteLength);
  out.set(new Uint8Array(input.buffer, input.byteOffset, input.byteLength));
  return out;
}

function concat(...parts: Uint8Array[]): U8 {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function validateRole(role: ChatRole): void {
  if (role !== 0 && role !== 1) throw new ContactCryptoError('invalid owner role');
}

function validateTranscript(input: ArrayBuffer | Uint8Array): U8 {
  const transcript = bytes(input);
  if (transcript.length !== TRANSCRIPT_BYTES) {
    throw new ContactCryptoError('invalid chat transcript');
  }
  return transcript;
}

function hex(input: Uint8Array): string {
  return [...input].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function deriveHmacKey(
  seed: CryptoKey,
  salt: U8,
  info: U8,
): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    seed,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify'],
  );
}

/** Returns a stable, 32-character tag for an owner role and UTC calendar day. */
export async function derivePresenceTag(
  seed: CryptoKey,
  ownerRole: ChatRole,
  dayNumber: number,
): Promise<string> {
  validateRole(ownerRole);
  if (!Number.isSafeInteger(dayNumber)) {
    throw new ContactCryptoError('invalid UTC day number');
  }
  const tag = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: new Uint8Array(),
        info: enc.encode(`tayf/v1/presence/${ownerRole}/${dayNumber}`),
      },
      seed,
      TAG_BYTES * 8,
    ),
  );
  return hex(tag);
}

/** Lists the current UTC day and adjacent days when within 15 minutes of midnight. */
export function presenceDaySet(nowMs: number): number[] {
  const timestamp = nowMs;
  if (!Number.isFinite(timestamp)) throw new ContactCryptoError('invalid timestamp');
  const currentDay = Math.floor(timestamp / DAY_MS);
  const elapsed = timestamp - currentDay * DAY_MS;
  const days = [currentDay];
  if (elapsed <= MIDNIGHT_WINDOW_MS) days.push(currentDay - 1);
  if (DAY_MS - elapsed <= MIDNIGHT_WINDOW_MS) days.push(currentDay + 1);
  return days.sort((a, b) => a - b);
}

export async function derivePresenceTags(
  seed: CryptoKey,
  ownerRole: ChatRole,
  nowMs: number = Date.now(),
): Promise<string[]> {
  const days = presenceDaySet(nowMs);
  return Promise.all(days.map((day) => derivePresenceTag(seed, ownerRole, day)));
}

async function proofKey(seed: CryptoKey) {
  return deriveHmacKey(
    seed,
    new Uint8Array(),
    enc.encode('tayf/v1/proof-key'),
  );
}

function proofReplayKey(transcript: Uint8Array, proof: Uint8Array): string {
  return `${hex(transcript)}:${hex(proof)}`;
}

export async function createContactProof(
  seed: CryptoKey,
  ownerRole: ChatRole,
  transcriptInput: ArrayBuffer | Uint8Array,
): Promise<U8> {
  validateRole(ownerRole);
  const transcript = validateTranscript(transcriptInput);
  const key = await proofKey(seed);
  return new Uint8Array(
    await crypto.subtle.sign(
      'HMAC',
      key,
      concat(enc.encode('tayf/v1/proof'), new Uint8Array([ownerRole]), transcript),
    ),
  );
}

export async function verifyContactProof(
  seed: CryptoKey,
  ownerRole: ChatRole,
  transcriptInput: ArrayBuffer | Uint8Array,
  proofInput: ArrayBuffer | Uint8Array,
): Promise<boolean> {
  validateRole(ownerRole);
  const transcript = validateTranscript(transcriptInput);
  const proof = bytes(proofInput);
  if (proof.length !== 32) return false;

  let consumed = usedContactProofs.get(seed);
  const replayKey = proofReplayKey(transcript, proof);
  if (consumed?.has(replayKey)) return false;
  if (!consumed) {
    consumed = new Set();
    usedContactProofs.set(seed, consumed);
  }
  consumed.add(replayKey);

  try {
    const key = await proofKey(seed);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      proof,
      concat(enc.encode('tayf/v1/proof'), new Uint8Array([ownerRole]), transcript),
    );
    if (!valid) consumed.delete(replayKey);
    return valid;
  } catch (error) {
    consumed.delete(replayKey);
    throw error;
  }
}
