// An explicit local operator command. Never follow endpoints from a catalog.
import assert from 'node:assert/strict';
import { open } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { canonicalCheckpointDirectory, checkpointMetadata } from '../services/bulletinCheckpointFiles.js';
import { buildBulletinCatalogPlan } from '../services/bulletinCatalogPlan.js';
import { buildBulletinProductPlan } from '../services/bulletinProductPlan.js';
import { createBulletinHttpBlockReader } from '../services/bulletinHttpReader.js';

const [mode, template, source, ...args] = process.argv.slice(2);
const controller = new AbortController();
const stop = () => controller.abort();
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
try {
  const output = args.pop();
  assert.ok(template && source && output);
  assert.ok((mode === 'catalog' && args.length === 1) || (mode === 'product' && args.length === 2));
  for (const file of [template, source, output, ...(mode === 'product' ? args : [])]) {
    assert.ok(isAbsolute(file) && resolve(file) === file);
    await canonicalCheckpointDirectory(dirname(file));
  }
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]);
  const json = async (path: string): Promise<unknown> => JSON.parse((await checkpointMetadata(path, 2 * 1024 * 1024, signal)).toString('utf8'));
  const base = await json(template);
  const data = await json(source);
  const plan =
    mode === 'catalog'
      ? await buildBulletinCatalogPlan(base, data, createBulletinHttpBlockReader(args[0]), signal)
      : buildBulletinProductPlan(base, data, await checkpointMetadata(args[0], 1024 * 1024, signal), await checkpointMetadata(args[1], 512 * 1024, signal));
  const bytes = Buffer.from(JSON.stringify(plan));
  assert.ok(bytes.length <= 2 * 1024 * 1024);
  // Never replace a reviewed plan, even if a path aliases an input.
  const file = await open(output, 'wx', 0o600);
  try {
    await file.writeFile(bytes, { signal });
    await file.sync();
  } finally {
    await file.close();
  }
  console.log(
    JSON.stringify({
      sources: plan.sources.length,
      uniqueBlocks: new Set(plan.sources.flatMap(s => s.blocks.map(b => b.cid))).size,
      retentionChecked: false,
      writesOnChain: 0
    })
  );
} catch {
  console.error('BULLETIN_PLAN_INCOMPLETE: check private inputs, source completeness, Bulletin indexes and unused output path.');
  process.exitCode = 1;
} finally {
  process.removeListener('SIGINT', stop);
  process.removeListener('SIGTERM', stop);
}
