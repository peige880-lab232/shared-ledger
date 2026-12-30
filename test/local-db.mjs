import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../worker.js';

export function database() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE groups (id TEXT PRIMARY KEY,key_hash TEXT NOT NULL,name TEXT NOT NULL,people_json TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE expenses (id TEXT PRIMARY KEY,group_id TEXT NOT NULL,payer TEXT NOT NULL,item TEXT NOT NULL,amount REAL NOT NULL,people_json TEXT NOT NULL,note TEXT,created_at TEXT NOT NULL,payers_json TEXT,shares_json TEXT);`);
  const migrate=()=>sqlite.exec(readFileSync(new URL('../migrations/0002_projects.sql',import.meta.url),'utf8'));
  const DB={
    prepare(sql) {
      const st=sqlite.prepare(sql);
      return {bind:(...args)=>({
        first:()=>st.get(...args),
        all:()=>({results:st.all(...args)}),
        run:()=>({meta:st.run(...args)})
      })};
    },
    batch:queries=>queries.map(q=>q.all())
  };
  async function request(path,method='GET',data,key=''){
    const req=new Request('http://localhost'+path,{method,headers:{'X-Group-Key':key,'Content-Type':'application/json'},body:JSON.stringify(data)});
    const response=await worker.fetch(req,{DB});
    return {status:response.status,...await response.json()};
  }
  return {sqlite,DB,request,migrate};
}
