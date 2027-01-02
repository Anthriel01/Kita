// Yazar, seri ve kapak kaydının mantığı. Yalnızca sentetik veri; tarayıcı ve IndexedDB taklidi bellek içidir.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CATALOG_KEY,COVER,VIEW_KEY,checkCover,cleanMeta,coverSize,createCatalog,metaLine,parseCatalog,parseSequence,
  parseView,searchBooks,seriesOrder,type CoverDb,type Meta
} from '../app/catalog-store.ts'
import {SHELF_KEY,type Book} from '../app/shelf-store.ts'

const key=(n:number)=>'reader-v1-'+n.toString(16).padStart(64,'0')
const book=(n:number,name='sentetik-'+n+'.txt'):Book=>({key:key(n),name,size:10,type:'text/plain',count:3,opened:n})
const metas=(entries:[number,Meta][])=>new Map(entries.map(([n,meta])=>[key(n),meta]))
const names=(books:Book[])=>books.map(b=>b.name)
const blob=(label='kapak')=>new Blob([label],{type:'image/jpeg'})

function world(listed:number[]){
  const items=new Map<string,string>(),stored=new Map<string,Blob>()
  const state={refuse:false,quota:false,unreadable:false,stuck:false,beforePut:async()=>{},afterPut:async()=>{}}
  const storage={
    getItem:(name:string)=>{if(state.unreadable)throw new DOMException('kapalı','SecurityError');return items.get(name)??null},
    setItem:(name:string,value:string)=>{if(state.refuse)throw new DOMException('dolu','QuotaExceededError');items.set(name,value)},
    removeItem:(name:string)=>{items.delete(name)},
  }
  const covers:CoverDb={
    async get(k){return stored.get(k)},
    async put(k,value){
      await state.beforePut()
      if(state.quota)throw new DOMException('dolu','QuotaExceededError')
      stored.set(k,value)
      await state.afterPut()
    },
    async delete(k){if(state.stuck)throw Error('silinemedi');stored.delete(k)},
    async prune(drop){for(const k of [...stored.keys()])if(drop(k))stored.delete(k)},
  }
  const shelve=(ns:number[])=>items.set(SHELF_KEY,JSON.stringify({books:ns.map(n=>book(n)),lists:[]}))
  shelve(listed)
  const catalog=createCatalog(()=>storage,covers)
  /** Saklanan her küçük resmin hangi belgeye ait olduğu; sürüm eki atılır. */
  const owners=()=>[...stored.keys()].map(k=>k.split('#')[0]).sort()
  const shown=async(n:number)=>(await catalog.cover(key(n)))?.text()
  return {items,stored,state,shelve,owners,shown,catalog}
}

test('metadata is trimmed, bounded and stripped of control and direction characters',()=>{
  assert.deepEqual(cleanMeta({author:'  Ayşe \u202e  Yılmaz\n',series:' Deniz\tFeneri ',sequence:2,extra:1}),
    {author:'Ayşe Yılmaz',series:'Deniz Feneri',sequence:2})
  assert.equal(cleanMeta({author:'a'.repeat(500)}).author!.length,120)
  assert.deepEqual(cleanMeta({author:7,series:'   ',sequence:3,cover:'yes'}),{})
  assert.deepEqual(cleanMeta({series:'S',sequence:-1}),{series:'S'})
  assert.deepEqual(cleanMeta({series:'S',sequence:'4'}),{series:'S'})
  assert.deepEqual(cleanMeta(null),{})
  assert.deepEqual(cleanMeta({cover:true}),{cover:true})
})
test('a sequence number accepts Turkish decimals and rejects everything else',()=>{
  assert.equal(parseSequence(''),undefined)
  assert.equal(parseSequence(' 3 '),3)
  assert.equal(parseSequence('1,5'),1.5)
  assert.equal(parseSequence('2.25'),2.25)
  assert.equal(parseSequence('0'),0)
  for(const bad of ['-1','10000','1e3','bir','1,234','Infinity'])assert.equal(parseSequence(bad),null,bad)
})
test('hostile catalog records are dropped and only reader keys survive',()=>{
  for(const raw of [null,'','{','7','null','[]'])assert.equal(parseCatalog(raw).size,0)
  const parsed=parseCatalog(JSON.stringify({[key(1)]:{author:'A'},'reader-tone':{author:'B'},[key(2)]:{},[key(3)]:'x'}))
  assert.deepEqual([...parsed],[[key(1),{author:'A'}]])
  assert.equal(parseCatalog('{"__proto__":{"author":"x"}}').size,0)
})
test('search covers file name, author and series with Turkish case rules',()=>{
  const books=[book(1,'İstanbul notları.pdf'),book(2,'ikinci.epub'),book(3,'uc.txt')]
  const catalog=metas([[2,{author:'Işık Ünal',series:'Kuzey Yolu',sequence:1}]])
  assert.deepEqual(names(searchBooks(books,catalog,'istanbul')),['İstanbul notları.pdf'])
  assert.deepEqual(names(searchBooks([book(9,'THE WITCHER.pdf')],catalog,'witcher')),['THE WITCHER.pdf'])
  assert.deepEqual(names(searchBooks(books,catalog,'IŞIK')),['ikinci.epub'])
  assert.deepEqual(names(searchBooks(books,catalog,'yolu  ünal')),['ikinci.epub'])
  assert.deepEqual(searchBooks(books,catalog,'   '),books)
  assert.deepEqual(searchBooks(books,catalog,'yok'),[])
  assert.deepEqual(names(searchBooks(books,catalog,'.*')),[])
})
test('series order is natural and Turkish, unnumbered volumes and loose books follow',()=>{
  const books=[book(1,'serisiz 10'),book(2,'d'),book(3,'c'),book(4,'b'),book(5,'a'),book(6,'serisiz 2'),book(7,'ek')]
  const catalog=metas([
    [2,{series:'Çınar',sequence:10}],[3,{series:'Çınar',sequence:2}],[4,{series:'ÇINAR',sequence:1.5}],
    [5,{series:'Dere',sequence:1}],[7,{series:'Çınar'}],[1,{author:'X'}],
  ])
  assert.deepEqual(names(seriesOrder(books,catalog)),['b','c','d','ek','a','serisiz 2','serisiz 10'])
  assert.deepEqual(names(books),['serisiz 10','d','c','b','a','serisiz 2','ek'])
  assert.equal(metaLine({author:'A',series:'S',sequence:1.5}),'A · S 1,5')
  assert.equal(metaLine({series:'S'}),'S')
  assert.equal(metaLine({cover:true}),'')
})
test('the view defaults to a list in shelf order',()=>{
  for(const raw of [null,'{','[]','{"layout":"table","order":1}'])assert.deepEqual(parseView(raw),{layout:'list',order:'shelf'})
  assert.deepEqual(parseView('{"layout":"grid","order":"series"}'),{layout:'grid',order:'series'})
  const {catalog,items}=world([])
  catalog.setView({layout:'grid',order:'shelf'})
  assert.deepEqual(parseView(items.get(VIEW_KEY)!),{layout:'grid',order:'shelf'})
  assert.deepEqual(catalog.view(),{layout:'grid',order:'shelf'})
})
test('only small enough JPEG, PNG and WebP files become covers',()=>{
  const png=(width:number,height:number)=>{
    const data=new Uint8Array(40),view=new DataView(data.buffer)
    view.setUint32(0,0x89504e47);view.setUint32(16,width);view.setUint32(20,height)
    return data
  }
  assert.equal(checkCover(png(600,900),1000),'image/png')
  assert.throws(()=>checkCover(png(9000,9000),1000),/megapiksel/)
  assert.throws(()=>checkCover(png(0,10),1000))
  assert.throws(()=>checkCover(png(6,9),COVER.input+1),/15 MB/)
  assert.throws(()=>checkCover(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),60),/JPEG, PNG veya WebP/)
  assert.throws(()=>checkCover(new TextEncoder().encode('GIF89a'+' '.repeat(40)),46),/JPEG, PNG veya WebP/)
  assert.deepEqual(coverSize(4000,6000),{width:360,height:540})
  assert.deepEqual(coverSize(2000,1000),{width:360,height:180})
  assert.deepEqual(coverSize(100,120),{width:100,height:120})
  assert.deepEqual(coverSize(1,100000),{width:1,height:540})
})
test('saving stores metadata apart from other records and keeps, replaces or removes the cover',async()=>{
  const {catalog,items,stored,shown}=world([1])
  const shelf=items.get(SHELF_KEY)
  assert.equal(await catalog.save(key(1),{author:'A'},blob('ilk')),'ok')
  const {coverId,...first}=catalog.read().get(key(1))!
  assert.deepEqual(first,{author:'A',cover:true})
  assert.equal(await catalog.save(key(1),{author:'B'}),'ok')
  assert.deepEqual(catalog.read().get(key(1)),{author:'B',cover:true,coverId})
  assert.equal(await shown(1),'ilk')
  assert.equal(await catalog.save(key(1),{author:'B'},blob('ikinci')),'ok')
  assert.equal(await shown(1),'ikinci')
  assert.equal(stored.size,1)
  assert.equal(await catalog.save(key(1),{author:'B'},null),'ok')
  assert.deepEqual(catalog.read().get(key(1)),{author:'B'})
  assert.equal(stored.size,0)
  assert.equal(await catalog.save(key(1),{}),'ok')
  assert.deepEqual([...items.keys()],[SHELF_KEY])
  assert.equal(items.get(SHELF_KEY),shelf)
})
test('nothing is saved for a book that is not on the shelf, even if removed during the write',async()=>{
  const {catalog,items,stored,state,shelve}=world([1])
  assert.equal(await catalog.save(key(2),{author:'A'},blob()),'gone')
  state.beforePut=async()=>{shelve([]);catalog.prune([])}
  assert.equal(await catalog.save(key(1),{author:'A'},blob()),'gone')
  assert.equal(stored.size,0)
  assert.equal(items.has(CATALOG_KEY),false)
})
test('a full device leaves the earlier record and no orphan cover',async()=>{
  const {catalog,stored,state}=world([1])
  assert.equal(await catalog.save(key(1),{author:'A'}),'ok')
  state.quota=true
  assert.equal(await catalog.save(key(1),{author:'B'},blob()),'full')
  assert.deepEqual(catalog.read().get(key(1)),{author:'A'})
  state.quota=false;state.refuse=true
  assert.equal(await catalog.save(key(1),{author:'C'},blob()),'full')
  assert.equal(stored.size,0)
})
test('pruning drops orphaned metadata and covers, including unreferenced ones',async()=>{
  const {catalog,stored,shelve,owners}=world([1,2,3])
  for(const n of [1,2,3])await catalog.save(key(n),{author:'A'+n},blob())
  stored.set(key(4),blob())
  shelve([1,3])
  await catalog.prune([key(1),key(3)])
  assert.deepEqual([...catalog.read().keys()],[key(1),key(3)])
  assert.deepEqual(owners(),[key(1),key(3)])
  shelve([])
  await catalog.prune([])
  assert.equal(catalog.read().size,0)
  assert.equal(stored.size,0)
})
test('a stale prune never drops what the shelf lists now',async()=>{
  const {catalog,stored}=world([1])
  await catalog.save(key(1),{author:'A'},blob())
  await catalog.prune([])
  assert.equal(catalog.read().size,1)
  assert.equal(stored.size,1)
})
test('pruning while a cover is being written does not delete it',async()=>{
  const {catalog,stored,state,shown}=world([1])
  await catalog.save(key(1),{author:'A'},blob('eski'))
  stored.set(key(1),blob('artık'))
  state.afterPut=()=>catalog.prune([key(1)])
  assert.equal(await catalog.save(key(1),{author:'A'},blob('yeni')),'ok')
  assert.equal(await shown(1),'yeni')
  assert.equal(stored.size,1)
})
test('the cover is read only when the record says so',async()=>{
  const {catalog,stored}=world([1])
  stored.set(key(1),blob())
  assert.equal(await catalog.cover(key(1)),undefined)
  await catalog.save(key(1),{},blob('var'))
  assert.equal(await (await catalog.cover(key(1)))!.text(),'var')
})
test('a failed replacement or removal keeps the earlier cover',async()=>{
  const {catalog,stored,state,shown}=world([1])
  await catalog.save(key(1),{author:'A'},blob('eski'))
  const record=catalog.read().get(key(1))
  for(const fault of ['refuse','quota'] as const){
    state[fault]=true
    assert.equal(await catalog.save(key(1),{author:'B'},blob('yeni')),'full',fault)
    state[fault]=false
    assert.deepEqual(catalog.read().get(key(1)),record,fault)
    assert.equal(await shown(1),'eski',fault)
    assert.equal(stored.size,1,fault)
  }
  state.refuse=true
  assert.equal(await catalog.save(key(1),{author:'B'},null),'full')
  assert.equal(await shown(1),'eski')
})
test('pruning deletes nothing while storage cannot be read',async()=>{
  const {catalog,stored,items,state}=world([1,2])
  for(const n of [1,2])await catalog.save(key(n),{author:'A'+n},blob())
  const record=items.get(CATALOG_KEY)
  state.unreadable=true
  await catalog.prune([])
  await catalog.prune([key(1),key(2)])
  assert.equal(stored.size,2)
  state.unreadable=false
  assert.equal(items.get(CATALOG_KEY),record)
  await catalog.prune([key(1),key(2)])
  assert.equal(stored.size,2)
})
test('a read error during the delete transaction keeps every cover',async()=>{
  const {items}=world([])
  let reads=0
  const stored=[key(7),key(8)],deleted:string[]=[]
  const catalog=createCatalog(()=>({
    getItem:(name:string)=>{if(++reads>2)throw Error('kapalı');return items.get(name)??null},
    setItem:()=>{},removeItem:()=>{},
  }),{
    async get(){return undefined},async put(){},async delete(){},
    async prune(drop){deleted.push(...stored.filter(drop))},
  })
  await catalog.prune([])
  assert.deepEqual(deleted,[])
})
test('a save that cannot read storage changes nothing',async()=>{
  const {catalog,stored,items,state,shown}=world([1,2])
  for(const n of [1,2])await catalog.save(key(n),{author:'A'+n},blob('eski'+n))
  const record=items.get(CATALOG_KEY)
  state.unreadable=true
  assert.equal(await catalog.save(key(1),{author:'B'},blob('yeni')),'failed')
  assert.equal(await catalog.save(key(1),{author:'B'}),'failed')
  state.unreadable=false
  state.afterPut=async()=>{state.unreadable=true}
  assert.equal(await catalog.save(key(1),{author:'B'},blob('yeni')),'failed')
  state.unreadable=false
  assert.equal(items.get(CATALOG_KEY),record)
  assert.equal(await shown(1),'eski1')
  assert.equal(stored.size,2)
})
test('overlapping saves of one book apply in the order they were made',async()=>{
  const {catalog,stored,state,shown}=world([1])
  let release=()=>{}
  state.beforePut=()=>new Promise<void>(done=>{release=done;state.beforePut=async()=>{}})
  const slow=catalog.save(key(1),{author:'ilk'},blob('ilk'))
  const fast=catalog.save(key(1),{author:'son'})
  await new Promise(done=>setImmediate(done))
  release()
  assert.deepEqual(await Promise.all([slow,fast]),['ok','ok'])
  assert.equal(catalog.read().get(key(1))!.author,'son')
  assert.equal(await shown(1),'ilk')
  const both=[catalog.save(key(1),{},blob('a')),catalog.save(key(1),{},blob('b'))]
  assert.deepEqual(await Promise.all(both),['ok','ok'])
  assert.equal(await shown(1),'b')
  assert.equal(stored.size,1)
})
test('orphans are still removed after a failed delete, a removal or an unreadable record',async()=>{
  const {catalog,stored,items,state,shelve,owners,shown}=world([1,2])
  for(const n of [1,2])await catalog.save(key(n),{},blob('eski'+n))
  state.stuck=true
  assert.equal(await catalog.save(key(1),{},blob('yeni')),'ok')
  assert.equal(stored.size,3)
  state.stuck=false
  await catalog.prune([key(1),key(2)])
  assert.equal(stored.size,2)
  assert.equal(await shown(1),'yeni')
  // Bozuk kayıt hangi kapağın kullanıldığını söyleyemez; yalnızca raftan çıkanlar silinir.
  items.set(CATALOG_KEY,'{')
  shelve([2])
  await catalog.prune([key(2)])
  assert.deepEqual(owners(),[key(2)])
})
test('a book removed while its cover is replaced leaves nothing behind',async()=>{
  const {catalog,stored,state,shelve}=world([1])
  await catalog.save(key(1),{author:'A'},blob('eski'))
  state.afterPut=async()=>{shelve([]);await catalog.prune([])}
  assert.equal(await catalog.save(key(1),{author:'A'},blob('yeni')),'gone')
  assert.equal(stored.size,0)
  assert.equal(catalog.read().size,0)
})
