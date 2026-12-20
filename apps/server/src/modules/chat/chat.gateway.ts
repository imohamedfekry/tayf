import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import {
  IV_BYTES,
  MAX_TEXT_CT_BYTES,
  MAX_VOICE_BYTES,
  PUB_KEY_BYTES,
  VOICE_COOLDOWN_MS,
} from '@tayf/shared';
import { roomOf } from '../../common/rooms.js';
import { VoiceConsentService } from '../../voice/voice-consent.service.js';

const GCM_TAG = 16;
const CONTROL_RATE_LIMIT = 10;
const CONTROL_RATE_WINDOW_MS = 10_000;

type RateWindow = { startedAt: number; count: number };
type CipherMessage = { iv: Buffer; ct: Buffer; n: number };

function bytes(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

@WebSocketGateway()
export class ChatGateway implements OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  private readonly messageRate = new Map<string, RateWindow>();
  private readonly controlRate = new Map<string, RateWindow>();
  private readonly lastVoice = new Map<string, number>();

  constructor(private readonly voiceConsent: VoiceConsentService) {}

  handleDisconnect(client: Socket): void {
    this.messageRate.delete(client.id);
    this.controlRate.delete(client.id);
    this.lastVoice.delete(client.id);
  }

  @SubscribeMessage('key_exchange')
  onKey(@ConnectedSocket() client: Socket, @MessageBody() body: any): void {
    const room = roomOf(client);
    if (!room || client.data.kxRoom === room) return;
    const pub = bytes(body?.pub);
    if (!pub || pub.length !== PUB_KEY_BYTES || pub[0] !== 0x04) return;

    client.data.kxRoom = room;
    client.to(room).emit('key_exchange', { pub });
  }

  @SubscribeMessage('message')
  onMessage(@ConnectedSocket() client: Socket, @MessageBody() body: any): void {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room || !this.allow(this.messageRate, client.id, 30)) return;

    const message = this.parse(body, MAX_TEXT_CT_BYTES);
    if (message) client.to(room).emit('message', message);
  }

  @SubscribeMessage('voice_request')
  onVoiceRequest(@ConnectedSocket() client: Socket): void {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room || !this.allow(this.controlRate, client.id, CONTROL_RATE_LIMIT)) {
      return;
    }

    const result = this.voiceConsent.request(room, client.id);
    if (result === 'sent') client.to(room).emit('voice_requested');
    else if (result === 'unlocked') this.server.to(room).emit('voice_unlocked');
    else if (result === 'declined') client.emit('voice_declined');
  }

  @SubscribeMessage('voice_respond')
  onVoiceRespond(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): void {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room || !this.allow(this.controlRate, client.id, CONTROL_RATE_LIMIT)) {
      return;
    }
    if (!body || typeof body !== 'object' || typeof (body as { accept?: unknown }).accept !== 'boolean') {
      return;
    }

    const result = this.voiceConsent.respond(room, client.id, (body as { accept: boolean }).accept);
    if (result === 'unlocked') this.server.to(room).emit('voice_unlocked');
    else if (result === 'declined') client.to(room).emit('voice_declined');
  }

  @SubscribeMessage('voice')
  onVoice(@ConnectedSocket() client: Socket, @MessageBody() body: any): void {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room || !this.voiceConsent.isOpen(room)) return;

    const now = Date.now();
    if (now - (this.lastVoice.get(client.id) ?? 0) < VOICE_COOLDOWN_MS) return;

    const message = this.parse(body, MAX_VOICE_BYTES);
    if (!message) return;

    this.lastVoice.set(client.id, now);
    client.to(room).emit('voice', message);
  }

  private parse(body: unknown, maxCiphertextBytes: number): CipherMessage | null {
    if (!body || typeof body !== 'object') return null;
    const payload = body as { iv?: unknown; ct?: unknown; n?: unknown };
    const iv = bytes(payload.iv);
    const ct = bytes(payload.ct);
    const n = payload.n;
    if (!iv || iv.length !== IV_BYTES) return null;
    if (!ct || ct.length < GCM_TAG || ct.length > maxCiphertextBytes) return null;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return null;
    return { iv, ct, n };
  }

  private allow(map: Map<string, RateWindow>, id: string, limit: number): boolean {
    const now = Date.now();
    const window = map.get(id);
    if (!window || now - window.startedAt >= CONTROL_RATE_WINDOW_MS) {
      map.set(id, { startedAt: now, count: 1 });
      return true;
    }
    if (window.count >= limit) return false;
    window.count++;
    return true;
  }
}
