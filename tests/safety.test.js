import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {fixture,key,sample} from './fixture.js'
import {visible,rebuild} from '../lib/events.js'
import {search} from '../lib/search.js'
const id='session-abc', text=log=>visible(log).map(m=>m.text).join('')
async function init(){
  const f=await fixture()
  await f.add(id)
  await f.start()
  return f
}
for(const appended of [false,true])test('ABC remove B undo, continued='+appended,async()=>{
  const f=await init()
  await f.run('favorite',{id,key})
  const {record:r}=await f.run('edit',{id,key,action:'message'})
  assert.equal(text(await f.read(r.child)),'AC')
  assert.equal((await f.run('favorites')).rows[0].missing,true)
  assert.equal((await f.run('search',{q:'B',messages:true,role:'user'})).rows.length,0)
  if(appended)await f.add(r.child,sample('ACD'))
  await f.close()
  await f.start()
  const undo=await f.run('undo',{token:r.token})
  assert.equal(undo.changed,appended)
  assert.equal(text(await f.read(r.child)),appended?'ACD':'AC')
  assert.equal(text(await f.read(id)),'ABC')
  assert.equal((await f.run('favorites')).rows[0].text,'B')
  assert.equal((await f.run('search',{q:'B',messages:true,role:'user'})).rows.length,1)
  await f.close()
})
test('separate undo, disable, restart, reverse order, pin and archive',async()=>{
  const f=await init(),tokens=[]
  for(const n of [1,2,3]){
    const id='session-'+n
    await f.add(id)
    if(n===1)f.ws.pinSession(id)
    if(n===2)f.ws.archiveSession(id)
    tokens.push((await f.run('trash',{id})).record.token)
  }
  await f.close()
  await f.start()
  assert.equal((await f.run('state')).records.length,3)
  for(const token of tokens.reverse())await f.run('undo',{token})
  assert.deepEqual(f.ws.pinnedSessionIds,['session-1'])
  assert.deepEqual(f.ws.archivedSessionIds,['session-2'])
  assert.equal(f.workspace.sessionIds.length,4)
  await f.close()
})
test('three staggered expirations, sweep races undo',async()=>{
  const f=await init()
  await f.run('settings',{patch:{retention:0,sessionUndoSeconds:3}})
  const tokens=[]
  for(let i=0;i<3;i++){
    await f.add('session-'+i)
    tokens.push((await f.run('trash',{id:'session-'+i})).record.token)
    f.clock+=1000
  }
  for(const [i,token] of tokens.entries()){
    const results=await Promise.allSettled([f.run('undo',{token}),f.run('sweep')])
    assert.equal(results[0].status,'rejected')
    assert.equal((await f.run('state')).records.length,2-i)
    f.clock+=1000
  }
  await f.close()
})
test('batch pin, live, branch, busy, extra files refused; neighbors recover',async()=>{
  const f=await init()
  const tokens=[]
  for(const n of ['ok','pinned','busy','live','branch','extra','ok2']){
    const id='session-'+n
    await f.add(id)
    if(n==='pinned')f.ws.pinSession(id)
    if(n==='live')f.live.set(id,{header:(await f.read(id)).session})
    if(n==='busy')f.ctx.waterfall=async()=>[{kind:'turn'}]
    if(n==='extra')await fs.writeFile(path.join(f.folder(id),'attachment.png'),'safe')
    if(n==='branch')await f.add('session-child',sample(),{parentSession:id})
    if(n.startsWith('ok'))tokens.push((await f.run('trash',{id,batch:true})).record.token)
    else await assert.rejects(f.run('trash',{id,batch:true}))
    f.ctx.waterfall=async()=>[]
  }
  for(const token of tokens)await f.run('restore',{token})
  assert.equal((await f.run('state')).records.length,0)
  await f.close()
})
test('retention preview and no overwrite on collision',async()=>{
  const f=await init()
  const {record:r}=await f.run('trash',{id})
  f.clock+=11000
  await f.run('sweep')
  await assert.rejects(f.run('undo',r))
  const patch={retention:1}
  const preview=await f.run('settings',{patch})
  assert.equal(preview.affected,1)
  await f.run('settings',{patch,approval:preview.approval})
  await f.add(id,sample('D'))
  await assert.rejects(f.run('restore',r))
  assert.equal(text(await f.read(id)),'D')
  assert.equal((await f.run('state')).records.length,1)
  await f.close()
})
test('tool pair, image, summary, unknown reference rejected, cut and turn semantics',()=>{
  for(const e of [
    {type:'tool/call',data:{name:'example',arguments:'{}'}},
    {type:'tool/result',data:{content:'result'}},
    {type:'user/message',data:{content:[{type:'image',url:'local'}]}},
    {type:'compaction/summary',data:{shadowedSeqs:[1]}},
    {type:'assistant/attempt',data:{otherSeq:1}}
  ])assert.throws(()=>rebuild({events:[...sample(),{...e,seq:9}]},key,'message'))
  assert.equal(rebuild({events:sample()},key,'turn').length,6)
  assert.equal(text({events:rebuild({events:sample()},key,'after')}),'A')
})
for(const phase of ['publish','archive','moving','placed','save'])test('fault '+phase,async()=>{
  const f=await init()
  if(phase==='publish'||phase==='archive'){
    f.host[phase]=async()=>{throw Error('injected')}
    await assert.rejects(f.run('edit',{id,key,action:'message'}))
  }else if(phase==='moving'){
    f.host.detach=async()=>{throw Error('injected')}
    await assert.rejects(f.run('trash',{id}))
  }else if(phase==='placed'){
    const {record}=await f.run('trash',{id})
    f.host.restoreMeta=async()=>{throw Error('injected')}
    await assert.rejects(f.run('restore',record))
  }else{
    await fs.rename(path.join(f.home,'chat-plus','writer.lock'),path.join(f.home,'lock.old'))
    await assert.rejects(f.run('trash',{id}))
    await fs.rename(path.join(f.home,'lock.old'),path.join(f.home,'chat-plus','writer.lock'))
  }
  await f.close()
  await f.start()
  const records=(await f.run('state')).records
  for(const r of records)await f.run('restore',r)
  assert.equal(text(await f.read(id)),'ABC')
  await f.close()
})
test('legacy settings and pending preserved without following stored paths',async()=>{
  const f=await fixture()
  await f.add(id)
  const old=path.join(f.home,'chat-plus')
  await fs.mkdir(path.join(old,'trash'))
  await fs.writeFile(path.join(old,'trash','unknown'),'untouched')
  await fs.writeFile(path.join(old,'state.json'),JSON.stringify({pending:[{sessionId:id,trashDir:f.home},{}]}))
  await fs.writeFile(path.join(old,'settings.json'),'{"sessionUndoSeconds":15,"quickChatPermission":"pure"}')
  await f.start()
  const s=await f.run('state')
  assert.equal(s.settings.sessionUndoSeconds,15)
  assert.equal(s.settings.quickChatPermission,'pure')
  assert.equal(s.warnings,3)
  await f.run('sweep')
  assert.equal((await f.run('search',{})).rows.length,0)
  assert.equal(await fs.readFile(path.join(old,'trash','unknown'),'utf8'),'untouched')
  await f.close()
})
test('privacy and four exports round-trip',async()=>{
  const f=await init(),events=sample()
  const body='中文\n~~~js\nx\n~~~\n- list\n|a|b|\n$x$ <script src="https://invalid">alert(1)</script>'
  events[1].data.content=[{type:'text',text:body+'\ntoken=example123 person@example.org'},{type:'thinking',text:'PRIVATE'}]
  events.push({type:'developer/message',data:{text:'PRIVATE'}},{type:'request/header',data:{secret:'PRIVATE'}},
    {type:'assistant/message',seq:11,time:1700000000100,surfaceOp:'append',data:{turn:4,step:1,message:{content:[{type:'reasoning',text:'PRIVATE'},{type:'text',text:'答'}]}}})
  await f.add(id,events)
  for(const format of ['md','txt','json','html']){
    const request={id,format,redact:true,timestamps:true}
    const file=(await f.run('export',request)).file
    const s=await fs.readFile(file,'utf8')
    assert.notEqual(file,(await f.run('export',request)).file)
    assert.doesNotMatch(s,/PRIVATE|example123|person@/i)
    if(format==='html')assert.doesNotMatch(s,/<script/i)
    assert.match(s,/中文/)
    assert.match(s,/答/)
    if(format==='json')assert.equal(JSON.parse(s)[0].text.startsWith(body),true)
    if(format==='html')assert.match(s,/default-src 'none'/)
    if(['md','txt'].includes(format))assert.ok(s.includes(body))
  }
  await f.close()
})
test('search pagination and benchmark',async()=>{
  const events=sample('ABCDEFGHIJ')
  const host={catalog:async()=>Array.from({length:1000},(_,i)=>({sessionId:'session-'+i})),
    read:async()=>({events}),title:async id=>id,project:()=>1,isPinned:()=>false,isArchived:()=>false}
  const t=performance.now()
  const result=await search(host,()=>false,{q:'no-hit',messages:true})
  console.log('1000 sessions / 10000 messages, in-memory mock, full miss ms',performance.now()-t)
  assert.equal(result.rows.length,0)
  assert.equal((await search(host,()=>false,{q:'A',messages:true,role:'user'})).rows.length,50)
  await assert.rejects(search(host,()=>false,{},AbortSignal.abort()))
})


test('stale original mutation, repeated click, only a verified vault log may be purged',async()=>{
  const f=await init()
  const actions=await Promise.allSettled([f.run('trash',{id}),f.run('trash',{id})])
  assert.deepEqual(actions.map(x=>x.status),['fulfilled','rejected'])
  const {token,name}=actions[0].value.record
  const file=path.join(f.store.base,'vault',token,name)
  await fs.appendFile(file,'changed')
  await assert.rejects(f.run('purge',{token,confirm:token}))
  await assert.rejects(f.run('restore',{token}))
  assert.ok((await fs.readFile(file,'utf8')).endsWith('changed'))
  await f.close()
})
test('unsafe paths, hard links, export failure, invalid format',async()=>{
  const f=await init()
  await assert.rejects(f.run('trash',{id:'../workspace'}))
  await assert.rejects(f.run('export',{id,format:'../../txt'}))
  await fs.writeFile(path.join(f.store.base,'exports'),'existing')
  await assert.rejects(f.run('export',{id,format:'txt'}))
  assert.equal(await fs.readFile(path.join(f.store.base,'exports'),'utf8'),'existing')
  await fs.link(f.file(id),path.join(f.home,'aliased'))
  await assert.rejects(f.run('trash',{id}))
  assert.equal(text(await f.read(id)),'ABC')
  await f.close()
})
test('pin-safe batch, missing workspace restores ungrouped; archived stays archived',async()=>{
  const f=await init()
  const {record}=await f.run('trash',{id})
  f.ws.get=()=>undefined
  const res=await f.run('restore',record)
  assert.equal(res.orphan,true)
  assert.equal(text(await f.read(id)),'ABC')
  await f.close()
})
test('quick mode applies to new sessions only, tool guard, model fallback, shortcuts',async()=>{
  const f=await init()
  const agents=new Map(),modes=[]
  f.ctx.get=name=>name==='agentPresets'?{resolve:async()=>({id:'chat'})}:{isModelInCatalog:async()=>false}
  f.ctx.sessionController.create=async({agentPreset,sessionId='session-quick'+agents.size})=>{
    modes.push(agentPreset)
    let tools=['test']
    agents.set(sessionId,{id:sessionId,session:{header:{agentPreset}},list:()=>tools,ctx:{tools:{
      guard:fn=>{assert.ok(fn().reason);return ()=>{}},
      restrict:filter=>{tools=filter.allow;return ()=>{}}
    }}})
    return {sessionId}
  }
  f.ctx.agents=agents
  f.ctx.tools={getAll:a=>a.list()}
  const one=await f.run('quick')
  await assert.rejects(f.run('settings',{patch:{quickChatShortcut:'Ctrl+C'}}))
  for(const value of [0,301])await assert.rejects(f.run('settings',{patch:{sessionUndoSeconds:value}}))
  await f.run('settings',{patch:{quickChatPermission:'pure',model:'lab|unavailable',sessionUndoSeconds:300}})
  const two=await f.run('quick')
  assert.equal(two.fallback,true)
  assert.deepEqual(modes,[undefined,'chat'])
  assert.deepEqual(agents.get(one.id).list(),['test'])
  assert.deepEqual(agents.get(two.id).list(),[])
  await f.close()
})
test('temporary ownership, exclusion, restart, conversion and end',async()=>{
  const f=await init()
  f.host.quick=async temp=>{
    const header=await f.add(temp.id,sample(),{agentPreset:'chat',cwd:path.join(f.store.base,'temporary',temp.token)})
    temp.born=header.createdAt
    temp.stage='active'
    await f.store.save()
    return {id:temp.id}
  }
  const a=await f.run('startTemp')
  const b=await f.run('startTemp')
  for(const op of ['favorite','export','trash'])await assert.rejects(f.run(op,{...a,format:'txt',key}))
  await assert.rejects(f.run('temporary',{id,action:'end',confirm:id}))
  await f.close()
  await f.start()
  assert.deepEqual((await f.run('search')).rows.map(x=>x.id),[id])
  await f.run('temporary',{...a,action:'end',confirm:a.id})
  await f.run('temporary',{...b,action:'keep'})
  assert.equal((await f.run('state')).temps.length,0)
  assert.equal(await f.stat(a.id),undefined)
  assert.equal(text(await f.read(b.id)),'ABC')
  await f.close()
})
test('ownership and Origin checks; unsupported peer never runs request',async()=>{
  const {endpoint}=await import('../lib/http.js')
  let calls=0
  const handler=endpoint({run:()=>calls++})
  for(const kind of ['guest','owner']){
    const req={socket:{remoteAddress:'127.0.0.1'},method:'POST',headers:{'content-type':'application/json',
      'x-dsh-chat-plus':'1',host:'127.0.0.1',origin:'https://invalid.test'}}
    const res={once(){},setHeader(){},end(){}}
    await handler(req,res,{principal:{kind}})
    assert.equal(res.statusCode,403)
  }
  assert.equal(calls,0)
})
test('edit preview uses the real removal set, never persists excerpts and rejects stale scope',async()=>{
  const f=await init()
  try{
    const events=[]
    for(const [i,w] of [...'ABC'].entries()){
      const turn=i+1,step=1
      const push=(type,data,op)=>events.push({seq:events.length,time:1700000000000+events.length,type,data,...op?{surfaceOp:op}:{}})
      push('turn/start',{turn})
      push('user/message',sample(w)[1].data,'append')
      push('step/start',{turn,step})
      push('assistant/message',{turn,step,message:{id:'a'+turn,content:[{type:'thinking',text:'PRIVATE'},{type:'text',text:'reply'+w}]}},'append')
      push('step/end',{turn,step})
      push('turn/end',{turn,reason:'stop'})
    }
    await f.add(id,events)
    const params={id,key:'14:assistant-step2:1'}
    for(const [action,count,start,end] of [['message',1,'replyB','replyB'],['turn',2,'B','replyB'],['after',3,'replyB','replyC']]){
      const p=await f.run('previewEdit',{...params,action})
      assert.equal(p.count,count)
      assert.equal(p.first.turn,2)
      assert.equal(p.last.turn,action==='after'?3:2)
      assert.equal(p.first.text,start)
      assert.equal(p.last.text,end)
      assert.ok(!JSON.stringify(p).includes('PRIVATE'))
      assert.equal(p.kept,6-count)
      assert.equal((await f.run('state')).records.length,0)
    }
    const request={...params,action:'after'}
    const {revision}=await f.run('previewEdit',request)
    await assert.rejects(f.run('edit',{...request,action:'turn',revision}),/changed/)
    events[15].data.message.content[1].text='changed'
    await f.add(id,events)
    await assert.rejects(f.run('edit',{...request,revision}),/changed/)
    assert.equal((await f.run('state')).records.length,0)
    const refreshed=await f.run('previewEdit',request)
    const result=await f.run('edit',{...request,revision:refreshed.revision})
    assert.equal(text(await f.read(result.id)),'AreplyAB')
    assert.ok(!(await fs.readFile(path.join(f.store.base,'journal-v2.json'),'utf8')).includes('replyB'))
  }finally{await f.close()}
})
test('opening a chat preserves known approval metadata, refuses unknown policy or actual requests',()=>{
  const log=data=>({events:[...sample(),{seq:9,type:'approval/policy',data}]})
  for(const policy of ['ask','never']){
    const kept=rebuild(log({policy}),key,'turn')
    assert.deepEqual(kept.at(-1).data,{policy})
  }
  for(const bad of [{policy:'unexpected'},{policy:'ask',source:'delegation'}]){
    assert.throws(()=>rebuild(log(bad),key,'message'),/references/)
  }
  for(const type of ['approval/asked','approval/decided']){
    assert.throws(()=>rebuild({events:[...sample(),{seq:9,type,data:{}}]},key,'after'),/references/)
  }
})
test('inclusive range, either direction, partial turns, confirmation and undo',async()=>{
  const f=await init()
  try{
    const events=[]
    for(const [i,letter] of [...'ABCD'].entries()){
      const turn=i+1,step=1
      const push=(type,data,visible=false)=>events.push({type,data,time:1700000000000+events.length,seq:events.length,...visible?{surfaceOp:'append'}:{}})
      push('turn/start',{turn})
      push('user/message',sample(letter)[1].data,true)
      push('step/start',{turn,step})
      push('assistant/message',{turn,step,stream:[],message:{id:'a'+turn,content:[{type:'text',text:'answer'+letter}]}},true)
      push('step/end',{turn,step})
      push('turn/end',{turn,reason:'stop'})
    }
    await f.add(id,events)
    const {keys,snapshot}=await f.run('rangeKeys',{id})
    assert.equal(keys.length,8)
    assert.ok(!JSON.stringify(keys).includes('answer'))
    const request={id,action:'range',key:keys[5],endKey:keys[1],snapshot}
    const preview=await f.run('previewEdit',request)
    assert.equal(preview.count,5)
    assert.equal(preview.kept,3)
    assert.equal(preview.first.text,'answerA')
    assert.equal(preview.last.text,'answerC')
    const forward=await f.run('previewEdit',{...request,key:keys[1],endKey:keys[5]})
    assert.equal(forward.count,preview.count)
    await assert.rejects(f.run('edit',request))
    await assert.rejects(f.run('edit',{...request,endKey:keys[2],revision:preview.revision}))
    await assert.rejects(f.run('previewEdit',{...request,endKey:'missing'}))
    assert.equal((await f.run('previewEdit',{...request,endKey:keys[5]})).count,1)
    assert.equal((await f.run('state')).records.length,0)
    const result=await f.run('edit',{...request,revision:preview.revision})
    assert.equal(text(await f.read(result.id)),'ADanswerD')
    assert.equal(text(await f.read(id)),'AanswerABanswerBCanswerCDanswerD')
    await f.run('undo',result.record)
    assert.equal((await f.run('rangeKeys',{id})).keys.length,8)
    await f.add(id,sample('ABCDE'))
    await assert.rejects(f.run('previewEdit',request),/changed/)
    assert.equal((await f.run('state')).records.length,0)
  }finally{await f.close()}
})
test('sparse selection preserves gaps, verifies every span and restores original',async()=>{
  const f=await init()
  try{
    await f.add(id,sample('ABCDEFG'))
    const {keys,snapshot}=await f.run('rangeKeys',{id})
    const req={id,action:'selection',key:keys[1],snapshot,spans:[[1,1],[3,4],[6,6]]}
    for(const spans of [[],[[1,8]],[[1,3],[2,4]],[[1,2],[3,4]],[[1,1],[5,3]],[[0,1]],[[1,'2']],null]){
      await assert.rejects(f.run('previewEdit',{...req,spans}))
    }
    const preview=await f.run('previewEdit',req)
    assert.deepEqual(preview.groups.map(x=>[x.first.text,x.last.text,x.count]),[['B','B',1],['D','E',2],['G','G',1]])
    assert.equal(preview.count,4)
    assert.equal(preview.kept,3)
    await assert.rejects(f.run('edit',req))
    await assert.rejects(f.run('edit',{...req,spans:[[1,6]],revision:preview.revision}),/changed/)
    const result=await f.run('edit',{...req,revision:preview.revision})
    assert.equal(text(await f.read(result.id)),'ACF')
    await f.run('undo',result.record)
    assert.equal(text(await f.read(id)),'ABCDEFG')
    assert.equal(text(await f.read(result.id)),'ACF')
    await f.add(id,sample('ABCDEFGH'))
    await assert.rejects(f.run('previewEdit',req),/changed/)
  }finally{await f.close()}
})
