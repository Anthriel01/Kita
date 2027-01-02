// Sesli okumanın görünümsüz kısmı: metni parçalama, oynatıcı ve ses arka uçları.
// Metin yalnızca cihazdaki ses motoruna verilir; kaydedilmez, günlüğe yazılmaz, ağa gönderilmez.
export type Voice={id:string,name:string,lang:string,default?:boolean}
export type Backend={
  voices():Promise<Voice[]>
  /** Tek parça; bittiğinde çözülür. */
  speak(text:string,voice:string,rate:number):Promise<void>
  stop():void|Promise<void>
  /** Ses listesi değişince haber verir; dönen işlev aboneliği bırakır. */
  watch(changed:()=>void):()=>void
}
export type NarrationPlugin={
  voices():Promise<{voices:Voice[]}>
  speak(options:{text:string,voice:string,rate:number}):Promise<void>
  stop():Promise<void>
}
export type NarrationHost={
  Capacitor?:{isNativePlatform?():boolean,Plugins?:{Narration?:NarrationPlugin}}
  speechSynthesis?:SpeechSynthesis
  SpeechSynthesisUtterance?:typeof SpeechSynthesisUtterance
}
export type State='idle'|'playing'|'paused'

const HARD=1000,SOFT=240

/** Eski WebView'lerde `Intl.Segmenter` yoktur; modül yüklenirken ona dokunulmaz. */
function sentenceSplitter():(paragraph:string)=>string[]{
  if(typeof Intl.Segmenter!=='function')
    return paragraph=>paragraph.replace(/([.!?…]+["'”’»)\]]*) /g,'$1\n').split('\n')
  const segmenter=new Intl.Segmenter('tr',{granularity:'sentence'})
  return paragraph=>Array.from(segmenter.segment(paragraph),part=>part.segment)
}

/** Cümle cümle böler. Uzun cümle boşluktan, boşluk yoksa vekil çifti korunarak kesilir. */
export function splitText(text:string,limit=SOFT):string[]{
  const size=Math.max(2,Math.min(limit,HARD)),parts:string[]=[],sentences=sentenceSplitter()
  for(const paragraph of text.split(/\n\s*\n/))
    for(const sentence of sentences(paragraph.replace(/\s+/g,' '))){
      let rest=sentence.trim()
      while(rest.length>size){
        let cut=rest.lastIndexOf(' ',size)
        if(cut<size/2)cut=size
        const code=rest.charCodeAt(cut-1)
        if(code>=0xd800&&code<=0xdbff)cut--
        parts.push(rest.slice(0,cut).trim())
        rest=rest.slice(cut).trim()
      }
      parts.push(rest)
    }
  // Yalnızca noktalama içeren parçada bazı motorlar hata verir.
  return parts.filter(part=>/[\p{L}\p{N}]/u.test(part))
}

function nativeBackend(plugin?:NarrationPlugin):Backend{
  const missing=()=>Promise.reject(new Error('voice'))
  return {
    async voices(){return plugin?(await plugin.voices()).voices:[]},
    speak:(text,voice,rate)=>plugin?plugin.speak({text,voice,rate}):missing(),
    stop:()=>plugin?.stop(),
    watch:()=>()=>{}
  }
}

function webBackend(host:NarrationHost):Backend{
  const synth=host.speechSynthesis,Utterance=host.SpeechSynthesisUtterance
  // Ağ sesi metni cihaz dışına gönderir; yalnızca açıkça yerel olanlar sayılır.
  const local=()=>synth&&Utterance?synth.getVoices().filter(voice=>voice.localService===true):[]
  // Başvuru tutulmazsa bazı tarayıcılar bitiş olayını hiç göndermez.
  let current:SpeechSynthesisUtterance|undefined
  return {
    async voices(){return local().map(v=>({id:v.voiceURI,name:v.name,lang:v.lang,default:v.default}))},
    speak:(text,id,rate)=>new Promise((resolve,reject)=>{
      const voice=local().find(v=>v.voiceURI===id)
      // Ses atanmamış konuşma tarayıcının varsayılanına (belki ağ sesine) düşer.
      if(!voice){reject(new Error('voice'));return}
      const made=current=new Utterance!(text)
      // Biten konuşma metnini bellekte tutmasın; yenisinin başvurusuna dokunulmaz.
      const release=()=>{if(current===made)current=undefined}
      made.voice=voice
      made.lang=voice.lang
      made.rate=rate
      made.onend=()=>{release();resolve()}
      made.onerror=e=>{release();reject(new Error(e.error))}
      if(synth!.paused)synth!.resume()
      synth!.speak(made)
    }),
    stop(){current=undefined;synth?.cancel()},
    watch(changed){
      synth?.addEventListener?.('voiceschanged',changed)
      return ()=>synth?.removeEventListener?.('voiceschanged',changed)
    }
  }
}

/** Yerel uygulamada yalnızca eklenti kullanılır; eklenti yoksa web sesine düşülmez. */
export function createBackend(host:NarrationHost):Backend{
  return host.Capacitor?.isNativePlatform?.()?nativeBackend(host.Capacitor.Plugins?.Narration):webBackend(host)
}

/** Duraklatma parçayı iptal eder; sürdürme aynı parçayı baştan okur. */
export function createPlayer(backend:Backend,changed:(state:State,reason?:'done'|'error')=>void){
  let chunks:string[]=[],index=0,state:State='idle'
  // Her iptal sayacı artırır; eski konuşmanın geç gelen sonucu yok sayılır.
  let run=0,stopping:Promise<void>|undefined

  const set=(next:State,reason?:'done'|'error')=>{state=next;changed(next,reason)}
  function silence(){
    run++
    let result:void|Promise<void>
    try{result=backend.stop()}catch{return}
    if(!result)return
    const pending:Promise<void>=result.catch(()=>{}).then(()=>{if(stopping===pending)stopping=undefined})
    stopping=pending
  }
  async function speak(voice:string,rate:number){
    const ticket=++run
    set('playing')
    try{
      while(index<chunks.length){
        if(stopping){await stopping;if(ticket!==run)return}
        await backend.speak(chunks[index],voice,rate)
        if(ticket!==run)return
        index++
      }
      index=0
      set('idle','done')
    }catch{
      if(ticket!==run)return
      silence()
      set('paused','error')
    }
  }
  function stop(){
    if(state==='idle')return
    if(state==='playing')silence()
    else run++
    index=0
    set('idle')
  }
  return {
    state:()=>state,
    load(next:string[]){stop();chunks=next;index=0},
    /** Boştayken baştan, duraklatılmışken kaldığı parçadan okur. Çalarken yeni ayarla parçayı yineler. */
    play(voice:string,rate:number){
      if(!chunks.length)return
      if(state==='playing')silence()
      void speak(voice,rate)
    },
    pause(){
      if(state!=='playing')return
      silence()
      set('paused')
    },
    stop
  }
}
