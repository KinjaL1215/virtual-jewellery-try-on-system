import {spawn} from 'node:child_process'; import http from 'node:http'; import {chromium} from 'playwright'; import assert from 'node:assert';
let glb;const mock=http.createServer((q,r)=>{q.resume();q.on('end',()=>{if(q.url==='/m.glb')return r.end(glb);const data=q.url==='/files'?{file_token:'f'}:q.url.startsWith('/generation')?{task_id:'t1'}:{status:'success',output:{model_url:'http://127.0.0.1:4101/m.glb'}};r.end(JSON.stringify({code:0,data}))})}).listen(4101);
const srv=spawn('node',['server.js'],{env:{...process.env,PORT:'4100',TRIPO_API_KEY:'test',TRIPO_BASE:'http://127.0.0.1:4101'}});await new Promise(r=>srv.stdout.once('data',r));
const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});
try{const p=await b.newPage(),errs=[];p.on('pageerror',e=>errs.push(e.message));await p.goto('http://127.0.0.1:4100');
 const png=Buffer.from((await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=200;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,200,200);x.fillStyle='#d4a640';x.beginPath();x.arc(100,100,80,0,7);x.fill();x.fillStyle='#c0103a';x.beginPath();x.arc(100,100,35,0,7);x.fill();return c.toDataURL()})).split(',')[1],'base64');
 const file={name:'a.png',mimeType:'image/png',buffer:png};await p.setInputFiles('#file',file);
 for(const t of ['ring','earrings','necklace','bracelet','pendant']){await p.selectOption('#type',t);await p.waitForFunction(t=>document.querySelector('#msg').textContent.includes('Built '+t),t)}
 await p.click('#gem');await p.selectOption('#mat','sapphire');await p.click('#smooth');await p.click('#dup');await p.click('#del');await p.click('#undo');
 for(const k of ['glb','gltf','obj']){const [d]=await Promise.all([p.waitForEvent('download',{timeout:150000}),p.click(`[data-x=${k}]`)]);assert((await (await import('node:fs/promises')).stat(await d.path())).size>1000,k)}
 await p.screenshot({path:'/tmp/shot.png'});
 glb=Buffer.from(await p.evaluate(async()=>[...new Uint8Array(await exportModel('glb'))]));
 await p.click('#ai');await p.waitForFunction(()=>document.querySelector('#msg').textContent==='AI model ready.');
 await p.setInputFiles('#photo',file);await p.click('#stop');
 assert.deepEqual(errs,[]);console.log('All tests passed')}finally{await b.close();srv.kill();mock.close()}