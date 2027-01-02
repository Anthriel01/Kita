// Metin görünümünde vurgu ve alıntı. Kullanıcı metni yalnızca textContent/value ile yazılır.
// Konum, sayfadaki metin düğümlerinin birleşimine göredir; metin tutmuyorsa hiçbir yer boyanmaz.
import {readQuotes,writeQuotes,type Quote} from './quote-store.ts'
import {LIMITS as WORD_LIMITS,addWord,cleanTerm} from './words-store.ts'
import {icon,drawIcons} from './reader-icons.ts'

type Api={
  page:HTMLElement
  panel:HTMLElement
  context:()=>{key:string,index:number}|undefined
  show:(open:boolean)=>void
  changed:()=>void
  notice:(message:string)=>void
}
type Color=Quote['color']
type Span={start:number,end:number}
type Draft=Span&{key:string,page:number,text:string,mode:'pick'|'edit'|'long',quote?:Quote,other?:string}

const names:[Color,string,string][]=[
  ['yellow','Sarı','Sarıyla vurgula'],['green','Yeşil','Yeşille vurgula'],['blue','Mavi','Maviyle vurgula'],
  ['pink','Pembe','Pembeyle vurgula'],['none','Vurgusuz','Vurgusuz']
]
const LIMIT=2000,COUNT=1000
/** Açıkken metne dokunmak alıntı açmaz; dokunuş okuyucunun kendi işini yapar. */
const others=['docMenu','docOptions','docMarks','docEditor','docFinder','docContents','docFootnote','docNarration']

/** Seçimin baş ve sonundaki boşluklar alıntıya girmez; simge çiftleri bölünmez. */
export function trimSpan(text:string,start:number,end:number):Span{
  start=Math.max(0,start);end=Math.min(text.length,end)
  while(start<end&&/\s/.test(text[start]))start++
  while(end>start&&/\s/.test(text[end-1]))end--
  if(end>start){
    if(/[\uDC00-\uDFFF]/.test(text[start])&&/[\uD800-\uDBFF]/.test(text[start-1]??''))start--
    if(/[\uD800-\uDBFF]/.test(text[end-1])&&/[\uDC00-\uDFFF]/.test(text[end]??''))end++
  }
  return {start,end}
}
/** Kayıt hâlâ aynı metni gösteriyor mu? Tekrarlanan cümle başka yere kaydırılmaz. */
export const anchored=(text:string,quote:Pick<Quote,'start'|'end'|'text'>)=>text.slice(quote.start,quote.end)===quote.text
/** Düz metin konumunu düğüm sırası ve düğüm içi konuma çevirir. Baş sonraki, son önceki düğüme bağlanır. */
export function locate(lengths:number[],{start,end}:Span){
  if(start<0||end<=start)return
  let passed=0,from:[number,number]|undefined
  for(let i=0;i<lengths.length;i++){
    const next=passed+lengths[i]
    if(!from&&start<next)from=[i,start-passed]
    if(from&&end<=next)return {from,to:[i,end-passed] as [number,number]}
    passed=next
  }
}

export function createQuotes(api:Api):{render:()=>void,reset:()=>void,dismiss:()=>void,reveal:(id:string)=>void}{
  const {page,panel}=api
  let draft:Draft|undefined,switching=false
  let timer:ReturnType<typeof setTimeout>|undefined,tap:ReturnType<typeof setTimeout>|undefined,toast:ReturnType<typeof setTimeout>|undefined
  let down=false,touched=false,held=false,press={x:0,y:0,time:0}
  const scroller=()=>page.parentElement as HTMLElement

  // ---- Metin ve aralıklar
  function texts(){
    const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT),nodes:Text[]=[]
    while(walker.nextNode())nodes.push(walker.currentNode as Text)
    return {nodes,text:nodes.map(n=>n.data).join('')}
  }
  function range(nodes:Text[],span:Span){
    const at=locate(nodes.map(n=>n.length),span)
    if(!at)return
    const result=document.createRange()
    result.setStart(nodes[at.from[0]],at.from[1])
    result.setEnd(nodes[at.to[0]],at.to[1])
    return result
  }
  const find=(quote:Pick<Quote,'start'|'end'|'text'>)=>{
    const {nodes,text}=texts()
    return anchored(text,quote)?range(nodes,quote):undefined
  }
  function offset(node:Node,at:number){
    const before=document.createRange()
    before.setStart(page,0)
    before.setEnd(node,at)
    return before.toString().length
  }
  const selected=()=>{
    const s=getSelection()
    return s&&!s.isCollapsed&&s.rangeCount?s.getRangeAt(0):undefined
  }
  function collapse(){
    const r=selected()
    if(r&&(page.contains(r.startContainer)||page.contains(r.endContainer)))getSelection()!.removeAllRanges()
  }

  // ---- Boyama
  const native=()=>typeof Highlight==='function'&&typeof CSS!=='undefined'&&!!CSS.highlights
  function clearPaint(){
    if(native())for(const [color] of [...names,['active'] as const])CSS.highlights.delete('kita-quote-'+color)
    for(const node of page.querySelectorAll(':scope>.quote-paint'))node.remove()
  }
  function paint(groups:Map<string,Range[]>){
    if(native()){
      for(const [name,ranges] of groups){
        const highlight=new Highlight(...ranges)
        highlight.priority=name==='active'?1:0
        CSS.highlights.set('kita-quote-'+name,highlight)
      }
      return
    }
    // Yedek: metin düğümlerine dokunmadan üstlerine yarı saydam kutular konur.
    if(!groups.size)return
    const layer=document.createElement('div')
    layer.className='quote-paint'
    layer.setAttribute('aria-hidden','true')
    page.classList.add('quote-fallback')
    page.append(layer)
    const origin=layer.getBoundingClientRect()
    for(const [name,ranges] of groups)for(const r of ranges)for(const rect of r.getClientRects()){
      const box=document.createElement('div')
      box.dataset.color=name
      box.style.cssText=`left:${rect.left-origin.left}px;top:${rect.top-origin.top}px;width:${rect.width}px;height:${rect.height}px`
      layer.append(box)
    }
  }
  /** Açık sayfadaki kayıtlar ve metni hâlâ tutan aralıkları. */
  function shown(){
    const context=api.context()
    if(!context)return []
    const {nodes,text}=texts()
    return readQuotes(context.key).filter(q=>q.page===context.index&&anchored(text,q))
      .flatMap(quote=>{const r=range(nodes,quote);return r?[{quote,range:r}]:[]})
  }
  function render(){
    clearPaint()
    const context=api.context()
    if(!context)return
    const groups=new Map<string,Range[]>()
    const add=(name:string,r:Range)=>{const list=groups.get(name);if(list)list.push(r);else groups.set(name,[r])}
    for(const {quote,range} of shown())if(quote.color!=='none')add(quote.color,range)
    if(draft?.mode==='edit'&&draft.key===context.key&&draft.page===context.index){
      const active=find(draft)
      if(active)add('active',active)
    }
    paint(groups)
  }

  // ---- Panel
  function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]):HTMLElementTagNameMap[K]{
    const result=Object.assign(document.createElement(tag),props)
    result.append(...children)
    return result
  }
  function button(id:string,label:string,action?:()=>void,symbol='',name=label){
    const result=node('button',{id,type:'button',title:name})
    result.setAttribute('aria-label',name)
    if(symbol)result.append(icon(symbol))
    if(label)result.append(node('span',{textContent:label}))
    if(action)result.onclick=action
    return result
  }
  const swatch=(color:Color)=>{
    const result=node('span',{className:'quote-swatch'})
    result.dataset.color=color
    result.setAttribute('aria-hidden','true')
    return result
  }
  const status=(message:string)=>{
    const target=panel.querySelector('#quoteStatus')
    if(target){target.textContent=message;target.scrollIntoView({block:'nearest'})}
  }
  function head(d:Draft){
    const close=button('quoteClose','',()=>finish(),'x','Alıntı araçlarını kapat')
    const words=d.text.replace(/\s+/g,' ')
    const result=node('div',{className:'quote-head'},node('p',{id:'quotePreview',textContent:words}),close)
    if(cleanTerm(d.text))close.before(button('quoteWord','Deftere ekle',()=>keepWord(d),'book-plus','Deftere ekle: kelime defteri'))
    return result
  }
  /** Yalnızca seçilen sözcük ve kaynak sayfası saklanır; çevresindeki metin alınmaz. */
  function keepWord(d:Draft){
    const added=addWord({word:d.text,source:{key:d.key,page:d.page}})
    if(added.status==='saved'||added.status==='duplicate'){
      const message=added.status==='saved'?'Kelime deftere eklendi.':'Bu kelime zaten defterde.'
      // Yazılan alıntı notu kapanmasın diye düzenleyicide panel açık kalır.
      if(draft?.mode==='edit')status(message)
      else{finish();say(message)}
    }else status(added.status==='full'?'Kelime defteri dolu ('+WORD_LIMITS.words+' kayıt). Yer açmak için birini sil.':
      added.status==='unreadable'?'Kelime defteri okunamıyor. Kayda dokunulmadı.':
      'Kaydedilemedi. Cihazdaki depolama dolu veya kapalı olabilir; önceki kayıtlar duruyor.')
  }
  function draw(){
    const d=draft
    if(!d)return
    const message=node('p',{id:'quoteStatus'})
    message.setAttribute('role','alert')
    let content:HTMLElement
    if(d.mode==='long'){
      message.textContent='Alıntı en çok '+LIMIT+' karakter olabilir. Daha kısa bir parça seç.'
      content=node('div',{id:'quoteTools',className:'quote-box'},head(d),message)
    }else if(d.mode==='pick'){
      const colors=node('div',{id:'quoteColors',className:'quote-colors'})
      colors.setAttribute('role','group')
      colors.setAttribute('aria-label','Vurgu rengi')
      for(const [color,,action] of names){
        if(color==='none')continue
        const pick=button('quoteMark-'+color,'',()=>create(color),'',action)
        pick.append(swatch(color))
        if(color==='yellow')pick.dataset.first=''
        colors.append(pick)
      }
      const actions=node('div',{className:'quote-actions'},
        button('quoteSave','Alıntıla',()=>create('none'),'quote','Vurgulamadan alıntı kaydet'),
        button('quoteNoteOpen','Not ekle',()=>{draft={...d,mode:'edit'};draw();render();field()?.focus()},'notebook-pen'))
      if(d.other)actions.append(button('quoteExisting','Kayıtlıyı aç',()=>reveal(d.other!),'square-pen','Seçimle kesişen kayıtlı alıntıyı aç'))
      content=node('div',{id:'quoteTools',className:'quote-box'},head(d),node('div',{className:'quote-row'},colors,actions),message)
    }else content=editor(d,message)
    content.setAttribute('aria-label',d.quote?'Kayıtlı alıntı':'Seçili metin')
    if(content.localName==='div')content.setAttribute('role','group')
    panel.replaceChildren(content)
    drawIcons()
  }
  const field=()=>panel.querySelector<HTMLTextAreaElement>('#quoteNote')
  const chosen=()=>(panel.querySelector<HTMLInputElement>('input[name=quoteColor]:checked')?.value??'none') as Color
  /** Yazılmış ama kaydedilmemiş not veya renk değişikliği var mı? */
  function dirty(){
    const d=draft,text=field()
    if(!d||d.mode!=='edit'||!text)return false
    return text.value.trim()!==(d.quote?.note??'')||chosen()!==(d.quote?.color??'yellow')
  }
  function editor(d:Draft,message:HTMLElement){
    const colors=node('fieldset',{id:'quoteColorSet',className:'quote-colors'},node('legend',{textContent:'Vurgu rengi'}))
    for(const [color,name] of names){
      const radio=node('input',{type:'radio',name:'quoteColor',id:'quoteColor-'+color,value:color,checked:color===(d.quote?.color??'yellow')})
      radio.setAttribute('aria-label',name)
      colors.append(node('label',{title:name},radio,swatch(color)))
    }
    const text=node('textarea',{id:'quoteNote',rows:3,maxLength:500,placeholder:'Kısa not (isteğe bağlı)',value:d.quote?.note??''})
    text.setAttribute('aria-label','Alıntı notu')
    const save=button('quoteEditSave','Kaydet')
    save.type='submit'
    const actions=node('div',{id:'quoteEditActions',className:'quote-actions'},button('quoteCancel','Vazgeç',()=>finish()),save)
    const form=node('form',{id:'quoteEditor',className:'quote-box',tabIndex:-1},head(d),colors,text,message,actions)
    if(d.quote){
      const confirm=node('div',{id:'quoteConfirm',className:'quote-actions',hidden:true},
        node('p',{textContent:d.quote.note?'Bu alıntı, notuyla birlikte silinsin mi?':'Bu alıntı silinsin mi?'}),
        button('quoteDeleteKeep','Vazgeç',()=>{confirm.hidden=true;actions.hidden=false;ask.focus()},'','Silmekten vazgeç'),
        button('quoteDeleteConfirm','Evet, sil',remove,'trash-2'))
      const ask=button('quoteDelete','Sil',()=>{
        actions.hidden=true;confirm.hidden=false
        confirm.querySelector<HTMLButtonElement>('#quoteDeleteKeep')!.focus()
        confirm.scrollIntoView({block:'nearest'})
      },'trash-2','Alıntıyı sil')
      actions.prepend(ask)
      form.append(confirm)
      if(!find(d))message.textContent='Bu sayfadaki metin değişmiş. Alıntı yerinde gösterilemiyor.'
    }
    form.onsubmit=e=>{
      e.preventDefault()
      store(chosen(),text.value)
    }
    text.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit()}}
    return form
  }

  // ---- Açma, kapama, kayıt
  function toggle(open:boolean){
    switching=true
    try{api.show(open)}finally{switching=false}
  }
  function open(next:Draft){
    if(panel.hidden)toggle(true)
    draft=next
    draw()
    render()
  }
  function forget(){
    clearTimeout(timer);clearTimeout(tap)
    draft=undefined
    panel.replaceChildren()
  }
  /** Taslağı bırakır, paneli kapatır ve odağı metne döndürür. */
  function finish(){
    const focused=panel.contains(document.activeElement)
    forget()
    collapse()
    if(!panel.hidden)toggle(false)
    render()
    if(focused)scroller().focus({preventScroll:true})
  }
  function say(message:string){
    clearTimeout(toast)
    api.notice(message)
    // Yalnızca kendi bildirimimiz silinir; sonradan gelen uyarı kalır.
    toast=setTimeout(()=>{if(document.getElementById('docNotice')?.textContent===message)api.notice('')},2600)
  }
  function write(key:string,quotes:Quote[]){
    try{writeQuotes(key,quotes);return true}
    catch{status('Kaydedilemedi. Cihazdaki depolama dolu veya kapalı olabilir; önceki kayıtlar duruyor.');return false}
  }
  function done(message:string){
    finish()
    api.changed()
    render()
    say(message)
  }
  function store(color:Color,note:string){
    const d=draft
    if(!d)return
    const quotes=readQuotes(d.key),trimmed=note.trim()
    let saved:Quote
    if(d.quote){
      const at=quotes.findIndex(q=>q.id===d.quote!.id)
      if(at<0){status('Bu alıntı artık kayıtlı değil.');return}
      saved=quotes[at]={...quotes[at],color}
      if(trimmed)saved.note=trimmed
      else delete saved.note
    }else{
      if(quotes.length>=COUNT){status('Bu belgede en çok '+COUNT+' alıntı tutulabilir. Yer açmak için birini sil.');return}
      saved={id:crypto.randomUUID(),page:d.page,start:d.start,end:d.end,text:d.text,color,created:Date.now()}
      if(trimmed)saved.note=trimmed
      quotes.push(saved)
    }
    if(write(d.key,quotes))done(d.quote?'Alıntı güncellendi.':color==='none'?'Alıntı kaydedildi.':'Vurgu kaydedildi.')
  }
  const create=(color:Color)=>store(color,'')
  function remove(){
    const d=draft
    if(!d?.quote)return
    if(write(d.key,readQuotes(d.key).filter(q=>q.id!==d.quote!.id)))done('Alıntı silindi.')
  }
  function edit(quote:Quote,key:string){
    open({key,page:quote.page,start:quote.start,end:quote.end,text:quote.text,mode:'edit',quote})
  }
  /** Seçim yerine oturunca taslağa alınır; panelde işlem yaparken seçim kaybolsa da taslak kalır. */
  function evaluate(){
    if(down)return
    if(draft&&panel.hidden)forget()
    const r=selected()
    if(!r){
      // Metne dönülüp seçim bırakıldıysa araçlar kapanır; not düzenleyicisi açık kalır.
      if(draft&&draft.mode!=='edit'&&!touched&&!panel.contains(document.activeElement))finish()
      return
    }
    if(panel.contains(r.startContainer)||panel.contains(r.endContainer))return
    const starts=page.contains(r.startContainer),ends=page.contains(r.endContainer)
    // Açık ayraç notu yazılırken araya girilmez; kaydedilmemiş metin korunur.
    if(!starts&&!ends||document.getElementById('docEditor')?.hidden===false||dirty())return
    const context=api.context()
    if(!context)return
    const {text}=texts()
    const span=trimSpan(text,starts?offset(r.startContainer,r.startOffset):0,ends?offset(r.endContainer,r.endOffset):text.length)
    if(span.end<=span.start)return
    const same=(d:Span&{page:number})=>d.page===context.index&&d.start===span.start&&d.end===span.end
    if(draft&&draft.key===context.key&&same(draft))return
    const base={key:context.key,page:context.index,...span,text:text.slice(span.start,span.end)}
    const here=readQuotes(context.key).filter(q=>q.page===context.index&&anchored(text,q))
    const exact=here.find(same)
    if(exact)edit(exact,context.key)
    else open({...base,mode:base.text.length>LIMIT?'long':'pick',other:here.find(q=>q.start<span.end&&q.end>span.start)?.id})
    reselect(span)
    uncover()
  }
  /** Panel açılırken arama işaretleri kalkıp düğümler birleşirse seçim aynı yere geri konur. */
  function reselect(span:Span){
    const {nodes,text}=texts(),target=range(nodes,span)
    if(!target||selected()?.toString().trim()===text.slice(span.start,span.end))return
    getSelection()!.removeAllRanges()
    getSelection()!.addRange(target)
  }
  /** Açılan panel seçili satırı örttüyse metin yalnızca gerektiği kadar kayar. */
  function uncover(r=selected()){
    if(!r||!draft)return
    const box=r.getBoundingClientRect(),view=scroller().getBoundingClientRect()
    const hidden=box.bottom-view.bottom+8
    if(hidden>0)scroller().scrollTop+=Math.max(0,Math.min(hidden,box.top-view.top-8))
  }
  function schedule(){
    clearTimeout(timer)
    timer=setTimeout(evaluate,220)
  }
  function lookup(id:string){
    const context=api.context()
    if(!context){say('Alıntı şu an gösterilemiyor. Metin görünümünde aç.');return}
    const quote=readQuotes(context.key).find(q=>q.id===id&&q.page===context.index)
    if(!quote){say('Bu alıntı bu sayfada bulunamadı.');return}
    clearTimeout(timer)
    collapse()
    edit(quote,context.key)
    return quote
  }
  function reveal(id:string){
    const quote=lookup(id)
    if(!quote)return
    const target=find(quote)
    if(target){
      // Yatay kayan tablo ve kod bloklarında da görünür olsun.
      for(let box=target.startContainer.parentElement;box&&box!==page;box=box.parentElement)
        if(box.scrollWidth>box.clientWidth)box.scrollLeft+=target.getBoundingClientRect().left-box.getBoundingClientRect().left-16
      const rect=target.getBoundingClientRect(),view=scroller().getBoundingClientRect()
      scroller().scrollTop+=rect.top-view.top-Math.max(12,(scroller().clientHeight-rect.height)/2)
      render()
    }
    // Odak forma verilir: telefonda klavye kendiliğinden açılmaz.
    panel.querySelector<HTMLElement>('#quoteEditor')?.focus({preventScroll:true})
  }

  // ---- Dinleyiciler
  document.addEventListener('selectionchange',schedule)
  document.addEventListener('pointerdown',e=>{
    const target=e.target as Node
    touched=panel.contains(target)
    down=scroller().contains(target)
    if(down)press={x:e.clientX,y:e.clientY,time:e.timeStamp}
  },true)
  const up=()=>{if(down){down=false;schedule()}}
  document.addEventListener('pointerup',up,true)
  document.addEventListener('pointercancel',up,true)
  // Düğmeye basmak masaüstünde seçimi bozmasın.
  panel.addEventListener('mousedown',e=>{if((e.target as Element).closest('button'))e.preventDefault()})
  document.addEventListener('keydown',e=>{
    if(e.key!=='Tab'||e.shiftKey||!draft||panel.hidden)return
    const at=document.activeElement
    if(at!==scroller()&&at!==document.body&&!(at instanceof HTMLDialogElement&&at.contains(page)))return
    const first=['[data-first]','input:checked','button'].map(s=>panel.querySelector<HTMLElement>(s)).find(Boolean)
    if(first){e.preventDefault();first.focus()}
  },true)
  page.addEventListener('click',e=>{
    clearTimeout(tap)
    // Çift tıklamanın ikinci vuruşu da okuyucuya gitmez; sözcük seçimi alıntı araçlarını açar.
    if(e.detail>1){if(held)e.stopPropagation();return}
    held=false
    if(e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||selected()||dirty())return
    if(Math.hypot(e.clientX-press.x,e.clientY-press.y)>10||e.timeStamp-press.time>450)return
    if((e.target as Element).closest('a,button,input,select,textarea,label,summary'))return
    if(others.some(id=>document.getElementById(id)?.hidden===false))return
    const hit=shown().find(({quote,range})=>quote.color!=='none'&&Array.from(range.getClientRects())
      .some(r=>e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom))
    if(!hit)return
    held=true
    e.stopPropagation()
    // Dokunulan satır zaten ekranda; ortaya sıçratılmaz, yalnızca panel örterse kayar.
    tap=setTimeout(()=>{
      if(selected())return
      const quote=lookup(hit.quote.id),target=quote&&find(quote)
      if(!target)return
      uncover(target)
      panel.querySelector<HTMLElement>('#quoteEditor')?.focus({preventScroll:true})
    },280)
  })
  // Yedek boyama ekran ölçüsüne bağlıdır; CSS vurgusu kendiliğinden uyar.
  if(!native()){
    let frame=0
    const repaint=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(render)}
    new ResizeObserver(repaint).observe(page)
    page.addEventListener('scroll',repaint,true)
  }

  return {
    render,
    reset(){
      forget()
      clearTimeout(toast)
      down=held=false
      clearPaint()
    },
    dismiss(){
      if(switching||!draft)return
      forget()
      collapse()
      render()
    },
    reveal
  }
}
