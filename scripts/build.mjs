import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import './client.mjs'

const root=path.resolve(import.meta.dirname,'..')
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')))
const out=path.resolve(root,process.argv[2]||'dist')
fs.mkdirSync(out,{recursive:true})
const runtime=['package.json','index.js','client.js','icon.svg','cordis.patch.yml','LICENSE','README.md','README.en.md','CHANGELOG.md',
  ...['DETAIL','COMPATIBILITY','INSTALL','PRIVACY','LIMITATIONS'].map(x=>'docs/'+x+'.md'),
  ...['zh','en'].map(x=>'locale/'+x+'.json'),
  ...['events','export','host','http','options','search','service','store','vault'].map(x=>'lib/'+x+'.js'),
  ...['common.ps1','install.ps1','uninstall.ps1','restore.ps1','profile.mjs','安装.cmd','卸载.cmd','恢复.cmd'].map(x=>'scripts/'+x)]
const source=[...runtime,'.gitattributes','CONTRIBUTING.md','SECURITY.md','docs/images/selection.png','scripts/client.mjs','scripts/build.mjs','.github/ISSUE_TEMPLATE/bug.md','.gitignore',
  'tests/fixture.js','tests/safety.test.js','ui/styles.css',
  ...['start','app','settings','library','range','shared','views','bridge','icons'].map(x=>'ui/'+x+'.js')]
for(const name of source){
  const file=path.join(root,name)
  if(!fs.lstatSync(file).isFile()||path.relative(root,fs.realpathSync(file))!==path.normalize(name))throw Error('Unexpected link: '+name)
  if(name.endsWith('.json'))JSON.parse(fs.readFileSync(file))
  if(!name.startsWith('ui/')&&/\.m?js$/.test(name)){
    const check=spawnSync(process.execPath,['--check',file],{stdio:'inherit'})
    if(check.status!==0)throw Error('Syntax: '+name)
  }
}
const sums=[]
for(const [kind,files] of [['windows',runtime],['source',source]]){
  const name=pkg.name+'-'+pkg.version+'-rc-'+kind+'.zip'
  const file=path.join(out,name)
  if(fs.existsSync(file)&&!fs.lstatSync(file).isFile())throw Error('Invalid output')
  // Use an explicit UTF-8 ZIP writer. System tar can emit ANSI names on Windows.
  const script = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.IO.Compression.FileSystem",
    "$files=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CP_FILES)) | ConvertFrom-Json",
    "$zip=[IO.Compression.ZipFile]::Open($env:CP_ZIP,'Create',[Text.Encoding]::UTF8)",
    "try { foreach($file in $files) {",
    "  $entry=$zip.CreateEntry($file)",
    "  $entry.LastWriteTime=[DateTimeOffset]::new(2000,1,1,0,0,0,[TimeSpan]::Zero)",
    "  $stream=$entry.Open()",
    "  try { $bytes=[IO.File]::ReadAllBytes((Join-Path $pwd.Path $file)); $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }",
    "} } finally { $zip.Dispose() }",
  ].join('\n')
  const temp=file+'.'+process.pid+'.tmp'
  const env={...process.env,CP_ZIP:temp,CP_FILES:Buffer.from(JSON.stringify(files.sort())).toString('base64')}
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{cwd:root,env,stdio:'inherit'})
  if(result.status!==0)throw Error('ZIP creation failed')
  fs.renameSync(temp,file)
  const hash=createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  console.log(name,files.length,'files',hash)
  sums.push(hash+'  '+name)
}
fs.writeFileSync(path.join(out,'SHA256SUMS.txt'),sums.join('\n')+'\n')
