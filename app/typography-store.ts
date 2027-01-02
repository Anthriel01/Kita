// Paragraf tercihleri ve kişisel yazı tipinin yerel kaydı. DOM'a dokunmaz; hiçbir şey ağa çıkmaz.
export const PREFS_KEY='reader-typography'
/** Okuyucunun kendi yazı ailesi tercihi; kişisel yazı tipi seçiliyken değeri `custom` olur. */
export const FONT_KEY='reader-font'
export const FONT_LIMIT=10*1024*1024

export const CHOICES={
  align:['default','left','justify'],
  spacing:['default','tight','wide'],
  indent:['none','small','large'],
  hyphen:['off','tr','en']
} as const
export type Name=keyof typeof CHOICES
export type Prefs={[K in Name]:typeof CHOICES[K][number]}

export type Store=Pick<Storage,'getItem'|'setItem'>
export type FontRecord={id:string,name:string,data:ArrayBuffer}
export type FontDb={get():Promise<FontRecord|undefined>,put(record:FontRecord):Promise<void>,delete():Promise<void>}
export type Face={family:string,dispose():void}
export type FontView={
  /** `#docFont` üzerinde şu an seçili değer. */
  selected():string
  fallback():string
  /** `custom` seçeneğini ve yazı ailesini kurar; `undefined` ikisini de kaldırır. */
  install(face:Face|undefined):void
  select(value:string):void
  /** Kayıtlı veya yüklü bir kişisel yazı tipi olup olmadığı. */
  state(stored:boolean,name:string):void
  notify(message:string):void
  before():void
  after():void
}

export function parsePrefs(raw:string|null):Prefs{
  let saved:any
  try{saved=JSON.parse(raw||'{}')}catch{}
  const pick=<K extends Name>(name:K)=>
    ((CHOICES[name] as readonly unknown[]).includes(saved?.[name])?saved[name]:CHOICES[name][0]) as Prefs[K]
  return {align:pick('align'),spacing:pick('spacing'),indent:pick('indent'),hyphen:pick('hyphen')}
}

const SIZE_ERROR='Yazı tipi dosyası 10 MB sınırını aşıyor.'
/** Uzantı, boyut ve dosya imzası. Yazı tipinin tamamını tarayıcı ayrıca doğrular. */
export function checkFont(name:string,data:ArrayBuffer){
  if(!/\.(ttf|otf|woff2?)$/i.test(name))throw Error('TTF, OTF, WOFF veya WOFF2 dosyası seç.')
  if(data.byteLength>FONT_LIMIT)throw Error(SIZE_ERROR)
  const bad=Error('Dosya bozuk veya desteklenen bir yazı tipi değil.')
  if(data.byteLength<44)throw bad
  const view=new DataView(data),tag=view.getUint32(0)
  // wOFF ve wOF2 başlığı dosyanın tam boyunu taşır; yarım dosya burada elenir.
  if(tag===0x774f4646||tag===0x774f4632){
    if(view.getUint32(8)!==data.byteLength)throw bad
    return
  }
  // TrueType, OTTO (CFF) ve eski Apple `true` imzası; ardından tablo dizini sığmalı.
  if(tag!==0x00010000&&tag!==0x4f54544f&&tag!==0x74727565)throw bad
  const tables=view.getUint16(4)
  if(!tables||12+tables*16>data.byteLength)throw bad
}

const STORE_ERROR='Yazı tipi bu cihazda saklanamadı. Önceki tercih korundu.'
const quota=(e:unknown)=>(e as {name?:string}|null)?.name==='QuotaExceededError'

export function createFontKeeper(env:{
  storage:()=>Store,db:FontDb,load:(data:ArrayBuffer,family:string)=>Promise<Face>,view:FontView
}){
  const {db,view}=env
  let active:{face:Face,id:string,name:string}|undefined,stored=false
  // Geri yükleme, seçme ve kaldırma sırayla çalışır; geç biten eski iş yenisinin üstüne yazamaz.
  let tail:Promise<unknown>=Promise.resolve()
  const queue=(job:()=>Promise<void>)=>{
    const next=tail.then(job).catch(()=>view.notify('Yazı tipi işlemi tamamlanamadı.'))
    tail=next
    return next
  }
  const preference=()=>{try{return env.storage().getItem(FONT_KEY)}catch{return null}}
  const prefer=(value:string)=>env.storage().setItem(FONT_KEY,value)
  const publish=()=>view.state(stored,active?.name??'')
  const relayout=(change:()=>void)=>{view.before();change();view.after()}
  const family=(id:string)=>'kita-custom-'+id
  /** Yüklü yazı tipi tercih edilmiş ama seçili değilse seçer. */
  function adopt(){
    if(active&&preference()==='custom'&&view.selected()!=='custom')relayout(()=>view.select('custom'))
  }
  async function putBack(record:FontRecord|undefined){
    try{await(record?db.put(record):db.delete())}catch{}
  }
  return {
    id:()=>active?.id??'',
    adopt,
    restore:()=>queue(async()=>{
      let record:FontRecord|undefined
      try{record=await db.get()}
      catch{
        if(preference()==='custom')view.notify('Cihaz depolaması açılamadı; kişisel yazı tipi yüklenemedi.')
        return
      }
      if(!record)return
      stored=true
      try{
        checkFont(record.name,record.data)
        const face=await env.load(record.data,family(record.id))
        active={face,id:record.id,name:record.name}
      }catch{
        view.notify('Kayıtlı kişisel yazı tipi açılamadı. Kaldırabilir veya başka dosya seçebilirsin.')
        publish()
        return
      }
      view.install(active.face)
      publish()
      adopt()
    }),
    choose(file:{name:string,size:number,arrayBuffer():Promise<ArrayBuffer>}){
      // Okur dosya işlenirken listeden başka bir yazı seçerse o seçim kazanır.
      const picked=preference()
      return queue(async()=>{
        view.notify('Yazı tipi açılıyor…')
        const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8)
        const name=file.name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
        let data:ArrayBuffer,face:Face
        try{
          if(file.size>FONT_LIMIT)throw Error(SIZE_ERROR)
          data=await file.arrayBuffer()
          checkFont(name,data)
        }catch(e){
          view.notify((e instanceof Error&&/[çğıöşü]/i.test(e.message)?e.message:'Dosya okunamadı.')+' Önceki tercih korundu.')
          return
        }
        try{face=await env.load(data,family(id))}
        catch{view.notify('Dosya bozuk; yazı tipi açılamadı. Önceki tercih korundu.');return}
        const record={id,name:name.length>80?name.slice(0,60)+'…'+name.slice(-16):name,data}
        let previous:FontRecord|undefined
        try{
          previous=await db.get()
          await db.put(record)
        }catch(e){
          face.dispose()
          view.notify(quota(e)?'Cihazda yer yok. Önceki tercih korundu.':STORE_ERROR)
          return
        }
        const now=preference(),wanted=now===picked||now==='custom'
        if(wanted){
          try{prefer('custom')}
          catch{
            await putBack(previous)
            face.dispose()
            view.notify(STORE_ERROR)
            return
          }
        }
        const old=active
        active={face,id,name:record.name}
        stored=true
        const change=()=>{view.install(face);if(wanted)view.select('custom')}
        if(wanted||view.selected()==='custom')relayout(change)
        else change()
        old?.face.dispose()
        publish()
        view.notify('Kişisel yazı tipi kaydedildi.')
      })
    },
    remove:()=>queue(async()=>{
      const failed='Yazı tipi kaldırılamadı. Önceki tercih korundu.'
      let previous:FontRecord|undefined
      try{previous=await db.get()}catch{}
      try{await db.delete()}catch{view.notify(failed);return}
      if(preference()==='custom'){
        try{prefer(view.fallback())}
        catch{await putBack(previous);view.notify(failed);return}
      }
      const old=active
      active=undefined
      stored=false
      if(view.selected()==='custom')relayout(()=>{view.select(view.fallback());view.install(undefined)})
      else view.install(undefined)
      old?.face.dispose()
      publish()
      view.notify('Kişisel yazı tipi kaldırıldı.')
    })
  }
}

/** Tek kayıtlık IndexedDB. Her işlem bağlantıyı kapatır; yazma ancak işlem tamamlanınca başarılıdır. */
export function fontDb():FontDb{
  async function run<T>(mode:IDBTransactionMode,job:(store:IDBObjectStore)=>IDBRequest<T>){
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const open=indexedDB.open('kita-typography',1)
      open.onupgradeneeded=()=>{open.result.createObjectStore('font')}
      open.onsuccess=()=>resolve(open.result)
      open.onerror=()=>reject(open.error)
      open.onblocked=()=>reject(Error('blocked'))
    })
    try{
      return await new Promise<T>((resolve,reject)=>{
        const tx=db.transaction('font',mode),request=job(tx.objectStore('font'))
        tx.oncomplete=()=>resolve(request.result)
        tx.onabort=tx.onerror=()=>reject(tx.error??request.error)
      })
    }finally{db.close()}
  }
  return {
    get:()=>run<FontRecord|undefined>('readonly',store=>store.get('custom')),
    put:async record=>{await run('readwrite',store=>store.put(record,'custom'))},
    delete:async()=>{await run('readwrite',store=>store.delete('custom'))}
  }
}
