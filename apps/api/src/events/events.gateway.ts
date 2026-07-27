import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  namespace: '/events',
  cors: { origin: '*' },
})
export class EventsGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  handleConnection(client: Socket) {
    client.join('compliance');
  }

  @SubscribeMessage('join')
  handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { room?: string; wallet?: string },
  ) {
    if (body?.room) client.join(body.room);
    if (body?.wallet) client.join(`wallet:${body.wallet.toLowerCase()}`);
    return { ok: true };
  }

  broadcast(room: string, payload: unknown) {
    this.server?.to(room).emit('event', payload);
    this.server?.emit('event', payload);
  }
}
