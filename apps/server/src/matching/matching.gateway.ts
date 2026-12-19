import { randomUUID } from 'node:crypto';
import {
  ConnectedSocket, OnGatewayDisconnect, SubscribeMessage,
  WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { MatchingService } from './matching.service.js';

const ROOM = 'r:';

// انسخ نفس خيارات الـ cors اللي في PingGateway
@WebSocketGateway({ cors: { origin: process.env.WEB_ORIGIN } })
export class MatchingGateway implements OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private lastFind = new Map<string, number>(); // في الذاكرة بس

  constructor(private readonly matching: MatchingService) {}

  @SubscribeMessage('find_partner')
  async find(@ConnectedSocket() client: Socket): Promise<void> {
    const now = Date.now();
    if (now - (this.lastFind.get(client.id) ?? 0) < 1000) return; // rate limit
    this.lastFind.set(client.id, now);

    if (this.roomOf(client)) return;               // لسه في شات
    const partnerId = await this.matching.matchOrWait(client.id);
    if (!partnerId) {
      client.emit('waiting');
      return;
    }

    const roomId = ROOM + randomUUID();
    await this.server.in([client.id, partnerId]).socketsJoin(roomId);

    // لو الشريك فصل في اللحظة دي، الغرفة هتبقى فيها واحد بس
    const members = await this.server.in(roomId).fetchSockets();
    if (members.length < 2) {
      client.leave(roomId);
      return this.find(client);                    // دوّر على غيره
    }
    this.server.to(roomId).emit('partner_found', { roomId });
  }

  @SubscribeMessage('leave')
  async leave(@ConnectedSocket() client: Socket) {
    await this.endChat(client);
  }

  async handleDisconnect(client: Socket) {
    this.lastFind.delete(client.id);
    await this.endChat(client);
  }

  private roomOf(client: Socket) {
    return [...client.rooms].find((r) => r.startsWith(ROOM));
  }

  private async endChat(client: Socket) {
    await this.matching.cancel(client.id);
    const room = this.roomOf(client);
    if (!room) return;
    client.to(room).emit('partner_left');
    await this.server.in(room).socketsLeave(room); // الاتنين يخرجوا من الغرفة
  }
}