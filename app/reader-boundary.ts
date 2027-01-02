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

type Box={top:number,right:number,bottom:number,left:number}
/** `view` içinde tamamı görünen sözcükler, ekran okuması için. Üstten veya alttan taşan satır,
    yatay kayan bir kutunun dışında kalan hücre ve `skip` seçicisinin altındaki metin girmez.
    Paragraflar boş satırla ayrılır. Sayfa yalnızca ölçülür; DOM değişmez. */
export function visibleText(page:HTMLElement,view:Box,skip:string):string{
  const doc=page.ownerDocument,walker=doc.createTreeWalker(page,SHOW_ELEMENT|SHOW_TEXT)
  const range=doc.createRange(),clips=new Map<Element,Box>()
  /** Öğenin içeriğinin görülebildiği alan: görünüm alanı ile kayan üst kutuların kesişimi. */
  function clip(el:Element):Box{
    if(el===page)return view
    let box=clips.get(el)
    if(box)return box
    box=clip(el.parentElement!)
    if(doc.defaultView!.getComputedStyle(el).overflow!=='visible'){
      const own=el.getBoundingClientRect()
      box={top:Math.max(box.top,own.top),right:Math.min(box.right,own.right),
        bottom:Math.min(box.bottom,own.bottom),left:Math.max(box.left,own.left)}
    }
    clips.set(el,box)
    return box
  }
  let out='',gap=''
  while(walker.nextNode()){
    const node=walker.currentNode
    if(node.nodeType!==TEXT){
      // Atlanan öğe metinsiz olsa da (DOCX dipnot numarası) iki yanındaki sözcükler birleşmez.
      if((node as Element).closest(skip)){gap||=' ';continue}
      const name=(node as Element).localName
      if(BLOCKS.test(name))gap=name==='br'&&gap!=='\n\n'?'\n':'\n\n'
      continue
    }
    const text=node as Text,parent=text.parentElement!
    if(parent.closest(skip))continue
    const box=clip(parent)
    // Bütünüyle görünüm dışındaki düğüm sözcük sözcük ölçülmez.
    range.selectNodeContents(text)
    const whole=range.getBoundingClientRect()
    if(whole.bottom<box.top||whole.top>box.bottom)continue
    // Bir düğüm içinde satırlar yalnızca aşağı iner: bütünüyle yukarıda kalan baş, sözcük sözcük
    // ölçülmeden ikili aramayla geçilir. Her adım yalnızca doğrulanmamış parçayı ölçer.
    let above=0,high=text.length
    while(whole.top<box.top&&above<high){
      const middle=Math.ceil((above+high)/2)
      range.setStart(text,above);range.setEnd(text,middle)
      if(range.getBoundingClientRect().bottom<=box.top)above=middle
      else high=middle-1
    }
    // Sınır sözcüğün ortasına düştüyse sözcük başından ölçülür.
    while(above&&!/\s/.test(text.data[above-1]))above--
    const words=/\s*\S+\s*|\s+/g
    words.lastIndex=above
    for(const word of text.data.matchAll(words)){
      const start=word.index+word[0].length-word[0].trimStart().length,end=word.index+word[0].trimEnd().length
      if(end<=start){gap||=' ';continue}
      range.setStart(text,start);range.setEnd(text,end)
      const rects=Array.from(range.getClientRects())
      // Bir düğüm içinde satırlar yalnızca aşağı iner; görünümün altına geçince kalanı ölçülmez.
      if(rects[0]?.top>box.bottom)break
      const shown=rects.length>0&&rects.every(r=>r.top>=box.top-.5&&r.bottom<=box.bottom+.5&&r.left>=box.left-.5&&r.right<=box.right+.5)
      if(!shown){gap||=' ';continue}
      if(out)out+=gap
      gap=''
      out+=word[0]
    }
  }
  return out.trim()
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
