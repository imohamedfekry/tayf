export type PairSide = 0 | 1;
export type ConsentResult = 'sent' | 'unlocked' | 'declined' | 'ignored';

export interface ConsentStore {
  request(logicalKey: string, side: PairSide): Promise<ConsentResult>;
  respond(logicalKey: string, side: PairSide, accept: boolean): Promise<ConsentResult>;
  isOpen(logicalKey: string): Promise<boolean>;
  clear(logicalKey: string): Promise<void>;
}

export interface PresenceStore {
  announce(tags: string[], socketId: string, ttlMs: number): Promise<void>;
  withdraw(tags: string[], socketId: string): Promise<void>;
  online(tags: string[]): Promise<string[]>;
}

export interface InviteStore {
  create(id: string, payload: string, ttlMs: number): Promise<void>;
  take(id: string): Promise<string | null>;
  cooldown(fromTag: string, toTag: string): Promise<boolean>;
}

export const CONSENT_STORE = Symbol('ConsentStore');
export const PRESENCE_STORE = Symbol('PresenceStore');
export const INVITE_STORE = Symbol('InviteStore');
