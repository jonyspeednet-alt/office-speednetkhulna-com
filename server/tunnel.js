const { Client } = require('ssh2');
const net = require('net');
const ssh = new Client();
const server = net.createServer((ls) => {
    ssh.forwardOut('127.0.0.1', 0, '127.0.0.1', 5432, (e, rs) => {
        if (e) { ls.end(); return; }
        ls.pipe(rs).pipe(ls);
    });
});
ssh.on('ready', () => {
    server.listen(5433, '127.0.0.1', () => console.log('Tunnel ready on 5433'));
    server.on('error', (e) => console.error('Server error:', e.message));
});
ssh.on('error', (e) => { console.error('SSH error:', e.message); process.exit(1); });
ssh.on('close', () => { console.log('SSH closed'); server.close(); });
ssh.connect({ host: '[REDACTED]', port: ${SSH_PORT}, username: 'speeuvmq', password: '[REDACTED]', readyTimeout: 10000, keepaliveInterval: 10000 });
