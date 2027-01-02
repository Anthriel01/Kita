// Okuyucu ana sayfadaki Lucide paketini kullanır. Belge içeriği `data-lucide` taşıyamaz (temizlenir).
declare const lucide:{createIcons():void}

export function icon(name:string){
  const node=document.createElement('i')
  node.dataset.lucide=name
  return node
}
/** Sonradan eklenen simge yer tutucularını çizer. */
export const drawIcons=()=>lucide.createIcons()

const byKind:Record<string,string>={epub:'book-open',fb2:'book-open',cbz:'images',jpg:'image',jpeg:'image',png:'image',gif:'image',webp:'image',
  csv:'file-spreadsheet',tsv:'file-spreadsheet',xlsx:'file-spreadsheet',pptx:'presentation'}
const prose=['pdf','txt','md','markdown','html','htm','docx','odt','rtf','log']
export const fileIcon=(kind:string)=>byKind[kind]??(prose.includes(kind)?'file-text':'file-code')
