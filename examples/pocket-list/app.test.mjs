import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { makeServer } from './server.mjs';

test('archived items remain archived when read again', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'pocket-list-'));
  const server = makeServer(path.join(tmp, 'items.json'));
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const archived = await fetch(new URL('/api/items/1/archive', origin), {
      method: 'POST',
    });
    assert.equal(archived.status, 200);
    const list = await fetch(new URL('/api/items', origin));
    assert.equal((await list.json())[0].archived, true);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(tmp, { recursive: true, force: true });
  }
});
