import { describe, expect, it } from 'vitest';
import { MemoryConsentStore } from '../storage/memory-stores.js';
import { VoiceConsentService } from './voice-consent.service.js';

describe('VoiceConsentService', () => {
  const createService = () => new VoiceConsentService(new MemoryConsentStore());

  it('handles request, duplicate, self-response, and acceptance transitions', async () => {
    const consent = createService();
    expect(await consent.request('room', 0)).toBe('sent');
    expect(await consent.request('room', 0)).toBe('ignored');
    expect(await consent.respond('room', 0, true)).toBe('ignored');
    expect(await consent.respond('room', 1, true)).toBe('unlocked');
    expect(await consent.isOpen('room')).toBe(true);
    expect(await consent.request('room', 0)).toBe('ignored');
  });

  it('allows the requester to retry only after the other person declined', async () => {
    const consent = createService();
    expect(await consent.request('room', 0)).toBe('sent');
    expect(await consent.respond('room', 1, false)).toBe('declined');
    expect(await consent.isOpen('room')).toBe(false);
    expect(await consent.request('room', 0)).toBe('declined');
    expect(await consent.request('room', 1)).toBe('sent');
    expect(await consent.respond('room', 0, true)).toBe('unlocked');
    expect(await consent.isOpen('room')).toBe(true);
  });

  it('opens immediately when both people request and ignores invalid responses', async () => {
    const consent = createService();
    expect(await consent.respond('room', 1, true)).toBe('ignored');
    expect(await consent.request('room', 0)).toBe('sent');
    expect(await consent.request('room', 1)).toBe('unlocked');
    expect(await consent.isOpen('room')).toBe(true);
    expect(await consent.respond('room', 1, false)).toBe('ignored');
  });

  it('isolates voice consent from keep consent and clears it at chat end', async () => {
    const consent = createService();
    expect(await consent.request('room', 0)).toBe('sent');
    expect(await consent.isOpen('other-room')).toBe(false);
    await consent.clear('room');
    expect(await consent.isOpen('room')).toBe(false);
    expect(await consent.request('room', 0)).toBe('sent');
  });
});
