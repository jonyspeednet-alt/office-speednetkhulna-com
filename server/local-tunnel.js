require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { Client } = require('ssh2');
const net = require('net');

if (!process.env.SSH_HOST) throw new Error('SSH_HOST environment variable is required');

const LOCAL_PORT = 5435;
const REMOTE_HOST = '127.0.0.1';
const REMOTE_PORT = 5432;

const SSH_CONFIG = {
  host: process.env.SSH_HOST,
  port: Number(process.env.SSH_PORT || ${SSH_PORT}),
  username: process.env.SSH_USER || 'speeuvmq',
  password: process.env.SSH_PASSWORD,
  readyTimeout: 10000,
};

const ssh = new Client();

const server = net.createServer((localSocket) => {
  ssh.forwardOut('127.0.0.1', 0, REMOTE_HOST, REMOTE_PORT, (err, remoteStream) => {
    if (err) {
      console.error('[Tunnel] forwardOut error:', err.message);
      localSocket.end();
      return;
    }
    localSocket.pipe(remoteStream).pipe(localSocket);
  });
});

ssh.on('ready', () => {
  console.log(`[Tunnel] SSH connected, starting local proxy on ${LOCAL_PORT}...`);
  server.listen(LOCAL_PORT, '127.0.0.1', () => {
    console.log(`[Tunnel] Local proxy running on 127.0.0.1:${LOCAL_PORT} -> ${REMOTE_HOST}:${REMOTE_PORT}`);
  });
});

ssh.on('error', (err) => {
  console.error('[Tunnel] SSH error:', err.message);
  process.exit(1);
});

ssh.on('close', () => {
  console.log('[Tunnel] SSH connection closed');
  server.close();
  process.exit(0);
});

ssh.connect(SSH_CONFIG);

process.on('SIGINT', () => { ssh.end(); });
process.on('SIGTERM', () => { ssh.end(); });
