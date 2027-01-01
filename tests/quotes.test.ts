// Alıntı kaydı ve aralık mantığı. Yalnızca sentetik veri; tarayıcı gerektirmez.
import test,{beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {cleanQuote,quoteKey,readQuotes,writeQuotes,type Quote} from '../app/quote-store.ts'
import {anchored,locate,trimSpan} from '../app/reader-quotes.ts'

const data=new Map<string,string>()
let full=false
globalThis.localStorage={
  getItem:(k:string)=>data.get(k)??null,
  setItem:(k:string,v:string)=>{if(full)throw new DOMException('dolu','QuotaExceededError');data.set(k,v)},
  removeItem:(k:string)=>{data.delete(k)}
} as Storage
beforeEach(()=>{data.clear();full=false})

const key='reader-v1-'+'a'.repeat(64),stored='quotes-v1-'+'a'.repeat(64)
const id=(n:number)=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0')
const quote=(n:number,extra:Partial<Quote>={}):Quote=>({id:id(n),page:0,start:0,end:5,text:'deniz',color:'yellow',created:n,...extra})

test('only full reader keys are turned into quote keys',()=>{
  assert.equal(quoteKey(key),stored)
  for(const bad of ['','reader-v1-','reader-tone',key+'a','reader-v1-'+'A'.repeat(64),'quotes-v1-'+'a'.repeat(64)])
    assert.throws(()=>quoteKey(bad))
  assert.deepEqual(readQuotes('reader-tone'),[])
})
test('a record is kept only when its range matches its text',()=>{
  assert.deepEqual(cleanQuote({...quote(1),extra:1}),quote(1))
  for(const bad of [null,7,'x',[],{},
    quote(1,{id:'1'}),quote(1,{page:-1}),quote(1,{page:.5}),quote(1,{start:-1,end:4}),quote(1,{end:6}),
    quote(1,{text:'',end:0}),quote(1,{color:'red' as Quote['color']}),quote(1,{created:NaN}),
    quote(1,{text:'x'.repeat(2001),end:2001})])assert.equal(cleanQuote(bad),undefined,JSON.stringify(bad))
  assert(cleanQuote(quote(1,{text:'x'.repeat(2000),end:2000,color:'none'})))
})
test('notes are trimmed, limited and never end with half a symbol',()=>{
  assert.equal(cleanQuote(quote(1,{note:'  kısa  '}))!.note,'kısa')
  assert(!('note' in cleanQuote(quote(1,{note:'   '}))!))
  assert(!('note' in cleanQuote({...quote(1),note:7})!))
  assert.equal(cleanQuote(quote(1,{note:'x'.repeat(600)}))!.note!.length,500)
  assert.equal(cleanQuote(quote(1,{note:'x'.repeat(499)+'😀'}))!.note,'x'.repeat(499))
})
test('quotes are written, read back and removed when empty',()=>{
  const list=[quote(1,{note:'<b>not</b>'}),quote(2,{page:3,color:'none'})]
  writeQuotes(key,list)
  assert.deepEqual([...data.keys()],[stored])
  assert.deepEqual(readQuotes(key),list)
  writeQuotes(key,[])
  assert.equal(data.size,0)
})
test('unreadable or hostile storage gives only clean unique records',()=>{
  for(const raw of ['{','null','7','{}','"x"']){data.set(stored,raw);assert.deepEqual(readQuotes(key),[])}
  data.set(stored,JSON.stringify([quote(1),null,quote(1,{color:'blue'}),{id:id(9)},quote(2)]))
  assert.deepEqual(readQuotes(key),[quote(1),quote(2)])
  data.set(stored,JSON.stringify(Array.from({length:1005},(_,i)=>quote(i))))
  assert.equal(readQuotes(key).length,1000)
})
test('a failed write throws and leaves the previous records untouched',()=>{
  writeQuotes(key,[quote(1)])
  const before=data.get(stored)
  full=true
  assert.throws(()=>writeQuotes(key,[quote(1),quote(2)]),{name:'QuotaExceededError'})
  full=false
  assert.throws(()=>writeQuotes(key,[quote(1),quote(2,{end:99})]))
  assert.throws(()=>writeQuotes(key,[quote(1),quote(1)]))
  assert.throws(()=>writeQuotes(key,Array.from({length:1001},(_,i)=>quote(i))))
  assert.equal(data.get(stored),before)
})
test('selection edges drop whitespace and never split a symbol pair',()=>{
  assert.deepEqual(trimSpan('  iki söz \n',0,11),{start:2,end:9})
  assert.deepEqual(trimSpan('a   b',1,4),{start:4,end:4})
  assert.deepEqual(trimSpan('a😀b',2,4),{start:1,end:4})
  assert.deepEqual(trimSpan('a😀b',0,2),{start:0,end:3})
  assert.deepEqual(trimSpan('abc',-3,99),{start:0,end:3})
})
test('offsets map onto several text nodes and skip empty ones',()=>{
  // "Gece ", "", "uzun", " sürdü"
  const lengths=[5,0,4,6]
  assert.deepEqual(locate(lengths,{start:0,end:5}),{from:[0,0],to:[0,5]})
  assert.deepEqual(locate(lengths,{start:5,end:9}),{from:[2,0],to:[2,4]})
  assert.deepEqual(locate(lengths,{start:2,end:12}),{from:[0,2],to:[3,3]})
  for(const span of [{start:0,end:0},{start:-1,end:2},{start:3,end:16},{start:15,end:16}])assert.equal(locate(lengths,span),undefined)
})
test('a repeated sentence stays at its own place and changed text is not matched',()=>{
  const text='Gel. Gel. İyi 😀 gün.'
  const second={start:5,end:9,text:'Gel.'}
  assert(anchored(text,second))
  assert.equal(text.indexOf(second.text),0)
  assert(anchored(text,{start:10,end:16,text:'İyi 😀'}))
  assert(!anchored('Yeni. '+text,second))
  assert(!anchored('Gel.',second))
})
