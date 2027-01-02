// Load first in each isolated test and reader, before the service can read
// local settings, configure a shared nonce store or initialize key custody.
import { existsSync } from 'node:fs';

if (
  existsSync('.env') ||
  process.env.NODE_ENV !== 'test' ||
  process.env.STATE_STORE ||
  process.env.DATABASE_URL ||
  process.env.CONTENT_KEY_MASTER_SECRET ||
  process.env.CONTENT_KEY_MASTER_SECRETS
) {
  throw new Error('Run npm run test:artist-recovery in its isolated test environment.');
}

// Fastify injects requests in process. Any fetch, even one whose error was
// caught as a normal refusal, must fail the exercise.
let attempts = 0;
globalThis.fetch = async () => {
  attempts++;
  throw new Error('Unexpected external request in recovery exercise');
};
process.once('exit', () => {
  if (attempts) process.exitCode = 1;
});
