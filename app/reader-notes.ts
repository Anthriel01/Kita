// Notlu ayraçlar. Metin yalnızca textContent/value ile yazılır ve bu cihazdan çıkmaz.
import {cleanNote,type Note,type SavedTrack,type SceneContext} from './reader-store.ts'
import {icon,drawIcons} from './reader-icons.ts'

type Api={
  data:()=>{marks:number[],notes:Record<string,Note>}
  page:()=>number
  count:()=>number
  track:()=>SavedTrack
  /** Yalnızca PDF gerçekten eşlenmişse sahne bilgisi döner. */
  scene:(n:number)=>SceneContext|undefined
  save:()=>void
  visit:(n:number)=>void
  show:(panel?:HTMLElement)=>void
  /** Listenin sonuna eklenen satırlar: belgenin alıntı ve vurguları. */
  extra:()=>Node[]
}
const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const place=(c:SceneContext)=>[c.book,c.chapter,c.mood].filter(Boolean).join(' · ')
const song=(t:SavedTrack)=>[t.title,t.artist].filter(Boolean).join(' · ')

export function createNotes(api:Api){
  const mark=el<HTMLButtonElement>('docMark'),list=el('docMarks'),editor=el<HTMLFormElement>('docEditor')
  const text=el<HTMLTextAreaElement>('docNote'),tag=el<HTMLInputElement>('docTag')
  const withTrack=el<HTMLInputElement>('docTrack'),remove=el<HTMLButtonElement>('docEditDelete')
  let editing=-1,track:SavedTrack|undefined,context:SceneContext|undefined

  function button(label:string,action:()=>void,name=label,symbol=''){
    const node=document.createElement('button')
    node.type='button';node.textContent=label
    if(symbol)node.prepend(icon(symbol))
    node.setAttribute('aria-label',name)
    node.title=name
    node.onclick=action
    return node
  }
  /** İlk dokunuş onay ister; notlar tek dokunuşla silinmez. */
  function armed(node:HTMLButtonElement,action:()=>void){
    if(node.dataset.armed){action();return}
    node.dataset.armed='1'
    node.textContent='Silmeyi onayla'
    node.setAttribute('aria-label','Silmeyi onayla')
    node.title='Silmeyi onayla'
  }
  function drop(n:number){
    const d=api.data(),at=d.marks.indexOf(n)
    if(at>=0)d.marks.splice(at,1)
    delete d.notes[n]
    api.save();draw()
  }
  function add(n:number){
    const d=api.data()
    if(d.marks.includes(n))return
    d.marks.push(n)
    d.marks.sort((a,b)=>a-b)
  }
  function draw(){
    const d=api.data(),current=api.page(),active=d.marks.includes(current),noted=!!d.notes[current]
    mark.toggleAttribute('data-marked',active)
    mark.title=active?'Ayraçlar · bu sayfa işaretli':'Ayraçlar'
    mark.setAttribute('aria-label',mark.title)
    const head=document.createElement('div')
    head.className='mark-actions'
    // Notlu sayfanın işareti tek dokunuşla kaldırılmaz; listeden veya düzenleyiciden onayla silinir.
    if(!noted){
      const flip=button(active?'İşareti kaldır':'Bu sayfayı işaretle',toggle,undefined,active?'bookmark-minus':'bookmark-plus')
      flip.className='mark-toggle'
      head.append(flip)
    }
    const write=button(noted?'Notu düzenle':'Not ekle',()=>edit(api.page()),undefined,'pencil')
    write.className='mark-new'
    head.append(write)
    list.replaceChildren(head)
    const shown=d.marks.filter(n=>n<api.count())
    if(!shown.length)list.append('Henüz ayraç yok.')
    for(const n of shown){
      const note=d.notes[n],row=document.createElement('div')
      row.className='mark-row'
      const go=button('Sayfa '+(n+1)+(note?.tag?' · '+note.tag:''),()=>{api.show();api.visit(n)})
      go.removeAttribute('aria-label')
      go.className='mark-go'
      for(const line of [note?.note,note?.track&&'♪ '+song(note.track),note?.context&&place(note.context)]){
        if(!line)continue
        const small=document.createElement('small')
        small.textContent=line
        go.append(small)
      }
      const erase:HTMLButtonElement=button('',()=>armed(erase,()=>drop(n)),'Sayfa '+(n+1)+' ayracını sil','trash-2')
      row.append(go,button('',()=>edit(n),'Sayfa '+(n+1)+' ayracını düzenle','pencil'),erase)
      list.append(row)
    }
    list.append(...api.extra())
    drawIcons()
  }
  function toggle(){
    const n=api.page(),d=api.data()
    if(d.notes[n])return
    if(d.marks.includes(n))drop(n)
    else {add(n);api.save();draw()}
    list.querySelector<HTMLElement>('.mark-toggle')?.focus({preventScroll:true})
  }
  function edit(n:number){
    const d=api.data(),saved=d.notes[n]
    editing=n
    track=saved?.track??api.track()
    context=saved?.context??api.scene(n)
    el('docEditTitle').textContent='Sayfa '+(n+1)+' · ayraç notu'
    text.value=saved?.note??''
    tag.value=saved?.tag??''
    withTrack.checked=!!saved?.track
    el('docTrackTitle').textContent=(saved?.track?'Kayıtlı parça: ':'Şu anki parçayı ekle: ')+song(track)
    el('docContext').textContent=context?'Bağlam: '+place(context):''
    remove.hidden=!d.marks.includes(n)
    remove.textContent='Ayracı sil'
    remove.removeAttribute('aria-label')
    delete remove.dataset.armed
    api.show(editor)
    text.focus({preventScroll:true})
  }
  function close(){
    editing=-1
    text.value=tag.value=''
    api.show()
  }
  editor.onsubmit=e=>{
    e.preventDefault()
    const n=editing
    if(n<0)return
    const d=api.data(),note=cleanNote({note:text.value,tag:tag.value.replace(/^#+/,''),track:withTrack.checked?track:undefined,context})
    add(n)
    if(note)d.notes[n]=note
    else delete d.notes[n]
    close()
    api.save();draw()
    mark.focus({preventScroll:true})
  }
  remove.onclick=()=>{
    const n=editing
    const erase=()=>{close();drop(n)}
    if(api.data().notes[n])armed(remove,erase)
    else erase()
  }
  el('docEditCancel').onclick=()=>{close();mark.focus({preventScroll:true})}
  return {draw,close,editing:()=>!editor.hidden}
}
