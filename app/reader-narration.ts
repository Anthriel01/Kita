// Sesli okuma paneli. Paneli göstermek ve gizlemek kapsayan ekrandadır; okuma kendiliğinden başlamaz.
// Cihazda yalnızca son seçilen ses ve hız saklanır; okunan metin saklanmaz.
import {createBackend,createPlayer,splitText,type NarrationHost,type Voice} from './narration-engine.ts'

const KEY='narration-v1',MIN=.6,MAX=1.6
const LOADING='Cihaz sesleri aranıyor…'
const NO_VOICE='Cihazda çevrimdışı ses bulunamadı. Sistem ayarlarından bir ses paketi yükleyip bu paneli yeniden aç.'
const NO_TEXT='Bu görünümde okunacak metin yok.'
const READY='Hazır. Başlat düğmesine bas.'

type Host=Window&NarrationHost
function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}

export function createNarration(api:{panel:HTMLElement,close:()=>void}):{open:(text:string)=>void,close:()=>void}{
  const host=window as unknown as Host
  const backend=createBackend(host)
  const saved=read()
  let voices:Voice[]=[],hasText=false,speaking=''
  // `ticket` kapanan veya yenilenen panelin geciken ses listesini eler.
  let ticket=0,unwatch:(()=>void)|undefined

  const select=node('select',{id:'narrVoice',onchange:()=>{saved.voice=select.value;apply()}})
  const slider=node('input',{type:'range',id:'narrRate',min:String(MIN),max:String(MAX),step:'0.1'})
  slider.value=String(saved.rate)
  const shown=node('output',{id:'narrRateValue'})
  slider.oninput=()=>label()
  slider.onchange=()=>{saved.rate=rate();label();apply()}
  const toggle=node('button',{type:'button',id:'narrToggle',onclick:()=>{
    if(player.state()==='playing')player.pause()
    else if(voices.length&&hasText){speaking=select.value;player.play(speaking,rate())}
  }},'Başlat')
  const halt=node('button',{type:'button',id:'narrStop',onclick:()=>{player.stop();say('Durduruldu.')}},'Durdur')
  const shut=node('button',{type:'button',id:'narrClose',onclick:()=>{close();api.close()}},'Kapat')
  const status=node('p',{id:'narrStatus'})
  status.setAttribute('role','status')
  api.panel.setAttribute('aria-labelledby','narrTitle')
  api.panel.replaceChildren(
    node('div',{className:'narr-head'},node('h2',{id:'narrTitle'},'Sesli oku'),shut),
    node('label',{htmlFor:'narrVoice'},'Ses'),select,
    node('div',{className:'narr-rate'},node('label',{htmlFor:'narrRate'},'Okuma hızı'),shown),slider,
    node('div',{className:'narr-actions'},toggle,halt),
    status,
    node('p',{className:'narr-note'},'Yalnızca cihazdaki çevrimdışı sesler kullanılır. Ekranda görünen bölüm okunur.'))

  // Durum yalnızca değişimde yazılır; parça başına duyuru ekran okuyucuyu sesin üstüne konuşturur.
  const player=createPlayer(backend,(state,reason)=>{
    if(state==='playing')say('Okunuyor.')
    else if(reason==='error')say('Ses oynatılamadı. Sürdür düğmesiyle yeniden dene veya başka bir ses seç.')
    else if(reason==='done')say('Okuma bitti.')
    else if(state==='paused')say('Duraklatıldı. Sürdürünce bu cümle baştan okunur.')
    draw()
  })
  label()
  draw()

  function read(){
    let voice='',speed=1
    try{
      const value=JSON.parse(host.localStorage.getItem(KEY)??'{}')
      if(typeof value.voice==='string')voice=value.voice
      if(typeof value.rate==='number'&&value.rate>=MIN&&value.rate<=MAX)speed=value.rate
    }catch{/* Tercih okunamazsa varsayılanla devam edilir. */}
    return {voice,rate:speed}
  }
  function apply(){
    try{host.localStorage.setItem(KEY,JSON.stringify(saved))}catch{/* Depolama kapalı; seçim bu oturumda geçerli. */}
    if(player.state()!=='playing')return
    speaking=select.value
    player.play(speaking,rate())
  }
  function rate(){return Math.min(MAX,Math.max(MIN,Number(slider.value)||1))}
  function label(){
    const text=rate().toLocaleString('tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1})+'×'
    shown.textContent=text
    slider.setAttribute('aria-valuetext',text)
  }
  function say(message:string){status.textContent=message}
  function draw(){
    const state=player.state()
    toggle.textContent=state==='playing'?'Duraklat':state==='paused'?'Sürdür':'Başlat'
    toggle.disabled=state!=='playing'&&!(voices.length&&hasText)
    halt.disabled=state==='idle'
    select.disabled=!voices.length
  }
  async function refresh(){
    const current=++ticket
    let list:Voice[]=[],failed=false
    try{list=await backend.voices()}catch{failed=true}
    if(current!==ticket)return
    voices=list
    const has=(id:string)=>list.some(v=>v.id===id)
    const chosen=[saved.voice,select.value].find(has)
      ??(list.find(v=>/^tr\b/i.test(v.lang))??list.find(v=>v.default)??list[0])?.id??''
    select.replaceChildren(...list.map(v=>node('option',{value:v.id},v.name+' ('+v.lang+')')))
    select.value=chosen
    // Okunan ses kaybolursa başka sese sessizce geçilmez.
    if(player.state()==='playing'&&!has(speaking)){
      player.pause()
      say('Seçili ses artık kullanılamıyor. Bir ses seçip Sürdür düğmesine bas.')
    }else if(failed)say('Sesler alınamadı. Paneli kapatıp yeniden aç.')
    else if(!list.length)say(NO_VOICE)
    else if(!hasText)say(NO_TEXT)
    else if(status.textContent===LOADING||status.textContent===NO_VOICE)say(READY)
    draw()
  }
  function background(){
    if(document.visibilityState!=='hidden'||player.state()!=='playing')return
    player.pause()
    say('Uygulama arka plana geçtiği için duraklatıldı.')
  }
  const leave=()=>player.stop()

  function close(){
    ticket++
    // Boş yükleme okumayı durdurur ve eski belgenin parçalarını bırakır.
    player.load([])
    hasText=false
    unwatch?.()
    unwatch=undefined
    document.removeEventListener('visibilitychange',background)
    window.removeEventListener('pagehide',leave)
  }
  function open(text:string){
    close()
    const chunks=splitText(text)
    hasText=chunks.length>0
    player.load(chunks)
    say(LOADING)
    draw()
    unwatch=backend.watch(()=>void refresh())
    document.addEventListener('visibilitychange',background)
    window.addEventListener('pagehide',leave)
    void refresh()
  }
  return {open,close}
}
