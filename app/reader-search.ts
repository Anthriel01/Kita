// Belge araması. Varsayılan kapsam okunan sayfada biter; sonrasındaki sayfaların metni istenmez.
// Uzun sayfalarda okunan sayfanın yalnızca görülmüş başı (`prefix`) taranır.
import {findIn,matcher,type Found} from './reader-text.ts'
import {textUpTo} from './reader-boundary.ts'
import type {DocumentSource} from './formats.ts'

const PAGE_LIMIT=100
type Api={
  source:()=>DocumentSource|undefined
  /** Gerçek okuma konumunun sayfa sırası. Önizlenen sayfa değil. */
  limit:()=>number
  term:()=>string
  visit:(n:number)=>void
  /** Gerçek okuma sayfasının güvenle gösterilebilecek başı; önizlenen sayfanın değil.
      `undefined`: sayfanın tamamı okunmuş sayılır. Boş metin de korumadır.
      Sık çağrılır; ölçülüp saklanmış değer dönmelidir. */
  prefix:()=>string|undefined
  /** Kapsam seçimi değişti ve eski sonuçlar silindi. */
  scopeChanged?:()=>void
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T

export function createSearch(api:Api){
  const panel=el('docScan'),scope=el<HTMLSelectElement>('docScope')
  const start=el<HTMLButtonElement>('docScanStart'),stop=el<HTMLButtonElement>('docScanStop')
  const status=el('docScanStatus'),results=el('docResults')
  // `used`: son taramada okunan sayfadan kullanılan uzunluk. Metnin kendisi saklanmaz.
  let run=0,scanning=false,covered=-1,used=-1,done=0

  /** Korumalı belgede tek sayfa da aranır; `text` sunmayan tek sayfalık biçimler çizimden okunur. */
  const available=()=>{
    const doc=api.source()
    if(!doc)return false
    return api.prefix()===undefined?!!doc.text&&doc.count>1:!!doc.text||doc.count===1
  }
  /** Okuma sınırı, son taramada kullanılanın gerisine düştü mü? */
  function stale(){
    if(scope.value!=='read'||covered<0)return false
    const limit=api.limit()
    return covered>limit||covered===limit&&used>=0&&(api.prefix()?.length??Infinity)<used
  }
  function busy(value:boolean){scanning=value;start.hidden=value;stop.hidden=!value}
  function describe(){
    const doc=api.source()
    if(!doc||!available()){status.textContent='';return}
    const last=api.limit()+1
    if(scope.value==='all')
      status.textContent=(doc.count>1?'Tüm '+doc.count+' sayfa':'Belgenin tamamı')+' taranır. Okumadığın yerlerden sonuç çıkabilir.'
    else if(api.prefix()!==undefined)
      status.textContent=doc.count===1?'Yalnızca okuduğun yere kadarı taranır.':
        last===1?'1. sayfada yalnızca okuduğun yere kadarı taranır.':
        'Önceki sayfalar ve '+last+'. sayfanın okuduğun kısmı taranır.'
    else status.textContent=(last===1?'Yalnızca 1. sayfa':'1–'+last+'. sayfalar')+' taranır. Kaldığın sayfanın tamamı dahil.'
  }
  function clear(){
    run++;covered=used=-1;done=0
    busy(false)
    results.replaceChildren()
    describe()
  }
  function row(n:number,found:Found,warning:string){
    const item=document.createElement('li'),button=document.createElement('button')
    const snippet=document.createElement('small'),mark=document.createElement('mark')
    mark.textContent=found.hit
    snippet.append(found.before,mark,found.after)
    button.type='button'
    button.append('Sayfa '+(n+1)+' · '+found.count+' eşleşme'+(warning&&' · '+warning),snippet)
    button.onclick=()=>api.visit(n)
    item.append(button)
    return item
  }
  async function scan(){
    const doc=api.source()
    if(!doc||!available())return
    clear()
    const pattern=matcher(api.term())
    if(!pattern){status.textContent='Aranacak sözcüğü yaz.';return}
    const ticket=run,read=api.limit(),end=scope.value==='all'?doc.count-1:read
    covered=end
    busy(true)
    const pageText=async(i:number)=>doc.text?doc.text(i):textUpTo(await doc.render(i,0,true),Infinity)
    let failed=0,readable=0,total=0,pages=0,tick=performance.now()
    for(let i=0;i<=end&&pages<PAGE_LIMIT;i++){
      // Eşzamanlı ayrıştırılan biçimlerde de arayüz ve Durdur düğmesi yanıt versin.
      if(performance.now()-tick>30){await new Promise(resolve=>setTimeout(resolve));tick=performance.now()}
      if(ticket!==run)return
      if(stale())return clear()
      status.textContent=i+' / '+(end+1)+' sayfa tarandı'
      // Okunan sayfanın sınırı sıra ona geldiğinde sorulur; tamamı hiç istenmez.
      const current=scope.value==='read'&&i===api.limit()
      const prefix=current?api.prefix():undefined
      let text=prefix??''
      if(prefix===undefined)try{text=await pageText(i)}catch{failed++}
      if(ticket!==run)return
      if(current)used=prefix?.length??Infinity
      // Beklerken sınır geri alındıysa bu sayfa da öncekiler de gösterilmez.
      if(stale())return clear()
      done=i+1
      if(text.trim())readable++
      const found=findIn(text,pattern)
      if(!found)continue
      pages++;total+=found.count
      const warning=i>read?'okumadığın bölüm':
        scope.value==='all'&&i===read&&api.prefix()!==undefined?'okumadığın kısım olabilir':''
      results.append(row(i,found,warning))
    }
    busy(false)
    const partial=scope.value==='read'&&api.prefix()!==undefined
    const summary=[pages?pages+' sayfada '+total+' eşleşme':readable?'Eşleşme yok':
      partial&&api.prefix()===''?'Okuduğun yerde henüz taranacak metin yok':'Taranan sayfalarda seçilebilir metin yok']
    if(pages===PAGE_LIMIT&&done<=end)summary.push('ilk '+PAGE_LIMIT+' sonuç sayfasında durdu ('+done+' / '+(end+1)+' tarandı)')
    else if(scope.value==='all')summary.push('tüm belge tarandı')
    else if(partial)summary.push((end?'1–'+(end+1)+'. sayfalarda ':'')+'okuduğun yere kadar tarandı, sonrası taranmadı')
    else summary.push((end?'1–'+(end+1)+'. sayfalar':'1. sayfa')+' tarandı'+(end<doc.count-1?', sonrası taranmadı':''))
    if(failed)summary.push(failed+' sayfa okunamadı')
    status.textContent=summary.join(' · ')
  }
  /** Okuma sınırı geri alınırsa artık dışında kalan sonuçlar silinir. */
  function bound(){
    panel.hidden=!available()
    if(stale())clear()
    else if(covered<0)describe()
  }

  start.onclick=()=>void scan()
  stop.onclick=()=>{
    run++
    busy(false)
    status.textContent='Durduruldu · '+done+' / '+(covered+1)+' sayfa tarandı'
  }
  scope.onchange=()=>{clear();api.scopeChanged?.()}
  return {
    clear,bound,
    /** Yeni belge: kapsam spoiler korumasına döner. */
    reset(){scope.value='read';clear();panel.hidden=true},
    ready(){panel.hidden=!available();describe()},
    /** Arama yeniden açılırken tüm belge seçimi bir sonraki aramaya taşınmaz. */
    reopen(){
      if(scope.value==='all'){scope.value='read';clear()}
      else bound()
    },
    hasResults:()=>results.childElementCount>0,
    /** Tüm belge bilinçli olarak seçili mi? Değilse sayfa içi vurgu da okuma sınırında kalmalı. */
    isAll:()=>scope.value==='all',
    scanning:()=>scanning
  }
}
