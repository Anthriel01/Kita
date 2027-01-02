import {readDocument,extension,placeholders,type DocumentSource,type OutlineEntry} from './formats.ts'
import {fold,matcher} from './reader-text.ts'
import {parseProgress,packProgress,type Note,type SceneContext} from './reader-store.ts'
import {createSearch} from './reader-search.ts'
import {visibleTextEnd,visibleText,textUpTo} from './reader-boundary.ts'
import {createPdfView} from './pdf-view.ts'
import {createNotes} from './reader-notes.ts'
import {icon,drawIcons,fileIcon} from './reader-icons.ts'
import {createContents} from './reader-contents.ts'
import {createThumbnails} from './reader-thumbnails.ts'
import {createFootnotes} from './reader-footnotes.ts'
import {createNarration} from './reader-narration.ts'
import {createTypography} from './reader-typography.ts'
import {rememberBook} from './reader-shelf.ts'
import {initReadingStats,statsChanged} from './reader-stats.ts'
import {createQuotes} from './reader-quotes.ts'
import {readQuotes,writeQuotes} from './quote-store.ts'
import {entryButton} from './reader-notebook.ts'
import {quoteEntry,type Target} from './notebook-store.ts'
export {showShelf,shelfBack} from './reader-shelf.ts'
export type {Target} from './notebook-store.ts'
export type ReaderHost={
  book:()=>{title:string,first:number,last:number,timed:boolean}
  follow:(page:number)=>void
  music:()=>void
  status:()=>{playing:boolean,manual:boolean,name:string,artist:string,provider:string,error:string}
  scene:(page:number)=>SceneContext|undefined
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const input=(id:string)=>el<HTMLInputElement>(id)
const btn=(id:string)=>el<HTMLButtonElement>(id)
const dialog=el<HTMLDialogElement>('viewer'),area=el('docScroll'),page=el('docPage'),number=input('docNumber')
const flow=input('pdfText'),link=input('docLink'),query=input('docQuery'),tone=el<HTMLSelectElement>('docTone')
const prefs=el('docOptions'),search=el('docFinder'),marks=el('docMarks'),editor=el('docEditor'),actions=el('docMenu'),headings=el('docContents')
const quoting=el('docQuotes'),thumbs=el('docThumbs')
const footnote=el('docFootnote'),aloud=el('docNarration'),narrate=btn('docNarrate'),typeRoot=el('docTypography')
// Aynı anda tek panel açık kalır; her biri onu açan düğmeye bağlıdır. Alıntı paneli seçimle açılır.
const panels:[HTMLElement,HTMLButtonElement?][]=[[actions,btn('docMenuButton')],[prefs,btn('docPrefs')],[search,btn('docFind')],[marks,btn('docMark')],[editor,btn('docMark')],[quoting],[headings,btn('docMenuButton')],[thumbs,btn('docMenuButton')],[footnote],[aloud,btn('docMenuButton')]]
const trailBar=el('docTrail'),forgetAsk=el('docForgetAsk')
const topBar=dialog.querySelector<HTMLElement>('.folio-top')!,bottomBar=dialog.querySelector<HTMLElement>('.folio-bottom')!
const looks=['font','leading','width'] as const
const look={font:el<HTMLSelectElement>('docFont'),leading:el<HTMLSelectElement>('docLeading'),width:el<HTMLSelectElement>('docWidth')}
const notice=(s='')=>{el('docNotice').textContent=s;el('docNotice').hidden=!s}
let revision=0,rendering=0,zoom=100,kind='',key='',index=0,scroll=0,ready=false
let source:DocumentSource|undefined,host:ReaderHost
let pins:{marks:number[],notes:Record<string,Note>}={marks:[],notes:{}}
let musicTimer=0,scrollTimer=0,resizeTimer=0
/** Geçmişteki bir yer. `visit`: oraya dönmek önizlemeyi sürdürür, gerçek konumu taşımaz. */
type Stop={index:number,scroll:number,top:number,layout:string,visit:boolean,
  /** Alıntıya giderken PDF metin görünümüne geçildi; dönüşte sayfa görünümü geri gelir. */
  graphic?:boolean}
// `anchor` doluyken ekrandaki sayfa yalnızca önizlemedir; kayıtlı gerçek konum odur.
let anchor:Stop|undefined,trail:Stop[]=[],visitStart=0,forgotten=false
// Sayfa içi arama kaydırmadan önceki yer ve aramanın getirdiği nokta.
let lookout:{from:Stop,landed:number}|undefined
// Uzun sayfada gerçek okuma yerinde görülmüş baş: `end` sayfa metnindeki konum, `text` aranacak metin.
let seen:{index:number,end:number,text:string}|undefined
// Kitaplığa yalnızca ilk sayfası gerçekten gösterilen belge yazılır.
let unshelved:File|undefined
// Göz atma başlarken gerçek sayfada görülmüş başlık hedefleri. Kümede olmayan okunmamış sayılır.
let glimpsed=new Set<string>()
// İçindekiler okunduktan sonra eksik işaretler için sayfa belge başına en çok bir kez yeniden çizilir.
let remarked=false
const image=()=>['cbz','png','jpg','jpeg','gif','webp'].includes(kind)
const graphic=()=>kind==='pdf'&&!flow.checked||image()
/** Yeniden akan metin: sayfa ekrandan uzun olabilir, okuma sınırı görülen satırdadır.
    PDF, tablo ve görsellerde sınır sayfanın kendisidir. */
const reflow=()=>!!kind&&!['pdf','csv','tsv','xlsx'].includes(kind)&&!image()
/** Ekrandaki kaydırma aramanın kendi hareketi mi? Elle kaydırılınca yeni yer okunan yer olur. */
const searchMoved=()=>!!lookout&&Math.abs(area.scrollTop-lookout.landed)<=2
/** Paragraflı düz yazı: kod, tablo ve sayfa görüntüsü dışında. */
const paragraphs=()=>['txt','md','markdown','html','htm','epub','docx','odt','rtf','fb2','pptx'].includes(kind)||kind==='pdf'&&flow.checked
const covered=()=>panels.some(([panel])=>!panel.hidden)
const reading=()=>anchor?.index??index
// Kaydırma oranı geçici paneller kapalıymış gibi ölçülür; geçmiş çubuğu veya arama açıkken konum kaymaz.
const span=()=>Math.max(1,[trailBar,actions,search,prefs,marks,editor,quoting,headings,thumbs,footnote,aloud,el('docNotice')]
  .reduce((height,panel)=>height-panel.offsetHeight,area.scrollHeight-area.clientHeight))
const layout=()=>[zoom,area.clientWidth,flow.checked,pdfView.signature(),typography.signature(),...looks.map(name=>look[name].value)].join()
function remember(){
  if(!key)return
  try{
    const value=packProgress(forgotten?undefined:anchor??{index,scroll},pins.marks,pins.notes)
    if(value)localStorage.setItem(key,value)
    else localStorage.removeItem(key)
  }catch{notice('Konum ve ayraçlar bu cihazda kaydedilemedi.')}
}
function capture(back=false){
  if(!ready||!dialog.open)return
  // Aramanın getirdiği nokta kayda geçmez.
  scroll=searchMoved()?lookout!.from.scroll:Math.min(1,area.scrollTop/span())
  remember()
  sight(back)
}
/** Okuma sınırını ölçer. Önizleme, çizim ve aramanın kendi kaydırması okuma yeri sayılmaz.
    `back`: okur kendisi geri kaydırmış olabilir. Yoksa aynı sayfada sınır yalnızca ilerler;
    açılıp kapanan paneller onu daraltmaz. */
function sight(back=false){
  if(!reflow()||anchor||!ready||!dialog.open||searchMoved())return
  const end=visibleTextEnd(page,area.getBoundingClientRect().bottom)
  if(seen?.index===index&&(end===seen.end||end<seen.end&&(!back||covered())))return
  seen={index,end,text:textUpTo(page,end)}
  finder.bound()
}
/** Arama için okunan sayfanın güvenli başı. Henüz ölçülmediyse boş: hiçbir metin verilmez. */
const prefix=()=>!reflow()?undefined:seen?.index===reading()?seen.text:''
/** Açık sayfada vurgulanabilecek metnin `textContent` uzunluğu. */
function reach(){
  if(!reflow()||finder.isAll()||index<reading())return Infinity
  return index===reading()&&seen?.index===index?seen.end:0
}
function dispose(){
  clearTimeout(scrollTimer);clearTimeout(resizeTimer);clearInterval(musicTimer)
  capture()
  ready=false;rendering++;key=''
  statsChanged()
  // Küçük resimler belgeden önce bırakılır.
  gallery.close();thumbs.hidden=true
  source?.dispose();source=undefined
  anchor=lookout=seen=undefined;trail=[];visitStart=0;forgotten=false
  pdfView.close()
  unshelved=undefined;glimpsed=new Set();remarked=false
  focusMode(false)
  contents.reset()
  pins={marks:[],notes:{}}
  clearHits()
  quotes.dismiss();quotes.reset()
  quoting.hidden=footnote.hidden=aloud.hidden=true
  screen=unheard
  footnotes.close();narration.close()
  finder.reset()
  notes.close()
  page.replaceChildren()
  el('docName').textContent=''
  query.value=''
  marks.replaceChildren()
  forgetAsk.hidden=trailBar.hidden=true
}
function music(){
  const s=host.status(),play=btn('docMusic')
  const label=(s.manual?'Aç':s.playing?'Duraklat':'Çal')+' · '+s.name+' · '+s.provider
  play.title=label
  play.setAttribute('aria-label',label)
  play.setAttribute('aria-pressed',String(s.playing))
}
/** `own`: alıntı modülü kendi panelini açıp kapatıyor. Taslağına ve odaklı okumaya dokunulmaz. */
function menu(target?:HTMLElement,own=false){
  // Sesli okunacak ekran, belge menüsü görünümü daraltmadan alınır.
  if(target===actions&&actions.hidden)offer()
  // Panel açılmadan önceki görünüm okuma sınırıdır. Açık panel varken ölçüm gerekmez.
  if(!covered())sight()
  // Dipnot işareti odaklı okumada da açılır; çubuklar geri gelmez.
  if(target&&!own&&target!==footnote)focusMode(false)
  const noting=!footnote.hidden,speaking=!aloud.hidden
  const leaving=!quoting.hidden&&target!==quoting&&!own
  const closingSearch=!search.hidden&&target!==search&&target!==quoting
  const galleryShown=!thumbs.hidden
  for(const [panel] of panels)panel.hidden=panel!==target
  for(const [,opener] of panels)
    opener?.setAttribute('aria-expanded',String(panels.some(([panel,other])=>other===opener&&panel===target)))
  forgetAsk.hidden=true
  if(actions.hidden)screen=unheard
  if(noting&&footnote.hidden)footnotes.close()
  if(speaking&&aloud.hidden)narration.close()
  if(leaving)quotes.dismiss()
  // Seçim yapılırken arama vurgusu sökülmez; DOM değişirse seçim kaybolur.
  if(search.hidden&&target!==quoting&&hits.length){clearHits();quotes.render()}
  // Panel kapanınca görünüm uzar; eşleşmeye kaydırılmış sayfa okunmamış satır açmasın.
  if(closingSearch&&searchMoved()&&reach()<Infinity&&area.scrollTop>lookout!.from.top)area.scrollTop=lookout!.from.top
  if(galleryShown&&thumbs.hidden)gallery.close()
  else if(!galleryShown&&!thumbs.hidden)gallery.open()
  if(!covered())sight()
  statsChanged()
}
/** Klavyeyle açılan panelde odak ilk denetime geçer. */
function toggle(panel:HTMLElement,event:MouseEvent){
  const open=panel.hidden
  menu(open?panel:undefined)
  if(open&&!event.detail)Array.from(panel.querySelectorAll<HTMLElement>('button,input,select')).find(n=>n.offsetParent)?.focus()
}
/** Açık paneli kapatır ve odağı düğmesine döndürür. Panel yoksa `false`. */
function dismiss(){
  const open=panels.find(([panel])=>!panel.hidden)
  if(!open)return false
  if(open[0]===editor)notes.close()
  else menu()
  // Dipnot kapanırken odak işaretine döner.
  if(open[0]===footnote&&page.contains(document.activeElement))return true
  ;((!focused()&&open[1])||area).focus({preventScroll:true})
  return true
}
/** Belgede işe yaramayan denetimler gizlenir; kısayollar için ayrıca kapatılır. */
function controls(doc?:DocumentSource){
  const enable=(id:string,on:boolean)=>{btn(id).hidden=btn(id).disabled=!on}
  enable('docFind',!!doc&&!image())
  for(const id of ['docPrefs','docMark','docForget'])enable(id,!!doc)
  enable('docContentsOpen',!!doc?.outline)
  enable('docThumbsOpen',kind==='pdf'&&!!doc&&doc.count>1)
  el('docPager').hidden=!doc||doc.count<2
  el('pdfTextLabel').hidden=el('docLinkLabel').hidden=!doc||kind!=='pdf'
  if(!doc)narrate.hidden=typeRoot.hidden=true
}
/** Menü açılırken ekranda tamamı görünen belge metni ve hangi ekrana ait olduğu. Menü kapanınca bırakılır. */
const unheard={text:'',ticket:-1,top:0,real:0}
let screen=unheard
/** Uyarılar, dipnot işaretleri ve sayfada görünen dipnot açıklamaları seslendirilmez. */
const UNSPOKEN='.archive-note,[data-footnote],[data-footnote-body]'
/** Aramanın kaydırdığı görünüm değil, kalınan yer ölçülür. Yükleme, göz atma ve uyarılar okunmaz. */
function glance(){
  const top=area.scrollTop
  if(searchMoved())area.scrollTop=lookout!.from.top
  const real=area.scrollTop
  const content=page.firstElementChild
  const text=ready&&!anchor&&!graphic()&&content&&!placeholders.has(content)?visibleText(page,area.getBoundingClientRect(),UNSPOKEN):''
  area.scrollTop=top
  return {text,ticket:rendering,top,real}
}
function offer(){
  screen=glance()
  narrate.hidden=!source||graphic()
  narrate.disabled=!screen.text
}
function applyLink(){
  if(!link.checked||kind!=='pdf'||!ready)return
  if(anchor){notice('Göz atarken müzik ve kitap sayfası değişmez.');return}
  const b=host.book()
  if(index+1<b.first||index+1>b.last)notice('Bu sayfa müzik eşlemesinin dışında.')
  else {notice();host.follow(index+1)}
}
function drawTrail(){
  const last=trail.at(-1),back=btn('docBack')
  // İlk ziyarette önceki yer ile kalınan yer aynıdır; iki düğme gösterilmez.
  back.hidden=!last||!!anchor&&!last.visit
  if(last){
    back.replaceChildren(icon('arrow-left'),'Sayfa '+(last.index+1))
    back.setAttribute('aria-label','Önceki yere dön: sayfa '+(last.index+1))
    drawIcons()
  }
  el('docPreview').textContent=anchor?'Göz atıyorsun · kaldığın yer: sayfa '+(anchor.index+1):''
  btn('docHere').hidden=btn('docHome').hidden=!anchor
  btn('docHits').hidden=!anchor||!finder.hasResults()
  trailBar.hidden=!anchor&&!last
  measure()
}

// Odaklı okuma: çubuklar akıştan çıkar, yerlerini aynı ölçüde iç boşluk alır.
// Metin ekranda ve kaydırma konumu yerinde kalır; yalnızca görünen alan büyür.
const focused=()=>dialog.hasAttribute('data-focus')
function measure(){
  dialog.style.setProperty('--bar-top',topBar.offsetHeight+'px')
  dialog.style.setProperty('--bar-bottom',bottomBar.offsetHeight+trailBar.offsetHeight+'px')
}
/** Durum değiştiyse `true`. */
function focusMode(on:boolean){
  if(on===focused())return false
  // Ölçü geçişten önce alınır; ara düzen kaydırmayı kırpmasın.
  if(on)measure()
  dialog.toggleAttribute('data-focus',on)
  // Gizlenen bir düğmede kalan odak metne döner; Escape ve ok tuşları çalışmaya devam eder.
  if(on)area.focus({preventScroll:true})
  el('docFocusState').textContent=on?'Odaklı okuma. Denetimler gizli. Geri getirmek için metne dokun veya Escape tuşuna bas.':
    dialog.open&&ready?'Denetimler gösteriliyor.':''
  return true
}
async function show(n:number,at=0,exact?:Stop){
  const doc=source
  if(!doc||!Number.isInteger(n)||n<0||n>=doc.count){number.value=String(index+1);return}
  const ticket=++rendering
  ready=false;lookout=undefined
  // Yükleme süresi ve göz atma okuma sayılmaz.
  statsChanged()
  clearTimeout(scrollTimer)
  if(!quoting.hidden||!footnote.hidden||!aloud.hidden)menu()
  // Yeni sayfa eskisinin yerini alınca odak boşa düşmesin.
  if(page.contains(document.activeElement))area.focus({preventScroll:true})
  clearHits()
  quotes.reset()
  notice()
  index=n;scroll=at
  if(!anchor&&seen?.index!==n)seen=undefined
  number.value=String(n+1);number.max=String(doc.count)
  btn('docPrev').disabled=n===0;btn('docNext').disabled=n===doc.count-1
  el('docCount').textContent='/ '+doc.count
  el('docReset').textContent=zoom+'%'
  el('docType').hidden=graphic()
  typeRoot.hidden=!paragraphs()
  finder.bound();drawTrail();notes.draw()
  const width=Math.max(160,Math.min(area.clientWidth-24,1000)*zoom/100)
  page.classList.toggle('graphic',graphic())
  page.style.width=graphic()?width+'px':''
  page.style.fontSize=18*zoom/100+'px'
  const paged=kind==='pdf'&&!flow.checked
  pdfView.visible(paged)
  page.textContent='Açılıyor…'
  try{
    // Kırpılan ve bölünen sayfa büyüdüğü için çizim de büyür; ekrandaki genişlik aynı kalır.
    const content=await doc.render(n,paged?width*pdfView.resolution():width,flow.checked)
    if(ticket!==rendering)return
    page.replaceChildren(paged?pdfView.apply(content):content)
    // Sonradan yerleşen görsel metni aşağı iter; sınır ondan sonra ölçülür.
    if(reflow())await Promise.allSettled(Array.from(page.querySelectorAll('img'),img=>img.decode()))
    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
    if(ticket!==rendering)return
    area.scrollTo(0,exact&&exact.layout===layout()?exact.top:at*span())
    ready=true
    statsChanged()
    remember();applyLink()
    sight();finder.bound()
    quotes.render()
    if(!search.hidden)highlight()
    contents.draw()
    shelve(doc)
  }catch{
    if(ticket!==rendering)return
    focusMode(false)
    page.replaceChildren()
    notice('Bu sayfa gösterilemedi. Başka bir sayfa veya dosya seç.')
    statsChanged()
  }
}
function shelve(doc:DocumentSource){
  const file=unshelved
  unshelved=undefined
  // Raf yazılamasa da belge açık kalır.
  try{if(file)rememberBook(file,key,doc.count)}catch{}
}
// Çizim sürerken piksel konumu anlamsızdır; boş düzen imzası oran ile geri yüklemeyi seçtirir.
const here=():Stop=>searchMoved()?lookout!.from:{index,scroll,top:area.scrollTop,layout:ready?layout():'',visit:!!anchor}
function push(stop:Stop){
  trail.push(stop)
  if(trail.length>30){trail.shift();visitStart=Math.max(0,visitStart-1)}
}
const valid=(n:number)=>!!source&&Number.isInteger(n)&&n>=0&&n<source.count
/** Sayfa numarasıyla atlama. Önizleme dışındaysa okuma konumu da taşınır. */
function jumpTo(n:number){
  if(!valid(n)){number.value=String(index+1);return}
  if(n===index)return
  if(!thumbs.hidden)menu()
  capture()
  push(here())
  void show(n)
}
/** Elle kaydırılmadıysa, aramanın sayfayı kaydırmadan önceki yeri okunan yerdir. */
function origin():Stop{
  capture()
  return here()
}
/** Arama sonucu veya ayraç ziyareti: gerçek konum ve müzik yerinde kalır.
    `from`: sonuca kaydırılacağı için aynı sayfa da önizleme sayılır. */
async function visit(n:number,from?:Stop){
  if(!valid(n)||!from&&n===index)return
  if(!from&&anchor?.index===n){home();return}
  capture()
  if(!anchor)glimpsed=visible(from?.top)
  const stop=!anchor&&from||here()
  const first=!anchor
  if(first){anchor=stop;visitStart=trail.length}
  push({...stop,visit:!first})
  await show(n)
}
function back(){
  capture()
  const stop=trail.pop()
  if(!stop)return
  menu() // Açık aramanın vurgusu geri yüklenen kaydırmayı değiştirmesin.
  if(!stop.visit)anchor=undefined
  if(stop.graphic)flow.checked=false
  void show(stop.index,stop.scroll,stop)
}
function home(){
  const stop=anchor
  if(!stop)return
  menu()
  anchor=undefined
  trail.length=Math.min(trail.length,visitStart)
  if(stop.graphic)flow.checked=false
  void show(stop.index,stop.scroll,stop)
}
/** Önizlenen sayfayı yeni okuma konumu yapar. Eski yer geçmişte kalır. */
function adopt(){
  const stop=anchor
  if(!stop)return
  // Okuma sınırı değişir; açık küçük resimler eski sınırı göstermesin.
  if(!thumbs.hidden)menu()
  anchor=lookout=seen=undefined
  // Yeni konum açık görünümde başlar; eski yere dönüş görünümü değiştirmez.
  trail=trail.slice(0,visitStart).concat({...stop,visit:false,graphic:false})
  capture();remember()
  statsChanged()
  notice()
  drawTrail();finder.bound();contents.draw();applyLink()
}
const headingMarks=()=>Array.from(page.querySelectorAll<HTMLElement>('[data-kita-heading]'))
/** Ekranda görülen veya üstte kalan başlık hedefleri; paneller kapalıymış gibi ölçülür.
    Sayfa hazır değilse veya işaret yoksa hiçbiri görülmüş sayılmaz. */
function visible(top=area.scrollTop){
  if(!ready)return new Set<string>()
  const limit=top+area.scrollHeight-span(),start=area.getBoundingClientRect().top-area.scrollTop
  return new Set(headingMarks().filter(node=>node.getBoundingClientRect().top-start<limit).map(node=>node.dataset.kitaHeading!))
}
/** PDF işaretleri başlıklar okunduktan sonraki çizimde oluşur. */
function remark(entries:OutlineEntry[]){
  if(remarked||anchor||!ready||headings.hidden)return
  const present=new Set(headingMarks().map(node=>node.dataset.kitaHeading))
  if(!entries.some(e=>e.index===index&&e.anchor&&!present.has(e.anchor)))return
  remarked=true
  capture() // Henüz yazılmamış son kaydırma yeniden çizimde kaybolmasın.
  void show(index,scroll,here())
}
/** Başlığa gitmek de göz atmadır: gerçek konum, arama sınırı ve müzik yerinde kalır. */
async function toHeading(entry:OutlineEntry){
  if(!valid(entry.index))return
  const from=origin()
  menu()
  const ticket=rendering+1
  await visit(entry.index,from)
  if(ticket!==rendering||!ready)return
  const target=entry.anchor?page.querySelector<HTMLElement>('[data-kita-heading="'+CSS.escape(entry.anchor)+'"]'):null
  if(!target){area.focus({preventScroll:true});return}
  area.scrollTop+=target.getBoundingClientRect().top-area.getBoundingClientRect().top-12
  target.tabIndex=-1
  target.focus({preventScroll:true})
  capture()
}
/** Alıntıya gitmek de göz atmadır. Seçim metin üzerinde durduğu için PDF metin görünümüne geçer. */
async function toQuote(n:number,id:string){
  if(!valid(n)||image())return
  const from=origin()
  menu()
  if(graphic()){from.graphic=true;flow.checked=true}
  const ticket=rendering+1
  await visit(n,from)
  if(ticket===rendering&&ready)quotes.reveal(id)
}
/** Not merkezinden gelen istek: yalnızca kaydın kendi belgesinde, konum taşınmadan. */
async function toRecord(target:Target){
  if(target.key!==key)notice('Seçtiğin dosya bu kaydın belgesi değil; kendi kaldığın yerinde açıldı.')
  else if(!valid(target.page))notice('Bu kayıt belgenin sayfa aralığında değil.')
  else if(target.quote)await toQuote(target.page,target.quote)
  else await visit(target.page,here())
}
/** Ayraç panelinde bu belgenin alıntı ve vurguları. */
function quoteRows():Node[]{
  const saved=readQuotes(key).filter(q=>q.page<(source?.count??0)).sort((a,b)=>a.page-b.page||a.start-b.start)
  if(!saved.length)return []
  const head=document.createElement('strong')
  head.textContent='Alıntılar ve vurgular'
  return [head,...saved.map(q=>entryButton(quoteEntry(key,q),()=>void toQuote(q.page,q.id)))]
}
// Görüntü PDF’de kırpma ve bölme. Ayar değişince aynı kaynak sayfası yeniden çizilir;
// göz atma, geçmiş ve kalınan yer değişmez.
const pdfView=createPdfView({changed:()=>{
  if(!source||!dialog.open)return
  capture()
  void show(index,scroll)
}})
const quotes=createQuotes({
  page,panel:quoting,
  // Okuyucunun kendi "metin yok" uyarısı belge metni değildir.
  context:()=>dialog.open&&ready&&key&&!graphic()&&!(page.firstElementChild&&placeholders.has(page.firstElementChild))?{key,index}:undefined,
  show:open=>{
    if(open)menu(quoting,true)
    else if(!quoting.hidden)menu(undefined,true)
  },
  changed:()=>notes.draw(),
  notice
})
const contents=createContents({
  source:()=>source,current:reading,
  seen:()=>anchor?glimpsed:visible(),
  loaded:remark,
  visit:entry=>void toHeading(entry)
})
const gallery=createThumbnails({
  source:()=>source,current:reading,
  // Küçük resimden gitmek de göz atmadır: gerçek konum, süre ve müzik yerinde kalır.
  visit:n=>{
    menu()
    area.focus({preventScroll:true})
    void visit(n)
  },
  close:()=>{menu();btn('docMenuButton').focus({preventScroll:true})}
})
/** Alt çubuktan sayfa değişince eski sayfayı gösteren küçük resim paneli kapanır. */
function turn(n:number){
  if(!thumbs.hidden)menu()
  void show(n)
}
let hits:HTMLElement[]=[],hit=-1
function clearHits(){
  for(const node of hits)node.replaceWith(document.createTextNode(node.textContent||''))
  if(hits.length)page.normalize()
  hits=[];hit=-1;el('docMatches').textContent=''
}
/** Görülen son karakterin satır altı, ekran koordinatında. */
function lineBottom(end:number){
  let left=(page.textContent??'').slice(0,end).trimEnd().length
  const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT)
  while(left>0&&walker.nextNode()){
    const node=walker.currentNode as Text
    if(left<=node.length){
      const range=document.createRange()
      range.setStart(node,left-1);range.setEnd(node,left)
      return range.getBoundingClientRect().bottom
    }
    left-=node.length
  }
}
/** Eşleşmeyi ortaya almak sınırın altındaki satırları açmasın; okunan yerden (`floor`) geriye itilmez. */
function rein(floor:number){
  const end=reach(),bottom=end<Infinity?lineBottom(end):undefined
  if(bottom===undefined)return
  const over=area.getBoundingClientRect().bottom-bottom
  if(over>0&&area.scrollTop>floor)area.scrollTop=Math.max(floor,area.scrollTop-over)
}
/** Arama görünümü kaydırdıysa okunan yere döner. */
function rewind(){
  if(searchMoved())area.scrollTop=lookout!.from.top
  lookout=undefined
}
function advance(){
  if(!hits.length)return
  hits[hit]?.removeAttribute('aria-current')
  hit=(hit+1)%hits.length
  hits[hit].setAttribute('aria-current','true')
  const from=origin()
  hits[hit].scrollIntoView({block:'center'})
  rein(from.top)
  lookout={from,landed:area.scrollTop}
  el('docMatches').textContent=(hit+1)+' / '+hits.length
}
function highlight(){
  clearHits()
  const pattern=matcher(query.value),limit=reach()
  let passed=0
  // Arama işaretleri düğümleri böler veya birleştirir; vurgu aralıkları her seferinde yeniden kurulur.
  if(!pattern||!ready){quotes.render();return}
  const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT)
  const nodes:Node[]=[]
  while(walker.nextNode())nodes.push(walker.currentNode)
  for(const node of nodes){
    const value=node.textContent||'',frag=document.createDocumentFragment()
    let last=0
    for(const match of fold(value).matchAll(pattern)){
      if(passed+match.index+match[0].length>limit)break
      const mark=document.createElement('mark')
      mark.textContent=value.slice(match.index,match.index+match[0].length)
      hits.push(mark)
      frag.append(value.slice(last,match.index),mark)
      last=match.index+match[0].length
      if(hits.length>=500)break
    }
    if(last){frag.append(value.slice(last));node.parentNode?.replaceChild(frag,node)}
    passed+=value.length
    if(hits.length>=500||passed>=limit)break
  }
  el('docMatches').textContent='0'
  quotes.render()
  advance()
}
const finder=createSearch({
  source:()=>source,limit:reading,term:()=>query.value,prefix,
  scopeChanged:()=>{
    if(!ready)return
    rewind();highlight()
  },
  visit:async n=>{
    const from=origin()
    menu()
    await visit(n,from)
    highlight()
  }
})
const notes=createNotes({
  data:()=>pins,page:()=>index,count:()=>source?.count??0,
  track:()=>{const s=host.status();return {title:s.name,artist:s.artist}},
  scene:n=>{
    const b=host.book()
    return link.checked&&kind==='pdf'&&n+1>=b.first&&n+1<=b.last?host.scene(n+1):undefined
  },
  save:remember,visit:n=>void visit(n),show:menu,extra:quoteRows
})
const footnotes=createFootnotes({page,panel:footnote,show:()=>menu(footnote),close:()=>{if(!footnote.hidden)menu()}})
const narration=createNarration({panel:aloud,close:()=>{
  if(aloud.hidden)return
  menu()
  btn('docMenuButton').focus({preventScroll:true})
}})
// Yazı ve paragraf ayarı metni yeniden akıtır; konum oranla korunur. Çizim sürerken yeni düzen zaten uygulanır.
const typography=createTypography({root:typeRoot,dialog,font:look.font,before:()=>capture(),
  after:()=>{if(ready&&dialog.open)void show(index,scroll)}})
async function fingerprint(file:File){
  const sample=new Blob([String(file.size),file.slice(0,65536),file.slice(-65536)])
  const hash=await crypto.subtle.digest('SHA-256',await sample.arrayBuffer())
  return 'reader-v1-'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function openDocument(file:File,player:ReaderHost,target?:Target){
  const ticket=++revision
  dispose();host=player
  menu();notice()
  dialog.dataset.tone=tone.value=localStorage.getItem('reader-tone')||'auto'
  kind=extension(file)
  el('docName').textContent=file.name
  el('docKind').textContent=kind.slice(0,14).toUpperCase()
  el('docIcon').replaceChildren(icon(fileIcon(kind)))
  btn('docMenuButton').setAttribute('aria-label','Belge menüsü: '+file.name)
  drawIcons()
  link.checked=flow.checked=false
  for(const name of looks){
    const saved=localStorage.getItem('reader-'+name)
    look[name].value=Array.from(look[name].options).some(o=>o.value===saved)?saved!:look[name].dataset.default!
    dialog.dataset[name]=look[name].value
  }
  typography.sync()
  const book=host.book()
  el('docLinkTitle').textContent=book.timed?'Eşleme için otomatik sayfayı kapat':book.title+' ile sayfayı eşle'
  link.hidden=link.disabled=book.timed
  zoom=100;index=0;scroll=0
  page.textContent='Açılıyor…'
  number.value='';el('docCount').textContent=''
  controls()
  // Tarayıcı ilk düğmeyi seçili gösterir; odak pencerenin kendisinde kalsın.
  if(!dialog.open){dialog.showModal();dialog.focus({preventScroll:true})}
  musicTimer=window.setInterval(music,750);music()
  try{
    const id=await fingerprint(file)
    if(ticket!==revision)return
    const opened=await readDocument(file)
    if(ticket!==revision){opened.dispose();return}
    source=opened;key=id
    if(kind==='pdf')pdfView.open(key)
    if(!opened.count)throw Error('Belgede okunabilir sayfa yok.')
    const saved=parseProgress(localStorage.getItem(key))
    if(saved.index<opened.count)index=saved.index
    scroll=saved.scroll
    pins={marks:saved.marks,notes:saved.notes}
    controls(opened)
    finder.ready()
    unshelved=file
    await show(index,scroll)
    if(target&&ticket===revision)await toRecord(target)
  }catch(e){
    if(ticket!==revision)return
    page.replaceChildren()
    notice(e instanceof Error&&/[çğıöşü]/i.test(e.message)?e.message:'Bu dosya açılamadı. Türü ve içeriğini kontrol et.')
  }
}
area.onscroll=()=>{clearTimeout(scrollTimer);scrollTimer=window.setTimeout(()=>capture(true),200)}
// Kapanış olayı bir kare sonra gelir; o arada yeni belge açıldıysa ona dokunulmaz.
dialog.onclose=()=>{if(dialog.open)return;revision++;dispose();notice()}
dialog.oncancel=e=>{
  // Escape önce açık paneli, sonra odaklı okumayı, en son belgeyi kapatır.
  if(dismiss()||focusMode(false))e.preventDefault()
  else capture()
}
/** Android geri tuşu dialog olaylarına ulaşmaz; aynı sıra buradan işler. */
export function stepBack(){
  if(!dialog.open||dismiss()||focusMode(false))return
  capture();dialog.close()
}
const panelOpen=()=>panels.some(([panel])=>!panel.hidden)
const selecting=()=>getSelection()?.isCollapsed===false
// Dokunuşun başı: sürükleme, uzun basma, seçim ve panel kapatma tek dokunuş sayılmaz.
let press:{x:number,y:number,time:number,blocked:boolean}|undefined,tapped=false
area.onpointerdown=e=>{
  if(!e.isPrimary){if(press)press.blocked=true;return}
  press={x:e.clientX,y:e.clientY,time:e.timeStamp,blocked:e.button!==0||panelOpen()||selecting()}
}
area.oncontextmenu=()=>{if(press)press.blocked=true}
area.onpointercancel=()=>{press=undefined}
area.onclick=e=>{
  const start=press
  press=undefined
  // Metne dokunmak menüleri ve dipnotu kapatır. Arama, not taslağı ve sesli okuma açık kalır.
  // Dipnot işaretine dokunuş buraya ulaşmaz.
  if(!actions.hidden||!prefs.hidden||!marks.hidden||!headings.hidden||!thumbs.hidden||!footnote.hidden){menu();return}
  // Çift tıklayıp sözcük seçmek ilk tıklamanın geçişini geri alır.
  if(e.detail>1){
    if(tapped)focusMode(!focused())
    tapped=false
    return
  }
  tapped=false
  if(!ready||panelOpen()||start?.blocked||selecting())return
  if(start&&(Math.hypot(e.clientX-start.x,e.clientY-start.y)>10||e.timeStamp-start.time>450))return
  // Bağlantı, denetim ve kaydırma çubuğu kendi işini yapar.
  const target=e.target as Element
  if(target.closest('a,button,input,select,textarea,label,summary,audio,video')||target===area&&e.offsetX>=area.clientWidth)return
  tapped=focusMode(!focused())
}
btn('docContentsOpen').onclick=e=>{
  menu(headings)
  headings.focus({preventScroll:true})
  contents.open()
  if(!e.detail)contents.focus()
}
window.addEventListener('pagehide',()=>capture())
btn('docClose').onclick=()=>{capture();dialog.close()}
btn('docThumbsOpen').onclick=()=>menu(thumbs) // Odağı panel kendisi alır.
narrate.onclick=e=>{
  // Menü açıkken sayfa veya kaydırma değiştiyse eski ekran okunmaz.
  // Aramayı kapatan menü kalınan yere kendisi dönmüş olabilir; o ekran zaten ölçüldü.
  const view=screen.ticket===rendering&&[screen.top,screen.real].includes(area.scrollTop)?screen:glance()
  if(!view.text)return
  // Aramanın götürdüğü yerden dönülür; ekranda okunan metin durur.
  rewind()
  menu(aloud)
  narration.open(view.text)
  if(e.detail)btn('docMenuButton').focus({preventScroll:true})
  else focusStart()
}
/** Sesler gelene kadar Başlat düğmesi kapalıdır; odak o sırada panelde bekler. */
const startable=new MutationObserver(()=>{
  const start=btn('narrToggle')
  if(start.disabled)return
  startable.disconnect()
  // Okur bu arada başka denetime geçtiyse odak ondan alınmaz.
  if(document.activeElement===aloud)start.focus({preventScroll:true})
})
function focusStart(){
  const start=btn('narrToggle')
  if(!start.disabled){start.focus({preventScroll:true});return}
  aloud.tabIndex=-1
  aloud.focus({preventScroll:true})
  startable.observe(start,{attributeFilter:['disabled']})
}
btn('docNext').onclick=()=>turn(index+1)
btn('docPrev').onclick=()=>turn(index-1)
el('docJump').onsubmit=e=>{e.preventDefault();jumpTo(number.valueAsNumber-1);number.blur()}
number.onchange=()=>{if(number.valueAsNumber!==index+1)jumpTo(number.valueAsNumber-1)}
btn('docMenuButton').onclick=e=>toggle(actions,e)
btn('docOpen').addEventListener('click',()=>menu()) // Dosya seçiciyi ana uygulama açar.
btn('docMark').onclick=e=>{
  if(notes.editing()){notes.close();return}
  notes.draw();toggle(marks,e)
}
btn('docBack').onclick=back
btn('docHome').onclick=home
btn('docHere').onclick=adopt
btn('docHits').onclick=()=>menu(search)
btn('docPrefs').onclick=e=>toggle(prefs,e)
btn('docFind').onclick=()=>{
  const open=search.hidden
  if(open){sight(true);finder.reopen()}
  menu(open?search:undefined)
  if(!open)return
  query.focus()
  if(kind==='pdf'&&!flow.checked){capture();flow.checked=true;void show(index,scroll)}
}
query.oninput=()=>{rewind();finder.clear();highlight()}
el('docSearch').onsubmit=e=>{e.preventDefault();advance()}
for(const name of looks)look[name].onchange=()=>{
  capture()
  dialog.dataset[name]=look[name].value
  localStorage.setItem('reader-'+name,look[name].value)
  void show(index,scroll)
}
tone.onchange=()=>{dialog.dataset.tone=tone.value;localStorage.setItem('reader-tone',tone.value)}
/** Belge menüsünde seçim yapılınca metin yeniden öne gelir. */
function chosen(){menu();btn('docMenuButton').focus({preventScroll:true})}
flow.onchange=()=>{capture();chosen();void show(index,scroll)}
link.onchange=()=>{chosen();notice();applyLink()}
function forget(everything:boolean,message:string){
  if(everything){
    try{writeQuotes(key,[])}
    catch{notice('Alıntılar silinemedi. Hiçbir kayıt değiştirilmedi.');return}
    pins={marks:[],notes:{}}
    quotes.reset()
  }
  capture()
  forgotten=true
  // Sayfa düzeni de unutulur; düzenlenmiş çizim yenilenir.
  const arranged=!!pdfView.signature(),previewing=!!anchor
  pdfView.forget()
  home() // Önizlemedeyken unutmak spoiler sınırını ileri taşımasın.
  if(arranged&&!previewing&&kind==='pdf'&&!flow.checked)void show(index,scroll)
  trail=[]
  remember();notes.draw();drawTrail();finder.bound();contents.draw()
  chosen()
  quotes.render()
  notice(message)
}
btn('docForget').onclick=()=>{
  const quoted=readQuotes(key).length
  if(!pins.marks.length&&!quoted){forget(true,'Konum silindi. Bu açılışta konum kaydedilmeyecek.');return}
  const noted=Object.keys(pins.notes).length
  el('docForgetCount').textContent=[pins.marks.length&&pins.marks.length+' ayraç'+(noted?', '+noted+' notlu':''),
    quoted&&quoted+' alıntı veya vurgu'].filter(Boolean).join(' · ')+' var. Neyi unutayım?'
  btn('docForgetAll').textContent=quoted?'Tüm kayıtları da sil':'Ayraç ve notları da sil'
  forgetAsk.hidden=false
  forgetAsk.scrollIntoView({block:'nearest'})
}
btn('docForgetPlace').onclick=()=>forget(false,'Konum silindi. Ayraçlar, notlar ve alıntılar duruyor.')
btn('docForgetAll').onclick=()=>forget(true,'Konum, ayraçlar, notlar ve alıntılar silindi. Bu açılışta konum kaydedilmeyecek.')
btn('docForgetCancel').onclick=()=>{forgetAsk.hidden=true}
btn('docMusic').onclick=()=>{host.music();music();setTimeout(()=>notice(host.status().error),400)}
function resize(value:number){
  capture();zoom=Math.max(60,Math.min(240,value));void show(index,scroll)
}
btn('docMinus').onclick=()=>resize(zoom-10)
btn('docPlus').onclick=()=>resize(zoom+10)
btn('docReset').onclick=()=>resize(100)
let lastWidth=window.innerWidth
window.addEventListener('resize',()=>{
  if(focused())measure()
  if(lastWidth===window.innerWidth)return
  lastWidth=window.innerWidth
  clearTimeout(resizeTimer)
  if(dialog.open&&graphic())resizeTimer=window.setTimeout(()=>void show(index,scroll),180)
})
dialog.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(dismiss()||focusMode(false))e.preventDefault();return}
  // Sekme ile gezinen klavye kullanıcısı denetimleri geri alır.
  if(e.key==='Tab'){focusMode(false);return}
  if(e.key==='Enter'&&e.target===area){
    e.preventDefault()
    if(focused()||ready&&!panelOpen())focusMode(!focused())
    return
  }
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement)return
  if(!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&area.scrollWidth<=area.clientWidth&&thumbs.hidden&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
    e.preventDefault();void show(index+(e.key==='ArrowLeft'?-1:1))
  }
  if((e.ctrlKey||e.metaKey)&&e.key==='f'){e.preventDefault();btn('docFind').click()}
})
// Yalnızca görünür biçimde okunan gerçek sayfa sayılır: yükleme, göz atma ve açık panel sayılmaz.
initReadingStats(()=>dialog.open&&ready&&key&&!anchor&&!covered()?key:undefined)
