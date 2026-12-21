import { Logger } from '@nestjs/common';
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
  KEEP_MIN_MESSAGES,
  MAX_TEXT_CT_BYTES,
  MAX_VOICE_BYTES,
  PUB_KEY_BYTES,
  VOICE_COOLDOWN_MS,
} from '@tayf/shared';
import { ROOM, roomOf } from '../../common/rooms.js';
import {
  parseRoomId,
  parseSocketCipherMessage,
} from '../../common/socket-validation.js';
import { RedisService } from '../../redis/redis.service.js';
import {
  CONSENT_TTL_MS,
  storageKeys,
} from '../../storage/storage.constants.js';
import { VoiceConsentService } from '../../voice/voice-consent.service.js';

const CONTROL_RATE_LIMIT = 10;
const CONTROL_RATE_WINDOW_MS = 10_000;

type RateWindow = { startedAt: number; count: number };
@WebSocketGateway()
export class ChatGateway implements OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  private readonly logger = new Logger(ChatGateway.name);
  private readonly messageRate = new Map<string, RateWindow>();
  private readonly controlRate = new Map<string, RateWindow>();
  private readonly lastVoice = new Map<string, number>();

  constructor(
    private readonly voiceConsent: VoiceConsentService,
    private readonly redis: RedisService,
  ) {}

  handleDisconnect(client: Socket): void {
    this.messageRate.delete(client.id);
    this.controlRate.delete(client.id);
    this.lastVoice.delete(client.id);
  }

  @SubscribeMessage('key_exchange')
  async onKey(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const room = roomOf(client);
    const side = this.sideOf(client);
    if (!room || side === null || client.data.kxRoom === room) return;
    const pub = this.bytes(
      body && typeof body === 'object'
        ? (body as { pub?: unknown }).pub
        : undefined,
    );
    if (!pub || pub.length !== PUB_KEY_BYTES || pub[0] !== 0x04) return;

    const roomId = room.slice(2);
    await this.redis.client
      .multi()
      .set(storageKeys.keyExchanged(roomId, side), '1', 'PX', CONSENT_TTL_MS)
      .set(
        storageKeys.publicKey(roomId, side),
        pub.toString('base64'),
        'PX',
        CONSENT_TTL_MS,
      )
      .exec();
    client.data.kxRoom = room;
    client.to(room).emit('key_exchange', { pub });
  }

  @SubscribeMessage('message')
  async onMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room || !this.allow(this.messageRate, client.id, 30)) return;

    const message = parseSocketCipherMessage(body, MAX_TEXT_CT_BYTES);
    if (!message) return;
    const roomId = room.slice(2);
    try {
      await this.redis.client.eval(
        `if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
         return redis.call('INCR', KEYS[1])`,
        1,
        storageKeys.messageCount(roomId),
      );
    } catch (error) {
      this.logger.warn(`Could not record keep message count: ${String(error)}`);
    }
    client.to(room).emit('message', message);
  }

  @SubscribeMessage('typing')
  async onTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room) return;
    const payload = body as { isTyping?: boolean };
    client.to(room).emit('typing', {
      fromSocketId: client.id,
      isTyping: !!payload.isTyping,
    });
  }

  @SubscribeMessage('voice_recording')
  async onVoiceRecording(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room) return;
    const payload = body as { recording?: boolean };
    client.to(room).emit('voice_recording', {
      fromSocketId: client.id,
      recording: !!payload.recording,
    });
  }

  @SubscribeMessage('voice_request')
  async onVoiceRequest(@ConnectedSocket() client: Socket): Promise<void> {
    const room = roomOf(client);
    const side = this.sideOf(client);
    if (!room || side === null || client.data.kxRoom !== room || !this.allow(this.controlRate, client.id, CONTROL_RATE_LIMIT)) {
      return;
    }

    const result = await this.voiceConsent.request(room.slice(2), side);
    if (result === 'sent') client.to(room).emit('voice_requested');
    else if (result === 'unlocked') this.server.to(room).emit('voice_unlocked');
    else if (result === 'declined') client.emit('voice_declined');
  }

  @SubscribeMessage('voice_respond')
  async onVoiceRespond(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<void> {
    const room = roomOf(client);
    const side = this.sideOf(client);
    if (!room || side === null || client.data.kxRoom !== room || !this.allow(this.controlRate, client.id, CONTROL_RATE_LIMIT)) {
      return;
    }
    if (!body || typeof body !== 'object' || typeof (body as { accept?: unknown }).accept !== 'boolean') {
      return;
    }

    const result = await this.voiceConsent.respond(
      room.slice(2),
      side,
      (body as { accept: boolean }).accept,
    );
    if (result === 'unlocked') this.server.to(room).emit('voice_unlocked');
    else if (result === 'declined') client.to(room).emit('voice_declined');
  }

  @SubscribeMessage('voice')
  async onVoice(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<void> {
    const room = roomOf(client);
    if (!room || client.data.kxRoom !== room || !(await this.voiceConsent.isOpen(room.slice(2)))) return;

    const now = Date.now();
    if (now - (this.lastVoice.get(client.id) ?? 0) < VOICE_COOLDOWN_MS) return;

    const message = parseSocketCipherMessage(body, MAX_VOICE_BYTES);
    if (!message) return;

    this.lastVoice.set(client.id, now);
    client.to(room).emit('voice', message);
  }

  @SubscribeMessage('contact_proof')
  async onContactProof(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!body || typeof body !== 'object') return;
    const payload = body as { roomId?: unknown };
    const roomId = parseRoomId(payload.roomId);
    if (!roomId || !this.allow(this.controlRate, client.id, CONTROL_RATE_LIMIT)) {
      return;
    }
    const activeRoom = `${ROOM}${roomId}`;
    const keepRoom = `k:${roomId}`;
    const activePair =
      client.rooms.has(activeRoom) &&
      client.data.pairRoomId === roomId &&
      client.data.kxRoom === activeRoom;
    if (!activePair && !client.rooms.has(keepRoom)) {
      return;
    }
    if (
      activePair &&
      Number(await this.redis.client.get(storageKeys.messageCount(roomId))) <
        KEEP_MIN_MESSAGES
    ) {
      return;
    }
    if (!(await this.voiceConsent.isKeepOpen(roomId))) return;
    const message = parseSocketCipherMessage(body, MAX_TEXT_CT_BYTES);
    if (message) {
      client
        .to(activePair ? activeRoom : keepRoom)
        .emit('contact_proof', { roomId, ...message });
    }
  }

  private bytes(value: unknown): Buffer | null {
    if (Buffer.isBuffer(value)) return value;
    if (value instanceof ArrayBuffer) return Buffer.from(value);
    if (ArrayBuffer.isView(value)) {
      return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
    }
    return null;
  }

  private sideOf(client: Socket): 0 | 1 | null {
    return client.data.pairSide === 0 || client.data.pairSide === 1
      ? client.data.pairSide
      : null;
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
