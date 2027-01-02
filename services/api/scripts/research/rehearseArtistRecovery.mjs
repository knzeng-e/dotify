// The service loads .env from cwd during module initialization. Start both
// test processes outside the service tree, before importing application code.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = mkdtempSync(join(tmpdir(), 'dotify-recovery-tests-'));
try {
  const cases = ['../../src/services/portability/handoff.test.ts', './recordingOperatorRecovery.test.mjs'];
  const run = spawnSync(
    process.execPath,
    ['--import', import.meta.resolve('tsx'), '--test', '--test-concurrency=1', ...cases.map(file => fileURLToPath(new URL(file, import.meta.url)))],
    {
      cwd: workspace,
      env: { NODE_ENV: 'test', PATH: process.env.PATH, DOTIFY_TEST_FFMPEG: process.env.DOTIFY_TEST_FFMPEG },
      stdio: 'inherit'
    }
  );
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
