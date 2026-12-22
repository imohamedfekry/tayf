export {
  CONTACT_MAX,
  CONTACT_TTL_MS,
  INVITE_DECLINE_COOLDOWN_MS,
  INVITE_TTL_MS,
  KEEP_MIN_MESSAGES,
  KEEP_WINDOW_MS,
  MAX_ANNOUNCE_TAGS,
  MAX_VOICE_BYTES,
  MAX_VOICE_SECONDS,
  MAX_WATCH_TAGS,
  PRESENCE_HEARTBEAT_MS,
  PRESENCE_TTL_MS,
  TAG_HEX_LEN,
  VOICE_COOLDOWN_MS,
} from './constants.js';

export type ContactTag = string;

export interface ClientToServerEvents {
  ping: () => void;
  geo_set: (p: { country: string }) => void;
  find_partner: () => void;
  leave: () => void;
  typing: (p: { roomId: string; isTyping: boolean }) => void;
  voice_recording: (p: { roomId: string; recording: boolean }) => void;
  key_exchange: (p: { pub: Bytes }) => void;
  message: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
  voice_request: () => void;
  voice_respond: (p: { accept: boolean }) => void;
  voice: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
  pair_attach: (p: { roomId: string; side: 0 | 1; ticket: string }) => void;
  keep_request: (p: { roomId: string }) => void;
  keep_respond: (p: { roomId: string; accept: boolean }) => void;
  presence_set: (p: { announce: ContactTag[]; watch: ContactTag[] }) => void;
  contact_invite: (p: { toTag: ContactTag; asTag: ContactTag }) => void;
  contact_respond: (p: { inviteId: string; accept: boolean }) => void;
  contact_proof: (p: { roomId: string; iv: Bytes; ct: Bytes; n: number }) => void;
}

export interface ServerToClientEvents {
  pong: (payload: { message: string }) => void;
  waiting: () => void;
  typing: (p: { fromSocketId: string; isTyping: boolean }) => void;
  voice_recording: (p: { fromSocketId: string; recording: boolean }) => void;
  partner_found: (p: {
    roomId: string;
    side: 0 | 1;
    ticket: string;
    via?: 'contact';
    peerCountry?: string | null;
  }) => void;
  pair_attached: (p: { roomId: string; peerCountry?: string | null }) => void;
  pair_invalid: (p: { roomId: string }) => void;
  keep_available: (p: { roomId: string; deadlineAt: number }) => void;
  partner_left: (p?: { reason?: 'disconnect-timeout' }) => void;
  partner_disconnected: (p: { roomId: string; reconnectDeadlineAt: number }) => void;
  partner_reconnected: (p: { roomId: string }) => void;
  key_exchange: (p: { pub: Bytes }) => void;
  message: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
  voice_requested: () => void;
  voice_unlocked: () => void;
  voice_declined: () => void;
  voice: (p: { iv: Bytes; ct: Bytes; n: number }) => void;
  presence: (p: { online: ContactTag[] }) => void;
  presence_update: (p: { tag: ContactTag; online: boolean }) => void;
  keep_requested: (p: { roomId: string }) => void;
  keep_confirmed: (p: { roomId: string }) => void;
  keep_declined: (p: { roomId: string }) => void;
  keep_unavailable: (p: { roomId: string }) => void;
  contact_invited: (p: { inviteId: string; asTag: ContactTag }) => void;
  contact_declined: (p: { toTag: ContactTag }) => void;
  contact_unavailable: (p: { toTag: ContactTag }) => void;
  contact_proof: (p: { roomId: string; iv: Bytes; ct: Bytes; n: number }) => void;
}

// AES-GCM encryption/decryption
export type Bytes = ArrayBuffer | Uint8Array;

export const PUB_KEY_BYTES = 65;          // P-256 public key (raw): 0x04 + 64
export const IV_BYTES = 12;               // AES-GCM
export const MAX_TEXT_CT_BYTES = 8192;    // maximum ciphertext length for text messages (bytes)