import {buildReader,readerAssets} from '../tools/reader-build.ts'
import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,mkdirSync,cpSync,writeFileSync,rmSync,readdirSync,statSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {once} from 'node:events'
import {player} from '../player.ts'
import {makeServer} from '../server.ts'
const themes=['keep','base','gothic','quest','forest','noir','coast','paper']
// Never reaches Spotifast, and keeps the bookmark outside the project.
const idle=player(async()=>['paused','','','',0,0,0,'off','off'].join('\t'),async()=>{})
function temp(t:TestContext){
  const dir=mkdtempSync(join(tmpdir(),'kita-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
async function start(t:TestContext,answer?:Parameters<typeof makeServer>[2]){
  const server=makeServer(idle,join(temp(t),'place.json'),answer)
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const address=server.address()
  assert(address&&typeof address==='object')
  const url='http://127.0.0.1:'+address.port
  const ask=(question:unknown,page=6)=>fetch(url+'/ask',{method:'POST',headers:{origin:url,'Content-Type':'application/json'},body:JSON.stringify({book:1,page,question})})
  return {url,ask}
}
test('chat is off unless an answer function is installed',async t=>{
  const {url,ask}=await start(t)
  assert.equal((await (await fetch(url+'/library')).json()).chat,false)
  const r=await ask('Kim bu?')
  assert.equal(r.status,404)
  assert.deepEqual(await r.json(),{})
  assert.equal((await fetch(url+'/.private/chat.ts')).status,404)
})
test('installed chat gets the exact place, validates questions and answers one at a time',async t=>{
  const seen:unknown[]=[]
  let release=()=>{},entered=()=>{}
  const inside=new Promise<void>(r=>{entered=r})
  const {url,ask}=await start(t,async(place,question)=>{
    seen.push([place,question])
    if(question==='bekle'){entered();await new Promise<void>(r=>{release=r})}
    if(question==='hata')throw Error('C:/gizli/yol')
    return {answer:'tamam',pages:[place.page]}
  })
  assert.equal((await (await fetch(url+'/library')).json()).chat,true)
  for(const bad of ['','   ',undefined,5,'x'.repeat(1701)])assert.equal((await ask(bad)).status,400)
  assert.equal((await ask('Kim?',1)).status,400)
  assert.deepEqual(seen,[])
  const first=ask('bekle',7)
  await inside
  assert.equal((await ask('ikinci')).status,409)
  release()
  assert.deepEqual(await (await first).json(),{answer:'tamam',pages:[7]})
  const failed=await ask('hata')
  assert.equal(failed.status,503)
  assert(!(await failed.text()).includes('gizli'))
  assert.equal((await ask('sonra')).status,200)
  assert.deepEqual(seen,[[{book:1,page:7},'bekle'],[{book:1,page:6},'hata'],[{book:1,page:6},'sonra']])
})
test('every theme has its own served JPEG and the stylesheet uses all of them',async t=>{
  const {url}=await start(t)
  const css=await (await fetch(url+'/themes.css')).text()
  const used=[...css.matchAll(/\[data-theme=(\w+)\]\{--art:url\(\/theme\/(\w+)\.jpg\)\}/g)]
  assert.equal(new Set(used.map(m=>m[1])).size,8)
  assert.deepEqual(used.map(m=>m[2]).sort(),[...themes].sort())
  const contents=new Set<string>()
  for(const name of themes){
    const r=await fetch(url+'/theme/'+name+'.jpg')
    assert.equal(r.status,200,name);assert.equal(r.headers.get('content-type'),'image/jpeg')
    const data=Buffer.from(await r.arrayBuffer())
    assert.equal(data.subarray(0,3).toString('hex'),'ffd8ff',name)
    contents.add(data.toString('base64'))
  }
  assert.equal(contents.size,8)
  assert.equal((await fetch(url+'/theme/unknown.jpg')).status,404)
})
test('mobile package holds only shared files and rejects a stray cover or a wrong SDK',t=>{
  const dir=temp(t)
  buildReader()
  for(const f of ['dist/reader','app','tools/reader-assets.ts','node_modules/pdfjs-dist/cmaps','tools/mobile.ts','assets/theme','assets/books.json','assets/scenes.json','assets/music.json','docs/NOTICE.txt','node_modules/lucide/dist/umd/lucide.min.js']){
    mkdirSync(dirname(join(dir,f)),{recursive:true});cpSync(f,join(dir,f),{recursive:true})
  }
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  // A present but wrong SDK keeps the script offline and must stop it at the checksum.
  mkdirSync(join(dir,'android/app/libs'),{recursive:true})
  writeFileSync(join(dir,'android/app/libs/spotify-app-remote.aar'),'wrong')
  const run=()=>spawnSync(process.execPath,['tools/mobile.ts'],{cwd:dir,encoding:'utf8',timeout:30_000})
  const built=run()
  assert.notEqual(built.status,0);assert.match(built.stderr,/App Remote SDK checksum/)
  const out=join(dir,'dist/mobile')
  const files=readdirSync(out,{recursive:true,encoding:'utf8'}).filter(f=>statSync(join(out,f)).isFile()).map(f=>f.replaceAll('\\','/')).sort()
  assert.deepEqual(files,[...readerAssets,'NOTICE.txt','core.js','icons.js','index.html','library.json','main.js','platform.js','sequence.js','style.css','themes.css',...themes.map(n=>'theme/'+n+'.jpg')].sort())
  const data=JSON.parse(readFileSync(join(out,'library.json'),'utf8'))
  assert.equal(data.books.length,8)
  for(const b of data.books)assert.deepEqual(Object.keys(b).sort(),['end','id','start','title'])
  for(const f of ['main.js','platform.js'])assert.doesNotMatch(readFileSync(join(out,f),'utf8'),/from '[^']+\.ts'/)
  mkdirSync(join(out,'cover'));writeFileSync(join(out,'cover/1.jpg'),'x')
  const stray=run()
  assert.notEqual(stray.status,0);assert.match(stray.stderr,/Unexpected mobile asset: cover/)
})
test('Android back is claimed only for the open reader or shelf, with the same names on both sides',()=>{
  const native=readFileSync('android/app/src/main/java/com/anthriel/kita/DocumentsPlugin.kt','utf8')
  const web=readFileSync('app/main.ts','utf8')
  assert.match(native,/OnBackPressedCallback\(false\)/)
  assert.match(native,/onBackPressedDispatcher\.addCallback\(activity, back\)/)
  assert.match(native,/fun reading\(call: PluginCall\)[^}]*getBoolean\("open"\)/)
  assert.match(native,/triggerWindowJSEvent\("kita-back"\)/)
  assert.match(web,/docs\.reading\(\{open:viewer\.open\|\|shelf\.open\}\)/)
  assert.match(web,/\[viewer,shelf\][^\n]*observe\(node,\{attributeFilter:\['open'\]\}\)/)
  assert.match(web,/if\(!reader\.shelfBack\(\)\)reader\.stepBack\(\)/)
  assert.match(web,/addEventListener\('kita-back'/)
})
