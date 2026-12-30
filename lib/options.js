import os from 'node:os'
import path from 'node:path'
const MAX_UNDO_SECONDS=300
const DSH_HOME=path.resolve(process.env.DSH_HOME || path.join(os.homedir(),'.dsh'))
const DEFAULT_SETTINGS = Object.freeze({
  enableDeleteSession: true,
  confirmDeleteSession: true,
  enableSessionUndo: true,
  sessionUndoSeconds: 10,
  enableDeleteMessage: true,
  enableDeleteTurn: true,
  enableDeleteAfter: true,
  confirmDeleteMessage: true,
  enableQuickChat: true,
  startInQuickChat: false,
  quickChatShortcut: 'Ctrl+Alt+N',
  quickChatPermission: 'default',
  quickChatDirectory: '',
})

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stripTrailingSeparators(value) {
  const resolved = path.resolve(value)
  const root = path.parse(resolved).root
  return resolved.length > root.length ? resolved.replace(/[\\/]+$/, '') : resolved
}

function comparablePath(value) {
  const normalized = stripTrailingSeparators(value)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function samePath(a, b) {
  return comparablePath(a) === comparablePath(b)
}

function isAncestorPath(parent, child) {
  const a = comparablePath(parent)
  const b = comparablePath(child)
  if (a === b) return false
  const prefix = a.endsWith(path.sep) ? a : a + path.sep
  return b.startsWith(prefix)
}

function isUnsafeQuickChatDirectory(value) {
  const resolved = stripTrailingSeparators(value)
  const root = path.parse(resolved).root
  const home = os.homedir()
  const forbidden = [
    root,
    home,
    path.join(home, 'Desktop'),
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
    DSH_HOME,
  ]
  return forbidden.some((entry) => {
    const normalized = stripTrailingSeparators(entry)
    return samePath(resolved, normalized) || isAncestorPath(resolved, normalized)
  })
}

function validateShortcut(value) {
  if (typeof value !== 'string') throw new HttpError(400, '快捷键必须是文本')
  const text = value.trim()
  if (text.length < 1 || text.length > 64) throw new HttpError(400, '快捷键长度必须在 1 到 64 之间')
  const parts = text.split('+').map((part) => part.trim()).filter(Boolean)
  if (parts.length < 2) throw new HttpError(400, '快捷键至少需要包含一个修饰键和一个主键，例如 Ctrl+Alt+N')
  const modifiers = new Set(['CTRL', 'CONTROL', 'ALT', 'SHIFT', 'META', 'CMD', 'COMMAND', 'WIN', 'WINDOWS'])
  if (!parts.slice(0, -1).every((part) => modifiers.has(part.toUpperCase()))) {
    throw new HttpError(400, '快捷键修饰键仅支持 Ctrl、Alt、Shift、Meta/Cmd/Win')
  }
  if (modifiers.has(parts.at(-1).toUpperCase())) throw new HttpError(400, '快捷键缺少主键')
  return parts.join('+')
}

function validateSettings(patch, base) {
  if (!isObject(patch)) throw new HttpError(400, '设置内容无效')
  const next = { ...base }
  const booleans = [
    'enableDeleteSession', 'confirmDeleteSession', 'enableSessionUndo',
    'enableDeleteMessage', 'enableDeleteTurn', 'enableDeleteAfter',
    'confirmDeleteMessage', 'enableQuickChat', 'startInQuickChat',
  ]
  for (const key of booleans) {
    if (patch[key] === undefined) continue
    if (typeof patch[key] !== 'boolean') throw new HttpError(400, `${key} 必须是布尔值`)
    next[key] = patch[key]
  }
  if (patch.sessionUndoSeconds !== undefined) {
    const value = Number(patch.sessionUndoSeconds)
    if (!Number.isInteger(value) || value < 1 || value > MAX_UNDO_SECONDS) {
      throw new HttpError(400, `撤销等待时间必须是 1 到 ${MAX_UNDO_SECONDS} 的整数秒`)
    }
    next.sessionUndoSeconds = value
  }
  if (patch.quickChatShortcut !== undefined) next.quickChatShortcut = validateShortcut(patch.quickChatShortcut)
  if (patch.quickChatPermission !== undefined) {
    if (patch.quickChatPermission !== 'pure' && patch.quickChatPermission !== 'default') {
      throw new HttpError(400, '快速聊天权限必须是 pure 或 default')
    }
    next.quickChatPermission = patch.quickChatPermission
  }
  if (patch.quickChatDirectory !== undefined) {
    if (typeof patch.quickChatDirectory !== 'string') throw new HttpError(400, '快速聊天目录必须是文本')
    const trimmed = patch.quickChatDirectory.trim()
    if (trimmed === '') {
      next.quickChatDirectory = ''
    } else {
      if (!path.isAbsolute(trimmed)) throw new HttpError(400, '快速聊天目录必须是绝对路径')
      const resolved = stripTrailingSeparators(trimmed)
      if (isUnsafeQuickChatDirectory(resolved)) {
        throw new HttpError(400, '不能把磁盘根目录、用户目录、桌面、文档目录或 DSH 配置目录根设为快速聊天目录')
      }
      next.quickChatDirectory = resolved
    }
  }
  return next
}

export {HttpError,isObject}
export const defaults={...DEFAULT_SETTINGS,retention:7,model:'',format:'md',timestamps:false,tools:false,redact:true}
export function check(value,code='unsafe'){
  if(!value)throw new HttpError(409,code)
}
export function options(patch,base){
  const next=validateSettings(patch,base)
  for(const k of ['retention','model','format','timestamps','tools','redact']){
    if(patch[k]!==undefined){
      check(typeof patch[k]===typeof defaults[k],'settings')
      next[k]=patch[k]
    }
  }
  check([0,1,7,30,-1].includes(next.retention)&&['md','html','txt','json'].includes(next.format),'settings')
  check(next.model===''||/^[\w./:-]{1,150}\|[\w./:-]{1,150}$/.test(next.model),'settings')
  const keys=next.quickChatShortcut.toUpperCase().replace('CONTROL','CTRL').replace(/COMMAND|CMD|WINDOWS|WIN/,'META').split('+')
  const main=keys.pop()
  const chord=[...keys].sort().join('+')+'+'+main
  check(new Set(keys).size===keys.length && /^(?:[A-Z0-9]|F[1-9]|F1[0-2]|SPACE)$/.test(main) &&
    !/^(?:CTRL\+[NWTLRQCFVAXZSPOK]|CTRL\+SHIFT\+[NWTPI]|ALT\+F4|META\+.*|SHIFT\+.)$/.test(chord),'conflict')
  return next
}
