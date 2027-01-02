// Düz .fb2 (FictionBook 2). Yalnızca metin: ayrıştırılan XML'den hiçbir öğe veya öznitelik aynen
// kopyalanmaz; görsel, bağlantı ve dipnot gövdesi çıktıya girmez. Dipnot yalnızca istenince düz metin okunur.
import {markFootnote,noteText} from './footnote-data.ts'
import type {DocumentSource,OutlineEntry} from './formats.ts'
import {textUpTo} from './reader-boundary.ts'
import {cleanTitle,lazyOutline,OUTLINE_LIMIT} from './reader-outline.ts'

const MAX_BYTES=20*1024*1024,MAX_NODES=200000,MAX_DEPTH=64
/** Dolu sayfada yeni bölüm alt sayfaya geçer; hiçbir sayfa blok sınırı dışında bölünmez. */
const SECTION_CHARS=1500,PAGE_CHARS=20000,PAGE_BLOCKS=500

class Fb2Error extends Error {}
function fail(message:string):never{throw new Fb2Error(message)}
const broken=()=>fail('FB2 dosyası bozuk veya eksik.')

function decode(bytes:Uint8Array){
  if(bytes[0]===0x50&&bytes[1]===0x4b)fail('Sıkıştırılmış FB2 desteklenmiyor. Önce .fb2 dosyasını arşivden çıkar.')
  const [a,b,c]=bytes
  let label=a===0xef&&b===0xbb&&c===0xbf?'utf-8':
    a===0xff&&b===0xfe||a===0x3c&&b===0?'utf-16le':
    a===0xfe&&b===0xff||a===0&&b===0x3c?'utf-16be':''
  if(!label){
    const head=String.fromCharCode(...bytes.subarray(0,256))
    label=/^\s*<\?xml\s[^>]*?\sencoding\s*=\s*["']([^"']*)["']/.exec(head)?.[1].toLowerCase()||'utf-8'
    if(!/^(utf-?8|us-ascii|(windows-|cp)125\d|iso-8859-\d{1,2}|koi8-[ru]|ibm866|cp866)$/.test(label))
      fail('FB2 dosyasının metin kodlaması desteklenmiyor.')
  }
  try{return new TextDecoder(label,{fatal:true}).decode(bytes)}
  catch{return fail('FB2 dosyasının metin kodlaması çözülemedi.')}
}

/** Ayrıştırıcıya vermeden önce DTD/varlık bildirimlerini ve aşırı ağaçları tek geçişte reddeder. */
function inspect(xml:string){
  let at=0,depth=0,nodes=0
  const skip=(end:string,from:number)=>{
    const found=xml.indexOf(end,from)
    return found<0?broken():found+end.length
  }
  while((at=xml.indexOf('<',at))>=0){
    if(xml[at+1]==='/'){depth--;at=skip('>',at+2);continue}
    if(++nodes>MAX_NODES)fail('FB2 dosyasında çok fazla öğe var.')
    if(xml.startsWith('<!--',at))at=skip('-->',at+4)
    else if(xml.startsWith('<![CDATA[',at))at=skip(']]>',at+9)
    else if(xml[at+1]==='!')fail('DTD veya varlık bildirimi içeren FB2 güvenlik nedeniyle açılmıyor.')
    else if(xml[at+1]==='?')at=skip('?>',at+2)
    else{
      let quote='',end=at+1
      for(;end<xml.length;end++){
        const ch=xml[end]
        if(ch==='<')broken()
        if(quote){if(ch===quote)quote=''}
        else if(ch==='"'||ch==="'")quote=ch
        else if(ch==='>')break
      }
      if(end===xml.length)broken()
      if(xml[end-1]!=='/'&&++depth>MAX_DEPTH)fail('FB2 öğeleri çok fazla iç içe.')
      at=end+1
    }
  }
}

const kids=(node:Element,name?:string)=>Array.from(node.children).filter(c=>!name||c.localName===name)

// ---------------------------------------------------------------- DOM

const INLINE:Record<string,string>={strong:'strong',emphasis:'em',strikethrough:'s',sub:'sub',sup:'sup',code:'code'}
/** Metni okunmayacak öğeler. Diğer tanınmayan öğelerin yalnızca metni alınır. */
const DROP=new Set(['image','binary','script','style-sheet','stylesheet'])

function add(parent:Node,tag:string){
  const node=document.createElement(tag)
  parent.appendChild(node)
  return node
}
function inline(source:Element,parent:Node){
  for(const node of source.childNodes){
    if(node.nodeType===3||node.nodeType===4){
      parent.appendChild(document.createTextNode((node.nodeValue??'').normalize('NFC')))
      continue
    }
    if(node.nodeType!==1)continue
    const el=node as Element,name=el.localName
    if(DROP.has(name))continue
    const note=name==='a'&&el.getAttribute('type')==='note'
    const tag=note?'sup':Object.hasOwn(INLINE,name)?INLINE[name]:undefined
    const out=tag?add(parent,tag):parent
    // Yalnızca belge içi `#kimlik`; hedefi `draw` bağlar ve bu geçici özniteliği siler.
    const href=note&&Array.from(el.attributes).find(a=>a.localName==='href')?.value
    if(href&&href.startsWith('#'))(out as HTMLElement).dataset.fbNote=href.slice(1)
    inline(el,out)
  }
}
/** Birden çok satır tek öğede `br` ile ayrılır: başlık paragrafları ve şiir dizeleri. */
function lines(sources:Element[],parent:Node){
  sources.forEach((source,i)=>{
    if(i)add(parent,'br')
    inline(source,parent)
  })
}
function table(source:Element,parent:Node){
  const body=add(add(parent,'table'),'tbody')
  for(const row of kids(source,'tr')){
    const tr=add(body,'tr')
    for(const cell of kids(row)){
      if(cell.localName!=='td'&&cell.localName!=='th')continue
      const out=add(tr,cell.localName) as HTMLTableCellElement
      const span=(name:string)=>Math.min(100,Math.max(1,Math.trunc(Number(cell.getAttribute(name)))||1))
      if(span('colspan')>1)out.colSpan=span('colspan')
      if(span('rowspan')>1)out.rowSpan=span('rowspan')
      inline(cell,out)
    }
  }
}
function block(source:Element,parent:Node){
  const name=source.localName
  const children=(tag:string)=>{
    const out=add(parent,tag)
    for(const child of kids(source))block(child,out)
  }
  if(DROP.has(name))return
  if(name==='empty-line')add(parent,'br')
  else if(name==='epigraph'||name==='cite')children('blockquote')
  else if(name==='poem'||name==='annotation')children('div')
  else if(name==='stanza'){
    for(const head of kids(source))if(head.localName!=='v')block(head,parent)
    lines(kids(source,'v'),add(parent,'p'))
  }
  else if(name==='title')lines(kids(source,'p'),add(add(parent,'p'),'strong'))
  else if(name==='table')table(source,parent)
  else{
    const out=add(parent,'p')
    const tag=name==='subtitle'?'strong':name==='text-author'?'cite':name==='date'?'small':undefined
    inline(source,tag?add(out,tag):out)
  }
}

/** Dipnot hedefleri yalnızca adlı gövdelerdedir; ana metindeki okunmamış bölüm açılamaz. */
function targets(bodies:Element[]){
  const found=new Map<string,Element>()
  for(const body of bodies)for(const el of body.getElementsByTagName('*')){
    const id=el.getAttribute('id')
    if(id&&!found.has(id))found.set(id,el)
  }
  return found
}
/** Yalnızca numara veya yıldızdan oluşan not başlığı panelde yinelenmez. */
const numberTitle=(el:Element)=>el.localName==='title'&&/^[\s\d.*()\[\]{}†‡]*$/.test(el.textContent??'')

// ---------------------------------------------------------------- Bölümler ve sayfalar

type Block={el:Element,chars:number,start:boolean,heading?:{rank:number,anchor?:string}}
type Heading={block:Block,title:string,level:number}

function collect(bodies:Element[]){
  const blocks:Block[]=[],headings:Heading[]=[]
  let start=true
  const push=(el:Element,heading?:Block['heading'])=>{
    const item={el,chars:el.textContent!.length,start,heading}
    blocks.push(item)
    start=false
    return item
  }
  /** `depth`: başlık etiketi için bölüm derinliği. `level`: yalnızca başlıklı üst bölümler. */
  function walk(node:Element,depth:number,level:number){
    start=true
    let inner=level
    for(const child of kids(node)){
      if(child.localName==='section')walk(child,depth+1,inner)
      else if(child.localName==='title'){
        const title=cleanTitle(kids(child,'p').map(p=>p.textContent).join(' '))
        if(!title)continue
        // Gövde başlığı kitabın adıdır; içindekilere girmez.
        const listed=depth>0&&headings.length<OUTLINE_LIMIT
        const item=push(child,{rank:Math.min(6,depth+1),...listed&&{anchor:'kh-'+headings.length}})
        if(listed){headings.push({block:item,title,level});inner=level+1}
      }else if(!DROP.has(child.localName))push(child)
    }
  }
  for(const body of bodies)walk(body,0,0)
  return {blocks,headings}
}

function paginate(blocks:Block[]){
  const pages:Block[][]=[[]]
  let chars=0
  for(const item of blocks){
    const page=pages[pages.length-1]
    if(page.length&&(item.start&&chars>SECTION_CHARS||chars+item.chars>PAGE_CHARS||page.length>=PAGE_BLOCKS)){
      pages.push([])
      chars=0
    }
    pages[pages.length-1].push(item)
    chars+=item.chars
  }
  return pages
}

function parse(xml:string){
  const doc=new DOMParser().parseFromString(xml.replace(/^\s*<\?xml\s[^>]*\?>/,''),'application/xml')
  if(doc.getElementsByTagName('parsererror').length)broken()
  const root=doc.documentElement
  if(root.localName!=='FictionBook')fail('Bu dosya bir FictionBook (FB2) belgesi değil.')
  // Adsız gövdeler ana metindir; `notes` ve `comments` gibi adlı gövdeler alınmaz.
  const bodies=kids(root,'body')
  const {blocks,headings}=collect(bodies.filter(body=>!body.getAttribute('name')))
  if(!blocks.some(item=>item.el.textContent!.trim()))
    fail('Bu FB2 dosyasında okunacak ana metin yok. Dipnot ve yorum gövdeleri tek başına açılmaz.')
  return {pages:paginate(blocks),headings,notes:targets(bodies.filter(body=>body.getAttribute('name')))}
}

export async function openFb2(file:File):Promise<DocumentSource>{
  let parsed:ReturnType<typeof parse>
  try{
    if(!file.size)fail('Bu dosya boş.')
    if(file.size>MAX_BYTES)fail('FB2 dosyası 20 MB sınırını aşıyor.')
    const xml=decode(new Uint8Array(await file.arrayBuffer()))
    inspect(xml)
    parsed=parse(xml)
  }catch(error){
    throw error instanceof Fb2Error?error:Error('FB2 dosyası açılamadı.',{cause:error})
  }
  let pages=parsed.pages,notes=parsed.notes
  const count=pages.length
  const index=new Map(pages.flatMap((page,i)=>page.map(item=>[item,i] as const)))
  const entries:OutlineEntry[]=parsed.headings.map(({block:item,title,level})=>
    ({title,level:Math.min(level,7),index:index.get(item)!,anchor:item.heading!.anchor}))
  const contents=lazyOutline(async()=>entries)
  let disposed=false

  function draw(i:number){
    if(disposed)fail('Belge kapatıldı.')
    if(!Number.isInteger(i)||i<0||i>=count)fail('Geçersiz sayfa numarası.')
    const article=document.createElement('article')
    article.dataset.format='fb2'
    for(const {el,heading} of pages[i]){
      if(!heading){block(el,article);continue}
      const out=add(article,'h'+heading.rank)
      if(heading.anchor)out.dataset.kitaHeading=heading.anchor
      lines(kids(el,'p'),out)
    }
    for(const ref of article.querySelectorAll<HTMLElement>('[data-fb-note]')){
      const target=notes.get(ref.dataset.fbNote!),label=ref.textContent!.trim()
      delete ref.dataset.fbNote
      if(target&&label)markFootnote(ref,label,async()=>{
        if(disposed)fail('Belge kapatıldı.')
        return noteText(target,numberTitle)
      })
    }
    return article
  }
  return {
    count,
    async render(i){return draw(i)},
    async text(i){return textUpTo(draw(i),Infinity)},
    outline:contents.read,
    dispose(){disposed=true;pages=[];notes=new Map();contents.dispose()}
  }
}
