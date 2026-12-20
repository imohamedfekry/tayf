import { describe, expect, it } from 'vitest';
import { VoiceConsentService } from './voice-consent.service.js';

describe('VoiceConsentService', () => {
  it('handles request, duplicate, self-response, and acceptance transitions', () => {
    const consent = new VoiceConsentService();
    expect(consent.request('room', 'a')).toBe('sent');
    expect(consent.request('room', 'a')).toBe('ignored');
    expect(consent.respond('room', 'a', true)).toBe('ignored');
    expect(consent.respond('room', 'b', true)).toBe('unlocked');
    expect(consent.isOpen('room')).toBe(true);
    expect(consent.request('room', 'a')).toBe('ignored');
  });

  it('allows the requester to retry only after the other person declined', () => {
    const consent = new VoiceConsentService();
    expect(consent.request('room', 'a')).toBe('sent');
    expect(consent.respond('room', 'b', false)).toBe('declined');
    expect(consent.isOpen('room')).toBe(false);
    expect(consent.request('room', 'a')).toBe('declined');
    expect(consent.request('room', 'b')).toBe('sent');
    expect(consent.respond('room', 'a', true)).toBe('unlocked');
    expect(consent.isOpen('room')).toBe(true);
  });

  it('opens immediately when both people request and ignores invalid responses', () => {
    const consent = new VoiceConsentService();
    expect(consent.respond('room', 'b', true)).toBe('ignored');
    expect(consent.request('room', 'a')).toBe('sent');
    expect(consent.request('room', 'b')).toBe('unlocked');
    expect(consent.isOpen('room')).toBe(true);
    expect(consent.respond('room', 'b', false)).toBe('ignored');
  });

  it('isolates rooms and clears consent at chat end', () => {
    const consent = new VoiceConsentService();
    expect(consent.request('room-a', 'a')).toBe('sent');
    expect(consent.isOpen('room-b')).toBe(false);
    consent.clear('room-a');
    expect(consent.isOpen('room-a')).toBe(false);
    expect(consent.request('room-a', 'a')).toBe('sent');
  });
});
