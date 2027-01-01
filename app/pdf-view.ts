// Grafik PDF sayfası için yerel görünüm düzeni: kenar kırpma ve taranmış çift sayfayı ikiye bölme.
// Yalnızca ekrandaki çizimi düzenler; dosya, sayfa numarası ve metin görünümü değişmez.
import {icon,drawIcons} from './reader-icons.ts'

export type Side='left'|'top'|'right'|'bottom'
/** Kenar değerleri sayfanın yüzdesidir. */
export type PdfView={split:boolean}&Record<Side,number>
export type Rect={x:number,y:number,width:number,height:number}

/** Her kenardan en çok bu kadar kırpılır; sayfanın en az yarısı görünür kalır. */
export const CROP_MAX=25
/** Dokunuşun yönü bu kadar pikselden sonra belli olur. */
const SLOP=8
/** Menü kayarken gelen dokunuş ayar değil, kaydırmayı durdurmadır (ms). */
const COASTING=100
const sides:[Side,string,string][]=[['left','Sol','Sol kenardan kırp'],['right','Sağ','Sağ kenardan kırp'],
  ['top','Üst','Üst kenardan kırp'],['bottom','Alt','Alt kenardan kırp']]

export const defaultView=():PdfView=>({split:false,left:0,top:0,right:0,bottom:0})
const cropped=(view:PdfView)=>sides.some(([side])=>view[side]>0)
export const isDefaultView=(view:PdfView)=>!view.split&&!cropped(view)

/** Ayar, okuyucunun belge özetiyle tutulur. Özet yoksa kalıcı kayıt yapılmaz. */
export function viewKey(key:string){
  const found=/^reader-v1-([0-9a-f]{64})$/.exec(key)
  return found?'pdfview-v1-'+found[1]:undefined
}
export function parseView(raw:string|null):PdfView{
  const view=defaultView()
  let saved:any
  try{saved=JSON.parse(raw||'{}')}catch{return view}
  view.split=saved?.split===true
  for(const [side] of sides){
    const value=saved?.[side]
    if(typeof value==='number'&&Number.isFinite(value))view[side]=Math.max(0,Math.min(CROP_MAX,Math.round(value)))
  }
  return view
}
/** Varsayılan düzen saklanmaz: `undefined` kaydın silineceği anlamına gelir. */
export const packView=(view:PdfView)=>isDefaultView(view)?undefined:JSON.stringify(view)

/** Tek parça kırpma: görünen alanın boyutu ve aynı tuvalin o alana yerleşimi (yüzde). */
export function viewWindow(width:number,height:number,view:PdfView){
  const across=100-view.left-view.right,down=100-view.top-view.bottom
  return {width:width*across/100,height:height*down/100,canvasWidth:10000/across,shiftX:-view.left,shiftY:-view.top}
}
/** Tuvalden alınacak piksel dikdörtgenleri, okuma sırasıyla. Yalnızca yatay sayfa ikiye bölünür;
    kapak ve tek sayfalar bütün kalır. */
export function sliceRects(width:number,height:number,view:PdfView):Rect[]{
  const edge=(size:number,percent:number)=>Math.round(size*percent/100)
  const x=edge(width,view.left),y=edge(height,view.top)
  const wide=Math.max(1,width-edge(width,view.right)-x),tall=Math.max(1,height-edge(height,view.bottom)-y)
  if(!view.split||width<=height||wide<2)return [{x,y,width:wide,height:tall}]
  const half=Math.round(wide/2)
  return [{x,y,width:half,height:tall},{x:x+half,y,width:wide-half,height:tall}]
}
/** Kırpılmamış sayfadaki yüzde konumunu, onu gösteren parçaya ve parçadaki yüksekliğe çevirir.
    Yatay konum bilinmiyorsa (`NaN`) ilk parça seçilir. */
export function mapMarker(x:number,y:number,view:PdfView,parts:number){
  const across=(x-view.left)/(100-view.left-view.right)
  const down=(y-view.top)/(100-view.top-view.bottom)*100
  return {part:parts>1&&across>=.5?1:0,top:Math.max(0,Math.min(99.9,down||0))}
}
/** Kırpılan veya bölünen sayfa büyüdüğünde bulanıklaşmaması için çizim genişliği çarpanı.
    PDF çizimindeki tuval sınırları yine geçerlidir. */
export const resolutionFor=(view:PdfView)=>(view.split?2:1)*100/(100-view.left-view.right)

const element=<K extends keyof HTMLElementTagNameMap>(tag:K,className='',text='')=>{
  const node=document.createElement(tag)
  if(className)node.className=className
  if(text)node.textContent=text
  return node
}
const release=(canvas:HTMLCanvasElement)=>{canvas.width=canvas.height=0}

/** Kırpılmış veya bölünmüş görünüm. Varsayılan düzende, ya da kopya çıkarılamazsa `node` aynen döner. */
function arrange(node:HTMLElement,view:PdfView):HTMLElement{
  if(isDefaultView(view))return node
  const source=node.localName==='canvas'?node as HTMLCanvasElement:node.querySelector('canvas')
  if(!source?.width||!source.height)return node
  const rects=sliceRects(source.width,source.height,view),split=rects.length>1
  if(!split&&!cropped(view))return node
  const markers=Array.from(node.querySelectorAll<HTMLElement>('[data-kita-heading]'))
  const page=element('div','pdf-view-page')
  let parts:HTMLElement[]
  if(split){
    // Bir tuval iki yerde gösterilemez: görünen iki yarı kopyalanır, asıl tuvalin belleği bırakılır.
    const copies:HTMLCanvasElement[]=[]
    try{
      for(const [i,rect] of rects.entries()){
        const copy=element('canvas')
        copy.width=rect.width;copy.height=rect.height
        copies.push(copy)
        const context=copy.getContext('2d')
        if(!context)throw Error('canvas')
        context.drawImage(source,rect.x,rect.y,rect.width,rect.height,0,0,rect.width,rect.height)
        copy.setAttribute('role','img')
        copy.setAttribute('aria-label',(source.getAttribute('aria-label')||'PDF sayfası')+' · '+(i?'sağ':'sol')+' yarı')
      }
    }catch{
      copies.forEach(release)
      return node
    }
    release(source)
    parts=copies.map((copy,i)=>{
      const part=element('div','pdf-view-part')
      part.dataset.half=i?'right':'left'
      part.append(copy)
      return part
    })
  }else{
    const box=viewWindow(source.width,source.height,view)
    const part=element('div','pdf-view-part pdf-view-crop')
    part.style.aspectRatio=box.width+' / '+box.height
    source.style.width=box.canvasWidth+'%'
    source.style.transform='translate('+box.shiftX+'%,'+box.shiftY+'%)'
    part.append(source)
    parts=[part]
  }
  for(const marker of markers){
    const at=mapMarker(Number(marker.dataset.kitaX??NaN),parseFloat(marker.style.top)||0,view,parts.length)
    marker.style.top=at.top+'%'
    parts[at.part].append(marker) // Taşınır, çoğaltılmaz.
  }
  page.append(...parts)
  return page
}

/** `#docMenu` içine “Sayfa düzeni” bölümünü ekler. Bir kez çağrılır.
    `changed` yalnızca kullanıcı ayarı değiştirdiğinde çağrılır. */
export function createPdfView(api:{changed:()=>void}){
  let view=defaultView(),store:string|undefined
  const panel=element('details'),summary=element('summary'),body=element('div','pdf-view-body')
  panel.id='pdfView';panel.hidden=true
  summary.append(icon('crop'),'Sayfa düzeni')

  const splitLabel=element('label','pdf-view-split'),split=element('input')
  split.type='checkbox';split.id='pdfViewSplit'
  split.setAttribute('aria-describedby','pdfViewHint')
  splitLabel.append('İki sayfalık taramayı ayır',split)
  const hint=element('small','','Yatay sayfalar alt alta iki yarı olur: önce sol, sonra sağ.')
  hint.id='pdfViewHint'

  const margins=element('fieldset'),legend=element('legend','','Kenar kırpma')
  margins.append(legend)
  const menu=document.getElementById('docMenu')!
  let scrolled=0
  menu.addEventListener('scroll',()=>{scrolled=Date.now()},{passive:true})
  const ranges=sides.map(([side,short,long])=>{
    const row=element('div','pdf-view-row'),label=element('label','',short),range=element('input'),value=element('span')
    range.type='range';range.id='pdfView'+side[0].toUpperCase()+side.slice(1)
    range.min='0';range.max=String(CROP_MAX);range.step='1'
    range.setAttribute('aria-label',long)
    label.htmlFor=range.id
    value.setAttribute('aria-hidden','true')
    const read=()=>{
      value.textContent='%'+range.value
      range.setAttribute('aria-valuetext','yüzde '+range.value)
    }
    // Tarayıcı, dikey kaydırmada bile dokunulan noktayı hemen değer yapar ve parmak kalkınca
    // `change` yollar. Dokunuşun ne olduğu anlaşılana kadar değer kaydedilmez.
    // `axis`: 'y' kaydırmadır, değer geri alınır; belirsiz kalan dokunuş, dokunup bırakmadır.
    let touch:{x:number,y:number,axis?:'x'|'y'}|undefined
    const keep=()=>commit({...view,[side]:Number(range.value)})
    const revert=()=>{range.value=String(view[side]);read()}
    const follow=({clientX,clientY}:Touch)=>{
      if(!touch||touch.axis)return
      const across=Math.abs(clientX-touch.x),down=Math.abs(clientY-touch.y)
      if(Math.max(across,down)>SLOP)touch.axis=down>=across?'y':'x'
    }
    const listen=<K extends keyof HTMLElementEventMap>(type:K,handle:(event:HTMLElementEventMap[K])=>void)=>
      range.addEventListener(type,handle,{passive:true})
    listen('touchstart',e=>{
      const {clientX:x,clientY:y}=e.changedTouches[0]
      touch={x,y,axis:e.targetTouches.length>1||Date.now()-scrolled<COASTING?'y':undefined}
    })
    listen('touchmove',e=>{
      follow(e.changedTouches[0])
      if(touch?.axis==='y')revert()
    })
    listen('pointercancel',()=>{ // Tarayıcı hareketi kaydırma olarak devraldı.
      if(!touch)return
      touch.axis='y'
      revert()
    })
    listen('touchend',e=>{
      if(!touch||e.targetTouches.length)return
      follow(e.changedTouches[0])
      const scrolling=touch.axis==='y'
      touch=undefined
      // Ardından gelen `change` aynı değeri görür ve bir şey yapmaz.
      if(scrolling)revert();else keep()
    })
    listen('touchcancel',()=>{touch=undefined;revert()})
    // Sürüklerken yalnızca sayı güncellenir; sayfa bırakınca yeniden çizilir.
    range.oninput=()=>{if(touch?.axis==='y')revert();else read()}
    // Fare, klavye ve erişilebilirlik hizmetleri dokunma olayı olmadan buraya gelir.
    range.onchange=()=>{if(!touch)keep()}
    row.append(label,range,value)
    margins.append(row)
    return {side,range,read}
  })
  const reset=element('button','','Düzeni sıfırla'),status=element('p')
  reset.type='button';reset.id='pdfViewReset'
  status.id='pdfViewStatus';status.setAttribute('role','status')
  body.append(splitLabel,hint,margins,reset,status)
  panel.append(summary,body)
  menu.insertBefore(panel,menu.querySelector('#docForget')) // Kayıt silme en sonda kalır.
  drawIcons()

  const say=(message='')=>{status.textContent=message}
  function sync(){
    split.checked=view.split
    for(const {side,range,read} of ranges){range.value=String(view[side]);read()}
  }
  function save(){
    if(!store)return
    try{
      const raw=packView(view)
      if(raw)localStorage.setItem(store,raw)
      else localStorage.removeItem(store)
      say()
    }catch{say('Bu ayar cihazda kaydedilemedi; yalnızca bu açılışta geçerli.')}
  }
  function commit(next:PdfView){
    const clean=parseView(JSON.stringify(next))
    if(JSON.stringify(clean)===JSON.stringify(view))return
    view=clean
    sync();save()
    api.changed()
  }
  split.onchange=()=>commit({...view,split:split.checked})
  reset.onclick=()=>commit(defaultView())
  sync()

  return {
    /** Belgenin `reader-v1-…` anahtarı. Çizimden önce çağrılır. */
    open(key:string){
      store=viewKey(key);view=defaultView()
      panel.open=false;say()
      try{if(store)view=parseView(localStorage.getItem(store))}
      catch{say('Kayıtlı sayfa düzeni okunamadı.')}
      sync()
    },
    /** Yalnızca grafik PDF görünümünde `true`. */
    visible(on:boolean){
      panel.hidden=!on
      if(!on)panel.open=false
    },
    /** Yeni çizilmiş grafik PDF sayfası, belgeye eklenmeden önce. Her çizim için bir kez. */
    apply:(node:HTMLElement)=>arrange(node,view),
    /** `doc.render` genişliğinin çarpanı; varsayılan düzende 1. */
    resolution:()=>resolutionFor(view),
    /** Düzen imzası: değiştiyse kayıtlı piksel kaydırması geçersizdir. */
    signature:()=>packView(view)??'',
    /** Bu belgenin düzenini siler. Yeniden çizim istemez. */
    forget(){
      view=defaultView()
      sync();say();save()
    },
    close(){
      store=undefined;view=defaultView()
      panel.hidden=true;panel.open=false
      sync();say()
    }
  }
}
