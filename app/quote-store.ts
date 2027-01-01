// Alıntı ve vurguların yerel kaydı. Yalnızca bu cihazdaki localStorage; ağ ve başka depo yok.
/** `page` sıfır tabanlı. `start`/`end` sayfanın düz metninde UTF-16 konumu, `end` hariç. */
export type Quote={id:string,page:number,start:number,end:number,text:string,color:'yellow'|'green'|'blue'|'pink'|'none',note?:string,created:number}

const TEXT_LIMIT=2000,NOTE_LIMIT=500,COUNT_LIMIT=1000
const colors:readonly unknown[]=['yellow','green','blue','pink','none'] satisfies Quote['color'][]
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const whole=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0

/** Geçersiz kayıt `undefined`. Metin kırpılmaz: konumlarla uzunluğu tutmayan kayıt kabul edilmez. */
export function cleanQuote(value:unknown):Quote|undefined{
  if(!value||typeof value!=='object')return
  const {id,page,start,end,text,color,note,created}=value as Record<string,unknown>
  if(typeof id!=='string'||!uuid.test(id)||!whole(page)||!whole(start)||!whole(end))return
  if(typeof text!=='string'||!text||text.length>TEXT_LIMIT||end-start!==text.length)return
  if(!colors.includes(color)||typeof created!=='number'||!Number.isFinite(created)||created<0)return
  const result:Quote={id,page,start,end,text,color:color as Quote['color'],created}
  // Sınırda bölünen simge çiftinin yarısı atılır.
  const kept=typeof note==='string'?note.trim().slice(0,NOTE_LIMIT).replace(/[\uD800-\uDBFF]$/,''):''
  if(kept)result.note=kept
  return result
}

/** `key` okuyucunun `reader-v1-<64 küçük hex>` anahtarıdır. */
export function quoteKey(key:string):string{
  if(!/^reader-v1-[0-9a-f]{64}$/.test(key))throw Error('Geçersiz belge anahtarı.')
  return 'quotes-v1-'+key.slice(10)
}

/** Okunamayan kayıt boş listedir; bozuk ve yinelenen girdiler atlanır. */
export function readQuotes(key:string):Quote[]{
  try{
    const saved:unknown=JSON.parse(localStorage.getItem(quoteKey(key))||'[]')
    if(!Array.isArray(saved))return []
    const seen=new Set<string>(),result:Quote[]=[]
    for(const value of saved){
      const quote=cleanQuote(value)
      if(!quote||seen.has(quote.id))continue
      seen.add(quote.id)
      if(result.push(quote)===COUNT_LIMIT)break
    }
    return result
  }catch{return []}
}

/** Ya hepsi yazılır ya hiçbiri: geçersiz girdi veya dolu depo hata verir, eski kayıt kalır. */
export function writeQuotes(key:string,quotes:Quote[]):void{
  const name=quoteKey(key)
  if(!quotes.length){localStorage.removeItem(name);return}
  if(quotes.length>COUNT_LIMIT)throw Error('Bir belgede en çok '+COUNT_LIMIT+' alıntı tutulabilir.')
  const seen=new Set<string>()
  const clean=quotes.map(value=>{
    const quote=cleanQuote(value)
    if(!quote||seen.has(quote.id))throw Error('Geçersiz alıntı kaydı.')
    seen.add(quote.id)
    return quote
  })
  localStorage.setItem(name,JSON.stringify(clean))
}
