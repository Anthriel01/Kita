import {planFor, type Preferences} from './sequence.ts'
import {selectTrack,type Library,type Place} from './core.ts'

type Settings={id:string,redirect:string,fingerprint:string,configured:boolean,installed:boolean}
type Plugin={
  info():Promise<Settings>,setup():Promise<Settings>,forget():Promise<Settings>
  open(data:object):Promise<{manual?:boolean}|undefined>
  status():Promise<any>,pause():Promise<any>,play(data:object):Promise<any>
}
type Host=Window & {Capacitor?:{Plugins?:{Reading?:Plugin},isNativePlatform?:()=>boolean}}
const cap=(window as Host).Capacitor
export const mobile=!!cap?.isNativePlatform?.()
export const native=cap?.Plugins?.Reading
let data:Library
export function preferences(book:number){
  const prefs:Preferences={}
  for(const s of data.scenes){
    if(s.book!==book)continue
    const stored=localStorage.getItem('track-'+book+'-'+s.start)
    if(stored)prefs[s.start]=stored
  }
  return prefs
}
export async function request(path:string,body?:object):Promise<any>{
  if(mobile){
    if(path==='library'){
      data=await (await fetch('/library.json')).json()
      const book=data.books.find(b=>b.id===Number(localStorage.getItem('book')))??data.books[0]
      const n=Number(localStorage.getItem('page-'+book.id))
      return {...data,place:{book:book.id,page:n>=book.start&&n<=book.end?n:book.start}}
    }
    if(!native)throw Error('Android bağlantısı yüklenemedi.')
    if(path==='status')return native.status()
    if(path==='pause')return native.pause()
    if(path==='play'||path==='place'){
      const input=body as Place & {seconds:number,choice?:number,prefs:Preferences}
      return native.play({book:input.book,page:input.page,seconds:input.seconds,
        uri:selectTrack(data,input,input.choice).uri,cues:planFor(data,input.book,input.prefs)})
    }
    throw Error('Bu işlem bilgisayarda kullanılabilir.')
  }
  const response=await fetch('/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'İşlem tamamlanamadı.')
  if(path==='library')data=result
  return result
}