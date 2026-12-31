// İçindekiler. Başlıklar istenince okunur; varsayılan görünüm okunan yerden ilerisini göstermez.
import type {DocumentSource,OutlineEntry} from './formats.ts'

type Api={
  source:()=>DocumentSource|undefined
  /** Gerçek okuma konumunun sayfa sırası. Önizlenen sayfa değil. */
  current:()=>number
  /** Okunan sayfada görülmüş başlık hedefleri. Çizim başına bir kez istenir. */
  seen:()=>Set<string>
  /** Başlıklar hazır: okuyucu eksik hedefler için sayfayı yeniden çizebilir. */
  loaded:(entries:OutlineEntry[])=>void
  visit:(entry:OutlineEntry)=>void
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T

const usable=(list:OutlineEntry[],count:number)=>list.filter(e=>Number.isInteger(e.index)&&e.index>=0&&e.index<count&&e.title?.trim())

export function createContents(api:Api){
  const panel=el('docContents'),list=el('docContentsList'),status=el('docContentsStatus')
  const progress=el('docContentsProgress'),more=el<HTMLButtonElement>('docContentsAll')
  let owner:DocumentSource|undefined,entries:OutlineEntry[]|undefined
  let loading=false,failed=false,all=false

  /** Yalnızca başlık verisinden kesin olarak çıkan bilgi yazılır; başlık adı sızdırılmaz. */
  function distance(order:OutlineEntry[],at:number,count:number){
    const now=api.current(),chapter=order[at]
    if(count<2||!chapter)return ''
    const next=order.slice(at+1).find(e=>e.level<=chapter.level)
    if(!next){
      const left=count-1-now
      return left?'Belgenin sonuna '+left+' sayfa':'Belgenin son sayfası'
    }
    if(next.index===now)return 'Sonraki başlık bu sayfada'
    const left=next.index-now
    const part=next.index-chapter.index>1?'Bölümün '+(now-chapter.index+1)+'. sayfasındasın · ':''
    return part+(left===1?'Sonraki başlık sonraki sayfada':'Sonraki başlık '+left+' sayfa sonra')
  }
  function row(e:OutlineEntry,current:boolean,ahead:boolean,count:number){
    const item=document.createElement('li'),button=document.createElement('button')
    button.type='button'
    button.style.paddingInlineStart=10+Math.min(5,Math.max(0,Math.trunc(e.level)||0))*14+'px'
    button.append(e.title)
    const where=[count>1?'Sayfa '+(e.index+1):'',ahead?'okumadığın bölüm':''].filter(Boolean).join(' · ')
    if(where){
      const small=document.createElement('small')
      small.textContent=where
      button.append(small)
    }
    if(current)button.setAttribute('aria-current','location')
    button.onclick=()=>api.visit(e)
    item.append(button)
    return item
  }
  function draw(){
    const doc=api.source()
    if(panel.hidden||!doc)return
    const held=list.contains(document.activeElement)
    // Ölçüm DOM değişmeden, tek seferde yapılır; binlerce başlıkta yeniden düzen hesaplanmaz.
    const now=api.current(),seen=entries?.length?api.seen():new Set<string>()
    const reached=(e:OutlineEntry)=>e.index<now||e.index===now&&(!e.anchor||seen.has(e.anchor))
    list.replaceChildren()
    progress.textContent=''
    more.hidden=true
    status.textContent=loading?'Başlıklar okunuyor…':failed?'Başlıklar okunamadı. Menüden yeniden deneyebilirsin.':''
    if(loading||failed||!entries)return
    if(!entries.length){status.textContent='Bu belgede başlık bulunamadı.';return}
    const order=[...entries].sort((a,b)=>a.index-b.index)
    let at=-1
    order.forEach((e,i)=>{if(reached(e))at=i})
    const read=new Set(entries.filter(reached)),shown=all?entries:[...read]
    list.append(...shown.map(e=>row(e,e===order[at],!read.has(e),doc.count)))
    progress.textContent=distance(order,at,doc.count)
    more.hidden=all||read.size===entries.length
    if(!shown.length)status.textContent='Okuduğun yere kadar başlık yok.'
    if(held)focus()
  }
  async function load(doc:DocumentSource){
    loading=true;failed=false
    draw()
    try{
      const found=await doc.outline!()
      if(owner!==doc)return
      entries=usable(found,doc.count)
    }catch{
      if(owner!==doc)return
      failed=true
    }
    loading=false
    draw()
    // Klavyeyle açıldıysa odak, liste gelince ilk anlamlı başlığa geçer.
    if(document.activeElement===panel)focus()
    if(entries)api.loaded(entries)
  }
  function focus(){
    (list.querySelector<HTMLElement>('[aria-current]')??list.querySelector<HTMLElement>('button')??panel).focus({preventScroll:true})
  }
  more.onclick=()=>{all=true;draw();focus()}
  return {
    /** Panel her açılışta spoiler korumasıyla başlar. */
    open(){
      const doc=api.source()
      if(!doc?.outline)return
      all=false
      if(owner!==doc){owner=doc;entries=undefined;loading=false;failed=false}
      if(!entries&&!loading){void load(doc);return}
      draw()
      if(entries)api.loaded(entries)
    },
    draw,focus,
    reset(){
      owner=entries=undefined;loading=failed=all=false
      list.replaceChildren()
      status.textContent=progress.textContent=''
      more.hidden=true
    }
  }
}
