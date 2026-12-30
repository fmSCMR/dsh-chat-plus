    function apply(ctx){
      const language=()=>ctx.locale.getSnapshot().active.startsWith('zh')
      const t=(zh,en)=>language()?zh:en
      const labels={
        manage:['对话管理','Manage'],search:['查找原文','Find messages'],favorites:['收藏','Saved'],
        trash:['回收站','Trash'],undo:['撤销记录','Undo history'],sources:['删减来源','Originals'],
        temp:['临时聊天','Temporary'],export:['导出','Export'],restore:['恢复','Restore'],
        archive:['归档','Archive'],purge:['彻底删除','Erase'],move:['移入回收站','Move to trash'],
        quick:['快速聊天','Quick chat'],last:['上次快速聊天','Last quick chat'],cancel:['取消','Cancel'],
        close:['关闭','Close'],save:['保存','Save'],note:['备注','Note'],tags:['标签','Tags'],
        star:['收藏消息','Save message'],unstar:['取消收藏并移除备注','Remove bookmark and note'],
        selection:['删除选中消息','Remove selected messages'],range:['批量选择删除','Remove message range'],
        message:['删除此消息','Remove message'],turn:['删除本轮对话','Remove turn'],
        after:['删除此消息及后续内容','Remove from here'],all:['全部','All'],
        empty:['没有符合条件的记录','No matching records'],wait:['正在读取…','Loading…'],
        pinned:['已跳过置顶对话','Skipped pinned chat'],archived:['已归档','Archived'],missing:['原文不可用或已变更','Original unavailable or changed'],
        changed:['记录状态已变化，请刷新后重试','State changed. Refresh and retry.'],
        backend:['此存储后端不支持安全操作','Unsupported storage backend'],
        live:['宿主仍持有会话。请重启 DSH，先从管理页移除，不要打开该会话。','Still open in DSH. Restart and move it before opening it.'],
        busy:['会话正在运行，已停止操作','Session is busy. Operation stopped.'],
        branch:['存在分支依赖，已保留','Branch dependency. Kept intact.'],
        references:['含压缩、工具、附件或无法安全重建的引用，已保留','Unsupported references, tools, attachments or summary. Kept intact.'],
        collision:['ID 或目录冲突。原件保留在独立保管目录，未覆盖。','ID or folder conflict. Kept in the vault without overwriting.'],
        expired:['撤销期已过，请检查回收站或删减来源','Undo expired. Check Trash or Originals.'],
        pure:['无法验证零工具，未打开会话','Cannot verify zero tools. Session not opened.'],
        conflict:['快捷键冲突或无效','Shortcut conflict or invalid key'],
        extra:['额外文件或历史版本存在，拒绝移除','Extra or historical files found. Move refused.'],
        path:['不安全的路径或链接','Unsafe path or link'],locked:['已有写入进程或锁，请先退出其他实例','Writer locked. Close other instances.'],
        review:['需要核对，请保留文件','Needs review. Keep files.'],denied:['仅限本机所有者','Local owner required'],
        unsafe:['操作未完成。请检查宿主支持、可用空间、目录权限及恢复记录。','Incomplete. Check host support, disk space, permissions and recovery records.'],
        settings:['设置无效','Invalid settings'],longPath:['导出路径过长','Export path too long'],
        ok:['已完成','Done'],retry:['重试失败项','Retry failed'],keep:['转普通对话','Keep chat'],end:['结束并清理','End and clean up']
      }
      const L=k=>t(...(labels[k]||labels.unsafe))
      const state=createStore(null),panel=createStore(null),notice=createStore(''),clock=createStore(0)
      const client={menus:ctx.contextMenus,currentSessionId:null}
      const lifetime=new AbortController()
      const api=(op,b,signal)=>apiCall(op,b,signal||lifetime.signal)
      const show=(page='manage',extra={})=>panel.set({page,...extra})
      let messageTimer,refreshId=0,disposed=false,busy=false
      function tell(s){
        if(disposed)return
        clearTimeout(messageTimer)
        notice.set(s)
        messageTimer=setTimeout(()=>notice.set(''),6000)
      }
      function failure(e){if(!disposed&&e.name!=='AbortError')tell(L(e.message))}
      async function refresh(){
        const n=++refreshId, data=await api('state')
        if(n===refreshId&&!disposed){
          state.set(data)
          clock.set(data.now-Date.now())
        }
      }
      const sync=()=>{refresh().catch(failure);Promise.resolve(ctx.get('sessions')?.refresh?.()).catch(failure)}
      async function go(id){
        const sessions=ctx.get('sessions')
        for(let attempt=0;attempt<3&&!disposed;attempt++){
          await sessions.refresh()
          if(sessions.list.getSnapshot().byId[id])break
          await new Promise(resolve=>setTimeout(resolve,180))
        }
        if(!disposed)ctx.get('uiWorkspace').openSession(id)
      }
      const close=()=>panel.set(null)
      const button=(title,onClick,kind='',disabled=false)=>h('button',{type:'button',className:'cp-b '+kind,onClick,disabled,title},title)
      const field=(title,value,onChange,type='text',extra={})=>h('input',{type,'aria-label':title,placeholder:title,title,value,onChange:e=>onChange(e.target.value),...extra})
      const select=(title,value,values,onChange)=>h('select',{title,'aria-label':title,value,onChange:e=>onChange(e.target.value)},values.map(([k,label])=>h('option',{value:k,key:k},label)))
      const check=(title,value,onChange)=>h('label',{className:'cp-check'},h('input',{type:'checkbox',checked:!!value,onChange:e=>onChange(e.target.checked)}),title)
      const risk=t('仅创建删减副本，原件归档保留，可在“删减来源”恢复。不会撤销工具或文件操作。','Creates a revised copy and archives the original. Restore it under Originals. File and tool actions remain in effect.')
      const tempInfo=t('仅纯聊天。记录会落盘，点“结束并清理”后清理本机会话日志。崩溃后在此重试。宿主搜索、缓存、日志、附件和服务端可能留存。转普通对话后仍按纯聊天限制。停用插件会解除额外限制。','Chat only. Stored locally until you end it here. Retry after a crash. Host search, caches, logs, attachments and server copies may persist. Disabling this plugin removes its tool restrictions.')
      function feedback(result){
        if(result.record){
          const s=state.get()
          state.set({...s,records:[...s.records.filter(x=>x.token!==result.record.token),result.record]})
          clock.set(result.now-Date.now())
          tell(result.record.kind==='source'?t('已创建删减副本，原件已归档','Revised copy created. Original archived.'):t('已移入回收站','Moved to trash'))
        }else if(result.child)show('versions',result)
        else if(result.file)tell(result.file)
        else if(result.orphan)tell(t('原工作区缺失，已恢复到未分组','Workspace missing. Restored ungrouped.'))
        else tell(L('ok'))
        sync()
      }
      async function run(op,b={},open=false){
        if(busy||disposed)return
        busy=true
        try{
          const result=await api(op,b)
          if(disposed)return
          feedback(result)
          if(op==='trash'&&b.id===client.currentSessionId||op==='temporary'&&b.action==='end'&&client.currentSessionId===b.id)ctx.get('uiWorkspace').startSession()
          if(open&&result.id){
            if(!disposed){close();await go(result.id)}
          }
          if(result.fallback)tell(t('模型不可用，本次跟随 DSH','Model unavailable. Using the DSH default.'))
        }catch(e){failure(e);sync()}finally{busy=false}
      }
      function ask(text,fn){
        const prior=panel.get()
        show('confirm',{text,prior,fn})
      }
      function effective(spec){
        return spec==='Ctrl+Alt+N'&&conflict(spec)?'Ctrl+Alt+Shift+N':spec
      }
      function conflict(spec){
        const {modifiers,key}=parseShortcut(spec)
        const code=/^[A-Z]$/.test(key)?'Key'+key:/^\d$/.test(key)?'Digit'+key:key==='SPACE'?'Space':key
        try{
          const result=ctx.get('shortcuts')?.describeBinding({code,modifiers:[...modifiers].map(m=>m==='ctrl'?'control':m)})
          return !!(result?.issue||result?.conflicts.length)
        }catch{return true}
      }
      const turnLabel=n=>t('第 '+n+' 轮','Turn '+n)
      function requestEdit(id,key,action,confirm){
        const request={id,key,action}
        if(client.currentSessionId!==id)return tell(L('changed'))
        if(!confirm)return run('edit',request,true)
        show('preview',{request})
      }
      function menus(){
        const menu=(id,label,run,danger=false)=>({id:'cp-'+id,label,run,danger})
        const registrations=['session','chatMessage'].map((target,i)=>client.menus.register({
          id:'chat-plus.'+target,target,order:800,
          resolve(value){
            const s=state.get(),id=value.sessionId,key=value.nodeKey
            if(!s||!id||s.temps.some(x=>x.id===id)||s.records.some(x=>x.id===id))return []
            const cfg=s.settings,items=[]
            if(i){
              const star=s.stars.find(x=>x.id===id&&x.key===key)
              items.push(menu('star',L(star?'unstar':'star'),()=>star?ask(L('unstar'),()=>run('favorite',{uid:star.uid,remove:true})):run('favorite',{id,key}),!!star))
              items.push(menu('copy',t('复制消息文本','Copy message text'),async()=>{
                try{await navigator.clipboard.writeText((await api('locate',{id,key})).text);tell(L('ok'))}catch(e){failure(e)}
              }))
            }
            items.push(menu('export',L('export')+'…',()=>show('export',{targets:[{id,key}]})))
            if(i){
              if(cfg.enableDeleteMessage)items.push(menu('range',L('range'),()=>startPicking(id),true))
              for(const [action,enabled] of [['message',cfg.enableDeleteMessage],['turn',cfg.enableDeleteTurn],['after',cfg.enableDeleteAfter]]){
                if(enabled)items.push(menu(action,L(action),()=>requestEdit(id,key,action,cfg.confirmDeleteMessage),true))
              }
            }else if(cfg.enableDeleteSession){
              const move=()=>run('trash',{id})
              items.push(menu('trash',L('move'),()=>cfg.confirmDeleteSession?ask(L('move')+' · '+(value.displayTitle||id),move):move(),true))
            }
            items[0].separatorBefore=true
            return items
          }
        }))
        return ()=>registrations.forEach(off=>off())
      }
