import {
  ConnectedSocket,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { CorsOptions } from '@nestjs/common/internal';
import type { ClientToServerEvents, ServerToClientEvents } from '@tayf/shared';
import type { Socket } from 'socket.io';

const allowWebOrigin: NonNullable<CorsOptions['origin']> = (
  origin,
  callback,
) => {
  callback(
    null,
    origin === (process.env.WEB_ORIGIN ?? 'http://localhost:3000'),
  );
};

@WebSocketGateway({ cors: { origin: allowWebOrigin } })
export class PingGateway {
  @SubscribeMessage('ping')
  handlePing(
    @ConnectedSocket()
    client: Socket<ClientToServerEvents, ServerToClientEvents>,
  ): void {
    client.emit('pong', { message: 'pong' });
  }
}
