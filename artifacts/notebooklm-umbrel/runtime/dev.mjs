import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const artifactDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiPort = process.env.APP_API_PORT || '3101';
const commonEnv = { ...process.env };

const api = spawn(
  process.execPath,
  [path.join(artifactDir, 'runtime', 'server.mjs')],
  {
    cwd: artifactDir,
    env: {
      ...commonEnv,
      BROWSER_DISABLED: '1',
      PORT: apiPort,
    },
    stdio: 'inherit',
  },
);

const vite = spawn(
  'pnpm',
  ['exec', 'vite', '--config', 'vite.config.ts', '--host', '0.0.0.0'],
  {
    cwd: artifactDir,
    env: commonEnv,
    stdio: 'inherit',
  },
);

let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM');
  vite.kill('SIGTERM');
  process.exitCode = code;
}

for (const child of [api, vite]) {
  child.on('error', (error) => {
    process.stderr.write(`Could not start ${child === api ? 'API' : 'Vite'}: ${error.message}\n`);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      const exitCode = code ?? (signal ? 1 : 0);
      stop(exitCode);
    }
  });
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
