// Belge araması. Varsayılan kapsam okunan sayfada biter; sonrasındaki sayfaların metni istenmez.
import {findIn,matcher,type Found} from './reader-text.ts'
import type {DocumentSource} from './formats.ts'

const PAGE_LIMIT=100
type Api={
  source:()=>DocumentSource|undefined
  /** Gerçek okuma konumunun sayfa sırası. Önizlenen sayfa değil. */
  limit:()=>number
  term:()=>string
  visit:(n:number)=>void
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T

export function createSearch(api:Api){
  const panel=el('docScan'),scope=el<HTMLSelectElement>('docScope')
  const start=el<HTMLButtonElement>('docScanStart'),stop=el<HTMLButtonElement>('docScanStop')
  const status=el('docScanStatus'),results=el('docResults')
  let run=0,scanning=false,covered=-1,done=0

  const available=()=>{const doc=api.source();return !!doc?.text&&doc.count>1}
  function busy(value:boolean){scanning=value;start.hidden=value;stop.hidden=!value}
  function describe(){
    const doc=api.source()
    if(!doc||!available()){status.textContent='';return}
    const last=api.limit()+1
    status.textContent=scope.value==='all'?'Tüm '+doc.count+' sayfa taranır. Okumadığın yerlerden sonuç çıkabilir.':
      (last===1?'Yalnızca 1. sayfa':'1–'+last+'. sayfalar')+' taranır. Kaldığın sayfanın tamamı dahil.'
  }
  function clear(){
    run++;covered=-1;done=0
    busy(false)
    results.replaceChildren()
    describe()
  }
  function row(n:number,found:Found,ahead:boolean){
    const item=document.createElement('li'),button=document.createElement('button')
    const snippet=document.createElement('small'),mark=document.createElement('mark')
    mark.textContent=found.hit
    snippet.append(found.before,mark,found.after)
    button.type='button'
    button.append('Sayfa '+(n+1)+' · '+found.count+' eşleşme'+(ahead?' · okumadığın bölüm':''),snippet)
    button.onclick=()=>api.visit(n)
    item.append(button)
    return item
  }
  async function scan(){
    const doc=api.source()
    if(!doc?.text||!available())return
    clear()
    const pattern=matcher(api.term())
    if(!pattern){status.textContent='Aranacak sözcüğü yaz.';return}
    const ticket=run,read=api.limit(),end=scope.value==='all'?doc.count-1:read
    covered=end
    busy(true)
    let failed=0,readable=0,total=0,pages=0,tick=performance.now()
    for(let i=0;i<=end&&pages<PAGE_LIMIT;i++){
      // Eşzamanlı ayrıştırılan biçimlerde de arayüz ve Durdur düğmesi yanıt versin.
      if(performance.now()-tick>30){await new Promise(resolve=>setTimeout(resolve));tick=performance.now()}
      if(ticket!==run)return
      status.textContent=i+' / '+(end+1)+' sayfa tarandı'
      let text=''
      try{text=await doc.text(i)}catch{failed++}
      if(ticket!==run)return
      done=i+1
      if(text.trim())readable++
      const found=findIn(text,pattern)
      if(found){pages++;total+=found.count;results.append(row(i,found,i>read))}
    }
    busy(false)
    const summary=[pages?pages+' sayfada '+total+' eşleşme':readable?'Eşleşme yok':'Taranan sayfalarda seçilebilir metin yok']
    if(pages===PAGE_LIMIT&&done<=end)summary.push('ilk '+PAGE_LIMIT+' sonuç sayfasında durdu ('+done+' / '+(end+1)+' tarandı)')
    else if(scope.value==='all')summary.push('tüm belge tarandı')
    else summary.push((end?'1–'+(end+1)+'. sayfalar':'1. sayfa')+' tarandı'+(end<doc.count-1?', sonrası taranmadı':''))
    if(failed)summary.push(failed+' sayfa okunamadı')
    status.textContent=summary.join(' · ')
  }
  /** Okuma konumu geri alınırsa artık sınır dışında kalan sonuçlar silinir. */
  function bound(){
    if(scope.value==='read'&&covered>api.limit())clear()
    else if(covered<0)describe()
  }

  start.onclick=()=>void scan()
  stop.onclick=()=>{
    run++
    busy(false)
    status.textContent='Durduruldu · '+done+' / '+(covered+1)+' sayfa tarandı'
  }
  scope.onchange=clear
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
    scanning:()=>scanning
  }
}
