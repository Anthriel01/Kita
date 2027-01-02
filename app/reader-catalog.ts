// Rafta arama, liste/ızgara görünümü, seri sırası ve belge bilgisi/kapak adımı. Kapak yalnızca
// kullanıcının seçtiği görselden veya «İlk sayfayı kapak yap» ile üretilir. Metin yalnızca textContent ile yazılır.
import {
  COVER,TEXT_LIMIT,catalogStore,checkCover,cleanMeta,coverSize,metaLine,parseSequence,searchBooks,seriesOrder,
  type Catalog,type Saved,type View
} from './catalog-store.ts'
import {contentKey,type Book} from './shelf-store.ts'
import {readDocument,extension,type DocumentSource} from './formats.ts'
import {icon,drawIcons,fileIcon} from './reader-icons.ts'

/** İlk sayfasında görsel bulunabilen türler. */
const PAGED=['pdf','cbz','epub','jpg','jpeg','png','webp']

function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}
/** `name` rafın yeniden çiziminde odağı geri bulmak içindir. */
function focusable<T extends HTMLElement>(made:T,name:string){
  made.dataset.focus=name
  return made
}

// Küçük resim adresleri; raf her çizildiğinde IndexedDB yeniden okunmaz ve simge yanıp sönmez.
const urls=new Map<string,Promise<string|undefined>>()
function coverUrl(key:string){
  let url=urls.get(key)
  if(!url){
    url=catalogStore.cover(key).then(blob=>blob&&URL.createObjectURL(blob)).catch(()=>undefined)
    urls.set(key,url)
    void url.then(value=>{if(!value&&urls.get(key)===url)urls.delete(key)})
  }
  return url
}
function forget(key:string){
  const url=urls.get(key)
  urls.delete(key)
  void url?.then(value=>{if(value)URL.revokeObjectURL(value)})
}
/** Görsel yüklenince simgenin yerini alır; yüklenemezse simge kalır. */
function addCover(art:HTMLElement,url:string,alt=''){
  const img=node('img',{alt,className:'catalog-cover'})
  img.onload=()=>{if(img.parentNode===art)art.classList.add('is-loaded')}
  img.onerror=()=>img.remove()
  img.src=url
  art.append(img)
}
/** `wanted` düşerse geç gelen kayıtlı kapak eklenmez. */
function showCover(art:HTMLElement,key:string,wanted:()=>boolean=()=>true){
  void coverUrl(key).then(url=>{if(url&&wanted())addCover(art,url)})
}

// Arama yalnızca kitaplık açıkken, bellekte tutulur.
let query=''
const watched=new WeakSet<Element>()
function forgetQueryOnClose(){
  const shelf=document.getElementById('docShelf')
  if(!shelf||watched.has(shelf))return
  watched.add(shelf)
  shelf.addEventListener('close',()=>{if(!(shelf as HTMLDialogElement).open)query=''})
}

/** `render` satırlarının `li.shelf-item` sırası `books` sırasıdır. */
function decorate(drawn:Node,books:Book[],catalog:Catalog){
  if(!(drawn instanceof Element))return drawn
  drawn.querySelectorAll<HTMLElement>('li.shelf-item').forEach((item,i)=>{
    const book=books[i],go=item.querySelector<HTMLElement>('.shelf-go')
    if(!book||!go)return
    const meta=catalog.get(book.key),art=node('span',{className:'catalog-art',ariaHidden:'true'})
    const symbol=go.firstElementChild
    if(symbol?.matches('i[data-lucide],svg'))art.append(symbol)
    go.prepend(art)
    const line=metaLine(meta)
    if(line)go.querySelector('bdi')?.after(node('small',{className:'catalog-meta',dir:'auto'},line))
    if(meta?.cover){item.classList.add('catalog-covered');showCover(art,book.key)}
  })
  return drawn
}

/** Son okunanlar, favoriler ve liste görünümü. Boş rafa hiçbir denetim eklenmez. */
export function catalogView(books:Book[],render:(books:Book[])=>Node):HTMLElement{
  const root=node('div',{className:'catalog'})
  if(!books.length){root.append(render(books));return root}
  forgetQueryOnClose()
  const catalog=catalogStore.read()
  let view:View=catalogStore.view()
  const search=focusable(node('input',{type:'search',className:'catalog-search',value:query,placeholder:'Ad, yazar, seri',
    ariaLabel:'Rafta ara: ad, yazar veya seri',autocomplete:'off',maxLength:TEXT_LIMIT}),'catalog-search')
  const order=focusable(node('button',{type:'button',className:'catalog-order',title:'Seri sırasına diz'},
    icon('arrow-down-a-z'),'Seri'),'catalog-order')
  const layout=focusable(node('button',{type:'button',className:'catalog-layout',ariaLabel:'Izgara görünümü',title:'Izgara görünümü'}),
    'catalog-layout')
  const results=node('div',{className:'catalog-results'})
  const toggles=()=>{
    root.dataset.layout=view.layout
    order.ariaPressed=String(view.order==='series')
    layout.ariaPressed=String(view.layout==='grid')
    layout.replaceChildren(icon(view.layout==='grid'?'list':'layout-grid'))
  }
  const paint=()=>{
    const found=searchBooks(books,catalog,query)
    const shown=view.order==='series'?seriesOrder(found,catalog):found
    results.replaceChildren(shown.length?decorate(render(shown),shown,catalog):
      node('p',{className:'shelf-empty catalog-none',role:'status'},'Eşleşen belge yok.'))
  }
  const change=(next:Partial<View>)=>{
    view={...view,...next}
    catalogStore.setView(view)
    toggles()
    paint()
    drawIcons()
  }
  search.oninput=()=>{query=search.value;paint();drawIcons()}
  search.onkeydown=e=>{
    // Dolu aramada Escape kitaplığı kapatmaz, aramayı temizler.
    if(e.key!=='Escape'||!search.value)return
    e.preventDefault();e.stopPropagation()
    search.value=query=''
    paint();drawIcons()
  }
  order.onclick=()=>change({order:view.order==='series'?'shelf':'series'})
  layout.onclick=()=>change({layout:view.layout==='grid'?'list':'grid'})
  root.append(node('div',{className:'catalog-bar'},search,order,layout),results)
  toggles()
  paint()
  return root
}

/** Görseli küçültüp yeniden kodlar. Tuval yalnızca boyutlandırma içindir; saydam alan beyaza düşer. */
async function shrink(source:CanvasImageSource,width:number,height:number):Promise<Blob>{
  if(!(width>0&&height>0&&width*height<=COVER.pixels))throw Error('Görsel bozuk veya 40 megapiksel sınırını aşıyor.')
  const size=coverSize(width,height),canvas=node('canvas',size)
  const context=canvas.getContext('2d')
  if(!context)throw Error('Kapak hazırlanamadı.')
  context.fillStyle='#fff'
  context.fillRect(0,0,size.width,size.height)
  context.imageSmoothingQuality='high'
  context.drawImage(source,0,0,size.width,size.height)
  const blob=await new Promise<Blob|null>(done=>canvas.toBlob(done,'image/jpeg',0.85))
  canvas.width=canvas.height=0
  if(!blob)throw Error('Kapak hazırlanamadı.')
  return blob
}

async function fromImage(file:File){
  const head=new Uint8Array(await file.slice(0,1024*1024).arrayBuffer())
  const type=checkCover(head,file.size)
  let bitmap:ImageBitmap
  try{bitmap=await createImageBitmap(file.slice(0,file.size,type))}
  catch{throw Error('Görsel açılamadı; dosya bozuk olabilir.')}
  try{return await shrink(bitmap,bitmap.width,bitmap.height)}
  finally{bitmap.close()}
}

async function fromPage(source:DocumentSource){
  const page=await source.render(0,COVER.width,false)
  const picture=page instanceof HTMLCanvasElement||page instanceof HTMLImageElement?page:
    page.querySelector<HTMLCanvasElement|HTMLImageElement>('canvas,img')
  if(!picture)throw Error('İlk sayfada kapak olabilecek bir görsel yok.')
  if(picture instanceof HTMLCanvasElement)return shrink(picture,picture.width,picture.height)
  await picture.decode()
  return shrink(picture,picture.naturalWidth,picture.naturalHeight)
}

const FAILED:Record<Exclude<Saved,'ok'>,string>={
  gone:'Bu belge artık rafta değil; kaydedilmedi.',
  full:'Cihazda yeterli alan yok; kaydedilmedi.',
  failed:'Kaydedilemedi. Yeniden dene.',
}

/** Belge bilgisi ve kapak adımı. Değişiklikler yalnızca «Kaydet» ile yazılır.
    `file`: bu oturumda açılmış belge. Dönen işlev görünümden çıkarken çağrılır. */
export function mountCatalog(root:HTMLElement,book:Book,file:File|undefined,saved:()=>void):()=>void{
  const meta=catalogStore.read().get(book.key)
  let alive=true,ticket=0,busy=false,saving=false
  /** `undefined`: kapak değişmedi, `null`: kaldırılacak. */
  let cover:Blob|null|undefined
  let preview='',drawn=0,opened:DocumentSource|undefined
  const dropSource=()=>{const source=opened;opened=undefined;source?.dispose()}
  const dropPreview=()=>{if(preview)URL.revokeObjectURL(preview);preview=''}

  const field=(name:'author'|'series'|'sequence',label:string,value:string,props:Record<string,unknown>={})=>{
    const input=focusable(node('input',{className:'catalog-'+name,value,autocomplete:'off',maxLength:TEXT_LIMIT,...props}),'catalog-'+name)
    return {input,row:node('label',{},label,input)}
  }
  const author=field('author','Yazar',meta?.author??'')
  const series=field('series','Seri',meta?.series??'')
  const sequence=field('sequence','Serideki sırası',meta?.sequence===undefined?'':String(meta.sequence).replace('.',','),
    {inputMode:'decimal',maxLength:7})

  const art=node('div',{className:'catalog-preview'})
  const control=(className:string,label:string,symbol:string,action:()=>void)=>
    focusable(node('button',{type:'button',className,onclick:action},icon(symbol),label),className)
  const chooser=node('input',{type:'file',className:'catalog-file',accept:'image/jpeg,image/png,image/webp',hidden:true})
  const pick=control('catalog-pick','Görsel seç','image',()=>chooser.click())
  const usable=file&&PAGED.includes(extension(file))?file:undefined
  const first=control('catalog-first','İlk sayfayı kapak yap','file-image',()=>{if(usable)void prepare(()=>firstPage(usable))})
  first.hidden=!usable
  const remove=control('catalog-remove','Kapağı kaldır','trash',()=>{
    ticket++;busy=false;dropSource()
    cover=meta?.cover?null:undefined
    draw(false)
    status(meta?.cover?'Kapak kaydedince kaldırılacak.':'')
    pick.focus()
  })
  const submit=focusable(node('button',{className:'catalog-save'},'Kaydet'),'catalog-save')
  const message=node('p',{className:'catalog-status',role:'status'})
  const status=(value:string)=>{message.textContent=value}
  const controls=()=>{
    for(const made of [pick,first,submit])made.disabled=busy||saving
    remove.disabled=saving
  }

  /** `stored`: önizleme kayıtlı kapağı gösterir. */
  function draw(stored:boolean){
    dropPreview()
    const run=++drawn
    art.classList.remove('is-loaded')
    art.replaceChildren(icon(fileIcon(extension({name:book.name} as File))))
    if(cover){
      preview=URL.createObjectURL(cover)
      addCover(art,preview,'Seçilen kapak')
    }else if(stored)showCover(art,book.key,()=>run===drawn)
    remove.hidden=!cover&&!(stored&&meta?.cover)
    controls()
    drawIcons()
  }

  async function firstPage(source:File){
    if(await contentKey(source)!==book.key)throw Error('Dosya bu kayıtla eşleşmiyor.')
    const reader=await readDocument(source)
    // Görünümden çıkıldıysa hiç çizilmez; sonuç zaten yok sayılır.
    if(!alive){reader.dispose();throw Error('')}
    opened=reader
    try{return await fromPage(reader)}
    finally{if(opened===reader)dropSource()}
  }

  async function prepare(make:()=>Promise<Blob>){
    const run=++ticket
    dropSource()
    busy=true;controls()
    status('Kapak hazırlanıyor…')
    try{
      const blob=await make()
      if(!alive||run!==ticket)return
      cover=blob;busy=false
      draw(false)
      status('Kapak hazır. Kaydedince rafta görünür.')
    }catch(e){
      if(!alive||run!==ticket)return
      busy=false;controls()
      status(e instanceof Error&&/[çğıöşü]/i.test(e.message)?e.message:'Kapak hazırlanamadı.')
    }
  }
  chooser.onchange=()=>{
    const chosen=chooser.files?.[0]
    chooser.value=''
    if(chosen)void prepare(()=>fromImage(chosen))
  }

  const form=node('form',{className:'catalog-edit',noValidate:true},
    node('p',{className:'shelf-title'},node('bdi',{},book.name)),
    node('div',{className:'catalog-coverbox'},art,node('div',{className:'catalog-actions'},pick,first,remove,chooser)),
    node('p',{className:'catalog-hint'},'Kapağın küçültülmüş bir kopyası yalnızca bu cihazda saklanır.'+
      (!usable&&PAGED.includes(extension({name:book.name} as File))?' İlk sayfayı kullanmak için önce belgeyi aç.':'')),
    author.row,series.row,sequence.row,message,submit)
  form.onsubmit=async e=>{
    e.preventDefault()
    if(busy||saving)return
    const number=parseSequence(sequence.input.value)
    const invalid=number===null?'Sıra için 0 ile 9999 arasında bir sayı yaz.':
      number!==undefined&&!cleanMeta({series:series.input.value}).series?'Sıra numarası için seri adını da yaz.':''
    if(invalid){status(invalid);(number===null?sequence:series).input.focus();return}
    saving=true;controls()
    status('Kaydediliyor…')
    let result:Saved
    try{
      result=await catalogStore.save(book.key,
        {author:author.input.value,series:series.input.value,sequence:number??undefined},cover)
    }catch{result='failed'}
    if(cover!==undefined)forget(book.key)
    if(!alive)return
    saving=false;controls()
    if(result!=='ok'){status(FAILED[result]);return}
    status('')
    saved()
  }
  root.replaceChildren(form)
  draw(true)
  return ()=>{
    alive=false;ticket++
    dropSource()
    dropPreview()
  }
}

/** Rafta kalmayan belgelerin bilgisini ve kapağını siler. Başarılı raf değişikliklerinden sonra çağrılır. */
export function pruneCatalog(keys:string[]):void{
  const keep=new Set(keys)
  for(const key of urls.keys())if(!keep.has(key))forget(key)
  void catalogStore.prune(keys)
}
