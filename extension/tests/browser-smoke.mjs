/* Optional local Chrome smoke test. Isolated temporary profile and loopback fixture only. */
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {getFormMapping} from '@mca-autopilot/schemas';
const base=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'mca-browser-test-'));
const html=await readFile(join(base,'test-form/dir12-mock.html'),'utf8');
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(html)});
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
 const v=r.result.value;console.log('Real browser handshake:',JSON.stringify(v));if(v?.version!=='0.1.4'||v.scripting!=='function'||!v.ping?.ok||v.ping.version!=='0.1.4'||v.ping.controls<1)throw Error('Handshake check failed');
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
} catch(e) { console.error('Chrome browser test failed:',e.message);process.exitCode=1; }
finally {child.kill('SIGTERM');server.close();await sleep(800);await rm(dir,{recursive:true,force:true}).catch(()=>{});}
