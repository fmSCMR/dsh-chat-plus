      function Batch({p,s}){
        const [draft,setDraft]=useState(s.settings),[rows,setRows]=useState([]),[running,setRunning]=useState(false),[started,begin]=useState(false)
        const cancel=useRef(false),once=useRef(false)
        const op=p.op||'export'
        async function start(targets){
          if(once.current)return
          once.current=true
          cancel.current=false
          setRunning(true)
          begin(true)
          const output=[]
          for(const row of targets){
            if(cancel.current||disposed){output.push({row,status:L('cancel'),failed:true});continue}
            try{
              const result=await api(op,{...draft,id:row.id,key:row.key,token:row.token,confirm:row.token,batch:targets.length>1||!!p.back&&p.back==='manage'})
              if(result.record){feedback(result);if(row.id===client.currentSessionId)ctx.get('uiWorkspace').startSession()}
              output.push({row,status:result.file||(result.orphan?t('已恢复到未分组','Restored ungrouped'):L('ok'))})
            }catch(e){output.push({row,status:L(e.message),failed:e.message!=='pinned'})}
            setRows([...output])
          }
          setRows(output)
          setRunning(false)
          once.current=false
          if(!disposed)sync()
        }
        useEffect(()=>{
          if(op!=='export')void start(p.targets)
          return ()=>{cancel.current=true}
        },[])
        const retry=rows.filter(x=>x.failed).map(x=>x.row)
        return h(Fragment,null,h('h3',null,(op==='trash'?L('move'):L(op))+' × '+p.targets.length),
          !started&&h(Fragment,null,h(ExportFields,{draft,patch:(k,v)=>setDraft({...draft,[k]:v})}),
            button(t('保存到本机','Save locally'),()=>start(p.targets),'primary')),
          running&&button(L('cancel'),()=>{cancel.current=true}),
          rows.map(({row,status},i)=>h('article',{key:i},h('strong',null,row.title||row.id),h('p',null,status))),
          !running&&retry.length>0&&button(L('retry'),()=>start(retry)),
          !running&&button(t('返回','Back'),()=>show(p.back||'manage')))
      }
      const tabs=['manage','search','favorites','trash','undo','sources','temp']
      function EditPreview({request}){
        const [preview,setPreview]=useState(null),[error,setError]=useState('')
        useEffect(()=>{
          const ac=new AbortController()
          api('previewEdit',request,ac.signal)
            .then(x=>{if(!ac.signal.aborted)setPreview(x)})
            .catch(e=>{if(!ac.signal.aborted)setError(L(e.message))})
          return ()=>ac.abort()
        },[request])
        if(error)return h(Fragment,null,h('p',{role:'alert'},error),button(L('cancel'),close))
        if(!preview)return h('p',{role:'status'},L('wait'))
        const {first,last,count,kept,revision}=preview
        const entry=(row,label)=>h('div',{className:'cp-boundary'},
          h('strong',null,[label,Number.isInteger(row.turn)?turnLabel(row.turn):'',row.role==='user'?t('你','You'):t('助手','Assistant')].filter(Boolean).join(' · ')),
          h('p',null,row.text))
        function confirm(){
          close()
          if(request.action==='range'||request.action==='selection')stopPicking()
          if(client.currentSessionId!==request.id)return tell(L('changed'))
          void run('edit',{...request,revision},true)
        }
        const groupView=({first,last,count,start,end},i)=>h('div',{key:i,className:'cp-preview-group'},
          start&&h('strong',null,start===end?t('第 '+start+' 条','Message '+start):t('第 '+start+'–'+end+' 条','Messages '+start+'–'+end)),
          entry(first,count===1?t('仅此条','Only this message'):t('起点','From')),
          count>2&&h('small',null,t('中间还有 '+(count-2)+' 条消息','Plus '+(count-2)+' in between')),
          count>1&&entry(last,t('终点（含）','Through')))
        return h(Fragment,null,
          h('h3',{className:'danger'},L(request.action)),
          h('div',{className:'cp-scope'},
            h('strong',null,t('将移除 '+count+' 条可见消息，保留 '+kept+' 条','Visible messages · '+count+' removed, '+kept+' kept')),
            (preview.groups||[{first,last,count}]).map(groupView)),
          h('small',null,risk),
          h('div',{className:'cp-bar cp-preview-actions'},button(L('cancel'),close),
            button(t('确认移除 '+count+' 条','Remove '+count),confirm,'danger cp-remove')))
      }
      function Dialog({p,s,now}){
        const ref=useRef()
        const page=p.page
        useEffect(()=>{
          const node=ref.current
          node.showModal()
          return ()=>node.close()
        },[])
        const back=()=>page==='confirm'?panel.set(p.prior):close()
        let view
        if(page==='preview')view=h(EditPreview,{request:p.request})
        else if(page==='confirm')view=h(Fragment,null,h('p',null,p.text),
          h('div',{className:'cp-bar'},button(L('cancel'),back),button(t('确认','Confirm'),()=>{back();p.fn()},'danger')))
        else if(page==='versions')view=h(Fragment,null,
          h('h3',null,t('原件已恢复，续聊副本保留','Original restored. Continuation kept.')),
          h('p',null,p.changed?t('副本已有变化或状态未知','Copy changed or status unknown'):t('副本内容未变','Copy unchanged')),
          button(t('原件 ','Original ')+p.id,()=>jump({id:p.id})),button(t('副本 ','Copy ')+p.child,()=>jump({id:p.child})))
        else if(page==='temp')view=h(Fragment,null,h('p',null,tempInfo),
          button(t('新建临时聊天','New temporary chat'),()=>run('startTemp',{},true),'primary'),
          s.temps.map(row=>h('article',{key:row.id},row.id,row.stage!=='active'&&h('small',null,L('review')),
            h('div',{className:'cp-bar'},button(t('打开','Open'),()=>jump(row)),button(L('keep'),()=>run('temporary',{id:row.id,action:'keep'})),
            button(L('end'),()=>ask(L('end')+t('，本机会话记录不可恢复。','. Local log cannot be recovered.'),()=>run('temporary',{id:row.id,action:'end',confirm:row.id})),'danger')))))
        else if(page==='batch'||page==='export')view=h(Batch,{p,s})
        else view=h(Library,{key:page,page,s,now})
        return h('dialog',{className:'cp cp-dialog',ref,'aria-label':'DSH Chat Plus',onKeyDownCapture:e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();e.stopPropagation();back()}},onCancel:e=>{e.preventDefault();back()}},
          h('header',null,h('h2',null,'DSH Chat Plus'),page!=='preview'&&s.settings.enableQuickChat&&s.last&&button(L('last'),()=>run('last',{},true)),button(L('close'),back)),
          tabs.includes(page)&&h('nav',null,tabs.map(k=>h('button',{type:'button',key:k,'aria-pressed':page===k,onClick:()=>show(k)},L(k)))),
          s.warnings>0&&h('p',{className:'danger'},t('旧版数据已隔离保留，请查看迁移指南。','Legacy data preserved. See migration guide.')),
          h('main',null,view),h(Toast,{s,now}))
      }
      function Toast({s,now}){
        const text=useStore(notice)
        const pending=s?.records.filter(r=>r.undoUntil>now&&['stored','archived'].includes(r.stage))||[]
        if(!text&&!pending.length)return null
        return h('aside',{className:'cp cp-toast',role:'status'},text&&h('span',null,text),
          pending.slice(-3).reverse().map(r=>h('div',{key:r.token},h('span',null,r.title),
            button(t('撤销 ','Undo ')+duration(r.undoUntil-now),()=>run('undo',{token:r.token}),'primary'))),
          pending.length>0&&button(L('undo')+' · '+pending.length,()=>show('undo')))
      }
      function Overlay(props){
        const s=useStore(state),p=useStore(panel),skew=useStore(clock)
        const current=props.useSessions(selectMainViewSession)
        const [time,setTime]=useState(Date.now())
        const pick=useStore(picking)
        React.useLayoutEffect(()=>{
          client.currentSessionId=current
          if(picking.get()?.id!==current)stopPicking()
          const opened=panel.get()
          if(opened?.page==='preview'&&opened.request.id!==current)close()
        },[current])
        useEffect(()=>{
          if(pick&&!pick.root.isConnected)stopPicking()
        },[pick,time])
        useBridge()
        useEffect(()=>{
          const timer=setInterval(()=>setTime(Date.now()),500)
          return ()=>clearInterval(timer)
        },[])
        useEffect(()=>{
          if(s?.settings.startInQuickChat&&s.settings.enableQuickChat&&!sessionStorage.getItem(NS)){
            sessionStorage.setItem(NS,'1')
            void run('quick',{},true)
          }
        },[s])
        const temp=s?.temps.some(x=>x.id===current)
        const now=Math.max(time,Date.now())+skew
        return h(Fragment,null,h('style',null,css),
          pick&&pick.id===current&&h(RangePicker,{pick}),
          temp&&h('div',{className:'cp cp-banner'},button(L('temp')+' · '+L('end'),()=>show('temp'),'danger')),
          p&&s?h(Dialog,{p,s,now}):h(Toast,{s,now}))
      }
      function Side(props){
        const s=useStore(state)
        const cfg=s?.settings
        return h(Fragment,null,props.children,
          cfg?.enableQuickChat&&h('button',{type:'button',className:'cp-side',title:L('quick')+' · '+effective(cfg.quickChatShortcut),'aria-label':L('quick'),onClick:()=>run('quick',{},true)},h(QuickChatIcon,{})),
          h('button',{type:'button',className:'cp-side cp-tools',title:L('manage')+' · '+L('trash'),'aria-label':L('manage'),onClick:async()=>{try{await refresh();show()}catch(e){failure(e)}}},h(TrashIcon,{})))
      }
      ctx.effect(()=>{
        const off=menus()
        const hotkey=e=>{
          const cfg=state.get()?.settings
          if(e.isComposing||e.defaultPrevented||e.repeat||!cfg?.enableQuickChat||!shortcutMatches(e,effective(cfg.quickChatShortcut)))return
          if(conflict(effective(cfg.quickChatShortcut))){tell(L('conflict'));return}
          e.preventDefault()
          void run('quick',{},true)
        }
        window.addEventListener('keydown',hotkey)
        refresh().catch(failure)
        return ()=>{
          disposed=true
          lifetime.abort()
          stopPicking()
          client.rangeRoot=null
          clearTimeout(messageTimer)
          window.removeEventListener('keydown',hotkey)
          off()
        }
      },'chat-plus: lifecycle')
      function slot(name,id,view,extra={}){
        ctx.slots.inject(name,()=>ctx.slots.register({name,id,order:20,...extra},view))
      }
      slot('shell.overlay','chat-plus.overlay',Overlay)
      slot('sidebar.session.action','chat-plus.quick',Side)
      slot('settings.section','chat-plus',Settings,{label:()=>t('对话增强','Chat Plus')})
    }
    return {inject:['slots','locale','contextMenus'],apply}
  }
})
