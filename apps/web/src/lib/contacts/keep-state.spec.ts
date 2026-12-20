import { describe, expect, it } from 'vitest';
import { KEEP_MIN_MESSAGES, reduceKeepState, type KeepState } from './keep-state.js';

const deadlineAt = 10_000;

describe('keep-in-touch state', () => {
  it('only becomes available after ten successfully decrypted messages', () => {
    expect(
      reduceKeepState(
        { kind: 'hidden' },
        { type: 'chat_progress', decryptedMessages: KEEP_MIN_MESSAGES - 1 },
        0,
      ),
    ).toEqual({ kind: 'hidden' });
    expect(
      reduceKeepState(
        { kind: 'hidden' },
        { type: 'chat_progress', decryptedMessages: KEEP_MIN_MESSAGES },
        0,
      ),
    ).toEqual({ kind: 'available', deadlineAt: Number.POSITIVE_INFINITY });
  });

  it('allows the requester to decline further requests but lets the decliner ask', () => {
    const available: KeepState = { kind: 'available', deadlineAt };
    const requesting = reduceKeepState(available, { type: 'request_sent' }, 1);
    expect(
      reduceKeepState(requesting, { type: 'request_declined' }, 1),
    ).toEqual({ kind: 'declined', deadlineAt });
    expect(
      reduceKeepState(
        { kind: 'incoming', deadlineAt },
        { type: 'decline_sent' },
        1,
      ),
    ).toEqual(available);
  });

  it('confirms idempotently when a peer request crosses our outgoing request', () => {
    const requesting = reduceKeepState(
      { kind: 'available', deadlineAt },
      { type: 'request_sent' },
      1,
    );
    const confirmed = reduceKeepState(
      requesting,
      { type: 'request_received' },
      1,
    );
    expect(confirmed).toEqual({ kind: 'confirmed', deadlineAt });
    expect(
      reduceKeepState(confirmed, { type: 'request_confirmed' }, 1),
    ).toEqual(confirmed);
  });

  it('keeps eligibility after chat end for fifteen minutes and expires at the deadline', () => {
    const state = reduceKeepState(
      { kind: 'hidden' },
      { type: 'chat_ended', deadlineAt, decryptedMessages: KEEP_MIN_MESSAGES },
      1,
    );
    expect(state).toEqual({ kind: 'available', deadlineAt });
    expect(reduceKeepState(state, { type: 'window_expired', now: 9_999 })).toEqual(
      state,
    );
    expect(
      reduceKeepState(state, { type: 'window_expired', now: deadlineAt }),
    ).toEqual({ kind: 'expired' });
  });

  it('does not expose a keep window when the conversation had too few messages', () => {
    expect(
      reduceKeepState(
        { kind: 'available', deadlineAt: Number.POSITIVE_INFINITY },
        { type: 'chat_ended', deadlineAt, decryptedMessages: 9 },
        1,
      ),
    ).toEqual({ kind: 'hidden' });
  });
});
