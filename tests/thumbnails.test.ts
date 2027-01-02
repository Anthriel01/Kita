// Sayfa küçük resimleri: spoiler sınırı, sayfa grupları, klavye hedefi ve sıralı çizim.
import test from 'node:test'
import assert from 'node:assert/strict'
import {THUMB_GROUP,createDrawQueue,thumbGroup,thumbLimit,thumbMove} from '../app/reader-thumbnails.ts'

const tick=()=>new Promise<void>(ok=>setImmediate(ok))
function deferred<T>(){
  let resolve!:(value:T)=>void,reject!:(error:unknown)=>void
  const promise=new Promise<T>((ok,fail)=>{resolve=ok;reject=fail})
  return {promise,resolve,reject}
}
/** Her çizim isteği elle bitirilir; başlayan ve teslim edilen sayfalar kaydedilir. */
function bench(){
  const started:number[]=[],delivered:[number,string|undefined][]=[],dropped:string[]=[]
  const jobs=new Map<number,ReturnType<typeof deferred<string>>>()
  return {started,delivered,dropped,jobs,
    draw(index:number){started.push(index);const job=deferred<string>();jobs.set(index,job);return job.promise},
    deliver(index:number,value:string|undefined){delivered.push([index,value])},
    drop(value:string){dropped.push(value)}}
}

test('varsayılan sınır okunan sayfada biter; tüm sayfalar ayrıca seçilir',()=>{
  assert.equal(thumbLimit(300,0,false),1)
  assert.equal(thumbLimit(300,41,false),42)
  assert.equal(thumbLimit(300,41,true),300)
  assert.equal(thumbLimit(300,299,false),300)
  assert.equal(thumbLimit(300,900,false),300)
})

test('konum bilinmiyorsa varsayılan görünüm hiçbir sayfa açmaz',()=>{
  for(const current of [NaN,-1,1.5,Infinity])assert.equal(thumbLimit(10,current,false),0)
  assert.equal(thumbLimit(0,0,true),0)
  assert.equal(thumbLimit(NaN,0,true),0)
})

test('grup istenen sayfayı içerir ve sınırı aşmaz',()=>{
  assert.equal(THUMB_GROUP,6)
  assert.deepEqual(thumbGroup(8,7),{start:6,end:8,pages:[6,7],previous:0,next:undefined})
  assert.deepEqual(thumbGroup(20,7),{start:6,end:12,pages:[6,7,8,9,10,11],previous:0,next:12})
  assert.deepEqual(thumbGroup(6,0),{start:0,end:6,pages:[0,1,2,3,4,5],previous:undefined,next:undefined})
})

test('sınır dışındaki istek son güvenli gruba çekilir',()=>{
  assert.deepEqual(thumbGroup(8,500).pages,[6,7])
  assert.deepEqual(thumbGroup(8,-3).pages,[0,1,2,3,4,5])
  assert.deepEqual(thumbGroup(0,0),{start:0,end:0,pages:[],previous:undefined,next:undefined})
})

test('ok tuşları sınır içinde kalır',()=>{
  assert.equal(thumbMove('ArrowRight',5,20,2),6)
  assert.equal(thumbMove('ArrowLeft',6,20,2),5)
  assert.equal(thumbMove('ArrowDown',1,20,3),4)
  assert.equal(thumbMove('ArrowUp',4,20,3),1)
  assert.equal(thumbMove('Home',8,20,3),6)
  assert.equal(thumbMove('End',8,20,3),11)
  assert.equal(thumbMove('PageDown',2,20,3),8)
  assert.equal(thumbMove('PageUp',8,20,3),2)
  assert.equal(thumbMove('ArrowRight',7,8,2),7)
  assert.equal(thumbMove('ArrowDown',6,8,3),7)
  assert.equal(thumbMove('End',7,8,2),7)
  assert.equal(thumbMove('ArrowLeft',0,8,2),0)
  assert.equal(thumbMove('a',0,8,2),undefined)
})

test('sayfalar sırayla, aynı anda yalnızca biri çizilir',async()=>{
  const b=bench(),queue=createDrawQueue(b.drop),owner={}
  const done=queue.run(owner,[0,1,2],b.draw,b.deliver)
  await tick()
  assert.deepEqual(b.started,[0])
  b.jobs.get(0)!.resolve('a');await tick()
  assert.deepEqual(b.started,[0,1])
  b.jobs.get(1)!.reject(Error('bozuk'));await tick()
  b.jobs.get(2)!.resolve('c');await done
  assert.deepEqual(b.delivered,[[0,'a'],[1,undefined],[2,'c']])
  assert.deepEqual(b.dropped,[])
})

test('grup değişince geciken sonuç bırakılır ve yeni çizim onu bekler',async()=>{
  const b=bench(),queue=createDrawQueue(b.drop),owner={}
  void queue.run(owner,[0,1],b.draw,b.deliver)
  await tick()
  const done=queue.run(owner,[6],b.draw,b.deliver)
  await tick()
  assert.deepEqual(b.started,[0])
  b.jobs.get(0)!.resolve('eski');await tick()
  assert.deepEqual(b.dropped,['eski'])
  assert.deepEqual(b.started,[0,6])
  b.jobs.get(6)!.resolve('yeni');await done
  assert.deepEqual(b.delivered,[[6,'yeni']])
})

test('durdurunca sonuç teslim edilmez, sıradaki sayfa başlamaz',async()=>{
  const b=bench(),queue=createDrawQueue(b.drop)
  const done=queue.run({},[0,1],b.draw,b.deliver)
  await tick()
  queue.stop()
  b.jobs.get(0)!.resolve('geç');await done
  assert.deepEqual(b.delivered,[])
  assert.deepEqual(b.dropped,['geç'])
  assert.deepEqual(b.started,[0])
})

test('takılı kalan eski belge yeni belgenin çizimini bekletmez',async()=>{
  const b=bench(),queue=createDrawQueue(b.drop)
  void queue.run({},[0],b.draw,b.deliver)
  await tick()
  queue.stop()
  void queue.run({},[3],b.draw,b.deliver)
  await tick()
  assert.deepEqual(b.started,[0,3])
})
