// Not merkezinin verisi: bütün belgelerin notlu ayraçları, alıntıları ve vurguları. Yalnızca okur;
// kayıtlar kendi yerinde kalır. Belge adı raftan gelir, rafta olmayan belgenin adı tutulmaz.
import {parseProgress,type Note} from './reader-store.ts'
import {readQuotes,type Quote} from './quote-store.ts'
import {fold,matcher} from './reader-text.ts'
import type {Shelf} from './shelf-store.ts'

export type Kind='note'|'quote'|'highlight'
export type Entry={key:string,page:number,kind:Kind,note?:Note,quote?:Quote}
export type Doc={key:string,label:string,entries:Entry[]}
/** Okuyucuda göz atılacak kayıt. `quote` yoksa sayfanın ayraç notudur. */
export type Target={key:string,page:number,quote?:string}
export type Filter={term?:string,doc?:string,kind?:Kind|''}

export const KINDS:Record<Kind,string>={note:'Ayraç notu',quote:'Alıntı',highlight:'Vurgu'}
export const quoteEntry=(key:string,quote:Quote):Entry=>
  ({key,page:quote.page,kind:quote.color==='none'?'quote':'highlight',quote})

/** Raftaki ad; yoksa içerik özetinden ayırt edilebilir isimsiz belge. */
const unnamed=(key:string)=>'İsimsiz belge · '+key.slice(10,16)

function storedKeys(){
  const keys=new Set<string>()
  try{
    for(let i=0;i<localStorage.length;i++){
      const found=/^(?:reader|quotes)-v1-([0-9a-f]{64})$/.exec(localStorage.key(i)??'')
      if(found)keys.add('reader-v1-'+found[1])
    }
  }catch{}
  return [...keys]
}

/** Kaydı olan belgeler: önce raftakiler (son açılan üstte), sonra isimsizler. */
export function collect(shelf:Shelf):Doc[]{
  const books=new Map(shelf.books.map(b=>[b.key,b]))
  const docs:(Doc&{opened:number})[]=[]
  for(const key of storedKeys()){
    let raw:string|null=null
    try{raw=localStorage.getItem(key)}catch{}
    const entries:Entry[]=Object.entries(parseProgress(raw).notes)
      .map(([page,note])=>({key,page:Number(page),kind:'note',note}))
    for(const quote of readQuotes(key))entries.push(quoteEntry(key,quote))
    if(!entries.length)continue
    // Aynı sayfada ayraç notu önce, alıntılar metindeki sırayla.
    entries.sort((a,b)=>a.page-b.page||(a.quote?.start??-1)-(b.quote?.start??-1))
    const book=books.get(key)
    docs.push({key,label:book?.name??unnamed(key),entries,opened:book?book.opened:-1})
  }
  docs.sort((a,b)=>b.opened-a.opened||a.key.localeCompare(b.key))
  const uses=new Map<string,number>()
  for(const doc of docs)uses.set(doc.label,(uses.get(doc.label)??0)+1)
  // Aynı adlı farklı belgeler süzgeçte karışmasın.
  return docs.map(({key,label,entries})=>({key,label:uses.get(label)!>1?label+' · '+key.slice(10,16):label,entries}))
}

const words=(doc:Doc,{note,quote}:Entry)=>[doc.label,quote?.text,quote?.note,note?.note,note?.tag,note?.track?.title,note?.track?.artist,
  note?.context?.book,note?.context?.chapter,note?.context?.mood].filter(Boolean).join('\u0000')

/** Türkçe büyük/küçük harf kurallarıyla arama; belge ve türe göre süzme. */
export function select(docs:Doc[],{term='',doc='',kind=''}:Filter):Doc[]{
  const pattern=matcher(term)
  return docs.filter(d=>!doc||d.key===doc)
    .map(d=>({...d,entries:d.entries.filter(e=>(!kind||e.kind===kind)&&(!pattern||fold(words(d,e).normalize('NFC')).search(pattern)>=0))}))
    .filter(d=>d.entries.length)
}
