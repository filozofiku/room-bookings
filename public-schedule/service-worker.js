const CACHE='faculty-install-v1';
const OFFLINE='/offline.html';
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([OFFLINE,'/app-icon-192.png','/app-icon-512.png'])));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('faculty-install-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 // Booking, account, calendar and live timetable data always use the network.
 // An offline navigation shows an explicit offline page, never an old schedule.
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/room-bookings/')||url.pathname.startsWith('/__/'))return;
 if(request.mode==='navigate'&&(url.pathname==='/'||url.pathname==='/index.html')){
  event.respondWith(fetch(request).catch(()=>caches.match(OFFLINE)));return;
 }
 if(!/^\/(?:app-icon-[\w-]+\.png|offline\.html)$/.test(url.pathname))return;
 event.respondWith(fetch(request).then(response=>{if(response.ok){const copy=response.clone();event.waitUntil(caches.open(CACHE).then(cache=>cache.put(request,copy)));}return response;}).catch(()=>caches.match(request)));
});
