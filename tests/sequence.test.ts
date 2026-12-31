import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import type {Library,Place,Track} from '../app/core.ts'
import {Sequence,planFor,pageDuration,type Preferences} from '../app/sequence.ts'
import {session} from '../session.ts'
const asset=(k:string)=>JSON.parse(readFileSync('assets/'+k+'.json','utf8'))
const real:Library={books:asset('books'),music:asset('music'),scenes:asset('scenes')}
const track=(uri:string,extra=false):Track=>({title:uri,artist:'x',uri,extra})
// calm 1-3, battle 4-5, calm 6 (last page of book 1)
const lib:Library={
  books:[],
  music:{calm:{name:'Calm',tracks:[track('c0'),track('c1'),track('cx',true),track('c2')]},battle:{name:'Battle',tracks:[track('b0'),track('bx',true),track('b1')]}},
  scenes:[
    {book:1,start:1,end:3,chapter:'I',mood:'calm',track:1},
    {book:1,start:4,end:5,chapter:'II',mood:'battle',track:0},
    {book:1,start:6,end:6,chapter:'III',mood:'calm',track:0},
    {book:2,start:1,end:9,chapter:'I',mood:'battle',track:2}
  ]
}
function at(page:number,seconds=0,prefs:Preferences={},uri=''){
  const s=new Sequence()
  s.configure(planFor(lib,1,prefs),{book:1,page},seconds,uri)
  return s
}

test('plan starts from the scene track, wraps within the mood and leaves extras out',()=>{
  assert.deepEqual(planFor(lib,1,{}).map(c=>c.uris),[['c1','c2','c0'],['b0','b1'],['c0','c1','c2']])
  assert.deepEqual(planFor(lib,2,{}),[{start:1,end:9,uris:['b1','b0']}])
})
test('real library plans never contain an extra track by default',()=>{
  for(const b of real.books){
    const cues=planFor(real,b.id,{})
    assert.equal(cues[0].start,b.start);assert.equal(cues.at(-1)!.end,b.end)
    const scenes=real.scenes.filter(s=>s.book===b.id)
    cues.forEach((c,i)=>{
      const tracks=real.music[scenes[i].mood].tracks
      assert.equal(new Set(c.uris).size,c.uris.length)
      assert(c.uris.length>1,'scene has nothing to continue with')
      for(const uri of c.uris)assert.equal(tracks.find(t=>t.uri===uri)?.extra,false)
    })
  }
})
test('override affects only its scene, may opt in to one extra, ignores a track of another mood',()=>{
  const cues=planFor(lib,1,{1:'cx',4:'c0'})
  assert.deepEqual(cues[0].uris,['cx','c2','c0','c1'])
  assert.deepEqual(cues[1].uris,['b0','b1'])
  assert.deepEqual(cues[2].uris,['c0','c1','c2'])
})
test('page pace accepts whole seconds between 30 and 600',()=>{
  assert.deepEqual([30,90,600].map(pageDuration),[30,90,600])
  for(const bad of [29,601,45.5,NaN,Infinity,-90,'90',null,undefined])assert.equal(pageDuration(bad),0)
})
test('ended song continues with the same mood and loops, page unchanged',()=>{
  const s=at(2,0,{},'c1'),heard=[s.uri]
  assert.equal(s.step(2000,false),'keep')
  for(let i=0;i<3;i++){assert.equal(s.step(2000,true),'play');heard.push(s.uri)}
  assert.deepEqual(heard,['c1','c2','c0','c1'])
  assert.equal(s.place.page,2)
})
test('without a pace pages never turn',()=>{
  const s=at(2)
  assert.equal(s.step(3_600_000,false),'keep')
  assert.equal(s.place.page,2);assert.equal(s.remaining,0)
})
test('page turns exactly at the pace, keeps the remainder and the song inside a scene',()=>{
  const s=at(1,30,{},'c2')
  assert.equal(s.step(29_999,false),'keep')
  assert.equal(s.place.page,1);assert.equal(s.remaining,1)
  assert.equal(s.step(1001,false),'keep')
  assert.equal(s.place.page,2);assert.equal(s.remaining,29);assert.equal(s.uri,'c2')
  assert.equal(s.step(-5000,false),'keep')
  assert.equal(s.remaining,29)
})
test('scene boundary plays the new scene from its override, even when the song ended too',()=>{
  const s=at(3,30,{4:'bx'},'c2')
  assert.equal(s.step(30_000,true),'play')
  assert.equal(s.place.page,4);assert.equal(s.uri,'bx')
  assert.equal(s.step(60_000,false),'play')
  assert.equal(s.place.page,6);assert.equal(s.uri,'c0')
})
test('last page runs its full time and then finishes without leaving the book',()=>{
  const s=at(5,30)
  assert.equal(s.step(30_000,false),'play')
  assert.equal(s.place.page,6)
  assert.equal(s.step(29_999,false),'keep')
  assert.equal(s.step(1,true),'finish')
  assert.equal(s.place.page,6)
  const manual=at(6)
  assert.equal(manual.step(9_000_000,true),'play')
  assert.equal(manual.uri,'c1')
})
test('reconfiguring keeps elapsed time only for the same page and pace, and copies the place',()=>{
  const s=at(2,60),cues=planFor(lib,1,{}),place={book:1,page:2}
  s.step(20_000,false)
  s.configure(cues,place,60,'c0')
  assert.equal(s.remaining,40);assert.equal(s.uri,'c0')
  s.configure(cues,place,90,'c0');assert.equal(s.remaining,90)
  s.step(20_000,false)
  s.configure(cues,{book:1,page:3},90,'c0');assert.equal(s.remaining,90)
  s.configure(cues,place,30,'unknown');assert.equal(s.uri,'c1')
  s.step(30_000,false)
  assert.deepEqual(place,{book:1,page:2})
})

// Session: fake transport, mocked timers, injected clock.
function rig(t:TestContext,duration=600_000){
  t.mock.timers.enable({apis:['setTimeout']})
  let clock=0,uri:string|null=null,state='paused',position=0,broken=false
  const played:string[]=[],saved:Place[]=[]
  let pauses=0
  const status=async()=>{
    if(broken)throw Error('offline')
    return {state,uri,title:'',artist:'',position,duration,repeat:'off'}
  }
  const reading=session({
    status,
    play:async(x:Track)=>{if(uri!==x.uri)position=0;uri=x.uri;state='playing';played.push(x.uri);return {...await status(),uri:x.uri}},
    pause:async()=>{pauses++;state='paused';return status()}
  },lib,p=>saved.push({...p}),()=>clock)
  const flush=()=>new Promise(r=>setImmediate(r))
  return {
    reading,played,saved,
    get pauses(){return pauses},
    set:(v:{uri?:string|null,state?:string,broken?:boolean,position?:number})=>{if('uri' in v)uri=v.uri!;state=v.state??state;broken=v.broken??broken;position=v.position??position},
    lag:(ms:number)=>{clock+=ms},
    act:(path:string,page:number,song:string,seconds=0,prefs:Preferences={})=>reading.action(path,{book:1,page},song,seconds,prefs),
    async run(ms:number){
      for(let left=ms;left>0;left-=100){
        clock+=100
        if(state==='playing')position=Math.min(position+100,duration)
        t.mock.timers.tick(100);await flush()
      }
    }
  }
}
test('session plays the next song of the mood when one ends, one start per song',async t=>{
  const r=rig(t,10_000)
  await r.act('/play',2,'c1')
  await r.run(9000);assert.deepEqual(r.played,['c1'])
  await r.run(1000);assert.deepEqual(r.played,['c1','c2'])
  await r.run(20_000);assert.deepEqual(r.played,['c1','c2','c0','c1'])
  assert.equal((await r.reading.status()).place?.page,2)
  r.reading.stop()
})
test('session turns pages, changes music at the scene and pauses after the final page',async t=>{
  const r=rig(t)
  await r.act('/play',3,'c1',30)
  await r.run(29_000);assert.deepEqual(r.played,['c1'])
  await r.run(1500);assert.deepEqual(r.played,['c1','b0'])
  await r.run(62_000);assert.deepEqual(r.played,['c1','b0','c0'])
  assert.deepEqual(r.saved.map(p=>p.page),[3,4,5,6]);assert.equal(r.pauses,0)
  await r.run(31_000)
  const s=await r.reading.status()
  assert.equal(r.pauses,1);assert.equal(s.state,'paused');assert.equal(s.place?.page,6)
  await r.run(120_000)
  assert.equal(r.played.length,3);assert.equal(r.pauses,1)
})
test('pause freezes page time and playback, play resumes the rest of the page',async t=>{
  const r=rig(t)
  await r.act('/play',1,'c1',60)
  await r.run(20_000)
  const paused=await r.act('/pause',1,'c1',60)
  assert.equal(paused.state,'paused')
  assert(paused.remaining>=40&&paused.remaining<=43,String(paused.remaining))
  await r.run(300_000)
  assert.equal((await r.reading.status()).remaining,paused.remaining)
  assert.deepEqual(r.played,['c1'])
  const resumed=await r.act('/play',1,'c1',60)
  assert.equal(resumed.remaining,paused.remaining);assert.equal(resumed.place.page,1)
  await r.run(paused.remaining*1000+2300)
  assert.equal((await r.reading.status()).place?.page,2)
  r.reading.stop()
})
test('external pause, another song and lost connection stop the session without restarting',async t=>{
  const r=rig(t)
  for(const change of [{state:'paused'},{uri:null},{broken:true}]){
    r.set({broken:false})
    await r.act('/play',1,'c1',30)
    const count=r.played.length
    r.set(change)
    await r.run(90_000)
    const s=await r.reading.status()
    assert.equal(s.state,'paused');assert.equal(s.place?.page,1)
    assert.equal(!!s.error,'broken' in change)
    assert.equal(r.played.length,count)
  }
  assert.equal(r.pauses,0)
})
test('place update keeps the current song in a scene and applies a new pace',async t=>{
  const r=rig(t,10_000)
  await r.act('/play',1,'c1')
  await r.run(10_000);assert.deepEqual(r.played,['c1','c2'])
  const s=await r.act('/place',2,'c1',30)
  assert.equal(s.uri,'c2');assert.equal(s.place.page,2);assert.equal(s.remaining,30)
  assert.deepEqual(r.played,['c1','c2'])
  await r.act('/place',4,'b0',30)
  assert.equal(r.played.at(-1),'b0')
  r.reading.stop()
})
test('a late poll after the natural end still continues, a pause near the start of a song does not',async t=>{
  const r=rig(t,10_000)
  for(const end of [{state:'paused',position:0},{state:'stopped',uri:null,position:0}]){
    await r.act('/play',2,'c1')
    await r.run(8500)
    r.set(end);r.lag(2000)
    await r.run(1500)
    assert.equal(r.played.at(-1),'c2')
    assert.equal((await r.reading.status()).state,'playing')
    await r.act('/pause',2,'c2')
  }
  await r.act('/play',2,'c1')
  const count=r.played.length
  await r.run(1000)
  r.set({state:'paused',position:1000})
  await r.run(60_000)
  assert.equal(r.played.length,count)
  assert.equal((await r.reading.status()).state,'paused')
})
test('a long suspension pauses on the same page instead of skipping ahead',async t=>{
  const r=rig(t)
  await r.act('/play',1,'c1',30)
  await r.run(10_000)
  r.lag(2*3600_000)
  await r.run(3000)
  const s=await r.reading.status()
  assert.equal(s.state,'paused');assert.equal(s.place?.page,1);assert(s.error)
  assert.deepEqual(r.saved.map(p=>p.page),[1]);assert.equal(r.pauses,1)
  const again=await r.act('/play',1,'c1',30)
  assert.equal(again.state,'playing');assert.equal('error' in again,false)
  r.reading.stop()
})

test('source change after a failed Spotifast start works without a live player',async t=>{
  const r=rig(t)
  r.set({broken:true})
  await assert.rejects(r.act('/play',1,'c1'),/offline/)
  assert.equal((await r.act('/pause',1,'c1')).state,'paused')
  assert.equal(r.pauses,0)
})
