import {readDocument,extension,type DocumentSource} from './formats.ts'
export type ReaderHost={
  book:()=>{title:string,first:number,last:number,timed:boolean}
  follow:(page:number)=>void
  music:()=>void
  status:()=>{playing:boolean,manual:boolean,name:string,provider:string,error:string}
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const input=(id:string)=>el<HTMLInputElement>(id)
const btn=(id:string)=>el<HTMLButtonElement>(id)
const dialog=el<HTMLDialogElement>('viewer'),area=el('docScroll'),page=el('docPage'),number=input('docNumber')
const flow=input('pdfText'),link=input('docLink'),query=input('docQuery'),tone=el<HTMLSelectElement>('docTone')
const prefs=el('docOptions'),search=el('docSearch'),marks=el('docMarks')
const notice=(s='')=>{el('docNotice').textContent=s;el('docNotice').hidden=!s}
let revision=0,rendering=0,zoom=100,kind='',key='',index=0,scroll=0,ready=false
let source:DocumentSource|undefined,host:ReaderHost,bookmarks:number[]=[]
let musicTimer=0,scrollTimer=0,resizeTimer=0
const image=()=>['cbz','png','jpg','jpeg','gif','webp'].includes(kind)
const graphic=()=>kind==='pdf'&&!flow.checked||image()
function remember(){
  if(!key)return
  try{localStorage.setItem(key,JSON.stringify({index,scroll,marks:bookmarks}))}catch{notice('Konum bu cihazda kaydedilemedi.')}
}
function capture(){
  if(!ready||!dialog.open)return
  scroll=area.scrollTop/Math.max(1,area.scrollHeight-area.clientHeight)
  remember()
}
function dispose(){
  clearTimeout(scrollTimer);clearTimeout(resizeTimer);clearInterval(musicTimer)
  capture()
  ready=false;rendering++;key=''
  source?.dispose();source=undefined
  clearHits()
  page.replaceChildren()
  el('docName').textContent=''
  query.value=''
  marks.replaceChildren()
}
function music(){
  const s=host.status(),play=btn('docMusic')
  const label=(s.manual?'Aç':s.playing?'Duraklat':'Çal')+' · '+s.name+' · '+s.provider
  play.title=label
  play.setAttribute('aria-label',label)
  play.setAttribute('aria-pressed',String(s.playing))
}
function menu(target?:HTMLElement){
  for(const item of [prefs,search,marks])item.hidden=item!==target
  if(!search.hidden)query.focus()
  else clearHits()
}
function applyLink(){
  if(!link.checked||kind!=='pdf'||!ready)return
  const b=host.book()
  if(index+1<b.first||index+1>b.last)notice('Bu sayfa müzik eşlemesinin dışında.')
  else {notice();host.follow(index+1)}
}
function markState(){
  const active=bookmarks.includes(index)
  btn('docMark').setAttribute('aria-pressed',String(active))
  btn('docMark').title=active?'Ayracı kaldır':'Ayraç ekle'
  btn('docMark').setAttribute('aria-label',btn('docMark').title)
  marks.replaceChildren()
  if(!bookmarks.length)marks.textContent='Henüz ayraç yok.'
  for(const n of bookmarks){
    const button=document.createElement('button')
    button.textContent='Sayfa '+(n+1)
    button.onclick=()=>{menu();void show(n)}
    marks.append(button)
  }
}
async function show(n:number,at=0){
  const doc=source
  if(!doc||!Number.isInteger(n)||n<0||n>=doc.count){number.value=String(index+1);return}
  const ticket=++rendering
  ready=false
  clearTimeout(scrollTimer)
  clearHits()
  notice()
  index=n;scroll=at
  number.value=String(n+1);number.max=String(doc.count)
  btn('docPrev').disabled=n===0;btn('docNext').disabled=n===doc.count-1
  el('docCount').textContent='/ '+doc.count
  el('docReset').textContent=zoom+'%'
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
    area.scrollTo(0,at*Math.max(0,area.scrollHeight-area.clientHeight))
    ready=true
    remember();markState();applyLink()
    if(!search.hidden)highlight()
  }catch{
    if(ticket!==rendering)return
    page.replaceChildren()
    notice('Bu sayfa gösterilemedi. Başka bir sayfa veya dosya seç.')
  }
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
  hits[hit].scrollIntoView({block:'center'})
  el('docMatches').textContent=(hit+1)+' / '+hits.length
}
function highlight(){
  clearHits()
  const term=query.value.trim()
  if(!term||!ready)return
  const pattern=new RegExp(term.toLocaleLowerCase('tr').replace(/[.*+?^$(){}|[\]\\]/g,'\\$&'),'giu')
  const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT)
  const nodes:Node[]=[]
  while(walker.nextNode())nodes.push(walker.currentNode)
  for(const node of nodes){
    const value=node.textContent||'',frag=document.createDocumentFragment()
    let last=0
    for(const match of value.toLocaleLowerCase('tr').matchAll(pattern)){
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
  link.checked=flow.checked=false
  const book=host.book()
  el('docLinkTitle').textContent=book.timed?'Eşleme için otomatik sayfayı kapat':book.title+' ile sayfayı eşle'
  link.disabled=book.timed
  el('docLinkLabel').hidden=el('pdfTextLabel').hidden=kind!=='pdf'
  zoom=100;index=0;scroll=0;bookmarks=[]
  page.textContent='Açılıyor…'
  number.value='';el('docCount').textContent=''
  for(const id of ['docPrev','docNext','docMark','docMarked','docFind','docPrefs','docNumber'])btn(id).disabled=true
  if(!dialog.open)dialog.showModal()
  musicTimer=window.setInterval(music,750);music()
  try{
    const id=await fingerprint(file)
    if(ticket!==revision)return
    const opened=await readDocument(file)
    if(ticket!==revision){opened.dispose();return}
    source=opened;key=id
    if(!opened.count)throw Error('Belgede okunabilir sayfa yok.')
    try{
      const p=JSON.parse(localStorage.getItem(key)||'{}')
      const valid=(n:number)=>Number.isInteger(n)&&n>=0&&n<opened.count
      if(valid(p.index))index=p.index
      if(p.scroll>0&&p.scroll<=1)scroll=p.scroll
      if(Array.isArray(p.marks))bookmarks=p.marks.filter(valid)
    }catch{/* Ignore incomplete progress. */}
    for(const id of ['docMark','docMarked','docFind','docPrefs','docNumber'])btn(id).disabled=false
    btn('docFind').disabled=image()
    await show(index,scroll)
  }catch(e){
    if(ticket!==revision)return
    page.replaceChildren()
    notice(e instanceof Error&&/[çğıöşü]/i.test(e.message)?e.message:'Bu dosya açılamadı. Türü ve içeriğini kontrol et.')
  }
}
area.onscroll=()=>{clearTimeout(scrollTimer);scrollTimer=window.setTimeout(capture,200)}
dialog.onclose=()=>{revision++;dispose();notice()}
dialog.oncancel=capture
window.addEventListener('pagehide',capture)
btn('docClose').onclick=()=>{capture();dialog.close()}
btn('docNext').onclick=()=>void show(index+1)
btn('docPrev').onclick=()=>void show(index-1)
el('docJump').onsubmit=e=>{e.preventDefault();void show(number.valueAsNumber-1);number.blur()}
number.onchange=()=>{if(number.valueAsNumber!==index+1)void show(number.valueAsNumber-1)}
btn('docMark').onclick=()=>{
  bookmarks=bookmarks.includes(index)?bookmarks.filter(n=>n!==index):[...bookmarks,index].sort((a,b)=>a-b)
  markState();remember()
}
btn('docMarked').onclick=()=>menu(marks.hidden?marks:undefined)
btn('docPrefs').onclick=()=>menu(prefs.hidden?prefs:undefined)
btn('docFind').onclick=()=>{
  menu(search.hidden?search:undefined)
  if(!search.hidden&&kind==='pdf'&&!flow.checked){flow.checked=true;void show(index,scroll)}
}
query.oninput=highlight
search.onsubmit=e=>{e.preventDefault();advance()}
tone.onchange=()=>{dialog.dataset.tone=tone.value;localStorage.setItem('reader-tone',tone.value)}
flow.onchange=()=>void show(index,scroll)
link.onchange=()=>{notice();applyLink()}
btn('docForget').onclick=()=>{
  if(key)localStorage.removeItem(key)
  key='';bookmarks=[];markState();notice('Konum ve ayraçlar silindi. Bu oturumda kaydedilmeyecek.')
}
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
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
  if(!e.altKey&&!e.metaKey&&!e.ctrlKey&&area.scrollWidth<=area.clientWidth&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){
    e.preventDefault();void show(index+(e.key==='ArrowLeft'?-1:1))
  }
  if((e.ctrlKey||e.metaKey)&&e.key==='f'){e.preventDefault();btn('docFind').click()}
})
