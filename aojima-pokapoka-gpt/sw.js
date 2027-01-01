"use strict";
const prefix="aojima-pokapoka-gpt-";
const release="1.2.0";
const version=prefix+release;
const files=["./","./index.html","./style.css","./app.js","./economy.js","./art.js","./game.js","./sun.svg","./icon-192.png","./icon-512.png","./manifest.webmanifest"];
// Use a fresh URL for every release, including the HTML. The fetch
// handler ignores search parameters so shared island links still work.
self.addEventListener("install",e=>e.waitUntil((async()=>{
  const cache=await caches.open(version);
  const requests=files.map(url=>new Request(url+"?v="+release,{cache:"reload"}));
  await cache.addAll(requests);
  await self.skipWaiting();
})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET"||!e.request.url.startsWith(self.registration.scope))return;
  e.respondWith(caches.open(version).then(async cache=>(await cache.match(e.request,{ignoreSearch:true}))||fetch(e.request)));
});
