// Elle girilen yazar/seri bilgisi, raf görünümü seçimi ve kapak küçük resimleri. Raf, konum ve alıntı
// kayıtlarına yazmaz; yalnızca `shelf-v1` içinden belgenin hâlâ rafta olup olmadığını okur.
// Belge içeriği saklanmaz ve hiçbir şey ağa çıkmaz.
import {SHELF_KEY,isKey,parseShelf,type Book} from './shelf-store.ts'
import {imageType} from './archives.ts'
import {fold} from './reader-text.ts'

/** `coverId` kapağın sürümüdür; her yeni kapak ayrı kayda yazılır. */
export type Meta={author?:string,series?:string,sequence?:number,cover?:true,coverId?:string}
export type Catalog=Map<string,Meta>
export type View={layout:'list'|'grid',order:'shelf'|'series'}
export type Saved='ok'|'gone'|'full'|'failed'
export type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
/** `prune` anahtarları okuma ve silmeyi tek işlemde yapar. */
export type CoverDb={
  get(key:string):Promise<Blob|undefined>
  put(key:string,blob:Blob):Promise<void>
  delete(key:string):Promise<void>
  prune(drop:(key:string)=>boolean):Promise<void>
}

export const CATALOG_KEY='catalog-v1'
export const VIEW_KEY='catalog-view-v1'
export const TEXT_LIMIT=120
export const SEQUENCE_LIMIT=9999
/** `input` ve `pixels` seçilen görselin, `width` ve `height` saklanan küçük resmin sınırıdır. */
export const COVER={input:15*1024*1024,pixels:40_000_000,width:360,height:540}

// Denetim ve yön karakterleri adı olduğundan farklı gösterebilir.
const hidden=/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g
const text=(value:unknown)=>typeof value==='string'?
  value.slice(0,1000).normalize('NFC').replace(/\s+/g,' ').replace(hidden,'').replace(/ {2,}/g,' ').trim().slice(0,TEXT_LIMIT).trim():''
const sequenceOk=(value:unknown):value is number=>typeof value==='number'&&value>=0&&value<=SEQUENCE_LIMIT

/** Boş alanlar kayda girmez. Seri adı olmayan sıra numarası anlamsızdır. */
export function cleanMeta(value:any):Meta{
  const meta:Meta={},author=text(value?.author),series=text(value?.series)
  if(author)meta.author=author
  if(series){
    meta.series=series
    if(sequenceOk(value.sequence))meta.sequence=value.sequence
  }
  if(value?.cover===true){
    meta.cover=true
    if(typeof value.coverId==='string'&&/^[0-9a-z-]{1,64}$/.test(value.coverId))meta.coverId=value.coverId
  }
  return meta
}
/** Boşsa `undefined`, geçersizse `null`. Ondalık ayracı virgül veya nokta olabilir. */
export function parseSequence(raw:string):number|null|undefined{
  const value=raw.trim()
  if(!value)return
  if(!/^\d{1,4}([.,]\d{1,2})?$/.test(value))return null
  return Number(value.replace(',','.'))
}

export function parseCatalog(raw:string|null):Catalog{
  const catalog:Catalog=new Map()
  let saved:unknown
  try{saved=JSON.parse(raw||'{}')}catch{return catalog}
  if(!saved||typeof saved!=='object'||Array.isArray(saved))return catalog
  for(const [key,value] of Object.entries(saved)){
    if(!isKey(key))continue
    const meta=cleanMeta(value)
    if(Object.keys(meta).length)catalog.set(key,meta)
  }
  return catalog
}

export function parseView(raw:string|null):View{
  let saved:any
  try{saved=JSON.parse(raw||'{}')}catch{}
  return {layout:saved?.layout==='grid'?'grid':'list',order:saved?.order==='series'?'series':'shelf'}
}

/** Her sözcük ad, yazar veya seri adında geçmelidir; hangisinde geçtiği fark etmez. */
export function searchBooks(books:Book[],catalog:Catalog,query:string){
  const words=fold(query.normalize('NFC')).split(/\s+/).filter(Boolean)
  if(!words.length)return books
  return books.filter(book=>{
    const meta=catalog.get(book.key)
    const fields=[book.name,meta?.author??'',meta?.series??''].join('\n').normalize('NFC')
    // Büyük harfli İngilizce adlar da bulunsun: «WITCHER» hem «witcher» hem «wıtcher» sayılır.
    const haystack=fold(fields)+'\n'+fields.toLowerCase()
    return words.every(word=>haystack.includes(word))
  })
}

const collator=new Intl.Collator('tr',{numeric:true,sensitivity:'base'})
/** Seriler ada, ciltler numaraya göre; numarasız ciltler serinin sonunda, serisizler en sonda ada göre. */
export function seriesOrder(books:Book[],catalog:Catalog){
  return [...books].sort((a,b)=>{
    const x=catalog.get(a.key),y=catalog.get(b.key)
    if(!x?.series!==!y?.series)return x?.series?-1:1
    // Sonsuzluk farkı NaN olur; numarasız iki cilt ada göre sıralanır.
    return collator.compare(x?.series??'',y?.series??'')||
      (x?.sequence??Infinity)-(y?.sequence??Infinity)||
      collator.compare(a.name,b.name)
  })
}

/** Rafta adın altında görünen satır: «Yazar · Seri 2». */
export function metaLine(meta:Meta|undefined){
  const series=meta?.series?meta.series+(meta.sequence===undefined?'':' '+String(meta.sequence).replace('.',',')):''
  return [meta?.author,series].filter(Boolean).join(' · ')
}

/** Görselin türünü uzantıdan değil içeriğinden doğrular. `head` dosyanın başıdır. */
export function checkCover(head:Uint8Array,size:number){
  if(size>COVER.input)throw Error('Görsel 15 MB sınırını aşıyor.')
  const info=imageType(head)
  if(!info||!['image/jpeg','image/png','image/webp'].includes(info.type))throw Error('Kapak için JPEG, PNG veya WebP seç.')
  if(!(info.pixels>0&&info.pixels<=COVER.pixels))throw Error('Görsel bozuk veya 40 megapiksel sınırını aşıyor.')
  return info.type
}

/** Oranı koruyarak küçük resim kutusuna sığdırır; küçük görsel büyütülmez. */
export function coverSize(width:number,height:number){
  const scale=Math.min(1,COVER.width/width,COVER.height/height)
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))}
}

const quota=(e:unknown)=>(e as {name?:string}|null)?.name==='QuotaExceededError'

/** Kapağın `CoverDb` anahtarı. Yeni sürüm eskisinin üstüne yazmaz. */
const coverKey=(key:string,meta:Meta)=>meta.coverId?key+'#'+meta.coverId:key

/** Bozuk kayıt hangi kapağın kullanıldığını söyleyemez. */
function intact(raw:string|null){
  if(raw===null)return true
  try{
    const value=JSON.parse(raw)
    return !!value&&typeof value==='object'&&!Array.isArray(value)
  }catch{return false}
}

export function createCatalog(storage:()=>Store,covers:CoverDb){
  /** Yazılmış ama henüz kayda geçmemiş kapaklar; temizlik bunlara dokunmaz. */
  const staged=new Set<string>()
  /** Belge başına son kayıt işlemi; aynı belgenin kayıtları çağrı sırasıyla uygulanır. */
  const turns=new Map<string,Promise<unknown>>()
  // Depolama kapalıyken görünüm seçimi en azından oturum boyunca geçerli kalır.
  let fallback:View|undefined
  const get=(name:string)=>{try{return storage().getItem(name)}catch{return null}}
  const read=()=>parseCatalog(get(CATALOG_KEY))
  /** Depo okunamıyorsa `undefined`: boş kayıt sayılmaz, hiçbir şey yazılmaz veya silinmez. */
  function state(){
    let raw:string|null,shelf:string|null
    try{const store=storage();raw=store.getItem(CATALOG_KEY);shelf=store.getItem(SHELF_KEY)}
    catch{return}
    return {catalog:parseCatalog(raw),intact:intact(raw),listed:new Set(parseShelf(shelf).books.map(b=>b.key))}
  }
  function write(catalog:Catalog){
    try{
      if(catalog.size)storage().setItem(CATALOG_KEY,JSON.stringify(Object.fromEntries(catalog)))
      else storage().removeItem(CATALOG_KEY)
      return true
    }catch{return false}
  }
  const discard=async(id:string)=>{try{await covers.delete(id)}catch{/* Sonraki temizlik siler. */}}

  async function commit(key:string,draft:Omit<Meta,'cover'|'coverId'>,cover?:Blob|null):Promise<Saved>{
    const before=state()
    if(!before)return 'failed'
    if(!before.listed.has(key))return 'gone'
    const version=cover?crypto.randomUUID():undefined,added=version&&key+'#'+version
    if(added)staged.add(added)
    try{
      if(cover&&added){
        try{await covers.put(added,cover)}
        catch(e){return quota(e)?'full':'failed'}
      }
      // Kapak yazılırken raf değişmiş olabilir. Buradan kayda yazana kadar bekleme yoktur.
      const now=state()
      const refused=!now?'failed':!now.listed.has(key)?'gone':undefined
      if(!now||refused){
        if(added)await discard(added)
        return refused??'failed'
      }
      const old=now.catalog.get(key),kept=cover===undefined&&old?.cover
      const meta=cleanMeta({...draft,cover:!!cover||kept,coverId:version??(kept?old.coverId:undefined)})
      if(Object.keys(meta).length)now.catalog.set(key,meta)
      else now.catalog.delete(key)
      if(!write(now.catalog)){
        if(added)await discard(added)
        return 'full'
      }
      // Eski kapak yalnızca yeni kayıt yazıldıktan sonra silinir.
      if(cover!==undefined&&old?.cover)await discard(coverKey(key,old))
      return 'ok'
    }finally{
      if(added)staged.delete(added)
    }
  }

  /** `cover`: `undefined` eskisini korur, `null` kaldırır, görsel yenisiyle değiştirir. */
  function save(key:string,draft:Omit<Meta,'cover'|'coverId'>,cover?:Blob|null):Promise<Saved>{
    if(!isKey(key))return Promise.resolve('gone')
    const result=(turns.get(key)??Promise.resolve()).then(()=>commit(key,draft,cover))
    const tail:Promise<void>=result.then(()=>{},()=>{}).then(()=>{if(turns.get(key)===tail)turns.delete(key)})
    turns.set(key,tail)
    return result
  }

  /** `keys` rafta kalan belgelerdir. Geç kalan bir çağrı, şu an rafta olanı silemez. */
  function prune(keys:string[]):Promise<void>{
    const now=state()
    if(!now)return Promise.resolve()
    const keep=new Set(keys)
    let changed=false
    for(const key of now.catalog.keys())if(!keep.has(key)&&!now.listed.has(key)){now.catalog.delete(key);changed=true}
    if(changed)write(now.catalog)
    return covers.prune(id=>{
      // Silme anındaki kayda bakılır.
      const current=!staged.has(id)&&state()
      if(!current)return false
      const key=id.split('#')[0]
      if(!keep.has(key)&&!current.listed.has(key))return true
      const meta=current.catalog.get(key)
      return current.intact&&!(meta?.cover&&coverKey(key,meta)===id)
    }).catch(()=>{/* IndexedDB yoksa saklanmış kapak da yoktur. */})
  }

  return {
    read,save,prune,
    async cover(key:string){
      const meta=read().get(key)
      return meta?.cover?covers.get(coverKey(key,meta)):undefined
    },
    view:():View=>fallback??parseView(get(VIEW_KEY)),
    setView(view:View){
      try{storage().setItem(VIEW_KEY,JSON.stringify(view));fallback=undefined}
      catch{fallback=view}
    },
  }
}

async function run<T>(mode:IDBTransactionMode,work:(store:IDBObjectStore)=>()=>T):Promise<T>{
  const db=await new Promise<IDBDatabase>((ok,fail)=>{
    const open=indexedDB.open('kita-catalog',1)
    open.onupgradeneeded=()=>{open.result.createObjectStore('covers',{keyPath:'key'})}
    open.onsuccess=()=>ok(open.result)
    open.onerror=()=>fail(open.error)
  })
  try{
    return await new Promise<T>((ok,fail)=>{
      const tx=db.transaction('covers',mode),result=work(tx.objectStore('covers'))
      tx.oncomplete=()=>ok(result())
      tx.onabort=()=>fail(tx.error)
    })
  }finally{db.close()}
}
const coverDb:CoverDb={
  get:key=>run('readonly',store=>{
    const request=store.get(key)
    return ()=>request.result?.blob instanceof Blob?request.result.blob as Blob:undefined
  }),
  put:(key,blob)=>run('readwrite',store=>{store.put({key,blob});return ()=>{}}),
  delete:key=>run('readwrite',store=>{store.delete(key);return ()=>{}}),
  prune:drop=>run('readwrite',store=>{
    const request=store.getAllKeys()
    request.onsuccess=()=>{for(const key of request.result)if(drop(String(key)))store.delete(key)}
    return ()=>{}
  }),
}

export const catalogStore=createCatalog(()=>localStorage,coverDb)
