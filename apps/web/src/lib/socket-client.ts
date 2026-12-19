'use client';

import type { ClientToServerEvents, ServerToClientEvents } from '@tayf/shared';
import { io, type Socket } from 'socket.io-client';

let socket: Socket<ServerToClientEvents, ClientToServerEvents> | undefined;

export function pingServer(): void {
  if (!socket) {
    socket = io(process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:3001', {
      autoConnect: false,
    }) as Socket<ServerToClientEvents, ClientToServerEvents>;
    socket.on('pong', (payload) => {
      console.info('Tayf server pong:', payload.message);
    });
  }

  if (socket.connected) {
    socket.emit('ping');
    return;
  }

  socket.once('connect', () => socket?.emit('ping'));
  socket.connect();
}
