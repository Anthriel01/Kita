import {marked} from 'marked'
import sanitize from 'dompurify'
import {openArchive,imageType} from './archives.ts'

export type DocumentSource={
  count:number
  render(index:number,width:number,text:boolean):Promise<HTMLElement>
  /** Arama için sayfa metni. Çizim yapmaz, görsel yüklemez. Görsel belgelerde yoktur. */
  text?(index:number):Promise<string>
  dispose():void
}
const noop=()=>{}
export const extension=(file:File)=>file.name.split('.').pop()!.toLowerCase()
const codes='txt log json xml js mjs cjs jsx ts tsx py java kt kts c h cpp hpp cc cs go rs rb php swift sh bat ps1 sql css scss less yaml yml toml ini cfg conf gradle lua dart r vue svelte tex rst'.split(' ')
function prose(text:string,kind:string){
  const article=document.createElement('article')
  if(['md','markdown','html','htm'].includes(kind)){
    const html=kind==='md'||kind==='markdown'?marked.parse(text,{async:false}):text
    const fragment=sanitize.sanitize(html,{
      ALLOWED_TAGS:['p','h1','h2','h3','h4','h5','h6','pre','code','em','strong','i','b','s','del','u','sub','sup','ul','ol','li','blockquote','table','thead','tbody','tr','td','th','hr','br','section','div','span','dl','dt','dd','article'],
      ALLOWED_ATTR:[],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,RETURN_DOM_FRAGMENT:true
    })
    if(fragment)article.append(fragment)
  }else{
    const pre=document.createElement('pre')
    if(kind==='txt')pre.className='prose'
    pre.textContent=text
    article.append(pre)
  }
  return article
}
function tableSource(text:string,delimiter:string):DocumentSource{
  const rows:string[][]=[]
  let row:string[]=[],value='',quoted=false,cells=0
  for(let i=0;i<=text.length;i++){
    const ch=text[i]
    if(ch==='"'&&(!value||quoted)){
      if(quoted&&text[i+1]==='"'){value+='"';i++}
      else quoted=!quoted
    }else if(i===text.length||(!quoted&&(ch===delimiter||ch==='\n'))){
      if(++cells>400000||row.length>=512)throw Error('Bu tablo önizleme için çok büyük.')
      row.push(value);value=''
      if(ch!==delimiter){rows.push(row);row=[]}
    }else value+=ch
  }
  const size=150
  const body=(i:number)=>rows.slice(i*size+1,i*size+1+size)
  return {count:Math.max(1,Math.ceil((rows.length-1)/size)),dispose:noop,
  async text(i){return (i?body(i):[rows[0],...body(i)]).map(row=>row.join(' ')).join('\n')},
  async render(i){
    const el=document.createElement('article'),table=document.createElement('table')
    for(const [n,values] of [rows[0],...body(i)].entries()){
      const tr=table.insertRow()
      for(const value of values){
        const cell=document.createElement(n?'td':'th')
        cell.textContent=value;tr.append(cell)
      }
    }
    el.append(table)
    return el
  }}
}
async function pdf(file:File):Promise<DocumentSource>{
  const path='/pdf.js'
  const api:typeof import('pdfjs-dist')=await import(path)
  api.GlobalWorkerOptions.workerSrc='/pdf.worker.js'
  const task=api.getDocument({data:new Uint8Array(await file.arrayBuffer()),useWasm:false,
    wasmUrl:new URL('/',location.href).href,cMapUrl:new URL('/',location.href).href,cMapPacked:true,
    useWorkerFetch:false,maxImageSize:40000000,enableXfa:false,verbosity:0})
  try{
    const doc=await task.promise
    let drawing:ReturnType<import('pdfjs-dist').PDFPageProxy['render']>|undefined
    const words=async(page:import('pdfjs-dist').PDFPageProxy)=>(await page.getTextContent()).items
      .map(x=>'str' in x?x.str+(x.hasEOL?'\n':' '):'').join('').normalize('NFC').trim()
    return {count:doc.numPages,dispose(){drawing?.cancel();void task.destroy()},
    async text(i){
      const page=await doc.getPage(i+1)
      try{return await words(page)}finally{page.cleanup()}
    },
    async render(i,width,text){
      drawing?.cancel()
      const page=await doc.getPage(i+1)
      try{
        if(text){
          return prose(await words(page)||'Bu sayfada seçilebilir metin yok. PDF görünümüne dönebilirsin.','txt')
        }
        const base=page.getViewport({scale:1})
        const scale=Math.min(width*Math.min(devicePixelRatio||1,2)/base.width,
          Math.sqrt(8000000/(base.width*base.height)),8192/Math.max(base.width,base.height))
        const viewport=page.getViewport({scale})
        const canvas=document.createElement('canvas')
        canvas.width=Math.max(1,Math.floor(viewport.width));canvas.height=Math.max(1,Math.floor(viewport.height))
        canvas.setAttribute('aria-label','PDF · Sayfa '+(i+1))
        drawing=page.render({canvas,viewport})
        await drawing.promise
        return canvas
      }finally{page.cleanup()}
    }}
  }catch(e){
    await task.destroy().catch(noop)
    throw Error((e as Error).name==='PasswordException'?'Parolalı PDF desteklenmiyor.':'PDF açılamadı. Dosya eksik veya bozuk olabilir.')
  }
}
export async function readDocument(file:File):Promise<DocumentSource>{
  const kind=extension(file)
  if(!file.size)throw Error('Bu dosya boş.')
  if(file.size>80*1024*1024)throw Error('Dosya 80 MB sınırını aşıyor.')
  if(kind==='pdf')return pdf(file)
  if(['epub','docx','odt','pptx','xlsx','cbz'].includes(kind))return openArchive(file)
  if(['jpg','jpeg','webp','png','gif'].includes(kind)){
    const info=imageType(new Uint8Array(await file.slice(0,1024*1024).arrayBuffer()))
    if(!info||info.pixels<1||info.pixels>40000000)throw Error('Görsel bozuk veya 40 megapiksel sınırını aşıyor.')
    const url=URL.createObjectURL(file.slice(0,file.size,info.type))
    return {count:1,dispose:()=>URL.revokeObjectURL(url),async render(){
      const img=new Image()
      img.src=url
      await img.decode()
      return img
    }}
  }
  if(!codes.includes(kind)&&!['html','htm','md','markdown','csv','tsv'].includes(kind))throw Error('Bu dosya türü henüz desteklenmiyor.')
  if(file.size>8*1024*1024)throw Error('Metin dosyası 8 MB sınırını aşıyor.')
  const bytes=await file.arrayBuffer()
  const bom=new DataView(bytes)
  const header=bytes.byteLength>1?bom.getUint16(0):0
  let text:string
  try{text=new TextDecoder(header===0xfffe?'utf-16le':header===0xfeff?'utf-16be':'utf-8',{fatal:true}).decode(bytes)}
  catch{text=new TextDecoder('windows-1254').decode(bytes)}
  if(text.includes('\0'))throw Error('Bu dosya düz metin olarak okunamadı.')
  text=text.replace(/\r\n?/g,'\n')
  if(kind==='csv'||kind==='tsv'){
    const first=text.split('\n',1)[0]
    return tableSource(text.trimEnd(),kind==='tsv'?'\t':first.split(';').length>first.split(',').length?';':',')
  }
  if(kind==='json'&&text.length<1000000){
    try{text=JSON.stringify(JSON.parse(text),null,2)}catch{/* Show malformed JSON as plain text. */}
  }
  if(['md','markdown','html','htm'].includes(kind)){
    if(text.length>1500000)throw Error('Biçimlendirilmiş metin 1,5 milyon karakter sınırını aşıyor.')
    return {count:1,dispose:noop,async render(){return prose(text,kind)}}
  }
  const chunks:string[]=[]
  for(let start=0;start<text.length;){
    let end=Math.min(text.length,start+60000)
    if(end<text.length){
      const newline=text.lastIndexOf('\n',end-1)
      if(newline>start+30000)end=newline+1
      if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
    }
    chunks.push(text.slice(start,end))
    start=end
  }
  return {count:chunks.length||1,dispose:noop,async text(i){return chunks[i]||''},async render(i){return prose(chunks[i]||'',kind)}}
}
