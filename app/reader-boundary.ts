// Uzun, yeniden akan sayfalarda spoiler sınırı: okuma alanında tamamı görülmüş son satır.
// Sayfa yalnızca ölçülür; DOM değişmez. Düğüm türü ve süzgeç sayıları DOM standardındaki değerlerdir.

const TEXT=3,SHOW_TEXT=4,SHOW_ELEMENT=1
const BLOCKS=/^(address|article|aside|blockquote|br|caption|dd|details|dialog|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul)$/

/** `page.textContent` başından, alt kenarı `bottom` çizgisini (görünüm alanının Y pikseli) aşan
    ilk karaktere kadar olan uzunluk (UTF-16). Yukarı kayıp ekrandan çıkmış metin de dahildir.
    Sayfa çizilmemişse 0 döner. */
export function visibleTextEnd(page:HTMLElement,bottom:number):number{
  // Çizilmemiş sayfada hiçbir dikdörtgen yoktur; "her şey sığıyor" sayılmasın.
  if(!page.getClientRects().length)return 0
  const doc=page.ownerDocument,walker=doc.createTreeWalker(page,SHOW_TEXT)
  const nodes:Text[]=[],ends:number[]=[]
  let total=0
  while(walker.nextNode()){
    const node=walker.currentNode as Text
    if(!node.data.length)continue
    nodes.push(node)
    ends.push(total+=node.data.length)
  }
  /** Sayfa konumunu düğüm ve düğüm içi konuma çevirir. Sınırda önceki düğümün sonu seçilir. */
  const at=(offset:number):[Text,number]=>{
    let low=0,high=nodes.length-1
    while(low<high){
      const middle=(low+high)>>1
      if(ends[middle]<offset)low=middle+1
      else high=middle
    }
    return [nodes[low],offset-ends[low]+nodes[low].data.length]
  }
  // İkili arama. Her adım yalnızca henüz doğrulanmamış parçayı ölçer; döndürülen
  // uzunluktaki her karakter, dikdörtgenleri çizginin üstünde çıkan bir parçadadır.
  const range=doc.createRange()
  let safe=0,high=total
  while(safe<high){
    const middle=Math.ceil((safe+high)/2)
    range.setStart(...at(safe))
    range.setEnd(...at(middle))
    if(Array.from(range.getClientRects()).every(rect=>rect.bottom<=bottom))safe=middle
    else high=middle-1
  }
  // Simge çifti bölünmez.
  if(safe){
    const [node,offset]=at(safe)
    if(/[\uD800-\uDBFF]/.test(node.data[offset-1]))safe--
  }
  return safe
}

/** `textContent` başından `end` uzunluğu kadar metin; blokların arasına satır sonu koyar.
    Böylece iki paragrafın sözcükleri aramada birbirine yapışmaz. */
export function textUpTo(root:Node,end:number):string{
  const walker=root.ownerDocument!.createTreeWalker(root,SHOW_ELEMENT|SHOW_TEXT)
  let out='',left=end
  while(left>0&&walker.nextNode()){
    const node=walker.currentNode
    if(node.nodeType===TEXT){
      const part=(node as Text).data.slice(0,left)
      out+=part
      left-=part.length
    }else if(BLOCKS.test((node as Element).localName))out+='\n'
  }
  return out
}
