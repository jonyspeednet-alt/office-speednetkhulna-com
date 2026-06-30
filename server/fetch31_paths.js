const https = require('https');

function login() {
  return new Promise((resolve, reject) => {
    const d = JSON.stringify({identifier:'SN-01',password:'12345'});
    const r = https.request({hostname:'office.speednetkhulna.com',port:443,path:'/api/auth/login',method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(d)}},(res)=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve(JSON.parse(b).token))});
    r.on('error',reject); r.write(d); r.end();
  });
}

function get(path, token) {
  return new Promise((resolve) => {
    https.get({hostname:'office.speednetkhulna.com',port:443,path,headers:{Authorization:'Bearer '+token,'Accept':'application/json'}},(res)=>{let b='';res.on('data',c=>b+=c);res.on('end',()=>resolve({s:res.statusCode,b:b.substring(0,300)}))}).on('error',e=>resolve({s:0,b:e.message}));
  });
}

async function main() {
  const token = await login();
  console.log('Token obtained');
  
  const paths = [
    '/api/resellers/31',
    '/api/resellers/resellers/31',
    '/api/resellers/resellers/31/details',
    '/api/resellers',
    '/api/health',
    '/api/dashboard/admin',
    '/api/sidebar',
  ];
  
  for (const p of paths) {
    const r = await get(p, token);
    console.log(r.s, p, r.b.substring(0,100));
  }
  
  process.exit(0);
}

main().catch(e => console.error(e.message));
