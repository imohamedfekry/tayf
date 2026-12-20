import { ConnectedSocket, MessageBody, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { IV_BYTES, MAX_TEXT_CT_BYTES, PUB_KEY_BYTES } from '@tayf/shared';
import { roomOf } from '../../common/rooms.js';

const GCM_TAG = 16;

function bytes(x: unknown): Buffer | null {
  if (Buffer.isBuffer(x)) return x;
  if (x instanceof ArrayBuffer) return Buffer.from(x);
  if (ArrayBuffer.isView(x)) return Buffer.from(x.buffer, x.byteOffset, x.byteLength);
  return null;
}

@WebSocketGateway()
export class ChatGateway implements OnGatewayDisconnect {
  private readonly rate = new Map<string, { t: number; c: number }>(); // في الذاكرة بس

  handleDisconnect(client: Socket) {
    this.rate.delete(client.id);
  }

  @SubscribeMessage('key_exchange')
  onKey(@ConnectedSocket() client: Socket, @MessageBody() body: any) {
    const room = roomOf(client);
    if (!room || client.data.kxRoom === room) return;   // مفتاح واحد بس لكل شات
    const pub = bytes(body?.pub);
    if (!pub || pub.length !== PUB_KEY_BYTES || pub[0] !== 0x04) return;

    client.data.kxRoom = room;
    client.to(room).emit('key_exchange', { pub });
  }

  @SubscribeMessage('message')
  onMessage(@ConnectedSocket() client: Socket, @MessageBody() body: any) {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room) return;   // لازم تكون بعت مفتاحك الأول
    if (!this.allow(client.id)) return;

    const iv = bytes(body?.iv);
    const ct = bytes(body?.ct);
    if (!iv || iv.length !== IV_BYTES) return;
    if (!ct || ct.length < GCM_TAG || ct.length > MAX_TEXT_CT_BYTES) return;
    if (!Number.isSafeInteger(body?.n) || body.n < 0) return;

    client.to(room).emit('message', { iv, ct, n: body.n });  // مفيش أي هوية في الـ payload
  }

  private allow(id: string) {                           // 30 رسالة كل 10 ثواني
    const now = Date.now();
    const r = this.rate.get(id);
    if (!r || now - r.t > 10_000) {
      this.rate.set(id, { t: now, c: 1 });
      return true;
    }
    return ++r.c <= 30;
  }
}