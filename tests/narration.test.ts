// Sesli okuma: parçalama, oynatıcı, ses arka uçları ve panel. Ses çalınmaz; her şey taklit.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createBackend,createPlayer,splitText,type Backend,type NarrationHost} from '../app/narration-engine.ts'
import {createNarration} from '../app/reader-narration.ts'

const tick=()=>new Promise<void>(ok=>setImmediate(ok))
function deferred(){
  let resolve!:()=>void,reject!:(error:unknown)=>void
  const promise=new Promise<void>((ok,fail)=>{resolve=ok;reject=fail})
  return {promise,resolve,reject}
}

function fakeBackend(){
  const calls:{text:string,voice:string,rate:number,done:ReturnType<typeof deferred>}[]=[]
  let stops=0
  const backend:Backend={
    async voices(){return []},
    speak(text,voice,rate){const done=deferred();calls.push({text,voice,rate,done});return done.promise},
    stop(){stops++},
    watch:()=>()=>{}
  }
  return {backend,calls,stops:()=>stops}
}

test('text is split into short sentences and empty pieces are dropped',()=>{
  assert.deepEqual(splitText('Bir cümle. İkinci\ncümle! Üçüncü mü?\n\n***\n\nBaşlık'),
    ['Bir cümle.','İkinci cümle!','Üçüncü mü?','Başlık'])
  assert.deepEqual(splitText('   \n\n — '),[])
})

test('long sentences break at spaces and never above 1000 units',()=>{
  const words=splitText('sözcük '.repeat(400))
  assert(words.length>1)
  assert(words.every(part=>part.length<=1000&&part.split(' ').every(w=>w==='sözcük')))
  const solid=splitText('a'.repeat(2500),5000)
  assert.deepEqual(solid.map(p=>p.length),[1000,1000,500])
})

test('surrogate pairs are never cut',()=>{
  const text='a'+'𝔸'.repeat(700)
  for(const limit of [2,3,240,1000]){
    const parts=splitText(text,limit)
    assert.equal(parts.join(''),text)
    assert(parts.every(p=>p.length<=limit&&!/\p{Surrogate}/u.test(p)),String(limit))
  }
})

test('player reads in order, resumes the same chunk and ignores stale callbacks',async()=>{
  const {backend,calls,stops}=fakeBackend()
  const seen:string[]=[]
  const player=createPlayer(backend,(state,reason)=>seen.push(reason??state))
  player.load(['bir','iki','üç'])
  assert.equal(calls.length,0)
  player.play('v',1)
  calls[0].done.resolve();await tick()
  assert.equal(calls[1].text,'iki')
  player.pause()
  assert.equal(stops(),1)
  calls[1].done.resolve();await tick()
  assert.equal(calls.length,2)
  player.play('w',1.2)
  assert.deepEqual([calls[2].text,calls[2].voice,calls[2].rate],['iki','w',1.2])
  calls[1].done.reject(new Error('geç gelen'));await tick()
  assert.equal(player.state(),'playing')
  calls[2].done.resolve();await tick()
  calls[3].done.resolve();await tick()
  assert.equal(player.state(),'idle')
  assert.equal(seen.at(-1),'done')
})

test('player keeps the chunk after an error and rewinds after stop',async()=>{
  const {backend,calls}=fakeBackend()
  const seen:string[]=[]
  const player=createPlayer(backend,(state,reason)=>seen.push(reason??state))
  player.load(['bir','iki'])
  player.play('v',1)
  calls[0].done.resolve();await tick()
  calls[1].done.reject(new Error('motor'));await tick()
  assert.equal(player.state(),'paused')
  assert.equal(seen.at(-1),'error')
  player.play('v',1)
  assert.equal(calls[2].text,'iki')
  player.stop()
  player.play('v',1)
  assert.equal(calls[3].text,'bir')
})

test('next speech waits for an asynchronous stop, and stop may cancel the wait',async()=>{
  const {backend,calls}=fakeBackend()
  let gate=deferred()
  backend.stop=()=>gate.promise
  const player=createPlayer(backend,()=>{})
  player.load(['bir'])
  player.play('v',1)
  player.pause()
  player.play('v',1)
  assert.equal(calls.length,1)
  gate.resolve();await tick()
  assert.equal(calls.length,2)
  gate=deferred()
  player.pause()
  player.play('v',1)
  player.stop()
  gate.reject(new Error('stop'));await tick()
  assert.equal(calls.length,2)
})

const speech=(voiceURI:string,localService:boolean,lang='tr-TR')=>
  ({voiceURI,name:voiceURI,lang,localService,default:false}) as SpeechSynthesisVoice
function web(list:SpeechSynthesisVoice[]){
  const spoken:SpeechSynthesisUtterance[]=[],listeners=new Set<()=>void>()
  let cancels=0
  const host={
    speechSynthesis:{paused:false,getVoices:()=>list,speak:(u:SpeechSynthesisUtterance)=>{spoken.push(u)},cancel(){cancels++},resume(){},
      addEventListener:(_:string,f:()=>void)=>listeners.add(f),removeEventListener:(_:string,f:()=>void)=>listeners.delete(f)},
    SpeechSynthesisUtterance:class{text:string;constructor(text:string){this.text=text}}
  } as unknown as NarrationHost
  return {host,spoken,listeners,cancels:()=>cancels}
}

test('desktop uses only local voices and always assigns one',async()=>{
  const list=[speech('bulut',false),speech('yerel',true)]
  const {host,spoken}=web(list)
  const backend=createBackend(host)
  assert.deepEqual((await backend.voices()).map(v=>v.id),['yerel'])
  for(const id of ['bulut','yok',''])await assert.rejects(backend.speak('a',id,1))
  assert.equal(spoken.length,0)
  const said=backend.speak('a','yerel',1.4)
  assert.equal(spoken[0].voice,list[1])
  assert.deepEqual([spoken[0].lang,spoken[0].rate],['tr-TR',1.4])
  spoken[0].onend!({} as SpeechSynthesisEvent)
  await said
  const failed=backend.speak('b','yerel',1)
  spoken[1].onerror!({error:'synthesis-failed'} as SpeechSynthesisErrorEvent)
  await assert.rejects(failed)
})

test('native platform never falls back to web speech',async()=>{
  const {host,spoken}=web([speech('yerel',true)])
  host.Capacitor={isNativePlatform:()=>true}
  const missing=createBackend(host)
  assert.deepEqual(await missing.voices(),[])
  await assert.rejects(missing.speak('a','yerel',1))
  const log:unknown[]=[]
  host.Capacitor.Plugins={Narration:{
    async voices(){return {voices:[{id:'n1',name:'Cihaz',lang:'tr-TR'}]}},
    async speak(options){log.push(options)},
    async stop(){log.push('stop')}
  }}
  const native=createBackend(host)
  assert.deepEqual((await native.voices()).map(v=>v.id),['n1'])
  await native.speak('a','n1',0.8)
  await native.stop()
  assert.deepEqual(log,[{text:'a',voice:'n1',rate:0.8},'stop'])
  assert.equal(spoken.length,0)
})

// createNarration için yalnızca kullandığı DOM yüzeyi.
class Fake{
  [key:string]:any
  children:(Fake|string)[]=[]
  constructor(tag:string){this.tag=tag}
  append(...nodes:(Fake|string)[]){this.children.push(...nodes)}
  replaceChildren(...nodes:(Fake|string)[]){this.children=nodes}
  setAttribute(name:string,value:string){this['@'+name]=value}
  find(id:string):Fake|undefined{
    if(this.id===id)return this
    for(const child of this.children)if(child instanceof Fake){const found=child.find(id);if(found)return found}
  }
}
function scene(list:SpeechSynthesisVoice[],stored:Record<string,string>={}){
  const fake=web(list),events=new Map<string,()=>void>()
  const target={addEventListener:(type:string,f:()=>void)=>events.set(type,f),removeEventListener:(type:string)=>events.delete(type)}
  const doc={...target,visibilityState:'visible',createElement:(tag:string)=>new Fake(tag)}
  const scope=globalThis as any
  scope.document=doc
  scope.window={...fake.host,...target,localStorage:{getItem:(k:string)=>stored[k]??null,setItem:(k:string,v:string)=>{stored[k]=v}}}
  const panel=new Fake('section')
  let closed=0
  const narration=createNarration({panel:panel as unknown as HTMLElement,close:()=>{closed++}})
  const $=(id:string)=>panel.find(id)!
  return {...fake,panel,narration,$,events,doc,stored,closed:()=>closed,done(){delete scope.window;delete scope.document}}
}

test('panel never starts alone; toggle, background and close control speech',async()=>{
  const ui=scene([speech('en',true,'en-US'),speech('tr',true)])
  try{
    ui.narration.open('Birinci cümle. İkinci cümle.')
    await tick()
    assert.equal(ui.spoken.length,0)
    assert.equal(ui.$('narrVoice').value,'tr')
    assert.equal(ui.$('narrToggle').textContent,'Başlat')
    ui.$('narrToggle').onclick()
    assert.equal(ui.spoken[0].text,'Birinci cümle.')
    assert.equal(ui.$('narrToggle').textContent,'Duraklat')
    ui.doc.visibilityState='hidden'
    ui.events.get('visibilitychange')!()
    assert.equal(ui.$('narrToggle').textContent,'Sürdür')
    assert.match(ui.$('narrStatus').textContent,/arka plan/i)
    assert.equal(ui.cancels(),1)
    ui.$('narrToggle').onclick()
    assert.equal(ui.spoken[1].text,'Birinci cümle.')
    ui.$('narrClose').onclick()
    assert.equal(ui.closed(),1)
    assert.equal(ui.cancels(),2)
    ui.narration.close()
    assert.equal(ui.cancels(),2)
    assert.equal(ui.listeners.size,0)
    assert.equal(ui.events.size,0)
    ui.spoken[1].onend!({} as SpeechSynthesisEvent);await tick()
    assert.equal(ui.spoken.length,2)
  }finally{ui.done()}
})

test('missing offline voice warns, voiceschanged recovers, preferences stay on the device',async()=>{
  const list:SpeechSynthesisVoice[]=[]
  const ui=scene(list,{'narration-v1':'{"voice":"ikinci","rate":9}'})
  try{
    ui.narration.open('Metin.')
    await tick()
    assert.equal(ui.$('narrToggle').disabled,true)
    assert.match(ui.$('narrStatus').textContent,/çevrimdışı ses bulunamadı/)
    list.push(speech('ilk',true),speech('ikinci',true))
    ui.listeners.forEach(f=>f());await tick()
    assert.equal(ui.$('narrToggle').disabled,false)
    assert.equal(ui.$('narrVoice').value,'ikinci')
    assert.equal(ui.$('narrRate').value,'1')
    ui.$('narrToggle').onclick()
    ui.$('narrRate').value='1.3'
    ui.$('narrRate').onchange()
    assert.equal(ui.spoken.at(-1)!.rate,1.3)
    assert.deepEqual(JSON.parse(ui.stored['narration-v1']),{voice:'ikinci',rate:1.3})
    list.pop()
    ui.listeners.forEach(f=>f());await tick()
    assert.equal(ui.$('narrToggle').textContent,'Sürdür')
    assert.match(ui.$('narrStatus').textContent,/artık kullanılamıyor/)
    ui.narration.open(' ')
    await tick()
    assert.equal(ui.$('narrToggle').disabled,true)
    assert.match(ui.$('narrStatus').textContent,/okunacak metin yok/)
    assert(!JSON.stringify(ui.stored).includes('Metin'))
  }finally{ui.done()}
})

test('without Intl.Segmenter the module still loads and splits safely',async()=>{
  const real=Intl.Segmenter,intl=Intl as {Segmenter?:typeof Intl.Segmenter}
  delete intl.Segmenter
  try{
    // Sorgu eki modülü yeniden değerlendirtir.
    const url='../app/narration-engine.ts?no-segmenter'
    const bare:typeof import('../app/narration-engine.ts')=await import(url)
    assert.deepEqual(bare.splitText('Sayı 3.5 oldu. “Gel!” Üçüncü mü? Evet…\n\n***\n\nBaşlık'),
      ['Sayı 3.5 oldu.','“Gel!”','Üçüncü mü?','Evet…','Başlık'])
    assert(bare.splitText('sözcük '.repeat(400)).every(p=>p.length<=240))
    const text='a'+'𝔸'.repeat(700),parts=bare.splitText(text)
    assert.equal(parts.join(''),text)
    assert(parts.every(p=>p.length<=240&&!/\p{Surrogate}/u.test(p)))
  }finally{intl.Segmenter=real}
})

test('close releases the document text; stop keeps it for a restart',async()=>{
  const ui=scene([speech('tr',true)])
  try{
    ui.narration.open('Eski belge. Devamı.')
    await tick()
    ui.$('narrToggle').onclick()
    ui.$('narrStop').onclick()
    ui.$('narrToggle').onclick()
    assert.equal(ui.spoken[1].text,'Eski belge.')
    ui.narration.close()
    ui.$('narrToggle').onclick()
    assert.equal(ui.spoken.length,2)
  }finally{ui.done()}
})
