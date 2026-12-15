const net = require('net');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

function checkPort(port, host = '127.0.0.1', timeout = 1000) {
  return new Promise((resolve) => {
    const s = new net.Socket();
    s.setTimeout(timeout);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => { s.destroy(); resolve(false); });
    s.connect(port, host);
  });
}

async function ensureDbTunnel() {
  if (process.env.DATABASE_URL) {
    try {
      const host = new URL(process.env.DATABASE_URL).hostname;
      if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
        return;
      }
    } catch {
      return;
    }
  }
  const deployEnv = path.resolve(__dirname, '../../ops/deploy.env');
  const rootEnv = path.resolve(__dirname, '../../.env');
  const extDeployEnv = '/var/tmp/.speednet_deploy.env';
  if (!fs.existsSync(deployEnv) && !fs.existsSync(rootEnv) && !fs.existsSync(extDeployEnv)) return;

  const port = Number(process.env.DB_PORT || 5432);
  const isUp = await checkPort(port);
  if (isUp) return;

  console.log(`[TUNNEL] Port ${port} not active. Starting SSH database tunnel...`);
  const tunnelScript = path.resolve(__dirname, '../../ops/db_tunnel_ssh2.cjs');
  const child = spawn(process.execPath, [tunnelScript, String(port)], {
    detached: true,
    stdio: 'ignore'
  });
  child.unref();

  // Wait up to 10 seconds for the tunnel to become active
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await checkPort(port)) {
      console.log(`[TUNNEL] Database tunnel successfully active on port ${port}`);
      return;
    }
  }
  console.warn(`[TUNNEL] Database tunnel startup timed out for port ${port}`);
}

module.exports = { ensureDbTunnel, checkPort };
