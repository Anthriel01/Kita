// Yerel .rtf dosyasından düz metin okur. Yalnızca görünen metin alınır: biçim, bağlantı adresi, nesne, görsel,
// yazı tipi adı, üstveri, alan komutu, gizli veya silinmiş metin ve ikili veri atlanır. Ağ erişimi yoktur.
import type {DocumentSource} from './formats.ts'

const SIZE_LIMIT=8*1024*1024
const TEXT_LIMIT=4000000
const DEPTH_LIMIT=256
const PAGE_SIZE=60000

/** İçeriği metne girmeyen hedefler. `\*` ile başlayan gruplar ayrıca atlanır. */
const SKIPPED=new Set(`colortbl stylesheet info pict nonshppict object objdata objclass objname datafield datastore
themedata colorschememapping latentstyles fldinst filetbl listtable listoverridetable revtbl rsidtbl generator xmlnstbl
header headerl headerr headerf footer footerl footerr footerf ftnsep ftnsepc ftncn aftnsep aftnsepc aftncn
xe tc rxe txe pntxta pntxtb title subject author operator keywords comment doccomm company manager category hlinkbase
annotation atnid atnauthor atnref atndate atntime atnicn atrfstart atrfend bkmkstart bkmkend template private userprops
docvar nonesttables`.split(/\s+/))
const SYMBOLS=new Map(Object.entries({
  par:'\n',sect:'\n',page:'\n',line:'\n',column:'\n',row:'\n',nestrow:'\n',tab:'\t',cell:'\t',nestcell:'\t',
  emdash:'—',endash:'–',emspace:'\u2003',enspace:'\u2002',qmspace:'\u2005',bullet:'•',
  lquote:'‘',rquote:'’',ldblquote:'“',rdblquote:'”'
}))
/** Yazı tipi karakter kümesinden kod sayfasına. Listede olmayanlar belgenin kod sayfasını kullanır. */
const CHARSETS:Record<number,number>={77:10000,128:932,129:949,134:936,136:950,161:1253,162:1254,163:1258,
  177:1255,178:1256,186:1257,204:1251,222:874,238:1250}
const ENCODINGS:Record<number,string>={866:'ibm866',874:'windows-874',932:'shift_jis',936:'gbk',949:'euc-kr',950:'big5',
  1250:'windows-1250',1251:'windows-1251',1252:'windows-1252',1253:'windows-1253',1254:'windows-1254',
  1255:'windows-1255',1256:'windows-1256',1257:'windows-1257',1258:'windows-1258',10000:'macintosh',
  20866:'koi8-r',28599:'windows-1254',65001:'utf-8'}

const notRtf=()=>Error('Bu dosya geçerli bir RTF belgesi değil.')
const broken=()=>Error('RTF dosyası eksik veya bozuk.')
const letter=(b:number)=>(b>=65&&b<=90)||(b>=97&&b<=122)
const digit=(b:number)=>b>=48&&b<=57

function decode(codepage:number,data:Uint8Array){
  // ASCII bütün desteklenen kod sayfalarında aynıdır.
  let label:string|undefined='utf-8'
  if(data.some(b=>b>127))label=ENCODINGS[codepage]
  if(!label)throw Error('RTF dosyasının karakter kodlaması desteklenmiyor.')
  return new TextDecoder(label).decode(data)
}

type Group={skip:boolean,hidden:boolean,deleted:boolean,fonts:boolean,upr:boolean,note:boolean,uc:number,font:number}

function plainText(bytes:Uint8Array){
  let at=bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf?3:0
  if(String.fromCharCode(...bytes.subarray(at,at+6))!=='{\\rtf1')throw notRtf()
  const stack:Group[]=[]
  let group:Group={skip:false,hidden:false,deleted:false,fonts:false,upr:false,note:false,uc:1,font:-1}
  let documentCodepage=1252,defaultFont=-1,definedFont=-1,fallback=0,starred=false
  const fonts=new Map<number,number>()
  // Ardışık baytlar birlikte çözülür; çift baytlı karakterler bölünmez.
  const pending=new Uint8Array(bytes.length)
  let waiting=0,pendingCodepage=documentCodepage
  const parts:string[]=[]
  let length=0
  const visible=()=>!group.skip&&!group.hidden&&!group.deleted
  const add=(value:string)=>{
    length+=value.length
    if(length>TEXT_LIMIT)throw Error('RTF metni 4 milyon karakter sınırını aşıyor.')
    parts.push(value)
  }
  const flush=()=>{
    if(!waiting)return
    add(decode(pendingCodepage,pending.subarray(0,waiting)))
    waiting=0
  }
  const emit=(value:string)=>{if(visible()){flush();add(value)}}
  const byte=(value:number)=>{
    if(!visible())return
    const codepage=fonts.get(group.font)??documentCodepage
    if(codepage!==pendingCodepage){flush();pendingCodepage=codepage}
    pending[waiting++]=value
  }
  /** `\uN` sonrasındaki yedek karakterler okunmaz. */
  const replaced=()=>fallback>0&&fallback-->0

  while(at<bytes.length){
    const b=bytes[at++]
    if(b===123){
      if(stack.length>=DEPTH_LIMIT)throw Error('RTF dosyasındaki gruplar çok derin iç içe.')
      stack.push(group)
      group={...group,upr:false,note:false,skip:group.skip||group.upr}
      fallback=0;starred=false
      continue
    }
    if(b===125){
      if(group.note){group.hidden=group.deleted=false;emit(']')}
      group=stack.pop()!
      fallback=0;starred=false
      if(!stack.length)break
      continue
    }
    if(b===0||b===10||b===13)continue
    if(b!==92){
      if(replaced())continue
      if(b===9)emit('\t')
      else byte(b)
      continue
    }
    if(at>=bytes.length)throw broken()
    if(!letter(bytes[at])){
      const symbol=bytes[at++]
      if(symbol===39){
        const hex=String.fromCharCode(...bytes.subarray(at,at+2))
        if(!/^[0-9a-f]{2}$/i.test(hex))throw broken()
        at+=2
        if(!replaced())byte(parseInt(hex,16))
        continue
      }
      if(replaced())continue
      if(symbol===92||symbol===123||symbol===125)byte(symbol)
      else if(symbol===42){starred=true;group.skip=true}
      else if(symbol===126)emit('\u00a0')
      else if(symbol===95)emit('-')
      else if(symbol===10||symbol===13)emit('\n')
      else if(symbol===9)emit('\t')
      continue
    }
    let word=''
    while(letter(bytes[at])){
      word+=String.fromCharCode(bytes[at++])
      if(word.length>32)throw broken()
    }
    let digits=''
    if(bytes[at]===45&&digit(bytes[at+1])){digits='-';at++}
    while(digit(bytes[at])){
      digits+=String.fromCharCode(bytes[at++])
      if(digits.length>11)throw broken()
    }
    const value=digits?Number(digits):undefined
    if(bytes[at]===32)at++
    const star=starred
    starred=false
    if(word==='bin'){
      // İkili veri ayraç veya komut olarak yorumlanmadan geçilir.
      const size=value??0
      if(size<0||size>bytes.length-at)throw broken()
      at+=size
      replaced()
      continue
    }
    if(replaced())continue
    if(group.fonts){
      // Yazı tipi tablosundan yalnızca numara ve kod sayfası alınır.
      if(word==='f')definedFont=value??-1
      else if(word==='fcharset'&&CHARSETS[value!])fonts.set(definedFont,CHARSETS[value!])
      else if(word==='cpg'&&value)fonts.set(definedFont,value)
      continue
    }
    if(word==='u'){
      if(value!==undefined)emit(String.fromCharCode(value))
      fallback=group.uc
    }else if(word==='uc')group.uc=Math.min(1024,Math.max(0,value??1))
    else if(word==='fonttbl')group.fonts=group.skip=true
    else if(SKIPPED.has(word))group.skip=true
    else if(word==='upr')group.upr=true
    else if(word==='ud'&&star)group.skip=stack.at(-1)!.skip
    else if(word==='ansicpg'&&value)documentCodepage=value
    else if(word==='mac')documentCodepage=10000
    else if(word==='pc')documentCodepage=437
    else if(word==='pca')documentCodepage=850
    else if(word==='deff')defaultFont=group.font=value??-1
    else if(word==='f')group.font=value??-1
    else if(word==='plain'){group.font=defaultFont;group.hidden=group.deleted=false}
    else if(word==='v')group.hidden=value!==0
    else if(word==='deleted')group.deleted=value!==0
    else if(word==='footnote'){
      if(visible()){emit(' [');group.note=true}
      else group.skip=true
    }else{
      const symbol=SYMBOLS.get(word)
      if(symbol)emit(symbol)
    }
  }
  if(stack.length)throw broken()
  for(;at<bytes.length;at++)if(![0,9,10,13,32].includes(bytes[at]))throw broken()
  flush()
  return parts.join('')
    .replace(/\p{Surrogate}/gu,'\uFFFD')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,'')
    // Tablo satırının sonunda kalan hücre sekmeleri atılır.
    .replace(/\t+(\n)?/g,(tabs,newline)=>newline??tabs)
    .trimEnd().normalize('NFC')
}

function split(text:string){
  const chunks:string[]=[]
  for(let start=0;start<text.length;){
    let end=Math.min(text.length,start+PAGE_SIZE)
    if(end<text.length){
      const newline=text.lastIndexOf('\n',end-1)
      if(newline>start+PAGE_SIZE/2)end=newline+1
      if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
    }
    chunks.push(text.slice(start,end))
    start=end
  }
  return chunks
}

export async function openRtf(file:File):Promise<DocumentSource>{
  if(!file.size)throw Error('Bu dosya boş.')
  if(file.size>SIZE_LIMIT)throw Error('RTF dosyası 8 MB sınırını aşıyor.')
  const text=plainText(new Uint8Array(await file.arrayBuffer()))
  if(!text.trim())throw Error('Bu RTF dosyasında okunabilir metin yok.')
  const chunks=split(text)
  return {count:chunks.length,dispose(){},
  async text(i){return chunks[i]||''},
  async render(i){
    const article=document.createElement('article'),pre=document.createElement('pre')
    pre.className='prose'
    pre.textContent=chunks[i]||''
    article.append(pre)
    return article
  }}
}
