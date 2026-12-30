import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {check,options,HttpError} from './options.js'
import {digest,serial} from './store.js'
import {deadline,vault,record,validId} from './vault.js'
import {visible,planEdit,match} from './events.js'
import {search} from './search.js'
import {saveExport} from './export.js'

const fingerprint=log=>digest(JSON.stringify(log))
export async function service(store,host,now=Date.now){
  const {data,save}=store
  const queue=serial(), bin=vault(store,host,now)
  const unbind=host.bind?.()
  let stopped=false
  try{await bin.recover()}catch(e){unbind?.();throw e}
  const hidden=id=>data.legacy.includes(id)||data.temps.some(t=>t.id===id)||data.records.some(r=>r.id===id)
  const source=id=>data.records.find(r=>r.kind==='source'&&r.id===id)
  async function normal(id,destructive=false){
    check(validId(id)&&!hidden(id),'missing')
    return host.meta(id,destructive)
  }
  async function edit({id,key,endKey,action,revision,snapshot,spans},preview=false){
    const setting={message:'enableDeleteMessage',turn:'enableDeleteTurn',after:'enableDeleteAfter',range:'enableDeleteMessage',selection:'enableDeleteMessage'}[action]
    check(setting&&data.settings[setting]===true,'settings')
    const meta=await normal(id,true)
    const log=await host.read(id)
    check(log.session.id===id && log.session.createdAt===meta.born,'changed')
    const before=fingerprint(log)
    if(action==='range'||action==='selection'){
      check(snapshot===before,'changed')
      check(preview||typeof revision==='string','confirm')
    }
    const current=digest(JSON.stringify([id,key,endKey,action,before,spans]))
    if(revision!==undefined)check(revision===current,'changed')
    const {seed,summary}=planEdit(log,key,action,endKey,spans)
    if(preview)return {...summary,revision:current}
    const r=record(meta,'source',data.settings,now())
    r.child='session-'+randomUUID()
    r.before=before
    data.records.push(r)
    await save()
    let child
    try{child=await host.publish(log,seed,r)}
    catch(e){
      if(!host.live(r.child)&&!await host.stat(r.child))await bin.forget(r)
      throw e
    }
    check(child.session.id===r.child && !visible(child).some(m=>m.hash===match(visible(log),key).hash),'changed')
    r.initial=fingerprint(child)
    r.stage='published'
    await save()
    check(r.before===fingerprint(await host.read(id)),'changed')
    await host.archive(id)
    r.stage='archived'
    r.undoUntil=now()+(data.settings.enableSessionUndo?data.settings.sessionUndoSeconds*1000:0)
    await save()
    return {record:r,id:r.child}
  }
  async function restore(r){
    if(r.kind==='chat')return bin.restore(r)
    check(r.kind==='source'&&['archived','published','preparing','review','undoing'].includes(r.stage),'changed')
    const log=await host.read(r.id)
    check(log.session.createdAt===r.born && log.session.id===r.id,'collision')
    let changed=true
    try{changed=r.initial!==fingerprint(await host.read(r.child))}catch{}
    // A snapshot is not a lease. Never dispose or delete the child on undo.
    r.stage='undoing'
    await save()
    const orphan=await host.restoreMeta(r)
    await bin.forget(r)
    return {id:r.id,child:r.child,changed,orphan}
  }
  async function locate(star){
    const seen=new Set()
    let id=star.id
    while(source(id)&&!seen.has(id)){
      seen.add(id)
      id=source(id).child
    }
    const meta=await normal(id)
    const log=await host.read(id)
    check(log.session.id===id && (id!==star.id || !star.born || meta.born===star.born),'missing')
    const rows=visible(log)
    const migrated=star.hash&&id!==star.id?rows.filter(row=>row.hash===star.hash):[]
    const row=match(rows,migrated.length===1?migrated[0].key:star.key,star.hash)
    return {...meta,key:row.key,hash:row.hash,text:row.text}
  }
  async function favorites(){
    const rows=[]
    for(const s of data.stars){
      try{rows.push({...s,...await locate(s)})}catch{rows.push({...s,missing:true})}
    }
    return {rows}
  }
  async function temporary(b){
    const t=data.temps.find(x=>x.id===b.id)
    check(t && /^session-[0-9a-f-]{36}$/.test(t.id) && t.id==='session-'+t.token,'missing')
    if(b.action==='end')check(b.confirm===t.id,'confirm')
    const pending=data.records.find(r=>r.id===t.id)
    if(pending){
      check(b.action==='end'&&pending.kind==='temp')
      await bin.purge(pending)
      return {}
    }
    const meta=await host.meta(t.id,true)
    const log=await host.read(t.id)
    check(log.session.id===t.id&&log.session.cwd===path.join(store.base,'temporary',t.token)&&
      log.session.agentPreset==='chat'&&meta.born===t.born,'changed')
    if(b.action==='keep'){
      await host.release(t.id)
      data.temps=data.temps.filter(x=>x!==t)
      await save()
      return {id:t.id}
    }
    check(b.action==='end','confirm')
    t.stage='ending'
    await save()
    const r=await bin.move({...meta,title:''},'temp')
    await bin.purge(r)
    return {}
  }

  async function route(op,b,signal){
    const {id,key,token}=b
    const r=data.records.find(x=>x.token===token)
    if(b.batch&&validId(id)&&host.isPinned(id))check(false,'pinned')
    switch(op){
      case 'state':return {settings:data.settings,projects:host.projects(),temps:data.temps,records:data.records.filter(x=>x.kind!=='temp'),
        warnings:data.warnings,stars:data.stars.map(({id,key,uid})=>({id,key,uid})),last:data.quick.find(x=>!hidden(x))}
      case 'settings':{
        const next=options(b.patch,data.settings)
        const old=data.records.filter(x=>x.kind==='chat'&&x.stage==='stored'&&!x.hold)
        const affected=old.filter(x=>(deadline(x,next.retention)??Infinity)<(x.expires??Infinity))
        const approval=digest(JSON.stringify([next.retention,affected.map(x=>x.token)]))
        if(affected.length&&b.approval!==approval)return {affected:affected.length,approval}
        for(const x of old)x.expires=deadline(x,next.retention)
        data.settings=next
        await save()
        return {settings:next}
      }
      case 'models':return {models:await host.models()}
      case 'quick':{
        check(data.settings.enableQuickChat,'settings')
        const result=await host.quick()
        data.quick=[result.id,...data.quick].slice(0,50)
        await save()
        return result
      }
      case 'last':{
        const ids=new Set((await host.catalog()).map(x=>x.sessionId))
        const last=data.quick.find(x=>!hidden(x)&&ids.has(x)&&!host.isArchived(x))
        check(last,'missing')
        return {id:last}
      }
      case 'startTemp':{
        const token=randomUUID()
        const t={token,id:'session-'+token,stage:'creating'}
        data.temps.push(t)
        await save()
        try{return await host.quick(t)}catch(e){
          if(!host.live(t.id)&&!await host.stat(t.id)){
            data.temps=data.temps.filter(x=>x!==t)
            await save()
          }
          throw e
        }
      }
      case 'temporary':return temporary(b)
      case 'search':return search(host,hidden,b,signal)
      case 'rangeKeys':{
        check(data.settings.enableDeleteMessage,'settings')
        const meta=await normal(id,true)
        const log=await host.read(id)
        check(log.session.id===id&&log.session.createdAt===meta.born,'changed')
        const keys=visible(log).map(row=>row.key)
        check(keys.length&&new Set(keys).size===keys.length,'references')
        return {keys,snapshot:fingerprint(log)}
      }
      case 'previewEdit':return edit(b,true)
      case 'edit':return edit(b)
      case 'trash':{
        check(data.settings.enableDeleteSession,'settings')
        const meta=await normal(id,true)
        check(!b.batch||!meta.pinned,'pinned')
        return {record:await bin.move(meta)}
      }
      case 'archive':{
        const meta=await normal(id)
        check(!b.batch||!meta.pinned,'pinned')
        check(!meta.archived,'archived')
        await host.archive(id)
        return {}
      }
      case 'undo':
        check(r&&r.undoUntil>now(),'expired')
        return restore(r)
      case 'restore':
        check(r,'missing')
        return restore(r)
      case 'purge':
        check(r?.kind==='chat'&&b.confirm===r.token,'confirm')
        await bin.purge(r)
        return {}
      case 'favorites':return favorites()
      case 'favorite':{
        const s=data.stars.find(x=>x.uid===b.uid)
        if(b.uid){
          check(s,'missing')
          if(b.remove)data.stars=data.stars.filter(x=>x!==s)
          else{
            check(typeof b.tags==='string'&&typeof b.note==='string'&&b.tags.length<=256&&b.note.length<=4000,'settings')
            Object.assign(s,{tags:b.tags,note:b.note})
          }
        }else{
          const item=await locate(b)
          check(!data.stars.some(x=>x.id===id&&x.key===key),'duplicate')
          data.stars.push({uid:randomUUID(),id,key,born:item.born,hash:item.hash,tags:'',note:''})
        }
        await save()
        return {}
      }
      case 'locate':return locate(b)
      case 'export':{
        await normal(id)
        const log=await host.read(id)
        check(log.session.id===id,'changed')
        const rows=visible(log,b.tools===true)
        return {file:await saveExport(store.base,key?[match(rows,key,b.hash)]:rows,b)}
      }
      case 'sweep':await bin.sweep();return {}
      default:throw new HttpError(404,'missing')
    }
  }
  return {
    run:(op,b={},signal)=>queue(async()=>{
      check(!stopped,'disabled')
      await store.validate()
      signal?.throwIfAborted()
      const result=await route(op,b,signal)
      return structuredClone({...result,now:now()})
    }),
    close:()=>{stopped=true;return queue(async()=>{try{unbind?.()}finally{await store.close()}})}
  }
}
