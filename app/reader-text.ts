// Türkçe arama eşlemesi. Sayfa içi ve belge araması aynı kuralları kullanır.

/** Büyük/küçük harfi Türkçe kurallarıyla indirger. Uzunluk korunur, konumlar özgün metinde de geçerlidir. */
export const fold=(s:string)=>s.replace(/İ/g,'i').replace(/I/g,'ı').toLowerCase()

/** İndirgenmiş metinde aranacak desen. Sözcükler arasındaki satır sonu ve fazla boşluk eşleşmeyi bozmaz. */
export function matcher(term:string){
  const words=fold(term.normalize('NFC')).split(/\s+/).filter(Boolean)
  return words.length?new RegExp(words.map(w=>w.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')).join('\\s+'),'gu'):undefined
}

export type Found={count:number,before:string,hit:string,after:string}

/** Tek sayfanın metnindeki eşleşme sayısı ve ilk eşleşmenin kısa bağlamı. */
export function findIn(text:string,pattern:RegExp):Found|undefined{
  const clean=text.normalize('NFC').replace(/\s+/g,' ').trim()
  const matches=[...fold(clean).matchAll(pattern)]
  if(!matches.length)return
  const start=matches[0].index,end=start+matches[0][0].length
  return {count:matches.length,
    before:(start>40?'…':'')+clean.slice(Math.max(0,start-40),start),
    hit:clean.slice(start,end),
    after:clean.slice(end,end+70)+(clean.length>end+70?'…':'')}
}
