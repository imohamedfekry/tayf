import type { Socket } from 'socket.io';

export const ROOM = 'r:';
export const roomOf = (client: Socket) =>
  [...client.rooms].find((r) => r.startsWith(ROOM));