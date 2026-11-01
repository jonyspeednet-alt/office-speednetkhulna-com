const fs = require('fs');
const path = require('path');
const net = require('net');
const { Client } = require('../server/node_modules/ssh2');

const root = path.resolve(__dirname, '..');
const localPort = Number(process.argv[2] || 5433);
if (!Number.isSafeInteger(localPort)) throw new Error('Invalid local port');

const config = {};
// Production SSH metadata is authoritative; root .env is legacy fallback.
for (const file of [path.join(root, 'ops', 'deploy.env'), path.join(root, '.env')]) {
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

let ssh;
let listener;
let ready = false;
const shutdown = () => {
  if (listener) listener.close();
  if (ssh) ssh.end();
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

function startListener(client, port) {
  ready = true;
  listener = net.createServer((socket) => {
    client.forwardOut(socket.remoteAddress || '127.0.0.1', socket.remotePort || 0, '127.0.0.1', 5432, (error, stream) => {
      if (error) return socket.destroy(error);
      socket.pipe(stream).pipe(socket);
      stream.once('error', () => socket.destroy());
    });
  });
  listener.once('error', (error) => { console.error(error.message); process.exit(1); });
  listener.listen(localPort, '127.0.0.1', () => console.log(`[OK] SSH2 database tunnel on 127.0.0.1:${localPort} via SSH port ${port}`));
}

function connect(index) {
  if (index >= ports.length) {
    console.error('All configured SSH ports failed');
    process.exit(1);
  }
  const port = ports[index];
  ssh = new Client();
  ssh.once('ready', () => startListener(ssh, port));
  ssh.once('error', (error) => {
    if (ready) { console.error(error.message); process.exit(1); }
    console.error(`[WARN] SSH port ${port} failed: ${error.message}`);
    connect(index + 1);
  });
  ssh.once('close', () => { if (ready) process.exit(1); });
  ssh.connect({
    host,
    port,
    username,
    password,
    hostHash: 'sha256',
    hostVerifier: (hash) => hash === expectedHash,
    keepaliveInterval: 30000,
    keepaliveCountMax: 3,
    readyTimeout: 12000,
  });
}

connect(0);
