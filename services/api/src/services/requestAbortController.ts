import type { FastifyRequest, FastifyReply } from 'fastify';

export function requestAbortController(request: FastifyRequest, reply: FastifyReply): { signal: AbortSignal; detach: () => void } {
  const controller = new AbortController();
  const onAborted = () => controller.abort();
  // A client may leave after sending all request bytes, while its response
  // is still queued. At that point IncomingMessage no longer emits aborted.
  const onClosed = () => {
    if (!reply.raw.writableEnded) onAborted();
  };
  request.raw.once('aborted', onAborted);
  reply.raw.once('close', onClosed);
  if (request.raw.aborted || reply.raw.destroyed) onAborted();
  return {
    signal: controller.signal,
    detach: () => {
      request.raw.off('aborted', onAborted);
      reply.raw.off('close', onClosed);
    }
  };
}
