// Okuma süresi: tarayıcı olaylarını kayda bağlar ve Kitaplık içindeki görünümü çizer.
// Ağ, işletim sistemi servisi ve müzik zamanlayıcısı yoktur. Metin yalnızca textContent ile yazılır.
import {LIMITS,OTHER,STATS_KEY,createRecorder,dayKey,duration,summarize,type Recorder} from './stats-store.ts'
import type {Shelf} from './shelf-store.ts'

/** Zamanlayıcı adımı; `LIMITS.gap` değerinden küçük kalmalıdır. */
const TICK=10_000

let recorder:Recorder|undefined
let source:(()=>string|undefined)|undefined
// Pencere odağı başka yerdeyken sayılmaz; iki pencere aynı süreyi iki kez yazamaz.
let blurred=false,touched=-Infinity

const store=()=>recorder??=createRecorder({
  storage:{
    getItem:key=>localStorage.getItem(key),
    setItem:(key,value)=>localStorage.setItem(key,value),
    removeItem:key=>localStorage.removeItem(key)
  },
  mono:()=>performance.now(),
  wall:()=>Date.now()
})
function current(){
  if(document.hidden||blurred)return
  try{return source?.()}catch{return}
}

/** Gerçek okuma durumu değişince çağrılır: belge açıldı veya kapandı, panel, önizleme, yükleme. */
export function statsChanged():void{
  if(source)store().sample(current())
}
function stop(){
  store().sample(undefined)
  store().flush()
}
/** Okuyucu modülü yüklenirken bir kez çağrılır. */
export function initReadingStats(reading:()=>string|undefined):void{
  if(source)return
  source=reading
  const input=(event:Event)=>{
    if(event.type==='pointerdown'||event.type==='keydown')blurred=false
    // Kaydırma olayları sık gelir; saniyede bir yeter.
    const now=performance.now()
    if(now-touched<1000)return
    touched=now
    store().activity(current())
  }
  for(const type of ['pointerdown','keydown','touchstart','touchmove','wheel','scroll'])
    document.addEventListener(type,input,{capture:true,passive:true})
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){stop();return}
    blurred=false
    statsChanged()
  })
  window.addEventListener('blur',()=>{blurred=true;stop()})
  window.addEventListener('focus',()=>{blurred=false;statsChanged()})
  window.addEventListener('pagehide',stop)
  document.addEventListener('freeze',stop)
  window.addEventListener('pageshow',statsChanged)
  document.addEventListener('resume',statsChanged)
  window.addEventListener('storage',event=>{
    if(event.key===STATS_KEY||event.key===null)store().reload()
  })
  window.setInterval(statsChanged,TICK)
  statsChanged()
}

function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}
const count=(n:number)=>n.toLocaleString('tr-TR')
/** `YYYY-AA-GG` yerel gün olarak okunur. */
const dayLabel=(day:string)=>{
  const [y,m,d]=day.split('-').map(Number)
  return new Date(y,m-1,d).toLocaleDateString('tr-TR',{weekday:'short',day:'numeric'})
}

/** Kitaplığın verdiği adıma çizer; dönen işlev görünümü kaldırır. Başlık Kitaplığındır. */
export function mountStats(root:HTMLElement,shelf:Shelf):()=>void{
  const stats=store()
  const view=node('div',{className:'kstat'})
  root.replaceChildren(view)
  let asking=false,message=''

  const button=(id:string,label:string,action:()=>void,className='')=>
    node('button',{type:'button',id,className,onclick:action},label)
  function draw(focus?:string){
    stats.sample(current())
    stats.flush()
    const now=Date.now(),{on,days}=stats.view(),summary=summarize(days,now)
    const recorded=summary.books.length>0
    const toggle=()=>{
      const saved=stats.setEnabled(!on)
      message=saved?on?'Kayıt kapatıldı. Önceki süreler duruyor.':'Kayıt açıldı. Süre bundan sonra sayılır.':
        on?'Seçim kaydedilemedi. Bu açılışta sayılmayacak; uygulama yeniden açılınca kayıt açık olabilir.':
        'Seçim bu cihazda kaydedilemedi; kayıt kapalı kaldı.'
      draw('statsToggle')
    }
    const parts:Node[]=[
      node('p',{id:'statsState'},on?'Okuma süresi kaydı açık.':'Okuma süresi kaydı kapalı.'),
      button('statsToggle',on?'Kaydı kapat':'Okuma süresi kaydını aç',toggle,on?'':'kstat-primary'),
      node('p',{id:'statsStatus',role:'status'},
        message||(stats.failed()?'Cihaza yazılamıyor; son süreler uygulama kapanınca kaybolabilir.':''))
    ]
    if(recorded){
      const tile=(id:string,label:string,value:string)=>node('div',{id},node('dt',{},label),node('dd',{},value))
      const max=Math.max(...summary.week.map(d=>d.ms))
      const today=dayKey(new Date(now))
      parts.push(
        node('dl',{className:'kstat-tiles'},
          tile('statsToday','Bugün',duration(summary.today)),
          tile('statsWeekTotal','Son 7 gün',duration(summary.weekTotal)),
          tile('statsDays','Okunan gün',count(summary.daysRead))),
        node('h3',{},'Son 7 gün'),
        node('ul',{id:'statsWeek'},...summary.week.map(day=>{
          const bar=node('span',{className:'kstat-bar',ariaHidden:'true'})
          if(day.ms){
            const fill=node('i')
            fill.style.width=day.ms/max*100+'%'
            bar.append(fill)
          }
          return node('li',{},node('span',{},day.date===today?'Bugün':dayLabel(day.date)),bar,node('span',{},duration(day.ms)))
        })),
        node('h3',{},'Belgelere göre · son '+LIMITS.days+' gün'),
        books(summary.books))
    }else parts.push(node('p',{id:'statsEmpty'},on?'Henüz kayıtlı süre yok. Bir belge okuyup buraya dön.':'Kayıtlı süre yok.'))

    parts.push(node('ul',{className:'kstat-notes'},...[
      'Yalnızca bu cihazda tutulur; hiçbir yere gönderilmez ve yedeğe girmez.',
      'Belge ekranda okunurken sayılır. '+LIMITS.idle/60_000+' dakika kaydırma, dokunma veya tuş olmazsa sayım durur.',
      'Bu bir tahmindir: ekrana bakıp bakmadığın bilinemez; uzun süre dokunmadan okursan eksik sayılır.',
      'Son '+LIMITS.days+' gün saklanır. «Okunan gün» en az 1 dakika süre kaydedilen gündür.',
      'Belge adı saklanmaz; ad yalnızca Kitaplık rafında duran belgeler için gösterilir.'
    ].map(line=>node('li',{},line))))

    if(asking)parts.push(node('div',{className:'kstat-confirm',role:'group',ariaLabel:'Silme onayı'},
      node('p',{},'Bütün okuma süresi geçmişi silinecek ve geri alınamaz. Konumlar, notlar ve alıntılar durur.'),
      button('statsCancel','Vazgeç',()=>{asking=false;draw('statsClear')}),
      button('statsConfirm','Süre geçmişini sil',()=>{
        asking=false
        const done=stats.clear()
        message=done?stats.enabled()?'Okuma süresi geçmişi silindi.':'Okuma süresi geçmişi silindi. Kayıt kapalı.':
          'Geçmiş silinemedi. Yeniden dene.'
        draw('statsToggle')
      },'kstat-danger')))
    else if(recorded)parts.push(button('statsClear','İstatistikleri sil',()=>{asking=true;message='';draw('statsCancel')},'kstat-danger'))

    view.replaceChildren(...parts)
    if(focus)view.querySelector<HTMLElement>('#'+focus)?.focus()
  }
  /** Adlar yalnızca o anki raftan gelir; raftan kalkanlar tek satırda adsız toplanır. */
  function books(entries:{key:string,ms:number}[]){
    const names=new Map(shelf.books.map(book=>[book.key,book.name]))
    const rows:[Node|string,number][]=[]
    let unnamed=0,other=0
    for(const {key,ms} of entries){
      const name=names.get(key)
      if(name)rows.push([node('bdi',{title:name},name),ms])
      else if(key===OTHER)other+=ms
      else unnamed+=ms
    }
    if(unnamed)rows.push(['Rafta olmayan belgeler',unnamed])
    if(other)rows.push(['Diğer belgeler',other])
    return node('ul',{id:'statsBooks'},...rows.map(([name,ms])=>node('li',{},node('span',{},name),node('span',{},duration(ms)))))
  }

  const changed=(event:StorageEvent)=>{
    if(event.key!==STATS_KEY&&event.key!==null)return
    stats.reload()
    draw((document.activeElement as HTMLElement|null)?.id||undefined)
  }
  window.addEventListener('storage',changed)
  draw()
  return ()=>{
    window.removeEventListener('storage',changed)
    view.remove()
  }
}
