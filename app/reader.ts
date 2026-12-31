import {readDocument,extension,type DocumentSource} from './formats.ts'
import {fold,matcher} from './reader-text.ts'
import {parseProgress,packProgress,type Note,type SceneContext} from './reader-store.ts'
import {createSearch} from './reader-search.ts'
import {createNotes} from './reader-notes.ts'
import {icon,drawIcons,fileIcon} from './reader-icons.ts'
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
const prefs=el('docOptions'),search=el('docFinder'),marks=el('docMarks'),editor=el('docEditor'),actions=el('docMenu')
// Aynı anda tek panel açık kalır; her biri onu açan düğmeye bağlıdır.
const panels:[HTMLElement,HTMLButtonElement][]=[[actions,btn('docMenuButton')],[prefs,btn('docPrefs')],[search,btn('docFind')],[marks,btn('docMark')],[editor,btn('docMark')]]
const trailBar=el('docTrail'),forgetAsk=el('docForgetAsk')
const looks=['font','leading','width'] as const
const look={font:el<HTMLSelectElement>('docFont'),leading:el<HTMLSelectElement>('docLeading'),width:el<HTMLSelectElement>('docWidth')}
const notice=(s='')=>{el('docNotice').textContent=s;el('docNotice').hidden=!s}
let revision=0,rendering=0,zoom=100,kind='',key='',index=0,scroll=0,ready=false
let source:DocumentSource|undefined,host:ReaderHost
let pins:{marks:number[],notes:Record<string,Note>}={marks:[],notes:{}}
let musicTimer=0,scrollTimer=0,resizeTimer=0
/** Geçmişteki bir yer. `visit`: oraya dönmek önizlemeyi sürdürür, gerçek konumu taşımaz. */
type Stop={index:number,scroll:number,top:number,layout:string,visit:boolean}
// `anchor` doluyken ekrandaki sayfa yalnızca önizlemedir; kayıtlı gerçek konum odur.
let anchor:Stop|undefined,trail:Stop[]=[],visitStart=0,forgotten=false
// Sayfa içi arama kaydırmadan önceki yer ve aramanın getirdiği nokta.
let lookout:{from:Stop,landed:number}|undefined
const image=()=>['cbz','png','jpg','jpeg','gif','webp'].includes(kind)
const graphic=()=>kind==='pdf'&&!flow.checked||image()
const reading=()=>anchor?.index??index
// Kaydırma oranı geçici paneller kapalıymış gibi ölçülür; geçmiş çubuğu veya arama açıkken konum kaymaz.
const span=()=>Math.max(1,[trailBar,actions,search,prefs,marks,editor,el('docNotice')]
  .reduce((height,panel)=>height-panel.offsetHeight,area.scrollHeight-area.clientHeight))
const layout=()=>[zoom,area.clientWidth,flow.checked,...looks.map(name=>look[name].value)].join()
function remember(){
  if(!key)return
  try{
    const value=packProgress(forgotten?undefined:anchor??{index,scroll},pins.marks,pins.notes)
    if(value)localStorage.setItem(key,value)
    else localStorage.removeItem(key)
  }catch{notice('Konum ve ayraçlar bu cihazda kaydedilemedi.')}
}
function capture(){
  if(!ready||!dialog.open)return
  scroll=Math.min(1,area.scrollTop/span())
  remember()
}
function dispose(){
  clearTimeout(scrollTimer);clearTimeout(resizeTimer);clearInterval(musicTimer)
  capture()
  ready=false;rendering++;key=''
  source?.dispose();source=undefined
  anchor=lookout=undefined;trail=[];visitStart=0;forgotten=false
  pins={marks:[],notes:{}}
  clearHits()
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
function menu(target?:HTMLElement){
  for(const [panel] of panels)panel.hidden=panel!==target
  for(const [panel,opener] of panels)if(panel!==editor)
    opener.setAttribute('aria-expanded',String(panel===target||panel===marks&&target===editor))
  forgetAsk.hidden=true
  if(search.hidden)clearHits()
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
  open[1].focus({preventScroll:true})
  return true
}
/** Belgede işe yaramayan denetimler gizlenir; kısayollar için ayrıca kapatılır. */
function controls(doc?:DocumentSource){
  const enable=(id:string,on:boolean)=>{btn(id).hidden=btn(id).disabled=!on}
  enable('docFind',!!doc&&!image())
  for(const id of ['docPrefs','docMark','docForget'])enable(id,!!doc)
  el('docPager').hidden=!doc||doc.count<2
  el('pdfTextLabel').hidden=el('docLinkLabel').hidden=!doc||kind!=='pdf'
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
}
async function show(n:number,at=0,exact?:Stop){
  const doc=source
  if(!doc||!Number.isInteger(n)||n<0||n>=doc.count){number.value=String(index+1);return}
  const ticket=++rendering
  ready=false;lookout=undefined
  clearTimeout(scrollTimer)
  clearHits()
  notice()
  index=n;scroll=at
  number.value=String(n+1);number.max=String(doc.count)
  btn('docPrev').disabled=n===0;btn('docNext').disabled=n===doc.count-1
  el('docCount').textContent='/ '+doc.count
  el('docReset').textContent=zoom+'%'
  el('docType').hidden=graphic()
  finder.bound();drawTrail();notes.draw()
  const width=Math.max(160,Math.min(area.clientWidth-24,1000)*zoom/100)
  page.classList.toggle('graphic',graphic())
  page.style.width=graphic()?width+'px':''
  page.style.fontSize=18*zoom/100+'px'
  page.textContent='Açılıyor…'
  try{
    const content=await doc.render(n,width,flow.checked)
    if(ticket!==rendering)return
    page.replaceChildren(content)
    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
    if(ticket!==rendering)return
    area.scrollTo(0,exact&&exact.layout===layout()?exact.top:at*span())
    ready=true
    remember();applyLink()
    if(!search.hidden)highlight()
  }catch{
    if(ticket!==rendering)return
    page.replaceChildren()
    notice('Bu sayfa gösterilemedi. Başka bir sayfa veya dosya seç.')
  }
}
// Çizim sürerken piksel konumu anlamsızdır; boş düzen imzası oran ile geri yüklemeyi seçtirir.
const here=():Stop=>({index,scroll,top:area.scrollTop,layout:ready?layout():'',visit:!!anchor})
function push(stop:Stop){
  trail.push(stop)
  if(trail.length>30){trail.shift();visitStart=Math.max(0,visitStart-1)}
}
const valid=(n:number)=>!!source&&Number.isInteger(n)&&n>=0&&n<source.count
/** Sayfa numarasıyla atlama. Önizleme dışındaysa okuma konumu da taşınır. */
function jumpTo(n:number){
  if(!valid(n)){number.value=String(index+1);return}
  if(n===index)return
  capture()
  push(here())
  void show(n)
}
/** Elle kaydırılmadıysa, aramanın sayfayı kaydırmadan önceki yeri okunan yerdir. */
function origin():Stop{
  if(lookout&&Math.abs(area.scrollTop-lookout.landed)<=2)return lookout.from
  capture()
  return here()
}
/** Arama sonucu veya ayraç ziyareti: gerçek konum ve müzik yerinde kalır.
    `from`: sonuca kaydırılacağı için aynı sayfa da önizleme sayılır. */
async function visit(n:number,from?:Stop){
  if(!valid(n)||!from&&n===index)return
  if(!from&&anchor?.index===n){home();return}
  capture()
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
  void show(stop.index,stop.scroll,stop)
}
function home(){
  const stop=anchor
  if(!stop)return
  menu()
  anchor=undefined
  trail.length=Math.min(trail.length,visitStart)
  void show(stop.index,stop.scroll,stop)
}
/** Önizlenen sayfayı yeni okuma konumu yapar. Eski yer geçmişte kalır. */
function adopt(){
  const stop=anchor
  if(!stop)return
  anchor=undefined
  trail=trail.slice(0,visitStart).concat({...stop,visit:false})
  capture();remember()
  notice()
  drawTrail();finder.bound();applyLink()
}
let hits:HTMLElement[]=[],hit=-1
function clearHits(){
  for(const node of hits)node.replaceWith(document.createTextNode(node.textContent||''))
  if(hits.length)page.normalize()
  hits=[];hit=-1;el('docMatches').textContent=''
}
function advance(){
  if(!hits.length)return
  hits[hit]?.removeAttribute('aria-current')
  hit=(hit+1)%hits.length
  hits[hit].setAttribute('aria-current','true')
  const from=origin()
  hits[hit].scrollIntoView({block:'center'})
  lookout={from,landed:area.scrollTop}
  el('docMatches').textContent=(hit+1)+' / '+hits.length
}
function highlight(){
  clearHits()
  const pattern=matcher(query.value)
  if(!pattern||!ready)return
  const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT)
  const nodes:Node[]=[]
  while(walker.nextNode())nodes.push(walker.currentNode)
  for(const node of nodes){
    const value=node.textContent||'',frag=document.createDocumentFragment()
    let last=0
    for(const match of fold(value).matchAll(pattern)){
      const mark=document.createElement('mark')
      mark.textContent=value.slice(match.index,match.index+match[0].length)
      hits.push(mark)
      frag.append(value.slice(last,match.index),mark)
      last=match.index+match[0].length
      if(hits.length>=500)break
    }
    if(last){frag.append(value.slice(last));node.parentNode?.replaceChild(frag,node)}
    if(hits.length>=500)break
  }
  el('docMatches').textContent='0'
  advance()
}
const finder=createSearch({
  source:()=>source,limit:reading,term:()=>query.value,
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
  save:remember,visit:n=>void visit(n),show:menu
})
async function fingerprint(file:File){
  const sample=new Blob([String(file.size),file.slice(0,65536),file.slice(-65536)])
  const hash=await crypto.subtle.digest('SHA-256',await sample.arrayBuffer())
  return 'reader-v1-'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function openDocument(file:File,player:ReaderHost){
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
    if(!opened.count)throw Error('Belgede okunabilir sayfa yok.')
    const saved=parseProgress(localStorage.getItem(key))
    if(saved.index<opened.count)index=saved.index
    scroll=saved.scroll
    pins={marks:saved.marks,notes:saved.notes}
    controls(opened)
    finder.ready()
    await show(index,scroll)
  }catch(e){
    if(ticket!==revision)return
    page.replaceChildren()
    notice(e instanceof Error&&/[çğıöşü]/i.test(e.message)?e.message:'Bu dosya açılamadı. Türü ve içeriğini kontrol et.')
  }
}
area.onscroll=()=>{clearTimeout(scrollTimer);scrollTimer=window.setTimeout(capture,200)}
dialog.onclose=()=>{revision++;dispose();notice()}
dialog.oncancel=e=>{
  // Escape önce açık paneli, sonra belgeyi kapatır.
  if(dismiss())e.preventDefault()
  else capture()
}
/** Android geri tuşu dialog olaylarına ulaşmaz; aynı sıra buradan işler. */
export function stepBack(){
  if(!dialog.open||dismiss())return
  capture();dialog.close()
}
// Metne dokunmak menüleri kapatır. Arama ve not taslağı açık kalır.
area.onclick=()=>{if(!actions.hidden||!prefs.hidden||!marks.hidden)menu()}
window.addEventListener('pagehide',capture)
btn('docClose').onclick=()=>{capture();dialog.close()}
btn('docNext').onclick=()=>void show(index+1)
btn('docPrev').onclick=()=>void show(index-1)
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
  if(open)finder.reopen()
  menu(open?search:undefined)
  if(!open)return
  query.focus()
  if(kind==='pdf'&&!flow.checked){capture();flow.checked=true;void show(index,scroll)}
}
query.oninput=()=>{finder.clear();highlight()}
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
  if(everything)pins={marks:[],notes:{}}
  forgotten=true
  home() // Önizlemedeyken unutmak spoiler sınırını ileri taşımasın.
  trail=[]
  remember();notes.draw();drawTrail();finder.bound()
  chosen()
  notice(message)
}
btn('docForget').onclick=()=>{
  if(!pins.marks.length){forget(true,'Konum silindi. Bu açılışta konum kaydedilmeyecek.');return}
  const noted=Object.keys(pins.notes).length
  el('docForgetCount').textContent=pins.marks.length+' ayraç'+(noted?', '+noted+' notlu':'')+' var. Neyi unutayım?'
  forgetAsk.hidden=false
  forgetAsk.scrollIntoView({block:'nearest'})
}
btn('docForgetPlace').onclick=()=>forget(false,'Konum silindi. Ayraçlar ve notlar duruyor.')
btn('docForgetAll').onclick=()=>forget(true,'Konum, ayraçlar ve notlar silindi. Bu açılışta konum kaydedilmeyecek.')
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
  if(lastWidth===window.innerWidth)return
  lastWidth=window.innerWidth
  clearTimeout(resizeTimer)
  if(dialog.open&&graphic())resizeTimer=window.setTimeout(()=>void show(index,scroll),180)
})
dialog.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(dismiss())e.preventDefault();return}
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||e.target instanceof HTMLTextAreaElement)return
  if(!e.altKey&&!e.metaKey&&!e.ctrlKey&&area.scrollWidth<=area.clientWidth&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
    e.preventDefault();void show(index+(e.key==='ArrowLeft'?-1:1))
  }
  if((e.ctrlKey||e.metaKey)&&e.key==='f'){e.preventDefault();btn('docFind').click()}
})
