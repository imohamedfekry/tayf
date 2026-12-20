import { KEEP_MIN_MESSAGES as SHARED_KEEP_MIN_MESSAGES } from '@tayf/shared';

export const KEEP_MIN_MESSAGES = SHARED_KEEP_MIN_MESSAGES;

export type KeepState =
  | { kind: 'hidden' }
  | { kind: 'available'; deadlineAt: number }
  | { kind: 'requesting'; deadlineAt: number }
  | { kind: 'incoming'; deadlineAt: number }
  | { kind: 'confirmed'; deadlineAt: number }
  | { kind: 'declined'; deadlineAt: number }
  | { kind: 'expired' };

export type KeepEvent =
  | { type: 'chat_progress'; decryptedMessages: number }
  | { type: 'chat_ended'; deadlineAt: number; decryptedMessages: number }
  | { type: 'request_sent' }
  | { type: 'request_received' }
  | { type: 'decline_sent' }
  | { type: 'request_declined' }
  | { type: 'request_confirmed' }
  | { type: 'window_expired'; now: number }
  | { type: 'reset' };

function isWithinWindow(state: KeepState, now: number): boolean {
  return state.kind !== 'hidden' && state.kind !== 'expired' && state.deadlineAt > now;
}

export function reduceKeepState(
  state: KeepState,
  event: KeepEvent,
  now = Date.now(),
): KeepState {
  if (event.type === 'reset') return { kind: 'hidden' };
  if (event.type === 'request_confirmed') {
    if (state.kind === 'hidden' || state.kind === 'expired') return state;
    return { kind: 'confirmed', deadlineAt: state.deadlineAt };
  }
  if (event.type === 'chat_progress') {
    if (
      state.kind === 'hidden' &&
      event.decryptedMessages >= KEEP_MIN_MESSAGES
    ) {
      return { kind: 'available', deadlineAt: Number.POSITIVE_INFINITY };
    }
    return state;
  }
  if (event.type === 'chat_ended') {
    if (event.deadlineAt <= now) return { kind: 'expired' };
    if (state.kind === 'confirmed') {
      return { kind: 'confirmed', deadlineAt: event.deadlineAt };
    }
    if (event.decryptedMessages < KEEP_MIN_MESSAGES) return { kind: 'hidden' };
    if (state.kind === 'declined') {
      return { kind: 'declined', deadlineAt: event.deadlineAt };
    }
    if (state.kind === 'requesting' || state.kind === 'incoming') {
      return { ...state, deadlineAt: event.deadlineAt };
    }
    return { kind: 'available', deadlineAt: event.deadlineAt };
  }
  if (event.type === 'window_expired') {
    return isWithinWindow(state, event.now) ? state : { kind: 'expired' };
  }
  if (!isWithinWindow(state, now)) return { kind: 'expired' };

  switch (event.type) {
    case 'request_sent':
      return state.kind === 'available'
        ? { kind: 'requesting', deadlineAt: state.deadlineAt }
        : state;
    case 'request_received':
      if (state.kind === 'requesting') {
        return { kind: 'confirmed', deadlineAt: state.deadlineAt };
      }
      return state.kind === 'available'
        ? { kind: 'incoming', deadlineAt: state.deadlineAt }
        : state;
    case 'decline_sent':
      return state.kind === 'incoming'
        ? { kind: 'available', deadlineAt: state.deadlineAt }
        : state;
    case 'request_declined':
      return state.kind === 'requesting'
        ? { kind: 'declined', deadlineAt: state.deadlineAt }
        : state;
    default:
      return state;
  }
}

export function keepWindowRemaining(state: KeepState, now = Date.now()): number {
  if (state.kind === 'hidden' || state.kind === 'expired') return 0;
  return Math.max(0, state.deadlineAt - now);
}
