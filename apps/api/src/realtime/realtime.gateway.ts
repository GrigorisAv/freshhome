import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { TokenService } from '../auth/token.service.js';
import { HouseholdAccessService } from '../households/household-access.service.js';

export const householdRoom = (householdId: string) => `household:${householdId}`;

/**
 * Real-time fan-out. Clients connect with `auth: { token: <accessToken> }` and are
 * joined to one room per household they belong to. Events carry ids + versions;
 * clients refetch/patch their TanStack Query caches. The server is the source of truth.
 */
@WebSocketGateway({ namespace: '/realtime', cors: { origin: true } })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger('Realtime');
  @WebSocketServer() server!: Server;

  constructor(
    private readonly tokens: TokenService,
    private readonly access: HouseholdAccessService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = (client.handshake.auth as { token?: unknown } | undefined)?.token;
    const userId = typeof token === 'string' ? ((await this.tokens.verifyAccess(token))?.userId ?? null) : null;
    if (!userId) {
      client.emit('error', { code: 'UNAUTHORIZED' });
      client.disconnect(true);
      return;
    }
    client.data.userId = userId;
    // Only households whose shared data this user may read right now (paused family members get no live data).
    const all = await this.access.householdIdsFor(userId);
    const ids: string[] = [];
    for (const id of all) {
      try {
        await this.access.requireReader(userId, id);
        ids.push(id);
      } catch {
        /* no access: not subscribed */
      }
    }
    await client.join(ids.map(householdRoom));
    client.emit('ready', { households: ids });
  }

  /** Called by a client after creating/joining a household during this connection. */
  @SubscribeMessage('household.subscribe')
  async subscribe(@ConnectedSocket() client: Socket, @MessageBody() body: { householdId?: string }) {
    const userId = client.data.userId as string | undefined;
    if (!userId || typeof body?.householdId !== 'string') return { ok: false };
    try {
      await this.access.requireReader(userId, body.householdId);
    } catch {
      return { ok: false };
    }
    await client.join(householdRoom(body.householdId));
    return { ok: true };
  }

  emitToHousehold(householdId: string, event: string, payload: unknown): void {
    if (!this.server) return;
    // Namespaced server: `.to()` targets the room within /realtime.
    this.server.to(householdRoom(householdId)).emit(event, payload);
    this.logger.debug?.(`→ ${event} ${householdId}`);
  }

  /** Removes a user's sockets from a household room (member left/removed). */
  async evict(householdId: string, userId: string): Promise<void> {
    if (!this.server) return;
    const sockets = await this.server.in(householdRoom(householdId)).fetchSockets();
    for (const s of sockets) if (s.data.userId === userId) s.leave(householdRoom(householdId));
  }
}
