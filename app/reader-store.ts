// Belgeye özel yerel kayıt. `marks` 1.1.0 ile aynı biçimdedir, notlar yanında ayrı tutulur.
export type SavedTrack={title:string,artist:string}
export type SceneContext={book:string,chapter:string,mood:string}
export type Note={note?:string,tag?:string,track?:SavedTrack,context?:SceneContext}
export type Position={index:number,scroll:number}
export type Progress=Position&{marks:number[],notes:Record<string,Note>}

export const NOTE_LIMIT=500,TAG_LIMIT=40
const text=(value:unknown,limit:number)=>typeof value==='string'&&value.trim()?value.trim().slice(0,limit):undefined
const page=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=0

/** Not, etiket veya parça yoksa kayıt tutulmaz. Sahne bağlamı tek başına not sayılmaz. */
export function cleanNote(value:any):Note|undefined{
  const note=text(value?.note,NOTE_LIMIT),tag=text(value?.tag,TAG_LIMIT)
  const title=text(value?.track?.title,200),artist=text(value?.track?.artist,200)
  if(!note&&!tag&&!title)return
  const result:Note={}
  if(note)result.note=note
  if(tag)result.tag=tag
  if(title)result.track={title,artist:artist??''}
  const book=text(value?.context?.book,200)
  if(book)result.context={book,chapter:text(value.context.chapter,200)??'',mood:text(value.context.mood,100)??''}
  return result
}

export function parseProgress(raw:string|null):Progress{
  const result:Progress={index:0,scroll:0,marks:[],notes:{}}
  let saved:any
  try{saved=JSON.parse(raw||'{}')}catch{return result}
  if(page(saved?.index))result.index=saved.index
  if(saved?.scroll>0&&saved.scroll<=1)result.scroll=saved.scroll
  const marks=new Set<number>(Array.isArray(saved?.marks)?saved.marks.filter(page):[])
  for(const [key,value] of Object.entries(saved?.notes??{})){
    const n=Number(key),note=cleanNote(value)
    if(!page(n)||!note)continue
    result.notes[n]=note
    marks.add(n) // Notu olan sayfanın ayracı kaybolmaz.
  }
  result.marks=[...marks].sort((a,b)=>a-b)
  return result
}

/** Kaydedilecek metin. Konum unutulmuş ve ayraç da yoksa `undefined`: kayıt silinir. */
export function packProgress(position:Position|undefined,marks:number[],notes:Record<string,Note>){
  if(!position&&!marks.length)return
  return JSON.stringify({...position&&{index:position.index,scroll:position.scroll},marks,...Object.keys(notes).length&&{notes}})
}
