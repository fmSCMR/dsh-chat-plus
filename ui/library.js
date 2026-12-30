      const stamp=ms=>ms?new Date(ms).toLocaleString():''
      function duration(ms){
        if(ms===null)return t('永久','Forever')
        const n=Math.max(0,Math.ceil(ms/1000))
        return n>86400?Math.ceil(n/86400)+t(' 天',' d'):n>3600?Math.ceil(n/3600)+' h':n>60?Math.ceil(n/60)+' min':n+' s'
      }
      function marked(text,term){
        const i=text.toLowerCase().indexOf(term.toLowerCase())
        return !term||i<0?text:h(Fragment,null,text.slice(0,i),h('mark',null,text.slice(i,i+term.length)),text.slice(i+term.length))
      }
      async function jump(row){
        try{
          if(row.missing)throw Error('missing')
          const target=row.key?await api('locate',row):row
          if(target.archived)throw Error('archived')
          close()
          await go(target.id)
          if(!target.key)return
          for(let i=0;i<35&&!disposed;i++){
            await new Promise(resolve=>setTimeout(resolve,100))
            if(disposed)return
            if(client.currentSessionId!==target.id)continue
            const nodes=[...document.querySelectorAll('[data-chat-node-key]')].filter(n=>n.dataset.chatNodeKey===target.key&&n.getClientRects().length&&!n.closest('[hidden],[inert]'))
            if(nodes.length!==1)continue
            const verified=await api('locate',target)
            if(client.currentSessionId!==verified.id||!nodes[0].isConnected||disposed)return
            nodes[0].scrollIntoView({block:'center'})
            nodes[0].animate?.([{opacity:.55},{opacity:1}],{duration:matchMedia('(prefers-reduced-motion: reduce)').matches?0:260})
            return
          }
          tell(t('已打开会话，原文尚未加载','Chat opened. Message not rendered.'))
        }catch(e){failure(e)}
      }
      function Bookmark({row}){
        const [note,setNote]=useState(row.note),[tags,setTags]=useState(row.tags)
        return h('article',null,
          h('strong',null,row.missing?L('missing'):row.title),h('p',null,row.text?.slice(0,260)),
          field(L('tags'),tags,setTags,'text',{maxLength:256}),
          h('textarea',{value:note,maxLength:4000,placeholder:L('note'),'aria-label':L('note'),onChange:e=>setNote(e.target.value)}),
          h('div',{className:'cp-bar'},button(L('save'),()=>run('favorite',{uid:row.uid,tags,note})),
          button(t('定位原文','Go to message'),()=>jump(row),'',row.missing),
          button(L('unstar'),()=>ask(L('unstar'),()=>run('favorite',{uid:row.uid,remove:true})),'danger')))
      }
      function Library({page,s,now}){
        const [q,Q]=useState(''),[role,R]=useState(''),[workspace,W]=useState(''),[from,F]=useState(''),[to,T]=useState('')
        const [offset,O]=useState(0),[result,setResult]=useState({rows:[]}),[loading,load]=useState(false)
        const [across,setAcross]=useState(false)
        const [multi,M]=useState(false),[selection,S]=useState([]),anchor=useRef(-1)
        const search=page==='search',manage=page==='manage',trash=page==='trash',favorites=page==='favorites'
        const filter=q.trim().toLowerCase()
        const idOf=r=>r.token||r.id
        const clear=()=>{S([]);anchor.current=-1}
        useEffect(()=>{O(0);clear();setAcross(false)},[q,role,workspace,from,to])
        useEffect(()=>{
          if(!(manage||search||favorites))return
          const ac=new AbortController()
          load(true)
          const timer=setTimeout(()=>{
            const date=x=>x?new Date(x+'T00:00:00').getTime():0
            api(favorites?'favorites':'search',{q,role,workspace,all:across,from:date(from),to:to?date(to)+86400000:0,offset,messages:search},ac.signal)
              .then(x=>{if(!ac.signal.aborted){setResult(x);if(across)S(x.rows.map(r=>r.id))}})
              .catch(e=>{if(!ac.signal.aborted){setResult({rows:[]});failure(e)}})
              .finally(()=>{if(!ac.signal.aborted)load(false)})
          },180)
          return ()=>{clearTimeout(timer);ac.abort()}
        },[s,offset,q,role,workspace,from,to,across])
        const fits=r=>[r.title,r.id,r.note,r.tags,r.text].some(x=>x?.toLowerCase().includes(filter))
        const records=s.records.filter(r=>page==='undo'?r.undoUntil>now&&['stored','archived'].includes(r.stage):r.kind===(trash?'chat':'source'))
        const rows=manage||search?result.rows:favorites?result.rows.filter(fits):records.filter(fits)
        const chosen=rows.filter(x=>selection.includes(idOf(x)))
        function pick(i,e){
          const id=idOf(rows[i])
          M(true)
          if(e.shiftKey&&anchor.current>=0)S([...new Set([...selection,...rows.slice(Math.min(i,anchor.current),Math.max(i,anchor.current)+1).map(idOf)])])
          else S(selection.includes(id)?selection.filter(x=>x!==id):[...selection,id])
          anchor.current=i
        }
        const batch=(op,targets=chosen)=>{
          if(!targets.length)return
          const start=()=>show(op==='export'?'export':'batch',{op,targets,back:page})
          if(['trash','purge'].includes(op))ask((op==='trash'?L('move'):L('purge'))+' × '+targets.length+(op==='purge'?t('，删除后不可恢复。',' · Cannot be undone.'):'') ,start)
          else start()
        }
        const all=()=>{S(rows.map(idOf));M(true)}
        const toolbar=h('div',{className:'cp-bar'},
          field(t('关键词','Keyword'),q,Q,'search',{maxLength:256}),
          (manage||search)&&select(t('工作区','Workspace'),workspace,[['',t('所有工作区','All workspaces')],...s.projects.map(x=>[x.id,x.title])],W),
          search&&select(t('角色','Role'),role,[['',t('所有角色','All roles')],['user',t('用户','User')],['assistant','AI']],R),
          (manage||search)&&field(t('开始','From'),from,F,'date'),(manage||search)&&field(t('结束','Through'),to,T,'date'),
          (manage||trash)&&button(multi?t('退出多选','Exit selection'):t('多选','Select'),()=>{clear();setAcross(false);M(!multi)}))
        const selectionBar=multi&&h('div',{className:'cp-bar'},
          h('small',null,(across?t('筛选范围已选 ','Selected in filter '):t('本页已选 ','Selected on page '))+chosen.length+'/'+rows.length+(manage?t(' · 跳过置顶',' · Pins skipped'):'')),
          button(t('全选筛选结果','Select filtered'),()=>{if(manage&&!across){O(0);setAcross(true)}else all()}),button(t('取消全选','Clear'),clear),
          ...(manage?['archive','trash','export']:['restore','purge']).map(op=>button(op==='trash'?L('move'):L(op),()=>batch(op),['purge','trash'].includes(op)?'danger':'',!chosen.length||loading||op==='trash'&&!s.settings.enableDeleteSession)))
        return h(Fragment,null,toolbar,selectionBar,
          trash&&h('div',{className:'cp-bar'},h('small',null,records.length+' · '+(records.reduce((n,r)=>n+(r.bytes||0),0)/1024).toFixed(1)+' KiB'),
            button(t('清空全部','Empty all'),()=>batch('purge',records),'danger',!records.length)),
          page==='sources'&&h('small',null,risk),
          favorites&&h('small',null,t('原文失效后仍保留标签与备注，取消收藏时移除。','Notes and tags remain until you remove the bookmark.')),
          loading?h('p',{role:'status'},L('wait')):!rows.length?h('p',null,L('empty')):
          h('div',{className:'cp-list'},rows.map((row,i)=>{
            if(favorites)return h(Bookmark,{key:row.uid,row})
            const selected=selection.includes(idOf(row))
            const chat=manage||search
            const main=e=>chat&&(multi||manage&&(e.ctrlKey||e.shiftKey))?pick(i,e):chat?jump(row):pick(i,e)
            const label=chat?[row.pinned?'📌':'',row.archived?L('archived'):'',row.role==='user'?t('用户','User'):row.role==='assistant'?'AI':'',stamp(row.time),s.projects.find(x=>x.id===row.workspace)?.title].filter(Boolean).join(' · '):
              [row.id,row.hold?L('collision'):'',stamp(row.created),page==='undo'?duration(row.undoUntil-now):trash?duration(row.expires===null?null:row.expires-now):row.child,
                row.bytes?Math.ceil(row.bytes/1024)+' KiB':'',trash?'vault/'+row.token:'',!['stored','archived'].includes(row.stage)?L('review'):''].filter(Boolean).join(' · ')
            const item=h(Fragment,null,h('strong',null,marked(row.title||row.id,filter)),
              row.role&&h('span',null,marked(row.snippet,filter)),h('small',null,label))
            return h('article',{key:i,className:selected?'picked':''},
              h('div',{className:'cp-bar'},multi&&h('input',{type:'checkbox','aria-label':row.title,checked:selected,onChange:()=>{},onClick:e=>pick(i,e)}),
                chat||trash?h('button',{className:'cp-link',onClick:main},item):h('div',{className:'cp-link'},item),
                !chat&&button(page==='undo'?t('撤销','Undo'):L('restore'),()=>run(page==='undo'?'undo':'restore',{token:row.token})),
                trash&&button(L('purge'),()=>batch('purge',[row]),'danger'),
                manage&&!multi&&button(L('export'),()=>show('export',{targets:[row]}))))
          })),
          !loading&&result.skipped>0&&h('small',null,t('未能读取 ','Unreadable ')+result.skipped),
          (manage||search)&&!across&&h('div',{className:'cp-bar'},
            button('←',()=>{clear();O(offset-50)},'',offset===0||loading),Math.floor(offset/50)+1,button('→',()=>{clear();O(offset+50)},'',!result.more||loading)))
      }
