import {visible} from './events.js'
import {check} from './options.js'
export async function search(host,hidden,b,signal){
  const q=String(b.q||'').trim().toLowerCase()
  check(q.length<=256,'settings')
  const limit=b.all===true&&!b.messages?Infinity:50
  const results=[]
  let skipped=0, offset=0
  function add(base,text,m={}){
    const i=text.toLowerCase().indexOf(q)
    if(i<0||offset++<(b.offset||0))return
    const start=Math.max(0,i-45)
    results.push({...base,key:m.key,hash:m.hash,role:m.role,time:m.time||base.time,
      snippet:(start?'…':'')+text.slice(start,i+q.length+90)+(text.length>i+q.length+90?'…':'')})
  }
  for(const row of await host.catalog(signal)){
    signal?.throwIfAborted()
    const id=row.sessionId
    if(hidden(id))continue
    const workspace=host.project(id)
    if(b.workspace&&workspace!==b.workspace)continue
    const dated=t=>(!b.from||t>=b.from)&&(!b.to||t<b.to)
    try{
      const title=await host.title(id,signal)
      const base={id,title,workspace,pinned:host.isPinned(id),archived:host.isArchived(id),time:row.updatedAt}
      if(!b.role&&dated(row.updatedAt))add(base,title)
      if(b.messages&&(q||b.role)){
        for(const m of visible(await host.read(id))){
          if((!b.role||m.role===b.role)&&dated(m.time||row.updatedAt))add(base,m.text,m)
          if(results.length>limit)break
        }
      }
    }catch{skipped++}
    if(results.length>limit)break
  }
  signal?.throwIfAborted()
  return {rows:results.slice(0,limit),more:results.length>limit,skipped}
}
