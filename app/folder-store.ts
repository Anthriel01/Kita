// Klasör gezgininin mantığı. Yalnızca seçilen klasörün doğrudan içindeki adlar listelenir;
// alt klasöre inilmez, hiçbir şey kaydedilmez ve dosya yalnızca tıklanınca okunur.
import {LIMITS} from './shelf-store.ts'
import {fold,matcher} from './reader-text.ts'

/** `formats.ts` ve `DocumentsPlugin.kt` ile aynı uzantılar. */
export const FORMATS:ReadonlySet<string>=new Set(('pdf md markdown txt log csv tsv json xml html htm epub fb2 docx odt rtf xlsx pptx cbz jpg jpeg png webp gif '+
  'js mjs cjs jsx ts tsx py java kt kts c h cpp hpp cc cs go rs rb php swift sh bat ps1 sql css scss less yaml yml toml ini cfg conf gradle lua dart r vue svelte tex rst').split(' '))
export const FOLDER_LIMITS={supported:1000,examined:5000,file:LIMITS.file}
export const TOO_LARGE='Dosya 80 MB sınırını aşıyor.'

/** `size` bilinmiyorsa `null`: masaüstünde listeleme dosyaya dokunmaz. */
export type FolderItem={id:string,name:string,size:number|null}

export const extensionOf=(name:string)=>{
  const dot=name.lastIndexOf('.')
  return dot<0?'':name.slice(dot+1).toLowerCase()
}
// Denetim ve yön karakterleri adı olduğundan farklı gösterebilir.
const unsafe=/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069/\\]/
export const listable=(name:unknown):name is string=>typeof name==='string'&&name.length<=255&&
  !name.startsWith('.')&&!unsafe.test(name)&&FORMATS.has(extensionOf(name))

const collator=new Intl.Collator('tr',{numeric:true,sensitivity:'base'})
export const sortItems=(items:FolderItem[])=>items.sort((a,b)=>collator.compare(a.name,b.name))

/** Ad araması belge aramasıyla aynı Türkçe kuralları kullanır. `type` uzantıdır; boşsa hepsi. */
export function filterItems(items:FolderItem[],query:string,type:string){
  const pattern=matcher(query)
  return items.filter(item=>(!type||extensionOf(item.name)===type)&&
    (!pattern||fold(item.name.normalize('NFC')).search(pattern)>=0))
}

// Android yerel dosya okuma. `main.ts` içindeki seçimle aynı parça parça aktarım.
export type NativeHandle={id:string,name:string,size:number}
export type NativeReader={
  read(data:{id:string,offset:number}):Promise<{data:string}>
  close(data:{id:string}):Promise<void>
}
/** Açık yerel dosyayı okur ve her durumda kapatır. `alive` düşerse `undefined`. */
export async function readNativeFile(docs:NativeReader,{id,name,size}:NativeHandle,alive:()=>boolean=()=>true):Promise<File|undefined>{
  try{
    if(!alive())return
    if(!Number.isSafeInteger(size)||size<0)throw Error('Dosya tam okunamadı.')
    if(size>FOLDER_LIMITS.file)throw Error(TOO_LARGE)
    const chunks:Blob[]=[]
    for(let offset=0;offset<size;){
      const {data}=await docs.read({id,offset})
      if(!alive())return
      const bytes=Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))
      if(!bytes.length||offset+bytes.length>size)throw Error('Dosya tam okunamadı.')
      chunks.push(new Blob([bytes]))
      offset+=bytes.length
    }
    return new File(chunks,name)
  }finally{
    // Kapatma hatası okunan dosyayı veya asıl hatayı gölgelemez.
    try{await docs.close({id})}catch{}
  }
}

export type Folder={
  items:FolderItem[]
  truncated:boolean
  load(id:string,alive:()=>boolean):Promise<File|undefined>
  release():void
}
/** Seçiciyi açar. Vazgeçilirse `undefined` veya `AbortError`; seçilirse klasörü listeleyen işlev. */
export type FolderSource=()=>Promise<((alive:()=>boolean)=>Promise<Folder>)|undefined>

type Entry={kind:string,name:string,getFile():Promise<File>}
type Directory={values():AsyncIterable<Entry>}
export type FolderPlugin=NativeReader&{
  pickFolder():Promise<{session?:string,entries?:FolderItem[],truncated?:boolean}>
  openFolderFile(data:{session:string,id:string}):Promise<NativeHandle>
  closeFolder(data:{session:string}):Promise<void>
}
export type FolderHost={
  showDirectoryPicker?(options:{mode:'read'}):Promise<Directory>
  Capacitor?:{isNativePlatform?():boolean,Plugins?:{Documents?:Partial<FolderPlugin>}}
}

function desktopSource(host:FolderHost):FolderSource{
  return async()=>{
    const directory=await host.showDirectoryPicker!({mode:'read'})
    return async alive=>{
      const handles=new Map<string,Entry>(),items:FolderItem[]=[]
      let examined=0,truncated=false
      for await(const entry of directory.values()){
        if(!alive())break
        if(examined>=FOLDER_LIMITS.examined||items.length>=FOLDER_LIMITS.supported){truncated=true;break}
        examined++
        if(entry.kind!=='file'||!listable(entry.name))continue
        const id=String(examined)
        handles.set(id,entry)
        items.push({id,name:entry.name,size:null})
      }
      return {items:sortItems(items),truncated,release:()=>handles.clear(),
        async load(id,alive){
          const entry=handles.get(id)
          if(!entry)return
          let file:File
          // getFile içerik okumaz; yalnızca boyut gibi bilgileri getirir.
          try{file=await entry.getFile()}
          catch{throw Error('Dosyaya erişilemiyor; taşınmış veya silinmiş olabilir. Klasörü yeniden seç.')}
          if(!alive())return
          if(file.size>FOLDER_LIMITS.file)throw Error(TOO_LARGE)
          return file
        }}
    }
  }
}

function nativeSource(docs:FolderPlugin):FolderSource{
  return async()=>{
    const picked=await docs.pickFolder()
    const session=picked?.session
    if(typeof session!=='string'||!session)return
    const release=()=>{void (async()=>docs.closeFolder({session}))().catch(()=>{})}
    if(!Array.isArray(picked.entries)){release();throw Error('Klasör listesi alınamadı.')}
    const items:FolderItem[]=[]
    let truncated=picked.truncated===true
    for(const [n,entry] of picked.entries.entries()){
      if(n>=FOLDER_LIMITS.examined||items.length>=FOLDER_LIMITS.supported){truncated=true;break}
      if(typeof entry?.id!=='string'||!entry.id||!listable(entry.name))continue
      const size=typeof entry.size==='number'&&entry.size>=0?entry.size:null
      items.push({id:entry.id,name:entry.name,size})
    }
    sortItems(items)
    return async()=>({items,truncated,release,
      async load(id,alive){
        const handle=await docs.openFolderFile({session,id})
        // Klasör bu arada değiştiyse de açılan tutamaç kapatılır.
        return readNativeFile(docs,handle,alive)
      }})
  }
}

/** Bu ortamda klasör seçilemiyorsa `undefined`. Android'de masaüstü seçicisine düşülmez. */
export function folderSource(host:FolderHost):FolderSource|undefined{
  const docs=host.Capacitor?.Plugins?.Documents
  if(docs||host.Capacitor?.isNativePlatform?.()){
    const ready=docs&&(['pickFolder','openFolderFile','closeFolder','read','close'] as const).every(name=>typeof docs[name]==='function')
    return ready?nativeSource(docs as FolderPlugin):undefined
  }
  return typeof host.showDirectoryPicker==='function'?desktopSource(host):undefined
}

export type FolderView={
  /** Sistem seçicisi açık. */
  picking:boolean
  scanning:boolean
  /** Henüz klasör seçilmediyse `undefined`. */
  folder:Folder|undefined
  /** Okunmakta olan öğenin kimliği. */
  opening:string|undefined
  error:string
}

/** Tek bir bağlanmanın durumu. Eski seçimden veya kapatmadan sonra gelen sonuçlar yok sayılır. */
export function createFolderBrowser(source:FolderSource|undefined,open:(file:File)=>Promise<void>,changed:()=>void){
  const view:FolderView={picking:false,scanning:false,folder:undefined,opening:undefined,error:''}
  // `generation` klasörü, `turn` süren belge açılışını geçersiz kılar.
  let generation=0,turn=0,dead=false
  const message=(e:unknown,fallback:string)=>e instanceof Error&&e.message?e.message:fallback

  /** Yalnızca kullanıcı hareketinden çağrılır; seçici beklemeden açılır. */
  async function pick(){
    if(dead||view.picking||!source)return
    // Süren açılış, seçici açılır açılmaz düşer; vazgeçilse de yalnızca liste korunur.
    turn++
    view.picking=true;view.opening=undefined;view.error=''
    changed()
    let scan:Awaited<ReturnType<FolderSource>>
    try{scan=await source()}
    catch(e){
      if(dead)return
      view.picking=false
      // Vazgeçmek hata değildir; önceki liste yerinde kalır.
      if((e as {name?:string}|null)?.name!=='AbortError')view.error='Klasör seçilemedi. Yeniden dene.'
      changed()
      return
    }
    view.picking=false
    // Seçici açıkken kapatıldıysa gelen oturum hemen bırakılır.
    if(dead){void scan?.(()=>false).then(folder=>folder.release(),()=>{});return}
    if(!scan){changed();return}
    const run=++generation
    view.folder?.release()
    view.folder=undefined;view.error='';view.scanning=true
    changed()
    try{
      const folder=await scan(()=>run===generation)
      if(run!==generation){folder.release();return}
      view.folder=folder
    }catch{
      if(run!==generation)return
      view.error='Klasör okunamadı. Yeniden seç.'
    }
    view.scanning=false
    changed()
  }

  async function openItem(id:string){
    const folder=view.folder,item=folder?.items.find(i=>i.id===id)
    if(dead||view.picking||!folder||!item||view.opening!==undefined)return
    if(item.size!==null&&item.size>FOLDER_LIMITS.file){view.error=TOO_LARGE;changed();return}
    const run=generation,mine=turn,alive=()=>run===generation&&mine===turn
    view.opening=id;view.error=''
    changed()
    try{
      const file=await folder.load(id,alive)
      if(file&&alive())await open(file)
    }catch(e){
      if(alive())view.error=message(e,'Dosya açılamadı.')
    }
    if(!alive())return
    view.opening=undefined
    changed()
  }

  function dispose(){
    if(dead)return
    dead=true;generation++
    view.folder?.release()
    view.folder=undefined;view.opening=undefined
  }

  return {view,pick,openItem,dispose}
}
