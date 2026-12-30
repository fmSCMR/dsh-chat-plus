      function ExportFields({draft,patch}){
        return h(Fragment,null,
          select(t('格式','Format'),draft.format,['md','txt','html','json'].map(x=>[x,x==='md'?'Markdown':x.toUpperCase()]),v=>patch('format',v)),
          check(t('时间戳','Timestamps'),draft.timestamps,v=>patch('timestamps',v)),
          check(t('工具事件类型（不含参数和结果正文）','Tool events only, without payloads'),draft.tools,v=>patch('tools',v)),
          check(t('额外遮盖邮箱、长号码和用户目录','Mask emails, long numbers and home paths'),draft.redact,v=>patch('redact',v)),
          h('small',null,t('自动遮盖常见凭据，无法识别所有秘密。请在分享前检查。仅导出可见文本。','Common credentials are masked. Review before sharing. Only visible text is exported.')))
      }
      function Settings(){
        const s=useStore(state)
        const [draft,set]=useState(s?.settings),[models,setModels]=useState([])
        useEffect(()=>{if(!draft&&s)set(s.settings)},[s])
        useEffect(()=>{api('models').then(x=>setModels(x.models)).catch(failure)},[])
        if(!draft)return h('p',null,L('wait'))
        const patch=(key,value)=>set(prev=>({...prev,[key]:value}))
        const toggle=(k,zh,en)=>check(t(zh,en),draft[k],v=>patch(k,v))
        const group=(label,...contents)=>h('section',null,h('h3',null,label),...contents)
        async function save(approval){
          try{
            if(conflict(effective(draft.quickChatShortcut)))throw Error('conflict')
            const result=await api('settings',{patch:draft,approval})
            if(result.approval)return ask(t('缩短保留期可能导致永久删除，受影响的旧记录数 ','Shorter retention can permanently erase old records. Affected items ')+result.affected,()=>save(result.approval))
            set(result.settings)
            await refresh()
            tell(L('ok'))
          }catch(e){failure(e)}
        }
        return h('div',{className:'cp cp-settings'},
          h('header',null,h('h2',null,'DSH Chat Plus'),button(L('save'),()=>save(),'primary')),
          group(L('quick'),toggle('enableQuickChat','启用入口与快捷键','Enable entry and shortcut'),toggle('startInQuickChat','启动时打开','Open at startup'),
            h('div',{className:'cp-bar'},field(t('快捷键','Shortcut'),draft.quickChatShortcut,v=>patch('quickChatShortcut',v)),button(t('重置','Reset'),()=>patch('quickChatShortcut','Ctrl+Alt+N'))),
            effective(draft.quickChatShortcut)!==draft.quickChatShortcut&&h('small',null,t('默认快捷键由宿主占用，当前使用 ','Host owns the default. Active shortcut ')+effective(draft.quickChatShortcut)),
            select(t('权限','Permission'),draft.quickChatPermission,[['default',t('跟随 DSH，可调用工具','DSH default · tools allowed')],['pure',t('纯聊天 · 禁用工具','Chat only · no tools')]],v=>patch('quickChatPermission',v)),
            select(t('会话模型','Session model'),draft.model,[['',t('跟随 DSH 模型','DSH default model')],...[...new Set([...models,draft.model].filter(Boolean))].map(m=>[m,m.replace('|',' / ')])],v=>patch('model',v)),
            field(t('自定义绝对目录（可留空）','Optional absolute directory'),draft.quickChatDirectory,v=>patch('quickChatDirectory',v)),
            h('small',null,t('只影响新快速聊天。默认权限可能读写文件或操作电脑。目录不能作为安全沙箱。停用插件后纯聊天可能获得宿主工具。','New quick chats only. Default tools may access files or control the computer. Disabling this plugin can restore host tools.'))),
          group(L('manage'),toggle('enableDeleteSession','允许移入回收站','Enable trash'),toggle('confirmDeleteSession','移入前确认','Confirm before moving'),
            toggle('enableSessionUndo','短时撤销','Timed undo'),h('label',null,t('撤销秒数 ','Undo seconds '),field('1–300',draft.sessionUndoSeconds,v=>patch('sessionUndoSeconds',v),'number',{min:1,max:300}))),
          group(t('消息管理','Messages'),toggle('enableDeleteMessage','删除此消息','Remove message'),toggle('enableDeleteTurn','删除本轮','Remove turn'),
            toggle('enableDeleteAfter','删除此消息及后续','Remove from here'),toggle('confirmDeleteMessage','创建副本前确认','Confirm revised copy'),h('small',null,risk)),
          group(L('trash'),select(L('trash'),draft.retention,[[0,t('撤销期后立即删除','Erase after undo')],[1,t('1 天','1 day')],[7,t('7 天','7 days')],[30,t('30 天','30 days')],[-1,t('永久保留','Keep forever')]],v=>patch('retention',Number(v))),
            h('small',null,t('只影响插件回收站。原生删除不可在此撤销。','Only affects this plugin. Native deletion cannot be undone here.'))),
          group(t('搜索与导出','Search and export'),h('small',null,t('按需读取，不建立正文索引。','On demand, without a separate index.')),h(ExportFields,{draft,patch})),
          group(t('关于','About'),h('p',null,'DSH Chat Plus 1.1.0 · RC · MIT'),button(L('manage'),()=>show())))
      }
