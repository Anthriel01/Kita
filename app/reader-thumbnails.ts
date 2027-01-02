// PDF sayfa küçük resimleri paneli. Varsayılan görünüm okunan sayfada biter; ilerideki sayfa hiç çizilmez.
// Paneli gösterip gizlemek, açma düğmesi, Escape ve Geri okuyucunundur.
import type {DocumentSource} from './formats.ts'

export const THUMB_GROUP=6

type Source=DocumentSource&{
  /** Her çağrıda yeni tuval döner; panel işi bitince belleğini boşaltır. */
  thumbnail?(index:number):Promise<HTMLCanvasElement>
}
export type ThumbnailApi={
  source:()=>DocumentSource|undefined
  /** Sıfır tabanlı gerçek okuma yeri; önizlenen sayfa değil. */
  current:()=>number
  visit:(index:number)=>void
  close:()=>void
}

/** Baştan kaç sayfanın gösterilebileceği. Okuma yeri bilinmiyorsa hiçbiri. */
export function thumbLimit(count:number,current:number,all:boolean){
  if(!Number.isInteger(count)||count<1)return 0
  if(all)return count
  return Number.isInteger(current)&&current>=0?Math.min(count,current+1):0
}
/** `at` sayfasını içeren grup. `previous` ve `next` komşu grubun ilk sayfasıdır. */
export function thumbGroup(limit:number,at:number,size=THUMB_GROUP){
  const inside=Math.max(0,Math.min(limit-1,at))
  const start=inside-inside%size,end=Math.min(limit,start+size)
  return {start,end,pages:Array.from({length:end-start},(_,i)=>start+i),
    previous:start?start-size:undefined,next:end<limit?end:undefined}
}
/** Klavyeyle gidilecek sayfa; tuş gezinme tuşu değilse `undefined`. */
export function thumbMove(key:string,at:number,limit:number,columns:number,size=THUMB_GROUP){
  const {start,end}=thumbGroup(limit,at,size)
  const target=({ArrowLeft:at-1,ArrowRight:at+1,ArrowUp:at-columns,ArrowDown:at+columns,
    PageUp:at-size,PageDown:at+size,Home:start,End:end-1} as Record<string,number>)[key]
  return target===undefined?undefined:Math.max(0,Math.min(limit-1,target))
}
/** Aynı belgede tek seferde tek çizim. Yeni istek veya `stop` eskisini geçersiz kılar;
    geç gelen sonuç `drop` ile bırakılır. Başka belge, eskisinin bitmesini beklemez. */
export function createDrawQueue<T>(drop:(value:T)=>void){
  let latest=0
  const tails=new WeakMap<object,Promise<void>>()
  return {
    stop(){latest++},
    run(owner:object,pages:number[],draw:(index:number)=>Promise<T>,deliver:(index:number,value:T|undefined)=>void){
      const ticket=++latest
      const next=(tails.get(owner)??Promise.resolve()).then(async()=>{
        for(const index of pages){
          if(ticket!==latest)return
          let value:T|undefined
          try{value=await draw(index)}catch{value=undefined}
          if(ticket!==latest){if(value!==undefined)drop(value);return}
          deliver(index,value)
        }
      }).catch(()=>{})
      tails.set(owner,next)
      return next
    }
  }
}

const release=(canvas:HTMLCanvasElement)=>{canvas.width=canvas.height=0}
function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props) as HTMLElementTagNameMap[K]
  made.append(...children)
  return made
}
const button=(id:string,label:string,action:()=>void)=>node('button',{type:'button',id,onclick:action},label)

export function createThumbnails(api:ThumbnailApi):{open:()=>void,close:()=>void}{
  const queue=createDrawQueue<HTMLCanvasElement|undefined>(canvas=>{if(canvas)release(canvas)})
  const root=()=>document.getElementById('docThumbs')
  let view:HTMLElement|undefined

  function close(){
    queue.stop()
    if(!view)return
    view.querySelectorAll('canvas').forEach(release)
    view.remove()
    view=undefined
    root()?.removeAttribute('aria-labelledby')
  }

  function open(){
    close()
    const section=root()
    if(!section)return
    const title=node('h2',{id:'thumbTitle'},'Sayfa küçük resimleri')
    const closer=button('thumbClose','Kapat',()=>api.close())
    const note=node('p',{id:'thumbNote',role:'status'})
    const panel=node('div',{className:'kthumb'},node('div',{className:'kthumb-head'},title,closer),note)
    view=panel
    section.setAttribute('aria-labelledby','thumbTitle')
    section.replaceChildren(panel)

    const doc:Source|undefined=api.source()
    if(!doc?.thumbnail||doc.count<2){
      note.textContent='Sayfa küçük resimleri yalnızca birden çok sayfalı PDF belgelerinde var.'
      closer.focus()
      return
    }

    // Seçim her açılışta sıfırlanır.
    let all=false,shown=thumbGroup(0,0),limit=0
    const read=button('thumbRead','Okuduğum yere kadar',()=>scope(false))
    const every=button('thumbAll','Tüm sayfalar',()=>scope(true))
    const list=node('ol',{id:'thumbList',ariaLabel:'Sayfalar'})
    const range=node('span',{id:'thumbRange',role:'status'})
    const previous=button('thumbPrev','← Önceki',()=>turn(shown.previous,previous,next))
    const next=button('thumbNext','Sonraki →',()=>turn(shown.next,next,previous))
    const pager=node('div',{className:'kthumb-pager'},previous,range,next)
    panel.append(node('div',{className:'kthumb-scope',role:'group',ariaLabel:'Gösterilecek sayfalar'},read,every),list,pager)

    const here=()=>list.querySelector<HTMLButtonElement>('[aria-current]')??list.querySelector('button')
    const pageButton=(index:number)=>list.querySelector<HTMLButtonElement>('[data-page="'+index+'"]')

    function render(at:number){
      const current=api.current()
      limit=thumbLimit(doc!.count,current,all)
      shown=thumbGroup(limit,at)
      list.querySelectorAll('canvas').forEach(release)
      const frames=new Map<number,HTMLElement>()
      list.replaceChildren(...shown.pages.map(index=>{
        const frame=node('span',{className:'kthumb-frame',ariaHidden:'true'},'Hazırlanıyor…')
        frames.set(index,frame)
        const name='Sayfa '+(index+1)
        const pick=node('button',{type:'button',ariaLabel:index===current?name+', kaldığın yer':name},
          frame,node('span',{},name))
        pick.dataset.page=String(index)
        if(index===current){
          pick.setAttribute('aria-current','page')
          pick.append(node('small',{},'Kaldığın yer'))
        }
        pick.onclick=()=>{
          if(api.source()===doc&&index<thumbLimit(doc!.count,api.current(),all))api.visit(index)
        }
        return node('li',{},pick)
      }))
      list.scrollTop=0
      read.ariaPressed=String(!all)
      every.ariaPressed=String(all)
      note.textContent=all?'Henüz okumadığın sayfalar da görünür.':
        limit?'İlerideki sayfalar gizli.':'Okuma yeri bilinmiyor; hiçbir sayfa gösterilmiyor.'
      range.textContent=limit?'Sayfa '+(shown.start+1)+(shown.end>shown.start+1?'–'+shown.end:''):''
      previous.disabled=shown.previous===undefined
      next.disabled=shown.next===undefined
      pager.hidden=previous.disabled&&next.disabled
      void queue.run(doc!,shown.pages,
        // Çizimden hemen önce sınır yeniden sorulur.
        async index=>api.source()===doc&&index<thumbLimit(doc!.count,api.current(),all)?doc!.thumbnail!(index):undefined,
        (index,canvas)=>{
          if(api.source()!==doc){if(canvas)release(canvas);return}
          canvas?.setAttribute('aria-hidden','true')
          frames.get(index)?.replaceChildren(canvas??'Görünüm çizilemedi')
        })
    }
    function scope(value:boolean){
      if(all===value)return
      all=value
      render(api.current())
    }
    /** Düğme son grupta kapanırsa odak kaybolmaz. */
    function turn(at:number|undefined,used:HTMLButtonElement,other:HTMLButtonElement){
      if(at===undefined)return
      render(at)
      if(used.disabled)(other.disabled?here():other)?.focus()
    }

    panel.onkeydown=e=>{
      if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
      // Ok tuşları okuyucuya ulaşıp sayfa çevirmesin.
      if(e.key==='ArrowLeft'||e.key==='ArrowRight')e.stopPropagation()
      const from=(e.target as Element).closest<HTMLElement>('[data-page]')
      if(!from)return
      const tops=Array.from(list.children,item=>(item as HTMLElement).offsetTop)
      const columns=tops.filter(top=>top===tops[0]).length||1
      const target=thumbMove(e.key,Number(from.dataset.page),limit,columns)
      if(target===undefined)return
      e.preventDefault();e.stopPropagation()
      if(target<shown.start||target>=shown.end)render(target)
      pageButton(target)?.focus()
    }

    render(api.current())
    ;(here()??closer).focus()
  }
  return {open,close}
}
