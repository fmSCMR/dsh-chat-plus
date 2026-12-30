import fs from 'node:fs/promises'
import path from 'node:path'
import {check} from './options.js'
import {safe} from './store.js'

export function sanitize(s,extra=false) {
  let v=String(s)
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[secret]')
    .replace(/(?:^|\n)[ \t]*(?:[<>] )?(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token)\s*:[^\n]*/gi,'\n[secret]')
    .replace(/(?:bearer\s+[\w.+/=-]+|(?:sk[-_]|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w.-]{6,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/gi,'[secret]')
    .replace(/(?:api[-_ ]?key|passw(?:or)?d|secret|(?:access[-_ ]?|refresh[-_ ]?)?token|authorization|credential|密码|密钥)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,'[secret]')
    .replace(/(https?:\/\/)[^/\s]+:[^/\s]+@/gi,'$1[secret]@')
  if(extra)v=v.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[email]')
    .replace(/(?:\+?\d[ ()-]*){10,18}/g,'[number]').replace(/(?:[a-z]:[\\/]users[\\/]|\/(?:home|Users)\/)[^\\/\s]+/gi,'[home]')
  return v
}

const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')
export function render(rows,{format,timestamps,redact}) {
  check(['md','txt','json','html'].includes(format),'format')
  const messages=rows.map(({role,text,time})=>({role,text:sanitize(text,redact),
    ...(timestamps && Number.isFinite(time)?{time:new Date(time).toISOString()}:{})}))
  if(format==='json')return JSON.stringify(messages,null,2)
  const html=format==='html'
  const body=messages.map(m=>{
    const label=m.role+(m.time?' · '+m.time:'')
    return html?'<article><h2>'+escape(label)+'</h2><pre>'+escape(m.text)+'</pre></article>':
      (format==='md'?'## ':'')+label+'\n\n'+m.text
  }).join('\n\n')
  return html?'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>DSH Chat Plus</title><style>body{max-width:52rem;margin:4vh auto;padding:1rem;font:16px/1.6 system-ui;color:#253448}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:1rem;color:#17685f;border-top:1px solid #ddd;padding-top:1rem}</style>'+body:body
}

export async function saveExport(base,rows,opt) {
  check(rows.length,'missing')
  const content=render(rows,opt)
  const out=await safe(path.join(base,'exports'))
  await fs.mkdir(out,{recursive:true})
  // Titles and workspace paths never become file names.
  const stem='DSH-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)
  for(let i=0;i<10000;i++){
    const file=path.join(out,stem+(i?'-'+i:'')+'.'+opt.format)
    check(file.length<=245,'longPath')
    let h
    try{ h=await fs.open(file,'wx',0o600) }
    catch(e){if(e.code==='EEXIST')continue;throw e}
    try{await h.writeFile(content);await h.sync()}
    catch(e){await h.close();await fs.unlink(file).catch(()=>{});throw e}
    await h.close()
    return file
  }
  check(false,'write')
}
