import {locate,selectTrack,type Library,type Place,type Track} from './core.ts'
import {mobile,native,request,preferences} from './platform.ts'
import {planFor,pageDuration,type Snapshot} from './sequence.ts'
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
const sources=mobile?['spotify','link','youtube','myt']:['desktop','link','youtube']
const savedSource=localStorage.getItem('provider')||''
let provider=sources.includes(savedSource)?savedSource:mobile?'link':'desktop'
const manual=()=>!['desktop','spotify'].includes(provider)
const names:Record<string,string>={desktop:'Spotifast',spotify:'Spotify',link:'Spotify',youtube:'YouTube Music',myt:'MYT Müzik'}
let seconds=pageDuration(Number(localStorage.getItem('pace')))
let remaining=seconds,manualTime=0,manualStart=0
const pretty=(n:number)=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0')
const lib:Library & {place:Place}=await request('library')
const localArt=!mobile && 'localArt' in lib && lib.localArt===true
if(localArt){
  document.documentElement.classList.add('local-art')
  for(const img of document.querySelectorAll<HTMLImageElement>('img[data-art]'))img.src='/theme/'+img.dataset.art+'.png'
}
let place=lib.place,choice:number|undefined,playing=false,serial=0,busy=false,chatVersion=0
const scene=()=>locate(lib.scenes,place)!
const book=()=>lib.books[place.book-1]
const track=()=>selectTrack(lib,place,choice)
const shift=()=>Number(localStorage.getItem('offset-'+place.book))||0
const pageLabel=(n:number)=>n+shift()
function options(){return {...place,choice,seconds,prefs:preferences(place.book)}}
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
const remember=(b:number,p:number)=>{
  localStorage.setItem('book',String(b));localStorage.setItem('page-'+b,String(p))
}
function picture(id:number){
  const image=new Image()
  image.alt=''
  const volume=()=>{
    const mark=document.createElement('span')
    mark.className='volume-mark'
    mark.textContent=['I','II','III','IV','V','VI','VII','VIII'][id-1]
    return mark
  }
  if(mobile)return volume()
  image.onerror=()=>image.replaceWith(volume())
  image.src='/cover/'+id
  return image
}
function drawPlayer(label:string){
  const toggle=button('toggle')
  set('connection',label)
  toggle.replaceChildren(icon(manual()?'external-link':playing?'pause':'play'))
  toggle.setAttribute('aria-label',manual()?names[provider]+' ile aç':playing?'Duraklat':'Çal')
  toggle.disabled=busy
  lucide.createIcons()
}
const chapterName=(name:string)=>name.toLowerCase().replace(/\b\w/g,c=>c.toUpperCase()).replace(/ · [ivx]+$/i,m=>m.toUpperCase()).replace(/ Of /g,' of ')
function draw(){
  const b=book(),s=scene(),t=track()
  document.documentElement.dataset.theme=localStorage.getItem('theme-'+b.id)||localStorage.getItem('theme')||'witcher'
  const signs:Record<string,string>={battle:'igni',dread:'igni',magic:'yrden',mystery:'yrden',woods:'axii',peace:'axii',tender:'axii',pursuit:'aard',road:'aard',sea:'aard'}
  if(localArt)$<HTMLImageElement>('rune').src='/theme/'+(signs[s.mood]||'quen')+'.png'
  else{
    const motifs:Record<string,string>={igni:'flame',yrden:'sparkles',axii:'leaf',aard:'wind',quen:'shield'}
    const symbol=icon(motifs[signs[s.mood]||'quen'])
    $('motif').replaceChildren(symbol)
    lucide.createIcons()
  }
  set('provider',names[provider])
  $('external').hidden=!manual()
  $('timerOnly').hidden=!seconds
  drawPace()
  set('title',b.title)
  set('volume','WITCHER  /  '+String(b.id).padStart(2,'0'))
  set('chapter',chapterName(s.chapter))
  if($('shelf').dataset.book!==String(b.id)){
    $('shelf').replaceChildren(picture(b.id))
    $('shelf').dataset.book=String(b.id)
  }
  for(const el of [page,scrub]){
    el.min=String(pageLabel(b.start));el.max=String(pageLabel(b.end));el.value=String(pageLabel(place.page))
  }
  set('total','/ '+pageLabel(b.end))
  set('position',shift()?'PDF '+place.page:'Hikâye '+b.start+'–'+b.end)
  progress(place.page)
  button('back').disabled=place.page===b.start
  button('forward').disabled=place.page===b.end
  button('prev').disabled=s.start===b.start
  button('next').disabled=s.end===b.end
  set('mood',lib.music[s.mood].name+'  ·  s. '+pageLabel(s.start)+(s.start===s.end?'':'–'+pageLabel(s.end)))
  set('track',t.title);set('artist',t.artist)
}
function progress(n:number){
  set('percent','%'+Math.round(100*(n-book().start)/(book().end-book().start)))
}
function showError(e:unknown){set('error',e instanceof Error?e.message:'Bağlantı kesildi.')}
function drawPace(){
  set('paceText',seconds?pretty(remaining||seconds)+(playing||manualStart?' kaldı':' / sayfa'):'Elle ilerle')
  set('timerOnly',manualStart?'Sayacı durdur':'Sayacı başlat')
}
let lastPlace=''
function sync(s:Snapshot){
  if(s.state==='starting'){busy=true;drawPlayer('Bağlanıyor…');busy=false;return}
  const key=s.place?s.place.book+':'+s.place.page:''
  // A paused service can still report the previous source's bookmark.
  const changed=key!==lastPlace && lastPlace!==''
  lastPlace=key
  if(s.place && locate(lib.scenes,s.place) && (s.state==='playing'||changed||s.place.book===place.book && s.place.page===place.page)){
    const different=s.place.page!==place.page||s.place.book!==place.book
    if(different){
      if(reading)stopVoice()
      chatVersion++;$('answers').replaceChildren();prompt.value=''
      place=s.place;remember(place.book,place.page);restoreChoice();draw()
    }
    const idx=lib.music[scene().mood].tracks.findIndex(t=>t.uri===s.uri)
    if(idx>=0&&(different||track().uri!==s.uri)){choice=idx;draw()}
  }
  if(s.state==='playing'||playing)remaining=s.remaining??seconds
  playing=s.uri===track().uri&&s.state==='playing'
  drawPace()
  if(s.error)set('error',s.error)
  drawPlayer(playing?names[provider]+' · Çalıyor':s.uri===track().uri?'Duraklatıldı':names[provider]+' · Hazır')
}
async function check(){
  if(busy||document.hidden||manual())return
  const id=serial
  try{const s=await request('status');if(id===serial && !manual())sync(s)}
  catch{if(id===serial){playing=false;drawPlayer(names[provider]+' çevrimdışı')}}
}
async function control(action:'play'|'pause'){
  if(manual()){
    if(action==='pause')return
    try{
      const t=track()
      if(!mobile){
        const url=provider==='link'?'https://open.spotify.com/track/'+t.uri.split(':')[2]:
          'https://music.youtube.com/search?q='+encodeURIComponent(t.title+' '+t.artist)
        window.open(url,'_blank','noopener,noreferrer')
        set('error','')
        return
      }
      const result=await native!.open({provider:provider==='link'?'spotify':provider,uri:t.uri,query:t.title+' '+t.artist})
      set('error',result?.manual?'Uygulama açıldı. Parça adını kopyalayıp ara.':'')
    }catch(e){showError(e)}
    return
  }
  const id=++serial
  busy=true
  drawPlayer(action==='play'?'Bağlanıyor…':'Duraklatılıyor…')
  set('error','')
  try{
    const s=await request(action,options())
    if(id===serial){busy=false;sync(s)}
  }catch(e){
    if(id===serial){busy=false;playing=false;drawPlayer('Tekrar dene');showError(e)}
  }
}
function go(n:number,id=place.book,force=false,follow=false){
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
  if(changed){remaining=seconds;manualTime=0;if(manualStart)manualStart=Date.now()}
  remember(id,n)
  if(resumeSpeech)void speak()
  if(scene()!==old)restoreChoice()
  draw()
  if(manual()||(follow&&!playing&&!busy)){
    if(!mobile && changed)void request('bookmark',place).catch(showError)
    drawPlayer(manual()?'Uygulamada aç':names[provider])
    return
  }
  if(force||old!==scene()||(!playing&&!busy))void control('play')
  else if(!manual())void request('place',options()).catch(showError)
}
function jump(){
  if(page.reportValidity())go(page.valueAsNumber-shift())
}
$('jump').onsubmit=e=>{e.preventDefault();jump()}
page.onchange=()=>{if(page.checkValidity()&&page.valueAsNumber!==pageLabel(place.page))jump()}
page.onfocus=()=>page.select()
page.onblur=()=>{if(!page.checkValidity())page.value=String(pageLabel(place.page))}
scrub.oninput=()=>{page.value=scrub.value;progress(+scrub.value-shift())}
scrub.onchange=()=>go(+scrub.value-shift())
$('back').onclick=()=>go(place.page-1)
$('forward').onclick=()=>go(place.page+1)
$('toggle').onclick=()=>void control(playing?'pause':'play')
$('prev').onclick=()=>go(locate(lib.scenes,{...place,page:scene().start-1})!.start)
$('next').onclick=()=>go(scene().end+1)
document.onkeydown=e=>{
  if(panel.open||document.querySelector('#viewer[open],#docShelf[open]')||e.target===page||e.target===scrub||e.ctrlKey||e.altKey)return
  if(e.key==='ArrowRight')go(place.page+1)
  if(e.key==='ArrowLeft')go(place.page-1)
}
function openPanel(name:string,title:string){
  set('heading',title)
  for(const id of ['library','playlist','chat','settings'])$(id).hidden=id!==name
  panel.showModal()
  panel.scrollTop=0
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
    return row(b.title,'Sayfa '+(p+Number(localStorage.getItem('offset-'+b.id))),b.id===place.book,()=>go(p,b.id,true),picture(b.id))
  })
  $('library').replaceChildren(...entries)
  openPanel('library','Kitap seç')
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
      span.textContent=pageLabel(c.start)+'–'+pageLabel(c.end)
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
function initSettings(){
  const service=$<HTMLSelectElement>('service'),speed=$<HTMLInputElement>('seconds')
  const auto=$<HTMLInputElement>('auto'),perBook=$<HTMLInputElement>('perBook'),offset=$<HTMLInputElement>('offset')
  const themes=[['base','Kıta','book-open'],['witcher','Witcher','swords'],['gothic','Gotik','castle'],['quest','Macera','compass'],['forest','Doğa','trees'],['noir','Polisiye','search'],['coast','Deniz','waves'],['paper','Parşömen','scroll']]
  let draft=''
  function emblem(){
    const key=document.documentElement.dataset.theme
    const mark=icon(themes.find(([id])=>id===key)?.[2]||'book-open')
    mark.className='theme-symbol'
    const brand=document.querySelector('.brand')!
    brand.querySelector('.theme-symbol')?.remove()
    brand.insertBefore(mark,brand.lastChild)
    lucide.createIcons()
  }
  new MutationObserver(emblem).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
  $('read').hidden=mobile
  $('ask').hidden=mobile||!('chat' in lib && lib.chat===true)
  document.querySelector<HTMLAnchorElement>('#playlist a')!.hidden=mobile
  service.replaceChildren(...sources.map(key=>new Option(key==='spotify'?'Spotify · App Remote':key==='link'?'Spotify · Bağlantı':names[key],key)))
  function showThemes(){
    $('themes').replaceChildren(...themes.map(([key,label,art])=>{
      const btn=document.createElement('button')
      btn.dataset.theme=key
      btn.setAttribute('aria-current',String(key===draft))
      btn.append(icon(art),label)
      btn.onclick=()=>{draft=key;document.documentElement.dataset.theme=key;showThemes()}
      return btn
    }))
    lucide.createIcons()
  }
  function explain(){
    $('remote').hidden=!mobile||service.value!=='spotify'
    set('sourceNote',service.value==='desktop'?'Spotifast açıkken sahneye göre otomatik çalar.':service.value==='spotify'?'Otomatik parça geçişi için Spotify’da istek üzerine çalma yetkisi gerekir.':'Parçayı müzik uygulamasında açmak için oynat düğmesine dokun. Zamanlayıcı bağımsız çalışır.')
  }
  function describe(info:Awaited<ReturnType<NonNullable<typeof native>['info']>>){
    set('linked',(info.configured?'Client ID kayıtlı.':'Client ID eklenmedi.')+(info.installed?'':' Spotify yüklü değil.'))
    button('forget').hidden=!info.configured
    set('setup',info.configured?'Kimliği değiştir':'Client ID ekle')
    $('credentials').replaceChildren(...[['Paket',info.id],['SHA-1',info.fingerprint],['Redirect URI',info.redirect]].map(([label,value])=>{
      const b=document.createElement('button'),title=document.createElement('small')
      title.textContent=label+' · Kopyala';b.append(title,value)
      b.onclick=async()=>{try{await navigator.clipboard.writeText(value);title.textContent=label+' · Kopyalandı'}catch{title.textContent=label}}
      return b
    }))
    if(!info.configured)$<HTMLDetailsElement>('remote').open=true
  }
  $('setup').onclick=async()=>{if(native)describe(await native.setup())}
  $('forget').onclick=async()=>{if(native)describe(await native.forget())}
  service.onchange=explain
  auto.onchange=()=>{speed.disabled=!auto.checked}
  function settings(){
    draft=document.documentElement.dataset.theme!
    service.value=provider
    auto.checked=seconds>0
    speed.disabled=!auto.checked
    speed.value=String(seconds||Number(localStorage.getItem('lastSeconds'))||90)
    offset.min=String(1-book().start)
    offset.value=String(shift())
    set('offsetHelp','Basılı sayfa = PDF sayfası + fark. Şu an PDF '+place.page+'. Örneğin PDF 6 kitapta 1 ise −5 yaz. Farklı dizgilerde eşleme kayabilir.')
    perBook.checked=!!localStorage.getItem('theme-'+place.book)
    explain();showThemes();openPanel('settings','Okuma ayarları')
    if(native)void native.info().then(describe).catch(showError)
  }
  panel.addEventListener('close',()=>{document.documentElement.dataset.theme=localStorage.getItem('theme-'+place.book)||localStorage.getItem('theme')||'witcher'})
  for(const id of ['options','pace','source'])$(id).onclick=settings
  $('apply').onclick=async()=>{
    speed.required=true
    if(!speed.reportValidity()||!offset.reportValidity())return
    const source=service.value
    if(source!==provider){
      ++serial
      if(!manual()){
        busy=true
        try{await request('pause',options())}
        catch(e){busy=false;showError(e);panel.close();return}
      }
      manualStart=0;manualTime=0;remaining=seconds;playing=false;busy=false;lastPlace=''
      provider=source;localStorage.setItem('provider',source)
      drawPlayer(manual()?'Uygulamada aç':names[provider])
    }
    set('error','')
    const pace=auto.checked?pageDuration(+speed.value):0
    if(pace!==seconds){
      seconds=pace;remaining=pace;manualTime=0;manualStart=0
      localStorage.setItem('pace',String(pace))
      if(pace)localStorage.setItem('lastSeconds',String(pace))
      if(playing&&!manual())void request('place',options()).catch(showError)
    }
    localStorage.setItem('offset-'+place.book,String(+offset.value))
    if(perBook.checked)localStorage.setItem('theme-'+place.book,draft)
    else {localStorage.removeItem('theme-'+place.book);localStorage.setItem('theme',draft)}
    panel.close();draw()
  }
  $('another').onclick=()=>{
    const q=planFor(lib,place.book,preferences(place.book)).find(c=>c.start===scene().start)!
    const uri=q.uris[(q.uris.indexOf(track().uri)+1)%q.uris.length]
    choice=lib.music[scene().mood].tracks.findIndex(t=>t.uri===uri)
    draw()
    if(!manual())void control('play')
  }
  $('copyTrack').onclick=async()=>{
    try{await navigator.clipboard.writeText(track().title+' '+track().artist);set('connection','Kopyalandı')}
    catch{set('error','Parça adını basılı tutarak kopyala.')}
  }
  $('timerOnly').onclick=()=>{
    if(manualStart){manualTime+=Date.now()-manualStart;manualStart=0}
    else manualStart=Date.now()
    drawPace()
  }
  setInterval(()=>{
    if(!manualStart||!manual()||!seconds)return
    const ms=Date.now()-manualStart+manualTime
    const count=Math.floor(ms/(seconds*1000))
    if(count>0){
      const target=place.page+count
      if(target>book().end)manualStart=0
      go(Math.min(target,book().end))
      manualTime=manualStart?ms%(seconds*1000):0
    }
    remaining=seconds-Math.floor(ms/1000)%seconds
    drawPace()
  },1000)
}
initSettings()
initDocuments({
  book:()=>({title:book().title,first:book().start,last:book().end,timed:seconds>0}),
  follow:n=>{if(!seconds&&place.page!==n)go(n,place.book,false,true)},
  music:()=>button('toggle').click(),
  status:()=>({playing,manual:manual(),name:track().title,artist:track().artist,provider:names[provider],error:$('error').textContent||''}),
  scene:n=>{
    const s=locate(lib.scenes,{book:place.book,page:n})
    return s&&{book:book().title,chapter:chapterName(s.chapter),mood:lib.music[s.mood].name}
  }
})
draw()
drawPlayer(manual()?'Uygulamada aç':names[provider])
void check()
setInterval(check,1200)
document.addEventListener('visibilitychange',check)
window.addEventListener('pagehide',()=>{
  stopVoice()
  if(!mobile&&(playing||busy))navigator.sendBeacon('/pause',new Blob([JSON.stringify(place)],{type:'application/json'}))
})
// Keep the file picker synchronous on desktop, and load the reader only after selection.
function initDocuments(host:import('./reader.ts').ReaderHost){
  type Handle={name:string,size:number,id:string}
  type Documents={
    pick():Promise<Handle|{}>,pending():Promise<Handle|{}>,
    read(data:{id:string,offset:number}):Promise<{data:string}>,
    close(data:{id:string}):Promise<void>,reading(data:{open:boolean}):Promise<void>
  }
  const docs=(window as Window & {Capacitor?:{Plugins?:{Documents?:Documents}}}).Capacitor?.Plugins?.Documents
  const input=$<HTMLInputElement>('documentFile'),viewer=$<HTMLDialogElement>('viewer'),shelf=$<HTMLDialogElement>('docShelf')
  const url='/reader.js'
  let module:Promise<typeof import('./reader.ts')>|undefined
  let opening=0
  const report=(e:unknown)=>{
    // Uyarı açık kitaplığın arkasında kalmasın.
    if(shelf.open)shelf.close()
    const target=viewer.open?'docNotice':'error'
    $(target).hidden=false
    set(target,e instanceof Error?e.message:'Dosya açılamadı.')
  }
  function load(){
    if(!module){
      const sheet=document.createElement('link')
      sheet.rel='stylesheet';sheet.href='/reader.css'
      const css=new Promise<void>((ok,fail)=>{sheet.onload=()=>ok();sheet.onerror=()=>fail(Error('Okuyucu yüklenemedi.'))})
      document.head.append(sheet)
      module=Promise.all([import(url),css]).then(([reader])=>reader).catch(e=>{module=undefined;sheet.remove();throw e})
    }
    return module
  }
  type Target=import('./reader.ts').Target
  async function open(file:File,ticket=++opening,target?:Target){
    const reader=await load()
    if(ticket!==opening)return
    if(panel.open)panel.close()
    if(shelf.open)shelf.close()
    stopVoice()
    await reader.openDocument(file,host,target)
  }
  async function showShelf(){
    const ticket=opening
    const reader=await load()
    // Yüklenirken başka bir belge istendiyse kitaplık onun önüne geçmez.
    if(ticket!==opening||viewer.open)return
    if(panel.open)panel.close()
    reader.showShelf({choose,open:(file,target)=>open(file,undefined,target)})
  }
  async function receive(pick:boolean,target?:Target){
    if(!docs)return
    const item=await (pick?docs.pick():docs.pending())
    if(!('id' in item))return
    const {id,name,size}=item,ticket=++opening
    try{
      if(size>80*1024*1024)throw Error('Dosya 80 MB sınırını aşıyor.')
      const chunks:Blob[]=[]
      for(let offset=0;offset<size;){
        const {data}=await docs.read({id,offset})
        if(ticket!==opening)return
        const bytes=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))
        if(!bytes.length||offset+bytes.length>size)throw Error('Dosya tam okunamadı.')
        chunks.push(new Blob([bytes]))
        offset+=bytes.length
      }
      await open(new File(chunks,name),ticket,target)
    }finally{await docs.close({id})}
  }
  // `target`: not merkezinden istenen kayıt. Yalnızca bu seçime bağlıdır; vazgeçilirse unutulur.
  let wanted:Target|undefined
  const choose=(target?:Target)=>{
    if(mobile&&docs)void receive(true,target).catch(report)
    else{wanted=target;input.click()}
  }
  $('readerOpen').onclick=$('docOpen').onclick=()=>choose()
  $('readerShelf').onclick=()=>void showShelf().catch(report)
  input.oncancel=()=>{wanted=undefined}
  input.onchange=()=>{
    const f=input.files?.[0],target=wanted
    wanted=undefined;input.value=''
    if(f)void open(f,undefined,target).catch(report)
  }
  window.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();choose()}
  })
  window.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()})
  window.addEventListener('drop',e=>{
    if(!e.dataTransfer?.types.includes('Files'))return
    e.preventDefault()
    const f=e.dataTransfer?.files[0]
    if(f)void open(f).catch(report)
  })
  if(mobile&&docs){
    const pending=()=>void receive(false).catch(report)
    window.addEventListener('kita-document',pending)
    // Android geri tuşunu yalnız okuyucu veya kitaplık açıkken devral; kapalıyken sistem davranışı sürer.
    const claim=new MutationObserver(()=>void docs.reading({open:viewer.open||shelf.open}))
    for(const node of [viewer,shelf])claim.observe(node,{attributeFilter:['open']})
    window.addEventListener('kita-back',()=>void module?.then(reader=>{if(!reader.shelfBack())reader.stepBack()}))
    pending()
  }
}
