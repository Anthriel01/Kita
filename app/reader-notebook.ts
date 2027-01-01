// Not merkezi görünümü ve kayıt satırı. Metin yalnızca textContent ile yazılır ve cihazdan çıkmaz.
import {KINDS,collect,select,type Doc,type Entry,type Kind,type Target} from './notebook-store.ts'
import type {Shelf} from './shelf-store.ts'

const STEP=100
function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}

/** Kaydın düğmesi: not merkezi ve okuyucunun ayraç paneli aynı satırı kullanır. */
export function entryButton(entry:Entry,action:()=>void){
  const {note,quote}=entry
  const head=node('span',{className:'record-head'},'Sayfa '+(entry.page+1)+' · '+KINDS[entry.kind]+(note?.tag?' · '+note.tag:''))
  const button=node('button',{type:'button',className:'record',onclick:action},head)
  button.dataset.kind=entry.kind
  if(quote){
    button.dataset.color=quote.color
    button.append(node('span',{className:'record-quote'},quote.text))
  }
  const track=note?.track&&[note.track.title,note.track.artist].filter(Boolean).join(' · ')
  const context=note?.context&&[note.context.book,note.context.chapter,note.context.mood].filter(Boolean).join(' · ')
  for(const line of [quote?.note??note?.note,track&&'♪ '+track,context])
    if(line)button.append(node('small',{},line))
  return button
}

export function createNotebook(open:(target:Target,label:string)=>void){
  const query=node('input',{type:'search',id:'shelfNoteQuery',placeholder:'Notlarda ara',ariaLabel:'Notlarda ara',maxLength:120,autocomplete:'off'})
  const docs=node('select',{id:'shelfNoteDoc',ariaLabel:'Belgeye göre süz'})
  const kinds=node('select',{id:'shelfNoteKind',ariaLabel:'Türe göre süz'},new Option('Tüm türler',''),
    ...Object.entries(KINDS).map(([value,label])=>new Option(label,value)))
  query.dataset.focus='note-query';docs.dataset.focus='note-doc';kinds.dataset.focus='note-kind'
  const form=node('form',{id:'shelfNoteForm',onsubmit:(e:Event)=>e.preventDefault()},query,docs,kinds)
  const count=node('p',{id:'shelfNoteCount',role:'status'})
  const list=node('div',{id:'shelfNoteList'})
  const more=node('button',{type:'button',id:'shelfNoteMore'},'Daha fazla göster')
  more.dataset.focus='note-more'
  let all:Doc[]=[],limit=STEP

  function draw(){
    const found=select(all,{term:query.value,doc:docs.value,kind:kinds.value as Kind|''})
    const total=found.reduce((sum,doc)=>sum+doc.entries.length,0)
    const groups:HTMLElement[]=[]
    let shown=0
    for(const doc of found){
      if(shown>=limit)break
      const entries=doc.entries.slice(0,limit-shown)
      shown+=entries.length
      groups.push(node('section',{},node('h3',{},node('bdi',{},doc.label)),node('ul',{},...entries.map(entry=>{
        const button=entryButton(entry,()=>open({key:entry.key,page:entry.page,quote:entry.quote?.id},doc.label))
        button.dataset.focus='note:'+entry.key+':'+(entry.quote?.id??entry.page)
        return node('li',{},button)
      }))))
    }
    list.replaceChildren(...groups)
    count.textContent=total?total+' kayıt'+(shown<total?' · ilk '+shown+' gösteriliyor':''):
      all.length?'Aramana uyan kayıt yok.':'Henüz not, alıntı veya vurgu yok. Okurken metni seçebilir ya da ayraca not ekleyebilirsin.'
    more.hidden=shown>=total
  }
  const restart=()=>{limit=STEP;draw()}
  query.oninput=restart
  docs.onchange=kinds.onchange=restart
  more.onclick=()=>{
    const first=list.querySelectorAll('.record').length
    limit+=STEP;draw()
    list.querySelectorAll<HTMLElement>('.record')[first]?.focus()
  }
  return {
    /** Kayıtları yeniden okur; yazılan arama ve süzgeç korunur. */
    refresh(shelf:Shelf){
      all=collect(shelf)
      const chosen=docs.value
      docs.replaceChildren(new Option('Tüm belgeler',''),...all.map(d=>new Option(d.label,d.key)))
      docs.value=all.some(d=>d.key===chosen)?chosen:''
      form.hidden=!all.length
      draw()
      return [form,count,list,more]
    },
    reset(){query.value=docs.value=kinds.value='';limit=STEP}
  }
}
