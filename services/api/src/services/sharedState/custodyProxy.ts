import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createDeadline } from '../deadline.js';
import { requestAbortController } from '../requestAbortController.js';
import proxy from '@fastify/http-proxy';

export function custodyTokenMatches(actual: string | string[] | undefined, expected: string): boolean {
  return typeof actual === 'string' && timingSafeEqual(createHash('sha256').update(actual).digest(), createHash('sha256').update(expected).digest());
}
export function validateCustodyOrigin(origin: string, production: boolean): string {
  const url = new URL(origin);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Custody URL must be a private origin');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Invalid custody transport');
  if (production ? !url.hostname.endsWith('.internal') : !loopback && !url.hostname.endsWith('.internal'))
    throw new Error('Custody must use the private service network');
  return url.origin;
}
export async function registerCustodyProxy(
  app: FastifyInstance,
  options: { origin: string; token: string; production: boolean; clientIp?: (request: Pick<FastifyRequest, 'headers' | 'ip'>) => string }
) {
  const upstream = validateCustodyOrigin(options.origin, options.production);
  const headersFor = (request: Pick<FastifyRequest, 'id' | 'ip' | 'headers'>) => ({
    'x-dotify-custody': options.token,
    'x-request-id': String(request.id),
    // Only the trusted edge supplies the client identity for custody limits.
    'fly-client-ip': options.clientIp?.(request) ?? request.ip
  });
  const unavailable = (requestId: string) => ({
    code: 'CUSTODY_UNAVAILABLE',
    error: 'Publishing is temporarily unavailable. Please try again shortly.',
    requestId
  });

  // This JSON request can outlive its body while custody checks the budget.
  // Propagate a closed response immediately, before it can consume a vacant
  // upload slot. Keep multipart streams on the ordinary proxy below.
  const authorize = '/api/uploads/authorize';
  app.post(authorize, { config: { rateLimit: false } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const visit = requestAbortController(request, reply);
    const deadline = createDeadline(visit.signal, 45_000);
    try {
      const response = await fetch(upstream + authorize, {
        method: 'POST',
        redirect: 'error',
        signal: deadline.signal,
        headers: {
          ...headersFor(request),
          'content-type': 'application/json',
          ...(request.headers.authorization && { authorization: request.headers.authorization })
        },
        body: JSON.stringify(request.body)
      });
      if (!response.body) return reply.code(503).send(unavailable(String(request.id)));
      // In Node 22, aborting fetch after headers can leave a partial body
      // waiting indefinitely. Also bind the JSON read to the same deadline.
      const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal: deadline.signal });
      const result = await new Response(body).json();
      deadline.signal.throwIfAborted();
      for (const header of ['retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
        const value = response.headers.get(header);
        if (value) reply.header(header, value);
      }
      return reply.code(response.status).send(result);
    } catch {
      return reply.code(503).send(unavailable(String(reply.request.id)));
    } finally {
      deadline.dispose();
      visit.detach();
    }
  });
  for (const prefix of ['/api/uploads', '/api/contributions', '/api/payments', '/api/royalties']) {
    await app.register(proxy, {
      upstream,
      prefix,
      rewritePrefix: prefix,
      websocket: false,
      destroyAgent: true,
      config: { rateLimit: false },
      replyOptions: {
        retryDelay: () => null,
        rewriteRequestHeaders: (request, headers) => ({ ...headers, ...headersFor(request) }),
        onError: reply => {
          void reply.code(503).send(unavailable(String(reply.request.id)));
        }
      }
    });
  }
}
