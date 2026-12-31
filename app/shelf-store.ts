// Kitaplık kaydı: yalnızca açılan belgelerin adı ve raf bilgisi. Okuyucunun `reader-v1-…`
// kayıtlarını (konum, ayraç, not) okur, asla yazmaz.
import {parseProgress} from './reader-store.ts'

export type Book={key:string,name:string,size:number,type:string,count:number,opened:number,favorite?:true,offline?:true}
export type List={id:string,name:string,keys:string[]}
export type Shelf={books:Book[],lists:List[]}
export type Copy={key:string,name:string,type:string,size:number,hash:string,blob:Blob}
export type Meta=Pick<Book,'key'|'name'|'size'|'type'|'count'>

export const SHELF_KEY='shelf-v1'
/** `books` yalnızca sabitlenmemiş geçmişi sınırlar. `file` okuyucunun dosya sınırıdır. */
export const LIMITS={books:200,lists:50,name:60,file:80*1024*1024}

export const isKey=(value:unknown):value is string=>typeof value==='string'&&/^reader-v1-[0-9a-f]{64}$/.test(value)
const text=(value:unknown,limit:number)=>typeof value==='string'?value.slice(0,limit):''
const number=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>0?value:0
const listName=(value:unknown)=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,LIMITS.name).trim():''
const array=(value:unknown):any[]=>Array.isArray(value)?value:[]

export function parseShelf(raw:string|null):Shelf{
  const shelf:Shelf={books:[],lists:[]}
  let saved:any
  try{saved=JSON.parse(raw||'{}')}catch{return shelf}
  const known=new Set<string>()
  for(const value of array(saved?.books)){
    const name=text(value?.name,255)
    if(!isKey(value?.key)||!name||known.has(value.key))continue
    known.add(value.key)
    const book:Book={key:value.key,name,size:number(value.size),type:text(value.type,100),
      count:Math.floor(number(value.count)),opened:number(value.opened)}
    if(value.favorite===true)book.favorite=true
    if(value.offline===true)book.offline=true
    shelf.books.push(book)
  }
  for(const value of array(saved?.lists)){
    const id=text(value?.id,64),name=listName(value?.name)
    if(!id||!name||shelf.lists.length>=LIMITS.lists||shelf.lists.some(l=>l.id===id))continue
    shelf.lists.push({id,name,keys:[...new Set<string>(array(value.keys).filter(k=>known.has(k)))]})
  }
  return shelf
}

/** Açılan belgeyi en başa alır. Favori, liste ve çevrimdışı işareti korunur. */
export function remember(shelf:Shelf,meta:Meta,now:number){
  if(!isKey(meta.key)||!meta.name)return
  const old=shelf.books.find(b=>b.key===meta.key)
  const book:Book={...old,key:meta.key,name:meta.name.slice(0,255),size:meta.size,type:meta.type,count:meta.count,opened:now}
  shelf.books=[book,...shelf.books.filter(b=>b.key!==meta.key)]
  let history=0
  shelf.books=shelf.books.filter(b=>b.favorite||b.offline||shelf.lists.some(l=>l.keys.includes(b.key))||++history<=LIMITS.books)
}

export function removeBook(shelf:Shelf,key:string){
  shelf.books=shelf.books.filter(b=>b.key!==key)
  for(const list of shelf.lists)list.keys=list.keys.filter(k=>k!==key)
}

export function clearShelf(shelf:Shelf,lists:boolean){
  shelf.books=[]
  if(lists)shelf.lists=[]
  else for(const list of shelf.lists)list.keys=[]
}

/** Aynı adlı liste varsa onu döndürür; ad boşsa veya sınır dolduysa `undefined`. */
export function createList(shelf:Shelf,value:string,id:string):List|undefined{
  const name=listName(value)
  if(!name)return
  const fold=(s:string)=>s.toLocaleLowerCase('tr')
  const old=shelf.lists.find(l=>fold(l.name)===fold(name))
  if(old||shelf.lists.length>=LIMITS.lists)return old
  const list={id,name,keys:[]}
  shelf.lists.push(list)
  return list
}

export function deleteList(shelf:Shelf,id:string){
  shelf.lists=shelf.lists.filter(l=>l.id!==id)
}

export function setMember(shelf:Shelf,id:string,key:string,on:boolean){
  const list=shelf.lists.find(l=>l.id===id)
  if(!list||on&&!shelf.books.some(b=>b.key===key))return
  list.keys=list.keys.filter(k=>k!==key)
  if(on)list.keys.push(key)
}

/** Raftaki konum özeti. Yalnızca sayılar: not metni, etiket ve parça adı gösterilmez. */
export function position(raw:string|null,count:number){
  let placed=false
  try{placed=typeof JSON.parse(raw||'{}')?.index==='number'}catch{}
  const saved=parseProgress(raw),parts:string[]=[]
  if(!placed||count>0&&saved.index>=count)parts.push('Konum kaydı yok')
  else {
    parts.push(count===1?'Tek sayfa':'Sayfa '+(saved.index+1)+(count?' / '+count:''))
    const percent=Math.round(saved.scroll*100)
    if(percent)parts.push('sayfanın %'+percent+'’'+suffix(percent))
  }
  if(saved.marks.length)parts.push(saved.marks.length+' ayraç')
  const notes=Object.keys(saved.notes).length
  if(notes)parts.push(notes+' not')
  return parts.join(' · ')
}
/** Yüzde sayısının iyelik eki: %40’ı, %1’i, %3’ü, %6’sı. */
function suffix(n:number){
  if(n===100)return 'ü'
  const one=['','i','si','ü','ü','i','sı','si','i','u'],ten=['','u','si','u','ı','si','ı','i','i','ı']
  return n%10?one[n%10]:ten[n/10]
}

const hex=async(data:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('')

/** Okuyucudaki `fingerprint` ile aynı: boyut ve baştan, sondan 64 KiB. */
export async function contentKey(file:Blob){
  const sample=new Blob([String(file.size),file.slice(0,65536),file.slice(-65536)])
  return 'reader-v1-'+await hex(await sample.arrayBuffer())
}

export async function makeCopy(file:File,key:string):Promise<Copy>{
  if(file.size>LIMITS.file)throw Error('Dosya 80 MB sınırını aşıyor.')
  if(await contentKey(file)!==key)throw Error('Dosya bu kayıtla eşleşmiyor.')
  return {key,name:file.name,type:file.type,size:file.size,hash:await hex(await file.arrayBuffer()),blob:file.slice(0,file.size,file.type)}
}

/** Kayıt eksik, bozuk veya başka içeriğe aitse `undefined`. */
export async function restoreCopy(value:unknown,key:string):Promise<File|undefined>{
  const copy=value as Partial<Copy>|null|undefined
  if(!copy||copy.key!==key||typeof copy.name!=='string'||!copy.name||!(copy.blob instanceof Blob))return
  if(copy.blob.size!==copy.size||copy.blob.size>LIMITS.file)return
  try{
    if(await hex(await copy.blob.arrayBuffer())!==copy.hash)return
    const file=new File([copy.blob],copy.name,{type:copy.type??''})
    if(await contentKey(file)===key)return file
  }catch{}
}
