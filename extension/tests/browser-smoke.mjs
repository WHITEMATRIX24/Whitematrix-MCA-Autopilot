/* Optional local Chrome smoke test. Isolated temporary profile and loopback fixture only. */
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {getFormMapping} from '@mca-autopilot/schemas';
import {fillAoc4Draft} from '../src/content/aoc4.ts';
const base=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'mca-browser-test-'));
const html=await readFile(join(base,'test-form/dir12-mock.html'),'utf8');
const aoc4=await readFile(join(base,'test-form/aoc4-mock.html'),'utf8');
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(req.url==='/aoc4-mock.html' ? aoc4 : html)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/dir12-mock.html';
const child=spawn(process.env.CHROME_BINARY||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--disable-background-networking','--remote-debugging-pipe','--enable-unsafe-extension-debugging','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let buffer='',id=0;const pending=new Map();
child.stdio[4].on('data',chunk=>{buffer+=chunk.toString();let i;while((i=buffer.indexOf('\0'))>=0){const raw=buffer.slice(0,i);buffer=buffer.slice(i+1);if(!raw)continue;const msg=JSON.parse(raw);const p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(Error(JSON.stringify(msg.error))):p.resolve(msg.result);}}});
function cdp(method,params={},sessionId){return new Promise((resolve,reject)=>{const current=++id;const timer=setTimeout(()=>{pending.delete(current);reject(Error(method+' timed out'))},7000);pending.set(current,{resolve,reject,timer});child.stdio[3].write(JSON.stringify({id:current,method,params,...(sessionId?{sessionId}:{})})+'\0');});}
try {
 const load=await cdp('Extensions.loadUnpacked',{path:resolve(base,'dist')});
 const target=await cdp('Target.createTarget',{url});
 let worker;
 for(let i=0;i<16;i++){const r=await cdp('Target.getTargets');worker=r.targetInfos.find(t=>t.type==='service_worker'&&t.url.startsWith('chrome-extension://'+load.id+'/'));if(worker)break;await sleep(250);}
 if(!worker)throw Error('Extension service worker not found');
 const {sessionId}=await cdp('Target.attachToTarget',{targetId:worker.targetId,flatten:true});
 const expr=`(async()=>{let tab,ping,err;for(let i=0;i<20;i++){try{tab=(await chrome.tabs.query({url:${JSON.stringify(url)}}))[0];if(!tab)throw Error('Fixture tab not found');ping=await chrome.tabs.sendMessage(tab.id,{type:'MCA_PING'},{frameId:0});break}catch(e){err=e.message;await new Promise(r=>setTimeout(r,250));}}if(!ping&&tab){try{await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},files:['content.js']});ping=await chrome.tabs.sendMessage(tab.id,{type:'MCA_PING'},{frameId:0});}catch(e){err=e.message;}}return {version:chrome.runtime.getManifest().version,scripting:typeof chrome.scripting?.executeScript,ping,err}})()`;
 const r=await cdp('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true},sessionId);
 const v=r.result.value;console.log('Real browser handshake:',JSON.stringify(v));if(v?.version!=='0.1.6'||v.scripting!=='function'||!v.ping?.ok||v.ping.version!=='0.1.6'||v.ping.controls<1)throw Error('Handshake check failed');
 console.log('Chrome extension browser handshake PASS.');
 const pageTarget=await cdp('Target.attachToTarget',{targetId:target.targetId,flatten:true});
 const values={cin:'U72900MH2020PTC000001',companyName:'Placeholder Tech Solutions Private Limited',eventType:'Appointment',din:'00000001',directorName:'Sample Director Name',designation:'Additional Director',effectiveDate:'2026-12-01',directorEmail:'director@placeholder.example'};
 const payload={type:'FILL_MCA_FORM',url,cin:values.cin,formType:'DIR-12',formVersion:'2026.1',synthetic:true,fields:getFormMapping('DIR-12','2026.1').fields,verifiedValues:values};
 const sendFill=()=> cdp('Runtime.evaluate',{expression:`(async()=>{const tab=(await chrome.tabs.query({url:${JSON.stringify(url)}}))[0];return chrome.tabs.sendMessage(tab.id,${JSON.stringify(payload)},{frameId:0})})()`,awaitPromise:true,returnByValue:true},sessionId);
 const evaluate=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true},pageTarget.sessionId)).result.value;
 if(await evaluate("document.querySelector('#cin').value")!=='')throw Error('Expected blank CIN');
 await evaluate("document.querySelector('#cin').value='U72900MH2020PTC000002'");
 if((await sendFill()).result.value?.ok!==false || await evaluate("document.querySelector('#companyName').value")!=='')throw Error('Mismatched CIN accepted');
 console.log('Mismatched CIN rejected.');
 await evaluate("document.querySelector('#cin').value=''");
 const fill=await sendFill();
 const report=fill.result.value;console.log('Fixture fill report:',JSON.stringify(report));
 if(!report?.ok||report.report.filled.length!==8||report.report.unmatched.length!==0||report.report.ambiguous.length!==0)throw Error('Fixture fill report did not match expected fields');
 const check=await cdp('Runtime.evaluate',{expression:`Object.fromEntries(['cin','companyName','din','directorName','directorEmail','captchaInput','otpInput','dscPassword'].map(id=>[id,document.getElementById(id)?.value]))`,returnByValue:true},pageTarget.sessionId);
 const actual=check.result.value;for(const key of ['cin','companyName','din','directorName','directorEmail'])if(actual[key]!==values[key])throw Error('Fixture value mismatch: '+key);
 for(const key of ['captchaInput','otpInput','dscPassword'])if(actual[key]!=='')throw Error('Sensitive field changed: '+key);
 console.log('Real browser local autofill PASS; sensitive fields unchanged.');
 const aocUrl=new URL('/aoc4-mock.html',url).href;
 const aocTab=await cdp('Target.createTarget',{url:aocUrl});
 const approval={filingId:'fixture',revision:1,datasetHash:'a'.repeat(64),cin:values.cin,year:'2025-26',sample:true,
   fields:[[7,'2025-04-01'],[8,'2026-03-31'],[6,'audit@example.test'],[10,'Adopted'],[31,'Yes'],[32,'2026-09-25'],[34,'No']]
     .map(([id,value])=>({id,value}))};
 const request={approved:approval,url:aocUrl,mode:'extension'};
 const aocFill=await cdp('Runtime.evaluate',{expression:`(async()=>{
   const tab=(await chrome.tabs.query({url:${JSON.stringify(aocUrl)}}))[0];
   const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id,frameIds:[0]},func:${fillAoc4Draft.toString()},args:[${JSON.stringify(request)}]});
   return frame.result;
 })()`,awaitPromise:true,returnByValue:true},sessionId);
 if(!aocFill.result.value || aocFill.result.value.filter(x=>x.status==='filled').length!==5) throw Error('AOC-4 direct injection did not match the fixture');
 const aocSession=await cdp('Target.attachToTarget',{targetId:aocTab.targetId,flatten:true});
 const filledDraft=await cdp('Runtime.evaluate',{expression:`({email:document.querySelector('#email').value,nature:document.querySelector('#nature').value,agm:document.querySelector('[name=agm]:checked').value,extension:document.querySelector('[name=extension]:checked').value,submitted:document.body.dataset.submitted})`,returnByValue:true},aocSession.sessionId);
 const filled=filledDraft.result.value;
 if(filled.email!=='audit@example.test'||filled.nature!=='adopted'||filled.agm!=='Y'||filled.extension!=='N'||filled.submitted)throw Error('AOC-4 extension did not leave the expected draft for review');
 console.log('Real Chrome extension AOC-4 fixture PASS.');
 if (process.env.MCA_CHECK_LOCAL_PILOT === '1') {
   const pilotUrl='http://127.0.0.1:4188/employee/review';
   const pilot=await cdp('Target.createTarget',{url:pilotUrl});
   const pilotSession=(await cdp('Target.attachToTarget',{targetId:pilot.targetId,flatten:true})).sessionId;
   for(let i=0;i<20;i++){
     const state=await cdp('Runtime.evaluate',{expression:'location.origin',returnByValue:true},pilotSession)
       .catch(()=>null);
     if(state?.result.value==='http://127.0.0.1:4188') break;
     await sleep(100);
   }
   const signedIn=await cdp('Runtime.evaluate',{expression:`(async()=>{
     sessionStorage.setItem('mca-session',JSON.stringify({workspace:'employee',name:'extension-test'}));
     const response=await fetch('/api/v1/companies',{headers:{Authorization:'Bearer local-pilot-employee'}});
     if(!response.ok) return false;
     const {companies}=await response.json();
     const target=companies.find(c=>c.id);
     if(!target)return false;
     sessionStorage.setItem('mca-employee-filing',JSON.stringify({company:target.id,year:'2025-26'}));
     history.replaceState(null,'',${JSON.stringify(pilotUrl)});
     return true;
   })()`,awaitPromise:true,returnByValue:true},pilotSession);
   if(!signedIn.result.value)throw Error('The pilot Employee session was not available.');
   await sleep(250);
   await cdp('Network.deleteCookies', {name:'mca_pilot_session',domain:'127.0.0.1',path:'/api/v1'}, pilotSession);
   const popup=await cdp('Target.createTarget',{url:'chrome-extension://'+load.id+'/popup.html'});
   const popupSession=(await cdp('Target.attachToTarget',{targetId:popup.targetId,flatten:true})).sessionId;
   let connected=false;
   for(let i=0;i<30;i++){
     const result=await cdp('Runtime.evaluate',{expression:`document.querySelector('.connection.online')?.textContent === 'Connected' && document.querySelector('select[aria-label="Client company"]')?.options.length > 0`,returnByValue:true},popupSession)
       .catch(()=>null);
     if(result?.result.value){connected=true;break;}
     await sleep(200);
   }
   if(!connected){
     const result=await cdp('Runtime.evaluate',{expression:`document.querySelector('[role="alert"]')?.textContent`,returnByValue:true},popupSession);
     throw Error('Extension did not connect to the pilot: '+String(result.result.value??'timeout'));
   }
   console.log('Chrome extension renewed the expired Employee pilot cookie and connected on port 4188.');
 }
} catch(e) { console.error('Chrome browser test failed:',e.message);process.exitCode=1; }
finally {child.kill('SIGTERM');server.close();await sleep(800);await rm(dir,{recursive:true,force:true}).catch(()=>{});}
