// Verify the vendored guides offline. Never execute commands in a guide.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const directory = new URL('.agents/skills/', root);
const text = path => readFileSync(new URL(path, root), 'utf8');
const read = path => JSON.parse(text(path));
const lock = read('.agents/skills/parity.lock.json');
const guide = text('docs/context/product-agent-workflow.md');
const sdk = '@parity/product-sdk';
assert.equal(lock.repository, 'paritytech/product-sdk');
assert.match(lock.revision, /^[a-f0-9]{40}$/);
assert.ok(guide.includes(`https://github.com/${lock.repository}/tree/${lock.revision}/product-sdk/skills`));
assert.equal(read('web/package.json').dependencies[sdk], lock.sdk, 'Review Product guidance on SDK updates');
assert.equal(read('web/package-lock.json').packages['node_modules/' + sdk].version, lock.sdk);

const expected = new Set(['parity.lock.json']);
const names = new Set();
const examples = `https://github.com/${lock.repository}/blob/${lock.revision}/product-sdk/examples/`;
const localNote = '<!-- Dotify changed the example links below to point at the pinned upstream commit. -->\n';
assert.ok(lock.sha256.LICENSE);
for (const [source, digest] of Object.entries(lock.sha256)) {
  let local = 'PARITY-LICENSE';
  if (source !== 'LICENSE') {
    const match = /^product-sdk\/skills\/(product-sdk-[a-z-]+|migrating-to-product-sdk)\/(SKILL\.md|references\/[a-z0-9-]+\.md)$/.exec(source);
    assert.ok(match, source);
    const [, name, file] = match;
    names.add(name);
    local = name + '/' + (file === 'SKILL.md' ? 'parity.md' : file);
  }
  const contents = readFileSync(new URL(local, directory), 'utf8');
  // Recover the exact upstream file before comparing its digest. Only two
  // guides refer to demos that live outside Parity's skills directory.
  const linked = /^(product-sdk-contracts|product-sdk-transactions)\/parity\.md$/.test(local);
  if (linked) assert.ok(contents.includes(localNote) && contents.includes(examples), local);
  const sourceText = linked ? contents.replace(localNote, '').replaceAll(examples, '../../examples/') : contents;
  assert.equal(createHash('sha256').update(sourceText).digest('hex'), digest, local);
  expected.add(local);
}
assert.ok(names.size);
for (const name of names) {
  const skill = name + '/SKILL.md';
  expected.add(skill);
  assert.ok(expected.has(name + '/parity.md'));
  const entry = text('.agents/skills/' + skill);
  assert.equal(entry.split('\n')[1], 'name: ' + name);
  assert.match(entry, /\ndescription: [^\n]{1,1024}\n---\n/);
  assert.ok(entry.includes('(parity.md)') && guide.includes('(../../.agents/skills/' + skill + ')'), skill);
}
// Do not let an unreviewed script, symlink or additional guide slip into the bundle.
function inspect(dir, prefix = '') {
  for (const name of readdirSync(dir)) {
    if (!prefix && !names.has(name) && !expected.has(name)) continue;
    const path = prefix + name;
    const url = new URL(path, directory);
    const stat = lstatSync(url);
    if (stat.isDirectory()) inspect(url, path + '/');
    else assert.ok(stat.isFile() && expected.delete(path), path);
  }
}
inspect(directory);
assert.deepEqual([...expected], []);
console.log(`${names.size} Product skills verified for SDK ${lock.sdk} at ${lock.revision}.`);
