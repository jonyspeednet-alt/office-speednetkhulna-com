const https = require('https');

function login() {
  return new Promise((resolve, reject) => {
    const d = JSON.stringify({identifier:'SN-01',password:'12345'});
    const r = https.request({hostname:'office.speednetkhulna.com',port:443,path:'/api/auth/login',method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}},(res)=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve(JSON.parse(b)))});
    r.on('error',reject); r.write(d); r.end();
  });
}

function get(path, token) {
  return new Promise((resolve) => {
    https.get({hostname:'office.speednetkhulna.com',port:443,path,headers:{Authorization:'Bearer '+token,'Accept':'application/json'}},(res)=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve({s:res.statusCode,b}))}).on('error',e=>resolve({s:0,b:e.message}));
  });
}

async function main() {
  const loginRes = await login();
  const token = loginRes.token;
  console.log('Token obtained, role:', loginRes.user?.role || 'unknown');

  // Get full profile details
  const prof = await get('/api/resellers/resellers/31/details', token);
  const data = JSON.parse(prof.b);
  console.log('\n=== সমস্ত ডাটা ===');
  console.log(JSON.stringify(data, null, 2));

  process.exit(0);
}

main().catch(e => console.error(e.message));
