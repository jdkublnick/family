(async()=>{
'use strict';
const start=new URL('./',location.href), filename=location.pathname.split('/').pop()||'index.html';
const session='family.v1.'+start.pathname, slot=document.querySelector('meta[name="archive"]').content;
const form=document.getElementById('entry'),input=document.getElementById('access'),button=document.getElementById('open'),status=document.getElementById('status'),welcome=document.getElementById('welcome');
const parse=value=>(String(value).trim().split('#open=').pop().split('&')[0]).trim();
let fromLink='',to='',stored='';
if(location.hash.startsWith('#open=')){
 const fragment=new URLSearchParams(location.hash.slice(1));fromLink=fragment.get('open');
 to=fragment.get('view')||'';
 history.replaceState(null,'',location.pathname+(/^[a-zA-Z0-9_-]{1,100}$/.test(to)?'#'+to:''))
}
try{stored=sessionStorage.getItem(session)||''}catch{}
function report(msg,bad=false){status.className=bad?'error':'';status.textContent=msg}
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
async function open(value){
 const code=parse(value);
 if(!/^[0-9A-Za-z_-]{43}$/.test(code)){input.value='';form.hidden=false;return report('Paste the complete private link or access code from your family.',true)}
 button.disabled=true;form.hidden=true;welcome.hidden=true;report('Opening your family archive…');
 let phase=0;
 try{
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
  try{sessionStorage.setItem(session,code)}catch{}
  phase=2;
  input.value='';
  const live=new URL(start);
  live.hash='open='+code;
  let closed=false;
  function lock(){
   closed=true;
   try{sessionStorage.removeItem(session)}catch{}
   navigator.serviceWorker.controller?.postMessage({op:'close'});
   location.replace(start.href)
  }
  async function share(){
   const link=live.href;
   try{await navigator.clipboard.writeText(link);document.getElementById('private-link').textContent='Private family link copied ✓'}
   catch{window.prompt('Copy the family link. Anyone with it can view the full archive.',link)}
  }
  document.open();document.write(html);document.close();
  navigator.serviceWorker.addEventListener('message',e=>{
   if(e.data?.op==='restore'&&e.source?.scriptURL===new URL('worker.js',start).href)e.ports[0]?.postMessage(closed?null:context)
  });
  window.familyAccess={lock,share};
  window.addEventListener('pageshow',ev=>{
   if(!ev.persisted)return;
   try{if(!sessionStorage.getItem(session))lock()}catch{}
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
   report('That code did not open the archive. Copy the full link from your family and try again.',true)
  }else{
   report(e.message==='browser'?'Open this link in Safari, Chrome, Firefox or Edge.':'The archive could not load. Check your connection, then try the family link again in a regular browser tab.',true)
  }
  button.disabled=false;form.hidden=false;input.value='';input.focus();
 }
}
form.addEventListener('submit',ev=>{ev.preventDefault();open(input.value)});
window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#open='))location.reload()});
if(fromLink||stored)await open(fromLink||stored);
})();

