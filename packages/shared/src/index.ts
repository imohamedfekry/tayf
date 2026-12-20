export interface ClientToServerEvents {
  ping: () => void;
  find_partner: () => void;
  leave: () => void;
  key_exchange: (p: { pub: Bytes }) => void;
  message: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
}

export interface ServerToClientEvents {
  pong: (payload: { message: string }) => void;
  waiting: () => void;
  partner_found: (p: { roomId: string }) => void;
  partner_left: () => void;
  key_exchange: (p: { pub: Bytes }) => void;
  message: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
}

// AES-GCM encryption/decryption
export type Bytes = ArrayBuffer | Uint8Array;

export const PUB_KEY_BYTES = 65;          // P-256 public key (raw): 0x04 + 64
export const IV_BYTES = 12;               // AES-GCM
export const MAX_TEXT_CT_BYTES = 8192;    // maximum ciphertext length for text messages (bytes)