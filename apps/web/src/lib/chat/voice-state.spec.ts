import { describe, expect, it } from 'vitest';
import { reduceVoiceState, type VoiceState } from './voice-state.js';

describe('voice state', () => {
  it('moves through outgoing consent, decline, and disabled retry states', () => {
    let state: VoiceState = 'locked';
    state = reduceVoiceState(state, { type: 'local_request' });
    expect(state).toBe('requesting');
    state = reduceVoiceState(state, { type: 'voice_declined' });
    expect(state).toBe('declined');
    expect(reduceVoiceState(state, { type: 'local_request' })).toBe('declined');
  });

  it('moves through incoming consent and permits asking after local decline', () => {
    let state: VoiceState = 'locked';
    state = reduceVoiceState(state, { type: 'voice_requested' });
    expect(state).toBe('incoming');
    state = reduceVoiceState(state, { type: 'local_decline' });
    expect(state).toBe('locked');
    state = reduceVoiceState(state, { type: 'local_request' });
    expect(state).toBe('requesting');
  });

  it('accepts locally and treats unlock events as idempotent', () => {
    const incoming = reduceVoiceState('locked', { type: 'voice_requested' });
    expect(reduceVoiceState(incoming, { type: 'local_accept' })).toBe('open');
    expect(reduceVoiceState('locked', { type: 'voice_unlocked' })).toBe('open');
    expect(reduceVoiceState('open', { type: 'voice_unlocked' })).toBe('open');
  });

  it('resets on a new chat and ignores unrelated events', () => {
    expect(reduceVoiceState('open', { type: 'chat_reset' })).toBe('locked');
    expect(reduceVoiceState('requesting', { type: 'local_accept' })).toBe('requesting');
    expect(reduceVoiceState('incoming', { type: 'voice_declined' })).toBe('incoming');
  });
});
