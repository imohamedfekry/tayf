export type VoiceState = 'locked' | 'requesting' | 'incoming' | 'declined' | 'open';

export type VoiceEvent =
  | { type: 'local_request' }
  | { type: 'local_accept' }
  | { type: 'local_decline' }
  | { type: 'voice_requested' }
  | { type: 'voice_unlocked' }
  | { type: 'voice_declined' }
  | { type: 'chat_reset' };

export function reduceVoiceState(state: VoiceState, event: VoiceEvent): VoiceState {
  switch (event.type) {
    case 'chat_reset':
      return 'locked';
    case 'voice_unlocked':
      return 'open';
    case 'local_request':
      return state === 'locked' ? 'requesting' : state;
    case 'local_accept':
      return state === 'incoming' ? 'open' : state;
    case 'local_decline':
      return state === 'incoming' ? 'locked' : state;
    case 'voice_requested':
      return state === 'locked' || state === 'declined' ? 'incoming' : state;
    case 'voice_declined':
      return state === 'requesting' ? 'declined' : state;
  }
}
