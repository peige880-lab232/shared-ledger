// Standalone preview with a temporary SQLite database. No connection to production.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {database} from './local-db.mjs';
import worker from '../worker.js';

const db=database();
db.migrate();
const host='127.0.0.1:5173';
const base='http://'+host;
const types=new Map([['/','text/html'],['/app.mjs','text/javascript'],['/ledger.mjs','text/javascript'],['/quick.mjs','text/javascript'],['/style.css','text/css']]);
createServer(async (req,res)=>{
  try {
    if(req.headers.host!==host) {res.writeHead(403);res.end();return;}
    const url=new URL(req.url,base);
    if(url.pathname==='/groups'||url.pathname.startsWith('/groups/')){
      let body='';
      req.setEncoding('utf8');
      for await(const part of req)body+=part;
      const response=await worker.fetch(new Request(url,{headers:req.headers,method:req.method,body:body||undefined}),{DB:db.DB});
      res.writeHead(response.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(await response.text());
      return;
    }
    const type=types.get(url.pathname);
    if(!type){res.writeHead(404);res.end();return;}
    const resource=url.pathname==='/'?'/index.html':url.pathname;
    let file=await readFile(new URL('..'+resource,import.meta.url),'utf8');
    if(resource==='/app.mjs')file=file.replace('https://shared-ledger-api.peige880.workers.dev',base);
    res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"connect-src 'self'"});
    res.end(file);
  }catch{
    res.writeHead(500);res.end();
  }
}).listen(5173,'127.0.0.1',()=>console.log('本機測試帳本 '+base+'，關閉服務後清空資料。'));
