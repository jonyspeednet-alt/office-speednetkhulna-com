#!/usr/bin/env node
'use strict';
// CI-only deployment. Secrets are environment inputs, never command arguments.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
let Client;
try {
  Client = require('ssh2').Client;
} catch {
  Client = require('../server/node_modules/ssh2').Client;
}
const quote = value => "'" + String(value).replace(/'/g, "'\\''") + "'";

function settings(env) {
  for (const key of ['DEPLOY_HOST', 'DEPLOY_USER', 'DEPLOY_PASSWORD', 'DEPLOY_HOST_FINGERPRINT', 'DEPLOY_ROOT', 'DEPLOY_SHA']) {
    if (!env[key]) throw new Error('Missing deployment input: '+key);
  }
  if (!/^SHA256:[A-Za-z0-9+/]{43}=?$/.test(env.DEPLOY_HOST_FINGERPRINT)) throw new Error('A pinned SHA256 SSH fingerprint is required');
  if (!/^[a-f0-9]{40}$/i.test(env.DEPLOY_SHA)) throw new Error('Invalid verified commit identifier');
  const root = path.posix.normalize(env.DEPLOY_ROOT);
  if (!root.startsWith('/') || root.split('/').filter(Boolean).length < 3 || /[\r\n\0]/.test(root)) throw new Error('Invalid scoped deployment root');
  const port = Number(env.DEPLOY_PORT || 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SSH port');
  const publicUrl = new URL(env.DEPLOY_PUBLIC_URL || 'https://office.speednetkhulna.com');
  if (publicUrl.protocol !== 'https:' || publicUrl.username || publicUrl.password) throw new Error('HTTPS public URL required');
  return { root, port, publicUrl: publicUrl.origin, sha: env.DEPLOY_SHA.toLowerCase(), fingerprint: env.DEPLOY_HOST_FINGERPRINT.replace(/=+$/, '') };
}

function copyTree(source, destination) {
  fs.mkdirSync(destination, {recursive:true});
  for (const item of fs.readdirSync(source, {withFileTypes:true})) {
    if (item.name.startsWith('.env') || ['node_modules','uploads','reports','logs','data','secrets','.wwebjs_auth','.wwebjs_cache'].includes(item.name)) continue;
    if (item.isSymbolicLink()) throw new Error('Deployment artifact contains a symbolic link');
    const from=path.join(source,item.name), to=path.join(destination,item.name);
    if (item.isDirectory()) copyTree(from,to);
    else if (item.isFile()) fs.copyFileSync(from,to);
  }
}

function remoteScript(config, release) {
  const migration = `
const fs=require('fs'),{execFileSync}=require('child_process');
process.env.NODE_ENV='production';process.env.APP_ENV='production';
require('./server/utilities/envLoader').loadEnv();
const apps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'}));
const app=apps.find(a=>a.name==='office-api-a');
if(!app)throw Error('Expected API process missing');
for(const k of Object.keys(app.pm2_env))if(/^(MAIN_DB_|DB_|EXPECTED_DB_NAME|STRICT_DB_)/.test(k))process.env[k]=String(app.pm2_env[k]);
process.env.DB_KEEPALIVE_PING_INTERVAL_MS='0';process.env.STRICT_DB_TARGET='true';
const pool=require('./server/utilities/db');
(async()=>{try{const result=await pool.query('SELECT current_database() AS name');if(result.rows[0].name!==pool.expectedDatabase)throw Error('Database target mismatch');await pool.query(fs.readFileSync('./server/migrations/20261005_reconciliation_statuses.sql','utf8'));}finally{await pool.end();}})().catch(err=>{console.error(err&&err.stack?err.stack:String(err));process.exitCode=1;});
`;
  // Commands log privately on the server. CI receives fixed, non-sensitive stages only.
  return `set -euo pipefail
APP=${quote(config.root)}
RELEASE=${quote(release)}
SHA=${quote(config.sha)}
PUBLIC=${quote(config.publicUrl)}
export PATH="$(find "$HOME/.nvm/versions/node" -mindepth 2 -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -n1):$PATH"
unset PORT
test -d "$APP/server"
test -f "$APP/ecosystem.config.js"
test -d "$APP/secrets"
command -v node >/dev/null
command -v npm >/dev/null
command -v pm2 >/dev/null
command -v rsync >/dev/null
command -v curl >/dev/null
cd "$APP"
node <<'PREFLIGHT' >/dev/null 2>&1
const {execFileSync}=require('child_process'),path=require('path');
const apps=JSON.parse(execFileSync('pm2',['jlist'],{encoding:'utf8'}));
for(const [name,port]of [['office-api-a','5002'],['office-api-b','5003']]){
 const app=apps.find(a=>a.name===name);
 if(!app||path.resolve(app.pm2_env.pm_cwd)!==process.cwd()||String(app.pm2_env.PORT)!==port)process.exit(1);
}
PREFLIGHT
mkdir -p "$APP/logs" "$APP/.deploy_backups"
LOCK_WAITED=0
while ! mkdir "$APP/logs/github_deploy.lock" 2>/dev/null; do
  if [ "$LOCK_WAITED" -ge 180 ]; then
    echo 'DEPLOY_STAGE deployment already running'
    exit 1
  fi
  sleep 5
  LOCK_WAITED=$((LOCK_WAITED + 5))
done
LOG="$RELEASE/deployment.log"
BACKUP="$APP/.deploy_backups/ci-$SHA-$(date +%Y%m%d%H%M%S)"
MUTATED=0
ready() { curl --fail --silent --max-time 10 "http://127.0.0.1:$1/api/health/ready" >/dev/null 2>&1; }
wait_port() {
 local port=$1 healthy=0
 for attempt in $(seq 1 45); do if ready "$port"; then healthy=1; break; fi; sleep 2; done
 test "$healthy" = 1
}
wait_public() {
 local target=$1 ok=0
 for attempt in $(seq 1 12); do
  if curl --fail --silent --max-time 15 "$target" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
 done
 test "$ok" = 1
}
reload_one() { pm2 reload "$APP/ecosystem.config.js" --only "$1" --env production >>"$LOG" 2>&1; }
reload() { pm2 reload "$APP/ecosystem.config.js" --only office-api-a,office-api-b --env production >>"$LOG" 2>&1; }
sync_server() { rsync -a --delete --exclude '.env*' --exclude '/.wwebjs_*' --exclude /secrets/ --exclude /uploads/ --exclude /reports/ --exclude /logs/ --exclude /data/ "$1/" "$APP/server/" >>"$LOG" 2>&1; }
finish() {
 code=$?
 trap - EXIT
 if [ "$code" -ne 0 ] && [ "$MUTATED" = 1 ]; then
   echo 'DEPLOY_STAGE restoring previous application'
   sync_server "$BACKUP/server" || true
   cp -a "$BACKUP/ecosystem.config.js" "$APP/ecosystem.config.js" >>"$LOG" 2>&1 || true
   for ui in client client-partner; do rsync -a --delete "$BACKUP/$ui/dist/" "$APP/$ui/dist/" >>"$LOG" 2>&1 || true; done
   reload || true
 fi
 rmdir "$APP/logs/github_deploy.lock" 2>/dev/null || true
 exit "$code"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
echo 'DEPLOY_STAGE unpacking verified build'
mkdir -p "$RELEASE/package"
tar -xzf "$RELEASE/bundle.tgz" -C "$RELEASE/package" >>"$LOG" 2>&1
test -f "$RELEASE/package/client/dist/index.html"
test -f "$RELEASE/package/client-partner/dist/index.html"
test -f "$RELEASE/package/server/package-lock.json"
node --check "$RELEASE/package/ecosystem.config.js" >>"$LOG" 2>&1
echo 'DEPLOY_STAGE installing production dependencies'
(cd "$RELEASE/package/server" && PUPPETEER_SKIP_DOWNLOAD=true npm ci --omit=dev --no-audit --no-fund) >>"$LOG" 2>&1
echo 'DEPLOY_STAGE preserving previous code and assets'
mkdir -p "$BACKUP/server" "$BACKUP/client/dist" "$BACKUP/client-partner/dist"
rsync -a --exclude '.env*' --exclude '/.wwebjs_*' --exclude /secrets/ --exclude /uploads/ --exclude /reports/ --exclude /logs/ --exclude /data/ "$APP/server/" "$BACKUP/server/" >>"$LOG" 2>&1
cp -a "$APP/ecosystem.config.js" "$BACKUP/" >>"$LOG" 2>&1
for ui in client client-partner; do test -d "$APP/$ui/dist"; rsync -a "$APP/$ui/dist/" "$BACKUP/$ui/dist/" >>"$LOG" 2>&1; done
MUTATED=1
sync_server "$RELEASE/package/server"
cp -a "$RELEASE/package/ecosystem.config.js" "$APP/ecosystem.config.js" >>"$LOG" 2>&1
for ui in client client-partner; do rsync -a --delete "$RELEASE/package/$ui/dist/" "$APP/$ui/dist/" >>"$LOG" 2>&1; done
echo 'DEPLOY_STAGE applying compatible database migration'
cd "$APP"
node <<'MIGRATION' >>"$LOG" 2>&1
${migration}
MIGRATION
echo 'DEPLOY_STAGE reloading api workers'
reload_one office-api-a
wait_port 5002
reload_one office-api-b
wait_port 5003
wait_public "$PUBLIC/api/health/ready"
wait_public "$PUBLIC/"
echo 'DEPLOY_STAGE deployment verified'
`;
}

async function main() {
  const config=settings(process.env);
  const repo=path.resolve(__dirname,'..');
  for(const file of ['client/dist/index.html','client-partner/dist/index.html','server/package-lock.json','server/migrations/20261005_reconciliation_statuses.sql'])if(!fs.existsSync(path.join(repo,file)))throw new Error('Verified build artifact missing');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'office-ci-release-'));
  for(const tree of ['server','client/dist','client-partner/dist'])copyTree(path.join(repo,tree),path.join(temp,tree));
  fs.copyFileSync(path.join(repo,'ecosystem.config.js'),path.join(temp,'ecosystem.config.js'));
  const bundle=path.join(temp,'bundle.tgz');
  execFileSync('tar',['-czf',bundle,'-C',temp,'server','client/dist','client-partner/dist','ecosystem.config.js'],{stdio:'pipe',timeout:120000});
  const connection=new Client();
  await new Promise((resolve,reject)=>{let fingerprintMatched=false;connection.once('ready',resolve);connection.once('error',error=>reject(new Error(`SSH connection failed (${error.code||'unknown'}); pinned fingerprint ${fingerprintMatched?'matched':'not verified'}`)));connection.connect({host:process.env.DEPLOY_HOST,username:process.env.DEPLOY_USER,password:process.env.DEPLOY_PASSWORD,port:config.port,readyTimeout:30000,hostVerifier:key=>{fingerprintMatched=crypto.createHash('sha256').update(key).digest('base64').replace(/=+$/,'')===config.fingerprint.slice(7);return fingerprintMatched;}});});
  const execute=(command,input)=>new Promise((resolve,reject)=>connection.exec(command,(error,stream)=>{
    if(error)return reject(new Error('Remote deployment command failed'));
    let output='';
    stream.on('data',chunk=>{output+=chunk;if(output.length>65536)output=output.slice(-65536);});
    stream.stderr.resume();
    const timeout=setTimeout(()=>{stream.close();reject(new Error('Deployment exceeded allowed time'));},20*60*1000);
    stream.on('close',code=>{clearTimeout(timeout);for(const line of output.split(/\r?\n/))if(/^DEPLOY_STAGE [a-z ]+$/.test(line))console.log(line);code===0?resolve():reject(new Error('Remote deployment failed; inspect private server deployment log'));});
    if(input)stream.end(input);
  }));
  try {
    const release=path.posix.join(config.root,'.deploy_tmp','ci-'+config.sha+'-'+crypto.randomBytes(6).toString('hex'));
    await execute('umask 077; mkdir -p -- '+quote(release));
    const sftp=await new Promise((resolve,reject)=>connection.sftp((err,value)=>err?reject(new Error('Artifact upload unavailable')):resolve(value)));
    await new Promise((resolve,reject)=>sftp.fastPut(bundle,path.posix.join(release,'bundle.tgz'),err=>err?reject(new Error('Artifact upload failed')):resolve()));
    await execute('bash -s',remoteScript(config,release));
  }finally{connection.end();}
}
module.exports={settings,remoteScript,quote};
if(require.main===module)main().catch(error=>{console.error('Deployment stopped: '+error.message);process.exitCode=1;});
