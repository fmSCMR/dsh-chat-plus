import fs from 'node:fs/promises'
import path from 'node:path'
import {randomUUID, createHash} from 'node:crypto'
import {check, defaults, options} from './options.js'

export const digest = value => createHash('sha256').update(value).digest('hex')
export const exists = file => fs.lstat(file).catch(e => {
  if (e.code !== 'ENOENT') throw e
  return null
})

// Never follow an existing ancestor through a junction or a symbolic link.
export async function safe(file) {
  const abs = path.resolve(file)
  check(abs === file && !/^\\\\/.test(file), 'path')
  let here = path.parse(abs).root
  for (const part of abs.slice(here.length).split(path.sep)) {
    check(part && !/[. ]$|[:\x00-\x1f]/.test(part), 'path')
    here = path.join(here,part)
    const st = await exists(here)
    if (!st) break
    check(!st.isSymbolicLink() && (st.isDirectory() || (st.isFile() && st.nlink===1)), 'path')
    check(path.relative(here,await fs.realpath(here))==='', 'path')
  }
  return abs
}

export async function json(file, fallback) {
  await safe(file)
  if (!await exists(file)) return fallback
  return JSON.parse(await fs.readFile(file,'utf8'))
}

async function atomic(file,data) {
  await safe(file)
  const tmp = file + '.' + randomUUID() + '.tmp'
  const handle = await fs.open(tmp,'wx',0o600)
  try {
    await handle.writeFile(JSON.stringify(data))
    await handle.sync()
  } finally { await handle.close() }
  await fs.rename(tmp,file)
}

export async function openStore(home) {
  const base = await safe(path.join(home,'chat-plus'))
  await fs.mkdir(base,{recursive:true})
  const file = path.join(base,'journal-v2.json')
  const lock = await safe(path.join(base,'writer.lock'))
  // Lock creation is exclusive. An ambiguous PID never grants a second writer.
  if (await exists(lock)) {
    const pid=Number(await fs.readFile(lock,'utf8'))
    check(Number.isSafeInteger(pid) && pid>0,'locked')
    try {process.kill(pid,0); check(false,'locked')} catch(e) {if(e.code!=='ESRCH')throw e}
    // Only one recovering process may retire this stale lock.
    const claim=await safe(lock+'.recovery')
    await fs.mkdir(claim)
    try{
      check((await fs.readFile(lock,'utf8'))===String(pid),'locked')
      await fs.unlink(lock)
    } finally { await fs.rmdir(claim) }
  }
  await fs.writeFile(lock,String(process.pid),{flag:'wx'})
  const identity=await fs.stat(lock,{bigint:true})
  async function validate(){
    await safe(lock)
    const actual=await fs.stat(lock,{bigint:true})
    check(actual.ino===identity.ino && actual.dev===identity.dev,'locked')
  }
  const close=async()=>{await validate();await fs.unlink(lock)}
  try {
    let data=await json(file,null)
    if(data===null) {
      const old=await json(path.join(base,'state.json'),{})
      const legacySettings=await json(path.join(base,'settings.json'),{})
      let settings,warning=0
      try{settings=options(legacySettings,defaults)}
      catch{
        settings=options({...legacySettings,quickChatShortcut:defaults.quickChatShortcut,enableQuickChat:false},defaults)
        warning=1
      }
      data={version:2,settings,records:[],stars:[],temps:[],legacy:[],quick:[],warnings:warning}
      const pending=Array.isArray(old.pending)?old.pending:[]
      for(const r of pending) {
        if(typeof r?.sessionId==='string')data.legacy.push(r.sessionId)
        data.warnings++
      }
      const trash=await safe(path.join(base,'trash'))
      if(await exists(trash)) data.warnings+=(await fs.readdir(trash)).length
      if(old.pending!==undefined&&!Array.isArray(old.pending))data.warnings++
      await atomic(file,data)
    }
    check(data.version===2 && ['records','stars','temps','legacy','quick'].every(k=>Array.isArray(data[k])),'journal')
    data.settings=options(data.settings,defaults)
    const tokens=new Set()
    for(const r of data.records) {
      check(typeof r?.token==='string' && !tokens.has(r.token),'journal')
      tokens.add(r.token)
    }
    let failed=false
    async function save(){
      await validate()
      check(!failed,'journal')
      try{await atomic(file,data)}
      catch(e){failed=true;throw e}
    }
    return {base,home,data,close,save,validate:async()=>{check(!failed,'journal');await validate()}}
  } catch(e){await close();throw e}
}

export function serial() {
  let tail=Promise.resolve()
  return fn=>{
    const current=tail.then(fn)
    tail=current.catch(()=>{})
    return current
  }
}
