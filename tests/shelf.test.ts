// Kitaplığın kayıt ve çevrimdışı kopya mantığı. Yalnızca sentetik veri; tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  LIMITS,clearShelf,contentKey,createList,deleteList,isKey,makeCopy,parseShelf,position,
  remember,removeBook,restoreCopy,setMember,type Shelf
} from '../app/shelf-store.ts'

const key=(n:number)=>'reader-v1-'+n.toString(16).padStart(64,'0')
const meta=(n:number,name='sentetik-'+n+'.txt')=>({key:key(n),name,size:10,type:'text/plain',count:3})
const empty=():Shelf=>({books:[],lists:[]})

test('only full reader storage keys are accepted',()=>{
  assert(isKey(key(1)))
  for(const bad of ['reader-tone','reader-v1-','reader-v1-'+'g'.repeat(64),key(1)+'0',7,null])assert(!isKey(bad))
})
test('unreadable or hostile shelf data becomes a clean shelf',()=>{
  for(const raw of [null,'','{','null','7','[]','{"books":{},"lists":7}'])assert.deepEqual(parseShelf(raw),empty())
  const shelf=parseShelf(JSON.stringify({
    books:[
      {...meta(1),opened:5,favorite:true,offline:'yes',extra:1},
      {...meta(1),name:'yinelenen.txt',opened:9},
      {...meta(2),name:''},{...meta(3),key:'reader-tone'},null,
      {key:key(4),name:'eksik.txt'},
    ],
    lists:[{id:'a',name:'  Yaz  ',keys:[key(1),key(1),key(2),'x']},{id:'a',name:'aynı kimlik',keys:[]},{id:'b',name:' '},7]
  }))
  assert.deepEqual(shelf.books,[
    {...meta(1),opened:5,favorite:true},
    {key:key(4),name:'eksik.txt',size:0,type:'',count:0,opened:0},
  ])
  assert.deepEqual(shelf.lists,[{id:'a',name:'Yaz',keys:[key(1)]}])
})
test('reopening updates the entry and keeps favorite, offline and lists',()=>{
  const shelf=empty()
  remember(shelf,meta(1),100)
  remember(shelf,meta(2),200)
  shelf.books.find(b=>b.key===key(1))!.favorite=true
  shelf.books.find(b=>b.key===key(1))!.offline=true
  const list=createList(shelf,'Okunacaklar','l1')!
  setMember(shelf,list.id,key(1),true)
  remember(shelf,{...meta(1,'yeni ad.txt'),count:5},300)
  assert.deepEqual(shelf.books.map(b=>b.key),[key(1),key(2)])
  assert.deepEqual(shelf.books[0],{...meta(1,'yeni ad.txt'),count:5,opened:300,favorite:true,offline:true})
  assert.deepEqual(list.keys,[key(1)])
  remember(shelf,{...meta(1),key:'reader-tone'},400)
  assert.equal(shelf.books.length,2)
})
test('the history limit never drops favorites, offline copies or listed documents',()=>{
  const shelf=empty()
  remember(shelf,meta(1),1)
  remember(shelf,meta(2),2)
  remember(shelf,meta(3),3)
  shelf.books.find(b=>b.key===key(1))!.favorite=true
  shelf.books.find(b=>b.key===key(2))!.offline=true
  setMember(shelf,createList(shelf,'Liste','l')!.id,key(3),true)
  for(let n=10;n<10+LIMITS.books+5;n++)remember(shelf,meta(n),n)
  assert.equal(shelf.books.length,LIMITS.books+3)
  for(const n of [1,2,3])assert(shelf.books.some(b=>b.key===key(n)))
  assert(!shelf.books.some(b=>b.key===key(10)))
})
test('collections are bounded, unique by Turkish name and editable',()=>{
  const shelf=empty()
  remember(shelf,meta(1),1)
  assert.equal(createList(shelf,'   ','x'),undefined)
  const list=createList(shelf,'  İz   Sürenler ','a')!
  assert.equal(list.name,'İz Sürenler')
  assert.equal(createList(shelf,'iz sürenler','b'),list)
  assert.equal(createList(shelf,'u'.repeat(200),'c')!.name.length,LIMITS.name)
  setMember(shelf,'a',key(1),true);setMember(shelf,'a',key(1),true);setMember(shelf,'a',key(9),true)
  assert.deepEqual(list.keys,[key(1)])
  setMember(shelf,'a',key(1),false)
  assert.deepEqual(list.keys,[])
  deleteList(shelf,'a')
  assert.deepEqual(shelf.lists.map(l=>l.id),['c'])
  assert.equal(shelf.books.length,1)
  for(let n=0;n<LIMITS.lists+3;n++)createList(shelf,'liste '+n,'n'+n)
  assert.equal(shelf.lists.length,LIMITS.lists)
})
test('removing and clearing touch only shelf data',()=>{
  const shelf=empty()
  remember(shelf,meta(1),1);remember(shelf,meta(2),2)
  setMember(shelf,createList(shelf,'Liste','l')!.id,key(1),true)
  removeBook(shelf,key(1))
  assert.deepEqual(shelf.books.map(b=>b.key),[key(2)])
  assert.deepEqual(shelf.lists[0].keys,[])
  setMember(shelf,'l',key(2),true)
  clearShelf(shelf,false)
  assert.deepEqual(shelf,{books:[],lists:[{id:'l',name:'Liste',keys:[]}]})
  clearShelf(shelf,true)
  assert.deepEqual(shelf,empty())
})
test('position summary shows where you are without note text or track names',()=>{
  assert.equal(position(null,5),'Konum kaydı yok')
  assert.equal(position('{',5),'Konum kaydı yok')
  assert.equal(position('{"index":0,"scroll":0,"marks":[]}',5),'Sayfa 1 / 5')
  assert.equal(position('{"index":2,"scroll":0.4,"marks":[1,2],"notes":{"2":{"note":"gizli not","tag":"gizli"}}}',5),
    'Sayfa 3 / 5 · sayfanın %40’ı · 2 ayraç · 1 not')
  assert.equal(position('{"index":0,"scroll":1,"marks":[]}',1),'Tek sayfa · sayfanın %100’ü')
  // Forgotten position with kept bookmarks, and a record that no longer fits the document.
  assert.equal(position('{"marks":[3]}',5),'Konum kaydı yok · 1 ayraç')
  assert.equal(position('{"index":9,"scroll":0,"marks":[]}',5),'Konum kaydı yok')
})
test('content key follows the reader sample: size, first and last 64 KiB',async()=>{
  const file=new File(['abc'],'a.txt')
  const bytes=new TextEncoder().encode('3abcabc')
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex')
  assert.equal(await contentKey(file),'reader-v1-'+hash)
  // Guards against the reader changing its fingerprint without the shelf.
  const reader=readFileSync(new URL('../app/reader.ts',import.meta.url),'utf8')
  assert(reader.includes('[String(file.size),file.slice(0,65536),file.slice(-65536)]'))
})
test('offline copy round-trips and keeps name and bytes',async()=>{
  const file=new File(['sentetik içerik'],'Örnek Belge.md',{type:'text/markdown'})
  const copy=await makeCopy(file,await contentKey(file))
  const restored=(await restoreCopy(copy,copy.key))!
  assert.equal(restored.name,'Örnek Belge.md')
  assert.equal(restored.type,'text/markdown')
  assert.equal(await restored.text(),'sentetik içerik')
})
test('damaged, mismatched or oversized copies are rejected',async()=>{
  const file=new File(['x'.repeat(200000)],'uzun.txt')
  const id=await contentKey(file)
  const copy=await makeCopy(file,id)
  await assert.rejects(makeCopy(file,key(1)))
  // Same size, head and tail: only the full hash notices the damaged middle.
  const damaged=new Blob(['x'.repeat(100000),'y','x'.repeat(99999)])
  for(const bad of [undefined,null,{},{...copy,blob:'metin'},{...copy,blob:new Blob(['kısa'])},
    {...copy,blob:damaged},{...copy,hash:'0'.repeat(64)},{...copy,name:''}])
    assert.equal(await restoreCopy(bad,id),undefined)
  assert.equal(await restoreCopy(copy,key(2)),undefined)
  const big={size:LIMITS.file+1,name:'dev.bin',type:'',slice:()=>new Blob()} as unknown as File
  await assert.rejects(makeCopy(big,id))
})
