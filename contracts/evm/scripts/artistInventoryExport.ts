import { randomUUID } from 'node:crypto';
import { lstat, open, rename, rm } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { inspectArtistPage } from './artistInventory';

// A single trusted operator serializes exports. The API reads this directory
// without write access. Write one display-only view per runtime, including
// failures, so an unavailable result replaces an earlier positive reading.
export async function exportArtistPage(directory: string, report: Awaited<ReturnType<typeof inspectArtistPage>>) {
  const stat = await lstat(directory);
  if (!isAbsolute(directory) || !stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw new Error('Use an owned private output directory');
  const { chainId, anchor, observedAt, directory: registry, factory } = report;
  if (observedAt > Date.now() + 60000 || observedAt <= Date.now() - 3600000) throw new Error('Finalized page is too old for Studio');
  for (const row of report.rows) {
    if (!/^0x[0-9a-f]{40}$/i.test(row.runtime)) throw new Error('Invalid runtime');
    const destination = join(directory, `runtime-${row.runtime.toLowerCase()}.json`);
    const temporary = join(directory, `.${randomUUID()}.pending`);
    const file = await open(temporary, 'wx', 0o600);
    try {
      try {
        await file.writeFile(
          JSON.stringify({
            version: 1,
            chainId,
            anchor,
            observedAt,
            directory: registry,
            factory,
            artist: row.artist,
            runtime: row.runtime,
            state: row.state,
            admin: row.admin,
            offeredAdmin: row.offeredAdmin,
            metadata: row.metadata,
            contributions: row.contributions
          })
        );
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, destination);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  const folder = await open(directory, 'r');
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}
