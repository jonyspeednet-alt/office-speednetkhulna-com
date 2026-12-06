import worker from './worker/index.js';
import assert from 'node:assert/strict';
const RealDate=Date;let testNow='2026-12-15T12:00:00Z';globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[testNow]))}static now(){return new RealDate(testNow).getTime()}};
let map=new Map();let count=0;const env={BUCKET:{async delete(k){map.delete(k)},async head(k){return this.get(k)},async get(k){let v=map.get(k);return v?{etag:v.etag,customMetadata:v.meta,size:v.data.byteLength,body:v.data,json:async()=>JSON.parse(new TextDecoder().decode(v.data))}:null},async put(k,d,o={}){let prev=map.get(k);if(o.onlyIf?.etagMatches&&prev?.etag!==o.onlyIf.etagMatches)return null;if(o.onlyIf?.etagDoesNotMatch==='*'&&prev)return null;let data=typeof d==='string'?new TextEncoder().encode(d):d instanceof ReadableStream?new Uint8Array(await new Response(d).arrayBuffer()):d;map.set(k,{data,meta:o.customMetadata,etag:String(++count)});return {etag:String(count)}},async list({prefix}){return {objects:[...map.entries()].filter(([k])=>k.startsWith(prefix)).map(([key,v])=>({key,size:v.data.byteLength,customMetadata:v.meta})),truncated:false}}}};
async function call(path,opt){return worker.fetch(new Request('https://test.local'+path,opt),env)}
let home=await call('/');let html=await home.text();assert(html.includes('management')||html.includes('Management'));let script=html.split('<script>')[1].split('</script>')[0];new Function(script);
let posts=await (await call('/api/posts')).json();assert.equal(posts.length,22);assert(posts.every(p=>p.caption_en&&p.title_en));let p={...posts[0],status:'approved',suggestion_bn:'টেস্ট'};let res=await call('/api/post/'+p.id,{method:'PUT',body:JSON.stringify(p)});assert.equal(res.status,200);let saved=await res.json();assert.equal(saved.revision,1);assert.equal((await call('/api/post/'+p.id,{method:'PUT',body:JSON.stringify(p)})).status,409);let up=await call('/api/upload/'+p.id+'?name=test.txt&kind=raw&date=2026-12-01',{method:'POST',body:'raw test'});assert.equal(up.status,200);let {key}=await up.json();assert.equal(await (await call('/api/file?key='+encodeURIComponent(key))).text(),'raw test');let files=await (await call('/api/assets/'+p.id)).json();assert.equal(files.length,1);assert.equal(files[0].date,'2026-12-01');assert.equal((await call('/api/post/'+p.id,{method:'PUT',headers:{Origin:'https://evil.local'},body:'{}'})).status,403);console.log('PASS: 22 bilingual posts, frontend syntax, save, approval, conflict, raw upload/retrieval, date metadata, origin protection');
assert(html.includes('assets-'+ 'Facebook')||html.includes("['Facebook','Instagram']"));assert(html.includes('typesSummary'));assert(html.includes('deletePost'));
let insta=await call('/api/upload/'+p.id+'?name=insta.txt&kind=raw&platform=Instagram&date=2026-12-01',{method:'POST',body:'instagram'});assert.equal(insta.status,200);files=await (await call('/api/assets/'+p.id)).json();assert.equal(files.find(x=>x.name==='insta.txt').platform,'Instagram');
let deleted=await (await call('/api/post/'+p.id,{method:'PUT',body:JSON.stringify({...saved,deleted:true})})).json();assert.equal((await (await call('/api/posts')).json()).length,21);let restored=await call('/api/post/'+p.id,{method:'PUT',body:JSON.stringify({...deleted,deleted:false})});assert.equal(restored.status,200);assert.equal((await (await call('/api/posts')).json()).length,22);assert.equal((await (await call('/api/assets/'+p.id)).json()).length,2);console.log('PASS: platform-specific uploads, delete/restore, raw files preserved');
let deletedViaEndpoint=await call('/api/delete/'+p.id,{method:'POST'});assert.equal(deletedViaEndpoint.status,200);assert.equal((await deletedViaEndpoint.json()).deleted,true);assert.equal((await (await call('/api/posts')).json()).length,21);assert(html.includes('deleteConfirm'));assert(html.includes('await confirmDeletion()'));console.log('PASS: dedicated deletion endpoint and in-page confirmation dialog');
let inferCode=html.slice(html.indexOf('function inferCategory('),html.indexOf('function updateAutoCategory('));let infer=new Function(inferCode+';return inferCategory')();assert.equal(infer({title_bn:'নতুন প্যাকেজ 100 Mbps'}).cat_en,'Packages');assert.equal(infer({title_en:'Fiber team splicing'}).cat_en,'Fiber team');assert.equal(infer({title_en:'Something unique'}).cat_en,'Other');assert(html.includes('id="squareView"'));assert(html.includes('id="listView"'));console.log('PASS: category inference, unknown fallback, two view controls');
assert(html.includes('if(autoCover||autoReel)'));assert(html.includes("kind='graphic'"));assert(html.includes('categoryIcon(p)'));console.log('PASS: automatic image cover assignment and generated category cover');
env.BUCKET.delete=async key=>map.delete(key);
let currentPost=await (await call('/api/posts')).json();let target=currentPost[0];let upload2=await (await call('/api/upload/'+target.id+'?name=wrong.png&kind=graphic&platform=Facebook',{method:'POST',headers:{'Content-Type':'image/png'},body:'image'})).json();let coverPost=await (await call('/api/post/'+target.id,{method:'PUT',body:JSON.stringify({...target,graphic:upload2.key})})).json();let removed=await call('/api/remove-asset',{method:'POST',body:JSON.stringify({key:upload2.key,postId:target.id})});assert.equal(removed.status,200);assert.equal((await removed.json()).post.graphic,'');assert.equal((await call('/api/file?key='+encodeURIComponent(upload2.key))).status,404);assert.equal((await call('/api/remove-asset',{method:'POST',body:JSON.stringify({key:'assets/other/x',postId:target.id})})).status,400);assert(html.includes('Saving 0%'));assert(html.includes('prefers-reduced-motion'));console.log('PASS: remove uploaded file, clear cover, reject cross-post removal, save feedback and reduced-motion support');
let stageTarget=(await (await call('/api/posts')).json())[0];for(let stage of ['test','scheduled','published']){let response=await call('/api/post/'+stageTarget.id,{method:'PUT',body:JSON.stringify({...stageTarget,postStage:stage})});assert.equal(response.status,200);stageTarget=await response.json();assert.equal(stageTarget.postStage,stage)}assert(html.includes("c.onclick=e=>"));assert(html.includes('stage-published'));assert(html.includes('Current post status'));console.log('PASS: card activation and three publication statuses persist');
let bunny=await call('/bunny-watermark.png');assert.equal(bunny.headers.get('Content-Type'),'image/png');assert((await bunny.arrayBuffer()).byteLength>1000);assert(html.includes("bunny-word"));assert(html.includes('studioColor'));console.log('PASS: title, animated style and bunny asset route');
let importCode=html.slice(html.indexOf('const importAliases='),html.indexOf("$('#officeChoose').onclick"));let helpers=new Function('$','t','inferCategory',importCode+';return {parseCSV,dateFromImport,recordsFromTables}')(()=>({value:'2026-12'}),(bn,en)=>en,infer);assert.equal(helpers.dateFromImport('০৭/১২/২০২৬'),'2026-12-07');assert.equal(helpers.dateFromImport('15'),'2026-12-15');assert.equal(helpers.dateFromImport('31/02/2026'),'');let csv=helpers.parseCSV('Date,Header,Caption,Prompt\n2026-12-02,"Package, offer","Line one\nLine two",\n');assert.equal(csv[1][1],'Package, offer');let recs=helpers.recordsFromTables([{name:'Sheet 1',rows:csv}]);assert.equal(recs.length,1);assert.equal(recs[0].date,'2026-12-02');assert.equal(recs[0].prompt,'');assert.deepEqual(recs[0].generated,[]);assert.equal((await call('/office-zip.js')).headers.get('Content-Type'),'application/javascript');console.log('PASS: office import header mapping, quoted CSV, multiline caption, Bangla dates, invalid date rejection and blank prompt preservation');
let shared=(await (await call('/api/posts')).json())[0];let changedByA=await (await call('/api/post/'+shared.id,{method:'PUT',body:JSON.stringify({...shared,title_bn:'Shared update from client A'})})).json();let clientB=await (await call('/api/posts')).json();assert.equal(clientB.find(p=>p.id===shared.id).title_bn,'Shared update from client A');assert.equal((await call('/api/post/'+shared.id,{method:'PUT',body:JSON.stringify({...shared,title_bn:'Stale client B'})})).status,409);assert(html.includes('setInterval(syncShared,4000)'));assert(html.includes('activeWrites||version!==writeVersion'));console.log('PASS: shared update visibility, stale edit protection and auto-sync write-race guards');
let loose=helpers.recordsFromTables([{name:'Custom',rows:[['বাংলা শিরোনাম','পোস্টের ক্যাপশন','Graphics Prompt (English)'],['নতুন পোস্ট','বিস্তারিত লেখা','Visual brief']]}]);assert.equal(loose.length,0);assert(html.includes('openColumnMapper(tables)'));console.log('PASS: expanded aliases, missing-date preview and manual column-mapping fallback');
const fixture=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./book1-fixture.json',import.meta.url),'utf8'));let book=helpers.recordsFromTables(fixture);assert(book.length<31&&book.length>15);assert.equal(book[0].date,'2026-03-01');assert.equal(book.at(-1).date,'2026-03-31');assert.equal(book[0].contentId,'March26_01');assert.equal(book[0].caption_bn,fixture[0].rows[2][3]);assert(book[0].workPlan.includes('Social Media team meeting'));assert(book.every(p=>!p.planningIncomplete));assert.equal(book[0].postStage,'');console.log('PASS: Book1 import keeps content rows and skips empty planning days');
let blanks=helpers.recordsFromTables([{name:'Plan',rows:[['Date','Header','Caption','Prompt'],['2026-12-01','','',''],['2026-12-02','বিষয় নির্ধারণ বাকি','',''],['2026-12-03','প্রকৃত পোস্ট','বিস্তারিত','Design brief']]}]);assert.equal(blanks.length,1);assert.equal(blanks[0].date,'2026-12-03');assert(html.includes('aiExcelPrompt'));console.log('PASS: blank-date-only and placeholder content rows omitted without extra cards');
// Month completion must prevent every post/file mutation on the server.
let historical={id:'historical-lock-test',date:'2020-02-04',title_bn:'Historical draft',caption_bn:'Draft',status:'',revision:0};
let historicalSaved=await call('/api/post/'+historical.id,{method:'PUT',body:JSON.stringify(historical)});assert.equal(historicalSaved.status,200);historical=await historicalSaved.json();
assert.equal((await call('/api/lock-month',{method:'POST',body:JSON.stringify({month:'2020-02'})})).status,200);
assert((await (await call('/api/month-locks')).json()).locked.includes('2020-02'));
assert.equal((await call('/api/post/'+historical.id,{method:'PUT',body:JSON.stringify({...historical,date:'2028-01-01'})})).status,423);
assert.equal((await call('/api/delete/'+historical.id,{method:'POST'})).status,423);
assert.equal((await call('/api/upload/'+historical.id+'?name=blocked.psd',{method:'POST',body:'blocked'})).status,423);
assert.equal((await call('/api/remove-asset',{method:'POST',body:JSON.stringify({postId:historical.id,key:'assets/'+historical.id+'/test'})})).status,423);
assert.equal((await call('/api/asset-platform',{method:'PUT',body:JSON.stringify({key:'assets/'+historical.id+'/test',platform:'Instagram'})})).status,423);
assert.equal((await call('/api/post/new-in-locked-month',{method:'PUT',body:JSON.stringify({...historical,id:'new-in-locked-month',revision:0})})).status,423);
console.log('PASS: historical empty month accepts content; explicit lock rejects edits, moves, deletes, uploads and new posts');
assert.equal((await call('/api/unlock-month',{method:'POST',body:JSON.stringify({month:'2020-02'})})).status,200);
assert(!(await (await call('/api/month-locks')).json()).locked.includes('2020-02'));
let unlockedEdit=await call('/api/post/'+historical.id,{method:'PUT',body:JSON.stringify({...historical,title_bn:'Unlocked edit'})});assert.equal(unlockedEdit.status,200);
assert.equal((await call('/api/lock-month',{method:'POST',body:JSON.stringify({month:'2020-02'})})).status,200);
assert.equal((await call('/api/delete/'+historical.id,{method:'POST'})).status,423);
assert(html.includes('if(changed||locksChanged)render()'));
console.log('PASS: unlock permits historical edit; relock blocks deletion; unchanged sync does not rebuild cards');
let reelRes=await call('/api/upload/'+posts[1].id+'?name=demo.mp4&kind=reel&platform=Instagram&date=2026-12-02',{method:'POST',headers:{'Content-Type':'video/mp4'},body:'video fixture'});assert.equal(reelRes.status,200);let reelKey=(await reelRes.json()).key;let reelFiles=await (await call('/api/assets/'+posts[1].id)).json();assert(reelFiles.some(a=>a.key===reelKey&&a.kind==='reel'&&a.platform==='Instagram'));let reelFile=await call('/api/file?key='+encodeURIComponent(reelKey));assert.equal(reelFile.headers.get('Content-Type'),'video/mp4');assert(reelFile.headers.get('Content-Disposition').startsWith('inline'));console.log('PASS: platform Reels metadata and inline video playback response');

let reelCardPosts=await (await call('/api/posts')).json();assert.equal(reelCardPosts.find(x=>x.id===posts[1].id).reel,reelKey);assert(html.includes("video.controls=true"));console.log('PASS: previously uploaded reel appears in card data');
let detectStart=script.indexOf('function detectCreativeFile('),detectEnd=script.indexOf('async function upload(',detectStart);let detect=new Function('t',script.slice(detectStart,detectEnd)+'return detectCreativeFile;')((b,e)=>e);for(let [name,kind,platform]of [['197 FB.jpg','graphic','Facebook'],['197 FB.psd','raw','Facebook'],['197 IG.jpg','graphic','Instagram'],['197 IG.ai','raw','Instagram'],['197 IG.mp4','reel','Instagram']])assert.deepEqual(detect({name,type:''},'Facebook + Instagram'),{kind,platform});assert.throws(()=>detect({name:'197.jpg',type:''},'Facebook + Instagram'));console.log('PASS: mixed batch file type/platform routing and ambiguous filename rejection');

const downloadPage=await (await call("/download?key="+encodeURIComponent(key))).text();assert(downloadPage.includes("save.download=a.name"));new Function(downloadPage.split("<script>")[1].split("</script>")[0]);const info=await (await call("/api/file-info?key="+encodeURIComponent(key))).json();assert(info.name);const attachment=await call("/api/file?download=1&key="+encodeURIComponent(key));assert(attachment.headers.get("Content-Disposition").startsWith("attachment"));assert.equal(Number(attachment.headers.get("Content-Length")),Number(info.size));console.log("PASS: top-level download page, filename metadata, attachment and content length");

assert(html.includes("downloadButton.download=a.name||'file'"));assert(!html.includes("link.href='/download?key='"));assert(!html.includes('async function saveCreativeFile'));console.log('PASS: direct native download links and dedicated button without fetch or navigation page');
const xhrSource=html.slice(html.indexOf('function uploadCreativeBytes('),html.indexOf('async function upload('));
let fakeXHR;class TestXHR{constructor(){fakeXHR=this;this.upload={}}open(method,url){this.method=method;this.url=url}send(file){this.sent=file}}
const sendFile=new Function('XMLHttpRequest','t',xhrSource+';return uploadCreativeBytes')(TestXHR,(bn,en)=>en);
let progress=[];let task=sendFile('upload/test',{size:100},(n,total)=>progress.push([n,total]));fakeXHR.upload.onprogress({loaded:40,total:100,lengthComputable:true});fakeXHR.status=200;fakeXHR.responseText='{"key":"asset"}';fakeXHR.onload();assert.deepEqual(await task,{key:'asset'});assert.deepEqual(progress,[[40,100]]);assert.equal(fakeXHR.method,'POST');
let failed=sendFile('upload/test',{size:100},()=>{});fakeXHR.status=500;fakeXHR.responseText='Storage failed';fakeXHR.onload();await assert.rejects(failed,/Storage failed/);console.log('PASS: actual upload byte progress and failed response handling');
const progressEvents=(await (await call('/api/posts?progress=1')).text()).trim().split('\n').map(JSON.parse);assert.equal(progressEvents[0].progress,0);assert.equal(progressEvents.at(-1).progress,100);assert.deepEqual(progressEvents.at(-1).posts,await (await call('/api/posts')).json());assert(progressEvents.every((e,i)=>!i||e.progress>=progressEvents[i-1].progress));console.log('PASS: streamed initial content progress returns complete matching posts');
const summarize=new Function(html.slice(html.indexOf('function captionSummary('),html.indexOf('function monthlySummaryRows('))+';return captionSummary')();assert.equal(summarize('একটি পোস্ট #SpeedNet https://example.com'),'একটি পোস্ট');assert(summarize('এটি প্রথম বাক্য। '+ 'অতিরিক্ত লেখা '.repeat(30)).length<=201);const monthly=new Function('posts',html.slice(html.indexOf('function captionSummary('),html.indexOf("$('#monthPrint').onclick="))+';return monthlySummaryRows')( [{date:'2026-10-02',title_bn:'দুই',caption_bn:'ক্যাপশন',prompt:'SECRET'},{date:'2026-10-01',title_bn:'এক',caption_bn:'ক্যাপশন'},{date:'2026-11-01',title_bn:'অন্য মাস'},{date:'2026-10-03',deleted:true}]);assert.deepEqual(monthly('2026-10').map(x=>x.date),['2026-10-01','2026-10-02']);assert.deepEqual(Object.keys(monthly('2026-10')[0]),['date','header','caption']);console.log('PASS: monthly print scope, date sorting, deleted exclusion and caption summary');
const mediaHelpers=new Function(html.slice(html.indexOf('function aspectRatio('),html.indexOf('function uploadCreativeBytes('))+';return {aspectRatio,creativeDimensions}')();assert.equal(mediaHelpers.aspectRatio(1080,1080),'1:1');assert.equal(mediaHelpers.aspectRatio(1080,1440),'3:4');assert.equal(mediaHelpers.aspectRatio(1080,1920),'9:16');let psdHeader=new ArrayBuffer(26),psdView=new DataView(psdHeader);psdView.setUint32(0,0x38425053);psdView.setUint32(14,1440);psdView.setUint32(18,1080);assert.deepEqual(await mediaHelpers.creativeDimensions({name:'anything.psd',slice:()=>({arrayBuffer:async()=>psdHeader})},'raw'),{width:1080,height:1440,ratio:'3:4'});const routeFile=new Function('t',html.slice(html.indexOf('function detectCreativeFile('),html.indexOf('function aspectRatio('))+';return detectCreativeFile')((bn,en)=>en);assert.equal(routeFile({name:'209 FB1.jpg',type:'image/jpeg'},'Instagram').platform,'Facebook');assert.equal(routeFile({name:'209 IG2.jpg',type:'image/jpeg'},'Facebook').platform,'Instagram');assert.equal(routeFile({name:'random.png',type:'image/png'},'Instagram').platform,'Instagram');console.log('PASS: arbitrary filenames, numbered platform tokens, exact image ratios and PSD header dimensions');

const approvalFns=html.slice(html.indexOf('function approvalComplete('),html.indexOf('function filtered()'));
const pendingCheck=new Function('p',approvalFns+';return awaitingApproval(p)');
assert.equal(pendingCheck({status:'',postStage:'published'}),false);
assert.equal(pendingCheck({status:'rejected'}),false);
assert.equal(pendingCheck({status:'approved'}),false);
assert.equal(pendingCheck({status:''}),true);
assert.ok(html.includes("value==='pending'?awaitingApproval(p)"));
assert.ok(html.includes("$('#pendingFilter').onclick="));
console.log('PASS: published/reviewed posts excluded from pending; clickable pending filter');

globalThis.Date=RealDate;
const layoutState=new Map(),layoutButtons=new Map(['#standardLayout','#sidewiseLayout'].map(k=>[k,{setAttribute:(name,value)=>layoutState.set(k+name,value)}]));let sideActive=false,storedLayout;
const setLayout=new Function('document','localStorage','$',html.slice(html.indexOf('function setInterfaceLayout('),html.indexOf("$('#standardLayout').onclick="))+';return setInterfaceLayout')({body:{classList:{toggle:(name,value)=>sideActive=value}}},{setItem:(key,value)=>storedLayout=value},key=>layoutButtons.get(key));
setLayout('sidewise');assert.equal(sideActive,true);assert.equal(storedLayout,'sidewise');assert.equal(layoutState.get('#sidewiseLayoutaria-pressed'),'true');setLayout('standard');assert.equal(sideActive,false);assert.equal(layoutState.get('#standardLayoutaria-pressed'),'true');setLayout('invalid');assert.equal(storedLayout,'standard');
assert(html.includes('id="managementSidebar"'));assert(html.includes('id="contentResults"'));console.log('PASS: interface layout switches both ways, persists choice and maintains button accessibility');

for(const date of ['2026-02-30','2026-02-29','2026-13-01','2026-00-01']){
 const r=await call('/api/post/audit-invalid-date',{method:'PUT',body:JSON.stringify({date,title_bn:'Invalid'})});assert.equal(r.status,400,date);
}
for(const month of ['2026-00','2026-13'])assert.equal((await call('/api/lock-month',{method:'POST',body:JSON.stringify({month})})).status,400);
assert.equal((await call('/api/post/audit-leap-day',{method:'PUT',body:JSON.stringify({date:'2028-02-29',title_bn:'Leap day'})})).status,200);
console.log('PASS: impossible dates/months rejected; valid leap day accepted');
const countersCode=html.slice(html.indexOf('let monthPosts='),html.indexOf('let types=new Map()'));
const counterNodes=new Map(['#total','#approved','#pending'].map(k=>[k,{}]));
new Function('posts','selectedMonth','$','approvalComplete','awaitingApproval',countersCode)([{date:'2026-10-01',status:'approved'},{date:'2026-10-02',status:''},{date:'2026-10-03',status:'rejected'},{date:'2026-10-04',deleted:true,status:'approved'},{date:'2026-11-01',status:'approved'}],'2026-10',k=>counterNodes.get(k),p=>p.status==='approved',p=>!p.status);
assert.equal(counterNodes.get('#total').textContent,3);assert.equal(counterNodes.get('#approved').textContent,1);assert.equal(counterNodes.get('#pending').textContent,1);
console.log('PASS: monthly counters retain total/approved/pending counts independently of card filters');
const raceGuard=html.match(/if\(requestId!==editorRequest\|\|!\$\('#modal'\)\.open\|\|current\?\.id!==p\.id\)return;/)[0];
const canApply=new Function('requestId','editorRequest','$','current','p',raceGuard+'return true;');
assert.equal(canApply(1,2,()=>({open:true}),{id:'B'},{id:'A'}),undefined);
assert.equal(canApply(1,1,()=>({open:false}),{id:'A'},{id:'A'}),undefined);
assert.equal(canApply(2,2,()=>({open:true}),{id:'B'},{id:'B'}),true);
assert(html.includes("$('#statusFilter').value='';$('#search').value='';categoryFilter=null;"));
console.log('PASS: stale/closed editor asset response discarded; successful import clears hidden status/search filters');

const closeCode=html.slice(html.indexOf('function editorSnapshot()'),html.indexOf('let editorRequest=0;'));
let prompts=0;const closeCurrent={title_bn:'Saved'};let form=[{id:'f-title_bn',value:'Saved'}];
const guard=new Function('$','current','confirm','t',"let editorBaseline=JSON.stringify([['f-title_bn','Saved']]);"+closeCode+'return shouldCloseEditor;')(()=>({querySelectorAll:()=>form}),closeCurrent,()=>{prompts++;return false},(bn,en)=>en);
assert.equal(guard(),true);form[0].value='Unsaved';assert.equal(guard(),false);assert.equal(guard(),false);assert.equal(prompts,2);assert.equal(closeCurrent.title_bn,'Saved');assert(html.includes("addEventListener('cancel',e=>{e.preventDefault();$('#close').onclick()})"));
console.log('PASS: unchanged editor closes; rejected discard keeps prompting without mutating data; Escape uses same guard');
let rt=(await (await call('/api/posts')).json()).find(p=>p.date.startsWith('2028-'));
const ru=await (await call('/api/upload/'+rt.id+'?name=audit.mp4&kind=reel&platform=Facebook',{method:'POST',headers:{'Content-Type':'video/mp4'},body:'audit'})).json();
rt=await (await call('/api/post/'+rt.id,{method:'PUT',body:JSON.stringify({...rt,reel:ru.key})})).json();
const rr=await call('/api/remove-asset',{method:'POST',body:JSON.stringify({postId:rt.id,key:ru.key})});assert.equal(rr.status,200);assert.equal((await rr.json()).post.reel,'');assert.equal((await call('/api/file?key='+encodeURIComponent(ru.key))).status,404);
console.log('PASS: removing selected reel clears saved reference and deletes the intended video');
const beforeOrphan=map.size;assert.equal((await call('/api/upload/nonexistent-post?name=x.png',{method:'POST',body:'x'})).status,404);assert.equal(map.size,beforeOrphan);
assert.equal((await call('/api/delete/'+rt.id,{method:'POST'})).status,200);const afterDeleted=map.size;assert.equal((await call('/api/upload/'+rt.id+'?name=x.png',{method:'POST',body:'x'})).status,404);assert.equal(map.size,afterDeleted);console.log('PASS: nonexistent/deleted posts reject uploads without orphan files');
const pdfCode=script.slice(script.indexOf('async function saveMonthlyPDF('),script.indexOf("$('#monthPrint').onclick="));let pdfBlob,downloadName,draws=[];
const context={font:'',fillStyle:'',strokeStyle:'',textBaseline:'',fillRect(){},strokeRect(x,y,w,h){assert(y+h<=1654)},fillText(v,x,y){draws.push({v,x,y});assert(y<1754)},measureText(v){return {width:Array.from(v).length*12}}};
const pdfDoc={fonts:{load:async()=>{},ready:Promise.resolve()},body:{append(){}},createElement(tag){return tag==='canvas'?{getContext:()=>context,toDataURL:()=> 'data:image/jpeg;base64,/9j/2Q=='}:{click(){downloadName=this.download},remove(){}}}};
const makePDF=new Function('document','t','URL','setTimeout',pdfCode+'return saveMonthlyPDF;')(pdfDoc,(b,e)=>e,{createObjectURL(blob){pdfBlob=blob;return 'blob:test'},revokeObjectURL(){}},()=>{});
await makePDF('2028-01',[{date:'2028-01-01',header:'LongHeader'.repeat(400),caption:'বাংলা ক্যাপশন '.repeat(30)}]);assert.equal(downloadName,'SpeedNet-Monthly-Summary-2028-01.pdf');const pdfBytes=new Uint8Array(await pdfBlob.arrayBuffer()),pdfText=new TextDecoder('latin1').decode(pdfBytes);assert(pdfText.startsWith('%PDF-1.4'));const pageCount=Number(pdfText.match(/\/Type \/Pages \/Count (\d+)/)[1]);assert(pageCount>1);const xref=Number(pdfText.match(/startxref\n(\d+)/)[1]);assert.equal(new TextDecoder().decode(pdfBytes.slice(xref,xref+4)),'xref');assert(draws.some(d=>d.v.includes('বাংলা')));console.log('PASS: PDF splits oversized rows/long words across pages and writes valid xref offset');
assert.equal((await call('/api/post/invalid-json',{method:'PUT',body:'{broken'})).status,400);
const loadCode=script.slice(script.indexOf('async function loadInitialContent()'),script.indexOf("const storedMonth="));
let loadAttempts=0;const testLoad=new Function('fetch','setContentLoadPercent',loadCode+'return loadInitialContent;')(async()=>{loadAttempts++;if(loadAttempts===1)throw Error('Offline');return new Response('{"progress":50}\n{"progress":100,"posts":[{"id":"test","date":"2026-11-01"}]}')},()=>{});
await assert.rejects(testLoad,/Offline/);assert.equal((await testLoad())[0].id,'test');
const initCode=script.slice(script.indexOf('async function initializeContent()'),script.indexOf('\ninitializeContent();'));
let initialAttempts=0,initialRenders=0;const fakeMonth={value:'2026-12'},fakeError={textContent:'old error',style:{}},fakeStatus={};
const initTest=new Function('loadInitialContent','$','render','fail','t','setContentLoadPercent',"let initialLoading=false,postsLoaded=false,posts=[],validStoredMonth=true,writeVersion=0,activeWrites=0,initialLoadError='';"+initCode+'return {initializeContent,getState:()=>({initialLoading,postsLoaded})}')(async()=>{initialAttempts++;if(initialAttempts===1)throw Error('offline');return [{date:'2026-11-01'}]},s=>s==='#month'?fakeMonth:s==='#error'?fakeError:fakeStatus,()=>initialRenders++,()=>{},(b,e)=>e,()=>{});
await initTest.initializeContent();assert.equal(initTest.getState().initialLoading,false);assert.equal(initTest.getState().postsLoaded,false);await initTest.initializeContent();assert.equal(initTest.getState().postsLoaded,true);assert.equal(fakeMonth.value,'2026-12');assert.equal(initialRenders,1);await initTest.initializeContent();assert.equal(initialAttempts,2);assert.equal(fakeError.style.display,'none');
console.log('PASS: invalid JSON returns 400; stream without trailing newline loads; failed initial load retries and preserves empty selected month');
let trashPost=await (await call('/api/post/trash-audit',{method:'PUT',body:JSON.stringify({date:'2029-01-03',title_bn:'Trash test',status:'',revision:0})})).json();let trashAsset=(await (await call('/api/upload/trash-audit?name=original.psd&kind=raw&date=2029-01-03',{method:'POST',body:'original bytes'})).json()).key;
assert.equal((await call('/api/remove-asset',{method:'POST',body:JSON.stringify({postId:'trash-audit',key:trashAsset})})).status,200);let trashData=await (await call('/api/trash')).json();let fileTrash=trashData.files.find(f=>f.originalKey===trashAsset);assert(fileTrash);assert.equal(fileTrash.name,'original.psd');assert(fileTrash.deletedAt);assert.equal((await call('/api/file?key='+encodeURIComponent(trashAsset))).status,404);
trashPost=await (await call('/api/delete/trash-audit',{method:'POST'})).json();trashData=await (await call('/api/trash')).json();assert(trashData.posts.some(p=>p.id==='trash-audit'&&p.deletedAt));assert.equal((await call('/api/restore-asset',{method:'POST',body:JSON.stringify({key:fileTrash.key})})).status,409);
trashPost=await (await call('/api/post/trash-audit',{method:'PUT',body:JSON.stringify({...trashPost,deleted:false})})).json();await call('/api/lock-month',{method:'POST',body:JSON.stringify({month:'2029-01'})});assert.equal((await call('/api/restore-asset',{method:'POST',body:JSON.stringify({key:fileTrash.key})})).status,423);await call('/api/unlock-month',{method:'POST',body:JSON.stringify({month:'2029-01'})});assert.equal((await call('/api/restore-asset',{method:'POST',body:JSON.stringify({key:fileTrash.key})})).status,200);assert.equal(await (await call('/api/file?key='+encodeURIComponent(trashAsset))).text(),'original bytes');assert(!(await (await call('/api/trash')).json()).files.some(f=>f.key===fileTrash.key));assert.equal((await call('/api/restore-asset',{method:'POST',body:JSON.stringify({key:fileTrash.key})})).status,404);
console.log('PASS: persistent Trash lists deleted posts/files, restores exact file bytes and original key, respects locks and parent deletion');
const trashEvents=(await (await call('/api/trash?progress=1')).text()).trim().split('\n').map(JSON.parse);assert.equal(trashEvents[0].progress,0);assert.equal(trashEvents.at(-1).progress,100);assert.equal(trashEvents.at(-1).done,true);let streamedTrash=trashEvents.flatMap(e=>e.posts||[]),plainTrash=await (await call('/api/trash')).json();assert.deepEqual(streamedTrash.map(p=>p.id).sort(),plainTrash.posts.map(p=>p.id).sort());
const streamSource=script.slice(script.indexOf('async function loadTrashStream('),script.indexOf("$('#trashOpen').onclick="));let received=[];const trashLoader=new Function('fetch',streamSource+'return loadTrashStream;')(async()=>new Response('{"progress":0}\n{"posts":[{"id":"deleted"}],"progress":100,"done":true}'));await trashLoader(undefined,e=>received.push(e));assert.equal(received.at(-1).posts[0].id,'deleted');const brokenTrashLoader=new Function('fetch',streamSource+'return loadTrashStream;')(async()=>new Response('{"progress":50}\n'));await assert.rejects(()=>brokenTrashLoader(undefined,()=>{}),/interrupted/);console.log('PASS: streamed Trash matches full list, supports final line without newline, rejects interrupted loading');
let bulkPost=await (await call('/api/post/purge-test',{method:'PUT',body:JSON.stringify({date:'2029-02-01',title_bn:'Purge audit',revision:0})})).json();let activePurge=await (await call('/api/trash-purge',{method:'POST',body:JSON.stringify({items:[{type:'Post',id:bulkPost.id}]})})).json();assert.equal(activePurge.removed.length,0);assert.equal(activePurge.errors.length,1);assert((await (await call('/api/posts')).json()).some(p=>p.id===bulkPost.id));
bulkPost=await (await call('/api/delete/'+bulkPost.id,{method:'POST'})).json();assert((await (await call('/api/trash')).json()).posts.some(p=>p.id===bulkPost.id));let bulkResult=await (await call('/api/trash-purge',{method:'POST',body:JSON.stringify({items:[{type:'Post',id:bulkPost.id}]})})).json();assert.deepEqual(bulkResult.removed,['Post:purge-test']);assert(!(await (await call('/api/trash')).json()).posts.some(p=>p.id===bulkPost.id));assert(!(await (await call('/api/posts')).json()).some(p=>p.id===bulkPost.id));assert.equal((await call('/api/restore-post',{method:'POST',body:JSON.stringify({id:bulkPost.id})})).status,409);assert.equal((await call('/api/post/'+bulkPost.id,{method:'PUT',body:JSON.stringify({...bulkPost,deleted:false,revision:bulkPost.revision+1})})).status,410);
let restoreTarget=await (await call('/api/delete/trash-audit',{method:'POST'})).json();let restoredByEndpoint=await (await call('/api/restore-post',{method:'POST',body:JSON.stringify({id:restoreTarget.id})})).json();assert.equal(restoredByEndpoint.title_bn,'Trash test');assert.equal(restoredByEndpoint.deleted,false);assert(!(await (await call('/api/trash')).json()).posts.some(p=>p.id===restoreTarget.id));
let postReads=0,originalGet=env.BUCKET.get;env.BUCKET.get=async function(k){if(k.startsWith('posts/'))postReads++;return originalGet.call(this,k)};await call('/api/trash');assert.equal(postReads,0);env.BUCKET.get=originalGet;console.log('PASS: indexed Trash avoids active-post reads; selected purge cannot delete active posts or restore purged records; restore uses full canonical content');

const offlineExportResponse=await call('/api/offline-export');assert.equal(offlineExportResponse.status,200);assert(offlineExportResponse.headers.get('Content-Disposition').includes('attachment'));const offlineSnapshot=await offlineExportResponse.text();assert(!offlineSnapshot.includes('__SN_LIVE_POSTS__'));assert(!offlineSnapshot.includes('__SN_SNAPSHOT__'));assert(offlineSnapshot.includes('window.OFFLINE_ASSETS.push('));const snapshotSeed=JSON.parse(offlineSnapshot.match(/const INITIAL_POSTS=(.*?);\n/)[1]);const liveSnapshot=await (await call('/api/posts')).json();assert.deepEqual(snapshotSeed.filter(p=>!p.deleted).map(p=>p.id).sort(),liveSnapshot.map(p=>p.id).sort());for(const part of offlineSnapshot.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))new Function(part[1]);assert(offlineSnapshot.includes('trash-title'));assert(offlineSnapshot.includes('day-moved'));console.log('PASS: offline export matches live post IDs, embeds file bytes, and all scripts parse');

const approvalPost={...(await (await call('/api/posts')).json()).find(post=>post.date.startsWith('2026-12')&&!post.deleted)};
assert.ok(approvalPost.id);
const changeApproval=(status,previousStatus,date=approvalPost.date)=>call('/api/post/'+approvalPost.id,{method:'PATCH',body:JSON.stringify({status,previousStatus,date})});
const oldApproval=approvalPost.status||'';
const newApproval=oldApproval==='approved'?'rejected':'approved';
const fastApproval=await changeApproval(newApproval,oldApproval);
assert.equal(fastApproval.status,200);
const approved=await fastApproval.json();
assert.equal(approved.status,newApproval);
assert.equal(approved.title_bn,approvalPost.title_bn);
assert.equal((await changeApproval(newApproval,oldApproval)).status,200);
assert.equal((await changeApproval('',oldApproval)).status,409);
assert.equal((await changeApproval(oldApproval,newApproval,'2026-12-01'===approvalPost.date?'2026-12-02':'2026-12-01')).status,409);
assert.equal((await changeApproval('invalid',newApproval)).status,400);
console.log('PASS approval-only save preserves post fields, supports repeat delivery and rejects stale or invalid changes');
const reloadedApproval=(await (await call('/api/posts?calendar=1')).json()).posts.find(post=>post.id===approvalPost.id);
assert.equal(reloadedApproval.status,newApproval);
assert.equal(reloadedApproval.postStage,approvalPost.postStage);
assert.ok(html.includes("approvalFallback?'Management approval':'Current post status'"));

const filterStart=html.indexOf('function approvalComplete(');
const filterEnd=html.indexOf('function cardDateControl(',filterStart);
const filterState={'#month':'2026-12','#date':'','#statusFilter':'approved','#search':''};
const filterPosts=[
 {id:'hidden-needle',date:'2026-12-01',title_bn:'Winter',status:'approved'},
 {date:'2026-12-02',caption_en:'Winter picnic',status:'rejected',postStage:'published'},
 {date:'2026-12-03',cat_en:'Winter posts',status:'',postStage:'published'}
];
const readFiltered=new Function('$','posts','categoryFilter',html.slice(filterStart,filterEnd)+';return filtered')(
 name=>({value:filterState[name]}),filterPosts,null);
assert.deepEqual(readFiltered().map(post=>post.date),['2026-12-01','2026-12-03']);
filterState['#statusFilter']='rejected';
assert.equal(readFiltered()[0].date,'2026-12-02');
filterState['#statusFilter']='';
filterState['#search']=' hidden-needle ';
assert.equal(readFiltered().length,0);
filterState['#search']=' WINTER ';
assert.equal(readFiltered().length,3);
console.log('PASS: explicitly rejected posts stay out of Approved and search uses visible content fields');

assert.equal(helpers.dateFromImport('November 2026'),'');
assert.equal(helpers.dateFromImport('2026-11-11 notes'),'');
assert.equal(helpers.dateFromImport('Wednesday, March 11, 2026'),'2026-03-11');
assert.equal(helpers.dateFromImport('February 30, 2026'),'');
const contentIndex=new Function(html.slice(html.indexOf('function importContentIndex()'),html.indexOf('async function commitOfficeImport()'))+';return importContentIndex')()();
const importedPost={date:'2026-11-12',title_bn:'ইন্টারনেট প্যাকেজ',caption_bn:'বাসার  ইন্টারনেট',prompt:'First prompt'};
contentIndex.add(importedPost);
assert.equal(contentIndex.has({...importedPost,caption_bn:'বাসার\nইন্টারনেট',prompt:'New prompt'}),true);
assert.equal(contentIndex.has({...importedPost,date:'2026-11-13'}),false);
assert.equal(contentIndex.has({...importedPost,caption_bn:'নতুন অফার'}),false);
console.log('PASS: strict date import and whitespace/prompt-insensitive duplicate detection on the same date');

const reviewRows=helpers.recordsFromTables([{name:'December',rows:[
  ['Header'],
  ['Date','Header','Caption','Prompt','Category'],
  Object.assign(['2026-02-30','Invalid date','Caption','','Brand'],{sourceRow:7}),
  Object.assign(['2026-12-03','','','Visual brief','Brand'],{sourceRow:9}),
  ['2026-12-04','Valid post','Caption','','Brand']
]}]);
assert.deepEqual(reviewRows.map(row=>[row.sourceRow,row.date]),[[7,''],[9,'2026-12-03'],[5,'2026-12-04']]);
assert.equal(reviewRows[1].title_bn??'','');
assert.equal(helpers.parseCSV('Date,Header,Caption,Prompt\n\n2026-12-01,Title,"First\nSecond",\n2026-12-02,Next,Caption,')[2].sourceRow,5);
const importCodeStart=html.indexOf('function importContentIndex()');
const importCodeEnd=html.indexOf("$('#officeCommit').onclick=commitOfficeImport;",importCodeStart);
const makeCommit=new Function('$','t','api','importRecords','posts','render','localStorage','importPercent','msg','importRowIssue','let importSaving=false,categoryFilter=null;'+html.slice(importCodeStart,importCodeEnd)+';return commitOfficeImport');
const importRows=['Locked','Valid','Duplicate'].map(title_bn=>({source:'December',sourceRow:3,date:'2026-12-04',title_bn,caption_bn:'Caption'}));
const fakeFields=new Map();
const getField=key=>{
  if(!fakeFields.has(key))fakeFields.set(key,{checked:key.startsWith('#import-check-'),parentElement:{querySelectorAll:()=>[]},close(){}});
  return fakeFields.get(key);
};
let locked=true, writes=[], imported=[];
const commit=makeCommit(getField,(bn,en)=>en,async (route,options)=>{
  if(route==='posts')return [importRows[2],...imported];
  const data=JSON.parse(options.body);
  assert(!Object.hasOwn(data,'sourceRow'));
  writes.push(data.title_bn);
  if(data.title_bn==='Locked'&&locked)throw Error('Month is locked');
  return data;
},importRows,imported,()=>{},{setItem(){}},()=>{},()=>{},()=>'');
await commit();
assert.deepEqual(writes,['Locked','Valid']);
assert.match(getField('#import-note-0').textContent,/Month is locked/);
assert.equal(getField('#import-note-1').textContent,'Saved');
assert.match(getField('#import-note-2').textContent,/Duplicate/);
assert.match(getField('#officeSummary').textContent,/1 saved · 1 duplicates · 1 failed/);
locked=false;
await commit();
assert.deepEqual(writes,['Locked','Valid','Locked']);
console.log('PASS: import finds real headers, preserves source rows and retries only failed rows');

const repeatedHeader=['Date','Header','Caption','Prompt'];
const repeatRows=helpers.recordsFromTables([{name:'Repeated headers',rows:[
  repeatedHeader,
  ['2026-12-01','First','Body',''],
  [' date ','HEADER','Caption','Prompt'],
  ['2026-12-02','Second','Body',''],
  ['bad-date','Header','Caption','Prompt']
]}]);
assert.deepEqual(repeatRows.map(row=>[row.sourceRow,row.date]),[[2,'2026-12-01'],[4,'2026-12-02'],[5,'']]);
assert.throws(()=>helpers.parseCSV('Date,Header,Caption\n\n2026-12-01,Hello,"Open\n2026-12-02,Next,Caption'),/Unclosed quote in row 3/);
const multiline=helpers.parseCSV('Date,Header,Caption\n2026-12-01,Hello,"First\n""Second"""\n2026-12-02,Next,Caption');
assert.equal(multiline[1][2],'First\n"Second"');
assert.equal(multiline[2].sourceRow,4);
console.log('PASS: repeated headers skipped, invalid dates still reviewable, unclosed CSV quotes rejected, valid multiline and escaped quotes preserved');

assert.throws(()=>helpers.parseCSV('Date,Header,Caption\n2026-12-01,Plan,"Quotes"stray'),/Invalid quote in row 2/);
assert.throws(()=>helpers.parseCSV('Date,Header,Caption\n2026-12-01,Plan,Before"quote"'),/Invalid quote in row 2/);
assert.deepEqual([...helpers.parseCSV('\uFEFFDate;Header;Caption\n2026-12-01;Plan;"with, comma; semicolon"')[1]],['2026-12-01','Plan','with, comma; semicolon']);
await env.BUCKET.put('month-state/2026-12',JSON.stringify({locked:true}));
await env.BUCKET.put('month-state/2026-10',JSON.stringify({unlocked:true}));
const lockBackup=await (await call('/api/offline-export')).text();
const exportedLocks=JSON.parse(lockBackup.match(/window\.OFFLINE_MONTH_LOCKS=([^;]+);/)[1]);
assert.equal(exportedLocks['2026-12'],true);
assert.equal(exportedLocks['2026-10'],false);
assert(!lockBackup.includes('__SN_SNAPSHOT__'));
assert.match(lockBackup,/sn-offline-month-state-[a-z0-9]+/);
console.log('PASS: malformed quotes rejected, semicolon CSV supported, explicit month locks and unlocks included in the offline snapshot');

for(const page of [html,lockBackup]){
  const body=page.slice(page.indexOf('function dateFromImport('),page.indexOf('function recordsFromTables('));
  const parseDate=new Function('$',body+';return dateFromImport')(()=>({value:'2026-12'}));
  assert.equal(parseDate('01/02/99'),'');
  assert.equal(parseDate('12345'),'');
  assert.equal(parseDate('46357',false,true),'2026-12-01');
  assert.match(page,/!isMonthLocked\(selectedMonth\)&&!posts.some/);
}
const offlineStart=lockBackup.indexOf('async function legacyApi(');
const offlineEnd=lockBackup.indexOf('const localUrls=',offlineStart);
const offlineApi=new Function('dbRead',lockBackup.slice(offlineStart,offlineEnd)+';return legacyApi')(
  async()=>[{id:'active',postId:'post-a'},{id:'trashed',postId:'post-a',trashed:true},{id:'other',postId:'post-b'}]
);
assert.deepEqual((await offlineApi('assets/post-a')).map(file=>file.id),['active']);
console.log('PASS: online/offline dates, empty locked month controls, and offline Trash file isolation');

const reelSelectionId = 'reel-selection-audit';
const reelSelection = await (await call('/api/post/'+reelSelectionId, {
  method:'PUT', body:JSON.stringify({date:'2029-11-01',title_bn:'Reel selection',revision:0})
})).json();
async function uploadAuditReel(name) {
  const result = await call('/api/upload/'+reelSelectionId+'?kind=reel&name='+name, {method:'POST',body:'video'});
  assert.equal(result.status,200);
  return (await result.json()).key;
}
const selectedReel = await uploadAuditReel('selected.mp4');
const savedSelection = await call('/api/post/'+reelSelectionId, {
  method:'PUT', body:JSON.stringify({...reelSelection,reel:selectedReel})
});
assert.equal(savedSelection.status,200);
await uploadAuditReel('second.mp4');
assert.equal((await (await call('/api/posts')).json()).find(post=>post.id===reelSelectionId).reel,selectedReel);
const selectionEvents = (await (await call('/api/posts?progress=1')).text()).trim().split('\n').map(JSON.parse);
assert.equal(selectionEvents.at(-1).posts.find(post=>post.id===reelSelectionId).reel,selectedReel);
assert.equal((await call('/api/delete/purge-test',{method:'POST'})).status,410);
assert(!(await (await call('/api/trash')).json()).posts.some(post=>post.id==='purge-test'));
const firstDelete = await (await call('/api/delete/'+reelSelectionId,{method:'POST'})).json();
const repeatedDelete = await (await call('/api/delete/'+reelSelectionId,{method:'POST'})).json();
assert.equal(repeatedDelete.revision,firstDelete.revision);
assert.equal(repeatedDelete.deletedAt,firstDelete.deletedAt);
console.log('PASS: selected reel survives multiple uploads and duplicate deletes preserve Trash state');

for (const page of [html, offlineSnapshot]) {
  const helpersStart = page.indexOf('function calendarGridDate(');
  const helpersEnd = page.indexOf('function openThemedPicker(', helpersStart);
  const {calendarGridDate,shiftCalendarView} = new Function(
    page.slice(helpersStart, helpersEnd)+'return {calendarGridDate,shiftCalendarView}'
  )();
  assert.equal(calendarGridDate(1,1,1).getUTCDay(),1);
  assert.equal(calendarGridDate(4,3,0).getUTCDate(),29);
  assert.equal(calendarGridDate(1900,3,0).getUTCDate(),28);
  assert.deepEqual(shiftCalendarView(1,1,-1,false),[1,1]);
  assert.deepEqual(shiftCalendarView(9999,12,1,false),[9999,12]);
  assert.deepEqual(shiftCalendarView(1,6,-1,true),[1,6]);
  assert.deepEqual(shiftCalendarView(9999,6,1,true),[9999,6]);
  assert.deepEqual(shiftCalendarView(2026,12,1,false),[2027,1]);
}
console.log('PASS: online and offline calendars handle early years, leap days and navigation bounds');
