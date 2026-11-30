'use strict';
const PREFIX='bizhar-bingo:'+self.registration.scope+':';
const CACHE=PREFIX+'05e2669be145fb';
const shell=['./','./index.html','./style.css','./config.js','./game-core.js','./rooms.js','./voice.js','./drum.js','./script.js','./manifest.webmanifest','./assets/bingo-cage.webp','./assets/icon-48.png','./assets/icon-180.png','./assets/icon-192.png','./assets/icon-512.png','./assets/arabic-regular.woff','./assets/arabic-bold.woff'];
const paths=new Set(shell.map(p=>new URL(p,self.registration.scope).pathname));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);await cache.addAll(shell.map(p=>new Request(new URL(p,self.registration.scope),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==CACHE)await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||!paths.has(url.pathname))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    if(req.mode==='navigate')return await cache.match(new URL('index.html',self.registration.scope))||fetch(req);
    return await cache.match(req,{ignoreSearch:true})||fetch(req);
  })());
});
