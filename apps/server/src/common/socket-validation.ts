import { IV_BYTES, MAX_WATCH_TAGS, TAG_HEX_LEN } from '@tayf/shared';

const GCM_TAG_BYTES = 16;
const ROOM_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TAG_PATTERN = new RegExp(`^[0-9a-f]{${TAG_HEX_LEN}}$`);
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

export type SocketCipherMessage = {
  iv: Buffer;
  ct: Buffer;
  n: number;
};

function bytes(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

export function parseSocketCipherMessage(
  value: unknown,
  maxCiphertextBytes: number,
): SocketCipherMessage | null {
  if (!value || typeof value !== 'object') return null;
  const payload = value as { iv?: unknown; ct?: unknown; n?: unknown };
  const iv = bytes(payload.iv);
  const ct = bytes(payload.ct);
  const n = payload.n;
  if (!iv || iv.length !== IV_BYTES) return null;
  if (!ct || ct.length < GCM_TAG_BYTES || ct.length > maxCiphertextBytes) {
    return null;
  }
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0 || n > 0xffffffff) {
    return null;
  }
  return { iv, ct, n };
}

export function parseRoomId(value: unknown): string | null {
  return typeof value === 'string' && ROOM_ID_PATTERN.test(value) ? value : null;
}

export function parsePairSide(value: unknown): 0 | 1 | null {
  return value === 0 || value === 1 ? value : null;
}

export function parseCountryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return COUNTRY_CODE_PATTERN.test(code) ? code : null;
}

export function parseTag(value: unknown): string | null {
  return typeof value === 'string' && TAG_PATTERN.test(value) ? value : null;
}

export function parseTagList(value: unknown, maxCount: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxCount) return null;
  const tags = new Set<string>();
  for (const candidate of value) {
    const tag = parseTag(candidate);
    if (!tag) return null;
    tags.add(tag);
  }
  return [...tags];
}

export function parsePresenceWatchTags(value: unknown): string[] | null {
  return parseTagList(value, MAX_WATCH_TAGS);
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}
