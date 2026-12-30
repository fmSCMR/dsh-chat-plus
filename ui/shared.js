    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        get() { return value },
        set(next) {
          value = next
          for (const listener of [...listeners]) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }
    }

    function useStore(store) {
      const [value, setValue] = React.useState(store.get())
      React.useEffect(() => {
        setValue(store.get())
        return store.subscribe(() => setValue(store.get()))
      }, [store])
      return value
    }

    function selectMainViewSession(state) {
      const rows = state && state.byId ? state.byId : {}
      return Object.values(rows).find((row) => (row.retainedBy?.mainView ?? 0) > 0)?.id
    }

    function parseShortcut(spec) {
      const parts = String(spec || '').split('+').map((part) => part.trim()).filter(Boolean)
      const modifiers = new Set()
      let key = ''
      for (const part of parts) {
        const upper = part.toUpperCase()
        if (['CTRL', 'CONTROL'].includes(upper)) modifiers.add('ctrl')
        else if (upper === 'ALT') modifiers.add('alt')
        else if (upper === 'SHIFT') modifiers.add('shift')
        else if (['META', 'CMD', 'COMMAND', 'WIN', 'WINDOWS'].includes(upper)) modifiers.add('meta')
        else key = upper
      }
      return { modifiers, key }
    }

    function shortcutMatches(event, spec) {
      const { modifiers, key } = parseShortcut(spec)
      if (!key) return false
      if ((event.ctrlKey === true) !== modifiers.has('ctrl')) return false
      if ((event.altKey === true) !== modifiers.has('alt')) return false
      if ((event.shiftKey === true) !== modifiers.has('shift')) return false
      if ((event.metaKey === true) !== modifiers.has('meta')) return false
      const eventKey = String(event.key || '').length === 1 ? String(event.key).toUpperCase() : String(event.key || '').toUpperCase()
      if (key === 'SPACE') return event.code === 'Space' || eventKey === ' '
      return eventKey === key || event.code === key
    }

