import {buildReader,readerAssets} from './tools/reader-build.ts'
import {createServer} from 'node:http'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {execFile} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {selectTrack,type Library,type Place} from './app/core.ts'
import {narrate} from './voice.ts'
import {session} from './session.ts'
import {player} from './player.ts'

const read=(name:string)=>readFileSync(name,'utf8')
const lib:Library={books:JSON.parse(read('assets/books.json')),music:JSON.parse(read('assets/music.json')),scenes:JSON.parse(read('assets/scenes.json'))}
const files:Record<string,string>={
 '/':'app/index.html','/style.css':'app/style.css','/main.ts':'app/main.ts','/core.ts':'app/core.ts','/sequence.ts':'app/sequence.ts','/platform.ts':'app/platform.ts','/themes.css':'app/themes.css',
 '/icons.js':'node_modules/lucide/dist/umd/lucide.min.js','/playlist.tsv':'referans/playlist.tsv'
}
for(const asset of readerAssets)files['/'+asset]='dist/reader/'+asset
for(const b of lib.books)files['/cover/'+b.id]='assets/covers/'+b.id+'.jpg'
const localTheme='.private/local-art/theme/'
const art=['keep.jpg','wolf.png','steel.png','silver.png','aard.png','axii.png','igni.png','quen.png','yrden.png']
const localArt=art.every(name=>existsSync(localTheme+name))
for(const name of ['keep','base','gothic','quest','forest','noir','coast','paper'])files['/theme/'+name+'.jpg']='assets/theme/'+name+'.jpg'
if(localArt)for(const name of art)files['/theme/'+name]=localTheme+name
const types:Record<string,string>={bcmap:'application/octet-stream',html:'text/html',css:'text/css',js:'text/javascript',ts:'text/javascript',png:'image/png',jpg:'image/jpeg',tsv:'text/tab-separated-values'}
const locationFile='.private/place.json'
function saved(){
  try {
    const place=JSON.parse(read(locationFile))
    selectTrack(lib,place)
    return {book:place.book,page:place.page}
  }catch{return {book:1,page:lib.books[0].start}}
}
type Answer=(place:Place,question:string)=>Promise<{answer:string,pages:number[]}>
export function makeServer(transport=player(),file=locationFile,answer?:Answer){
  let asking=false,speaking=false
  const save=(p:Place)=>{
    mkdirSync('.private',{recursive:true})
    writeFileSync(file,JSON.stringify(p))
  }
  const reading=session(transport,lib,save)
  const server=createServer(async(req,res)=>{
    const address=req.socket.localAddress+':'+req.socket.localPort
    const path=req.url??''
    const json=(body:unknown,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body))}
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; font-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('X-Content-Type-Options','nosniff')
    if(req.headers.host!==address || (req.headers.origin && req.headers.origin!=='http://'+address))return json({},403)
    try{
      if(req.method==='GET'){
        if(path==='/library')return json({...lib,localArt,chat:!!answer,place:file===locationFile?saved():{book:1,page:6}})
        if(path==='/status'){
          return json(await reading.status())
        }
        if(readerAssets.includes(path.slice(1)))buildReader()
        if(!Object.hasOwn(files,path) || !existsSync(files[path]))return json({},404)
        const name=files[path],ext=name.split('.').pop()!
        res.setHeader('Content-Type',types[ext]+(ext==='jpg'?'':'; charset=utf-8'))
        res.end(ext==='ts'?stripTypeScriptTypes(read(name)):readFileSync(name))
        return
      }
      if(req.method!=='POST'||req.headers.origin!=='http://'+address||req.headers['content-type']!=='application/json')return json({},403)
      let raw=''
      req.setEncoding('utf8')
      for await(const chunk of req){raw+=chunk;if(raw.length>12000)return json({},413)}
      const {book,page,choice,question,seconds=0,prefs={}}=JSON.parse(raw)
      const place={book,page}
      if(!Number.isInteger(book)||!Number.isInteger(page))return json({},400)
      const track=selectTrack(lib,place,choice)
      if(path==='/bookmark'){
        save(place)
        return json({})
      }
      if(path==='/voice'){
        if(speaking)return json({},409)
        speaking=true
        try{
          const data=await narrate(place)
          res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':data.length})
          res.end(data)
          return
        }finally{speaking=false}
      }
      if(path==='/ask'){
        if(!answer)return json({},404)
        if(typeof question!=='string'|| !question.trim()||question.length>1700)return json({},400)
        if(asking)return json({error:'Önceki soru yanıtlanıyor.'},409)
        asking=true
        try{return json(await answer(place,question))}finally{asking=false}
      }
      if(!['/play','/pause','/place'].includes(path))return json({},404)
      if(!prefs||typeof prefs!=='object'||Array.isArray(prefs))return json({},400)
      return json(await reading.action(path,place,track.uri,seconds,prefs))
    }catch(e){
      const message=e instanceof Error?e.message:''
      if(/^(Bu sayfa|Geçersiz|Parça adresi)/.test(message)|| e instanceof SyntaxError)return json({error:'Kitap, sayfa veya parça geçersiz.'},400)
      if(path==='/bookmark')return json({error:'Sayfa kaydedilemedi. Yerel klasörün yazma iznini kontrol et.'},503)
      return json({error:path==='/ask'?'Yanıt alınamadı. Yerel okuma bağlantısını kontrol et.':message.startsWith('Spotifast parçayı')?message:'Spotifast’a bağlanılamadı. Uygulamayı açıp tekrar dene.'},503)
    }
  })
  server.on('close',reading.stop)
  return server
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const port=43127
  const url='http://127.0.0.1:'+port
  const extension=pathToFileURL('.private/chat.ts')
  const answer:Answer|undefined=existsSync(extension)?(await import(extension.href)).ask:undefined
  const server=makeServer(player(),locationFile,answer)
  server.once('error',async(error:NodeJS.ErrnoException)=>{
    if(error.code==='EADDRINUSE' && process.argv.includes('--open')){
      try{
        const response=await fetch(url+'/library',{signal:AbortSignal.timeout(2000)})
        const current=await response.json() as Library
        if(current.books?.[0]?.file===lib.books[0].file && current.scenes?.length===lib.scenes.length){
          execFile('explorer.exe',[url]);return
        }
      }catch{}
    }
    console.error('Kıta başlatılamadı.',error.message)
    process.exitCode=1
  })
  server.listen(port,'127.0.0.1',()=>{
    console.log('Kıta • '+url)
    if(process.argv.includes('--open'))execFile('explorer.exe',[url])
  })
}