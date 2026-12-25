(async()=>{
'use strict';
const start=new URL('./',location.href),filename=location.pathname.split('/').pop()||'index.html';
const session='family.tab.v2.'+start.pathname,enrollment='family.invite.v2.'+start.pathname,legacy='family.v1.'+start.pathname;
const slot=document.querySelector('meta[name="archive"]').content;
const $=id=>document.getElementById(id);
const form=$('entry'),input=$('access'),button=$('open'),status=$('status'),welcome=$('welcome'),remember=$('remember');
const valid=x=>typeof x==='string'&&/^[\w-]{102}$/.test(x);
const original=x=>typeof x==='string'&&/^[\w-]{43}$/.test(x);
const bytes=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((x.length+3)%4)),c=>c.charCodeAt(0));
const encode=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const utf=s=>new TextEncoder().encode(s);
const pending=session+'.pending';
let invite='',old='',saved='',tab=null,fromLink=false;
try{saved=localStorage.getItem(enrollment)||''}catch{remember.checked=false;remember.disabled=true}
if(!valid(saved))saved='';
try{
 old=sessionStorage.getItem(legacy)||'';
 invite=sessionStorage.getItem(pending)||'';
 if(!valid(invite))invite='';
 tab=JSON.parse(sessionStorage.getItem(session)||'null')
}catch{}
function report(msg,bad=false){status.className=bad?'error':'';status.textContent=msg}
const hasLink=()=>/^#(?:invite|open)=/.test(location.hash);
function receive(fragment){
 const p=new URLSearchParams(fragment.slice(1));
 const token=p.get('invite')||'',prior=p.get('open')||'';
 if(!valid(token)&&!original(prior))return false;
 invite=valid(token)?token:'';old=invite?'':prior;fromLink=true;
 try{if(invite)sessionStorage.setItem(pending,invite);else sessionStorage.removeItem(pending)}catch{}
 return true
}
if(hasLink()){
 const view=new URLSearchParams(location.hash.slice(1)).get('view')||'';
 const ok=receive(location.hash);
 history.replaceState(null,'',location.pathname+location.search+(/^[a-zA-Z0-9_-]{1,100}$/.test(view)?'#'+view:''));
 tab=null;
 try{sessionStorage.removeItem(session)}catch{}
 if(!ok)report('That invitation is incomplete. Open the original family link again.',true)
}
if(!fromLink&&!invite&&saved){invite=saved;old=''}
function promptCode(){
 const ready=valid(invite)||original(old);
 welcome.textContent=ready?'Enter your family access code.':'On a new browser, open your private family link first.';
 $('forget').hidden=!saved;
 $('trust').hidden=!!saved&&saved===invite;
 $('help').hidden=ready;
 $('paste').open=false;
 form.hidden=false;welcome.hidden=false;button.disabled=false;
}
async function stretch(pass,salt,algo,uses){
 const source=await crypto.subtle.importKey('raw',utf(pass),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,hash:'SHA-256',iterations:600000},source,algo,false,uses)
}
const packetOpts=iv=>({name:'AES-GCM',iv,additionalData:utf('family/invitation/1')});
async function resolveCode(password){
 if(invite){
  const b=bytes(invite);
  const key=await stretch(password,b.slice(0,16),{name:'AES-GCM',length:256},['decrypt']);
  const value=await crypto.subtle.decrypt(packetOpts(b.slice(16,28)),key,b.slice(28));
  return encode(value)
 }
 const check=bytes(document.querySelector('meta[name="invitation-check"]').content),raw=bytes(old);
 const tag=await stretch(password,check.slice(0,16),{name:'HMAC',hash:'SHA-256',length:256},['verify']);
 if(!await crypto.subtle.verify('HMAC',tag,check.slice(16),raw))throw new DOMException('Invalid','OperationError');
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const key=await stretch(password,salt,{name:'AES-GCM',length:256},['encrypt']);
 const sealed=await crypto.subtle.encrypt(packetOpts(iv),key,raw);
 invite=encode([...salt,...iv,...new Uint8Array(sealed)]);
 const value=old;old='';raw.fill(0);return value
}

function channel(sw,context){
 return new Promise((res,rej)=>{
  const ports=new MessageChannel(),timer=setTimeout(()=>rej(Error('connection')),8500);
  ports.port1.onmessage=()=>{clearTimeout(timer);ports.port1.close();res()};
  sw.postMessage({op:'connect',context},[ports.port2])
 })
}
async function worker(){
 if(!('serviceWorker' in navigator))throw Error('browser');
 const sw=navigator.serviceWorker;
 await sw.register('./worker.js',{scope:'./',updateViaCache:'none'});
 await Promise.race([sw.ready,new Promise((_,no)=>setTimeout(()=>no(Error('not ready')),14000))]);
 if(!sw.controller||sw.controller.scriptURL!==new URL('worker.js',start).href)await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('timeout')),7000);
  const check=()=>{if(sw.controller?.scriptURL===new URL('worker.js',start).href){clearTimeout(t);sw.removeEventListener('controllerchange',check);resolve()}};
  sw.addEventListener('controllerchange',check);check()
 });
 return sw.controller
}
async function open(password,resume=''){
 if(button.disabled)return;
 if(!invite&&!original(old)&&!resume){
  input.value='';$('paste').open=true;$('linkfield').focus();
  return report('Open your private invitation first or paste it below.',true)
 }
 button.disabled=true;form.hidden=true;welcome.hidden=true;report('Opening your family archive…');
 let phase=0;
 try{
  const code=resume||await resolveCode(password);
  if(!original(code))throw new DOMException('Invalid','OperationError');
  const b=Uint8Array.from(atob(code.replace(/-/g,'+').replace(/_/g,'/')+'='),x=>x.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',b,'AES-GCM',false,['decrypt']);b.fill(0);
  async function decrypt(path,name){
   const response=await fetch(path,{referrerPolicy:'no-referrer',cache:'force-cache'});
   if(!response.ok)throw Error('file');
   const raw=new Uint8Array(await response.arrayBuffer());
   const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.subarray(0,12),additionalData:new TextEncoder().encode(name)},key,raw.subarray(12));
   if(name.endsWith('.html'))return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text();return new TextDecoder().decode(data)
  }
  const files=JSON.parse(await decrypt(slot,'catalogue'));
  phase=1;
  const context={files,key};
  const [html,sw]=await Promise.all([decrypt(files[filename].path,filename),worker()]);
  await channel(sw,context);
  try{sessionStorage.removeItem(legacy);sessionStorage.removeItem(pending);sessionStorage.setItem(session,JSON.stringify({code,invite}))}catch{}
  if(!resume&&remember.checked){try{localStorage.setItem(enrollment,invite)}catch{}}
  const trusted=(()=>{try{return localStorage.getItem(enrollment)===invite}catch{return false}})();
  phase=2;
  input.value='';
  const live=new URL(start);
  live.search='?access=2';live.hash='invite='+invite;
  let closed=false;
  function lock(){
   closed=true;
   try{sessionStorage.removeItem(session)}catch{}
   navigator.serviceWorker.controller?.postMessage({op:'close'});
   location.replace(start.href+'?access=2')
  }
  async function share(){
   const link=live.href;
   try{await navigator.clipboard.writeText(link);document.getElementById('private-link').textContent='Private family link copied ✓'}
   catch{window.prompt('Copy the family link. Share the access code separately.',link)}
  }
  document.open();document.write(html);document.close();
  navigator.serviceWorker.addEventListener('message',e=>{
   if(e.data?.op==='restore'&&e.source?.scriptURL===new URL('worker.js',start).href)e.ports[0]?.postMessage(closed?null:context)
  });
  window.familyAccess={lock,share};
  window.addEventListener('hashchange',()=>{if(hasLink())location.reload()});
  window.addEventListener('storage',e=>{if(trusted&&e.key===enrollment&&!e.newValue)lock()});
  window.addEventListener('pageshow',ev=>{
   if(!ev.persisted)return;
   try{if(!sessionStorage.getItem(session)||(trusted&&localStorage.getItem(enrollment)!==invite))lock()}catch{}
  });
  document.addEventListener('click',async ev=>{
   const a=ev.target.closest?.('a[href]');if(!a||ev.defaultPrevented||!a.href.startsWith(start.href))return;
   const name=new URL(a.href).pathname.split('/').pop();
   if(name.endsWith('.html'))a.removeAttribute('target');
   if(!files[name]||!/\.(pdf|mp4|jpg|png)$/i.test(name))return;
   ev.preventDefault();
   const download=a.hasAttribute('download'),tab=download?null:window.open('about:blank','_blank');
   if(tab){tab.opener=null;tab.document.title='Family archive';tab.document.body.textContent='Opening the file…'}
   try{
    const r=await fetch(a.href);
    if(!r.ok)throw Error();
    const file=URL.createObjectURL(await r.blob());
    if(tab)tab.location.replace(file);
    else{const el=document.createElement('a');el.href=file;el.download=a.download||name;document.body.appendChild(el);el.click();el.remove()}
    setTimeout(()=>URL.revokeObjectURL(file),180000)
   }catch{tab?.close();alert('This file could not open. Check your connection and try again.')}
  },true)
 }catch(e){
  if(phase===2){location.reload();return}
  if(!phase&&e.name==='OperationError'){
   welcome.hidden=false;
   report('That code didn’t match. Check the spelling and try again.',true)
  }else{
   report(e.message==='browser'?'Open this link in Safari, Chrome, Firefox or Edge.':'The archive could not load. Check your connection, then try the family link again in a regular browser tab.',true)
  }
  if(resume){try{sessionStorage.removeItem(session)}catch{}}
  input.value='';promptCode();input.focus();
 }
}
$('forget').addEventListener('click',()=>{
 try{localStorage.removeItem(enrollment);sessionStorage.removeItem(pending);sessionStorage.removeItem(legacy);sessionStorage.removeItem(session)}catch{}
 saved=invite=old='';input.value='';$('linkfield').value='';promptCode();report('Invitation removed from this browser.')
});
function useInvitation(text){
 try{
  const url=new URL(text.trim());
  if(url.origin!==start.origin||!url.pathname.startsWith(start.pathname)||!receive(url.hash))throw Error();
  $('linkfield').value='';promptCode();report('Invitation ready. Enter your family code.');input.focus()
 }catch{
  report('Paste the complete private link from your family.',true)
 }
}
$('useLink').addEventListener('click',()=>useInvitation($('linkfield').value));
$('linkfield').addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();useInvitation(ev.target.value)}});
form.addEventListener('submit',ev=>{
 ev.preventDefault();
 const value=input.value.trim();input.value='';
 if(/^https?:/.test(value))useInvitation(value);
 else if(value)open(value)
});
window.addEventListener('hashchange',()=>{if(hasLink())location.reload()});
promptCode();
if(original(tab?.code)&&valid(tab?.invite)){invite=tab.invite;await open('',tab.code)}
})();
