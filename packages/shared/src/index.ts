export { MAX_VOICE_BYTES, MAX_VOICE_SECONDS, VOICE_COOLDOWN_MS } from './constants.js';

export interface ClientToServerEvents {
  ping: () => void;
  find_partner: () => void;
  leave: () => void;
  key_exchange: (p: { pub: Bytes }) => void;
  message: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
  voice_request: () => void;
  voice_respond: (p: { accept: boolean }) => void;
  voice: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
}

export interface ServerToClientEvents {
  pong: (payload: { message: string }) => void;
  waiting: () => void;
  partner_found: (p: { roomId: string }) => void;
  partner_left: () => void;
  key_exchange: (p: { pub: Bytes }) => void;
  message: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
  voice_requested: () => void;
  voice_unlocked: () => void;
  voice_declined: () => void;
  voice: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
}

// AES-GCM encryption/decryption
export type Bytes = ArrayBuffer | Uint8Array;

export const PUB_KEY_BYTES = 65;          // P-256 public key (raw): 0x04 + 64
export const IV_BYTES = 12;               // AES-GCM
export const MAX_TEXT_CT_BYTES = 8192;    // maximum ciphertext length for text messages (bytes)