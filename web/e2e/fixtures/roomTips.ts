import { expect, test } from '@playwright/test';
import type { Socket } from 'socket.io';
import { io } from 'socket.io-client';
import { encodeAbiParameters, encodeEventTopics, zeroHash, type Hash } from 'viem';
import { startSignalingServer } from '../../server/signaling.mjs';
import type { ContributionTestState } from '../../src/e2e/contributionMock';
import type { ContributionReceipt } from '../../src/features/donations/contributions';
import type { RoomRequests } from '../../src/features/rooms/roomRealtimePort';
import { musicRoyaltiesAbi } from '../../src/generated/contracts/musicRoyalties';
import type { RoomChatMessage, TrackInfo } from '../../src/shared/types';
import { mockPaseo, monitorListeningRequests } from '../helpers/listeningRequests';

export const hostAddress = '0x000000000000000000000000000000000000eeee';
const attestor = '0x000000000000000000000000000000000000aaaa';
// Two distinct releases from the browser's Classic and Room fixture catalog.
export const firstWork = {
  title: 'Deterministic Classic Unlock',
  artist: 'Dotify Test Artist',
  runtimeAddress: '0x0000000000000000000000000000000000000e2e',
  hash: `0x${'11'.repeat(32)}`
} as const;
export const nextWork = {
  title: 'E2E Protected Room Track',
  artist: 'Dotify Room Host',
  runtimeAddress: '0x000000000000000000000000000000000000b0b0',
  hash: '0xb0b0000000000000000000000000000000000000000000000000000000000001'
} as const;
function track(work: typeof firstWork | typeof nextWork): TrackInfo {
  return { ...work, duration: 60, updatedAt: Date.now(), bulletinRef: '', priceDot: '0.5', accessMode: 'classic', personhoodLevel: 'DIM1' };
}

function receiptLog(row: ContributionReceipt, digest: Hash) {
  return {
    address: row.runtime,
    transactionHash: row.transactionHash,
    logIndex: 0,
    topics: encodeEventTopics({
      abi: musicRoyaltiesAbi,
      eventName: 'ContributionReceived',
      args: { id: row.id, contentHash: row.contentHash, sender: row.sender }
    }),
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint64' }],
      [row.amount, row.host, row.room, row.campaign, digest, BigInt(Math.floor(row.timestamp / 1000))]
    )
  };
}

type TipRoom = {
  quotes: RoomRequests['room:tip-quote']['input'][];
  proofs: Hash[];
  notifications: RoomRequests['room:tip-notify']['input'][];
  chat: RoomChatMessage[];
  bindHost: () => Promise<void>;
  reconnectGuest: () => Promise<void>;
  changeTrack: (work: typeof firstWork | typeof nextWork) => void;
  finalize: () => Promise<void>;
};

export function closeTipRoomServer(server: ReturnType<typeof startSignalingServer>) {
  const closing = server.close();
  // Give Socket.IO a turn to stop listening, then release any HTTP connections
  // the browser opened without completing a poll on this private server.
  const drain = setImmediate(() => server.httpServer.closeAllConnections());
  return closing.finally(() => clearImmediate(drain));
}

// Real Room membership, quotes, receipt checks and chat on a private loopback
// server. The host, registry, identity, chain and browser wallet are synthetic.
export const roomTipTest = test.extend<{ tipRoom: TipRoom; splitPolicy: boolean }>({
  splitPolicy: false,
  tipRoom: async ({ page, splitPolicy }, provide) => {
    const quotes: TipRoom['quotes'] = [];
    const proofs: Hash[] = [];
    const notifications: TipRoom['notifications'] = [];
    const chat: RoomChatMessage[] = [];
    let guest: Socket | undefined;
    let finalized: { receipt: ContributionReceipt; digest: Hash } | undefined;
    const chainId = 420420417;
    const server = startSignalingServer(
      { host: '127.0.0.1', port: 0, logger: () => {}, contributions: { chainId, directory: firstWork.runtimeAddress, api: 'https://identity.invalid' } },
      {
        contributions: {
          fetch: async () => ({ ok: true, json: async () => ({ address: hostAddress, chainId }) }),
          signer: {
            address: attestor,
            async signMessage() {
              // Distinguish the reviewed proof from the subsequent attribution check.
              const proof: Hash = `0x${(proofs.length === 0 ? 'ee' : 'dd').repeat(65)}`;
              proofs.push(proof);
              return proof;
            }
          },
          client: {
            getChainId: async () => chainId,
            getBlock: async () => ({ number: 42n, hash: zeroHash, timestamp: BigInt(Math.floor(Date.now() / 1000)) }),
            readContract: async ({ functionName, address, args }: { functionName: string; address: string; args: string[] }) => {
              if (functionName === 'musicGiftPolicy') return { version: 1n, hostBps: 1000, startsAt: 0n, endsAt: 0n, roomAttestor: attestor };
              if (functionName === 'runtimeOf') return firstWork.runtimeAddress;
              if (functionName === 'musicRegGetTrack' && address === firstWork.runtimeAddress && args[0] === firstWork.hash)
                return { artist: '0x0000000000000000000000000000000000000a71', title: firstWork.title, active: true };
              throw new Error('Unexpected registry read');
            },
            getTransactionReceipt: async ({ hash }: { hash: string }) => {
              if (!finalized || hash !== finalized.receipt.transactionHash) throw new Error('No matching finalized test receipt');
              return { status: 'success', blockNumber: 42n, blockHash: zeroHash, logs: [receiptLog(finalized.receipt, finalized.digest)] };
            }
          }
        }
      }
    );
    server.io.on('connection', (socket: Socket) => {
      socket.on('room:tip-quote', input => {
        guest = socket;
        quotes.push(input);
      });
      socket.on('room:tip-notify', input => notifications.push(input));
    });
    const port = await server.listen();
    const host = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false });
    try {
      host.on('room:chat', message => chat.push(message));
      const created = await host.timeout(4000).emitWithAck('room:create', { displayName: 'Test host', track: track(firstWork), playbackMode: 'full' });
      expect(created.ok).toBe(true);
      const attempts = monitorListeningRequests(page);
      await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
      await mockPaseo(page);
      // Keep the guest on fetch polling so every packet reaches this server.
      await page.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1:)|\/socket\.io\//, socket => socket.close());
      await page.route('http://127.0.0.1:8789/socket.io/**', route => {
        const url = new URL(route.request().url());
        url.port = String(port);
        return route.continue({ url: url.href });
      });
      // The Classic scenario selects the mock paying account used by contributionTestWrite.
      const policy = splitPolicy ? '&e2eRoomTip=split' : '';
      await page.goto(`/?e2eRoom=public&e2eClassic=bulletin-author&e2eGift=pending${policy}#/rooms/${created.roomId}`);
      await page.getByLabel('Your name or nickname').fill('Test listener');
      await page.getByRole('button', { name: 'Join and listen' }).click();
      await expect(page.getByRole('heading', { name: firstWork.title, exact: true })).toBeVisible();
      await expect(page.locator('.wallet-pill')).toHaveText('Connect');
      await provide({
        quotes,
        proofs,
        notifications,
        chat,
        async bindHost() {
          expect(await host.timeout(4000).emitWithAck('room:tip-bind', { token: 'fixture-only' })).toEqual({ ok: true });
        },
        async reconnectGuest() {
          if (!guest) throw new Error('Review a tip before dropping the connection.');
          const previous = guest.id;
          let rejoined = false;
          host.once('listener:joined', ({ listenerId }) => {
            rejoined = listenerId !== previous;
          });
          guest.conn.close();
          await expect.poll(() => rejoined).toBe(true);
        },
        changeTrack(work) {
          host.emit('room:track', track(work));
        },
        async finalize() {
          finalized = await page.evaluate(() => {
            const state = Reflect.get(window, '__DOTIFY_E2E_DONATION__') as ContributionTestState;
            if (!state.receipt || !state.submission) throw new Error('Missing test wallet submission');
            return { receipt: state.receipt, digest: state.submission.args[1] as Hash };
          });
          await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__').complete());
        }
      });
      expect(attempts).toEqual([]);
      expect(await page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
    } finally {
      host.disconnect();
      await closeTipRoomServer(server);
    }
  }
});
