import {
  ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import type { ClientEvents, ServerEvents } from '@app/shared';
import type { Server, Socket } from 'socket.io';
import { config } from './config';
import { PrismaService } from './common';
import { AccessService, Identity } from './auth/access.service';

type AppSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, Identity>;

/** Delivery only: writes go through REST, so there is one place that checks permissions. */
@WebSocketGateway({ cors: { origin: config.CORS_ORIGINS } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() private server: Server;
  constructor(private readonly access: AccessService, private readonly db: PrismaService) {}

  async handleConnection(socket: Socket) {
    try {
      const who = await this.access.authenticate(String(socket.handshake.auth?.token ?? ''));
      Object.assign(socket.data, who);
      await socket.join([`user:${who.userId}`, `session:${who.sessionId}`]);
    } catch {
      socket.disconnect(true);
    }
  }

  toUser<E extends keyof ServerEvents>(userId: string, event: E, payload: Parameters<ServerEvents[E]>[0]) {
    this.server.to(`user:${userId}`).emit(event, payload);
  }
  disconnectUser(userId: string) { this.server.in(`user:${userId}`).disconnectSockets(true); }
  disconnectSession(sessionId: string) { this.server.in(`session:${sessionId}`).disconnectSockets(true); }

  /**
   * WebRTC set-up (offer, answer, ICE candidates) passed to the other person on the call. Only
   * the two people on a call that has not ended, in a chat that is still open, can use it.
   */
  @SubscribeMessage('call:signal')
  async callSignal(@ConnectedSocket() socket: Socket, @MessageBody() body: { callId?: unknown; data?: unknown }) {
    const { userId } = (socket as unknown as AppSocket).data;
    const callId = body?.callId;
    if (!userId || typeof callId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(callId)) return;
    if (JSON.stringify(body.data ?? null).length > 20_000) return;
    const call = await this.db.call.findFirst({ where: { id: callId, endedAt: null, OR: [{ callerId: userId }, { calleeId: userId }], room: { closedAt: null } } });
    if (!call) return;
    this.toUser(call.callerId === userId ? call.calleeId : call.callerId, 'call:signal', { callId, data: body.data });
  }

  @SubscribeMessage('typing')
  async typing(@ConnectedSocket() socket: Socket, @MessageBody() body: { roomId?: unknown }) {
    const { userId } = (socket as unknown as AppSocket).data;
    const roomId = body?.roomId;
    if (!userId || typeof roomId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(roomId)) return;
    const members = await this.db.roomMember.findMany({ where: { roomId, room: { closedAt: null } }, select: { userId: true } });
    if (!members.some((m) => m.userId === userId)) return;
    for (const m of members) if (m.userId !== userId) this.toUser(m.userId, 'typing', { roomId, userId });
  }
}
