import { sha256 } from 'viem';

// The rehearsal always uses the same local fixture. Never resolve a
// user-controlled address or substitute an unverified response for it.
const bytes = 160539;
const expected = '0x51418753c9158e71feb0def424fbda21313529c1da2406876945a6dee03fdc51';

export async function readTestTone(signal: AbortSignal) {
  signal.throwIfAborted();
  const response = await fetch('/e2e/fixtures/continuity-tone.mp3', { redirect: 'error', signal });
  if (
    signal.aborted ||
    response.status !== 200 ||
    !response.headers.get('content-type')?.startsWith('audio/') ||
    !response.body ||
    Number(response.headers.get('content-length') ?? bytes) !== bytes
  ) {
    void response.body?.cancel().catch(() => {});
    throw Error('Download unavailable.');
  }
  const reader = response.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const data = new Uint8Array(bytes);
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (offset + value.byteLength > bytes) throw Error('Download unavailable.');
      data.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== bytes || sha256(data) !== expected) throw Error('Download unavailable.');
    return new Blob([data], { type: 'audio/mpeg' });
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}
