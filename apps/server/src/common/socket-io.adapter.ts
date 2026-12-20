import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Server, ServerOptions } from 'socket.io';
import type { RedisService } from '../cluster/redis.service';

/** Encrypted chat messages are small; this caps one socket message at 512 KB. */
export const MAX_SOCKET_MESSAGE_BYTES = 512 * 1024;

/**
 * Socket.IO with the same CORS rule as the REST API: only the website may connect from a browser.
 *
 * With Redis, every copy of the server uses the Redis adapter: an emit to a room (a user's tabs, a host, one
 * socket id) is published in Redis and delivered by the copy that holds those sockets. Both clients connect
 * with WebSocket only, so the load balancer needs no sticky sessions.
 */
export class ConfiguredIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly allowedOrigin: string,
    private readonly redis?: RedisService,
  ) {
    super(app);
  }

  createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.allowedOrigin, credentials: true },
      maxHttpBufferSize: MAX_SOCKET_MESSAGE_BYTES,
    }) as Server;
    const { pub, sub } = this.redis ?? {};
    // The same two connections as the cluster bus, so the messages of both keep their order.
    if (pub && sub) server.adapter(createAdapter(pub, sub, { key: 'ownstream:io' }));
    return server;
  }
}
