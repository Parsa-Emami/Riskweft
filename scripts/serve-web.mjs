import http from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, relative, extname, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createDiagnosticLog } from '../apps/web/src/lib/diagnostics.mjs';
import { validateRuntimeConfig } from '../apps/web/src/lib/runtime-config.mjs';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// Trust the connected socket and literal local Host, not client-supplied proxy/identity headers.
const loopback=address=>address==='127.0.0.1'||address==='::1'||address==='::ffff:127.0.0.1';
const authority=/^(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/i;
function localRequest(req,listener){
 const match=authority.exec(req.headers.host??'');
 if(!listener||typeof listener==='string'||!loopback(listener.address)||!loopback(req.socket.localAddress)||!loopback(req.socket.remoteAddress))return 'invalid_listener';
 const hosts=req.rawHeaders.filter((_,i)=>i%2===0&&req.rawHeaders[i].toLowerCase()==='host');
 if(hosts.length!==1||!match||(match[1]&&(Number(match[1])<1||Number(match[1])>65535||Number(match[1])!==listener.port)))return 'invalid_host';
 // Browsers attach Fetch Metadata to cross-origin requests. An explicit Origin
 // must be the literal loopback origin; forwarded claims cannot grant access.
 const origin=req.headers.origin;
 if(origin!==undefined&&origin!=='http://'+req.headers.host.toLowerCase())return 'invalid_origin';
 const site=req.headers['sec-fetch-site'];
 if(site!==undefined&&!['none','same-origin','same-site','cross-site'].includes(site))return 'invalid_origin';
 if(site==='same-site'||site==='cross-site'){
  const topLevel=req.method==='GET'&&req.headers['sec-fetch-mode']==='navigate'&&req.headers['sec-fetch-dest']==='document';
  if(!topLevel)return 'cross_origin_request';
 }
 return null;
}
const csp = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
export function createWebServer({ root, config, projectId }) {
  const valid = validateRuntimeConfig(config, projectId);
  const publicRoot = resolve(root);
  const diagnostics = createDiagnosticLog();
  const shellReady = async () => { try { const path=resolve(publicRoot,'index.html');return await realpath(path)===path&&(await stat(path)).isFile(); } catch { return false; } };
  const within = path => { const diff = relative(publicRoot, path); return diff !== '..' && !diff.startsWith('../') && !isAbsolute(diff); };
  const server = http.createServer({ requestTimeout: 15000, headersTimeout: 10000, keepAliveTimeout: 5000, maxHeaderSize: 16384 }, async (req, res) => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Vary', 'Origin, Sec-Fetch-Site, Sec-Fetch-Mode, Sec-Fetch-Dest');
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      diagnostics.record(status>=500?'HTTP_UNAVAILABLE':status>=400?'HTTP_REJECTED':'HTTP_OK');
      res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    const denied=localRequest(req,server.address());
    if(denied){send(403,JSON.stringify({error:denied}));return;}
    if (!['GET', 'HEAD'].includes(req.method ?? '')) { res.setHeader('Allow', 'GET, HEAD'); send(405, '{"error":"method_not_allowed"}'); return; }
    let path,query;
    try {
      const raw=req.url??'/';const cut=raw.indexOf('?');query=cut!==-1;
      const rawPath=query?raw.slice(0,cut):raw;
      // The static route vocabulary is ASCII, so encoded paths have no legitimate use.
      // Reject alternate request-target spellings before any filesystem access.
      if(!rawPath.startsWith('/')||rawPath.includes('//')||/[%\\\x00-\x20\x7f#]/.test(rawPath)||rawPath.split('/').some(part=>part.startsWith('.')))throw Error('invalid path');
      path=rawPath;
    } catch { send(400, '{"error":"invalid_path"}'); return; }
    if (path === '/healthz') { send(200, '{"status":"ok","scope":"web-shell"}'); return; }
    if (path === '/readyz') {
      if (await shellReady()) send(200, '{"status":"ready","scope":"web-shell","engineReady":false}');
      else send(503, '{"status":"not_ready","scope":"web-shell"}');
      return;
    }
    if (path === '/diagnosticsz') { const ready=await shellReady(); send(ready?200:503,JSON.stringify({schema_version:1,scope:'web-shell',web:ready?'WEB_READY':'WEB_UNAVAILABLE',engine:'browser-not-observed',storage:'browser-not-observed',server_engine_enabled:false,private_identity_enabled:false,core_ready:false,events:diagnostics.snapshot()}));return; }
    if (path === '/api' || path.startsWith('/api/')) { send(503, '{"error":"server_engine_not_enabled"}'); return; }
    if (path === '/runtime-config.json') { send(200, JSON.stringify(valid)); return; }
    // Vite's base64url content hashes may contain hyphens (including near the end).
  // Keep the existing static extension, directory, path and realpath restrictions.
  const asset = /^\/assets\/[-A-Za-z0-9_.]+-[-A-Za-z0-9_]{3,}\.(?:js|css)$/.test(path);
    if (!(asset || ['/', '/index.html', '/icon.svg', '/manifest.webmanifest', '/robots.txt', '/sw.js', '/icon-192.png', '/icon-512.png'].includes(path))) { send(404, '{"error":"not_found"}'); return; }
    try {
      const requested = resolve(publicRoot, '.' + (path === '/' ? '/index.html' : path));
      const filename = await realpath(requested);
      if (filename !== requested || !within(filename) || !(await stat(filename)).isFile()) { send(404, '{"error":"not_found"}'); return; }
      const bytes = await readFile(filename);
      diagnostics.record('HTTP_OK');
      const cacheable=asset&&!query&&!['authorization','cookie','range','proxy-authorization'].some(name=>Object.hasOwn(req.headers,name));
      res.writeHead(200, { 'Content-Type': types[extname(filename)] ?? 'application/octet-stream', 'Content-Length': bytes.length, 'Cache-Control': cacheable ? 'public, max-age=31536000, immutable' : 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch { send(404, '{"error":"not_found"}'); }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
  const args = process.argv.slice(2);
  const options = { host: '127.0.0.1', port: '4173', root: 'dist/web', config: 'ops/web/runtime-config.json' };
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !Object.hasOwn(options, key) || !args[i + 1]) throw new Error('Usage: node scripts/serve-web.mjs [--host 127.0.0.1] [--port 4173] [--root dist/web] [--config path]');
    options[key] = args[i + 1];
  }
  if (!['127.0.0.1', '::1'].includes(options.host)) throw new Error('Bind to loopback and use the documented TLS proxy.');
  if (!/^\d+$/.test(options.port) || +options.port < 1 || +options.port > 65535) throw new Error('Invalid port.');
  const product = JSON.parse(await readFile(new URL('../ops/web/brand.json', import.meta.url), 'utf8'));
  const config = JSON.parse(await readFile(resolve(options.config), 'utf8'));
  const entry=resolve(options.root,'index.html');
  if(await realpath(entry)!==entry||!(await stat(entry)).isFile())throw Error('Invalid web root');
  const server = createWebServer({ root: options.root, config, projectId: product.slug });
  server.maxRequestsPerSocket = 1000;
  server.on('error', error => { console.error(error?.code === 'EADDRINUSE' ? 'WEB_UNAVAILABLE: EADDRINUSE' : 'WEB_UNAVAILABLE: Listener could not start.'); process.exitCode = 1; });
  server.listen(+options.port, options.host, () => console.log(JSON.stringify({ service: product.slug + '-web', host: options.host, port: +options.port, engineReady: false, engineRuntime: 'browser-local' })));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => { server.closeAllConnections(); process.exit(1); }, 10000).unref();
  });
  }catch(error){console.error('WEB_UNAVAILABLE: Invalid or missing launch prerequisite.');process.exitCode=1;}
}
