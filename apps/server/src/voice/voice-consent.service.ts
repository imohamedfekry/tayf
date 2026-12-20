import { Inject, Injectable } from '@nestjs/common';
import {
  CONSENT_STORE,
  type ConsentResult,
  type ConsentStore,
  type PairSide,
} from '../storage/storage.interfaces.js';

@Injectable()
export class VoiceConsentService {
  constructor(
    @Inject(CONSENT_STORE) private readonly store: ConsentStore,
  ) {}

  request(roomId: string, side: PairSide): Promise<ConsentResult> {
    return this.store.request(`voice:${roomId}`, side);
  }

  respond(
    roomId: string,
    side: PairSide,
    accept: boolean,
  ): Promise<ConsentResult> {
    return this.store.respond(`voice:${roomId}`, side, accept);
  }

  isOpen(roomId: string): Promise<boolean> {
    return this.store.isOpen(`voice:${roomId}`);
  }

  isKeepOpen(roomId: string): Promise<boolean> {
    return this.store.isOpen(`keep:${roomId}`);
  }

  clear(roomId: string): Promise<void> {
    return this.store.clear(`voice:${roomId}`);
  }
}
