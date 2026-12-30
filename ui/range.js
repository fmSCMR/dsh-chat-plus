      // Controls are attached only to message seats in the clicked transcript.
      // DSH owns those seats and may replace them while paging or folding.
      const picking=createStore(null)
      const stopPicking=()=>picking.set(null)
      async function startPicking(id){
        const root=client.rangeRoot
        if(!root?.isConnected||client.currentSessionId!==id)return tell(L('changed'))
        const token={id,root}
        picking.set(token)
        try{
          const {keys,snapshot}=await api('rangeKeys',{id})
          if(disposed||picking.get()!==token)return
          if(!root.isConnected||client.currentSessionId!==id)throw Error('changed')
          picking.set({id,root,keys,snapshot})
        }catch(e){
          if(picking.get()===token){stopPicking();failure(e)}
        }
      }

      // Map iteration order records clicks independently of transcript order.
      // Range fills preserve the current start. Only the start gets the blue ring.
      function anchorOf(chosen){
        let latest,manual
        for(const [i,kind] of chosen){
          latest=i
          if(kind==='manual')manual=i
        }
        return manual??latest
      }
      function toggleMessage(previous,index){
        const next=new Map(previous)
        if(!next.delete(index))next.set(index,'manual')
        return next
      }
      function selectThrough(previous,index){
        const anchor=anchorOf(previous)
        if(anchor===undefined)return previous
        const next=new Map(previous),step=index<anchor?-1:1
        for(let i=anchor;i!==index+step;i+=step){
          if(!next.has(i))next.set(i,'fill')
        }
        return next
      }
      function selectedSpans(chosen){
        const spans=[]
        for(const i of [...chosen.keys()].sort((a,b)=>a-b)){
          const last=spans.at(-1)
          if(last&&last[1]+1===i)last[1]=i
          else spans.push([i,i])
        }
        return spans
      }
      function RangePicker({pick}){
        const {root,keys,snapshot,id}=pick
        const [chosen,setChosen]=useState(()=>new Map())
        const controls=useRef(new Map())
        const bar=useRef()
        const count=chosen.size
        const active=useRef(null)
        const anchor=anchorOf(chosen)
        active.current={chosen,anchor}
        const paint=({node,index,circle,through})=>{
          const {chosen,anchor}=active.current
          const checked=chosen.has(index),start=anchor===index
          if(checked)node.dataset.cpPicked=start?'anchor':'selected'
          else delete node.dataset.cpPicked
          circle.setAttribute('aria-checked',String(checked))
          circle.toggleAttribute('data-cp-anchor',start)
          const label=t('选择第 '+(index+1)+' 条消息','Select message '+(index+1))
          circle.title=start?label+t(' · 当前起点',' · Current start'):label
          circle.setAttribute('aria-label',circle.title)
          through.hidden=anchor===undefined||index===anchor
          if(anchor!==undefined)through.title=t('从第 '+(anchor+1)+' 条选择到此','Select from message '+(anchor+1)+' through here')
        }
        React.useLayoutEffect(()=>{
          for(const control of controls.current.values())paint(control)
        },[chosen])
        React.useLayoutEffect(()=>{
          const keydown=e=>{
            if(e.key==='Escape'&&!panel.get()&&!e.isComposing){
              e.preventDefault()
              e.stopPropagation()
              stopPicking()
            }
          }
          const align=()=>{
            const box=root.parentElement?.getBoundingClientRect()
            if(!box||!bar.current)return
            const edge=root.getBoundingClientRect().right
            bar.current.style.right=Math.max(12,window.innerWidth-Math.min(edge,box.right-12))+'px'
            bar.current.style.top=Math.max(32,box.top-44)+'px'
          }
          const resize=new ResizeObserver(align)
          if(root.parentElement)resize.observe(root.parentElement)
          align()
          window.addEventListener('keydown',keydown,true)
          return ()=>{resize.disconnect();window.removeEventListener('keydown',keydown,true)}
        },[root])

        React.useLayoutEffect(()=>{
          if(!keys)return
          const indices=new Map(keys.map((k,i)=>[k,i]))
          const rows=controls.current
          let frame=0
          function detach(node,c){
            c.circle.remove()
            c.through.remove()
            node.removeAttribute('data-cp-picker')
            node.removeAttribute('data-cp-picked')
            rows.delete(node)
          }
          function attach(node,index){
            const create=(cls,text,click)=>{
              const b=document.createElement('button')
              b.type='button'
              b.className=cls
              b.setAttribute('aria-label',text)
              b.setAttribute('data-text-interaction-exclude','')
              b.title=text
              b.onclick=e=>{
                e.preventDefault()
                e.stopPropagation()
                if(picking.get()!==pick||client.currentSessionId!==id||node.dataset.chatNodeKey!==keys[index])return
                click()
              }
              node.append(b)
              return b
            }
            node.dataset.cpPicker=''
            const circle=create('cp-circle','',()=>{
              setChosen(old=>toggleMessage(old,index))
            })
            circle.setAttribute('role','checkbox')
            const through=create('cp-through',t('选择到此','Select through here'),()=>{
              setChosen(old=>selectThrough(old,index))
            })
            const control={node,index,circle,through}
            rows.set(node,control)
            paint(control)
          }
          function syncRows(){
            frame=0
            if(!root.isConnected){stopPicking();return}
            const seen=new Set(), mounted=new Set()
            for(const node of root.querySelectorAll('[data-chat-node-key]')){
              const i=indices.get(node.dataset.chatNodeKey)
              if(i===undefined||seen.has(i)||node.dataset.chatGroupPart==='reasoning'||
                 node.closest('[hidden],[data-chat-empty]')||!['user','steering','assistant-step'].includes(node.dataset.chatFlowKind))continue
              seen.add(i)
              mounted.add(node)
              const old=rows.get(node)
              if(old&&(old.index!==i||!old.circle.isConnected||!old.through.isConnected))detach(node,old)
              if(!rows.has(node))attach(node,i)
            }
            for(const [node,c] of rows)if(!mounted.has(node))detach(node,c)
          }
          const observer=new MutationObserver(()=>{
            if(!frame)frame=requestAnimationFrame(syncRows)
          })
          syncRows()
          observer.observe(root,{childList:true,subtree:true,attributeFilter:['hidden','data-chat-node-key','data-chat-empty','data-chat-group-part']})
          return ()=>{
            observer.disconnect()
            cancelAnimationFrame(frame)
            for(const [node,c] of rows)detach(node,c)
          }
        },[pick])

        const preview=()=>{
          const spans=selectedSpans(chosen)
          if(spans.length)show('preview',{request:{id,action:'selection',key:keys[spans[0][0]],spans,snapshot}})
        }
        return h('div',{ref:bar,className:'cp cp-range-bar',role:'region','aria-label':L('range')},
          h('strong',{'aria-live':'polite'},!keys?L('wait'):count?t('已选 '+count+' 条',count+' selected'):t('点圆圈逐条选择','Select messages')),
          h('span',{className:'cp-legend'},h('span',null,anchor===undefined?t('当前起点','Current start'):t('起点 · 第 '+(anchor+1)+' 条','Start · #'+(anchor+1))),h('span',null,t('其他已选','Other picks'))),
          count>0&&button(t('重选','Reset'),()=>setChosen(new Map())),
          button(L('cancel'),stopPicking),
          button(t('预览删除','Review removal'),preview,'danger cp-remove',!count))
      }
