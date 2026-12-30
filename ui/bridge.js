        React.useLayoutEffect(() => {
          // Only annotate the first rendered seat of each native turn. Leave
          // React's children and DSH's scrolling/selection anchors intact.
          const seat='[data-chat-flow-key][data-chat-turn]'
          const marked=new Set()
          let frame=0
          const scan=()=>{
            frame=0
            const starts=new Set(), seen=new Map()
            for(const row of document.querySelectorAll(seat)){
              if(row.matches('[hidden],[data-chat-empty]')||row.closest('[hidden],[inert]')||
                row.parentElement.closest(seat)||!/^\d+$/.test(row.dataset.chatTurn))continue
              const flow=row.parentElement
              if(!seen.has(flow))seen.set(flow,new Set())
              const turn=row.dataset.chatTurn
              if(seen.get(flow).has(turn))continue
              seen.get(flow).add(turn)
              starts.add(row)
              const label=turnLabel(turn)
              if(row.dataset.cpTurn!==label)row.dataset.cpTurn=label
              marked.add(row)
            }
            for(const row of marked)if(!starts.has(row)){
              delete row.dataset.cpTurn
              marked.delete(row)
            }
          }
          const relevant=node=>node.nodeType===1&&(node.matches(seat)||node.querySelector(seat))
          const observer=new MutationObserver(changes=>{
            if(frame)return
            for(const m of changes){
              if(m.type==='attributes'?marked.has(m.target)||relevant(m.target):
                [...m.addedNodes,...m.removedNodes].some(relevant)){
                frame=requestAnimationFrame(scan)
                break
              }
            }
          })
          scan()
          observer.observe(document.body,{subtree:true,childList:true,attributeFilter:['data-chat-turn','data-chat-empty','hidden','inert']})
          return ()=>{
            observer.disconnect()
            cancelAnimationFrame(frame)
            for(const row of marked)delete row.dataset.cpTurn
          }
        },[language()])
        React.useEffect(() => {
          if (!client.menus) return undefined
          let selected
          const clear=()=>{
            if(selected)delete selected.dataset.cpTarget
            selected=null
          }
          const onContextMenu = (event) => {
            clear()
            if (event.defaultPrevented || picking.get()) return
            if (!client.currentSessionId) return
            const targetElement = event.target instanceof Element ? event.target : null
            if (!targetElement) return
            if (targetElement.closest('a, button, input, textarea, select, option, pre, code, img, picture, video, audio, canvas, [contenteditable="true"], [role="button"], [role="tab"], [role="menuitem"], [data-text-interaction-exclude], [data-context-menu]')) return
            const selection = window.getSelection()
            if (selection && !selection.isCollapsed && selection.toString().trim() !== '') return
            const node = targetElement.closest('[data-chat-node-key]')
            if (!node) return
            if (node.closest('[hidden], [inert]')) return
            const rects = node.getClientRects()
            if (rects.length === 0) return
            const flowKind = node.getAttribute('data-chat-flow-kind')
            if (!['user', 'steering', 'assistant-step'].includes(flowKind)) return
            const nodeKey = node.getAttribute('data-chat-node-key')
            if (!nodeKey) return
            const turnText = node.getAttribute('data-chat-turn')
            const turn = turnText !== null && /^\d+$/.test(turnText) ? Number(turnText) : undefined
            event.preventDefault()
            event.stopPropagation()
            const keyboard = event.clientX === 0 && event.clientY === 0
            const rect = keyboard ? rects[0] : null
            const flow=node.closest('[data-chat-flow]')
            client.rangeRoot=flow?.parentElement?.closest('[data-chat-flow]')||flow
            selected=node
            selected.dataset.cpTarget='true'
            client.menus.open({
              kind: 'chatMessage',
              value: { sessionId: client.currentSessionId, nodeKey, flowKind, ...(turn === undefined ? {} : { turn }) },
            }, { x: keyboard && rect ? rect.left : event.clientX, y: keyboard && rect ? rect.bottom : event.clientY })
          }
          document.addEventListener('contextmenu', onContextMenu, true)
          const dismiss=e=>{if(e.type!=='keydown'||['Escape','Enter','Tab'].includes(e.key))clear()}
          const events=['pointerdown','keydown','wheel']
          for(const name of events)document.addEventListener(name,dismiss,true)
          window.addEventListener('blur',clear)
          return ()=>{
            clear()
            for(const name of events)document.removeEventListener(name,dismiss,true)
            window.removeEventListener('blur',clear)
            document.removeEventListener('contextmenu',onContextMenu,true)
          }
        }, [])
