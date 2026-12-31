import {readdirSync,cpSync,mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {relative,join} from 'node:path'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'
const read=(p:string)=>readFileSync(p,'utf8')
const output='dist/mobile/'
mkdirSync(output,{recursive:true})
for(const f of ['main','core','sequence','platform']){
  const js=stripTypeScriptTypes(read('app/'+f+'.ts')).replaceAll(".ts'",".js'")
  writeFileSync(output+f+'.js',js)
}
writeFileSync(output+'index.html',read('app/index.html').replace('/main.ts','/main.js'))
for(const f of ['style.css','themes.css'])cpSync('app/'+f,output+f)
cpSync('node_modules/lucide/dist/umd/lucide.min.js',output+'icons.js')
// Package only the shared catalog and the explicitly licensed artwork.
mkdirSync(output+'theme',{recursive:true})
const themes=['keep','base','gothic','quest','forest','noir','coast','paper']
for(const name of themes){
  cpSync('assets/theme/'+name+'.jpg',output+'theme/'+name+'.jpg')
}
cpSync('docs/NOTICE.txt',output+'NOTICE.txt')
const data=Object.fromEntries(['books','scenes','music'].map(f=>[f,JSON.parse(read('assets/'+f+'.json'))]))
data.books=data.books.map(({id,title,start,end}:Record<string,unknown>)=>({id,title,start,end}))
writeFileSync(output+'library.json',JSON.stringify(data))
// Reject stale files before Capacitor copies the entire web directory.
import {readerAssets as readerFiles} from './reader-assets.ts'
for(const file of readerFiles)cpSync('dist/reader/'+file,output+file)
const allowed=new Set([...readerFiles,'index.html','core.js','main.js','platform.js','sequence.js','style.css','themes.css',
  'library.json','icons.js','NOTICE.txt','theme',...themes.map(t=>'theme/'+t+'.jpg')])
for(const item of readdirSync(output,{recursive:true,withFileTypes:true})){
  const name=relative(output,join(item.parentPath,item.name)).replaceAll('\\','/')
  if(!allowed.has(name)||item.isSymbolicLink())throw Error('Unexpected mobile asset: '+name)
}
const sdk='android/app/libs/spotify-app-remote.aar'
if(!existsSync(sdk)){
  mkdirSync('android/app/libs',{recursive:true})
  const r=await fetch('https://github.com/spotify/android-sdk/releases/download/v0.8.0-appremote_v2.1.0-auth/spotify-app-remote-release-0.8.0.aar')
  if(!r.ok)throw Error('Spotify SDK '+r.status)
  writeFileSync(sdk,new Uint8Array(await r.arrayBuffer()))
}
if(createHash('sha256').update(readFileSync(sdk)).digest('hex')!=='b5a6dd880eaf01f63a871cba9ef7af77c341f8a94ffc8fdf2e9021f9a9d4c198')throw Error('App Remote SDK checksum')
