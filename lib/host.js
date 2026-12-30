import {randomUUID} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {check} from './options.js'
import {safe} from './store.js'
import {validId} from './vault.js'

export function adapter(ctx,store){
  const ws=ctx.workspaceRegistry, p=ctx.sessionPersistence, q=ctx.sessionQuery
  const owned=new Map()
  store.data.pure??=[]
  const guards=new Map()
  function guard(agent){
    if(!agent||guards.has(agent.id)||!store.data.pure.includes(agent.id))return
    const tools=agent.ctx.tools
    const off=tools.guard(()=>({reason:'Chat Plus · chat only'}))
    const restore=tools.restrict({allow:[]})
    guards.set(agent.id,()=>{off();restore()})
  }
  function drop(id){
    guards.get(id)?.()
    guards.delete(id)
  }
  function bind(){
    if(!ctx.on)return
    const on=ctx.on('agent/created',({agent})=>guard(agent))
    const off=ctx.on('agent/disposed',({agent})=>drop(agent.id))
    for(const a of ctx.agents.list())guard(a)
    return ()=>{on();off();for(const k of guards.keys())drop(k)}
  }
  const live=id=>ctx.sessions.get(id)
  const stat=id=>p.stat(id)
  const workspace=id=>ws.list().find(w=>w.sessionIds.includes(id))
  const catalog=async signal=>(await ctx.sessionController.list({},signal)).items
    .filter(r=>validId(r.sessionId) && r.origin!=='subagent' && (!r.formatStatus||r.formatStatus==='current'))
  async function idle(id){
    check(validId(id) && ctx.agents.get(id)?.status!=='running','busy')
    const work=await ctx.waterfall('workspace/session-activity',{sessionId:id},async()=>[])
    check(Array.isArray(work)&&!work.length,'busy')
  }
  async function title(id,signal){
    return (await q.readTitle(id,signal))?.title || id
  }
  async function meta(id,destructive=false){
    check(validId(id),'missing')
    const item=(await catalog()).find(i=>i.sessionId===id)
    check(item,'missing')
    if(destructive){
      await idle(id)
      const headers=await q.listSessions()
      check(!item.parentSessionId&&!headers.some(x=>x.header.parentSession===id),'branch')
    }
    const header=live(id)?.header??(await stat(id))?.header
    check(header?.id===id && header.version===4 && Number.isSafeInteger(header.createdAt),'backend')
    if(destructive)check(!header.parentSession&&!header.delegationDepth,'branch')
    const stored=await stat(id)
    if(stored?.location?.kind==='jsonl'){
      const file=await safe(stored.location.path)
      const relative=path.relative(path.join(store.home,'sessions'),file)
      check(!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(path.dirname(file))===id,'path')
    }
    return {id,title:await title(id),born:header.createdAt,workspace:workspace(id)?.id,
      pinned:ws.pinnedSessionIds.includes(id),archived:ws.archivedSessionIds.includes(id)}
  }
  async function reserve(id,work,restoring=false){
    check(p.capabilities?.().delete && typeof p.reserveDeletion==='function','backend')
    if(!restoring){
      await idle(id)
      if(live(id)&&owned.get(id)?.agent.session===live(id)){
        await owned.get(id).dispose()
        owned.delete(id)
      }
    }
    check(!live(id),'live')
    const lock=await p.reserveDeletion(id)
    try{
      check(!live(id),'live')
      if(!restoring){
        await idle(id)
        check(!(await q.listSessions()).some(x=>x.header.parentSession===id),'branch')
      }
      return await work()
    }finally{await lock.release()}
  }
  async function detach(r){
    check(!live(r.id)&&!await stat(r.id),'collision')
    const w=r.workspace?ws.get(r.workspace):undefined
    if(w?.sessionIds.includes(r.id)||w?.accounts?.(r.id))await w.detachSession(r.id)
    if(r.pinned)await ws.unpinSession(r.id)
    if(r.archived)await ws.unarchiveSession(r.id)
    await ctx.parallel('workspace/session-deleted',{sessionIds:[r.id]})
  }
  async function restoreMeta(r){
    const header=live(r.id)?.header??(await stat(r.id))?.header
    check(header?.id===r.id&&header.createdAt===r.born,'collision')
    const w=r.workspace?ws.get(r.workspace):undefined
    if(w&&!workspace(r.id))await w.attachSession(r.id)
    if(r.archived)await ws.archiveSession(r.id)
    else{
      if(ws.archivedSessionIds.includes(r.id))await ws.unarchiveSession(r.id)
      if(r.pinned)await ws.pinSession(r.id)
    }
    return !!r.workspace&&!w
  }
  async function publish(log,seed,r){
    const {cwd,agentPreset}=log.session
    const events=[...seed,{type:'session/title',seq:seed.length,time:Date.now(),
      data:{title:r.title,messageSeqs:[],source:{kind:'user'}}}]
    // Let DSH own materialization, format validation, and future Agent resume.
    if(store.data.pure.includes(r.id)){store.data.pure.push(r.child);await store.save()}
    const child=await ctx.sessionData.create(r.child,{cwd,agentPreset,origin:'rewind'},{seed:events})
    try{await child.flush()}finally{await child.close()}
    if(r.workspace)await ws.get(r.workspace).attachSession(r.child)
    if(r.pinned)await ws.pinSession(r.child)
    return q.readSession(r.child)
  }
  async function models(){
    const llm=ctx.get('llm'), list=[]
    for(const provider of llm?.listProviders?.()??[]){
      try{for(const m of await llm.listModels(provider.id)){
        const route=provider.id+'|'+m.id
        if(/^[\w./:-]{1,150}\|[\w./:-]{1,150}$/.test(route))list.push(route)
      }}catch{ /* Unavailable provider. */ }
    }
    return list
  }
  async function quick(temp){
    const cfg=store.data.settings
    const pure=!!temp||cfg.quickChatPermission==='pure'
    const dir=temp?path.join(store.base,'temporary',temp.token):cfg.quickChatDirectory||path.join(store.home,'quick-chat')
    await safe(dir)
    if(cfg.quickChatDirectory&&!temp){
      const rel=path.relative(store.home,dir)
      check(rel==='quick-chat'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel),'path')
    }
    await fs.mkdir(dir,{recursive:true})
    const presets=ctx.get('agentPresets')
    if(pure)check((await presets?.resolve('chat'))?.id==='chat','pure')
    if(temp){store.data.pure.push(temp.id);await store.save()}
    let id,agent
    if(temp){
      check(p.capabilities?.().delete,'backend')
      const defaults=ctx.get('agentDefaultModel').currentSelection()
      const handle=await ctx.agents.create({sessionId:temp.id,meta:{cwd:dir,agentPreset:'chat'},
        agentOptions:{provider:defaults.provider,model:defaults.model},
        setup:async(scope,a)=>{
          await presets.mount(scope,'chat')
          guard(a)
          check(ctx.tools.getAll(a).length===0,'pure')
        }})
      agent=handle.agent
      id=agent.id
      owned.set(id,handle)
      check(id===temp.id && agent.session.header.cwd===dir)
      temp.born=agent.session.header.createdAt
      temp.stage='active'
      await store.save()
      await ctx.get('sessionTitle')?.rename(agent.session,'临时聊天 · Temporary')
      await ctx.sessions.flush(agent.session)
    }else{
      const project=await ws.resolveByPath(dir)??await ws.create(dir,'快速聊天 · Quick Chat')
      // Register intent before publication: tools may be added asynchronously
      // between agent/created and resolution of sessionController.create.
      const requested=pure?'session-'+randomUUID():undefined
      if(pure){
        store.data.pure.push(requested)
        await store.save()
      }
      const created=await ctx.sessionController.create({workspaceId:project.id,...(pure?{agentPreset:'chat',sessionId:requested}:{})})
      id=created.sessionId
      agent=ctx.agents.get(id)
      if(pure){check(id===requested,'pure');guard(agent)}
    }
    check(validId(id)&&agent,'backend')
    if(pure)check(agent.session.header.agentPreset==='chat' && ctx.tools.getAll(agent).length===0,'pure')
    let fallback=false
    if(cfg.model&&!temp){
      const [provider,model]=cfg.model.split('|')
      try{
        const llm=ctx.get('llm')
        check(await llm.isModelInCatalog(provider,model))
        await llm.resolveCallConfig({provider,model})
        agent.model.select({provider,model})
      }catch{fallback=true}
    }
    return {id,fallback}
  }
  return {bind,meta,stat,live,reserve,detach,restoreMeta,publish,quick,models,catalog,title,
    read:id=>q.readSession(id),archive:id=>ws.archiveSession(id),
    isPinned:id=>ws.pinnedSessionIds.includes(id),
    isArchived:id=>ws.archivedSessionIds.includes(id),
    project:id=>workspace(id)?.id,
    projects:()=>ws.list().map(w=>({id:w.id,title:w.title||w.id})),
    release:async id=>{
      const a=ctx.agents.get(id)
      if(a)await ctx.get('sessionTitle')?.rename(a.session,'Chat Plus')
      owned.delete(id)
    }}
}
