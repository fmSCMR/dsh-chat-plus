import fs from 'node:fs'
import path from 'node:path'
const root=path.resolve(import.meta.dirname,'..')
const read=name=>fs.readFileSync(path.join(root,'ui',name),'utf8').replaceAll('\r\n','\n')
const body=['start','shared','icons','app','range','settings','library','views'].map(n=>read(n+'.js'))
body.splice(3,0,'    const css='+JSON.stringify(read('styles.css')))
body.splice(5,0,'      function useBridge(){\n'+read('bridge.js')+'      }')
fs.writeFileSync(path.join(root,'client.js'),body.join('\n'))
