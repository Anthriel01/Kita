import type {Library,Place} from './app/core.ts'
import {Sequence,planFor,type Preferences,type Snapshot} from './app/sequence.ts'
import type {player} from './player.ts'

export function session(transport:ReturnType<typeof player>,lib:Library,save:(p:Place)=>void,now=Date.now){
  const tracks=new Map(Object.values(lib.music).flatMap(g=>g.tracks).map(t=>[t.uri,t]))
  const seq=new Sequence()
  let timer:ReturnType<typeof setTimeout>|undefined,last=0,active=false,expectedEnd=0,checked=false
  let queue:Promise<unknown>=Promise.resolve()
  let state:Snapshot={state:'paused',uri:null}
  function serial<T>(job:()=>Promise<T>){
    const result=queue.then(job,job)
    queue=result
    return result
  }
  function cancel(){
    clearTimeout(timer)
    active=false
  }
  function watch(delay:number){
    clearTimeout(timer)
    timer=setTimeout(()=>void serial(tick).catch(()=>{
      cancel()
      state={state:'paused',uri:null,error:'Spotifast bağlantısı kesildi. Yeniden oynatmayı dene.'}
    }),delay)
    timer.unref()
  }
  function snapshot(){
    return {...state,place:{...seq.place},remaining:seq.remaining}
  }
  async function start(){
    cancel()
    const t=tracks.get(seq.uri)!
    state={state:'paused',uri:null}
    const s=await transport.play(t)
    last=now()
    active=true
    state={state:s.state,uri:s.uri??null}
    expectedEnd=s.duration>0?last+s.duration-s.position:0
    watch(expectedEnd?Math.max(100,Math.min(1800,expectedEnd-last-400)):1800)
    return snapshot()
  }
  async function tick(){
    if(!active)return
    const s=await transport.status()
    const time=now()
    // A suspended desktop must not count the entire sleep interval as reading time.
    if(time-last>30000 || time<last){
      cancel()
      if(s.uri===seq.uri && s.state==='playing')await transport.pause()
      state={state:'paused',uri:s.uri??null,error:'Uzun bir kesinti oldu. Sayfan korundu, devam etmek için oynat.'}
      return
    }
    const ended=expectedEnd>0 && time>=expectedEnd-100 && time-expectedEnd<3500 &&
      (s.state==='stopped'||(s.uri===seq.uri && s.duration>0 && (s.duration-s.position<400||s.position<1500)))
    if(!ended && (s.uri!==seq.uri || s.state!=='playing')){
      cancel()
      state={uri:s.uri??null,state:'paused'}
      return
    }
    const page=seq.place.page
    const left=s.duration-s.position
    expectedEnd=s.duration>0?time+left:0
    const step=seq.step(time-last,ended || (s.duration>0 && left<=450))
    last=time
    if(page!==seq.place.page)save(seq.place)
    if(step==='finish'){
      cancel()
      await transport.pause()
      state={state:'paused',uri:null}
    }else if(step==='play')await start()
    else watch(Math.min(2200,s.duration>0?Math.max(100,left-400):2200,seq.seconds?seq.seconds*1000-seq.elapsed:2200))
  }
  return {
    stop:cancel,
    status:async()=>{
      if(active||seq.cues.length)return snapshot()
      if(!checked){await transport.status();checked=true}
      return state
    },
    action(path:string,place:Place,uri:string,seconds:number,prefs:Preferences){
      return serial(async()=>{
        if(path==='/pause'){
          if(!active)return snapshot()
          cancel()
          const paused=await transport.pause()
          state={state:'paused',uri:paused.uri??null}
          return snapshot()
        }
        save(place)
        const continuing=path==='/place'&&active
        seq.configure(planFor(lib,place.book,prefs),place,seconds,continuing?state.uri??uri:uri)
        if(path==='/place'){
          last=now()
          if(continuing && state.uri!==seq.uri)return start()
          return snapshot()
        }
        return start()
      })
    }
  }
}