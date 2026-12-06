import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {verifyRelease} from './release-integrity.mjs';

const releaseContract = JSON.parse(await readFile(
  new URL('../docs/release/RELEASE_MANIFEST.json', import.meta.url),
  'utf8',
));

export async function verifyPublicRelease(directory, {commit, tree, manifest, checksums}) {
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.match(tree, /^[a-f0-9]{40}$/);
  assert.match(manifest, /^[a-f0-9]{64}$/);
  assert.match(checksums, /^[a-f0-9]{64}$/);
  const verified = await verifyRelease(directory, commit);
  assert.ok(verified.manifest.source_tree === tree, 'Packaged Git tree differs from the release tag');
  assert.ok(verified.digest === manifest && verified.checksums === checksums,
    'Downloaded payload differs from the verified build');
  assert.deepEqual(
    [...verified.manifest.files.map(file => file.path), 'manifest.json', 'SHA256SUMS.txt'].sort(),
    releaseContract.assets,
  );
  return {tag: releaseContract.tag, ...verified};
}
