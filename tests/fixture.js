import path from 'node:path'
import fs from 'node:fs/promises'
import os from 'node:os'
import {openStore} from '../lib/store.js'
import {adapter} from '../lib/host.js'
import {service} from '../lib/service.js'

export const key='13:input-messageB'
export function sample(words='ABC'){
  const events=[]
  function push(type,data,surfaceOp){
    const seq=events.length
    events.push({seq,time:1700000000000+seq,type,data,...surfaceOp?{surfaceOp}:{}})
  }
  for(const [i,word] of [...words].entries()){
    const turn=i+1
    push('turn/start',{turn})
    push('user/message',{id:word,source:{kind:'user'},role:'user',content:[{type:'text',text:word}]},'append')
    push('turn/end',{turn,reason:'stop'})
  }
  return events
}
export async function fixture(){
  const home=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'dcp-'))
  if(await fs.realpath(home)!==home)throw Error('unexpected link')
  process.env.DSH_HOME=home
  process.env.DSH_PROFILE='qa'
  for(const n of ['profiles/qa','workspace','chat-plus'])await fs.mkdir(path.join(home,n),{recursive:true})
  const folder=id=>path.join(home,'sessions','lab',id)
  const file=id=>path.join(folder(id),'session.v4.jsonl')
  const live=new Map(), rows=new Set(), pinned=[], archived=[]
  const workspace={id:'lab',title:'Lab',sessionIds:[],
    async attachSession(id){if(!this.sessionIds.includes(id))this.sessionIds.push(id)},
    async detachSession(id){this.sessionIds=this.sessionIds.filter(i=>i!==id)}}
  const remove=(a,id)=>{if(a.includes(id))a.splice(a.indexOf(id),1)}
  const ws={list:()=>[workspace],get:()=>workspace,resolveByPath:async()=>workspace,
    archivedSessionIds:archived,pinnedSessionIds:pinned,
    archiveSession(id){remove(pinned,id);if(!archived.includes(id))archived.push(id)},
    unarchiveSession:id=>remove(archived,id),pinSession:id=>pinned.push(id),unpinSession:id=>remove(pinned,id)}
  const read=async id=>JSON.parse(await fs.readFile(file(id),'utf8'))
  async function add(id,events=sample(),meta={}){
    await fs.mkdir(folder(id),{recursive:true})
    const session={id,version:4,createdAt:1700000000000,cwd:path.join(home,'workspace'),...meta}
    await fs.writeFile(file(id),JSON.stringify({session,events}))
    rows.add(id)
    await workspace.attachSession(id)
    return session
  }
  const stat=async id=>{
    try{return {header:(await read(id)).session,formatStatus:'current',location:{kind:'jsonl',path:file(id)}}}
    catch(e){if(e.code!=='ENOENT')throw e}
  }
  const list=async()=> (await Promise.all([...rows].map(stat))).filter(Boolean)
  const ctx={get:()=>undefined,sessions:{get:id=>live.get(id),flush:async()=>{}},agents:{get:id=>live.get(id)?.agent},
    sessionController:{list:async()=>({items:(await list()).map(x=>({sessionId:x.header.id,updatedAt:x.header.createdAt}))})},
    sessionPersistence:{stat,capabilities:()=>({delete:true}),reserveDeletion:async()=>({release(){}})},
    workspaceRegistry:ws,waterfall:async()=>[],parallel:async()=>{},
    sessionQuery:{readSession:read,listSessions:list,readTitle:async()=>({title:'中文 | Lab'})},
    sessionData:{create:async(id,meta,{seed})=>({flush:()=>add(id,seed,meta),close(){}})}}
  const f={home,add,read,stat,ctx,folder,file,live,ws,workspace,clock:1700000000000,
    async start(){
      const store=await openStore(home)
      const host=adapter(ctx,store)
      const api=await service(store,host,()=>f.clock)
      Object.assign(f,{store,host,run:api.run,close:api.close})
    }}
  return f
}

