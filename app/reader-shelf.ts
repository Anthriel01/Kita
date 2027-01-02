// Yerel kitaplık ekranı. Rafta yalnızca Kıta'da açılan belgeler görünür ve adlar cihazdan çıkmaz.
// Klasör kendiliğinden taranmaz; «Klasörden aç» adımı yalnızca kullanıcının seçtiği klasörü gösterir
// ve rafa bir şey yazmaz. Metin yalnızca textContent ile yazılır.
import {
  SHELF_KEY,clearShelf,createList,deleteList,isKey,makeCopy,parseShelf,position,remember,removeBook,restoreCopy,setMember,
  type Book,type Shelf
} from './shelf-store.ts'
import {icon,drawIcons,fileIcon} from './reader-icons.ts'
import {createNotebook} from './reader-notebook.ts'
import {mountBackup} from './reader-backup.ts'
import {mountFolder} from './reader-folder.ts'
import {catalogView,mountCatalog,pruneCatalog} from './reader-catalog.ts'
import {CATALOG_KEY} from './catalog-store.ts'
import {mountStats} from './reader-stats.ts'
import {mountWords} from './reader-words.ts'
import {readQuotes} from './quote-store.ts'
import type {Target} from './notebook-store.ts'

type Api={choose:(target?:Target)=>void,open:(file:File,target?:Target)=>Promise<void>}
type Tab='recent'|'favorites'|'lists'|'notes'
/** Dahili açık adım. `from`: geri dönünce odağın gideceği denetim. */
type Step={from:string}&(
  {kind:'book',key:string}|{kind:'info',key:string}|{kind:'remove',key:string}|
  /** `note`: not merkezinden istenen kayıt; belge rafta olmayabilir. */
  {kind:'reselect',key:string,why:string,note?:{target:Target,label:string}}|
  {kind:'list',id:string}|{kind:'drop-list',id:string}|{kind:'clear'}|{kind:'backup'}|{kind:'folder'}|
  /** `more`: başlıktaki tek menü; okuma süresi ve sözcükler buradan açılır. */
  {kind:'more'}|{kind:'stats'}|{kind:'words'})
type Without<T>=T extends unknown?Omit<T,'from'>:never

let api:Api,dialog:HTMLDialogElement|undefined,tab:Tab='recent',steps:Step[]=[]
// Son açılan belge yalnızca bu oturumda, bellekte tutulur.
let memory:{key:string,file:File}|undefined
let ticket=0,busy=false,saving=''
// Yedekleme veya klasör görünümü açıkken dolu; görünümden her çıkışta çağrılır.
let unmount:(()=>void)|undefined,mounted:Step|undefined
const release=()=>{const done=unmount;unmount=mounted=undefined;done?.()}
const notebook=createNotebook((target,label)=>void resume(target.key,{target,label}))

const load=():Shelf=>{try{return parseShelf(localStorage.getItem(SHELF_KEY))}catch{return parseShelf(null)}}
function change(edit:(shelf:Shelf)=>void){
  const shelf=load()
  edit(shelf)
  try{localStorage.setItem(SHELF_KEY,JSON.stringify(shelf));return true}
  catch{status('Kitaplık bu cihazda kaydedilemedi.');return false}
}
/** Rafta kalmayan belgelerin elle girilen bilgisi ve kapağı da silinir.
    Hiç bilgi girilmediyse kapak deposu açılmaz. */
function prune(){
  try{if(!localStorage.getItem(CATALOG_KEY))return}catch{return}
  pruneCatalog(load().books.map(b=>b.key))
}
const find=(key:string)=>load().books.find(b=>b.key===key)
const flag=(key:string,name:'favorite'|'offline',on:boolean)=>change(shelf=>{
  const book=shelf.books.find(b=>b.key===key)
  if(!book)return
  if(on)book[name]=true
  else delete book[name]
})

async function files<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await new Promise<IDBDatabase>((ok,fail)=>{
    const open=indexedDB.open('kita-shelf',1)
    open.onupgradeneeded=()=>{open.result.createObjectStore('files',{keyPath:'key'})}
    open.onsuccess=()=>ok(open.result)
    open.onerror=()=>fail(open.error)
  })
  try{
    return await new Promise<T>((ok,fail)=>{
      const tx=db.transaction('files',mode),request=run(tx.objectStore('files'))
      tx.oncomplete=()=>ok(request.result)
      tx.onabort=()=>fail(tx.error)
    })
  }finally{db.close()}
}

/** Açılış başarılı olunca çağrılır. `key` okuyucunun `reader-v1-…` kayıt anahtarıdır. */
export function rememberBook(file:File,key:string,count:number):void{
  if(!isKey(key))return
  memory={key,file}
  if(change(shelf=>remember(shelf,{key,name:file.name,size:file.size,type:file.type,count},Date.now())))prune()
  if(dialog?.open)draw()
}

export function showShelf(next:Api):void{
  const node=document.getElementById('docShelf') as HTMLDialogElement|null
  if(!node)return
  api=next
  if(dialog!==node){dialog=node;build(node)}
  tab='recent';steps=[];busy=false;ticket++
  release()
  notebook.reset()
  status('')
  draw()
  if(!node.open)node.showModal()
  void reconcile()
}

/** Önce dahili adımı, yoksa kitaplığı kapatır. Kitaplık kapalıysa `false`. */
export function shelfBack():boolean{
  if(!dialog?.open)return false
  const step=steps.pop()
  if(!step){dialog.close();return true}
  ticket++;busy=false
  status('')
  draw()
  focus(step.from)
  return true
}

const el=<T extends HTMLElement=HTMLElement>(id:string)=>dialog!.querySelector<T>('#'+id)!
function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}
/** `name` odak adıdır: yeniden çizimde ve geri dönüşte aynı denetim bulunur. */
function button(name:string,label:string,action:()=>void,props:Record<string,unknown>={},symbol=''){
  const made=node('button',{type:'button',onclick:action,...props},...symbol?[icon(symbol)]:[],...label?[label]:[])
  made.dataset.focus=name
  return made
}
const status=(message:string)=>{if(dialog)el('shelfStatus').textContent=message}
function focus(name:string){
  const target=Array.from(dialog!.querySelectorAll<HTMLElement>('[data-focus]')).find(n=>n.dataset.focus===name&&!n.hidden&&!(n as HTMLButtonElement).disabled)
  ;(target??el('shelfTitle')).focus()
}
function push(step:Without<Step>){
  const from=(document.activeElement as HTMLElement|null)?.dataset.focus??''
  steps.push({...step,from} as Step)
  status('')
  draw()
  // Onay adımlarında odak güvenli seçenekte başlar.
  // Liste adımında arama çubuğu değil ilk belge odaklanır.
  const first=(selector:string)=>el('shelfBody').querySelector<HTMLElement>(selector)
  ;(first('#shelfCancel')??first('.shelf-go')??first('button:not([hidden])')??el('shelfTitle')).focus()
}

function build(root:HTMLDialogElement){
  root.replaceChildren(
    node('div',{className:'shelf-head'},
      button('back','',()=>void shelfBack(),{id:'shelfBack',ariaLabel:'Geri',title:'Geri'},'arrow-left'),
      node('h2',{id:'shelfTitle',tabIndex:-1}),
      button('more-menu','',()=>push({kind:'more'}),{id:'shelfMore',ariaLabel:'Diğer: Okuma süresi ve Sözcükler',title:'Diğer'},'ellipsis'),
      button('close','',()=>root.close(),{id:'shelfClose',ariaLabel:'Kitaplığı kapat',title:'Kapat'},'x')),
    node('div',{id:'shelfTop'},
      node('div',{id:'shelfOpeners'},
        button('choose','Dosya aç',()=>{root.close();api.choose()},{id:'shelfChoose',autofocus:true},'folder-open'),
        button('folder','Klasörden aç',()=>push({kind:'folder'}),{id:'shelfFolderOpen'},'folder-search')),
      node('div',{className:'shelf-tabs',role:'group',ariaLabel:'Kitaplık bölümü'},
        ...([['recent','shelfTabRecent','Son okunanlar'],['favorites','shelfTabFavorites','Favoriler'],['lists','shelfTabLists','Listeler'],['notes','shelfTabNotes','Notlar']] as const)
          .map(([value,id,label])=>{
            const made=button(id,label,()=>{tab=value;status('');draw()},{id})
            made.dataset.tab=value
            return made
          }))),
    node('p',{id:'shelfStatus',role:'status'}),
    node('div',{id:'shelfBody'}),
    node('div',{id:'shelfFoot'},
      node('p',{},'Rafta yalnızca Kıta’da açtığın belgeler görünür. Klasör kendiliğinden taranmaz; adlar bu cihazda kalır.'),
      button('backup','Yedekleme',()=>push({kind:'backup'}),{id:'shelfBackupOpen'},'archive'),
      button('clear','Geçmişi temizle',()=>push({kind:'clear'}),{id:'shelfClear'})))
  root.addEventListener('keydown',e=>{
    // Ana ekranın ok kısayolları kitaplığın arkasında sayfa çevirmesin.
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')e.stopPropagation()
    if(e.key!=='Escape')return
    e.preventDefault();e.stopPropagation()
    shelfBack()
  })
  // İçerideki dosya seçiciden vazgeçmek de `cancel` yayar; yalnızca dialogun kendisi geri adımdır.
  root.addEventListener('cancel',e=>{if(e.target!==root)return;e.preventDefault();shelfBack()})
  root.addEventListener('close',()=>{if(!root.open){steps=[];busy=false;ticket++;release()}})
}

const extensionOf=(name:string)=>name.split('.').pop()!.toLowerCase()
function summary(book:Book){
  let raw:string|null=null
  try{raw=localStorage.getItem(book.key)}catch{}
  const quoted=readQuotes(book.key).length
  return position(raw,book.count)+(quoted?' · '+quoted+' alıntı':'')
}
const where=(book:Book)=>memory?.key===book.key?'Bu oturumda hazır':book.offline?'Bu cihazda saklı':'Devam için yeniden seçilir'

function row(book:Book,listId?:string){
  const go=button('go:'+book.key,'',()=>void resume(book.key),{className:'shelf-go'},fileIcon(extensionOf(book.name)))
  go.append(node('span',{},
    node('bdi',{title:book.name},book.name),
    node('small',{},summary(book)),
    node('small',{className:'shelf-where'},where(book))))
  const second=listId===undefined?
    button('star:'+book.key,'',()=>{flag(book.key,'favorite',!book.favorite);draw()},
      {className:'shelf-star',ariaPressed:String(!!book.favorite),ariaLabel:'Favori: '+book.name,title:'Favori'},'star'):
    button('unlist:'+book.key,'',()=>{change(s=>setMember(s,listId,book.key,false));draw();status('Listeden çıkarıldı.');focus('title')},
      {className:'shelf-unlist',ariaLabel:'Listeden çıkar: '+book.name,title:'Listeden çıkar'},'x')
  const item=node('li',{className:'shelf-item'},go,second,
    button('more:'+book.key,'',()=>push({kind:'book',key:book.key}),
      {className:'shelf-more',ariaLabel:'Seçenekler: '+book.name,title:'Seçenekler'},'ellipsis-vertical'))
  item.dataset.key=book.key
  return item
}
const rows=(books:Book[],empty:string,listId?:string)=>books.length?
  node('ul',{id:'shelfBooks',className:'shelf-items'},...books.map(b=>row(b,listId))):
  node('p',{className:'shelf-empty'},empty)

/** Liste oluşturma; belge adımında yeni liste o belgeye de atanır. */
function listForm(key?:string){
  const name=node('input',{id:'shelfListName',maxLength:60,placeholder:'Yeni liste adı',ariaLabel:'Yeni liste adı',autocomplete:'off'})
  name.dataset.focus='list-name'
  const form=document.createElement('form')
  form.id='shelfListForm'
  form.append(name,node('button',{id:'shelfListCreate'},icon('plus'),'Oluştur'))
  form.onsubmit=e=>{
    e.preventDefault()
    if(!name.value.trim()){status('Liste için bir ad yaz.');name.focus();return}
    let made=false
    const stored=change(shelf=>{
      const list=createList(shelf,name.value,crypto.randomUUID())
      if(list&&key)setMember(shelf,list.id,key,true)
      made=!!list
    })
    if(!stored)return
    name.value=''
    draw()
    status(made?'Liste hazır.':'Liste sınırına ulaşıldı.')
  }
  return form
}

function bookStep(book:Book,shelf:Shelf){
  const assign=node('fieldset',{id:'shelfAssign'},node('legend',{},'Listeler'))
  for(const list of shelf.lists){
    const box=node('input',{type:'checkbox',className:'shelf-assign',checked:list.keys.includes(book.key)})
    box.dataset.list=list.id;box.dataset.focus='assign:'+list.id
    box.onchange=()=>{change(s=>setMember(s,list.id,book.key,box.checked));draw()}
    assign.append(node('label',{},box,node('bdi',{},list.name)))
  }
  assign.append(listForm(book.key))
  const offline=node('div',{className:'shelf-offline'})
  if(book.offline)offline.append(
    node('p',{},'Bu cihazda bir kopyası saklı.'),
    button('offline-delete','Çevrimdışı kopyayı sil',()=>void dropCopy(book.key),{id:'shelfOfflineDelete'},'trash'))
  else if(memory?.key===book.key)offline.append(
    node('p',{},'Kopya varsayılan olarak saklanmaz. Saklarsan dosyanın içeriği yalnızca bu cihazda tutulur.'),
    button('offline-save',saving===book.key?'Kaydediliyor…':'Bu cihazda çevrimdışı sakla',()=>void saveCopy(book.key),
      {id:'shelfOfflineSave',disabled:!!saving},'hard-drive-download'))
  else offline.append(node('p',{},'Çevrimdışı saklamak için önce bu belgeyi aç.'))
  return [
    node('p',{className:'shelf-title'},node('bdi',{},book.name)),
    node('p',{},summary(book)),
    button('resume','Devam et',()=>void resume(book.key),{id:'shelfResume'},fileIcon(extensionOf(book.name))),
    button('favorite',book.favorite?'Favorilerden çıkar':'Favorilere ekle',()=>{flag(book.key,'favorite',!book.favorite);draw()},
      {id:'shelfFavorite',ariaPressed:String(!!book.favorite)},'star'),
    button('info','Bilgi ve kapak',()=>push({kind:'info',key:book.key}),{id:'shelfInfo'},'image'),
    assign,offline,
    button('remove','Raftan kaldır',()=>push({kind:'remove',key:book.key}),{id:'shelfRemove'},'trash'),
  ]
}

const cancel=()=>button('cancel','Vazgeç',()=>void shelfBack(),{id:'shelfCancel'})
const accept=(label:string,action:()=>void)=>button('confirm',label,action,{id:'shelfConfirm',className:'shelf-danger'})
function entry(id:string,label:string,hint:string,symbol:string,action:()=>void){
  const made=button(id,'',action,{id,className:'shelf-list'},symbol)
  made.append(node('span',{},node('bdi',{},label),node('small',{},hint)))
  return node('li',{className:'shelf-item'},made)
}
/** Arama, görünüm ve seri sırası katalog modülünde; satırlar burada çizilir. */
const catalog=(books:Book[],empty:string,listId?:string)=>catalogView(books,shown=>rows(shown,empty,listId))

function content(shelf:Shelf,step:Step|undefined):[string,Node[]]{
  const books=[...shelf.books].sort((a,b)=>b.opened-a.opened)
  if(!step){
    if(tab==='notes')return ['Kitaplık',notebook.refresh(shelf)]
    if(tab==='recent')return ['Kitaplık',[catalog(books,'Henüz belge yok. Kıta’da açtığın dosyalar burada görünür.')]]
    if(tab==='favorites')return ['Kitaplık',[catalog(books.filter(b=>b.favorite),'Favori yok. Bir belgenin yıldızına dokun.')]]
    const lists=shelf.lists.map(list=>node('li',{className:'shelf-item'},
      button('list:'+list.id,'',()=>push({kind:'list',id:list.id}),{className:'shelf-list'},'list')))
    lists.forEach((item,i)=>item.querySelector('button')!.append(
      node('span',{},node('bdi',{},shelf.lists[i].name),node('small',{},shelf.lists[i].keys.length+' belge'))))
    return ['Kitaplık',[listForm(),lists.length?node('ul',{id:'shelfListItems',className:'shelf-items'},...lists):
      node('p',{className:'shelf-empty'},'Henüz liste yok. Okuma sırası veya bir konu için liste oluştur.')]]
  }
  if(step.kind==='list'){
    const list=shelf.lists.find(l=>l.id===step.id)!
    const members=list.keys.flatMap(key=>shelf.books.filter(b=>b.key===key))
    return [list.name,[catalog(members,'Bu liste boş. Bir belgenin seçeneklerinden ekleyebilirsin.',list.id),
      button('list-delete','Listeyi sil',()=>push({kind:'drop-list',id:list.id}),{id:'shelfListDelete'},'trash')]]
  }
  if(step.kind==='drop-list'){
    const list=shelf.lists.find(l=>l.id===step.id)!
    return ['Listeyi sil',[node('p',{},node('bdi',{},list.name),' listesi silinecek. Belgeler rafta kalır.'),
      accept('Listeyi sil',()=>{
        change(s=>deleteList(s,list.id))
        steps=steps.filter(s=>!('id' in s)||s.id!==list.id)
        draw();status('Liste silindi.');focus('title')
      }),cancel()]]
  }
  if(step.kind==='clear'){
    const all=button('confirm-all','Listeleri de sil',()=>void clear(true),{id:'shelfConfirmAll',className:'shelf-danger'})
    return ['Geçmişi temizle',[
      node('p',{},'Raftaki belge adları, favoriler, liste üyelikleri, elle girdiğin yazar ve seri bilgileri, kapaklar ve çevrimdışı kopyalar silinir.'),
      node('p',{},'Okuma konumları, ayraçlar, notlar ve alıntılar durur. Onları belge açıkken belge menüsünden silebilirsin.'),
      node('p',{},'Sözcükler ve okuma süresi de durur; kendi ekranlarından silinir.'),
      accept('Geçmişi temizle',()=>void clear(false)),...shelf.lists.length?[all]:[],cancel()]]
  }
  if(step.kind==='backup')return ['Yedekleme',[node('div',{id:'shelfBackup'})]]
  if(step.kind==='folder')return ['Klasörden aç',[node('div',{id:'shelfFolder'})]]
  if(step.kind==='more')return ['Diğer',[node('ul',{className:'shelf-items'},
    entry('shelfStatsOpen','Okuma süresi','İsteğe bağlı kayıt; yalnızca bu cihazda.','clock',()=>push({kind:'stats'})),
    entry('shelfWordsOpen','Sözcükler','Deftere eklediklerin; anlam, tekrar ve kaynak sayfa.','book-a',()=>push({kind:'words'})))]]
  if(step.kind==='stats')return ['Okuma süresi',[node('div',{id:'shelfStats'})]]
  if(step.kind==='words')return ['Sözcükler',[node('div',{id:'shelfWords'})]]
  if(step.kind==='reselect'&&step.note){
    const {target,label}=step.note
    return ['Belgeyi seç',[
      node('p',{className:'shelf-title'},node('bdi',{},label)),
      node('p',{},step.why),
      node('p',{},'Sayfa '+(target.page+1)+' kaydına yalnızca bu belgenin kendisinde göz atılır; dosya içeriğinden tanınır. Başka bir dosya seçersen o, kendi kaldığın yerinde açılır.'),
      button('reselect','Dosyayı seç',()=>{dialog!.close();api.choose(target)},{id:'shelfReselect'},'folder-open'),cancel()]]
  }
  const book=shelf.books.find(b=>b.key===step.key)!
  if(step.kind==='book')return ['Belge seçenekleri',bookStep(book,shelf)]
  if(step.kind==='info')return ['Bilgi ve kapak',[node('div',{id:'shelfCatalog'})]]
  if(step.kind==='remove')return ['Raftan kaldır',[
    node('p',{},node('bdi',{},book.name),' raftan kaldırılacak. Favori, liste üyeliği, yazar ve seri bilgisi, kapak ve varsa çevrimdışı kopya silinir.'),
    node('p',{},'Okuma konumu, ayraçlar, notlar ve alıntılar durur.'),
    accept('Raftan kaldır',()=>void remove(book.key)),cancel()]]
  return ['Yeniden seç',[
    node('p',{className:'shelf-title'},node('bdi',{},book.name)),
    node('p',{},step.why),
    node('p',{},'Aynı dosyayı seçersen kaldığın yer ve notların içeriğinden tanınır. Başka bir dosya seçersen o ayrı belge olarak açılır.'),
    button('reselect','Yeniden seç',()=>{dialog!.close();api.choose()},{id:'shelfReselect'},'folder-open'),cancel()]]
}

function draw(){
  const shelf=load()
  // Kaybolan belge veya listeye ait adımlar düşer. Not kaydının belgesi rafta olmayabilir.
  steps=steps.filter(s=>s.kind==='reselect'&&s.note?true:
    'key' in s?shelf.books.some(b=>b.key===s.key):'id' in s?shelf.lists.some(l=>l.id===s.id):true)
  const step=steps.at(-1),active=(document.activeElement as HTMLElement|null)?.dataset.focus
  // Açık yedekleme veya klasör görünümü yeniden kurulmaz; içindeki seçim, adım ve ileti kalır.
  if(step&&step===mounted)return
  release()
  const [title,body]=content(shelf,step)
  el('shelfTitle').textContent=title
  el('shelfTitle').dataset.focus='title'
  // Yedekleme görünümü kendi Geri düğmesini getirir; iki tane gösterilmez.
  el('shelfBack').hidden=!step||step.kind==='backup'
  el('shelfMore').hidden=!!step
  el('shelfTop').hidden=!!step
  el('shelfFoot').hidden=!!step
  // Not merkezinde yer aramaya ve sonuçlara kalır.
  const noting=!step&&tab==='notes'
  el('shelfOpeners').hidden=noting
  el('shelfFoot').querySelector('p')!.hidden=noting
  el('shelfClear').hidden=noting||!shelf.books.length&&!shelf.lists.length
  for(const n of dialog!.querySelectorAll<HTMLElement>('[data-tab]'))n.ariaPressed=String(n.dataset.tab===tab)
  const view=step?step.kind+('key' in step?step.key:'id' in step?step.id:''):tab
  const holder=el('shelfBody'),kept=holder.dataset.view===view?holder.scrollTop:0
  const lost=holder.contains(document.activeElement)
  holder.replaceChildren(...body)
  holder.dataset.view=view
  holder.scrollTop=kept
  drawIcons()
  if(lost&&active)focus(active)
  if(step?.kind==='backup'){
    mounted=step
    unmount=mountBackup(body[0] as HTMLElement,{
      close:()=>{if(steps.at(-1)?.kind==='backup')shelfBack()},
      // İçe aktarılan raf kaydı cihazdaki kopyalarla yeniden eşitlenir.
      changed:()=>void reconcile()
    })
  }
  if(step?.kind==='info'){
    mounted=step
    let live=true
    const book=shelf.books.find(b=>b.key===step.key)!
    const dispose=mountCatalog(body[0] as HTMLElement,book,memory?.key===book.key?memory.file:undefined,()=>{
      // Geç biten kayıt başka bir adımı kapatmaz.
      if(!live||steps.at(-1)!==step)return
      shelfBack()
      status('Bilgiler kaydedildi.')
    })
    unmount=()=>{live=false;dispose()}
  }
  if(step?.kind==='stats'){
    mounted=step
    unmount=mountStats(body[0] as HTMLElement,shelf)
  }
  if(step?.kind==='words'){
    mounted=step
    // Kaynağa gitmek not merkeziyle aynı yoldan: konum ve müzik yerinde kalan bir göz atma.
    unmount=mountWords(body[0] as HTMLElement,shelf,(target,label)=>void resume(target.key,{target,label}))
  }
  if(step?.kind==='folder'){
    mounted=step
    let live=true
    const dispose=mountFolder(body[0] as HTMLElement,async file=>{
      // Geri, Escape veya kapatma sonrasında geç gelen dosya açılmaz.
      if(!live||!dialog?.open)return
      release()
      dialog.close()
      try{await api.open(file)}
      catch{showShelf(api);status('Belge açılamadı. Dosyayı yeniden seç.')}
    })
    unmount=()=>{live=false;dispose()}
  }
}

const readable=async(file:File)=>{
  try{await file.slice(0,1).arrayBuffer();await file.slice(-1).arrayBuffer();return true}
  catch{return false}
}
/** Bellekteki veya cihazdaki dosyayla okuyucuyu açar; ikisi de yoksa yeniden seçim ister.
    `note` verilirse belge açılınca o kayda göz atılır. */
async function resume(key:string,note?:{target:Target,label:string}){
  const book=find(key)
  if(busy||!book&&!note)return
  busy=true
  const run=++ticket
  status('Belge hazırlanıyor…')
  let file=memory?.key===key?memory.file:undefined,why='Bu belgenin kopyası Kıta’da saklanmıyor.'
  if(file&&!await readable(file)){
    memory=undefined;file=undefined
    why='Dosyaya artık erişilemiyor; taşınmış, silinmiş veya değişmiş olabilir.'
  }
  if(!file&&book?.offline){
    try{
      file=await restoreCopy(await files('readonly',s=>s.get(key)),key)
      if(!file){
        await files('readwrite',s=>s.delete(key))
        flag(key,'offline',false)
        why='Cihazdaki kopya eksik veya bozuk olduğu için silindi.'
      }
    }catch{why='Cihazdaki kopya şu anda okunamıyor.'}
  }
  // Beklerken geri dönüldüyse veya kitaplık kapandıysa belge açılmaz.
  if(run!==ticket||!dialog?.open)return
  busy=false
  if(!file){push({kind:'reselect',key,why,note});return}
  status('')
  memory={key,file}
  dialog.close()
  try{await api.open(file,note?.target)}
  catch{showShelf(api);status('Belge açılamadı. Dosyayı yeniden seç.')}
}

async function saveCopy(key:string){
  const file=memory?.key===key?memory.file:undefined
  if(!file||saving)return
  saving=key
  draw()
  status('Kopya kaydediliyor…')
  let message='Kopya bu cihaza kaydedildi.'
  try{
    const copy=await makeCopy(file,key)
    await files('readwrite',s=>s.put(copy))
    // Kayıt sürerken raftan kaldırıldıysa kopya bırakılmaz.
    const listed=!!find(key)
    if(!listed||!flag(key,'offline',true)){
      await files('readwrite',s=>s.delete(key))
      message=listed?'Kopya kaydedilemedi.':''
    }
  }catch(e){
    message=(e as {name?:string}|null)?.name==='QuotaExceededError'?
      'Cihazda yeterli alan yok; kopya kaydedilmedi.':'Kopya kaydedilemedi.'
  }
  saving=''
  if(!dialog?.open)return
  draw()
  status(message)
  if(document.activeElement===document.body||document.activeElement===dialog)focus('title')
}

async function dropCopy(key:string){
  try{await files('readwrite',s=>s.delete(key))}
  catch{status('Kopya silinemedi. Yeniden dene.');return}
  flag(key,'offline',false)
  draw()
  status('Çevrimdışı kopya silindi.')
  focus('title')
}

async function remove(key:string){
  const offline=find(key)?.offline
  try{await files('readwrite',s=>s.delete(key))}
  catch{if(offline){status('Çevrimdışı kopya silinemedi; belge rafta bırakıldı.');return}}
  if(!change(shelf=>removeBook(shelf,key)))return
  prune()
  if(memory?.key===key)memory=undefined
  steps=steps.filter(s=>!('key' in s)||s.key!==key)
  draw()
  status('Raftan kaldırıldı. Konum, notlar ve alıntılar duruyor.')
  focus('title')
}

async function clear(lists:boolean){
  try{await files('readwrite',s=>s.clear())}
  catch{if(load().books.some(b=>b.offline)){status('Çevrimdışı kopyalar silinemedi; geçmiş temizlenmedi.');return}}
  if(!change(shelf=>clearShelf(shelf,lists)))return
  prune()
  memory=undefined;steps=[]
  draw()
  status('Geçmiş temizlendi. Konumlar, notlar ve alıntılar duruyor.')
  focus('title')
}

/** Cihazdaki kopyalarla raf kaydını eşitler. Kayıtsız kalan kopya görünür olur ki silinebilsin. */
async function reconcile(){
  try{
    let changed=false
    for(const key of await files('readonly',s=>s.getAllKeys())){
      if(typeof key!=='string'||find(key))continue
      const copy=await files('readonly',s=>s.get(key))
      if(!copy)continue
      if(!isKey(key)||typeof copy.name!=='string'||!copy.name)await files('readwrite',s=>s.delete(key))
      else changed=change(shelf=>remember(shelf,{key,name:copy.name,size:copy.size,type:copy.type,count:0},0))||changed
    }
    const stored=new Set(await files('readonly',s=>s.getAllKeys()))
    const stale=load().books.some(b=>b.key!==saving&&!!b.offline!==stored.has(b.key))
    if(stale)change(shelf=>{
      for(const book of shelf.books){
        if(book.key===saving)continue
        if(stored.has(book.key))book.offline=true
        else delete book.offline
      }
    })
    if(changed||stale)prune()
    // Değişiklik yoksa yeniden çizilmez; yazılan liste adı ve odak bozulmaz.
    if((changed||stale)&&dialog?.open)draw()
  }catch{/* IndexedDB yoksa raf yine çalışır; saklama istendiğinde hata gösterilir. */}
}
