// Notların yedek biçimi: toplama, katı doğrulama ve yalnızca ekleyen birleştirme. DOM ve ağ yok.
// Yalnızca `reader-v1-<hex>`, `quotes-v1-<hex>` ve ad seçeneği için raf kaydı okunur.
import {NOTE_LIMIT,TAG_LIMIT,cleanNote,parseProgress,type Note,type Position} from './reader-store.ts'
import {cleanQuote,quoteKey,type Quote} from './quote-store.ts'
import {LIMITS,SHELF_KEY,isKey,parseShelf} from './shelf-store.ts'

export type Store=Pick<Storage,'length'|'key'|'getItem'|'setItem'|'removeItem'>
export type Doc={key:string,name?:string,position?:Position,marks:number[],notes:Record<string,Note>,quotes:Quote[]}
export type Backup={format:'kita-yedek',version:1,created:number,documents:Doc[]}
export type Counts={documents:number,positions:number,marks:number,notes:number,quotes:number,names:number}
export type Summary=Counts&{
  /** Hedefte farklı karşılığı olduğu için mevcut hali korunanlar. */
  kept:{positions:number,notes:number,quotes:number},
  /** Mevcut kaydı okunamadığı için dokunulmayan belge sayısı. */
  unreadable:number,
  /** Belge başına alıntı veya raf sınırına takılıp eklenmeyenler. */
  over:{quotes:number,names:number}
}
export type Plan={changes:{key:string,before:string|null,after:string}[],summary:Summary}

/** Yerel depo birkaç milyon karakterle sınırlıdır; UTF-8 karşılığı bunun altında kalır. */
export const MAX_BYTES=20*1024*1024
export const MAX_DOCUMENTS=50_000,MAX_PAGE=999_999
const MAX_QUOTES=1000,NAME_LIMIT=255

/** İletisi doğrudan kullanıcıya gösterilir. */
export class BackupError extends Error {}

const isPage=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=MAX_PAGE
const isObject=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const json=(raw:string):unknown=>{try{return JSON.parse(raw)}catch{return undefined}}
const ascending=(a:number,b:number)=>a-b
const emptyCounts=():Counts=>({documents:0,positions:0,marks:0,notes:0,quotes:0,names:0})

export function countBackup(backup:Backup):Counts{
  const counts=emptyCounts()
  for(const doc of backup.documents){
    counts.documents++
    if(doc.position)counts.positions++
    if(doc.name)counts.names++
    counts.marks+=doc.marks.length
    counts.notes+=Object.keys(doc.notes).length
    counts.quotes+=doc.quotes.length
  }
  return counts
}

// ---- Dışa aktarma ----

const baseName=(name:string)=>name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,NAME_LIMIT)

/** `names` yalnızca kullanıcı seçerse `true`. `skipped`: okunamadığı için alınamayan kayıt sayısı. */
export function collectBackup(store:Store,options:{names:boolean,now:number}):{backup:Backup,skipped:number}{
  const hashes=new Set<string>()
  for(let i=0;i<store.length;i++){
    const match=/^(?:reader|quotes)-v1-([0-9a-f]{64})$/.exec(store.key(i)??'')
    if(match)hashes.add(match[1])
  }
  const names=new Map<string,string>()
  if(options.names)for(const book of parseShelf(store.getItem(SHELF_KEY)).books)names.set(book.key,baseName(book.name))
  const documents:Doc[]=[]
  let skipped=0
  for(const hash of [...hashes].sort()){
    const doc:Doc={key:'reader-v1-'+hash,marks:[],notes:{},quotes:[]}
    const raw=store.getItem(doc.key)
    if(raw!==null){
      const record=json(raw)
      if(!isObject(record))skipped++
      else{
        const saved=parseProgress(raw)
        if(isPage(record.index))doc.position={index:saved.index,scroll:saved.scroll}
        doc.marks=saved.marks.filter(isPage)
        for(const [page,note] of Object.entries(saved.notes))if(isPage(Number(page)))doc.notes[page]=note
      }
    }
    const rawQuotes=store.getItem(quoteKey(doc.key))
    if(rawQuotes!==null){
      const list=json(rawQuotes)
      if(!Array.isArray(list))skipped++
      else{
        const seen=new Set<string>()
        for(const value of list){
          const quote=cleanQuote(value)
          if(!quote||!isPage(quote.page)||seen.has(quote.id)||doc.quotes.length>=MAX_QUOTES){skipped++;continue}
          seen.add(quote.id)
          doc.quotes.push(quote)
        }
      }
    }
    if(!doc.position&&!doc.marks.length&&!doc.quotes.length)continue
    const name=names.get(doc.key)
    if(name)doc.name=name
    documents.push(doc)
  }
  return {backup:{format:'kita-yedek',version:1,created:options.now,documents},skipped}
}

/** İçe alınamayacak kadar büyük bir yedek hiç üretilmez. */
export function serializeBackup(backup:Backup):string{
  const text=JSON.stringify(backup)
  if(backup.documents.length>MAX_DOCUMENTS||new TextEncoder().encode(text).length>MAX_BYTES)
    throw new BackupError('Kayıtlar yedek sınırını (20 MB) aşıyor; yedek oluşturulmadı.')
  return text
}

// ---- İçe aktarma: doğrulama ----

const bad=()=>new BackupError('Yedek dosyası bozuk veya beklenmeyen içerik taşıyor. Hiçbir şey değiştirilmedi.')
function check(ok:unknown):asserts ok{if(!ok)throw bad()}
function fields(value:unknown,allowed:string[]):Record<string,any>{
  check(isObject(value)&&Object.keys(value).every(k=>allowed.includes(k)))
  return value
}
const isText=(value:unknown,limit:number)=>typeof value==='string'&&value.length<=limit
const optionalText=(value:unknown,limit:number)=>value===undefined||isText(value,limit)

function readNote(value:unknown):Note{
  const note=fields(value,['note','tag','track','context'])
  check(optionalText(note.note,NOTE_LIMIT)&&optionalText(note.tag,TAG_LIMIT))
  if(note.track!==undefined){
    const track=fields(note.track,['title','artist'])
    check(isText(track.title,200)&&isText(track.artist,200))
  }
  if(note.context!==undefined){
    const context=fields(note.context,['book','chapter','mood'])
    check(isText(context.book,200)&&isText(context.chapter,200)&&isText(context.mood,100))
  }
  const clean=cleanNote(note)
  check(clean)
  return clean
}

function readQuote(value:unknown):Quote{
  const raw=fields(value,['id','page','start','end','text','color','note','created'])
  check(optionalText(raw.note,NOTE_LIMIT))
  const quote=cleanQuote(raw)
  check(quote&&isPage(quote.page))
  return quote
}

function readDoc(value:unknown):Doc{
  const raw=fields(value,['key','name','position','marks','notes','quotes'])
  check(isKey(raw.key)&&Array.isArray(raw.marks)&&raw.marks.every(isPage)&&isObject(raw.notes))
  check(Array.isArray(raw.quotes)&&raw.quotes.length<=MAX_QUOTES)
  const doc:Doc={key:raw.key,marks:[],notes:{},quotes:raw.quotes.map(readQuote)}
  check(new Set(doc.quotes.map(q=>q.id)).size===doc.quotes.length)
  if(raw.name!==undefined){
    check(isText(raw.name,NAME_LIMIT)&&raw.name&&baseName(raw.name)===raw.name)
    doc.name=raw.name
  }
  if(raw.position!==undefined){
    const {index,scroll}=fields(raw.position,['index','scroll'])
    check(isPage(index)&&typeof scroll==='number'&&scroll>=0&&scroll<=1)
    doc.position={index,scroll}
  }
  const marks=new Set<number>(raw.marks)
  for(const [page,note] of Object.entries(raw.notes)){
    check(/^(0|[1-9]\d{0,5})$/.test(page))
    doc.notes[page]=readNote(note)
    marks.add(Number(page))
  }
  doc.marks=[...marks].sort(ascending)
  return doc
}

/** Tek bir geçersiz alan bütün dosyayı reddettirir; kısmi içe aktarma yoktur. */
export function parseBackup(bytes:Uint8Array):Backup{
  if(!bytes.length)throw new BackupError('Seçilen dosya boş.')
  if(bytes.length>MAX_BYTES)throw new BackupError('Dosya 20 MB yedek sınırını aşıyor.')
  let value:unknown
  try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}
  catch{throw new BackupError('Dosya okunabilir bir yedek değil.')}
  if(!isObject(value)||value.format!=='kita-yedek')throw new BackupError('Bu dosya bir Kıta yedeği değil.')
  if(value.version!==1)throw new BackupError('Bu yedek sürümü desteklenmiyor. Kıta’yı güncelleyip yeniden dene.')
  const raw=fields(value,['format','version','created','documents'])
  check(Number.isSafeInteger(raw.created)&&raw.created>=0)
  check(Array.isArray(raw.documents)&&raw.documents.length<=MAX_DOCUMENTS)
  const documents:Doc[]=raw.documents.map(readDoc)
  check(new Set(documents.map(d=>d.key)).size===documents.length)
  return {format:'kita-yedek',version:1,created:raw.created,documents}
}

// ---- İçe aktarma: birleştirme ----

/** Hiçbir şey yazmaz. Mevcut değerler silinmez ve değiştirilmez; yalnızca eksikler eklenir. */
export function planImport(store:Store,backup:Backup):Plan{
  const summary:Summary={...emptyCounts(),kept:{positions:0,notes:0,quotes:0},unreadable:0,over:{quotes:0,names:0}}
  const changes:Plan['changes']=[]

  const shelfRaw=store.getItem(SHELF_KEY)
  const shelf:any=shelfRaw===null?{books:[],lists:[]}:json(shelfRaw)
  const shelfReadable=isObject(shelf)&&Array.isArray(shelf.books)
  const shelved=new Set<unknown>(shelfReadable?shelf.books.map((b:any)=>b?.key):[])
  let named=false

  for(const doc of backup.documents){
    let changed=false,unreadable=false

    if(doc.position||doc.marks.length){
      const before=store.getItem(doc.key)
      const record:any=before===null?{}:json(before)
      if(!isObject(record)||record.marks!==undefined&&!Array.isArray(record.marks)||
        record.notes!==undefined&&!isObject(record.notes))unreadable=true
      else{
        const next:Record<string,any>={...record}
        let dirty=false
        if(doc.position){
          if(!isPage(record.index)){
            next.index=doc.position.index;next.scroll=doc.position.scroll
            summary.positions++;dirty=true
          }else{
            const saved=parseProgress(before)
            if(saved.index!==doc.position.index||Math.abs(saved.scroll-doc.position.scroll)>.001)summary.kept.positions++
          }
        }
        const marks:any[]=[...record.marks??[]],present=new Set(marks)
        const added=doc.marks.filter(page=>!present.has(page))
        const notes:Record<string,unknown>={...record.notes}
        for(const [page,note] of Object.entries(doc.notes)){
          if(!Object.hasOwn(notes,page)){notes[page]=note;summary.notes++;dirty=true}
          else if(JSON.stringify(cleanNote(notes[page]))!==JSON.stringify(note))summary.kept.notes++
        }
        if(added.length){summary.marks+=added.length;dirty=true}
        if(dirty){
          next.marks=[...marks,...added].sort(ascending)
          if(Object.keys(notes).length)next.notes=notes
          changes.push({key:doc.key,before,after:JSON.stringify(next)})
          changed=true
        }
      }
    }

    if(doc.quotes.length){
      const key=quoteKey(doc.key),before=store.getItem(key)
      const list=before===null?[]:json(before)
      if(!Array.isArray(list))unreadable=true
      else{
        const current=list.map(cleanQuote).filter((q):q is Quote=>!!q)
        const span=(q:Quote)=>JSON.stringify([q.page,q.start,q.end,q.text])
        const look=(q:Quote)=>JSON.stringify([span(q),q.color,q.note??''])
        const byId=new Map(current.map(q=>[q.id,q])),bySpan=new Map<string,Set<string>>()
        for(const q of current)bySpan.set(span(q),(bySpan.get(span(q))??new Set()).add(look(q)))
        const added:Quote[]=[]
        for(const quote of doc.quotes){
          const same=byId.get(quote.id)
          const looks=same?new Set([look(same)]):bySpan.get(span(quote))
          if(looks){if(!looks.has(look(quote)))summary.kept.quotes++}
          else if(current.length+added.length>=MAX_QUOTES)summary.over.quotes++
          else added.push(quote)
        }
        if(added.length){
          summary.quotes+=added.length
          changes.push({key,before,after:JSON.stringify([...list,...added])})
          changed=true
        }
      }
    }

    if(doc.name&&!shelved.has(doc.key)){
      if(!shelfReadable||shelf.books.length>=LIMITS.books)summary.over.names++
      else{
        // Ad yalnızca belgeyi tanımak içindir; dosya cihazda olmadığından boyut ve tür boştur.
        shelf.books.push({key:doc.key,name:doc.name,size:0,type:'',count:0,opened:0})
        shelved.add(doc.key)
        summary.names++;named=changed=true
      }
    }
    if(unreadable)summary.unreadable++
    if(changed)summary.documents++
  }
  if(named)changes.push({key:SHELF_KEY,before:shelfRaw,after:JSON.stringify(shelf)})
  return {changes,summary}
}

/** Ya bütün değişiklikler yazılır ya hiçbiri. */
export function applyImport(store:Store,plan:Plan):void{
  if(plan.changes.some(c=>store.getItem(c.key)!==c.before))
    throw new BackupError('Kayıtlar bu sırada değişti. Yedeği yeniden seç.')
  const done:Plan['changes']=[]
  try{
    for(const change of plan.changes){
      store.setItem(change.key,change.after)
      done.push(change)
    }
  }catch{
    // Önce yeni anahtarlar silinip yer açılır, sonra eski (daha kısa) değerler geri konur.
    for(const change of done)if(change.before===null)store.removeItem(change.key)
    let restored=true
    for(const change of done){
      if(change.before===null)continue
      try{store.setItem(change.key,change.before)}
      catch{restored=false}
    }
    throw new BackupError(restored?
      'Cihazda yeterli depolama alanı yok. Hiçbir şey değiştirilmedi.':
      'Depolama hatası: içe aktarma yarıda kaldı. Aynı yedeği yeniden içe aktarmayı dene.')
  }
}
