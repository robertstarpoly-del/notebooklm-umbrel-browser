import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const artifactDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverPath = path.join(artifactDir, 'runtime', 'server.mjs');

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a port.');
  const port = address.port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

test('preview API reports no fake tabs and requires a session token', async (t) => {
  const port = await reservePort();
  const child = spawn(process.execPath, [serverPath], {
    cwd: artifactDir,
    env: { ...process.env, BROWSER_DISABLED: '1', PORT: String(port) },
    stdio: 'ignore',
  });

  t.after(async () => {
    if (child.exitCode !== null) return;
    child.kill('SIGTERM');
    await Promise.race([
      once(child, 'exit'),
      new Promise((resolve) => {
        const timeout = setTimeout(resolve, 6000);
        timeout.unref();
      }),
    ]);
  });

  let response;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited with ${child.exitCode}.`);
    try {
      response = await fetch(`http://127.0.0.1:${port}/_notebooklm/api/session`, {
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  assert.ok(response?.ok, 'server should expose the session endpoint');
  const session = await response.json();
  assert.equal(session.status, 'offline');
  assert.deepEqual(session.tabs, []);
  assert.match(session.csrfToken, /^[a-f0-9]{64}$/);

  const withoutToken = await fetch(`http://127.0.0.1:${port}/_notebooklm/api/tabs/example/activate`, {
    method: 'POST',
  });
  assert.equal(withoutToken.status, 403);

  const withToken = await fetch(`http://127.0.0.1:${port}/_notebooklm/api/tabs/example/activate`, {
    method: 'POST',
    headers: { 'X-Session-Token': session.csrfToken },
  });
  assert.equal(withToken.status, 503);
});
