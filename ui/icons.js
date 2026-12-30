    function TrashIcon(props) {
      const size = props.size ?? 16
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M4 7h16' }),
      h('path', { d: 'M9 7V4h6v3' }),
      h('path', { d: 'M6.5 7l.9 13h9.2l.9-13' }),
      h('path', { d: 'M10 11v5.5M14 11v5.5' }))
    }

    function CopyIcon(props) {
      const size = props.size ?? 16
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('rect', { x: 8, y: 8, width: 11, height: 12, rx: 2 }),
      h('path', { d: 'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2' }))
    }

    function QuickChatIcon(props) {
      const size = props.size ?? 16
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('path', { d: 'M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7A2.5 2.5 0 0 1 17.5 16H11l-4.8 3.6V16A2.2 2.2 0 0 1 4 13.8V6.5Z' }),
      h('path', { d: 'M12 7v5M9.5 9.5h5' }))
    }

