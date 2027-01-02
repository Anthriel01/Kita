// Dipnot işaretleri. Açıklama sayfa DOM'una yazılmaz; yalnızca işaret açılınca okunur.
// Belge içeriği bu haritaya giremez: sahte `data-footnote` özniteliği tek başına hiçbir şey açmaz.

export const footnotes=new WeakMap<Element,()=>Promise<string>>()

export const NOTE_LIMIT=4000
const LABEL_LIMIT=24
const MAX_DEPTH=64

/** İşaretin metnine dokunmaz; `textContent` ve metin konumları aynı kalır. */
export function markFootnote(node:HTMLElement,label:string,load:()=>Promise<string>){
  const short=label.replace(/\s+/g,' ').trim()
  node.setAttribute('role','button')
  node.setAttribute('tabindex','0')
  node.setAttribute('data-footnote','')
  node.setAttribute('aria-expanded','false')
  node.setAttribute('aria-label','Dipnot '+(short.length>LABEL_LIMIT?short.slice(0,LABEL_LIMIT)+'…':short))
  footnotes.set(node,load)
}

/** Boş satırları atar ve uzunluğu sınırlar. */
export function cleanNote(text:string){
  const clean=text.normalize('NFC').split('\n').map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).join('\n')
  if(clean.length<=NOTE_LIMIT)return clean
  // Simge çifti bölünmez.
  return clean.slice(0,NOTE_LIMIT).replace(/[\uD800-\uDBFF]$/,'').trimEnd()+'…'
}

const SKIP=new Set(['head','script','style','iframe','object','embed','video','audio','form','input','button','select','textarea',
  'noscript','template','svg','binary','image','img'])
const BLOCKS=/^(address|aside|blockquote|br|caption|cite|dd|div|dl|dt|empty-line|epigraph|figcaption|figure|h[1-6]|hr|li|ol|p|poem|pre|section|stanza|subtitle|table|text-author|title|tr|ul|v)$/

/** XML öğesinin düz metni. Öğe ve öznitelik kopyalanmaz; sınıra ulaşınca gezinme durur. */
export function noteText(root:Element,skip?:(node:Element)=>boolean){
  let out=''
  function walk(node:Node,depth:number){
    if(out.length>NOTE_LIMIT*2)return
    if(node.nodeType===3||node.nodeType===4){out+=(node.nodeValue??'').slice(0,NOTE_LIMIT*2).replace(/\s+/g,' ');return}
    if(node.nodeType!==1)return
    const el=node as Element,name=el.localName
    if(SKIP.has(name)||skip?.(el))return
    const block=BLOCKS.test(name)
    if(block)out+='\n'
    else if(name==='td'||name==='th')out+=' '
    if(depth<MAX_DEPTH)for(const child of el.childNodes)walk(child,depth+1)
    else out+=(el.textContent??'').slice(0,NOTE_LIMIT)
    if(block)out+='\n'
  }
  walk(root,0)
  return cleanNote(out)
}
