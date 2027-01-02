// Kelime defteri görünümü. Metin yalnızca textContent/value ile yazılır ve cihazdan çıkmaz;
// anlamı kullanıcı yazar, hiçbir yerden getirilmez. Başlık ve Geri kapsayan ekranındır.
import {LIMITS,WORDS_KEY,addWord,filterWords,readWords,removeWord,updateWord,wordsReadable,type State,type Word} from './words-store.ts'
import type {Target} from './notebook-store.ts'
import type {Shelf} from './shelf-store.ts'

const STEP=100
const STATES:[State,string,string][]=[['all','wordFilterAll','Tümü'],['review','wordFilterReview','Tekrar'],['learned','wordFilterLearned','Öğrendim']]
const FAILED='Kaydedilemedi. Cihazdaki depolama dolu veya kapalı olabilir; önceki kayıtlar duruyor.'
const UNREADABLE='Kelime defteri okunamıyor. Kayda dokunulmadı.'

function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}
const button=(props:Record<string,unknown>,label:string,action?:()=>void)=>
  node('button',{type:'button',...action?{onclick:action}:{},...props},label)
/** Escape yalnızca açık formu kapatır, kapsayan ekranı değil. */
const escape=(target:HTMLElement,action:()=>void)=>target.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return
  e.preventDefault();e.stopPropagation()
  action()
})

/** Dönen işlev görünümü kaldırır. `visit` kaydın özgün sayfasına göz atar. */
export function mountWords(root:HTMLElement,shelf:Shelf,visit:(target:Target,label:string)=>void):()=>void{
  let state:State='all',limit=STEP
  let open:{id:string,mode:'edit'|'delete'}|undefined
  // Yazılmakta olan anlam, liste yeniden çizilince kaybolmaz.
  const drafts=new Map<string,string>()

  const query=node('input',{type:'search',id:'wordQuery',placeholder:'Kelime veya anlam ara',ariaLabel:'Kelime veya anlam ara',maxLength:LIMITS.word,autocomplete:'off'})
  const add=button({id:'wordAdd',ariaExpanded:'false'},'Kelime ekle')
  const term=node('input',{id:'wordNew',maxLength:LIMITS.word,autocomplete:'off',autocapitalize:'off'})
  const meaning=node('textarea',{id:'wordNewMeaning',rows:2,maxLength:LIMITS.meaning})
  const form=node('form',{id:'wordForm',className:'kword-box',hidden:true,noValidate:true},
    node('label',{},'Kelime veya kısa ifade',term),
    node('label',{},'Anlamı (isteğe bağlı)',meaning),
    node('div',{className:'kword-actions'},
      button({id:'wordNewCancel'},'Vazgeç',()=>adding(false)),
      node('button',{type:'submit',id:'wordNewSave',className:'kword-primary'},'Kaydet')))
  add.setAttribute('aria-controls','wordForm')
  const filters=STATES.map(([value,id,label])=>{
    const made=button({id},label,()=>{state=value;limit=STEP;status('');draw()})
    made.dataset.state=value
    return made
  })
  const message=node('p',{id:'wordStatus',role:'status'})
  const count=node('p',{id:'wordCount'})
  const list=node('ul',{id:'wordList'})
  const more=button({id:'wordMore'},'Daha fazla göster')
  const view=node('div',{className:'kword'},
    node('div',{className:'kword-top'},query,add),form,
    node('div',{className:'kword-filters',role:'group',ariaLabel:'Duruma göre süz'},...filters),
    message,count,list,more,
    node('p',{className:'kword-note'},'Yalnızca bu cihazda tutulur; hiçbir yere gönderilmez ve yedeğe girmez.'))

  const status=(text:string)=>{message.textContent=text}
  const row=(id:string)=>Array.from(list.children).find(item=>(item as HTMLElement).dataset.id===id)
  const focus=(id:string,selector:string)=>{(row(id)?.querySelector<HTMLElement>(selector)??query).focus()}

  function adding(on:boolean){
    form.hidden=!on
    add.ariaExpanded=String(on)
    status('')
    if(on){
      if(!term.value)term.value=query.value.trim()
      term.focus()
    }else{
      form.reset()
      add.focus()
    }
  }
  add.onclick=()=>adding(form.hidden)
  escape(form,()=>adding(false))
  form.onsubmit=e=>{
    e.preventDefault()
    const added=addWord({word:term.value,meaning:meaning.value})
    if(added.status==='saved'){
      // Eklenen kayıt arama veya süzgeç yüzünden gizli kalmasın.
      query.value='';state='all';limit=STEP
      adding(false)
      draw()
      status('«'+added.word.word+'» deftere eklendi.')
      return
    }
    status(added.status==='duplicate'?'«'+added.word.word+'» zaten defterde.':
      added.status==='invalid'?'Bir kelime veya kısa ifade yaz.':
      added.status==='long'?'En çok '+LIMITS.word+' karakter yazılabilir.':
      added.status==='full'?'Defterde en çok '+LIMITS.words+' kayıt tutulabilir. Yer açmak için birini sil.':
      added.status==='unreadable'?UNREADABLE:FAILED)
    term.focus()
  }

  /** Ad yalnızca o anki raftan gelir; raftan kalkan belgenin kaydı durur. */
  const label=(key:string)=>shelf.books.find(book=>book.key===key)?.name??'İsimsiz belge · '+key.slice(10,16)

  function item(word:Word){
    const {id,source}=word
    const learned=button({className:'kword-learned',ariaPressed:String(!!word.learned),ariaLabel:'Öğrendim: '+word.word},
      word.learned?'✓ Öğrendim':'Öğrendim',()=>{
        const at=Array.from(list.children).indexOf(made)
        if(!updateWord(id,{learned:!word.learned})){status(FAILED);return}
        draw()
        status(word.learned?'Tekrar edilecek olarak işaretlendi.':'Öğrenildi olarak işaretlendi.')
        if(row(id))focus(id,'.kword-learned')
        else (list.children[Math.min(at,list.children.length-1)]?.querySelector<HTMLElement>('.kword-learned')??query).focus()
      })
    const made=node('li',{},node('div',{className:'kword-head'},node('h3',{},node('bdi',{},word.word)),learned))
    made.dataset.id=id

    if(open?.id===id&&open.mode==='edit'){
      const text=node('textarea',{className:'kword-meaning-input',rows:3,maxLength:LIMITS.meaning,
        value:drafts.get(id)??word.meaning??'',ariaLabel:'Anlamı: '+word.word})
      text.oninput=()=>{drafts.set(id,text.value)}
      const close=()=>{drafts.delete(id);open=undefined;draw();focus(id,'.kword-edit')}
      const edit=node('form',{className:'kword-box'},text,node('div',{className:'kword-actions'},
        button({className:'kword-cancel'},'Vazgeç',()=>{status('');close()}),
        node('button',{type:'submit',className:'kword-save kword-primary'},'Anlamı kaydet')))
      edit.onsubmit=e=>{
        e.preventDefault()
        if(!updateWord(id,{meaning:text.value})){status(FAILED);return}
        close()
        status('Anlam kaydedildi.')
      }
      escape(edit,close)
      made.append(edit)
      return made
    }
    made.append(node('p',{className:word.meaning?'kword-meaning':'kword-meaning kword-empty'},word.meaning??'Anlam eklenmedi.'))
    if(source){
      const name=label(source.key),page='sayfa '+(source.page+1)
      made.append(button({className:'kword-source',ariaLabel:'Kaynağa git: '+name+', '+page},'',
        ()=>visit({key:source.key,page:source.page},name)))
      made.lastElementChild!.append(node('bdi',{},name),node('span',{},' · '+page+' →'))
    }
    if(open?.id===id){
      const keep=()=>{open=undefined;draw();focus(id,'.kword-delete')}
      const confirm=node('div',{className:'kword-box kword-confirm',role:'group',ariaLabel:'Silme onayı'},
        node('p',{},'Bu kayıt anlamıyla birlikte silinsin mi? Geri alınamaz.'),
        node('div',{className:'kword-actions'},
          button({className:'kword-keep'},'Vazgeç',keep),
          button({className:'kword-delete-confirm kword-danger'},'Evet, sil',()=>{
            const at=Array.from(list.children).indexOf(made)
            if(!removeWord(id)){status(FAILED);return}
            open=undefined;drafts.delete(id)
            draw()
            status('Kayıt silindi.')
            ;(list.children[Math.min(at,list.children.length-1)]?.querySelector<HTMLElement>('.kword-learned')??query).focus()
          })))
      escape(confirm,keep)
      made.append(confirm)
    }else made.append(node('div',{className:'kword-actions'},
      button({className:'kword-edit',ariaLabel:(word.meaning?'Anlamı düzenle: ':'Anlam ekle: ')+word.word},word.meaning?'Anlamı düzenle':'Anlam ekle',()=>{
        open={id,mode:'edit'};status('');draw();focus(id,'.kword-meaning-input')
      }),
      button({className:'kword-delete',ariaLabel:'Sil: '+word.word},'Sil',()=>{
        open={id,mode:'delete'};status('');draw();focus(id,'.kword-keep')
      })))
    return made
  }

  function draw(){
    const words=readWords(),found=filterWords(words,{term:query.value,state})
    list.replaceChildren(...found.slice(0,limit).map(item))
    const review=words.filter(w=>!w.learned).length
    count.textContent=found.length?words.length+' kayıt · '+review+' tekrar edilecek'+
        (found.length<words.length?' · '+found.length+' eşleşme':''):
      !wordsReadable()?UNREADABLE:
      !words.length?'Defter boş. Buradan ekleyebilir veya okurken bir kelimeyi seçip «Deftere ekle»ye dokunabilirsin.':
      query.value.trim()?'Aramana uyan kayıt yok.':
      state==='learned'?'Henüz öğrenildi olarak işaretlenen kayıt yok.':'Tekrar edilecek kayıt kalmadı.'
    for(const filter of filters)filter.ariaPressed=String(filter.dataset.state===state)
    more.hidden=found.length<=limit
  }
  query.oninput=()=>{limit=STEP;status('');draw()}
  more.onclick=()=>{
    const first=list.children.length
    limit+=STEP;draw()
    list.children[first]?.querySelector<HTMLElement>('.kword-learned')?.focus()
  }

  const changed=(event:StorageEvent)=>{if(event.key===WORDS_KEY||event.key===null)draw()}
  window.addEventListener('storage',changed)
  root.replaceChildren(view)
  draw()
  return ()=>{
    window.removeEventListener('storage',changed)
    view.remove()
  }
}
