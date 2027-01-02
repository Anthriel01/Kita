// İsteğe bağlı okuma süresi kaydı. Varsayılan kapalıdır ve açılmadan hiçbir şey yazılmaz.
// Yalnızca bu cihazda, `stats-v1` altında tutulur: yerel gün → belge anahtarı → milisaniye.
// Belge adı, metin, sayfa veya saat dökümü yoktur; yedeğe girmez ve hiçbir yere gönderilmez.
import {isKey} from './shelf-store.ts'

export const STATS_KEY='stats-v1'
/** Gün başına belge sınırını aşan süre bu adda toplanır. */
export const OTHER='other'
export const LIMITS={
  /** Bugün dahil saklanan yerel gün sayısı; eskisi ilk yazmada silinir. */
  days:90,
  /** Bir günde ayrı tutulan belge sayısı. */
  books:30,
  /** Son etkileşimden sonra sayılan en uzun süre. */
  idle:3*60_000,
  /** İki örnek arası bundan uzunsa uyku veya askı sayılır; o aralık hiç eklenmez. */
  gap:30_000,
  /** Birikmiş süre buraya ulaşınca diske yazılır. */
  flush:60_000,
  /** «Okunan gün» sayılmak için gereken en az süre. */
  read:60_000
}

export type Days=Record<string,Record<string,number>>
export type Stats={v:1,on:boolean,cleared:number,days:Days}
export type Summary={
  today:number,week:{date:string,ms:number}[],weekTotal:number,daysRead:number,
  books:{key:string,ms:number}[]
}
type Deps={
  storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,
  /** Geri gitmeyen saat; süre yalnızca bundan ölçülür. */
  mono:()=>number,
  /** Duvar saati; yalnızca sürenin hangi güne ait olduğunu seçer. */
  wall:()=>number
}

const DAY=86_400_000
export const dayKey=(date:Date)=>[date.getFullYear(),date.getMonth()+1,date.getDate()]
  .map(n=>String(n).padStart(2,'0')).join('-')
/** `now` gününden `back` yerel gün öncesi. Saat değişimi olan günlerde de takvim günü verir. */
const daysBefore=(now:number,back:number)=>{
  const d=new Date(now)
  return dayKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()-back))
}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)

export function parseStats(raw:string|null):Stats{
  const stats:Stats={v:1,on:false,cleared:0,days:{}}
  let saved:any
  try{saved=JSON.parse(raw||'{}')}catch{return stats}
  if(saved?.on===true)stats.on=true
  if(Number.isInteger(saved?.cleared)&&saved.cleared>0)stats.cleared=saved.cleared
  for(const [day,books] of Object.entries(record(saved?.days)?saved.days:{})){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!record(books))continue
    for(const [key,ms] of Object.entries(books)){
      if(!(isKey(key)||key===OTHER)||typeof ms!=='number'||!(ms>=0.5))continue
      ;(stats.days[day]??={})[key]=Math.min(DAY,Math.round(ms))
    }
  }
  return stats
}

function add(days:Days,day:string,key:string,ms:number){
  const books=days[day]??={}
  if(!(key in books)&&key!==OTHER&&Object.keys(books).filter(k=>k!==OTHER).length>=LIMITS.books)key=OTHER
  books[key]=Math.min(DAY,(books[key]??0)+ms)
}
function merge(base:Days,extra:Days,now:number){
  const days:Days={}
  // Yarın, saat dilimi değişen yolculukta meşru olabilir; daha ilerisi değil.
  const first=daysBefore(now,LIMITS.days-1),last=daysBefore(now,-1)
  for(const source of [base,extra])for(const [day,books] of Object.entries(source)){
    if(day<first||day>last)continue
    for(const [key,ms] of Object.entries(books))add(days,day,key,ms)
  }
  return days
}

export function createRecorder({storage,mono,wall}:Deps){
  const read=()=>{try{return parseStats(storage.getItem(STATS_KEY))}catch{return parseStats(null)}}
  const whole=(_:string,value:unknown)=>typeof value==='number'?Math.round(value):value
  const write=(stats:Stats)=>{try{storage.setItem(STATS_KEY,JSON.stringify(stats,whole));return true}catch{return false}}
  const initial=read()
  let on=initial.on,cleared=initial.cleared
  // Kapatma diske yazılamasa da bu oturumda kayıt yapılmaz.
  let halted=false
  let pending:Days={},unsaved=0,floor=0,failed=false
  let segment:{key:string,at:number}|undefined,lastKey:string|undefined,lastInput=-Infinity

  const drop=()=>{pending={};unsaved=floor=0;failed=false}
  const enabled=()=>on&&!halted
  /** Başka pencerede kapatıldı veya silindiyse birikmiş süre de atılır. */
  function adopt(stats:Stats){
    if(!stats.on||stats.cleared!==cleared)drop()
    on=stats.on;cleared=stats.cleared
    if(!enabled())segment=undefined
  }
  function flush(){
    if(!unsaved)return true
    const stored=read()
    adopt(stored)
    if(!unsaved)return true
    stored.days=merge(stored.days,pending,wall())
    if(write(stored)){drop();return true}
    failed=true;floor=unsaved
    return false
  }
  /** Süreyi yerel gece yarısından bölerek biriktirir. */
  function collect(key:string,start:number,ms:number){
    while(ms>0){
      const date=new Date(start)
      const midnight=new Date(date.getFullYear(),date.getMonth(),date.getDate()+1).getTime()
      const part=Math.min(ms,midnight-start)
      add(pending,dayKey(date),key,part)
      unsaved+=part;start+=part;ms-=part
    }
  }
  /** Önceki örnekten beri geçen süre o sırada açık olan belgeye yazılır; sonra `key` izlenir.
      `key` yalnızca belge görünür biçimde okunurken dolu olmalıdır. */
  function sample(value:string|undefined){
    const key=isKey(value)?value:undefined
    const now=mono()
    if(segment&&enabled()){
      const gap=now-segment.at
      if(gap>0&&gap<=LIMITS.gap){
        const ms=Math.min(now,lastInput+LIMITS.idle)-segment.at
        if(ms>0)collect(segment.key,wall()-gap,ms)
      }
    }
    // Başka bir belge açmak etkileşimdir; aynı belgeye dönüş tek başına değildir.
    if(key&&key!==lastKey){lastKey=key;lastInput=now}
    segment=key&&enabled()?{key,at:now}:undefined
    if(unsaved-floor>=LIMITS.flush)flush()
  }

  return {
    sample,flush,
    /** Kaydırma, tuş veya dokunma. Boşta geçen süre geriye dönük eklenmez. */
    activity(key:string|undefined){
      sample(key)
      lastInput=mono()
    },
    enabled,
    failed:()=>failed,
    /** Seçim kaydedilemezse `false`; açma iptal olur, kapatma bu oturumda yine geçerlidir. */
    setEnabled(value:boolean){
      if(segment)sample(undefined)
      if(!value){
        flush()
        halted=true
        segment=undefined
        const stored=read()
        stored.on=false
        const saved=write(stored)
        if(saved){on=halted=false;drop()}
        return saved
      }
      const stored=read()
      stored.on=true
      if(!write(stored))return false
      halted=false;segment=undefined
      adopt(stored)
      return true
    },
    /** Bütün geçmişi siler. Depo doluysa kayıt tümüyle kaldırılır ve özellik kapanır. */
    clear(){
      const next:Stats={v:1,on:enabled(),cleared:read().cleared+1,days:{}}
      if(!write(next)){
        try{storage.removeItem(STATS_KEY)}catch{return false}
        next.on=false;next.cleared=0
      }
      drop();segment=undefined
      on=next.on;cleared=next.cleared;halted=false
      return true
    },
    /** `storage` olayı: başka pencerenin seçimi. */
    reload(){adopt(read())},
    /** Kayıtlı ve henüz yazılmamış süre birlikte. */
    view():{on:boolean,days:Days}{
      return {on:enabled(),days:merge(read().days,pending,wall())}
    }
  }
}
export type Recorder=ReturnType<typeof createRecorder>

export function summarize(days:Days,now:number):Summary{
  const sum=(books:Record<string,number>|undefined)=>Object.values(books??{}).reduce((a,b)=>a+b,0)
  const week=Array.from({length:7},(_,i)=>{
    const date=daysBefore(now,6-i)
    return {date,ms:sum(days[date])}
  })
  const books=new Map<string,number>()
  for(const day of Object.values(days))for(const [key,ms] of Object.entries(day))books.set(key,(books.get(key)??0)+ms)
  return {
    today:week[6].ms,week,
    weekTotal:week.reduce((total,day)=>total+day.ms,0),
    daysRead:Object.values(days).filter(day=>sum(day)>=LIMITS.read).length,
    books:Array.from(books,([key,ms])=>({key,ms})).sort((a,b)=>b.ms-a.ms)
  }
}

export function duration(ms:number){
  if(ms<=0)return '0 dk'
  const minutes=Math.floor(ms/60_000)
  if(!minutes)return '1 dk’dan az'
  const hours=Math.floor(minutes/60),rest=minutes%60
  return hours?hours+' sa'+(rest?' '+rest+' dk':''):rest+' dk'
}
