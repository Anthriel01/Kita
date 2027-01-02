// Kelime defteri kaydı. Yalnızca sentetik veri; tarayıcı gerektirmez.
import test,{beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {
  LIMITS,WORDS_KEY,addWord,cleanTerm,filterWords,parseWords,readWords,removeWord,termId,updateWord,wordsReadable,
  type Word
} from '../app/words-store.ts'

const data=new Map<string,string>()
let full=false
globalThis.localStorage={
  getItem:(k:string)=>data.get(k)??null,
  setItem:(k:string,v:string)=>{if(full)throw new DOMException('dolu','QuotaExceededError');data.set(k,v)},
  removeItem:(k:string)=>{data.delete(k)}
} as Storage
beforeEach(()=>{data.clear();full=false})

const key='reader-v1-'+'a'.repeat(64)
const id=(n:number)=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0')
const word=(n:number,extra:Partial<Word>={}):Word=>({id:id(n),word:'söz'+n,created:n,...extra})

test('selected text is tidied, never cut, and must hold a letter or digit',()=>{
  assert.equal(cleanTerm('  “Yaprak”,\n'),'Yaprak')
  assert.equal(cleanTerm('uzun\n  yol…'),'uzun yol')
  assert.equal(cleanTerm('Ankara’nın'),'Ankara’nın')
  assert.equal(cleanTerm('I\u0307z'),'İz')
  assert.equal(cleanTerm('ya\u00ADprak'),'yaprak')
  assert.equal(cleanTerm('x'.repeat(80)),'x'.repeat(80))
  assert.equal(cleanTerm('«'+'x'.repeat(80)+'».'),'x'.repeat(80))
  for(const bad of ['','   ','…!?','x'.repeat(81),7,null])assert.equal(cleanTerm(bad),undefined,String(bad))
})
test('duplicates follow Turkish letter case',()=>{
  assert.equal(termId('İZ'),termId('iz'))
  assert.equal(termId('IŞIK'),termId('ışık'))
  assert.notEqual(termId('IŞIK'),termId('işik'))
  assert.notEqual(termId('kâr'),termId('kar'))
  assert.equal(termId('Ali’nin'),termId("ali'nin"))
})
test('only the word and its place are saved; a duplicate changes nothing',()=>{
  const added=addWord({word:' Işık, ',source:{key,page:4,extra:'metin'} as {key:string,page:number}})
  assert.equal(added.status,'saved')
  const [saved]=readWords()
  assert.deepEqual(Object.keys(saved).sort(),['created','id','source','word'])
  assert.deepEqual([saved.word,saved.source],['Işık',{key,page:4}])
  assert.deepEqual([...data.keys()],[WORDS_KEY])
  const before=data.get(WORDS_KEY)
  const again=addWord({word:'IŞIK',meaning:'başka'})
  assert.equal(again.status,'duplicate')
  assert.equal(again.status==='duplicate'&&again.word.id,saved.id)
  assert.equal(data.get(WORDS_KEY),before)
})
test('invalid input and sources are refused or dropped',()=>{
  assert.equal(addWord({word:'...'}).status,'invalid')
  assert.equal(addWord({word:'x'.repeat(81)}).status,'long')
  assert.equal(data.size,0)
  addWord({word:'bir',source:{key:'reader-tone',page:0}})
  addWord({word:'iki',source:{key,page:-1}})
  assert(readWords().every(w=>!w.source))
})
test('meaning is trimmed, limited and removable; learned toggles',()=>{
  addWord({word:'söz',meaning:'  anlam  '})
  const [{id}]=readWords()
  assert.equal(readWords()[0].meaning,'anlam')
  assert(updateWord(id,{meaning:'x'.repeat(499)+'😀'}))
  assert.equal(readWords()[0].meaning,'x'.repeat(499))
  assert(updateWord(id,{learned:true}))
  assert.equal(readWords()[0].learned,true)
  assert.equal(readWords()[0].meaning,'x'.repeat(499))
  assert(updateWord(id,{learned:false,meaning:'  '}))
  assert.deepEqual(Object.keys(readWords()[0]).sort(),['created','id','word'])
  assert(!updateWord('yok',{learned:true}))
  assert(removeWord(id))
  assert.equal(data.size,0)
})
test('a full notebook refuses new words but still finds duplicates',()=>{
  data.set(WORDS_KEY,JSON.stringify(Array.from({length:LIMITS.words+5},(_,i)=>word(i))))
  assert.equal(readWords().length,LIMITS.words)
  assert.equal(addWord({word:'yeni'}).status,'full')
  assert.equal(addWord({word:'söz1'}).status,'duplicate')
})
test('a failed write reports it and keeps the previous records',()=>{
  addWord({word:'bir'})
  const before=data.get(WORDS_KEY),[{id}]=readWords()
  full=true
  assert.equal(addWord({word:'iki'}).status,'failed')
  assert(!updateWord(id,{learned:true}))
  assert.equal(data.get(WORDS_KEY),before)
})
test('bad entries are skipped and an unreadable record is never overwritten',()=>{
  data.set(WORDS_KEY,JSON.stringify([word(1),null,7,word(1,{word:'aynı kimlik'}),word(2,{word:'SÖZ1'}),
    {id:'1',word:'a',created:1},word(3,{word:'x'.repeat(81)}),word(4,{created:-1}),
    {...word(5),learned:'evet',source:{key,page:.5},extra:1}]))
  assert.deepEqual(readWords(),[word(1),word(5)])
  for(const raw of ['{','{}','null','"x"','']){
    data.set(WORDS_KEY,raw)
    assert.equal(parseWords(raw),undefined)
    assert(!wordsReadable())
    assert.deepEqual(readWords(),[])
    assert.equal(addWord({word:'yeni'}).status,'unreadable')
    assert(!removeWord(id(1)))
    assert.equal(data.get(WORDS_KEY),raw)
  }
})
test('blocked storage does not throw',()=>{
  const real=globalThis.localStorage
  globalThis.localStorage={getItem:()=>{throw new DOMException('kapalı','SecurityError')}} as unknown as Storage
  try{
    assert.deepEqual(readWords(),[])
    assert.equal(addWord({word:'söz'}).status,'unreadable')
  }finally{globalThis.localStorage=real}
})
test('search covers word and meaning with Turkish folding; filters and newest first',()=>{
  const list=[word(1,{word:'Irmak'}),word(2,{word:'iz',meaning:'İŞARET',learned:true}),word(3,{word:'yol'})]
  const names=(filter:Parameters<typeof filterWords>[1])=>filterWords(list,filter).map(w=>w.word)
  assert.deepEqual(names({}),['yol','iz','Irmak'])
  assert.deepEqual(names({term:' ır '}),['Irmak'])
  assert.deepEqual(names({term:'işaret'}),['iz'])
  assert.deepEqual(names({state:'learned'}),['iz'])
  assert.deepEqual(names({state:'review'}),['yol','Irmak'])
  assert.deepEqual(names({term:'iz',state:'review'}),[])
  assert.deepEqual(list.map(w=>w.word),['Irmak','iz','yol'])
})
