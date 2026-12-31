import type {Library,Place} from './core.ts'
export type Preferences=Record<string,string>
export type Cue={start:number,end:number,uris:string[]}
export function planFor(lib:Library,book:number,prefs:Preferences):Cue[]{
  return lib.scenes.filter(s=>s.book===book).map(s=>{
    const pool=lib.music[s.mood].tracks
    const picked=pool.find(t=>t.uri===prefs[s.start])??pool[s.track]
    const i=pool.indexOf(picked)
    const next=[...pool.slice(i+1),...pool.slice(0,i)].filter(t=>!t.extra)
    return {start:s.start,end:s.end,uris:[picked,...next].map(t=>t.uri)}
  })
}

export function pageDuration(value:unknown){
  return typeof value==='number' && Number.isInteger(value) && value>=30 && value<=600?value:0
}
export type Snapshot={state:string,uri:string|null,place?:Place,remaining?:number,error?:string}
export class Sequence {
  cues:Cue[]=[]
  place:Place={book:0,page:0}
  seconds=0
  elapsed=0
  offset=0
  get cue(){return this.cues.find(c=>c.start<=this.place.page&&this.place.page<=c.end)!}
  get uri(){return this.cue.uris[this.offset]}
  get remaining(){return this.seconds?Math.ceil(this.seconds-this.elapsed/1000):0}
  configure(cues:Cue[],place:Place,seconds:number,uri:string){
    const same=place.book===this.place.book && place.page===this.place.page && seconds===this.seconds
    this.cues=cues
    this.place={...place}
    this.seconds=pageDuration(seconds)
    if(!same)this.elapsed=0
    this.offset=Math.max(0,this.cue.uris.indexOf(uri))
  }
  step(ms:number,ended:boolean){
    const previous=this.cue, before=this.place.page
    if(this.seconds){
      this.elapsed+=Math.max(ms,0)
      const duration=this.seconds*1000
      const pages=Math.floor(this.elapsed/duration)
      this.elapsed%=duration
      this.place.page=Math.min(before+pages,this.cues.at(-1)!.end)
      if(before+pages>this.place.page)return 'finish'
    }
    if(previous!==this.cue){
      this.offset=0
      return 'play'
    }
    if(ended){
      this.offset=(this.offset+1)%this.cue.uris.length
      return 'play'
    }
    return 'keep'
  }
}