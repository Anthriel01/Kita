// Yedek toplama, doğrulama ve birleştirme. Yalnızca sentetik veri; tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BackupError,MAX_BYTES,applyImport,collectBackup,countBackup,parseBackup,planImport,serializeBackup,
  type Backup,type Store
} from '../app/backup-store.ts'

const hex=(n:number)=>n.toString(16).padStart(64,'0')
const key=(n:number)=>'reader-v1-'+hex(n),quotes=(n:number)=>'quotes-v1-'+hex(n)
const id=(n:number)=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0')
const quote=(n:number,more:object={})=>({id:id(n),page:0,start:n,end:n+5,text:'metin',color:'yellow',created:n,...more})
const progress=(more:object={})=>JSON.stringify({index:2,scroll:.5,marks:[2,4],notes:{4:{note:'sentetik not',tag:'kişi'}},...more})
const shelf=(...books:number[])=>JSON.stringify({books:books.map(n=>({key:key(n),name:'belge-'+n+'.txt',size:10,type:'text/plain',count:3,opened:n})),lists:[]})

/** `capacity`: anahtar ve değer karakterlerinin toplam sınırı. */
function memory(data:Record<string,string>={},capacity=Infinity){
  const map=new Map(Object.entries(data)),reads:string[]=[]
  const used=()=>[...map].reduce((n,[k,v])=>n+k.length+v.length,0)
  const store:Store&{map:typeof map,reads:string[],capacity:number}={
    map,reads,capacity,
    get length(){return map.size},
    key:i=>[...map.keys()][i]??null,
    getItem:k=>{reads.push(k);return map.get(k)??null},
    setItem(k,v){
      if(used()-(map.has(k)?k.length+map.get(k)!.length:0)+k.length+v.length>this.capacity)throw Error('QuotaExceededError')
      map.set(k,v)
    },
    removeItem:k=>{map.delete(k)}
  }
  return store
}
const source=()=>memory({
  [key(1)]:progress(),
  [quotes(1)]:JSON.stringify([quote(1,{note:'alıntı notu'}),quote(2,{color:'none'})]),
  [quotes(2)]:JSON.stringify([quote(3)]),
  'shelf-v1':shelf(1,2,3),
})
const bytes=(value:unknown)=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value))
const take=(store:Store,names=false)=>collectBackup(store,{names,now:1000}).backup
const restore=(store:Store,backup:Backup)=>{const plan=planImport(store,backup);applyImport(store,plan);return plan}
const envelope=(...documents:unknown[])=>({format:'kita-yedek',version:1,created:1,documents})
const doc=(more:object={})=>({key:key(1),marks:[],notes:{},quotes:[],...more})
const dump=(store:{map:Map<string,string>})=>Object.fromEntries(store.map)

test('only exact reader and quote keys are read; no names unless chosen',()=>{
  const store=source()
  const other={'reader-tone':'day','spotify-token':'gizli','client-id':'gizli','reader-v1-':'{}',
    ['reader-v1-'+'G'.repeat(64)]:'{}',[key(9)+'0']:'{}','quotes-v1-x':'[]','page-1':'12'}
  for(const [k,v] of Object.entries(other))store.map.set(k,v)
  const backup=take(store)
  assert.deepEqual(backup.documents.map(d=>d.key),[key(1),key(2)])
  assert(store.reads.every(k=>/^(reader|quotes)-v1-[0-9a-f]{64}$/.test(k)),'yalnızca izinli anahtarlar okunur')
  const text=serializeBackup(backup)
  assert(!text.includes('gizli')&&!text.includes('belge-'))
  assert.deepEqual(countBackup(backup),{documents:2,positions:1,marks:2,notes:1,quotes:3,names:0})
})

test('names are included only for documents with data that are still on the shelf',()=>{
  const store=source()
  store.map.set('shelf-v1',JSON.stringify({books:[{key:key(1),name:'C:\\gizli\\klasör\\roman.txt'},{key:key(3),name:'verisiz.txt'}],lists:[]}))
  const backup=take(store,true)
  assert.deepEqual(backup.documents.map(d=>d.name),['roman.txt',undefined])
  assert(!serializeBackup(backup).includes('gizli'))
})

test('unreadable records and invalid quotes are counted and left out',()=>{
  const store=memory({[key(1)]:'{',[quotes(2)]:'{}',[quotes(3)]:JSON.stringify([quote(1),quote(1),quote(2,{end:99}),null]),[key(4)]:'{"marks":[]}'})
  const {backup,skipped}=collectBackup(store,{names:false,now:1})
  assert.equal(skipped,5)
  assert.deepEqual(backup.documents.map(d=>[d.key,d.quotes.length]),[[key(3),1]])
})

test('own export imports into an empty store and repeating it changes nothing',()=>{
  const backup=parseBackup(bytes(serializeBackup(take(source(),true))))
  const target=memory()
  const plan=restore(target,backup)
  assert.deepEqual([plan.summary.documents,plan.summary.positions,plan.summary.marks,plan.summary.notes,plan.summary.quotes,plan.summary.names],[2,1,2,1,3,2])
  assert.deepEqual(take(target,true),backup)
  const before=dump(target)
  const again=restore(target,backup)
  assert.deepEqual(again.changes,[])
  assert.deepEqual(again.summary.kept,{positions:0,notes:0,quotes:0})
  assert.deepEqual(dump(target),before)
})

test('export stays importable with multi-byte text and stored values at their limits',()=>{
  const long='ş'.repeat(498)+'😀😀'
  const store=memory({
    [key(1)]:JSON.stringify({marks:[0],notes:{0:{note:long,tag:'  '+'e'.repeat(39)+' fazla',track:{title:'t'.repeat(300)},context:{book:'k'}}}}),
    [quotes(1)]:JSON.stringify([quote(1,{end:2001,text:'x'.repeat(2000),note:long})]),
  })
  const backup=take(store)
  const parsed=parseBackup(bytes(serializeBackup(backup)))
  assert.equal(parsed.documents[0].notes[0].track!.title.length,200)
  assert.equal(parsed.documents[0].quotes[0].text.length,2000)
})

test('merging keeps existing data, reports conflicts and adds only what is missing',()=>{
  const mine=progress({index:7,extra:'kalır',marks:[9],notes:{4:{note:'bu cihazdaki not'}}})
  const target=memory({[key(1)]:mine,[quotes(1)]:JSON.stringify([quote(1,{note:'başka'}),{garbage:true}])})
  const plan=restore(target,take(source()))
  assert.deepEqual(plan.summary.kept,{positions:1,notes:1,quotes:1})
  const record=JSON.parse(target.map.get(key(1))!)
  assert.equal(record.index,7)
  assert.equal(record.extra,'kalır')
  assert.deepEqual(record.marks,[2,4,9])
  assert.deepEqual(record.notes,{4:{note:'bu cihazdaki not'}})
  const list=JSON.parse(target.map.get(quotes(1))!)
  assert.deepEqual(list.map((q:any)=>q.id??'bozuk'),[id(1),'bozuk',id(2)])
  assert.equal(list[0].note,'başka')
})

test('a record without a position takes the one in the backup',()=>{
  const target=memory({[key(1)]:'{"marks":[1]}'})
  restore(target,take(source()))
  assert.deepEqual(JSON.parse(target.map.get(key(1))!).marks,[1,2,4])
  assert.equal(JSON.parse(target.map.get(key(1))!).index,2)
})

test('the same highlight under another id is not copied',()=>{
  const target=memory({[quotes(2)]:JSON.stringify([quote(3,{id:id(40)})])})
  const plan=planImport(target,take(source()))
  assert(!plan.changes.some(c=>c.key===quotes(2)))
  assert.equal(plan.summary.kept.quotes,0)
  target.map.set(quotes(2),JSON.stringify([quote(3,{id:id(40),color:'blue'})]))
  assert.equal(planImport(target,take(source())).summary.kept.quotes,1)
})

test('two identical spans with different ids survive a restore',()=>{
  const store=memory({[quotes(1)]:JSON.stringify([quote(1),quote(1,{id:id(2)})])})
  const target=memory()
  restore(target,take(store))
  assert.equal(JSON.parse(target.map.get(quotes(1))!).length,2)
})

test('unreadable existing records are never overwritten',()=>{
  const target=memory({[key(1)]:'{bozuk',[quotes(1)]:'7','shelf-v1':'{bozuk'})
  const plan=restore(target,take(source(),true))
  assert.equal(plan.summary.unreadable,1)
  assert.equal(plan.summary.over.names,2)
  assert.equal(target.map.get(key(1)),'{bozuk')
  assert.equal(target.map.get(quotes(1)),'7')
  assert.equal(target.map.get('shelf-v1'),'{bozuk')
})

test('the quote limit per document is respected',()=>{
  const full=Array.from({length:999},(_,i)=>quote(i+100))
  const target=memory({[quotes(1)]:JSON.stringify(full)})
  const plan=restore(target,take(source()))
  assert.equal(plan.summary.over.quotes,1)
  assert.equal(JSON.parse(target.map.get(quotes(1))!).length,1000)
})

test('names are added to the shelf without touching existing entries or lists',()=>{
  const mine=JSON.stringify({books:[{key:key(1),name:'benim adım.txt',favorite:true}],lists:[{id:'a',name:'L',keys:[key(1)]}]})
  const target=memory({'shelf-v1':mine})
  restore(target,take(source(),true))
  const saved=JSON.parse(target.map.get('shelf-v1')!)
  assert.deepEqual(saved.books.map((b:any)=>b.name),['benim adım.txt','belge-2.txt'])
  assert.deepEqual(saved.lists,JSON.parse(mine).lists)
})

test('a quota error rolls every change back',()=>{
  const backup=take(source(),true)
  const start={[key(1)]:'{"marks":[1]}','shelf-v1':'{"books":[],"lists":[]}'}
  const whole=memory(start)
  restore(whole,backup)
  const total=[...whole.map].reduce((n,[k,v])=>n+k.length+v.length,0)
  const initial=Object.entries(start).reduce((n,[k,v])=>n+k.length+v.length,0)
  for(const capacity of [initial,initial+200,total-1]){
    const target=memory(start,capacity)
    const plan=planImport(target,backup)
    assert.throws(()=>applyImport(target,plan),(e:Error)=>e instanceof BackupError&&/Hiçbir şey değiştirilmedi/.test(e.message))
    assert.deepEqual(dump(target),start)
  }
})

test('records changed after the preview stop the import before any write',()=>{
  const target=memory({[quotes(2)]:'[]'})
  const plan=planImport(target,take(source()))
  target.map.set(quotes(2),JSON.stringify([quote(50)]))
  const before=dump(target)
  assert.throws(()=>applyImport(target,plan),BackupError)
  assert.deepEqual(dump(target),before)
})

test('planning and parsing never write',()=>{
  const target=memory({[key(1)]:progress({index:9})})
  target.setItem=()=>assert.fail('yazma')
  target.removeItem=()=>assert.fail('silme')
  planImport(target,parseBackup(bytes(serializeBackup(take(source(),true)))))
})

test('empty, oversized, foreign and newer files are refused',()=>{
  const refused=(value:Uint8Array,text:RegExp)=>
    assert.throws(()=>parseBackup(value),(e:Error)=>e instanceof BackupError&&text.test(e.message))
  refused(new Uint8Array(),/boş/)
  refused(new Uint8Array(MAX_BYTES+1),/20 MB/)
  refused(new Uint8Array([0xff,0xfe,0x7b]),/okunabilir/)
  refused(bytes('{"format":'),/okunabilir/)
  for(const value of ['[]','null','7','{"a":1}'])refused(bytes(value),/yedeği değil/)
  refused(bytes({...envelope(),version:2}),/sürüm/)
  assert.deepEqual(parseBackup(bytes('﻿'+JSON.stringify(envelope()))).documents,[])
})

test('any invalid field rejects the whole file',()=>{
  const long=(n:number)=>'a'.repeat(n)
  const cases:unknown[]=[
    {...envelope(),extra:1},{...envelope(),created:-1},{...envelope(),documents:{}},
    envelope(null),envelope(doc({key:'spotify-token'})),envelope(doc({key:key(1).toUpperCase()})),
    envelope(doc(),doc()),envelope(doc({path:'/x'})),envelope(doc({marks:[-1]})),envelope(doc({marks:[1.5]})),
    envelope(doc({marks:[1e9]})),envelope(doc({marks:'1'})),envelope(doc({notes:[]})),
    envelope(doc({notes:{'01':{note:'x'}}})),envelope(doc({notes:{'-1':{note:'x'}}})),
    envelope(doc({notes:{1:{}}})),envelope(doc({notes:{1:{note:long(501)}}})),
    envelope(doc({notes:{1:{note:'x',tag:long(41)}}})),envelope(doc({notes:{1:{note:'x',html:'y'}}})),
    envelope(doc({notes:{1:{track:{title:1,artist:''}}}})),envelope(doc({notes:{1:{note:'x',context:{book:'k'}}}})),
    envelope(doc({position:{index:0}})),envelope(doc({position:{index:0,scroll:2}})),
    envelope(doc({position:{index:'0',scroll:0}})),envelope(doc({position:{index:0,scroll:0,zoom:1}})),
    envelope(doc({name:''})),envelope(doc({name:'../x.txt'})),envelope(doc({name:'C:\\x.txt'})),
    envelope(doc({name:long(256)})),envelope(doc({name:7})),
    envelope(doc({quotes:[quote(1),quote(1)]})),envelope(doc({quotes:[quote(1,{id:'x'})]})),
    envelope(doc({quotes:[quote(1,{color:'red'})]})),envelope(doc({quotes:[quote(1,{end:1})]})),
    envelope(doc({quotes:[quote(1,{note:long(501)})]})),envelope(doc({quotes:[quote(1,{note:5})]})),
    envelope(doc({quotes:[quote(1,{html:'x'})]})),envelope(doc({quotes:[quote(1,{page:1e9})]})),
    envelope(doc({quotes:Array.from({length:1001},(_,i)=>quote(i))})),
    JSON.stringify(envelope(doc())).replace('"notes":{}','"notes":{"__proto__":{"note":"x"}}'),
    JSON.stringify(envelope(doc())).replace('"marks":[]','"marks":[],"__proto__":{}'),
  ]
  cases.forEach((value,i)=>assert.throws(()=>parseBackup(bytes(value)),BackupError,'durum '+i))
})
