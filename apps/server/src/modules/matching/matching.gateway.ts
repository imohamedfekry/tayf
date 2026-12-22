import { Inject, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  KEEP_MIN_MESSAGES,
  KEEP_WINDOW_MS,
  MAX_ANNOUNCE_TAGS,
  INVITE_TTL_MS,
  PRESENCE_TTL_MS,
} from '@tayf/shared';
import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  isBoolean,
  parseCountryCode,
  parsePairSide,
  parsePresenceWatchTags,
  parseRoomId,
  parseTagList,
} from '../../common/socket-validation.js';
import { ROOM } from '../../common/rooms.js';
import { RedisService } from '../../redis/redis.service.js';
import {
  CONSENT_STORE,
  INVITE_STORE,
  PRESENCE_STORE,
  type ConsentStore,
  type InviteStore,
  type PresenceStore,
} from '../../storage/storage.interfaces.js';
import { CONSENT_TTL_MS, storageKeys } from '../../storage/storage.constants.js';
import { VoiceConsentService } from '../../voice/voice-consent.service.js';
import { PairTicketService } from './pair-ticket.service.js';
import { MatchingService } from './matching.service.js';

const PRESENCE_WATCH_ROOM = 'presence:watch:';
const PAIR_RECONNECT_GRACE_MS = 15_000;
const PAIR_DISCONNECT_CLAIM_MS = 30_000;

type InvitePayload = {
  fromSocketId: string;
  toSocketId: string;
  fromTag: string;
  toTag: string;
};
type KeepWindow = {
  side0SocketId: string;
  side1SocketId: string;
  deadlineAt: number;
};
type PairRegistry = {
  side0SocketId: string;
  side1SocketId: string;
  side0Country?: string | null;
  side1Country?: string | null;
};
type PairSocket = { id: string; data?: { country?: unknown } };
const KEEP_ROOM = 'k:';

@WebSocketGateway({ cors: { origin: process.env.WEB_ORIGIN } })
export class MatchingGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer() server!: Server;

  private readonly lastFind = new Map<string, number>();
  private readonly disconnectTimers = new Map<
    string,
    { token: string; timer: ReturnType<typeof setTimeout> }
  >();
  private readonly logger = new Logger(MatchingGateway.name);

  constructor(
    private readonly matching: MatchingService,
    private readonly voiceConsent: VoiceConsentService,
    private readonly tickets: PairTicketService,
    private readonly redis: RedisService,
    @Inject(CONSENT_STORE) private readonly consent: ConsentStore,
    @Inject(PRESENCE_STORE) private readonly presence: PresenceStore,
    @Inject(INVITE_STORE) private readonly invites: InviteStore,
  ) {}

  handleConnection(client: Socket): void {
    client.on('disconnecting', () => {
      void this.handleDisconnecting(client).catch((error: unknown) => {
        this.logger.warn(`Disconnect cleanup failed: ${String(error)}`);
      });
    });
  }

  handleDisconnect(client: Socket): void {
    this.lastFind.delete(client.id);
  }

  onModuleDestroy(): void {
    for (const { timer } of this.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectTimers.clear();
  }

  @SubscribeMessage('find_partner')
  async find(@ConnectedSocket() client: Socket): Promise<void> {
    if (this.roomOf(client)) {
      client.data.pendingFind = true;
      return;
    }
    const now = Date.now();
    if (now - (this.lastFind.get(client.id) ?? 0) < 1000) return;
    this.lastFind.set(client.id, now);
    if (await this.redis.client.exists(storageKeys.pendingPair(client.id))) {
      return;
    }
    await this.tryMatch(client);
  }

  @SubscribeMessage('leave')
  async leave(@ConnectedSocket() client: Socket): Promise<void> {
    await this.endChat(client);
  }

  @SubscribeMessage('geo_set')
  setCountry(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): void {
    const country = parseCountryCode(
      body && typeof body === 'object'
        ? (body as { country?: unknown }).country
        : null,
    );
    if (country) client.data.country = country;
  }

  @SubscribeMessage('pair_attach')
  async attach(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!body || typeof body !== 'object') return;
    const payload = body as {
      roomId?: unknown;
      side?: unknown;
      ticket?: unknown;
    };
    const roomId = parseRoomId(payload.roomId);
    const side = parsePairSide(payload.side);
    if (
      !roomId ||
      side === null ||
      typeof payload.ticket !== 'string' ||
      !this.tickets.verify(roomId, side, payload.ticket)
    ) {
      client.emit('pair_invalid', {
        roomId: typeof payload.roomId === 'string' ? payload.roomId : '',
      });
      return;
    }
    if (!(await this.redis.client.exists(storageKeys.pair(roomId)))) {
      client.emit('pair_invalid', { roomId });
      return;
    }

    const room = `${ROOM}${roomId}`;
    const currentRoom = this.roomOf(client);
    if (
      currentRoom === room &&
      client.data.pairSide !== undefined &&
      client.data.pairSide !== side
    ) {
      client.emit('pair_invalid', { roomId });
      return;
    }
    if (currentRoom && currentRoom !== room) await this.endChat(client);

    const members = await this.server.in(room).fetchSockets();
    const registry = this.parsePairRegistry(
      await this.redis.client.get(storageKeys.pair(roomId)),
    );
    if (!registry) {
      client.emit('pair_invalid', { roomId });
      return;
    }
    if (
      members.some(
        (member) =>
          member.id !== client.id &&
          member.data.pairRoomId === roomId &&
          member.data.pairSide === side,
      )
    ) {
      client.emit('pair_invalid', { roomId });
      return;
    }

    const disconnectState = Number(
      await this.redis.client.eval(
        `local value = redis.call('GET', KEYS[1])
         if not value then return 1 end
         if string.sub(value, 1, 8) == 'closing:' then return 0 end
         redis.call('DEL', KEYS[1])
         return 2`,
        1,
        storageKeys.pairDisconnect(roomId),
      ),
    );
    if (disconnectState === 0) {
      client.emit('pair_invalid', { roomId });
      return;
    }
    if (disconnectState === 2) this.clearDisconnectTimer(roomId);

    await client.join(room);
    client.data.pairRoomId = roomId;
    client.data.pairSide = side;
    await this.redis.client.del(storageKeys.pendingPair(client.id));
    client.data.kxRoom =
      (await this.redis.client.exists(storageKeys.keyExchanged(roomId, side)))
        ? room
        : undefined;
    const peerCountry =
      side === 0 ? registry.side1Country ?? null : registry.side0Country ?? null;
    client.emit('pair_attached', { roomId, peerCountry });
    if (disconnectState === 2) {
      client.to(room).emit('partner_reconnected', { roomId });
    }
    const peerPublicKey = await this.redis.client.get(
      storageKeys.publicKey(roomId, side === 0 ? 1 : 0),
    );
    if (peerPublicKey) {
      client.emit('key_exchange', {
        pub: Buffer.from(peerPublicKey, 'base64'),
      });
    }
  }

  @SubscribeMessage('keep_request')
  async requestKeep(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    const roomId = this.parseRoomIdFromBody(body);
    if (!roomId) return;
    const window = await this.getKeepWindow(roomId);
    const side = window
      ? this.keepSide(window, client.id)
      : await this.activePairSide(client, roomId);
    if (side === null) {
      client.emit('keep_unavailable', { roomId });
      return;
    }
    const peerId = window
      ? this.peerSocketId(window, side)
      : await this.activePeerSocketId(client, roomId);
    if (!peerId) {
      client.emit('keep_unavailable', { roomId });
      return;
    }

    const result = await this.consent.request(`keep:${roomId}`, side);
    if (result === 'sent') {
      this.server.to(peerId).emit('keep_requested', { roomId });
    }
    else if (result === 'unlocked') {
      if (window) this.emitToKeepWindow(window, 'keep_confirmed', { roomId });
      else this.server.to(`${ROOM}${roomId}`).emit('keep_confirmed', { roomId });
    } else if (result === 'declined') {
      client.emit('keep_declined', { roomId });
    }
  }

  @SubscribeMessage('keep_respond')
  async respondKeep(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!body || typeof body !== 'object') return;
    const payload = body as { roomId?: unknown; accept?: unknown };
    const roomId = this.parseRoomIdFromBody(body);
    if (!roomId || !isBoolean(payload.accept)) return;
    const window = await this.getKeepWindow(roomId);
    const side = window
      ? this.keepSide(window, client.id)
      : await this.activePairSide(client, roomId);
    if (side === null) {
      client.emit('keep_unavailable', { roomId });
      return;
    }
    const peerId = window
      ? this.peerSocketId(window, side)
      : await this.activePeerSocketId(client, roomId);
    if (!peerId) {
      client.emit('keep_unavailable', { roomId });
      return;
    }

    const result = await this.consent.respond(`keep:${roomId}`, side, payload.accept);
    if (result === 'unlocked') {
      if (window) this.emitToKeepWindow(window, 'keep_confirmed', { roomId });
      else this.server.to(`${ROOM}${roomId}`).emit('keep_confirmed', { roomId });
    } else if (result === 'declined') {
      if (window) this.emitToKeepWindow(window, 'keep_declined', { roomId });
      else this.server.to(`${ROOM}${roomId}`).emit('keep_declined', { roomId });
    }
  }

  @SubscribeMessage('presence_set')
  async setPresence(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!body || typeof body !== 'object') return;
    const payload = body as { announce?: unknown; watch?: unknown };
    const announce = parseTagList(payload.announce, MAX_ANNOUNCE_TAGS);
    const watch = parsePresenceWatchTags(payload.watch);
    if (!announce || !watch) return;

    const previousAnnounce = this.stringArray(client.data.announceTags);
    const previousWatch = this.stringArray(client.data.watchTags);
    const removedAnnounce = previousAnnounce.filter(
      (tag) => !announce.includes(tag),
    );
    const newlyAnnounced = announce.filter(
      (tag) => !previousAnnounce.includes(tag),
    );
    const newlyOnline: string[] = [];
    for (const tag of newlyAnnounced) {
      if ((await this.presence.online([tag])).length === 0) {
        newlyOnline.push(tag);
      }
    }
    await this.presence.withdraw(removedAnnounce, client.id);
    await this.syncWatchRooms(client, previousWatch, watch);
    if (announce.length) {
      await this.presence.announce(announce, client.id, PRESENCE_TTL_MS);
    }
    client.data.announceTags = announce;
    client.data.watchTags = watch;

    for (const tag of removedAnnounce) {
      const online = await this.presence.online([tag]);
      if (online.length === 0) {
        this.server.to(`${PRESENCE_WATCH_ROOM}${tag}`).emit('presence_update', {
          tag,
          online: false,
        });
      }
    }
    for (const tag of newlyOnline) {
      this.server.to(`${PRESENCE_WATCH_ROOM}${tag}`).emit('presence_update', {
        tag,
        online: true,
      });
    }

    const onlineTags: string[] = [];
    for (const tag of watch) {
      const sockets = await this.presence.online([tag]);
      if (sockets.some((socketId) => socketId !== client.id)) onlineTags.push(tag);
    }
    client.emit('presence', { online: onlineTags });
  }

  @SubscribeMessage('contact_invite')
  async contactInvite(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!body || typeof body !== 'object') return;
    const payload = body as { toTag?: unknown; asTag?: unknown };
    const toTag = parseTagList([payload.toTag], 1)?.[0];
    const asTag = parseTagList([payload.asTag], 1)?.[0];
    const announced = this.stringArray(client.data.announceTags);
    if (!toTag || !asTag || !announced.includes(asTag)) return;

    const recipientIds = await this.presence.online([toTag]);
    const recipientId = recipientIds.find((socketId) => socketId !== client.id);
    if (!recipientId) {
      client.emit('contact_unavailable', { toTag });
      return;
    }
    if (!(await this.invites.cooldown(asTag, toTag))) {
      client.emit('contact_unavailable', { toTag });
      return;
    }

    const inviteId = randomUUID();
    const invite: InvitePayload = {
      fromSocketId: client.id,
      toSocketId: recipientId,
      fromTag: asTag,
      toTag,
    };
    await this.invites.create(inviteId, JSON.stringify(invite), INVITE_TTL_MS);
    this.server.to(recipientId).emit('contact_invited', { inviteId, asTag });
  }

  @SubscribeMessage('contact_respond')
  async contactRespond(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<void> {
    if (!body || typeof body !== 'object') return;
    const payload = body as { inviteId?: unknown; accept?: unknown };
    if (typeof payload.inviteId !== 'string' || !isBoolean(payload.accept)) return;
    const serialized = await this.invites.take(payload.inviteId);
    if (!serialized) return;

    let invite: InvitePayload;
    try {
      invite = JSON.parse(serialized) as InvitePayload;
    } catch (error) {
      this.logger.warn(`Discarded malformed invite: ${String(error)}`);
      return;
    }
    if (
      invite.toSocketId !== client.id ||
      !this.validInvite(invite)
    ) {
      return;
    }
    if (!payload.accept) {
      this.server.to(invite.fromSocketId).emit('contact_declined', {
        toTag: invite.toTag,
      });
      return;
    }

    const requesters = await this.server.in(invite.fromSocketId).fetchSockets();
    const requester = requesters[0];
    if (!requester) {
      client.emit('contact_unavailable', { toTag: invite.toTag });
      return;
    }
    await this.createContactPair(requester, client);
  }

  private async tryMatch(client: Socket, attempt = 0): Promise<void> {
    if (attempt >= 3 || this.roomOf(client)) return;
    const partnerId = await this.matching.matchOrWait(client.id);
    if (!partnerId) {
      client.emit('waiting');
      return;
    }

    const partners = await this.server.in(partnerId).fetchSockets();
    const partner = partners[0];
    if (!partner) {
      await this.matching.cancel(partnerId);
      return this.tryMatch(client, attempt + 1);
    }
    await this.createPair(client, partner);
  }

  private async createPair(
    sideZero: PairSocket,
    sideOne: PairSocket,
    via?: 'contact',
  ): Promise<void> {
    const roomId = randomUUID();
    const side0Country = this.countryOf(sideZero);
    const side1Country = this.countryOf(sideOne);
    const registry: PairRegistry = {
      side0SocketId: sideZero.id,
      side1SocketId: sideOne.id,
      side0Country,
      side1Country,
    };
    await Promise.all([
      this.redis.client.set(
        storageKeys.messageCount(roomId),
        '0',
        'PX',
        CONSENT_TTL_MS,
      ),
      this.redis.client.set(
        storageKeys.pair(roomId),
        JSON.stringify(registry),
        'PX',
        CONSENT_TTL_MS,
      ),
      this.redis.client.set(
        storageKeys.pendingPair(sideZero.id),
        roomId,
        'PX',
        CONSENT_TTL_MS,
      ),
      this.redis.client.set(
        storageKeys.pendingPair(sideOne.id),
        roomId,
        'PX',
        CONSENT_TTL_MS,
      ),
    ]);
    this.server.to(sideZero.id).emit('partner_found', {
      roomId,
      side: 0,
      ticket: this.tickets.create(roomId, 0),
      peerCountry: side1Country,
      ...(via ? { via } : {}),
    });
    this.server.to(sideOne.id).emit('partner_found', {
      roomId,
      side: 1,
      ticket: this.tickets.create(roomId, 1),
      peerCountry: side0Country,
      ...(via ? { via } : {}),
    });
  }

  private async createContactPair(
    requester: PairSocket,
    recipient: PairSocket,
  ): Promise<void> {
    await this.createPair(requester, recipient, 'contact');
  }

  private async endChat(client: Socket): Promise<void> {
    const room = this.roomOf(client);
    if (room) {
      const roomId = room.slice(ROOM.length);
      const members = await this.server.in(room).fetchSockets();
      const registry = this.parsePairRegistry(
        await this.redis.client.get(storageKeys.pair(roomId)),
      );
      const messageCount = Number(
        await this.redis.client.get(storageKeys.messageCount(roomId)),
      );
      const sides = new Map<number, string>();
      for (const member of members) {
        if (member.data.pairSide === 0 || member.data.pairSide === 1) {
          sides.set(member.data.pairSide, member.id);
        }
      }
      const sideZeroSocketId = sides.get(0);
      const sideOneSocketId = sides.get(1);
      let keepWindow: KeepWindow | null = null;
      if (
        messageCount >= KEEP_MIN_MESSAGES &&
        sideZeroSocketId &&
        sideOneSocketId
      ) {
        const deadlineAt = Date.now() + KEEP_WINDOW_MS;
        keepWindow = {
          side0SocketId: sideZeroSocketId,
          side1SocketId: sideOneSocketId,
          deadlineAt,
        };
        await this.redis.client.set(
          storageKeys.keepWindow(roomId),
          JSON.stringify(keepWindow),
          'PX',
          KEEP_WINDOW_MS,
        );
      }
      await Promise.all([
        this.voiceConsent.clear(roomId),
        this.redis.client.del(
          storageKeys.messageCount(roomId),
          storageKeys.pair(roomId),
          storageKeys.pairDisconnect(roomId),
          storageKeys.keyExchanged(roomId, 0),
          storageKeys.keyExchanged(roomId, 1),
          storageKeys.publicKey(roomId, 0),
          storageKeys.publicKey(roomId, 1),
          ...(registry
            ? [
                storageKeys.pendingPair(registry.side0SocketId),
                storageKeys.pendingPair(registry.side1SocketId),
              ]
            : []),
          ...members.map((member) => storageKeys.pendingPair(member.id)),
        ),
      ]);
      this.clearDisconnectTimer(roomId);
      client.to(room).emit('partner_left');
      if (keepWindow) {
        const keepRoom = `${KEEP_ROOM}${roomId}`;
        this.server.in(room).socketsJoin(keepRoom);
        this.server.in(room).socketsLeave(room);
        for (const member of members) {
          this.server.to(member.id).emit('keep_available', {
            roomId,
            deadlineAt: keepWindow.deadlineAt,
          });
        }
        setTimeout(() => {
          this.server.in(keepRoom).socketsLeave(keepRoom);
        }, KEEP_WINDOW_MS).unref();
      } else {
        this.server.in(room).socketsLeave(room);
        await this.consent.clear(`keep:${roomId}`);
        for (const member of members) {
          this.server.to(member.id).emit('keep_unavailable', { roomId });
        }
      }
    } else {
      const pendingRoomId = parseRoomId(
        await this.redis.client.get(storageKeys.pendingPair(client.id)),
      );
      if (pendingRoomId) {
        const registry = this.parsePairRegistry(
          await this.redis.client.get(storageKeys.pair(pendingRoomId)),
        );
        if (registry) {
          const peerId =
            registry.side0SocketId === client.id
              ? registry.side1SocketId
              : registry.side0SocketId;
          this.server.to(peerId).emit('pair_invalid', { roomId: pendingRoomId });
          this.server
            .in(`${ROOM}${pendingRoomId}`)
            .socketsLeave(`${ROOM}${pendingRoomId}`);
          await this.redis.client.del(
            storageKeys.pendingPair(client.id),
            storageKeys.pendingPair(peerId),
            storageKeys.pair(pendingRoomId),
            storageKeys.messageCount(pendingRoomId),
          );
        } else {
          await this.redis.client.del(storageKeys.pendingPair(client.id));
        }
      }
    }
    client.data.pairRoomId = undefined;
    client.data.pairSide = undefined;
    client.data.kxRoom = undefined;
    await this.matching.cancel(client.id);
    if (client.data.pendingFind === true && client.connected) {
      client.data.pendingFind = false;
      await this.tryMatch(client);
    }
  }

  private async handleDisconnecting(client: Socket): Promise<void> {
    const roomId = parseRoomId(client.data.pairRoomId);
    const side = parsePairSide(client.data.pairSide);
    if (roomId && side !== null && client.rooms.has(`${ROOM}${roomId}`)) {
      try {
        await this.trackPairDisconnect(client, roomId, side);
      } catch (error) {
        this.logger.warn(`Could not track pair disconnect: ${String(error)}`);
      }
    }

    const announced = this.stringArray(client.data.announceTags);
    const watched = this.stringArray(client.data.watchTags);
    await this.presence.withdraw(announced, client.id);
    await this.syncWatchRooms(client, watched, []);
    for (const tag of announced) {
      const online = await this.presence.online([tag]);
      if (online.length === 0) {
        this.server.to(`${PRESENCE_WATCH_ROOM}${tag}`).emit('presence_update', {
          tag,
          online: false,
        });
      }
    }
    client.data.announceTags = [];
    client.data.watchTags = [];
    await this.matching.cancel(client.id);
  }

  private async trackPairDisconnect(
    client: Socket,
    roomId: string,
    side: 0 | 1,
  ): Promise<void> {
    const previous = this.disconnectTimers.get(roomId);
    if (previous) clearTimeout(previous.timer);

    const token = randomUUID();
    const reconnectDeadlineAt = Date.now() + PAIR_RECONNECT_GRACE_MS;
    await this.redis.client.set(
      storageKeys.pairDisconnect(roomId),
      token,
      'PX',
      PAIR_RECONNECT_GRACE_MS + 5_000,
    );
    const timer = setTimeout(() => {
      void this.expireDisconnectedPair(roomId, side, token).catch((error: unknown) => {
        this.logger.warn(`Pair disconnect cleanup failed: ${String(error)}`);
      });
    }, PAIR_RECONNECT_GRACE_MS);
    timer.unref();
    this.disconnectTimers.set(roomId, { token, timer });
    client.to(`${ROOM}${roomId}`).emit('partner_disconnected', {
      roomId,
      reconnectDeadlineAt,
    });
  }

  private async expireDisconnectedPair(
    roomId: string,
    side: 0 | 1,
    token: string,
  ): Promise<void> {
    const disconnectKey = storageKeys.pairDisconnect(roomId);
    if ((await this.redis.client.get(disconnectKey)) !== token) {
      this.clearDisconnectTimer(roomId, token);
      return;
    }

    const room = `${ROOM}${roomId}`;
    const members = await this.server.in(room).fetchSockets();
    if (
      members.some(
        (member) =>
          member.data.pairRoomId === roomId && member.data.pairSide === side,
      )
    ) {
      await this.redis.client.eval(
        `if redis.call('GET', KEYS[1]) == ARGV[1] then
           return redis.call('DEL', KEYS[1])
         end
         return 0`,
        1,
        disconnectKey,
        token,
      );
      this.clearDisconnectTimer(roomId, token);
      return;
    }

    const claimed = Number(
      await this.redis.client.eval(
        `if redis.call('GET', KEYS[1]) == ARGV[1] then
           redis.call('SET', KEYS[1], 'closing:' .. ARGV[1], 'PX', ARGV[2])
           return 1
         end
         return 0`,
        1,
        disconnectKey,
        token,
        String(PAIR_DISCONNECT_CLAIM_MS),
      ),
    );
    if (claimed !== 1) {
      this.clearDisconnectTimer(roomId, token);
      return;
    }

    const registry = this.parsePairRegistry(
      await this.redis.client.get(storageKeys.pair(roomId)),
    );
    const socketIds = new Set(members.map((member) => member.id));
    if (registry) {
      socketIds.add(registry.side0SocketId);
      socketIds.add(registry.side1SocketId);
    }
    const peerIds = members
      .filter(
        (member) =>
          member.data.pairRoomId === roomId && member.data.pairSide !== side,
      )
      .map((member) => member.id);
    for (const peerId of peerIds) {
      this.server.to(peerId).emit('partner_left', {
        reason: 'disconnect-timeout',
      });
    }
    this.server.in(room).socketsLeave(room);

    for (const member of members) {
      const localSocket = this.server.sockets.sockets.get(member.id);
      if (localSocket) {
        localSocket.data.pairRoomId = undefined;
        localSocket.data.pairSide = undefined;
        localSocket.data.kxRoom = undefined;
      }
    }
    await Promise.all([
      this.voiceConsent.clear(roomId),
      this.consent.clear(`keep:${roomId}`),
      ...[...socketIds].map((socketId) => this.matching.cancel(socketId)),
      this.redis.client.del(
        storageKeys.messageCount(roomId),
        storageKeys.pair(roomId),
        storageKeys.keepWindow(roomId),
        storageKeys.keyExchanged(roomId, 0),
        storageKeys.keyExchanged(roomId, 1),
        storageKeys.publicKey(roomId, 0),
        storageKeys.publicKey(roomId, 1),
        storageKeys.pairDisconnect(roomId),
        ...[...socketIds].map(storageKeys.pendingPair),
      ),
    ]);
    this.clearDisconnectTimer(roomId, token);
  }

  private clearDisconnectTimer(roomId: string, token?: string): void {
    const entry = this.disconnectTimers.get(roomId);
    if (!entry || (token && entry.token !== token)) return;
    clearTimeout(entry.timer);
    this.disconnectTimers.delete(roomId);
  }

  private async syncWatchRooms(
    client: Socket,
    previous: string[],
    next: string[],
  ): Promise<void> {
    const removed = previous.filter((tag) => !next.includes(tag));
    const added = next.filter((tag) => !previous.includes(tag));
    for (const tag of removed) {
      await client.leave(`${PRESENCE_WATCH_ROOM}${tag}`);
    }
    if (added.length) {
      await client.join(added.map((tag) => `${PRESENCE_WATCH_ROOM}${tag}`));
    }
  }

  private parseRoomIdFromBody(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    return parseRoomId((body as { roomId?: unknown }).roomId);
  }

  private async getKeepWindow(roomId: string): Promise<KeepWindow | null> {
    const serialized = await this.redis.client.get(storageKeys.keepWindow(roomId));
    if (!serialized) return null;
    try {
      const window = JSON.parse(serialized) as KeepWindow;
      if (
        typeof window.side0SocketId !== 'string' ||
        typeof window.side1SocketId !== 'string' ||
        !Number.isFinite(window.deadlineAt) ||
        window.deadlineAt <= Date.now()
      ) {
        return null;
      }
      return window;
    } catch (error) {
      this.logger.warn(`Discarded malformed keep window: ${String(error)}`);
      return null;
    }
  }

  private keepSide(window: KeepWindow | null, socketId: string): 0 | 1 | null {
    if (window?.side0SocketId === socketId) return 0;
    if (window?.side1SocketId === socketId) return 1;
    return null;
  }

  private async activePairSide(
    client: Socket,
    roomId: string,
  ): Promise<0 | 1 | null> {
    if (
      client.data.pairRoomId !== roomId ||
      !client.rooms.has(`${ROOM}${roomId}`)
    ) {
      return null;
    }
    const side = parsePairSide(client.data.pairSide);
    if (side === null) return null;
    const messageCount = Number(
      await this.redis.client.get(storageKeys.messageCount(roomId)),
    );
    return messageCount >= KEEP_MIN_MESSAGES ? side : null;
  }

  private async activePeerSocketId(
    client: Socket,
    roomId: string,
  ): Promise<string | null> {
    const peers = await this.server.in(`${ROOM}${roomId}`).fetchSockets();
    return (
      peers.find(
        (peer) =>
          peer.id !== client.id &&
          peer.data.pairRoomId === roomId &&
          peer.data.pairSide !== client.data.pairSide,
      )?.id ?? null
    );
  }

  private peerSocketId(window: KeepWindow, side: 0 | 1): string {
    return side === 0 ? window.side1SocketId : window.side0SocketId;
  }

  private emitToKeepWindow(
    window: KeepWindow,
    event: 'keep_confirmed' | 'keep_declined',
    payload: { roomId: string },
  ): void {
    this.server.to([window.side0SocketId, window.side1SocketId]).emit(event, payload);
  }

  private validInvite(invite: InvitePayload): boolean {
    return (
      typeof invite.fromSocketId === 'string' &&
      invite.fromSocketId.length > 0 &&
      typeof invite.toSocketId === 'string' &&
      invite.toSocketId.length > 0 &&
      parseTagList([invite.fromTag], 1) !== null &&
      parseTagList([invite.toTag], 1) !== null
    );
  }

  private parsePairRegistry(value: string | null): PairRegistry | null {
    if (!value) return null;
    try {
      const registry = JSON.parse(value) as PairRegistry;
      if (
        typeof registry.side0SocketId !== 'string' ||
        typeof registry.side1SocketId !== 'string'
      ) {
        return null;
      }
      return {
        side0SocketId: registry.side0SocketId,
        side1SocketId: registry.side1SocketId,
        side0Country: parseCountryCode(registry.side0Country),
        side1Country: parseCountryCode(registry.side1Country),
      };
    } catch (error) {
      this.logger.warn(`Discarded malformed pair registry: ${String(error)}`);
      return null;
    }
  }

  private roomOf(client: Socket): string | undefined {
    return [...client.rooms].find((room) => room.startsWith(ROOM));
  }

  private countryOf(socket: PairSocket): string | null {
    return parseCountryCode(socket.data?.country);
  }

  private stringArray(value: unknown): string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string')
      ? value
      : [];
  }
}
