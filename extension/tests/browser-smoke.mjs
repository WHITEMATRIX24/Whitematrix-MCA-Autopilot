/* Optional local Chrome smoke test. Isolated temporary profile and loopback fixture only. */
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
const base=fileURLToPath(new URL('../',import.meta.url));
const dir=await mkdtemp(join(tmpdir(),'mca-browser-test-'));
const html=await readFile(join(base,'test-form/aoc4-mock.html'),'utf8');
const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(html)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/aoc4-mock.html';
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
 const v=r.result.value;console.log('Real browser handshake:',JSON.stringify(v));if(v?.version!=='0.2.0'||v.scripting!=='function'||!v.ping?.ok||v.ping.version!=='0.2.0'||v.ping.controls<1)throw Error('Handshake check failed');
 console.log('Chrome extension browser handshake PASS.');
 const pageTarget=await cdp('Target.attachToTarget',{targetId:target.targetId,flatten:true});
 const cin='U72900MH2020PTC000001';
 const inPage=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true},pageTarget.sessionId)).result.value;
 await inPage(`document.querySelector('[name=CINofCompany]').value='${cin}'`);
 const approved=(id,selectedValue)=>({id,label:String(id),status:'approved',selectedValue,candidates:[]});
 const aoc4Message={type:'FILL_AOC4',url,snapshot:{companyName:'Placeholder Tech Solutions Private Limited',companyCin:cin,financialYear:'2025-26',formType:'AOC-4',formVersion:'v3-2025.07',fields:[approved(7,'2025-04-01'),approved(8,'2026-03-31'),approved(3,'7'),approved(78,'1000')]}};
 const send=async message=>(await cdp('Runtime.evaluate',{expression:`(async()=>{const tab=(await chrome.tabs.query({url:${JSON.stringify(url)}}))[0];return chrome.tabs.sendMessage(tab.id,${JSON.stringify(message)},{frameId:0})})()`,awaitPromise:true,returnByValue:true},sessionId)).result.value;
 const other=await send({...aoc4Message,snapshot:{...aoc4Message.snapshot,companyCin:'U72900MH2020PTC000002'}});
 if(other?.ok!==false||await inPage("document.querySelector('[name=numberOfMembers]').value")!=='')throw Error('Another company was accepted');
 const aoc4=await send(aoc4Message);
 console.log('AOC-4 fill report:',JSON.stringify(aoc4));
 if(!aoc4?.ok||aoc4.report.filled.length!==3||aoc4.report.notOnPage.length!==1||await inPage("document.querySelector('[name=numberOfMembers]').value")!=='7')throw Error('AOC-4 fill did not match');
 console.log('Real browser AOC-4 autofill PASS.');
} catch(e) { console.error('Chrome browser test failed:',e.message);process.exitCode=1; }
finally {child.kill('SIGTERM');server.close();await sleep(800);await rm(dir,{recursive:true,force:true}).catch(()=>{});}
