// Kelime defterinin yerel kaydı: yalnızca bu cihazdaki `words-v1`. Ağ, sözlük ve başka depo yok.
// Yalnızca kullanıcının seçtiği veya yazdığı sözcük tutulur; çevresindeki metin ve belge adı tutulmaz.
import {fold} from './reader-text.ts'
import {isKey} from './shelf-store.ts'

/** `page` sıfır tabanlı. */
export type Source={key:string,page:number}
export type Word={id:string,word:string,meaning?:string,learned?:true,source?:Source,created:number}
export type Added={status:'saved'|'duplicate',word:Word}|{status:'invalid'|'long'|'full'|'failed'|'unreadable'}

export const WORDS_KEY='words-v1'
export const LIMITS={words:1000,word:80,meaning:500}

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Seçimle birlikte gelen tırnak, ayraç ve cümle noktalaması sözcüğe dahil değildir.
const edges=/^[\s"'“”‘’„«»‹›()[\]{}<>.,;:!?…\-–—*_]+|[\s"'“”‘’„«»‹›()[\]{}<>.,;:!?…\-–—*_]+$/g

const tidy=(value:string)=>value.normalize('NFC').replace(/[\u00AD\u200B\uFEFF]/g,'').replace(/\s+/g,' ').replace(edges,'')
/** Kaydedilecek biçim. Harf veya rakam yoksa ya da sınırı aşıyorsa `undefined`; uzun metin kırpılmaz. */
export function cleanTerm(value:unknown):string|undefined{
  if(typeof value!=='string')return
  const term=tidy(value)
  return term.length<=LIMITS.word&&/[\p{L}\p{N}]/u.test(term)?term:undefined
}
/** Yinelenen kayıt ölçütü: Türkçe büyük/küçük harf (İ→i, I→ı) ve kesme işareti farkı sayılmaz. */
export const termId=(term:string)=>fold(tidy(term)).replace(/[’‘]/g,"'")

const cleanMeaning=(value:unknown)=>typeof value==='string'?
  value.trim().slice(0,LIMITS.meaning).replace(/[\uD800-\uDBFF]$/,'').trimEnd():''
function cleanSource(value:unknown):Source|undefined{
  const {key,page}=(value??{}) as Record<string,unknown>
  if(isKey(key)&&typeof page==='number'&&Number.isSafeInteger(page)&&page>=0)return {key,page}
}
function cleanWord(value:unknown):Word|undefined{
  if(!value||typeof value!=='object')return
  const {id,word,meaning,learned,source,created}=value as Record<string,unknown>
  const term=cleanTerm(word)
  if(typeof id!=='string'||!uuid.test(id)||!term||typeof created!=='number'||!Number.isFinite(created)||created<0)return
  const result:Word={id,word:term,created}
  const meant=cleanMeaning(meaning),from=cleanSource(source)
  if(meant)result.meaning=meant
  if(learned===true)result.learned=true
  if(from)result.source=from
  return result
}

/** Bozuk ve yinelenen girdiler atlanır. Kayıt bütünüyle okunamıyorsa `undefined`: üstüne yazılmaz. */
export function parseWords(raw:string|null):Word[]|undefined{
  if(raw===null)return []
  let saved:unknown
  try{saved=JSON.parse(raw)}catch{return}
  if(!Array.isArray(saved))return
  const ids=new Set<string>(),terms=new Set<string>(),result:Word[]=[]
  for(const value of saved){
    const word=cleanWord(value)
    if(!word||ids.has(word.id)||terms.has(termId(word.word)))continue
    ids.add(word.id);terms.add(termId(word.word))
    if(result.push(word)===LIMITS.words)break
  }
  return result
}
function load(){
  try{return parseWords(localStorage.getItem(WORDS_KEY))}catch{return}
}
export const readWords=():Word[]=>load()??[]
export const wordsReadable=()=>load()!==undefined

function save(words:Word[]){
  try{
    if(words.length)localStorage.setItem(WORDS_KEY,JSON.stringify(words))
    else localStorage.removeItem(WORDS_KEY)
    return true
  }catch{return false}
}

/** Aynı sözcük varsa hiçbir şey değişmez ve eski kayıt döner. */
export function addWord(input:{word:string,meaning?:string,source?:Source}):Added{
  const term=cleanTerm(input.word)
  if(!term)return {status:tidy(input.word).length>LIMITS.word?'long':'invalid'}
  const words=load()
  if(!words)return {status:'unreadable'}
  const id=termId(term),old=words.find(w=>termId(w.word)===id)
  if(old)return {status:'duplicate',word:old}
  if(words.length>=LIMITS.words)return {status:'full'}
  const word=cleanWord({...input,word:term,id:crypto.randomUUID(),created:Date.now()})!
  return save([...words,word])?{status:'saved',word}:{status:'failed'}
}
/** Boş anlam alanı kaldırır. Kayıt yoksa veya yazılamazsa `false`. */
export function updateWord(id:string,patch:{meaning?:string,learned?:boolean}):boolean{
  const words=load()
  const word=words?.find(w=>w.id===id)
  if(!word)return false
  if(patch.meaning!==undefined){
    const meaning=cleanMeaning(patch.meaning)
    if(meaning)word.meaning=meaning
    else delete word.meaning
  }
  if(patch.learned===true)word.learned=true
  if(patch.learned===false)delete word.learned
  return save(words!)
}
export function removeWord(id:string):boolean{
  const words=load()
  return !!words&&save(words.filter(w=>w.id!==id))
}

export type State='all'|'review'|'learned'
/** Sözcükte ve anlamda Türkçe arama; en son eklenen üstte. */
export function filterWords(words:Word[],{term='',state='all'}:{term?:string,state?:State}):Word[]{
  const wanted=fold(term.normalize('NFC')).replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim()
  return words.filter(w=>(state==='all'||(state==='learned')===!!w.learned)
    &&(!wanted||fold(w.word+'\n'+(w.meaning??'')).replace(/[’‘]/g,"'").includes(wanted)))
    .reverse().sort((a,b)=>b.created-a.created)
}
