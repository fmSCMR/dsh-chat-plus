import {check, HttpError, isObject} from './options.js'
import {digest} from './store.js'
function turnAtSeqMap(events) {
  const result = new Map()
  let current = null
  for (const event of events) {
    if (event.type === 'turn/start') current = event.data?.turn ?? null
    if (event.type === 'turn/end' && current === event.data?.turn) current = null
    result.set(event.seq, current)
  }
  return result
}

function removedSeqsFor(events, target, action) {
  const removed = new Set()
  if (action === 'message') {
    if (target.kind === 'user') {
      removed.add(target.seq)
    } else {
      for (const event of events) {
        if (!['assistant/message','assistant/attempt'].includes(event.type)) continue
        if (event.data?.turn === target.turn && event.data?.step === target.step) removed.add(event.seq)
      }
    }
    return removed
  }
  if (action === 'turn') {
    if (!Number.isInteger(target.turn)) throw new HttpError(409, '无法确定目标消息所属的轮次')
    const turns = turnAtSeqMap(events)
    for (const event of events) {
      if (event.type === 'system/message' && event.data?.turn === target.turn) check(false,'references')
      if (event.type === 'user/message') {
        if (turns.get(event.seq) === target.turn) removed.add(event.seq)
        continue
      }
      if (event.data?.turn === target.turn || (turns.get(event.seq)===target.turn && ['request/header','request/context','llm/retry','llm/retry-started'].includes(event.type))) removed.add(event.seq)
    }
    return removed
  }
  throw new HttpError(400, '不支持的消息删除方式')
}

// Spans index the complete, fingerprinted visible history, not mounted nodes.
// Reject malformed, overlapping or out-of-order spans instead of widening them.
function selectMessages(rows,first,spans){
  check(Array.isArray(spans)&&spans.length>0,'changed')
  let previous=-2
  const selected=[]
  for(const span of spans){
    check(Array.isArray(span)&&span.length===2&&span.every(Number.isSafeInteger),'changed')
    const [lo,hi]=span
    check(lo>previous+1&&lo<=hi&&hi<rows.length,'changed')
    for(let i=lo;i<=hi;i++)selected.push(rows[i])
    previous=hi
  }
  check(selected[0]===first,'changed')
  return selected
}

function omitSelected(events,turns,selected){
  const removed=new Set(selected.map(m=>m.seq))
  const complete=new Set(), steps=new Set()
  for(const m of selected){
    const turn=turns.get(m.seq)
    check(Number.isSafeInteger(turn),'references')
    complete.add(turn)
    if(m.role==='assistant'){
      const d=events[m.seq].data
      check(d.turn===turn,'references')
      steps.add(turn+':'+d.step)
    }
  }
  for(const e of events){
    if(['user/message','assistant/message'].includes(e.type)&&!removed.has(e.seq))complete.delete(turns.get(e.seq))
    if(e.type==='system/message')complete.delete(e.data.turn)
    if(e.type==='assistant/attempt'&&steps.has(e.data.turn+':'+e.data.step))removed.add(e.seq)
  }
  for(const e of events){
    if(complete.has(e.data?.turn)||
      (complete.has(turns.get(e.seq))&&['request/header','llm/retry','llm/retry-started'].includes(e.type)))removed.add(e.seq)
  }
  const shift=new Map()
  let skipped=0
  for(const e of events)if(e.type==='turn/start'){
    if(complete.has(e.data.turn))skipped++
    else shift.set(e.data.turn,e.data.turn-skipped)
  }
  return {removed,shift,selected}
}

function rebuildEvents(events, removed) {
  const kept = events.filter((event) => !removed.has(event.seq) && event.type !== 'session/end-seed')
  const map = new Map(kept.map((event, index) => [event.seq, index]))
  const mapSeq = (oldSeq) => {
    if (!Number.isInteger(oldSeq) || !map.has(oldSeq)) {
      throw new HttpError(409, '删除目标被其他会话记录引用，无法安全重建该会话；已取消操作')
    }
    return map.get(oldSeq)
  }
  const output = kept.map((event, index) => {
    const copy = structuredClone(event)
    copy.seq = index
    if (Array.isArray(copy.sourceEventSeqs)) copy.sourceEventSeqs = copy.sourceEventSeqs.map(mapSeq)
    if (copy.type === 'developer/message' && Number.isInteger(copy.data?.headerSeq)) {
      copy.data.headerSeq = mapSeq(copy.data.headerSeq)
    }
    return copy
  })
  return { events: output }
}

export function visible(log, tools=false){
  const rows=[]
  for(const e of log.events){
    const d=e.data
    if(e.hidden||d?.hidden||d?.message?.hidden||[e,d,d?.message].some(x=>x?.visibility&&!['visible','public'].includes(x.visibility)))continue
    if(tools && ['tool/call','tool/result'].includes(e.type)){
      // Summarize only the visible occurrence. Never copy arguments or results.
      rows.push({role:'tool',text:e.type,time:e.time,seq:e.seq})
      continue
    }
    if(e.surfaceOp!=='append')continue
    let role,key
    if(e.type==='user/message'&&d?.source?.kind==='user'&&d.id!=null){
      role='user';key='13:input-message'+d.id
    }else if(e.type==='assistant/message'&&Number.isInteger(d.turn)&&Number.isInteger(d.step)){
      role='assistant';key='14:assistant-step'+d.turn+':'+d.step
    }else continue
    const blocks=role==='user'?d.content:d.message?.content
    const text=(blocks||[]).filter(b=>b.type==='text' && !b.hidden && !b.internal && !b.private &&
      (!b.visibility || ['visible','public'].includes(b.visibility)) && typeof b.text==='string').map(b=>b.text).join('\n')
    if(text)rows.push({role,key,text,time:e.time,seq:e.seq,hash:digest(JSON.stringify([role,role==='user'?d.id:(d.message?.id??key),e.time,text]))})
  }
  return rows
}

export function match(rows,key,hash) {
  const hit=rows.filter(r=>r.key===key && key)
  check(hit.length===1 && (!hash || hash===hit[0].hash),'missing')
  return hit[0]
}

const supported=new Set(('user/message assistant/message assistant/attempt turn/start turn/end step/start step/end system/message developer/message session/title session/title-llm-request session/end-seed llm/retry llm/retry-started request/context request/header model/selection agent-preset/selected agent/inbox/spliced permission/preset approval/policy sandbox/mode plan/mode environment/change workspace/changes').split(' '))
function validateRefs(obj,depth=0){
  if(!obj||typeof obj!=='object')return
  check(depth<30,'references')
  for(const [k,v] of Object.entries(obj)){
    check(!/(?:seqs?|seqrange|refseq|eventindex)$/i.test(k)||(!depth&&k==='headerSeq'),'references')
    validateRefs(v,depth+1)
  }
}

export function rebuild(log,key,action){
  return planEdit(log,key,action).seed
}

// The preview and the copy share the same event selection, even when the
// viewport has unloaded earlier turns or a turn includes multiple prompts.
export function planEdit(log,key,action,endKey,spans){
  const {events}=log
  const rows=visible(log)
  const m=match(rows,key)
  const e=events[m.seq]
  const turns=turnAtSeqMap(events)
  const target={kind:m.role,seq:m.seq,turn:turns.get(m.seq),step:e.data.step}
  check(Number.isInteger(target.turn),'references')
  for(const [i,row] of events.entries()){
    check(row.seq===i && supported.has(row.type) && !isObject(row.surfaceOp),'references')
    // Opening a desktop session appends this setting even for text-only chats.
    // Preserve it verbatim. Actual approval requests and decisions stay unsupported.
    if(row.type==='approval/policy')check(['ask','never'].includes(row.data?.policy)&&Object.keys(row.data).length===1,'references')
    if(row.type==='user/message'||row.type==='assistant/message'){
      const blocks=row.data.message?.content??row.data.content
      check(Array.isArray(blocks) && blocks.every(b=>['text','thinking','reasoning'].includes(b.type)),'references')
      check(!row.data.attachments?.length&&!row.data.references?.length,'references')
    }
    if(!['session/title','session/title-llm-request','request/context','agent/inbox/spliced'].includes(row.type))validateRefs(row.data)
  }
  let range
  if(action==='range'){
    const end=match(rows,endKey)
    const lo=Math.min(m.seq,end.seq),hi=Math.max(m.seq,end.seq)
    range=omitSelected(events,turns,rows.filter(r=>r.seq>=lo&&r.seq<=hi))
  }else if(action==='selection'){
    range=omitSelected(events,turns,selectMessages(rows,m,spans))
  }
  const removed=range?.removed??removedSeqsFor(events,target,action==='after'?'message':action)
  if(action==='after'){
    const start=events.find(x=>x.type==='step/start'&&x.data.turn===target.turn&&x.data.step===target.step)
    const first=events.find(x=>x.type==='turn/start'&&x.data.turn===target.turn)
    const earlier=events.some(x=>x.type==='user/message' && x.seq<m.seq && turns.get(x.seq)===target.turn)
    const boundary=m.role==='assistant'?start:earlier?e:first
    check(boundary,'references')
    for(const x of events)if(x.seq>=boundary.seq)removed.add(x.seq)
  }
  check(removed.has(m.seq),'references')
  // Inbox snapshots and request payloads may duplicate removed user text.
  for(const row of events){
    if(['session/title','agent/inbox/spliced','request/context','session/title-llm-request'].includes(row.type))removed.add(row.seq)
  }
  const seed=rebuildEvents(events,removed).events
  if(range){
    for(const row of seed){
      const n=row.data?.turn
      if(range.shift.has(n))row.data.turn=range.shift.get(n)
    }
    const expected=rows.filter(r=>!removed.has(r.seq))
    const remaining=visible({events:seed})
    check(expected.length===rows.length-range.selected.length && remaining.length===expected.length&&
      remaining.every((r,i)=>r.role===expected[i].role&&r.text===expected[i].text&&r.time===expected[i].time),'references')
  }
  if(action==='turn'){
    for(const row of seed)if(Number.isInteger(row.data?.turn)&&row.data.turn>target.turn)row.data.turn--
  }
  if(action==='after'&&seed.findLast(x=>x.type.startsWith('turn/'))?.type==='turn/start'){
    const end=events.find(x=>x.type==='turn/end'&&x.data.turn===target.turn)
    check(end && !end.sourceEventSeqs,'references')
    seed.push({...end,seq:seed.length})
  }
  check(!visible({events:seed}).some(r=>r.hash===m.hash),'references')
  const omitted=rows.filter(row=>removed.has(row.seq))
  const snippet=row=>{
    const text=row.text.slice(0,240).replace(/\s+/g,' ').trim()
    const short=Array.from(text).slice(0,100).join('')
    return {role:row.role,turn:turns.get(row.seq),text:short+(text!==short||row.text.length>240?'…':'')}
  }
  const count=omitted.length
  check(count>0 && (action!=='message'||count===1),'references')
  const summary={count,kept:rows.length-count,first:snippet(omitted[0]),last:snippet(omitted.at(-1))}
  if(action==='selection'){
    summary.groups=spans.map(([lo,hi])=>({
      first:snippet(rows[lo]),last:snippet(rows[hi]),count:hi-lo+1,start:lo+1,end:hi+1
    }))
  }
  return {seed,summary}
}
