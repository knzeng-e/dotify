import { once } from 'node:events';
import { connect } from 'node:net';
import { expect, test } from '@playwright/test';
import { startSignalingServer } from '../server/signaling.mjs';
import { closeTipRoomServer } from './fixtures/roomTips';

test('Room tip teardown releases a guest connection before its first poll', async () => {
  const server = startSignalingServer({ host: '127.0.0.1', port: 0, logger: () => {} });
  const port = await server.listen();
  const accepted = once(server.httpServer, 'connection');
  const guest = connect(port, '127.0.0.1');
  await accepted;
  const closing = closeTipRoomServer(server);
  try {
    await expect.poll(() => guest.destroyed).toBe(true);
  } finally {
    guest.destroy();
    await closing;
  }
});
