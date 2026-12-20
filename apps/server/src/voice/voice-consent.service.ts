import { Injectable } from '@nestjs/common';

type ConsentState =
  | { kind: 'pending'; by: string }
  | { kind: 'open' }
  | { kind: 'refused'; by: string };

export type ConsentResult = 'sent' | 'unlocked' | 'declined' | 'ignored';

@Injectable()
export class VoiceConsentService {
  private readonly rooms = new Map<string, ConsentState>();

  request(room: string, actor: string): ConsentResult {
    const state = this.rooms.get(room);
    if (!state) {
      this.rooms.set(room, { kind: 'pending', by: actor });
      return 'sent';
    }
    if (state.kind === 'open' || (state.kind === 'pending' && state.by === actor)) {
      return 'ignored';
    }
    if (state.kind === 'pending') {
      this.rooms.set(room, { kind: 'open' });
      return 'unlocked';
    }
    if (state.by === actor) return 'declined';
    this.rooms.set(room, { kind: 'pending', by: actor });
    return 'sent';
  }

  respond(room: string, actor: string, accept: boolean): ConsentResult {
    const state = this.rooms.get(room);
    if (state?.kind !== 'pending' || state.by === actor) return 'ignored';
    if (accept) {
      this.rooms.set(room, { kind: 'open' });
      return 'unlocked';
    }
    this.rooms.set(room, { kind: 'refused', by: state.by });
    return 'declined';
  }

  isOpen(room: string): boolean {
    return this.rooms.get(room)?.kind === 'open';
  }

  clear(room: string): void {
    this.rooms.delete(room);
  }
}
