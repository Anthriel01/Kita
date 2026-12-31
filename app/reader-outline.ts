// İçindekiler: yalnızca belgenin kendi yapısından (yer imi, nav/NCX, başlık) çıkar; bölüm uydurulmaz.
// DOM'a ve ağa dokunmaz. Harici adresler sonuçlara hiç girmez.
import type {OutlineEntry} from './formats.ts'

export const OUTLINE_LIMIT=1000,OUTLINE_DEPTH=8,TITLE_LIMIT=200
/** Bozuk veya kötü niyetli ağaçlarda gezilecek en fazla düğüm. */
const VISIT_LIMIT=5000

export type OutlineNode={title:string,index?:number,anchor?:string,items:OutlineNode[]}

export function cleanTitle(value:string|null|undefined){
  const title=(value||'').slice(0,TITLE_LIMIT*10)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,' ')
    .replace(/\s+/g,' ').trim().normalize('NFC')
  return title.length>TITLE_LIMIT?title.slice(0,TITLE_LIMIT-1).replace(/[\ud800-\udbff]$/,'')+'…':title
}

function target(node:OutlineNode):{index:number,anchor?:string}|undefined{
  if(node.index!==undefined)return {index:node.index,...node.anchor&&{anchor:node.anchor}}
  for(const item of node.items){const found=target(item);if(found)return found}
}
/** Ağacı belge sırasıyla düzleştirir. Hedefsiz grup başlığı ilk alt başlığının yerini alır; hiç hedefi yoksa düşer. */
export function flatten(nodes:OutlineNode[],level=0,out:OutlineEntry[]=[]){
  for(const node of nodes){
    if(out.length>=OUTLINE_LIMIT)break
    const title=cleanTitle(node.title),found=target(node),kept=!!title&&!!found
    if(kept)out.push({title,level:Math.min(level,OUTLINE_DEPTH-1),...found!})
    flatten(node.items,kept?level+1:level,out)
  }
  return out
}

/** Sayfaya göre kararlı sıralar; aynı sayfadaki başlıklar belge sırasını korur. */
const ordered=(list:OutlineEntry[])=>list.slice(0,OUTLINE_LIMIT).sort((a,b)=>a.index-b.index)

/** İlk istekte bir kez okur. Hata, kapatma ve kapatmadan sonra gelen sonuç boş liste verir. */
export function lazyOutline(load:(alive:()=>boolean)=>Promise<OutlineEntry[]>){
  let cached:Promise<OutlineEntry[]>|undefined,disposed=false,close=()=>{}
  // Kapatılan belgede bekleyen okuma hiç sonuçlanmasa da çağıran takılmaz.
  const closed=new Promise<OutlineEntry[]>(resolve=>{close=()=>resolve([])})
  return {
    async read():Promise<OutlineEntry[]>{
      if(disposed)return []
      cached??=Promise.race([Promise.resolve().then(()=>load(()=>!disposed)).then(ordered).catch(()=>[]),closed])
      const list=await cached
      return disposed?[]:list.map(entry=>({...entry}))
    },
    dispose(){disposed=true;close()}
  }
}

// ---------------------------------------------------------------- PDF

/** PDF kullanıcı uzayında başlığın yeri. `null` eksen belirtilmemiş demektir. */
export type PdfTarget={anchor:string,x:number|null,y:number|null}
type PdfItem={title?:string,dest?:unknown,url?:string|null,items?:PdfItem[]}
export type PdfOutlineDoc={
  numPages:number
  getOutline():Promise<PdfItem[]|null>
  getDestination(id:string):Promise<unknown[]|null>
  getPageIndex(ref:{num:number,gen:number}):Promise<number>
}

export function pdfPoint(dest:unknown[]){
  const mode=(dest[1] as {name?:string}|undefined)?.name
  const at=(i:number)=>Number.isFinite(dest[i])?dest[i] as number:null
  const x=mode==='XYZ'||mode==='FitR'||mode==='FitV'||mode==='FitBV'?at(2):null
  const y=mode==='XYZ'?at(3):mode==='FitH'||mode==='FitBH'?at(2):mode==='FitR'?at(5):null
  return x===null&&y===null?undefined:{x,y}
}

export async function pdfOutline(doc:PdfOutlineDoc,alive:()=>boolean){
  const targets=new Map<number,PdfTarget[]>(),refs=new Map<string,number>()
  let visits=0,resolved=0,anchors=0
  async function locate(dest:unknown){
    const list=typeof dest==='string'?await doc.getDestination(dest):dest
    if(!Array.isArray(list))return
    const ref=list[0] as number|{num?:unknown,gen?:unknown}|null
    let index:number
    if(typeof ref==='number')index=ref
    else if(ref&&Number.isInteger(ref.num)&&Number.isInteger(ref.gen)){
      const key=ref.num+':'+ref.gen
      index=refs.get(key)??await doc.getPageIndex(ref as {num:number,gen:number})
      refs.set(key,index)
    }else return
    if(!Number.isInteger(index)||index<0||index>=doc.numPages)return
    resolved++
    const point=pdfPoint(list)
    if(!point)return {index}
    const anchor='kh-'+anchors++
    const page=targets.get(index)
    if(page)page.push({anchor,...point})
    else targets.set(index,[{anchor,...point}])
    return {index,anchor}
  }
  async function walk(items:PdfItem[],depth:number){
    const nodes:OutlineNode[]=[]
    for(const item of items){
      if(!alive()||visits++>=VISIT_LIMIT||resolved>=OUTLINE_LIMIT)break
      const node:OutlineNode={title:typeof item.title==='string'?item.title:'',items:[]}
      // Dış adresli yer imleri izlenmez.
      if(!item.url&&item.dest)try{Object.assign(node,await locate(item.dest))}catch{/* Bozuk hedef atlanır. */}
      if(depth+1<OUTLINE_DEPTH&&item.items?.length)node.items=await walk(item.items,depth+1)
      nodes.push(node)
    }
    return nodes
  }
  const entries=flatten(await walk(await doc.getOutline()??[],0))
  return {entries,targets}
}

// ---------------------------------------------------------------- EPUB nav ve NCX

export type XmlNode={
  localName:string
  textContent:string|null
  children:ArrayLike<XmlNode>
  attributes:ArrayLike<{localName:string,value:string}>
}
/** Belge içi bağlantıyı sayfa sırasına çevirir; dış veya okuma sırası dışındaki hedefler `undefined`. */
export type Link=(href:string|undefined)=>{index:number,anchor?:string}|undefined

const kids=(node:XmlNode|undefined,...names:string[])=>node?Array.from(node.children).filter(c=>names.includes(c.localName)):[]
const attr=(node:XmlNode|undefined,name:string)=>node&&Array.from(node.attributes).find(a=>a.localName===name)?.value

function descendants(root:XmlNode,name:string){
  const found:XmlNode[]=[],queue=[root]
  for(let i=0;i<queue.length&&i<VISIT_LIMIT*4;i++){
    if(queue[i].localName===name)found.push(queue[i])
    for(const child of Array.from(queue[i].children))queue.push(child)
  }
  return found
}

function tree(items:XmlNode[],read:(item:XmlNode)=>{title:string,href?:string,items:XmlNode[]},link:Link){
  let visits=0
  const walk=(list:XmlNode[],depth:number):OutlineNode[]=>{
    const nodes:OutlineNode[]=[]
    for(const item of list){
      if(visits++>=VISIT_LIMIT)break
      const {title,href,items}=read(item)
      nodes.push({title,...link(href),items:depth+1<OUTLINE_DEPTH?walk(items,depth+1):[]})
    }
    return nodes
  }
  return walk(items,0)
}

/** EPUB 3 gezinme belgesi. `landmarks` ve `page-list` içindekiler sayılmaz. */
export function navOutline(root:XmlNode,link:Link){
  const navs=descendants(root,'nav')
  const toc=navs.find(n=>attr(n,'type')?.split(/\s+/).includes('toc')||attr(n,'role')==='doc-toc')
    ??(navs.length===1&&!attr(navs[0],'type')?navs[0]:undefined)
  return flatten(tree(kids(kids(toc,'ol')[0],'li'),li=>{
    const label=kids(li,'a','span')[0]
    return {title:label?.textContent||'',href:label?.localName==='a'?attr(label,'href'):undefined,
      items:kids(kids(li,'ol')[0],'li')}
  },link))
}

/** EPUB 2 NCX. */
export function ncxOutline(root:XmlNode,link:Link){
  return flatten(tree(kids(kids(root,'navMap')[0],'navPoint'),point=>({
    title:kids(kids(point,'navLabel')[0],'text')[0]?.textContent||'',
    href:attr(kids(point,'content')[0],'src'),
    items:kids(point,'navPoint')
  }),link))
}
