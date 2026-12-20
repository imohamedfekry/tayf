export const CONSENT_TTL_MS = 3 * 60 * 60 * 1000;
export const PRESENCE_TTL_MS = 120_000;
export const PRESENCE_HEARTBEAT_MS = 45_000;
export const INVITE_TTL_MS = 60_000;
export const INVITE_DECLINE_COOLDOWN_MS = 600_000;
export const MAX_ANNOUNCE_TAGS = 24;
export const MAX_WATCH_TAGS = 24;

const PREFIX = 'tayf:storage:v1';

export const storageKeys = {
  voice: (roomId: string) => `${PREFIX}:voice:${roomId}`,
  keep: (roomId: string) => `${PREFIX}:keep:${roomId}`,
  consent: (logicalKey: string) => {
    const separator = logicalKey.indexOf(':');
    const type = separator === -1 ? '' : logicalKey.slice(0, separator);
    const roomId = separator === -1 ? '' : logicalKey.slice(separator + 1);
    if (type === 'voice' && roomId) return `${PREFIX}:voice:${roomId}`;
    if (type === 'keep' && roomId) return `${PREFIX}:keep:${roomId}`;
    throw new Error('Consent key must be voice:<roomId> or keep:<roomId>');
  },
  presence: (tag: string) => `${PREFIX}:presence:${tag}`,
  invite: (inviteId: string) => `${PREFIX}:invite:${inviteId}`,
  messageCount: (roomId: string) => `${PREFIX}:message-count:${roomId}`,
  keepWindow: (roomId: string) => `${PREFIX}:keep-window:${roomId}`,
  pair: (roomId: string) => `${PREFIX}:pair:${roomId}`,
  pairDisconnect: (roomId: string) => `${PREFIX}:pair-disconnect:${roomId}`,
  pendingPair: (socketId: string) => `${PREFIX}:pending-pair:${socketId}`,
  keyExchanged: (roomId: string, side: 0 | 1) =>
    `${PREFIX}:key-exchanged:${roomId}:${side}`,
  publicKey: (roomId: string, side: 0 | 1) =>
    `${PREFIX}:public-key:${roomId}:${side}`,
  inviteCooldown: (fromTag: string, toTag: string) =>
    `${PREFIX}:invite-cooldown:${encodeURIComponent(fromTag)}:${encodeURIComponent(toTag)}`,
};
