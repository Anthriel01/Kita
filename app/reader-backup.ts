// Yedekleme yüzeyi. Metin yalnızca textContent ile yazılır. Onaydan önce hiçbir kayıt yazılmaz.
// PC'de indirme ve dosya girdisi, Android'de sistem dosya seçicisi; başka dosya erişimi yoktur.
import {
  BackupError,MAX_BYTES,applyImport,collectBackup,countBackup,parseBackup,planImport,serializeBackup,
  type Backup,type Counts,type Summary
} from './backup-store.ts'

type Documents={
  stageBackup(options:{data:string,first:boolean}):Promise<void>
  saveBackup(options:{name:string}):Promise<{saved?:boolean}>
  openBackup():Promise<{size?:number}>
  readBackup(options:{offset:number}):Promise<{data:string}>
  closeBackup():Promise<void>
}
type Host=Window&{Capacitor?:{isNativePlatform?:()=>boolean,Plugins?:{Documents?:Documents}}}

const CHUNK=384*1024
const WARNING='Yedek şifresiz bir JSON dosyasıdır. Okuma konumların, ayraçların, notların (ekli parça ve sahne bilgisiyle) ve seçtiğin kısa alıntılar açık metin olarak içindedir. Güvendiğin bir yerde sakla.'

const describe=(c:Counts)=>[
  c.documents+' belge',c.positions+' konum',c.marks+' ayraç',c.notes+' not',c.quotes+' alıntı veya vurgu',
  ...c.names?[c.names+' belge adı']:[]
]
function warnings(s:Summary){
  const lines:string[]=[]
  const kept=[s.kept.positions&&s.kept.positions+' konum',s.kept.notes&&s.kept.notes+' not',
    s.kept.quotes&&s.kept.quotes+' alıntı veya vurgu'].filter(Boolean)
  if(kept.length)lines.push('Çakışma: bu cihazdaki '+kept.join(', ')+' yedektekinden farklı. Bu cihazdaki hali korunur.')
  if(s.unreadable)lines.push(s.unreadable+' belgenin mevcut kaydı okunamadı; o kayda dokunulmaz.')
  if(s.over.quotes)lines.push('Belge başına 1.000 sınırı nedeniyle '+s.over.quotes+' alıntı eklenmez.')
  if(s.over.names)lines.push('Kitaplık dolu veya okunamıyor: '+s.over.names+' belge adı eklenmez.')
  return lines
}
const fileName=(date:Date)=>'kita-yedek-'+[date.getFullYear(),date.getMonth()+1,date.getDate()]
  .map(n=>String(n).padStart(2,'0')).join('-')+'.json'

export function mountBackup(root:HTMLElement,api:{close:()=>void,changed:()=>void}):()=>void{
  const host=window as Host
  const native=!!host.Capacitor?.isNativePlatform?.()
  const docs=host.Capacitor?.Plugins?.Documents
  let alive=true,busy=false,pending:{backup:Backup,summary:string}|undefined
  const links=new Set<string>(),timers=new Set<ReturnType<typeof setTimeout>>()

  function node<K extends keyof HTMLElementTagNameMap>(tag:K,className:string,...children:(Node|string)[]){
    const made=document.createElement(tag)
    if(className)made.className=className
    made.append(...children)
    return made
  }
  function button(className:string,label:string,action:()=>void){
    const made=node('button',className,label)
    made.type='button'
    made.onclick=action
    return made
  }

  const back=button('kbk-back','Geri',()=>api.close())
  const title=node('h2','kbk-title','Notları yedekle')
  const names=node('input','kbk-names')
  names.type='checkbox'
  const save=button('kbk-export kbk-primary','Yedeği dışa aktar',()=>void run(exportBackup))
  const file=node('input','kbk-file')
  file.type='file'
  file.accept='.json,application/json'
  file.hidden=true
  const pick=button('kbk-import','Yedek dosyası seç',()=>{
    if(native)void run(openNative)
    else file.click()
  })
  const status=node('p','kbk-status')
  status.setAttribute('role','status')
  const heading=node('h3','kbk-preview-title','İçe aktarma önizlemesi')
  heading.tabIndex=-1
  const details=node('div','kbk-details')
  const confirm=button('kbk-confirm kbk-primary','Onayla ve içe aktar',()=>void run(importBackup))
  const cancel=button('kbk-cancel','Vazgeç',()=>{
    discard()
    say('İçe aktarma iptal edildi. Hiçbir şey değiştirilmedi.')
    pick.focus()
  })
  const preview=node('section','kbk-preview',heading,details,node('div','kbk-actions',confirm,cancel))
  preview.hidden=true
  const view=node('div','kbk',back,title,node('p','kbk-warning',WARNING),
    node('section','kbk-block',
      node('label','kbk-option',names,node('span','','Kitaplık’taki belge adlarını da ekle')),
      node('p','kbk-hint','Belgeleri sonradan tanımak içindir. İşaretlemezsen yedekte dosya adı bulunmaz. Belgelerin kendisi hiçbir zaman eklenmez.'),
      save),
    node('section','kbk-block',
      node('p','kbk-hint','Yedekten yalnızca eksik olanlar eklenir. Bu cihazdaki kayıtlar silinmez ve değiştirilmez.'),
      pick,file),
    status,preview)
  root.replaceChildren(view)

  const say=(message:string,error=false)=>{
    status.textContent=message
    status.classList.toggle('kbk-error',error)
  }
  function discard(){
    pending=undefined
    preview.hidden=true
    details.replaceChildren()
  }
  /** Aynı anda tek iş. Kapanmış yüzeyde hata veya sonuç gösterilmez. */
  async function run(task:()=>Promise<void>){
    if(busy||!alive)return
    busy=true
    const from=document.activeElement as HTMLElement|null
    for(const n of [save,pick,confirm,cancel,names,file])n.disabled=true
    try{await task()}
    catch(error){
      if(alive){
        const message=error instanceof BackupError?error.message:(error as {message?:unknown}|null)?.message
        say(typeof message==='string'&&message&&(native||error instanceof BackupError)?message:'İşlem tamamlanamadı.',true)
      }
    }finally{
      busy=false
      for(const n of [save,pick,confirm,cancel,names,file])n.disabled=false
      // Devre dışı kalan veya gizlenen düğmeden düşen odak yüzeye döner; başka yere taşınmışsa dokunulmaz.
      const now=document.activeElement
      if(alive&&from&&view.contains(from)&&(!now||now===from||now.contains(view)))
        (from.offsetParent?from:pick).focus({preventScroll:true})
    }
  }

  async function exportBackup(){
    discard()
    say('Yedek hazırlanıyor…')
    const now=new Date()
    const {backup,skipped}=collectBackup(localStorage,{names:names.checked,now:now.getTime()})
    const missed=skipped?' Okunamayan '+skipped+' kayıt yedeğe alınmadı.':''
    if(!backup.documents.length){say('Yedeklenecek kayıt yok.'+missed,!!skipped);return}
    const text=serializeBackup(backup),name=fileName(now),total=describe(countBackup(backup)).join(', ')
    if(!native){
      download(text,name)
      say('İndirme başlatıldı: '+name+' ('+total+').'+missed)
      return
    }
    if(!docs)throw new BackupError('Android dosya bağlantısı yüklenemedi.')
    for(let at=0;at<text.length;){
      let end=Math.min(at+CHUNK,text.length)
      // Simge çifti iki parçaya bölünmez.
      const last=text.charCodeAt(end-1)
      if(end<text.length&&last>=0xd800&&last<=0xdbff)end++
      await docs.stageBackup({data:text.slice(at,end),first:at===0})
      if(!alive){await docs.closeBackup();return}
      at=end
    }
    const result=await docs.saveBackup({name})
    if(!alive)return
    say(result.saved?'Yedek kaydedildi ('+total+').'+missed:'Kaydetme iptal edildi.')
  }

  function download(text:string,name:string){
    const url=URL.createObjectURL(new Blob([text],{type:'application/json'}))
    links.add(url)
    const link=node('a','')
    link.href=url
    link.download=name
    link.hidden=true
    link.onclick=e=>e.stopPropagation()
    view.append(link)
    link.click()
    link.remove()
    const timer=setTimeout(()=>{timers.delete(timer);links.delete(url);URL.revokeObjectURL(url)},30_000)
    timers.add(timer)
  }

  async function openNative(){
    if(!docs)throw new BackupError('Android dosya bağlantısı yüklenemedi.')
    discard()
    say('Dosya seçici açılıyor…')
    const {size}=await docs.openBackup()
    try{
      if(!alive)return
      if(size===undefined){say('Dosya seçilmedi.');return}
      if(size>MAX_BYTES)throw new BackupError('Dosya 20 MB yedek sınırını aşıyor.')
      say('Yedek okunuyor…')
      const bytes=new Uint8Array(size)
      for(let offset=0;offset<size;){
        const binary=atob((await docs.readBackup({offset})).data)
        if(!alive)return
        if(!binary.length||offset+binary.length>size)throw new BackupError('Dosya tam okunamadı. Yeniden seç.')
        for(let i=0;i<binary.length;i++)bytes[offset+i]=binary.charCodeAt(i)
        offset+=binary.length
      }
      show(parseBackup(bytes))
    }finally{
      if(size!==undefined)await docs.closeBackup()
    }
  }

  file.onchange=()=>{
    const chosen=file.files?.[0]
    file.value=''
    if(!chosen)return
    void run(async()=>{
      discard()
      if(chosen.size>MAX_BYTES)throw new BackupError('Dosya 20 MB yedek sınırını aşıyor.')
      say('Yedek okunuyor…')
      const bytes=new Uint8Array(await chosen.arrayBuffer())
      if(alive)show(parseBackup(bytes))
    })
  }
  // Seçiciden vazgeçme olayı dıştaki dialog'u kapatmasın.
  file.addEventListener('cancel',e=>e.stopPropagation())

  /** Yalnızca özet gösterir; yazma "Onayla" ile olur. */
  function show(backup:Backup){
    const {changes,summary}=planImport(localStorage,backup)
    const date=new Date(backup.created)
    const list=node('ul','kbk-counts',...describe(summary).map(line=>node('li','',line)))
    const found=Number.isNaN(date.getTime())?'Yedekte':date.toLocaleString('tr-TR')+' tarihli yedekte'
    details.replaceChildren(
      node('p','',found+': '+describe(countBackup(backup)).join(', ')+'.'),
      ...changes.length?[node('p','kbk-subtitle','Bu cihaza eklenecek:'),list]:
        [node('p','kbk-nothing','Eklenecek yeni bir şey yok.')],
      ...warnings(summary).map(line=>node('p','kbk-conflict',line)))
    pending={backup,summary:JSON.stringify(summary)}
    preview.hidden=false
    confirm.hidden=!changes.length
    cancel.textContent=changes.length?'Vazgeç':'Önizlemeyi kapat'
    say('Önizleme hazır. Henüz hiçbir şey değiştirilmedi.')
    heading.focus()
  }

  async function importBackup(){
    if(!pending)return
    const plan=planImport(localStorage,pending.backup)
    // Önizlemeden beri kayıtlar değiştiyse onay yeniden istenir.
    if(JSON.stringify(plan.summary)!==pending.summary){
      show(pending.backup)
      say('Kayıtlar değişti. Yeni özeti kontrol edip yeniden onayla.',true)
      return
    }
    applyImport(localStorage,plan)
    const notes=warnings(plan.summary)
    discard()
    say(['İçe aktarıldı: '+describe(plan.summary).join(', ')+'.',...notes].join(' '))
    api.changed()
  }

  return ()=>{
    if(!alive)return
    alive=false
    pending=undefined
    for(const timer of timers)clearTimeout(timer)
    timers.clear()
    // Başlamış indirme kesilmesin diye adres biraz sonra bırakılır.
    for(const url of links)setTimeout(()=>URL.revokeObjectURL(url),30_000)
    links.clear()
    view.remove()
  }
}
