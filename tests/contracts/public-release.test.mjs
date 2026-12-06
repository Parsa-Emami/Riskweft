import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inventory, json, sha, writeChecksums} from '../../scripts/release-integrity.mjs';
import {verifyPublicRelease} from '../../scripts/verify-public-release.mjs';

test('C40 binds the complete release to the tag, tree and gate outputs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'riskweft-public-release-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const contract = JSON.parse(await readFile('docs/release/RELEASE_MANIFEST.json', 'utf8'));
  const fixture = JSON.parse(await readFile('tests/fixtures/riskweft/C40/negative.json', 'utf8'));
  for (const asset of contract.assets.filter(name => !['manifest.json', 'SHA256SUMS.txt'].includes(name))) {
    await writeFile(join(root, asset), asset);
  }
  const commit = 'a'.repeat(40);
  const tree = 'b'.repeat(40);
  const manifest = json({schema_version: 1, source_commit: commit, source_tree: tree, files: await inventory(root)});
  await writeFile(join(root, 'manifest.json'), manifest);
  await writeChecksums(root);
  const expected = {commit, tree, manifest: sha(manifest), checksums: sha(await readFile(join(root, 'SHA256SUMS.txt')))};
  assert.equal((await verifyPublicRelease(root, expected)).tag, 'v1.0.0');
  await assert.rejects(verifyPublicRelease(root, {...expected, commit: tree}), {message: fixture.cases.wrong_commit});
  await assert.rejects(verifyPublicRelease(root, {...expected, tree: commit}), {message: fixture.cases.wrong_tree});
  await assert.rejects(verifyPublicRelease(root, {...expected, manifest: '0'.repeat(64)}), {message: fixture.cases.wrong_gate_digest});
  await writeFile(join(root, 'riskweft-runtime.tar.gz'), 'changed');
  await assert.rejects(verifyPublicRelease(root, expected), {message: fixture.cases.changed_payload});
});
