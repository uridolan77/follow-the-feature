import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { archiveInStore, readItems } from './store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/client.js', ['client.js', 'text/javascript']],
  ['/requests.js', ['requests.js', 'text/javascript']],
]);

export function makeServer(dataFile) {
  async function listItems() {
    return [200, await readItems(dataFile)];
  }
  async function archiveRequest(match) {
    const item = await archiveInStore(dataFile, match[1]);
    return item ? [200, item] : [404, { error: 'Unknown item' }];
  }
  const routes = [
    ['GET', /^\/api\/items$/, listItems],
    ['POST', /^\/api\/items\/([\w-]+)\/archive$/, archiveRequest],
  ];
  return http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      for (const [method, pattern, handler] of routes) {
        const match = pattern.exec(pathname);
        if (req.method !== method || !match) continue;
        const [code, result] = await handler(match);
        res.writeHead(code, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify(result));
        return;
      }
      if (req.method === 'GET' && assets.has(pathname)) {
        const [file, type] = assets.get(pathname);
        const bytes = await readFile(path.join(here, file));
        res.writeHead(200, { 'Content-Type': type });
        res.end(bytes);
        return;
      }
      res.writeHead(404).end();
    } catch {
      res.writeHead(500).end();
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const server = makeServer(
    process.env.POCKET_LIST_FILE ??
      path.join(os.tmpdir(), 'pocket-list-demo.json'),
  );
  server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () =>
    console.log('Pocket List at http://127.0.0.1:' + server.address().port),
  );
}
