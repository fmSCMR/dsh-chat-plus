import path from 'node:path'
import fs from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {digest, exists, safe} from './store.js'
import {check} from './options.js'

export const validId=id=>typeof id==='string' && /^session-[a-zA-Z0-9_-]{1,155}$/.test(id)
const validToken=t=>typeof t==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(t)
export const deadline=(r,days)=>days===-1?null:Math.max(r.undoUntil,r.created+days*86400000)

export function record(meta,kind,settings,now){
  const until=now+(settings.enableSessionUndo?settings.sessionUndoSeconds*1000:0)
  return {...meta,kind,token:randomUUID(),created:now,undoUntil:until,stage:'preparing'}
}

// Only move complete, single-generation session directories. Extra files may
// be attachments, old generations or another plugin's data. Never recurse.
async function inspect(dir) {
  await safe(dir)
  const names=await fs.readdir(dir)
  check(names.length===1 && /^session\.v4\.jsonl(?:\.zstd)?$/.test(names[0]),'extra')
  const file=await safe(path.join(dir,names[0]))
  const buf=await fs.readFile(file)
  check(buf.length>0)
  return {name:names[0],sum:digest(buf),bytes:buf.length}
}

export function vault(store,host,now) {
  const {home,base,data,save}=store
  const root=path.join(home,'sessions')
  function paths(r){
    check(validToken(r.token)&&validId(r.id)&&typeof r.project==='string'&&
      /^[a-z0-9_~.-]+$/i.test(r.project)&&!r.project.includes('..')&&r.project!=='.','path')
    const original=path.join(root,r.project,r.id)
    check(path.relative(root,original).split(path.sep).length===2,'path')
    return {original,box:path.join(base,'vault',r.token)}
  }
  async function verify(r,dir){
    const info=await inspect(dir)
    check(info.sum===r.sum && info.name===r.name && info.bytes===r.bytes,'changed')
    return info
  }
  async function forget(r){
    data.records=data.records.filter(x=>x!==r)
    if(r.kind==='temp'&&r.stage==='purging'){
      data.temps=data.temps.filter(t=>t.id!==r.id)
      data.pure=data.pure?.filter(id=>id!==r.id)??[]
    }
    await save()
  }
  async function finishMove(r){
    await host.detach(r)
    r.stage='stored'
    if(r.kind==='temp')r.expires=now()
    await save()
  }
  async function move(meta,kind='chat'){
    check(!data.records.some(r=>r.id===meta.id),'changed')
    const r=record(meta,kind,data.settings,now())
    await host.reserve(r.id,async()=>{
      const info=await host.stat(r.id)
      check(info?.header?.id===r.id && info.header.createdAt===meta.born && info.location?.kind==='jsonl' && info.formatStatus==='current','backend')
      const dir=path.dirname(info.location.path)
      r.project=path.basename(path.dirname(dir))
      const {original,box}=paths(r)
      check(original===dir && !await exists(await safe(box)),'path')
      Object.assign(r,await inspect(original))
      check(info.location.path===path.join(original,r.name),'path')
      r.created=now()
      r.undoUntil=r.created+(data.settings.enableSessionUndo?data.settings.sessionUndoSeconds*1000:0)
      r.expires=kind==='temp'?null:deadline(r,data.settings.retention)
      await fs.mkdir(path.dirname(box),{recursive:true})
      data.records.push(r)
      r.stage='moving'
      await save()
      await verify(r,original)
      await fs.rename(original,box)
      await finishMove(r)
    })
    return r
  }
  async function restore(r){
    check(r.kind==='chat'&&['stored','restoring','placed'].includes(r.stage),'changed')
    const {original,box}=paths(r)
    await safe(original)
    await safe(box)
    if(r.stage!=='placed'){
      if(await exists(original)||await host.stat(r.id)||host.live(r.id)){
        r.expires=null
        r.hold=true
        await save()
        check(false,'collision')
      }
      await verify(r,box)
      r.stage='restoring'
      await save()
      await fs.mkdir(path.dirname(original),{recursive:true})
      await host.reserve(r.id,async()=>{
        check(!await exists(original)&&!await host.stat(r.id),'collision')
        await fs.rename(box,original)
        r.stage='placed'
        await save()
      },true)
    }
    const current=await host.stat(r.id)
    check(current?.header?.id===r.id && current.header.createdAt===r.born &&
      path.dirname(current.location.path)===original,'collision')
    const orphan=await host.restoreMeta(r)
    await forget(r)
    return {id:r.id,orphan}
  }
  async function purge(r){
    check(['chat','temp'].includes(r.kind)&&r.stage==='stored','changed')
    const {box}=paths(r)
    await verify(r,box)
    if(r.kind==='temp')check(data.temps.some(t=>t.id===r.id&&t.born===r.born&&t.stage==='ending'))
    r.stage='purging'
    await save()
    await verify(r,box)
    await store.validate()
    await fs.unlink(path.join(box,r.name))
    await fs.rmdir(box)
    await forget(r)
  }
  async function recover(){
    for(const r of [...data.records]){
      try{
        if(r.kind==='source'){
          if(r.stage==='undoing') {await host.restoreMeta(r); await forget(r)}
          else if(r.stage!=='archived')r.stage='review'
          continue
        }
        check(['chat','temp'].includes(r.kind))
        const {original,box}=paths(r)
        const atHome=await exists(await safe(original))
        const stored=await exists(await safe(box))
        if(r.stage==='moving'){
          if(stored && !atHome){
            await verify(r,box)
            await finishMove(r)
          }else if(!stored && atHome){
            await verify(r,original)
            await forget(r)
          }else r.stage='review'
        }else if(r.stage==='restoring'||r.stage==='placed'){
          if(!stored&&atHome)r.stage='placed'
          await restore(r)
        }else if(r.stage==='purging'){
          if(!stored||!(await fs.readdir(box)).length)await forget(r)
          else {await verify(r,box);r.stage='stored';r.expires=null}
        }else if(r.stage==='stored') await verify(r,box)
        else r.stage='review'
      }catch{
        if(!['placed','restoring','moving'].includes(r.stage))r.stage='review'
      }
    }
    await save()
  }
  async function sweep(){
    for(const r of [...data.records]){
      if(r.stage==='stored' && !r.hold && ['chat','temp'].includes(r.kind) &&
        Number.isSafeInteger(r.expires)&&r.expires>=r.created && now()>=r.expires &&
        (r.kind==='temp'||(now()>=r.undoUntil && r.expires===deadline(r,data.settings.retention)))){
        try{
          if(host.live(r.id)||await host.stat(r.id)) {r.hold=true;r.expires=null;await save();continue}
          await purge(r)
        }catch{r.stage='review';await save()}
      }
    }
  }
  return {move,restore,purge,recover,sweep,forget}
}
