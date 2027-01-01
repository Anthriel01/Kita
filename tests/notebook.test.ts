// Not merkezinin derleme ve süzme mantığı. Yalnızca sentetik veri; tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {collect,select} from '../app/notebook-store.ts'
import {quoteKey,writeQuotes,type Quote} from '../app/quote-store.ts'
import type {Shelf} from '../app/shelf-store.ts'

const saved=new Map<string,string>()
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  get length(){return saved.size},
  key:(i:number)=>[...saved.keys()][i]??null,
  getItem:(k:string)=>saved.get(k)??null,
  setItem:(k:string,v:string)=>{saved.set(k,v)},
  removeItem:(k:string)=>{saved.delete(k)}
}})

const key=(n:number)=>'reader-v1-'+n.toString(16).repeat(64).slice(0,64)
const quote=(n:number,page:number,start:number,text:string,color:Quote['color'],note?:string):Quote=>
  ({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),page,start,end:start+text.length,text,color,created:n,...note&&{note}})
const book=(n:number,name:string,opened:number)=>({key:key(n),name,size:1,type:'',count:9,opened})

function fill(){
  saved.clear()
  saved.set(key(1),JSON.stringify({index:4,scroll:0,marks:[0,2],notes:{2:{note:'İzmir notu',tag:'Ilgaz',
    track:{title:'Sentetik Parça',artist:'Kimse'},context:{book:'Deneme',chapter:'Bölüm Üç',mood:'Yol'}}}}))
  writeQuotes(key(1),[quote(1,2,40,'ırmak kıyısı','yellow'),quote(2,2,5,'düz alıntı','none','kenar notu'),quote(3,0,0,'ilk satır','blue')])
  // Konumu unutulmuş, yalnız alıntısı kalan ve rafta olmayan belge.
  writeQuotes(key(2),[quote(4,0,0,'rafsız alıntı','none')])
  // Notu ve alıntısı olmayan kayıt merkeze girmez.
  saved.set(key(3),'{"index":1,"scroll":0,"marks":[1]}')
  saved.set('reader-tone','night')
  saved.set(quoteKey(key(4)),'{bozuk')
}
const shelf:Shelf={books:[book(1,'kitap.epub',5),book(3,'boş.txt',9)],lists:[]}

test('notes, quotes and highlights of every document are collected without overwriting each other',()=>{
  fill()
  const docs=collect(shelf)
  assert.deepEqual(docs.map(d=>d.label),['kitap.epub','İsimsiz belge · 222222'])
  assert.deepEqual(docs[0].entries.map(e=>[e.page,e.kind,e.quote?.text??e.note?.note]),[
    [0,'highlight','ilk satır'],[2,'note','İzmir notu'],[2,'quote','düz alıntı'],[2,'highlight','ırmak kıyısı']])
  assert.equal(saved.get(key(3)),'{"index":1,"scroll":0,"marks":[1]}','toplama kayıtları değiştirmemeli')
})
test('search follows Turkish casing across text, tag, track, context and document name',()=>{
  fill()
  const docs=collect(shelf)
  const count=(filter:Parameters<typeof select>[1])=>select(docs,filter).reduce((sum,d)=>sum+d.entries.length,0)
  for(const term of ['IRMAK','İZMİR','ılgaz','sentetik parça','bölüm üç','KENAR'])assert.equal(count({term}),1,term)
  assert.equal(count({term:'kitap.epub'}),4)
  assert.equal(count({term:'irmak'}),0,'noktalı ve noktasız i ayrı kalır')
  assert.equal(count({kind:'note'}),1)
  assert.equal(count({kind:'quote'}),2)
  assert.equal(count({kind:'highlight'}),2)
  assert.equal(count({doc:key(2)}),1)
  assert.equal(count({doc:key(2),kind:'highlight'}),0)
  assert.deepEqual(select(docs,{term:'yok'}),[])
})
test('documents with the same name stay distinguishable and removed names are not remembered',()=>{
  fill()
  writeQuotes(key(5),[quote(5,0,0,'x','none')])
  assert.deepEqual(collect({books:[book(1,'aynı.txt',2),book(5,'aynı.txt',1)],lists:[]}).map(d=>d.label),
    ['aynı.txt · 111111','aynı.txt · 555555','İsimsiz belge · 222222'])
  const docs=collect({books:[],lists:[]})
  assert.deepEqual(docs.map(d=>d.label),['İsimsiz belge · 111111','İsimsiz belge · 222222','İsimsiz belge · 555555'])
  assert(!JSON.stringify([...saved]).includes('aynı.txt'))
})
