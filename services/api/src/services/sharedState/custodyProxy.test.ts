import assert from 'node:assert/strict';
import { it } from 'node:test';
import Fastify from 'fastify';
import { registerCustodyProxy } from './custodyProxy.js';

it('forwards royalty history and native receipt checks to custody with trusted edge identity', async () => {
  const custody = Fastify();
  custody.post('/*', async request => ({
    path: request.url,
    body: request.body,
    token: request.headers['x-dotify-custody'],
    client: request.headers['fly-client-ip']
  }));
  const origin = await custody.listen({ host: '127.0.0.1', port: 0 });
  const edge = Fastify();
  try {
    await registerCustodyProxy(edge, { origin, production: false, token: 'test-custody-token', clientIp: () => '203.0.113.7' });
    for (const path of ['/api/payments/native-receipt', '/api/royalties/history']) {
      const body = { marker: 'public-read-reference' };
      const response = await edge.inject({
        method: 'POST',
        url: path,
        payload: body,
        headers: { 'x-dotify-custody': 'forged', 'fly-client-ip': '198.51.100.1' }
      });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { path, body, token: 'test-custody-token', client: '203.0.113.7' });
    }
  } finally {
    await edge.close();
    await custody.close();
  }
});

it('preserves trusted identity and rate limits on the cancellable JSON path, refusing redirects without replay', async () => {
  const custody = Fastify();
  const path = '/api/uploads/authorize';
  const observed: unknown[] = [];
  let redirected = 0;
  custody.post('/elsewhere', async () => {
    redirected++;
    return { accepted: true };
  });
  custody.post(path, async (request, reply) => {
    observed.push([
      request.headers['x-dotify-custody'],
      request.headers['fly-client-ip'],
      request.headers.authorization,
      request.headers.cookie,
      request.headers['x-request-id'],
      request.body
    ]);
    if (observed.length === 2) return reply.redirect('/elsewhere', 307);
    return reply.header('retry-after', '17').header('x-ratelimit-remaining', '0').code(429).send({ code: 'LIMIT' });
  });
  const origin = await custody.listen({ host: '127.0.0.1', port: 0 });
  const edge = Fastify({ genReqId: () => 'edge-check' });
  const payload = { purpose: 'audio', contentHash: '0x' + '66'.repeat(32), bytes: 42 };
  try {
    await registerCustodyProxy(edge, { origin, production: false, token: 'test-custody-token', clientIp: () => '203.0.113.7' });
    const check = () =>
      edge.inject({
        method: 'POST',
        url: path,
        headers: {
          authorization: 'Bearer example',
          'x-dotify-custody': 'spoofed',
          'fly-client-ip': '198.51.100.1',
          cookie: 'irrelevant=1'
        },
        payload
      });
    const limited = await check();
    assert.equal(limited.statusCode, 429);
    assert.deepEqual(limited.json(), { code: 'LIMIT' });
    assert.equal(limited.headers['retry-after'], '17');
    assert.equal(limited.headers['x-ratelimit-remaining'], '0');
    assert.equal(limited.headers['cache-control'], 'no-store');
    const declined = await check();
    assert.equal(declined.statusCode, 503);
    assert.equal(declined.json().code, 'CUSTODY_UNAVAILABLE');
    assert.equal(redirected, 0);
    const expected = ['test-custody-token', '203.0.113.7', 'Bearer example', undefined, 'edge-check', payload];
    assert.deepEqual(observed, [expected, expected]);
    await custody.close();
    const offline = await check();
    assert.equal(offline.statusCode, 503);
    assert.equal(offline.json().code, 'CUSTODY_UNAVAILABLE');
    assert.equal(offline.headers['cache-control'], 'no-store');
    assert.ok(!offline.body.includes(payload.contentHash));
  } finally {
    await Promise.all([edge.close(), custody.close()]);
  }
});

it('cancels a stalled custody body even after fetch has returned the headers', async t => {
  const edge = Fastify();
  let disconnect!: () => void;
  let closed = false;
  edge.addHook('onRequest', async request => {
    disconnect = () => request.raw.emit('aborted');
  });
  // The transport can stop forwarding aborts after returning the response.
  // Leave the JSON unfinished until the reader cancels it.
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"private":"incomplete'));
          },
          pull() {
            disconnect();
          },
          cancel() {
            closed = true;
          }
        })
      )
  );
  try {
    await registerCustodyProxy(edge, { origin: 'http://127.0.0.1:5329', token: 'test', production: false });
    const reply = await edge.inject({ method: 'POST', url: '/api/uploads/authorize', payload: { purpose: 'audio', bytes: 3 } });
    assert.equal(reply.statusCode, 503);
    assert.equal(reply.json().code, 'CUSTODY_UNAVAILABLE');
    assert.equal(reply.headers['cache-control'], 'no-store');
    assert.ok(!reply.body.includes('incomplete'));
    assert.equal(closed, true);
  } finally {
    await edge.close();
  }
});
