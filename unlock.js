(()=>{
 const u=new URL(location.href);
 if(/^#(?:open|invite)=/.test(u.hash))u.hash='home';
 u.search='?edition=open31';
 if(location.href!==u.href)location.replace(u.href)
})();
