import path from 'node:path'
import os from 'node:os'
import {openStore} from './lib/store.js'
import {adapter} from './lib/host.js'
import {service} from './lib/service.js'
import {endpoint} from './lib/http.js'

export const name='dsh-chat-plus'
export const inject=['webServer','sessions','sessionQuery','sessionController','sessionPersistence',
  'sessionData','workspaceRegistry','agents','tools']

export function apply(ctx){
  const home=path.resolve(process.env.DSH_HOME||path.join(os.homedir(),'.dsh'))
  ctx.effect(()=>{
    const ready=openStore(home).then(async store=>{
      try{return await service(store,adapter(ctx,store))}
      catch(e){await store.close();throw e}
    })
    const warn=()=>ctx.logger?.warn?.('Chat Plus: operation unavailable, inspect local recovery state.')
    ready.catch(warn)
    const off=ctx.webServer.register({kind:'exact',auth:'required',path:'/api/dsh-chat-plus/v2',handler:endpoint(ready)})
    const clock=setInterval(()=>ready.then(s=>s.run('sweep')).catch(warn),3000)
    clock.unref?.()
    return async()=>{
      clearInterval(clock)
      off()
      await ready.then(s=>s.close()).catch(warn)
    }
  },'DSH Chat Plus')
}
