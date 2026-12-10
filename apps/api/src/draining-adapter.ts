import type { Server } from 'node:http';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyHttpOptions } from 'fastify';

/**
 * The API's Fastify adapter, which lets requests in flight finish on shutdown.
 *
 * Nest runs onModuleDestroy hooks (which close the database pool and storage)
 * before it closes the HTTP server, so an Ask still waiting on Claude would
 * have nothing to save its answer with. Nest calls beforeClose() first, so the
 * server is closed there: it stops taking connections, answers new requests on
 * open ones with 503, and resolves once every request in flight has finished.
 */
export class DrainingFastifyAdapter extends FastifyAdapter {
  private draining = false;

  constructor(options?: FastifyHttpOptions<Server>) {
    super(options);
    // A kept-alive connection (the web app's proxy keeps them) would hold the
    // server open after its last response, so close each one as it answers.
    this.getInstance().addHook('onSend', async (_request, reply) => {
      if (this.draining) reply.header('connection', 'close');
    });
  }

  override async beforeClose(): Promise<void> {
    this.draining = true;
    await this.getInstance().close();
  }
}
