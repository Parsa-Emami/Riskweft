import { spawnSync } from 'node:child_process';
import { readFile, realpath, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
export const supportedNode = version => { const [major, minor] = version.replace(/^v/, '').split('.').map(Number); return major === 24 && minor >= 19; };
export function setup(args = [], run = spawnSync, version = process.version) {
  if (!supportedNode(version)) throw new Error('Use Node 24.19 or a newer Node 24 release.');
  if (args.some(arg => !['--check', '--skip-install'].includes(arg))) throw new Error('Supported setup options: --check, --skip-install');
  const steps = args.includes('--skip-install') ? [['run', 'build']] : [['ci', '--ignore-scripts', '--no-fund'], ['run', 'build']];
  if (!args.includes('--check')) for (const step of steps) {
    if (!process.env.npm_execpath) throw new Error('Run this command through npm run setup.');
    const result = run(process.execPath, [process.env.npm_execpath, ...step], { cwd: root, stdio: 'inherit' });
    if (result.error || result.status !== 0) throw new Error('Setup failed at npm ' + step.join(' '));
  }
  return { executed: !args.includes('--check'), steps, capability: 'browser-local-bootstrap', engineReady: false, workerHealth: 'browser handshake required' };
}
// Diagnose built entry files without claiming that a browser or native provider ran.
export async function inspectBuiltShell(directory) {
  const web = resolve(directory);
  const entry = join(web, 'index.html');
  try {
    if (await realpath(entry) !== entry || !(await stat(entry)).isFile()) throw Error('Invalid entry');
    const html = await readFile(entry, 'utf8');
    const paths = [...new Set([...html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g)].map(m => m[1]))];
    if (!paths.some(p => p.endsWith('.js')) || !paths.some(p => p.endsWith('.css'))) return { ready: false, code: 'SHELL_ENTRY_REFERENCES_MISSING', missing: [] };
    const missing = [];
    for (const path of paths) {
      if (!/^\/assets\/[-A-Za-z0-9_.]+-[-A-Za-z0-9_]{3,}\.(?:js|css)$/.test(path)) return { ready: false, code: 'SHELL_ASSET_PATH_INVALID', missing: [] };
      const target = join(web, path.slice(1));
      try { if (await realpath(target) !== target || !(await stat(target)).isFile() || (await stat(target)).size === 0) missing.push(path); }
      catch { missing.push(path); }
    }
    return { ready: missing.length === 0, code: missing.length ? 'SHELL_ASSET_UNAVAILABLE' : 'SHELL_ENTRY_ASSETS_PRESENT', missing };
  } catch { return { ready: false, code: 'SHELL_ENTRY_UNAVAILABLE', missing: [] }; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'doctor') {
      const shell = await inspectBuiltShell(join(root, 'dist/web'));
      const state = JSON.parse(await readFile(new URL('../plans/project-state.json', import.meta.url), 'utf8'));
      console.log(JSON.stringify({ nodeSupported: supportedNode(process.version), webAssetsBuilt: shell.ready, shell, readiness: state.readiness, coreReady: state.core_ready, engineReady: false, workerHealth: 'browser-not-observed', storageHealth: 'browser-not-observed', start: 'npm start', next: 'npm run plan -- next' }, null, 2));
      if (!shell.ready || !supportedNode(process.version)) process.exitCode = 1;
    } else console.log(JSON.stringify({ ...setup(process.argv.slice(3)), start: 'npm start', note: 'Full product usability requires the C30 workflow; complete OSS v1 requires C40.' }, null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
