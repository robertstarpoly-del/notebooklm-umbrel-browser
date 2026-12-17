import { randomBytes, timingSafeEqual } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import express from 'express';
import httpProxy from 'http-proxy';

const runtimeDir = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
const artifactDir = path.resolve(runtimeDir, '..');
const distDir = path.join(artifactDir, 'dist', 'public');
const browserDisabled = process.env.BROWSER_DISABLED === '1';
const port = Number(process.env.PORT || '3000');
const cdpBase = 'http://127.0.0.1:9222';
const vncProxyTarget = 'ws://127.0.0.1:6080';
const csrfToken = randomBytes(32).toString('hex');
const children = [];
let primaryTabId = null;
let activeTabId = null;
let browserError = browserDisabled ? 'The remote browser runs in the Umbrel container.' : '';
let startupStage = browserDisabled ? 'The remote browser runs in the Umbrel container.' : 'Starting display server...';
let vncReady = false;
let chromiumStartedAt = 0;
let stopping = false;

const app = express();
const server = http.createServer(app);
const websocketProxy = httpProxy.createProxyServer({
  target: vncProxyTarget,
  ws: true,
  changeOrigin: true,
});

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

function tokenMatches(candidate) {
  if (typeof candidate !== 'string') return false;
  const provided = Buffer.from(candidate);
  const expected = Buffer.from(csrfToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function requireSessionToken(req, res, next) {
  if (!tokenMatches(req.get('x-session-token'))) {
    return res.status(403).json({ error: 'The remote session token is missing or expired.' });
  }
  next();
}

function validTargetId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

async function getTargets() {
  const response = await fetch(`${cdpBase}/json/list`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Chromium returned ${response.status}`);
  const targets = await response.json();
  if (!Array.isArray(targets)) throw new Error('Chromium returned an invalid tab list');
  return targets.filter((target) => target.type === 'page' && validTargetId(target.id));
}

function ensurePrimaryTab(targets) {
  if (primaryTabId && targets.some((target) => target.id === primaryTabId)) return;
  const notebookTab = targets.find((target) => {
    try {
      return new URL(target.url).hostname === 'notebooklm.google.com';
    } catch {
      return false;
    }
  });
  primaryTabId = notebookTab?.id ?? targets[0]?.id ?? null;
  if (!activeTabId || !targets.some((target) => target.id === activeTabId)) {
    activeTabId = primaryTabId;
  }
}

function toRemoteTab(target) {
  return {
    id: target.id,
    title: target.title || target.url || 'Untitled tab',
    url: target.url || '',
    active: target.id === activeTabId,
    primary: target.id === primaryTabId,
  };
}

async function sessionPayload() {
  if (browserError) {
    return {
      status: 'offline',
      tabs: [],
      message: browserError,
      csrfToken,
    };
  }
  try {
    const targets = await getTargets();
    ensurePrimaryTab(targets);
    try {
      const { stdout } = await execFileAsync('xdotool', [
        'getwindowfocus',
        'getwindowname',
      ], {
        timeout: 1000,
        env: { ...process.env, DISPLAY: ':99' },
      });
      const focusedTarget = targets.find((target) => target.title === stdout.trim());
      if (focusedTarget) activeTabId = focusedTarget.id;
    } catch {
      // Keep the last tab selected through the app controls if the active title is unavailable.
    }
    const vncFallbackReady = vncReady && chromiumStartedAt > 0 && Date.now() - chromiumStartedAt > 8000;
    return {
      status: targets.length || vncFallbackReady ? 'connected' : 'starting',
      tabs: targets.map(toRemoteTab),
      message: targets.length ? undefined : startupStage,
      csrfToken,
    };
  } catch (error) {
    const vncFallbackReady = vncReady && chromiumStartedAt > 0 && Date.now() - chromiumStartedAt > 8000;
    if (vncFallbackReady) {
      return {
        status: 'connected',
        tabs: [],
        csrfToken,
      };
    }
    const detail = error instanceof Error ? error.message : 'Waiting for Chromium to start.';
    return {
      status: 'starting',
      tabs: [],
      message: vncReady ? `Waiting for Chromium (${detail}).` : startupStage,
      csrfToken,
    };
  }
}

app.get('/_notebooklm/api/health', (_req, res) => {
  if (browserError) {
    return res.status(503).json({ status: 'error', browser: 'offline' });
  }
  res.json({ status: 'ok', browser: vncReady ? 'running' : 'starting' });
});

app.get('/_notebooklm/api/session', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await sessionPayload());
});

app.post('/_notebooklm/api/tabs/:id/activate', requireSessionToken, async (req, res) => {
  const { id } = req.params;
  if (!validTargetId(id)) return res.status(400).json({ error: 'Invalid tab identifier.' });

  try {
    const targets = await getTargets();
    if (!targets.some((target) => target.id === id)) {
      return res.status(404).json({ error: 'That browser tab is no longer open.' });
    }
    const response = await fetch(`${cdpBase}/json/activate/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return res.status(502).json({ error: 'Chromium could not switch tabs.' });
    activeTabId = id;
    res.json(await sessionPayload());
  } catch {
    res.status(503).json({ error: 'Chromium is not available.' });
  }
});

app.delete('/_notebooklm/api/tabs/:id', requireSessionToken, async (req, res) => {
  const { id } = req.params;
  if (!validTargetId(id)) return res.status(400).json({ error: 'Invalid tab identifier.' });

  try {
    const targets = await getTargets();
    const target = targets.find((item) => item.id === id);
    if (!target) return res.status(404).json({ error: 'That browser tab is no longer open.' });
    ensurePrimaryTab(targets);
    if (id === primaryTabId) {
      return res.status(409).json({ error: 'The NotebookLM tab cannot be closed.' });
    }

    const response = await fetch(`${cdpBase}/json/close/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return res.status(502).json({ error: 'Chromium could not close that tab.' });
    if (activeTabId === id) activeTabId = primaryTabId;
    res.json(await sessionPayload());
  } catch {
    res.status(503).json({ error: 'Chromium is not available.' });
  }
});

app.use(express.static(distDir, {
  index: false,
  fallthrough: true,
  setHeaders(res) {
    res.setHeader('Cache-Control', 'no-cache');
  },
}));

app.use((req, res) => {
  if (req.method !== 'GET' || req.path.startsWith('/_notebooklm/api/')) {
    return res.status(404).json({ error: 'Not found.' });
  }
  res.sendFile(path.join(distDir, 'index.html'), (error) => {
    if (error) res.status(404).send('The browser viewer has not been built.');
  });
});

websocketProxy.on('error', (_error, _req, socket) => {
  if (socket && !socket.destroyed) socket.destroy();
});

server.on('upgrade', (req, socket, head) => {
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', 'http://localhost');
  } catch {
    socket.destroy();
    return;
  }

  const pathname = parsedUrl.pathname;
  const sessionToken = parsedUrl.searchParams.get('token');

  if (
    pathname !== '/_notebooklm/websockify' ||
    browserDisabled ||
    browserError ||
    !tokenMatches(sessionToken)
  ) {
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  req.url = '/_notebooklm/websockify';
  websocketProxy.ws(req, socket, head, { target: vncProxyTarget });
});

function spawnChild(name, command, args, options = {}) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env: process.env,
    ...options,
  });
  children.push(child);
  child.on('error', (error) => {
    if (!stopping) browserError = `${name} could not start: ${error.message}`;
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      browserError = `${name} stopped unexpectedly (${signal || code}).`;
    }
  });
  return child;
}

async function waitForSocket(filePath, timeoutMs = 10000) {
  const endAt = Date.now() + timeoutMs;
  while (Date.now() < endAt) {
    if (children.some((child) => child.exitCode !== null)) {
      throw new Error('The display server exited during startup.');
    }
    try {
      await fs.access(filePath);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error('The display server did not become ready.');
}

function waitForTcp(host, targetPort, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const attempt = () => {
      const socket = net.createConnection({ host, port: targetPort });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started >= timeoutMs) {
          reject(new Error(`Service did not listen on ${host}:${targetPort}.`));
        } else {
          setTimeout(attempt, 150);
        }
      });
    };
    attempt();
  });
}

function getResolution() {
  const value = process.env.BROWSER_RESOLUTION || '1440x900';
  const match = /^([0-9]{3,4})x([0-9]{3,4})$/.exec(value);
  if (!match) return { width: 1440, height: 900 };
  return { width: Number(match[1]), height: Number(match[2]) };
}

async function startBrowserRuntime() {
  const dataDir = process.env.BROWSER_DATA_DIR || '/data';
  const profileDir = path.join(dataDir, 'chromium');
  await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });

  const { width, height } = getResolution();
  const display = ':99';

  startupStage = 'Starting display server...';
  spawnChild('Xvfb', 'Xvfb', [
    display,
    '-screen', '0', `${width}x${height}x24`,
    '-nolisten', 'tcp',
    '-ac',
  ], {
    env: { ...process.env, DISPLAY: display },
  });
  await waitForSocket('/tmp/.X11-unix/X99');

  startupStage = 'Starting VNC server...';
  spawnChild('x11vnc', 'x11vnc', [
    '-display', display,
    '-forever',
    '-shared',
    '-nopw',
    '-localhost',
    '-rfbport', '5900',
    '-noxdamage',
    '-quiet',
  ], {
    env: { ...process.env, DISPLAY: display },
  });
  await waitForTcp('127.0.0.1', 5900);

  startupStage = 'Starting WebSocket proxy...';
  spawnChild('websockify', 'websockify', [
    '127.0.0.1:6080',
    '127.0.0.1:5900',
  ]);
  await waitForTcp('127.0.0.1', 6080);
  vncReady = true;

  let notebookUrl;
  try {
    notebookUrl = new URL(process.env.NOTEBOOKLM_URL || 'https://notebooklm.google.com/');
  } catch {
    throw new Error('NOTEBOOKLM_URL must be a valid NotebookLM URL.');
  }
  if (
    notebookUrl.protocol !== 'https:' ||
    notebookUrl.hostname !== 'notebooklm.google.com'
  ) {
    throw new Error('The browser must start on https://notebooklm.google.com/.');
  }

  startupStage = 'Starting Chromium...';
  chromiumStartedAt = Date.now();
  spawnChild('Chromium', process.env.CHROMIUM_BIN || 'chromium', [
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=9222',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    `--window-size=${width},${height}`,
    `--app=${notebookUrl.toString()}`,
  ], {
    env: {
      ...process.env,
      DISPLAY: display,
      HOME: dataDir,
    },
  });
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const child of [...children].reverse()) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(port, '0.0.0.0', () => {
  if (!browserDisabled) {
    startBrowserRuntime().catch((error) => {
      browserError = error instanceof Error ? error.message : 'The browser could not start.';
      process.stderr.write(`Remote browser startup failed: ${browserError}\n`);
    });
  }
});
