const fs = require('fs');
const path = require('path');
const net = require('net');
const { Client } = (() => {
  try { return require('../server/node_modules/ssh2'); }
  catch (_) { return require('ssh2'); }
})();

const root = path.resolve(__dirname, '..');
const localPort = Number(process.argv[2] || 5433);
if (!Number.isSafeInteger(localPort)) throw new Error('Invalid local port');

const config = {};
// Production SSH metadata is authoritative; root .env is legacy fallback.
for (const file of [
  path.join(root, 'ops', 'deploy.env'),
  path.join(root, '.env'),
  '/var/tmp/.speednet_deploy.env',
  '/var/tmp/.speednet_env'
]) {
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Z_]+)=(.*)$/);
    if (match && config[match[1]] === undefined) config[match[1]] = match[2].trim();
  }
}

const serverValue = config.SSH_SERVER || config.SSH_HOST || process.env.SSH_HOST || '';
const at = serverValue.indexOf('@');
const username = at > 0 ? serverValue.slice(0, at) : (config.SSH_USER || 'officemgt');
const host = at > 0 ? serverValue.slice(at + 1) : serverValue;
const password = config.SSH_PASSWORD || process.env.SSH_PASSWORD;
const fingerprint = (config.SSH_HOSTKEY || process.env.SSH_HOSTKEY || '').match(/SHA256:([A-Za-z0-9+/=]+)/)?.[1];
if (!host || !username || !password || !fingerprint) throw new Error('SSH configuration is incomplete');
const expectedHash = Buffer.from(fingerprint, 'base64').toString('hex');
const ports = [...new Set([Number(config.SSH_PORT || 22), Number(config.SSH_FALLBACK_PORT || 80)])];

let ssh = null;
let listener = null;
let activeClient = null;
let reconnectTimer = null;
let shuttingDown = false;

const shutdown = () => {
  shuttingDown = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (listener) listener.close();
  if (ssh) ssh.end();
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

function scheduleReconnect(index, delayMs) {
  if (shuttingDown || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect(index);
  }, delayMs);
}

function connect(index) {
  if (shuttingDown) return;
  if (index >= ports.length) {
    scheduleReconnect(0, 10000);
    return;
  }
  const port = ports[index];
  const client = new Client();
  ssh = client;
  let handled = false;

  client.once('ready', () => {
    activeClient = client;
    console.log(`[OK] SSH2 database tunnel on 127.0.0.1:${localPort} via SSH port ${port}`);
  });

  client.once('error', (error) => {
    if (activeClient === client) activeClient = null;
    console.error(`[WARN] SSH port ${port} failed: ${error.message}`);
    if (!handled) {
      handled = true;
      scheduleReconnect(index + 1, 5000);
    }
  });

  client.once('close', () => {
    if (activeClient === client) activeClient = null;
    if (!handled) {
      handled = true;
      scheduleReconnect(0, 5000);
    }
  });

  client.connect({
    host,
    port,
    username,
    password,
    hostHash: 'sha256',
    hostVerifier: (hash) => hash === expectedHash,
    keepaliveInterval: 30000,
    keepaliveCountMax: 3,
    readyTimeout: 15000,
  });
}

// Acquire local port lock first so duplicate processes exit immediately without opening SSH connections.
listener = net.createServer((socket) => {
  if (!activeClient) return socket.destroy();
  activeClient.forwardOut(socket.remoteAddress || '127.0.0.1', socket.remotePort || 0, '127.0.0.1', 5432, (error, stream) => {
    if (error) return socket.destroy();
    socket.pipe(stream).pipe(socket);
    stream.once('error', () => socket.destroy());
    socket.once('error', () => stream.destroy());
  });
});

listener.once('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    process.exit(0);
  }
  console.error(error.message);
  process.exit(1);
});

listener.listen(localPort, '127.0.0.1', () => {
  connect(0);
});
