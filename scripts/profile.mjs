import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {createHash} from 'node:crypto'
import {safe,exists} from '../lib/store.js'
const [install,home,name,profile,root,action]=process.argv.slice(2)
const id='dsh-chat-plus'
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
function assert(ok,msg){if(!ok)throw Error(msg)}
function write(file,value){
  const temp=file+'.'+randomUUID()
  fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',flush:true})
  fs.renameSync(temp,file)
}
assert(/^[a-zA-Z0-9_-]+$/.test(name)&&path.relative(path.join(home,'profiles',name),profile)==='','Unexpected profile location')
const manifest=await safe(path.join(profile,'package.json'))
const folder=await safe(path.join(home,'chat-plus','install',name))
const planFile=await safe(path.join(folder,'transaction.json'))
const backup=await safe(path.join(folder,'previous.json'))
const moduleDir=path.join(profile,'node_modules',id)
await safe(path.dirname(moduleDir))
await safe(path.join(profile,'pnpm-lock.yaml'))
await safe(path.join(profile,'cordis.patch.yml'))
await safe(path.join(root,'package.json'))
assert(read(path.join(root,'package.json')).name===id,'Wrong package')
assert(!await exists(path.join(home,'chat-plus','writer.lock'))||action!=='install','Exit DSH first. If a stale writer remains, reopen and close the original installation.')
const fd=fs.openSync(path.join(install,'resources','app.asar'),'r')
function bytes(off,n){
  assert(n>0&&n<32000000,'Invalid archive')
  const b=Buffer.alloc(n)
  assert(fs.readSync(fd,b,0,n,off)===n,'Short read')
  return b
}
const head=bytes(0,16)
const tree=JSON.parse(bytes(16,head.readUInt32LE(12)))
function version(file){
  const entry=file.split('/').reduce((n,k)=>n.files[k],tree)
  return JSON.parse(bytes(8+head.readUInt32LE(4)+Number(entry.offset),entry.size)).version
}
const v=version('dsh/node_modules/@deepseek-ai/dsh/package.json')
assert(v===version('package.json')&&v==='0.4.0-rc.1','Only DSH 0.4.0-rc.1 has been inspected')
fs.closeSync(fd)
const pkg=read(manifest)
const bundles=pkg.dsh.profile.bundles
assert(Array.isArray(bundles),'Missing bundles')
const dep=pkg.dependencies?.[id]??null
const prev={dep,enabled:bundles.includes(id)}
function others(p){
  const snap=structuredClone(p)
  snap.dependencies??={}
  delete snap.dependencies[id]
  snap.dsh.profile.bundles=snap.dsh.profile.bundles.filter(x=>x!==id)
  return createHash('sha256').update(JSON.stringify(snap,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex')
}
if(action==='verify'){
  const plan=read(planFile)
  assert(plan.others===others(pkg),'Other profile entries changed. Inspect before continuing.')
  if(plan.target){
    assert(dep===plan.target&&fs.realpathSync(moduleDir)===fs.realpathSync(plan.target.slice(5)),'Link mismatch')
    assert(read(path.join(moduleDir,'package.json')).name===id,'Wrong installed module')
  }else assert(!dep&&!prev.enabled,'Removal failed')
  if(plan.target&&prev.enabled!==plan.enabled){
    pkg.dsh.profile.bundles=bundles.filter(x=>x!==id)
    if(plan.enabled)pkg.dsh.profile.bundles.push(id)
    write(manifest,pkg)
  }
  fs.unlinkSync(planFile)
  console.log('DSH '+v+' · verified')
}else{
  fs.mkdirSync(folder,{recursive:true})
  let next=action==='restore'?read(backup):action==='install'?{dep:'link:'+root.replaceAll('\\','/'),enabled:dep?prev.enabled:true}:{dep:null,enabled:false}
  if(next.dep){
    assert(next.dep.startsWith('link:')&&path.isAbsolute(next.dep.slice(5)),'Rollback needs an absolute local link')
    const target=await safe(path.join(next.dep.slice(5),'package.json'))
    assert(read(target).name===id,'Unexpected rollback package')
  }
  if(dep)assert(dep.startsWith('link:')&&path.isAbsolute(dep.slice(5)),'Only local link installs are supported')
  if(dep===next.dep&&prev.enabled===next.enabled&&(!dep||(await exists(moduleDir)&&fs.realpathSync(moduleDir)===fs.realpathSync(next.dep.slice(5))))){
    console.log('{"command":"noop"}')
  }else{
    if(action!=='restore')write(backup,prev)
    const plan={command:next.dep?'add':'remove',target:next.dep,enabled:next.enabled,others:others(pkg)}
    write(planFile,plan)
    console.log(JSON.stringify({command:plan.command,target:plan.target}))
  }
}
