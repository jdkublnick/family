'use strict';
const home=self.registration.scope;
const sessions=new Map(), requested=new Map();
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
 if(!event.source?.url.startsWith(home))return;
 if(event.data?.op==='close'){sessions.delete(event.source.id);return}
 if(event.data?.op!=='connect')return;
 sessions.set(event.source.id,event.data.context);
 event.ports[0].postMessage(true);
 event.waitUntil(self.clients.matchAll().then(clients=>{
   const alive=new Set(clients.map(c=>c.id));for(const id of sessions.keys())if(!alive.has(id))sessions.delete(id)
 }));
});
async function resume(id){
 if(sessions.has(id))return sessions.get(id);
 if(requested.has(id))return requested.get(id);
 const op=(async()=>{
  const tab=id&&await self.clients.get(id);if(!tab?.url.startsWith(home))throw Error('no tab');
  const ctx=await new Promise((resolve,reject)=>{
   const ch=new MessageChannel(),timer=setTimeout(()=>reject(Error('no connection')),6500);
   ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();resolve(e.data)};
   tab.postMessage({op:'restore'},[ch.port2])
  });if(!ctx)throw Error('locked');sessions.set(id,ctx);return ctx
 })();
 requested.set(id,op);
 try{return await op}finally{requested.delete(id)}
}
const pending=new Map();
async function read(item,name,key,id){
 const k=id+'|'+item.path;
 if(pending.has(k))return pending.get(k);
 const task=(async()=>{
  let last;
  for(let attempt=0;attempt<3;attempt++){
   try{
    const response=await fetch(new URL(item.path,home),{referrerPolicy:'no-referrer',cache:attempt?'reload':'force-cache'});
    if(!response.ok)throw Error('unavailable');
    const raw=new Uint8Array(await response.arrayBuffer());
    return await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.subarray(0,12),additionalData:new TextEncoder().encode(name)},key,raw.subarray(12))
   }catch(e){last=e;if(attempt<2)await new Promise(r=>setTimeout(r,420*(1+attempt)))}
  }
  throw last
 })();
 pending.set(k,task);
 try{return await task}finally{pending.delete(k)}
}
async function asset(e,name){
 try{
 const {files,key}=await resume(e.clientId);
 const item=files[name];if(!item)return new Response('Missing document',{status:404});
 const content=await read(item,name,key,e.clientId);
 const headers={'Cache-Control':'private, no-store','Content-Type':item.type,'Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'},size=content.byteLength;
 const match=/^bytes=(\d*)-(\d*)$/.exec(e.request.headers.get('range')||'');
 if(match){
  const a=match[1]?+match[1]:Math.max(0,size-Number(match[2])),b=match[1]&&match[2]?Math.min(size-1,+match[2]):size-1;
  if(a>b||a>=size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  return new Response(content.slice(a,b+1),{status:206,headers:{...headers,'Content-Range':`bytes ${a}-${b}/${size}`,'Content-Length':b-a+1}})
 }
 return new Response(content,{headers:{...headers,'Content-Length':size}})
 }catch{return new Response('Reopen the private family link to view this document.',{status:403})}
}
self.addEventListener('fetch',e=>{
 const url=e.request.url;if(!url.startsWith(home)||e.request.method!=='GET')return;
 const name=decodeURIComponent(url.slice(home.length).split('?')[0]);
 if(/^[^/]+\.(?:jpg|png|mp4|pdf)$/i.test(name))e.respondWith(asset(e,name))
})
