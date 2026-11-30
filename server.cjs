/* Optional, dependency-free room server. Start with Node.js 22+ and "node server.cjs". */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const base = fs.existsSync(path.join(__dirname,'public','index.html')) ? path.join(__dirname,'public') : __dirname;
const game = require(path.join(base,'game-core.js'));
const dir = process.env.BINGO_DATA_DIR || path.join(__dirname,'.bingo-rooms');
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const ttl = 24*60*60*1000, roomCode=/^[A-HJ-NP-Z2-9]{4}$/;
const listeners=new Map(), mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.woff':'font/woff','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8'};
const filename = code=>path.join(dir,code+'.json');
const hash = token=>crypto.createHash('sha256').update(token).digest('hex');
const session = ()=>({playerId:game.id(),token:crypto.randomBytes(24).toString('hex')});
function json(res,status,data){
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify(data));
}
function read(code) {
  try {
    const record=JSON.parse(fs.readFileSync(filename(code),'utf8'));
    if (Date.now()-record.room.updatedAt<=ttl) return record;
    fs.unlinkSync(filename(code)); broadcast(code,null);
  } catch(e) { if(e.code!=='ENOENT') throw e; }
  return null;
}
function commit(code,rec) {
  if(rec) {
    const temp=filename(code)+'.tmp';
    fs.writeFileSync(temp,JSON.stringify(rec),{mode:0o600});
    fs.renameSync(temp,filename(code));
  } else fs.unlinkSync(filename(code));
  broadcast(code,rec?.room ?? null);
}
function broadcast(code,room){
  for(const entry of [...(listeners.get(code)||[])]) {
    const snapshot=room?.players[entry.actor] ? room : null;
    entry.res.write('data: '+JSON.stringify(snapshot)+'\n\n');
    if(!snapshot) entry.res.end();
  }
}
async function body(req){
  let size=0;const chunks=[];
  for await (const chunk of req) {size+=chunk.length;if(size>8192) throw Error('MESSAGE');chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString()||'{}');
}
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost'), p=url.pathname;
    if(p==='/api/rooms' && req.method==='POST'){
      const keys=session();let code;
      do {code=game.makeCode();} while(read(code));
      const room=game.fresh(keys.playerId);
      commit(code,{room,keys:{[hash(keys.token)]:keys.playerId}});
      return json(res,201,{...keys,roomCode:code,room});
    }
    const match=p.match(/^\/api\/rooms\/([^/]+)(?:\/(join|events|actions))?$/);
    if(match && roomCode.test(match[1])){
      const [,code,op]=match;
      const data=req.method==='POST'?await body(req):{};
      const rec=read(code);
      if(!rec)return json(res,404,{error:'GONE'});
      if(op==='join' && req.method==='POST'){
        const keys=session();
        rec.room=game.command(rec.room,keys.playerId,{type:'join'});
        rec.keys[hash(keys.token)]=keys.playerId;commit(code,rec);
        return json(res,200,{...keys,roomCode:code,room:rec.room});
      }
      const token=(req.headers.authorization||'').replace(/^Bearer /,'');
      const digest=hash(token), actor=rec.keys[digest];
      if(!actor || !rec.room.players[actor])return json(res,403,{error:'KICKED'});
      if(!op && req.method==='GET')return json(res,200,rec.room);
      if(op==='events' && req.method==='GET'){
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
        res.write('data: '+JSON.stringify(rec.room)+'\n\n');
        const set=listeners.get(code)||new Set(), entry={res,actor};
        set.add(entry);listeners.set(code,set);
        const ping=setInterval(()=>res.write(': heartbeat\n\n'),20000);
        res.on('close',()=>{clearInterval(ping);set.delete(entry);if(!set.size)listeners.delete(code);});
        return;
      }
      if(op==='actions' && req.method==='POST'){
        if(data.type==='join')return json(res,400,{error:'ACTION'});
        const room=game.command(rec.room,actor,data);
        if(data.type==='leave' && room) delete rec.keys[digest];
        if(data.type==='kick') for(const [k,v] of Object.entries(rec.keys))if(v===data.target)delete rec.keys[k];
        rec.room=room;commit(code,room?rec:null);return json(res,200,room);
      }
      return json(res,405,{error:'ACTION'});
    }
    if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'ACTION'});
    let name=decodeURIComponent(p).replace(/^\/+/, '')||'index.html';
    if(!/^(index\.html|style\.css|config\.js|script\.js|game-core\.js|rooms\.js|voice\.js|drum\.js|sw\.js|manifest\.webmanifest|(?:assets|vendor)\/[a-zA-Z0-9_.-]+)$/.test(name))return json(res,404,{error:'MISSING'});
    const file=path.join(base,name);
    if(!fs.existsSync(file)|| !fs.statSync(file).isFile())return json(res,404,{error:'MISSING'});
    res.setHeader('content-type',mime[path.extname(file)]||'application/octet-stream');
    res.setHeader('x-content-type-options','nosniff');res.setHeader('cache-control','no-cache');
    if(req.method==='HEAD') return res.end();
    if(name==='config.js') return res.end(fs.readFileSync(file,'utf8')+'\nwindow.BingoConfig.provider = "server";\n');
    fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  } catch(e) {
    if(!res.headersSent) json(res,400,{error:/^[A-Z0-9_|]+$/.test(e.message)?e.message:'REQUEST'});
    else res.end();
  }
});
const sweep=setInterval(()=>{
  try{for(const item of fs.readdirSync(dir)) if(roomCode.test(item.slice(0,-5)) && item.endsWith('.json')) read(item.slice(0,-5));}
  catch { console.error('Room cleanup could not finish.'); }
},60*60*1000);
sweep.unref();
const args=process.argv.slice(2);
function option(key,fallback){const i=args.indexOf(key);return i>=0&&args[i+1]?args[i+1]:fallback;}
const port=Number(option('--port',process.env.PORT || 8080));
const bind=option('--host',process.env.BINGO_HOST || '0.0.0.0');
server.listen(port,bind,()=>console.log('Bizhar Bingo — http://localhost:'+server.address().port));
