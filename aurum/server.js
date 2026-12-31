import http from 'node:http'; import {readFile} from 'node:fs/promises'; import path from 'node:path';
const root=import.meta.dirname, KEY=process.env.TRIPO_API_KEY;
const API=process.env.TRIPO_BASE||'https://openapi.tripo3d.ai/v3', MODEL=process.env.TRIPO_MODEL||'P2-20260801';
const send=(r,c,b,t='application/json')=>{r.writeHead(c,{'content-type':t});r.end(t==='application/json'?JSON.stringify(b):b)};
async function tripo(p,o={}){const r=await fetch(API+p,{...o,headers:{authorization:`Bearer ${KEY}`,...o.headers}});const j=await r.json();if(!r.ok||j.code)throw Error(j.message||`Tripo ${r.status}`);return j.data}
http.createServer(async(q,r)=>{try{
 const u=new URL(q.url,'http://x').pathname;
 if(u.startsWith('/api/')){
  if(!KEY)return send(r,400,{error:'Set TRIPO_API_KEY and restart the server.'});
  if(q.method==='POST'&&u==='/api/tripo'){
   const chunks=[];let n=0;for await(const c of q){n+=c.length;if(n>2e7)return send(r,413,{error:'Image over 20 MB'});chunks.push(c)}
   const type=q.headers['content-type'],f=new FormData();
   f.append('file',new Blob(chunks,{type}),type==='image/png'?'a.png':type==='image/webp'?'a.webp':'a.jpg');
   const {file_token}=await tripo('/files',{method:'POST',body:f});
   return send(r,200,await tripo('/generation/image-to-model',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({input:file_token,model:MODEL,texture:true,pbr:true})}))}
  const [,id,glb]=u.match(/^\/api\/tripo\/([\w-]+)(\/model)?$/)||[];if(!id)return send(r,404,{error:'Not found'});
  const t=await tripo('/tasks/'+id);
  if(!glb)return send(r,200,{status:t.status,progress:t.progress});
  const m=await fetch(t.output.model_url);return send(r,200,Buffer.from(await m.arrayBuffer()),'model/gltf-binary')}
 const f=path.join(root,u==='/'?'index.html':u==='/tryon/'?'tryon/index.html':u);
 if(u==='/tryon'){r.writeHead(302,{location:'/tryon/'});return r.end()}
 if(u!=='/'&&!u.startsWith('/node_modules/three/')&&!u.startsWith('/tryon/'))return send(r,404,{error:'Not found'});
 if(!f.startsWith(root))return send(r,403,{error:'Forbidden'});
 send(r,200,await readFile(f),f.endsWith('.js')?'text/javascript':'text/html; charset=utf-8')
}catch(e){send(r,500,{error:e.message})}}).listen(process.env.PORT||3000,'127.0.0.1',()=>console.log('http://localhost:'+(process.env.PORT||3000)));