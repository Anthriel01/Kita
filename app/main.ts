import {locate,selectTrack,type Library,type Place,type Track} from './core.ts'
declare const lucide:{createIcons():void}
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const button=(id:string)=>$<HTMLButtonElement>(id)
const page=$<HTMLInputElement>('page'),scrub=$<HTMLInputElement>('scrub')
const panel=$<HTMLDialogElement>('panel'),prompt=$<HTMLTextAreaElement>('prompt')
const set=(id:string,text:string)=>{$(id).textContent=text}
function icon(name:string){
  const i=document.createElement('i')
  i.dataset.lucide=name
  return i
}
async function request(path:string,data?:object){
  const response=await fetch('/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'İşlem tamamlanamadı.')
  return result
}
const lib:Library & {place:Place}=await request('library')
let place=lib.place,choice:number|undefined,playing=false,serial=0,busy=false,chatVersion=0
const scene=()=>locate(lib.scenes,place)!
const book=()=>lib.books[place.book-1]
const track=()=>selectTrack(lib,place,choice)
const choiceKey=()=> 'track-'+place.book+'-'+scene().start
function restoreChoice(){
  const id=localStorage.getItem(choiceKey())
  const index=lib.music[scene().mood].tracks.findIndex(t=>t.uri===id)
  choice=index>=0?index:undefined
}
restoreChoice()
let voiceId=0,reading=false
const voice=new Audio()
function stopVoice(){
  voiceId++;reading=false
  voice.pause()
  if(voice.src)URL.revokeObjectURL(voice.src)
  voice.removeAttribute('src')
  $('read').setAttribute('aria-pressed','false')
  $('read').setAttribute('aria-label','Sayfayı seslendir')
  set('voice-label','Seslendir')
}
async function speak(){
  const id=++voiceId
  reading=true
  set('error','')
  $('read').setAttribute('aria-pressed','true')
  $('read').setAttribute('aria-label','Seslendirmeyi durdur')
  set('voice-label','Durdur')
  try{
    const result=await fetch('/voice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(place)})
    if(!result.ok)throw Error()
    const sound=await result.blob()
    if(id!==voiceId)return
    voice.src=URL.createObjectURL(sound)
    voice.onended=()=>{if(id===voiceId)stopVoice()}
    await voice.play()
  }catch{
    if(id===voiceId){
      stopVoice()
      set('error','Sayfa okunamadı. Yerel PDF metnini ve Windows İngilizce sesini kontrol et.')
    }
  }
}
$('read').onclick=()=>{if(reading)stopVoice();else void speak()}
const remember=(b:number,p:number)=>localStorage.setItem('page-'+b,String(p))
function picture(id:number){
  const image=new Image()
  image.alt=''
  image.src='/cover/'+id
  image.onerror=()=>{image.hidden=true}
  return image
}
function drawPlayer(label:string){
  const toggle=button('toggle')
  set('connection',label)
  toggle.replaceChildren(icon(playing?'pause':'play'))
  toggle.setAttribute('aria-label',playing?'Duraklat':'Çal')
  toggle.disabled=busy
  lucide.createIcons()
}
function draw(){
  const b=book(),s=scene(),t=track()
  set('title',b.title)
  set('volume','Witcher  /  '+String(b.id).padStart(2,'0'))
  set('chapter',s.chapter.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()).replace(/ · [ivx]+$/i,m=>m.toUpperCase()).replace(/ Of /g,' of '))
  if($('shelf').dataset.book!==String(b.id)){
    $('shelf').replaceChildren(picture(b.id))
    $('shelf').dataset.book=String(b.id)
  }
  for(const el of [page,scrub]){
    el.min=String(b.start);el.max=String(b.end);el.value=String(place.page)
  }
  set('total','/ '+b.pages)
  set('position','Hikâye '+b.start+'–'+b.end)
  progress(place.page)
  button('back').disabled=place.page===b.start
  button('forward').disabled=place.page===b.end
  button('prev').disabled=s.start===b.start
  button('next').disabled=s.end===b.end
  set('mood',lib.music[s.mood].name+'  ·  s. '+s.start+(s.start===s.end?'':'–'+s.end))
  set('track',t.title);set('artist',t.artist)
}
function progress(n:number){
  set('percent','%'+Math.round(100*(n-book().start)/(book().end-book().start)))
}
function showError(e:unknown){set('error',e instanceof Error?e.message:'Bağlantı kesildi.')}
function sync(s:{uri:string|null,state:string}){
  playing=s.uri===track().uri && s.state==='playing'
  drawPlayer(playing?'Spotifast · Çalıyor':s.uri===track().uri?'Duraklatıldı':'Spotifast · Hazır')
}
async function check(){
  if(busy||document.hidden)return
  const id=serial
  try{const s=await request('status');if(id===serial)sync(s)}
  catch{if(id===serial){playing=false;drawPlayer('Spotifast çevrimdışı')}}
}
async function control(action:'play'|'pause'){
  const id=++serial
  busy=true
  drawPlayer(action==='play'?'Bağlanıyor…':'Duraklatılıyor…')
  set('error','')
  try{
    const s=await request(action,{...place,choice})
    if(id===serial){busy=false;sync(s)}
  }catch(e){
    if(id===serial){busy=false;playing=false;drawPlayer('Tekrar dene');showError(e)}
  }
}
function go(n:number,id=place.book,force=false){
  const b=lib.books[id-1]
  if(!Number.isInteger(n)||n<b.start||n>b.end){draw();return}
  const old=scene()
  const changed=place.page!==n||place.book!==id
  const resumeSpeech=reading&&changed
  if(changed){
    if(reading)stopVoice()
    chatVersion++;$('answers').replaceChildren();prompt.value=''
  }
  place={book:id,page:n}
  remember(id,n)
  if(resumeSpeech)void speak()
  if(scene()!==old)restoreChoice()
  draw()
  if(force||old!==scene()||(!playing&&!busy))void control('play')
  else void request('place',place).catch(showError)
}
function jump(){
  if(page.reportValidity())go(page.valueAsNumber)
}
$('jump').onsubmit=e=>{e.preventDefault();jump()}
page.onchange=()=>{if(page.checkValidity()&&page.valueAsNumber!==place.page)jump()}
page.onfocus=()=>page.select()
page.onblur=()=>{if(!page.checkValidity())page.value=String(place.page)}
scrub.oninput=()=>{page.value=scrub.value;progress(+scrub.value)}
scrub.onchange=()=>go(+scrub.value)
$('back').onclick=()=>go(place.page-1)
$('forward').onclick=()=>go(place.page+1)
$('toggle').onclick=()=>void control(playing?'pause':'play')
$('prev').onclick=()=>go(locate(lib.scenes,{...place,page:scene().start-1})!.start)
$('next').onclick=()=>go(scene().end+1)
document.onkeydown=e=>{
  if(panel.open||e.target===page||e.target===scrub||e.ctrlKey||e.altKey)return
  if(e.key==='ArrowRight')go(place.page+1)
  if(e.key==='ArrowLeft')go(place.page-1)
}
function openPanel(name:string,title:string){
  set('heading',title)
  for(const id of ['library','playlist','chat'])$(id).hidden=id!==name
  panel.showModal()
}
$('close').onclick=()=>panel.close()
panel.onclick=e=>{if(e.target===panel){
  const r=panel.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close()
}}
function row(title:string,subtitle:string,active:boolean,action:()=>void,leading?:HTMLElement){
  const item=document.createElement('button'),body=document.createElement('span'),sub=document.createElement('small')
  item.className='row';body.className='text';body.textContent=title;sub.textContent=subtitle;body.append(sub)
  if(leading)item.append(leading)
  item.append(body)
  if(active){item.setAttribute('aria-current','true');item.append(icon('check'))}
  item.onclick=()=>{panel.close();action()}
  return item
}
$('books').onclick=$('shelf').onclick=()=>{
  const entries=lib.books.map(b=>{
    const saved=Number(localStorage.getItem('page-'+b.id))
    const p=b.id===place.book?place.page:saved>=b.start&&saved<=b.end?saved:b.start
    return row(b.title,'PDF '+p+' / '+b.pages,b.id===place.book,()=>go(p,b.id,true),picture(b.id))
  })
  $('library').replaceChildren(...entries)
  openPanel('library','Kitaplık')
  lucide.createIcons()
  $('library').querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
}
function choices(alternatives:boolean){
  $('swap').setAttribute('aria-current',String(alternatives))
  $('flow').setAttribute('aria-current',String(!alternatives))
  const s=scene()
  const entries=alternatives?lib.music[s.mood].tracks.map((t:Track,i)=>row(t.title,
    (t.extra?'Yoğun / vokal · ':i===s.track?'İlk seçim · ':'')+t.artist,t.uri===track().uri,()=>{choice=i;localStorage.setItem(choiceKey(),t.uri);draw();void control('play')})):
    lib.scenes.filter(c=>c.book===place.book).map(c=>{
      const pool=lib.music[c.mood].tracks
      const selected=localStorage.getItem('track-'+c.book+'-'+c.start)
      const t=pool.find(t=>t.uri===selected)??pool[c.track]
      const span=document.createElement('em')
      span.textContent=c.start+'–'+c.end
      return row(t.title,t.artist,s===c,()=>go(c.start,c.book,true),span)
    })
  $('rows').replaceChildren(...entries)
  lucide.createIcons()
  $('rows').querySelector('[aria-current]')?.scrollIntoView({block:'center'})
}
$('flow').onclick=()=>choices(false)
$('swap').onclick=()=>choices(true)
$('list').onclick=()=>{openPanel('playlist','Çalma listesi');choices(false)}
$('ask').onclick=()=>{
  set('limit',book().title+' · PDF '+place.page+' ve öncesi')
  set('copy','Soruyu kopyala')
  openPanel('chat','Okuma sohbeti');prompt.focus()
}
$('copy').onclick=async()=>{
  const text=book().title+' · PDF '+place.page+'. referans/checkpoint.md üzerinden bu sayfaya kadar yerel PDF’yi kontrol et, sonrasını anlatma. '+(prompt.value.trim()||'Bu sahnede ne oldu?')
  try{await navigator.clipboard.writeText(text);set('copy','Kopyalandı')}
  catch{prompt.value=text;prompt.select()}
}
$('question').onsubmit=async e=>{
  e.preventDefault()
  const question=prompt.value.trim(),version=chatVersion
  if(!question||button('send').disabled)return
  const previous=Array.from($('answers').querySelectorAll('strong')).slice(-2).map(e=>e.textContent).join(' / ').slice(-900)
  const q=document.createElement('strong'),a=document.createElement('p')
  q.textContent=question;a.textContent='İlgili sayfalar okunuyor…'
  $('answers').append(q,a)
  prompt.value=''
  button('send').disabled=true
  try{
    const result=await request('ask',{...place,question:previous?'Önceki sorular: '+previous+'\nŞimdiki soru: '+question:question})
    if(version===chatVersion)a.textContent=result.answer
  }catch(e){a.textContent=e instanceof Error?e.message:'Yanıt alınamadı.'}
  finally{button('send').disabled=false;$('answers').scrollTop=$('answers').scrollHeight}
}
draw()
lucide.createIcons()
void check()
setInterval(check,5000)
document.addEventListener('visibilitychange',check)
window.addEventListener('pagehide',()=>{
  stopVoice()
  if(playing||busy)navigator.sendBeacon('/pause',new Blob([JSON.stringify(place)],{type:'application/json'}))
})