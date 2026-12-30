function isLoopback(req) {
  const address = req.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function sendJson(res, status, payload) {
  if (res.headersSent) return
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(JSON.stringify(payload))
}

function readJsonBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, '请求内容过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        resolve(isObject(value) ? value : {})
      } catch {
        reject(new HttpError(400, '请求 JSON 无效'))
      }
    })
    req.on('error', () => reject(new HttpError(400, '读取请求失败')))
  })
}


import {HttpError,isObject} from './options.js'
const BODY_LIMIT=65536
export function endpoint(ready){
  return async(req,res,peer)=>{
    const controller=new AbortController()
    res.once('close',()=>controller.abort())
    const abort=()=>controller.abort()
    peer?.signal?.addEventListener('abort',abort,{once:true})
    try{
      if(!isLoopback(req)||peer?.principal?.kind!=='owner'||peer.signal?.aborted||
        req.headers['x-dsh-chat-plus']!=='1'||req.method!=='POST'||
        !/^application\/json(?:;|$)/i.test(req.headers['content-type']||'')||
        (req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))||
        (req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))
        return sendJson(res,403,{error:'denied'})
      const body=await readJsonBody(req)
      if(body.op==='sweep')throw new HttpError(403,'denied')
      const api=await ready
      const result=await api.run(body.op,body,controller.signal)
      sendJson(res,200,result)
    }catch(e){
      const known=e instanceof HttpError && /^[a-zA-Z]+$/.test(e.message)
      sendJson(res,known?e.status:409,{error:known?e.message:'unsafe'})
    }finally{peer?.signal?.removeEventListener('abort',abort)}
  }
}
