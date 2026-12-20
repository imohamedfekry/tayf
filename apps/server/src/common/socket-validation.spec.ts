import { describe, expect, it } from 'vitest';
import {
  isBoolean,
  parsePairSide,
  parseRoomId,
  parseSocketCipherMessage,
  parseTag,
  parseTagList,
} from './socket-validation.js';

const room = '8a9d8e82-33fc-4ed1-8c20-f7042cf87f28';

describe('socket payload validation', () => {
  it('accepts only canonical room ids, pair sides, and lowercase tags', () => {
    expect(parseRoomId(room)).toBe(room);
    expect(parseRoomId(`${room}:extra`)).toBeNull();
    expect(parsePairSide(0)).toBe(0);
    expect(parsePairSide(1)).toBe(1);
    expect(parsePairSide('0')).toBeNull();
    expect(parseTag('a'.repeat(32))).toBe('a'.repeat(32));
    expect(parseTag('A'.repeat(32))).toBeNull();
    expect(parseTag('f'.repeat(31))).toBeNull();
  });

  it('deduplicates bounded tag lists and rejects malformed or oversized lists', () => {
    const tag = 'b'.repeat(32);
    expect(parseTagList([tag, tag], 2)).toEqual([tag]);
    expect(parseTagList([tag, 'bad'], 2)).toBeNull();
    expect(parseTagList([tag, tag, tag], 2)).toBeNull();
    expect(parseTagList({}, 2)).toBeNull();
  });

  it('validates encrypted payload bounds and safe counters', () => {
    const valid = {
      iv: new Uint8Array(12),
      ct: new Uint8Array(32),
      n: 0,
    };
    expect(parseSocketCipherMessage(valid, 100)).toMatchObject({ n: 0 });
    expect(parseSocketCipherMessage({ ...valid, n: -1 }, 100)).toBeNull();
    expect(parseSocketCipherMessage({ ...valid, n: Number.MAX_SAFE_INTEGER }, 100)).toBeNull();
    expect(
      parseSocketCipherMessage(
        { ...valid, ct: new Uint8Array(101) },
        100,
      ),
    ).toBeNull();
    expect(parseSocketCipherMessage({ ...valid, iv: 'bad' }, 100)).toBeNull();
  });

  it('recognizes only actual booleans', () => {
    expect(isBoolean(true)).toBe(true);
    expect(isBoolean(false)).toBe(true);
    expect(isBoolean('true')).toBe(false);
  });
});
