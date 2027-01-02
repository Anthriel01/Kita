// Dipnot alt paneli. Açıklama yalnızca textContent ile yazılır; bağlantı izlenmez, sayfaya bir şey eklenmez.
// Panelin `hidden` durumunu okuyucu yönetir: açmak için `show`, kapatmak için `close` çağrılır.
import {footnotes,cleanNote} from './footnote-data.ts'
import {icon,drawIcons} from './reader-icons.ts'

type Api={page:HTMLElement,panel:HTMLElement,show:()=>void,close:()=>void}

export function createFootnotes({page,panel,show,close}:Api):{close:()=>void}{
  let current:HTMLElement|undefined,ticket=0
  // Dokunuşun başı: sürükleme ve uzun basma dipnot açmaz.
  let press:{x:number,y:number,time:number}|undefined

  function marker(target:EventTarget|null){
    const found=(target as Element|null)?.closest?.<HTMLElement>('[data-footnote]')
    return found&&page.contains(found)&&footnotes.has(found)?found:undefined
  }
  /** Paneli temizler. Odak panelin içindeyse işarete döner. Tekrar çağrılabilir. */
  function clear(){
    ticket++
    const from=current
    current=undefined
    const held=panel.contains(document.activeElement)
    panel.replaceChildren()
    if(!from)return
    from.setAttribute('aria-expanded','false')
    if(held&&from.isConnected)from.focus({preventScroll:true})
  }
  function dismiss(){
    const from=current
    close()
    clear()
    if(from?.isConnected)from.focus({preventScroll:true})
  }
  function open(from:HTMLElement){
    const load=footnotes.get(from)
    if(!load)return
    clear()
    show()
    current=from
    const mine=++ticket
    from.setAttribute('aria-expanded','true')

    const box=document.createElement('div')
    box.className='footnote-box'
    box.setAttribute('role','group')
    box.setAttribute('aria-labelledby','footnoteTitle')
    const head=document.createElement('div')
    head.className='footnote-head'
    const title=document.createElement('strong')
    title.id='footnoteTitle'
    title.textContent=from.getAttribute('aria-label')||'Dipnot'
    const button=document.createElement('button')
    button.id='footnoteClose'
    button.type='button'
    button.title='Dipnotu kapat'
    button.setAttribute('aria-label','Dipnotu kapat')
    button.append(icon('x'))
    button.onclick=dismiss
    head.append(title,button)
    const text=document.createElement('p')
    text.id='footnoteText'
    // Uzun açıklama klavyeyle kaydırılabilsin.
    text.tabIndex=0
    text.setAttribute('aria-live','polite')
    text.textContent='Açılıyor…'
    box.append(head,text)
    panel.replaceChildren(box)
    drawIcons()
    button.focus({preventScroll:true})

    const fill=(message:string)=>{
      // Geç gelen sonuç: başka not açılmış, panel kapanmış veya sayfa değişmiş olabilir.
      if(mine!==ticket)return
      if(!page.contains(from)||panel.hidden){dismiss();return}
      text.textContent=message
    }
    let loading:Promise<string>
    try{loading=load()}catch(error){loading=Promise.reject(error)}
    loading.then(note=>fill(cleanNote(note)||'Bu dipnotun açıklaması bulunamadı.'),()=>fill('Dipnot açılamadı.'))
  }

  // Yakalama aşaması: okuyucunun odaklı okuma ve alıntı dinleyicileri bu olayları görmez.
  page.addEventListener('pointerdown',e=>{press={x:e.clientX,y:e.clientY,time:e.timeStamp}},true)
  page.addEventListener('click',e=>{
    const start=press
    press=undefined
    const from=marker(e.target)
    if(!from)return
    e.preventDefault()
    e.stopPropagation()
    // `detail` 0: yardımcı teknoloji veya klavye; konum ve süre denetlenmez.
    if(e.detail){
      if(e.detail>1||e.button||getSelection()?.isCollapsed===false)return
      if(start&&(Math.hypot(e.clientX-start.x,e.clientY-start.y)>10||e.timeStamp-start.time>450))return
    }
    open(from)
  },true)
  page.addEventListener('keydown',e=>{
    if(e.key!=='Enter'&&e.key!==' ')return
    if(e.ctrlKey||e.metaKey||e.altKey)return
    const from=marker(e.target)
    if(!from)return
    // Boşluk tuşu metni kaydırmasın.
    e.preventDefault()
    e.stopPropagation()
    if(!e.repeat)open(from)
  },true)

  return {close:clear}
}
