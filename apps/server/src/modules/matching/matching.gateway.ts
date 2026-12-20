import { randomUUID } from 'node:crypto';
import {
    ConnectedSocket, OnGatewayConnection, OnGatewayDisconnect,
    SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { MatchingService } from './matching.service.js';
import { Logger } from '@nestjs/common/services/index.js';
import { VoiceConsentService } from '../../voice/voice-consent.service.js';

const ROOM = 'r:';

@WebSocketGateway({ cors: { origin: process.env.WEB_ORIGIN } })
export class MatchingGateway implements OnGatewayConnection, OnGatewayDisconnect {
    @WebSocketServer() server!: Server;
    private lastFind = new Map<string, number>();
    private readonly logger = new Logger(MatchingGateway.name);

    constructor(
        private readonly matching: MatchingService,
        private readonly voiceConsent: VoiceConsentService,
    ) { }

    handleConnection(client: Socket) {
        // 'disconnecting' event is emitted before the socket is actually disconnected, allowing you to perform cleanup tasks or notify other clients before the disconnection occurs.
        client.on('disconnecting', () => {
            this.endChat(client).catch((e) =>
                this.logger.warn(`endChat failed: ${e?.message ?? e}`),
            );
        });
    }

    handleDisconnect(client: Socket) {
        this.lastFind.delete(client.id);
    }

    @SubscribeMessage('find_partner')
    async find(@ConnectedSocket() client: Socket) {
        const now = Date.now();
        if (now - (this.lastFind.get(client.id) ?? 0) < 1000) return; // rate limit
        this.lastFind.set(client.id, now);
        await this.tryMatch(client);
    }

    @SubscribeMessage('leave')
    async leave(@ConnectedSocket() client: Socket) {
        await this.endChat(client);
    }

    private async tryMatch(client: Socket, attempt = 0): Promise<void> {
        if (attempt >= 3 || this.roomOf(client)) return;

        const partnerId = await this.matching.matchOrWait(client.id);
        if (!partnerId) {
            client.emit('waiting');
            return;
        }

        const roomId = ROOM + randomUUID();
        this.server.in([client.id, partnerId]).socketsJoin(roomId);
        // if the partner leaves at this moment, the room will have only one person left
        const members = await this.server.in(roomId).fetchSockets();
        if (members.length < 2) {
            await client.leave(roomId);
            return this.tryMatch(client, attempt + 1);
        }
        this.server.to(roomId).emit('partner_found', { roomId });
    }

    private roomOf(client: Socket) {
        return [...client.rooms].find((r) => r.startsWith(ROOM));
    }

    private async endChat(client: Socket) {
        const room = this.roomOf(client);          // before any await, otherwise rooms get cleared
        if (room) {
            this.voiceConsent.clear(room);
            client.to(room).emit('partner_left');
            this.server.in(room).socketsLeave(room);
        }
        await this.matching.cancel(client.id);
    }
}