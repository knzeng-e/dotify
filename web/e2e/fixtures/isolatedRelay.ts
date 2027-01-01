import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { BrowserContext } from '@playwright/test';

// Opt-in only. Preload and check the pinned Go modules separately. Pass
// neither application configuration nor CI credentials to the test process.
type Exercise = (install: (context: BrowserContext) => Promise<void>) => Promise<void>;

export async function withLocalRelay(run: Exercise) {
  const env: NodeJS.ProcessEnv = { GOPROXY: 'off', GOWORK: 'off', GOTOOLCHAIN: 'local', GOENV: 'off', GOTELEMETRY: 'off' };
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'GOPATH', 'GOCACHE', 'GOMODCACHE']) env[key] = process.env[key];
  const scratch = await mkdtemp(join(tmpdir(), 'dotify-local-turn-'));
  const executable = join(scratch, 'relay');
  try {
    try {
      execFileSync('go', ['build', '-mod=readonly', '-o', executable, '.'], {
        cwd: fileURLToPath(new URL('../../../research/room-scaling/turn-loopback/', import.meta.url)),
        env,
        stdio: 'ignore',
        timeout: 12_000,
        killSignal: 'SIGKILL'
      });
    } catch {
      throw Error('Run the local TURN fixture tests with Go first to verify dependencies and warm the build cache.');
    }
    await exercise(executable, run);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function exercise(executable: string, run: Exercise) {
  const child = spawn(executable, [], { env: {}, timeout: 42_000, killSignal: 'SIGKILL' });
  let timer = setTimeout(() => child.kill('SIGKILL'), 4_000);
  const done = once(child, 'close').then(
    ([code]) => code,
    () => -1
  );
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  try {
    const first = await lines.next();
    clearTimeout(timer);
    if (first.done) throw Error('Start with a local Go toolchain and verified, preloaded TURN dependencies.');
    const server = JSON.parse(first.value) as RTCIceServer;
    if (typeof server.urls !== 'string' || !/^turn:127\.0\.0\.1:[1-9]\d{0,4}\?transport=udp$/.test(server.urls)) throw Error('Local relay required');
    await run(async context => {
      await context.route('**/*', route => {
        const { origin } = new URL(route.request().url());
        return origin === 'http://127.0.0.1:5274' || origin === 'http://127.0.0.1:8789' ? route.continue() : route.abort();
      });
      await context.addInitScript(ice => {
        if (location.origin !== 'http://127.0.0.1:5274') return;
        const Peer = window.RTCPeerConnection;
        if (!Peer) throw Error('This browser does not support WebRTC.');
        window.RTCPeerConnection = class extends Peer {
          constructor(config?: RTCConfiguration) {
            super({ ...config, iceCandidatePoolSize: 0, iceServers: [ice], iceTransportPolicy: 'relay' });
            Reflect.set(window, '__testDecodedAudio', async () => {
              const stats = await this.getStats();
              return Array.from(stats.values()).some(
                row => row.type === 'inbound-rtp' && row.kind === 'audio' && row.packetsReceived > 0 && row.totalSamplesReceived > 0
              );
            });
          }
        };
      }, server);
    });
    timer = setTimeout(() => child.kill('SIGKILL'), 3_000);
    child.stdin.end();
    const last = await lines.next();
    if (last.done || (await done) !== 0) throw Error('Missing local relay evidence');
    const { allocations, packets } = JSON.parse(last.value);
    if (!(allocations >= 2 && packets > 0)) throw Error('Missing two-way relay allocations or forwarded traffic');
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await done;
  }
}
