// Klasör gezgini: sınırlar, süzme, tutamaç ve oturum temizliği. Yalnızca sentetik veri.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  FOLDER_LIMITS,FORMATS,TOO_LARGE,createFolderBrowser,filterItems,folderSource,listable,readNativeFile,sortItems,
  type FolderHost,type FolderPlugin
} from '../app/folder-store.ts'
import {mountFolder} from '../app/reader-folder.ts'

const tick=()=>new Promise<void>(ok=>setImmediate(ok))
function deferred<T=void>(){
  let resolve!:(value:T)=>void,reject!:(error:unknown)=>void
  const promise=new Promise<T>((ok,fail)=>{resolve=ok;reject=fail})
  return {promise,resolve,reject}
}
const items=(...names:string[])=>names.map((name,i)=>({id:String(i),name,size:null}))
const names=(list:{name:string}[])=>list.map(i=>i.name)

function directory(entries:(string|{name:string,kind?:string,size?:number})[],log:string[]=[]){
  return {async *values(){
    for(const value of entries){
      const entry=typeof value==='string'?{name:value}:value
      log.push('seen:'+entry.name)
      yield {kind:entry.kind??'file',name:entry.name,async getFile(){
        log.push('getFile:'+entry.name)
        const file=new File(['x'],entry.name)
        if(entry.size)Object.defineProperty(file,'size',{value:entry.size})
        return file
      }}
    }
  }}
}
const desktop=(...directories:ReturnType<typeof directory>[]):FolderHost=>({async showDirectoryPicker(options){
  assert.deepEqual(options,{mode:'read'})
  const next=directories.shift()
  if(!next)throw new DOMException('vazgeçildi','AbortError')
  return next
}})

function plugin(over:Partial<FolderPlugin>={}){
  const log:string[]=[]
  let sessions=0
  const docs:FolderPlugin={
    async pickFolder(){return {session:'s'+ ++sessions,entries:[{id:'a',name:'a.txt',size:2}],truncated:false}},
    async openFolderFile({session,id}){log.push('open:'+session+':'+id);return {id:'f:'+session,name:id+'.txt',size:2}},
    async closeFolder({session}){log.push('closeFolder:'+session)},
    async read({id,offset}){log.push('read:'+id+':'+offset);return {data:btoa('ab'[offset])}},
    async close({id}){log.push('close:'+id)},
    ...over
  }
  const host:FolderHost={Capacitor:{isNativePlatform:()=>true,Plugins:{Documents:docs}}}
  return {docs,log,host}
}
function browse(host:FolderHost,open:(file:File)=>Promise<void>=async()=>{}){
  const opened:File[]=[]
  const browser=createFolderBrowser(folderSource(host),async file=>{opened.push(file);await open(file)},()=>{})
  return {...browser,opened}
}

test('formats match the reader and the Android plugin',()=>{
  const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
  const kotlin=read('android/app/src/main/java/com/anthriel/kita/DocumentsPlugin.kt').match(/val EXTENSIONS = setOf\(([^)]*)\)/)![1]
  assert.deepEqual([...FORMATS].sort(),[...kotlin.matchAll(/"([a-z0-9]+)"/g)].map(m=>m[1]).sort())
  for(const kind of read('app/formats.ts').match(/const codes='([^']+)'/)![1].split(' '))assert(FORMATS.has(kind),kind)
  const manifest=read('android/app/src/main/AndroidManifest.xml')
  for(const kind of ['fb2','rtf']){
    assert(FORMATS.has(kind),kind)
    assert(manifest.includes('android:pathPattern=".*\\\\.'+kind+'"'),kind)
  }
})

test('hidden, unsupported and unsafe names are not listed',()=>{
  for(const good of ['a.pdf','Şiir.TXT','a.b.epub'])assert(listable(good),good)
  for(const bad of ['.gizli.txt','a.exe','txt','a.','a/b.txt','a\\b.txt','a\u0000.txt','a\u202etxt.pdf','a'.repeat(252)+'.txt',7,null])
    assert(!listable(bad),String(bad))
})

test('sorting is natural Turkish and search folds Turkish letters',()=>{
  assert.deepEqual(names(sortItems(items('z.txt','bölüm 10.txt','ç.txt','bölüm 2.txt','c.txt','ı.txt','i.txt'))),
    ['bölüm 2.txt','bölüm 10.txt','c.txt','ç.txt','ı.txt','i.txt','z.txt'])
  const list=items('IŞIK.pdf','İzmir.txt','izin.md','ışık notu.txt')
  assert.deepEqual(names(filterItems(list,'ışık','')),['IŞIK.pdf','ışık notu.txt'])
  assert.deepEqual(names(filterItems(list,'İZ','')),['İzmir.txt','izin.md'])
  assert.deepEqual(names(filterItems(list,'  ','txt')),['İzmir.txt','ışık notu.txt'])
  assert.deepEqual(names(filterItems(list,'iz','md')),['izin.md'])
})

test('desktop lists direct files only and reads nothing until one is opened',async()=>{
  const log:string[]=[]
  const ui=browse(desktop(directory(['b.txt',{name:'alt.txt',kind:'directory'},'.gizli.txt','x.exe','a.txt',{name:'büyük.pdf',size:FOLDER_LIMITS.file+1}],log)))
  await ui.pick()
  assert.deepEqual(names(ui.view.folder!.items),['a.txt','b.txt','büyük.pdf'])
  assert.equal(ui.view.folder!.truncated,false)
  assert(!log.some(line=>line.startsWith('getFile')))
  await ui.openItem(ui.view.folder!.items[2].id)
  assert.equal(ui.view.error,TOO_LARGE)
  assert.equal(ui.opened.length,0)
  await ui.openItem(ui.view.folder!.items[0].id)
  assert.deepEqual(names(ui.opened),['a.txt'])
  assert.equal(ui.view.error,'')
  assert.deepEqual(log.filter(line=>line.startsWith('getFile')),['getFile:büyük.pdf','getFile:a.txt'])
})

test('desktop stops at the supported and examined limits',async()=>{
  const many=(n:number,ext:string)=>Array.from({length:n},(_,i)=>i+ext)
  for(const [count,ext,listed,truncated,seen] of [
    [FOLDER_LIMITS.supported,'.txt',1000,false,1000],
    [FOLDER_LIMITS.supported+20,'.txt',1000,true,1001],
    [FOLDER_LIMITS.examined,'.exe',0,false,5000],
    [FOLDER_LIMITS.examined+20,'.exe',0,true,5001]
  ] as const){
    const log:string[]=[]
    const ui=browse(desktop(directory(many(count,ext),log)))
    await ui.pick()
    assert.equal(ui.view.folder!.items.length,listed)
    assert.equal(ui.view.folder!.truncated,truncated)
    assert.equal(log.length,seen)
  }
})

test('cancelling keeps the list; other picker and read failures are reported',async()=>{
  const ui=browse(desktop(directory(['a.txt'])))
  await ui.pick()
  await ui.pick()
  assert.deepEqual(names(ui.view.folder!.items),['a.txt'])
  assert.equal(ui.view.error,'')
  const denied=browse({async showDirectoryPicker(){throw new DOMException('no','SecurityError')}})
  await denied.pick()
  assert.match(denied.view.error,/seçilemedi/)
  const broken=browse({async showDirectoryPicker(){return {async *values(){throw Error('boom')}}}})
  await broken.pick()
  assert.match(broken.view.error,/okunamadı/)
  assert.equal(broken.view.scanning,false)
})

test('a newer folder wins over a slower earlier scan',async()=>{
  const gate=deferred()
  const slow={async *values(){await gate.promise;yield {kind:'file',name:'eski.txt',getFile:async()=>new File([],'eski.txt')}}}
  const ui=browse(desktop(slow as ReturnType<typeof directory>,directory(['yeni.txt'])))
  const first=ui.pick()
  await tick()
  assert.equal(ui.view.scanning,true)
  await ui.pick()
  gate.resolve()
  await first
  assert.deepEqual(names(ui.view.folder!.items),['yeni.txt'])
  assert.equal(ui.view.scanning,false)
})

test('unsupported environments get no source; Android never falls back to the desktop picker',()=>{
  assert.equal(folderSource({}),undefined)
  const picker=desktop().showDirectoryPicker
  assert.equal(folderSource({showDirectoryPicker:picker,Capacitor:{isNativePlatform:()=>true}}),undefined)
  assert.equal(folderSource({showDirectoryPicker:picker,Capacitor:{Plugins:{Documents:{read:plugin().docs.read}}}}),undefined)
  assert(folderSource({showDirectoryPicker:picker,Capacitor:{isNativePlatform:()=>false}}))
})

test('Android reads the chosen file in chunks and closes the handle',async()=>{
  const {host,log}=plugin()
  const ui=browse(host)
  await ui.pick()
  assert.deepEqual(log,[])
  await ui.openItem('a')
  assert.equal(await ui.opened[0].text(),'ab')
  assert.deepEqual(log,['open:s1:a','read:f:s1:0','read:f:s1:1','close:f:s1'])
})

test('native reading closes the handle on every failure',async()=>{
  const {docs,log}=plugin()
  const handle={id:'h',name:'a.txt',size:2}
  await assert.rejects(readNativeFile(docs,{...handle,size:FOLDER_LIMITS.file+1}),{message:TOO_LARGE})
  await assert.rejects(readNativeFile(docs,{...handle,size:-1}))
  await assert.rejects(readNativeFile({...docs,read:async()=>({data:''})},handle))
  await assert.rejects(readNativeFile({...docs,read:async()=>{throw Error('okunamadı')}},handle),{message:'okunamadı'})
  assert.equal(await readNativeFile(docs,handle,()=>false),undefined)
  assert.deepEqual(log,Array(5).fill('close:h'))
  const file=await readNativeFile({...docs,close:async()=>{throw Error('kapanmadı')}},handle)
  assert.equal(file!.size,2)
})

test('Android sessions are closed on reselect and dispose, and cancel keeps the current one',async()=>{
  const {host,log,docs}=plugin()
  const ui=browse(host)
  await ui.pick()
  await ui.pick()
  assert.deepEqual(log,['closeFolder:s1'])
  const pickFolder=docs.pickFolder
  docs.pickFolder=async()=>({})
  await ui.pick()
  assert.equal(ui.view.folder!.items.length,1)
  docs.pickFolder=pickFolder
  ui.dispose();ui.dispose()
  assert.deepEqual(log,['closeFolder:s1','closeFolder:s2'])
  await ui.pick()
  await ui.openItem('a')
  assert.deepEqual(log,['closeFolder:s1','closeFolder:s2'])
})

test('a folder that arrives after unmount is closed at once',async()=>{
  const gate=deferred<{session:string,entries:[]}>()
  const {host,log}=plugin({pickFolder:()=>gate.promise})
  const ui=browse(host)
  const pending=ui.pick()
  ui.dispose()
  gate.resolve({session:'geç',entries:[]})
  await pending
  await tick()
  assert.deepEqual(log,['closeFolder:geç'])
  assert.equal(ui.view.folder,undefined)
})

test('a malformed Android listing is closed; hostile entries are dropped',async()=>{
  const bad=plugin({pickFolder:async()=>({session:'x'})})
  const first=browse(bad.host)
  await first.pick()
  assert.deepEqual(bad.log,['closeFolder:x'])
  assert.match(first.view.error,/seçilemedi/)
  const mixed=plugin({pickFolder:async()=>({session:'y',truncated:true,entries:[
    {id:'1',name:'.gizli.txt',size:1},{id:'',name:'a.txt',size:1},null as never,{id:'2',name:'b.exe',size:1},{id:'3',name:'c.txt',size:-4}
  ]})})
  const second=browse(mixed.host)
  await second.pick()
  assert.deepEqual(second.view.folder!.items,[{id:'3',name:'c.txt',size:null}])
  assert.equal(second.view.folder!.truncated,true)
})

test('an open that is still in flight never reaches the reader after unmount or reselect',async()=>{
  for(const leave of ['dispose','reselect'] as const){
    const gate=deferred<{id:string,name:string,size:number}>()
    const {host,log}=plugin({openFolderFile:()=>gate.promise})
    const ui=browse(host)
    await ui.pick()
    const pending=ui.openItem('a')
    if(leave==='dispose')ui.dispose()
    else await ui.pick()
    gate.resolve({id:'f',name:'a.txt',size:2})
    await pending
    assert.equal(ui.opened.length,0)
    assert.deepEqual(log,['closeFolder:s1','close:f'])
    assert.equal(ui.view.error,'')
    assert.equal(ui.view.opening,undefined)
  }
})

test('one document opens at a time and reader errors are shown',async()=>{
  const gate=deferred()
  const {host,log}=plugin()
  const ui=browse(host,()=>gate.promise)
  await ui.pick()
  const pending=ui.openItem('a')
  await ui.openItem('a')
  await tick()
  gate.reject(Error('PDF açılamadı.'))
  await pending
  assert.equal(log.filter(line=>line.startsWith('open:')).length,1)
  assert.equal(ui.view.error,'PDF açılamadı.')
  assert.equal(ui.view.opening,undefined)
})

test('reselect drops an in-flight open at once, even while the picker is still up or cancelled',async()=>{
  for(const outcome of ['resolve','reject'] as const){
    const copy=deferred<{id:string,name:string,size:number}>(),picker=deferred<{}>()
    const {host,log,docs}=plugin()
    const ui=browse(host)
    await ui.pick()
    const openFile=docs.openFolderFile,pickFolder=docs.pickFolder
    docs.openFolderFile=()=>copy.promise
    const stale=ui.openItem('a')
    docs.pickFolder=()=>picker.promise
    const picking=ui.pick()
    assert.equal(ui.view.opening,undefined)
    // Seçici açıkken yeni bir belge açılmaz.
    docs.openFolderFile=openFile
    await ui.openItem('a')
    if(outcome==='resolve')copy.resolve({id:'eski',name:'a.txt',size:2})
    else copy.reject(Error('eski hata'))
    await stale
    assert.equal(ui.opened.length,0)
    assert.equal(ui.view.error,'')
    assert.deepEqual(log,outcome==='resolve'?['close:eski']:[])
    picker.resolve({})
    await picking
    assert.equal(ui.view.folder!.items.length,1)
    docs.pickFolder=pickFolder
    await ui.openItem('a')
    assert.equal(ui.opened.length,1)
  }
})

// mountFolder için yalnızca kullandığı DOM yüzeyi.
class Fake{
  [key:string]:any
  children:any[]=[];dataset:Record<string,string>={};attributes:Record<string,string>={};hidden=false;value=''
  parent:Fake|undefined;tag:string
  constructor(tag:string){this.tag=tag}
  append(...all:any[]){for(const child of all){if(child instanceof Fake)child.parent=this;this.children.push(child)}}
  replaceChildren(...all:any[]){this.children=[];this.append(...all)}
  remove(){this.parent!.children=this.parent!.children.filter(c=>c!==this);this.parent=undefined}
  setAttribute(name:string,value:string){this.attributes[name]=value}
  all():Fake[]{return [this,...this.children.flatMap(c=>c instanceof Fake?c.all():[])]}
  get text():string{return this.textContent??this.children.map(c=>c instanceof Fake?c.text:c).join('')}
}
test('mounting does not scan; the button lists, filters and disposing clears',async()=>{
  const {docs,log}=plugin()
  let picks=0
  docs.pickFolder=async()=>{picks++;return {session:'m',truncated:true,entries:[{id:'1',name:'İlk.txt',size:1},{id:'2',name:'son.pdf',size:1}]}}
  const scope=globalThis as any
  scope.window={Capacitor:{Plugins:{Documents:docs}}}
  scope.document={createElement:(tag:string)=>new Fake(tag)}
  scope.lucide={createIcons(){}}
  try{
    const root=new Fake('div')
    const dispose=mountFolder(root as unknown as HTMLElement,async()=>{})
    const find=(id:string)=>root.all().find(n=>n.id===id)!
    await tick()
    assert.equal(picks,0)
    assert.equal(find('folderFilters').hidden,true)
    find('folderPick').onclick()
    await tick()
    const rows=()=>find('folderResults').children as Fake[]
    assert.deepEqual(rows().map(r=>r.text),['İlk.txt','son.pdf'])
    assert.equal(find('folderStatus').text,'2 belge')
    assert.equal(find('folderTruncated').hidden,false)
    find('folderQuery').value='ilk'
    find('folderQuery').oninput()
    assert.deepEqual(rows().map(r=>r.hidden),[false,true])
    assert.equal(find('folderStatus').text,'1 / 2 belge')
    find('folderType').value='pdf'
    find('folderType').onchange()
    assert.equal(find('folderStatus').text,'Aramayla eşleşen belge yok.')
    dispose()
    assert.deepEqual(root.children,[])
    assert.deepEqual(log,['closeFolder:m'])
  }finally{delete scope.window;delete scope.document;delete scope.lucide}
})
