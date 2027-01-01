// Kitaplığın isteğe bağlı klasör adımı. Başlık ve Geri kitaplığa aittir.
// Dosya adları yalnızca textContent ile yazılır.
import {
  FOLDER_LIMITS,createFolderBrowser,extensionOf,filterItems,folderSource,
  type Folder,type FolderHost,type FolderItem
} from './folder-store.ts'
import {icon,drawIcons,fileIcon} from './reader-icons.ts'

function node<K extends keyof HTMLElementTagNameMap>(tag:K,props:Record<string,unknown>={},...children:(Node|string)[]){
  const made=Object.assign(document.createElement(tag),props)
  made.append(...children)
  return made as HTMLElementTagNameMap[K]
}

/** `root` içine klasör gezginini kurar. Dönen işlev adımdan çıkışta veya kapanışta çağrılır. */
export function mountFolder(root:HTMLElement,open:(file:File)=>Promise<void>):()=>void{
  const source=folderSource(window as unknown as FolderHost)
  const browser=createFolderBrowser(source,open,draw)
  let shown:Folder|undefined,rows=new Map<string,{item:HTMLLIElement,button:HTMLButtonElement}>()

  const pick=node('button',{id:'folderPick',type:'button',hidden:!source,onclick:()=>void browser.pick()},icon('folder-open'),'Klasör seç')
  const unsupported=node('p',{id:'folderUnsupported',hidden:!!source},
    'Burada klasör seçilemiyor. Belgelerini kitaplıktaki “Dosya aç” ile tek tek açabilirsin.')
  const query=node('input',{id:'folderQuery',type:'search',placeholder:'Dosya adında ara',ariaLabel:'Dosya adında ara',autocomplete:'off',oninput:filter})
  const type=node('select',{id:'folderType',ariaLabel:'Dosya türü',onchange:filter})
  const filters=node('div',{id:'folderFilters',hidden:true},query,type)
  const status=node('p',{id:'folderStatus',role:'status'})
  const limit=node('p',{id:'folderTruncated',hidden:true},
    'Klasör büyük olduğu için liste eksik olabilir. En fazla '+FOLDER_LIMITS.supported+' belge gösterilir, '+FOLDER_LIMITS.examined+' öğe incelenir.')
  const error=node('p',{id:'folderError',role:'alert'})
  const list=node('ul',{id:'folderResults',ariaLabel:'Klasördeki belgeler'})
  const holder=node('div',{className:'folder'},
    node('p',{id:'folderPrivacy'},'Yalnızca seçtiğin klasör listelenir. Alt klasörlere girilmez. Liste geçicidir. Açtığın belgeler bu cihazdaki geçmişe eklenir.'),
    pick,unsupported,filters,status,limit,error,list)

  function row(entry:FolderItem){
    const large=entry.size!==null&&entry.size>FOLDER_LIMITS.file
    const button=node('button',{type:'button',className:'folder-file',onclick:()=>void browser.openItem(entry.id)},
      icon(fileIcon(extensionOf(entry.name))),
      node('span',{},node('bdi',{title:entry.name},entry.name),...large?[node('small',{},'80 MB üstü · açılamaz')]:[]))
    const item=node('li',{},button)
    rows.set(entry.id,{item,button})
    return item
  }

  /** Satırlar klasör başına bir kez kurulur; arama yalnızca gizler. */
  function build(folder:Folder|undefined){
    shown=folder
    rows=new Map()
    query.value=''
    list.replaceChildren(...folder?.items.map(row)??[])
    const kinds=[...new Set(folder?.items.map(i=>extensionOf(i.name)))].sort()
    type.replaceChildren(...[['','Tüm türler'],...kinds.map(k=>[k,k.toLocaleUpperCase('en')])]
      .map(([value,label])=>node('option',{value},label)))
    type.value=''
    if(folder?.items.length)drawIcons()
  }

  function filter(){
    const items=browser.view.folder?.items??[]
    const matches=new Set(filterItems(items,query.value,type.value).map(i=>i.id))
    for(const [id,{item}] of rows)item.hidden=!matches.has(id)
    describe(matches.size)
  }

  function describe(count:number){
    const {picking,scanning,folder,opening}=browser.view
    const total=folder?.items.length??0
    status.textContent=opening!==undefined?'Belge hazırlanıyor…':
      picking?'Klasör bekleniyor…':
      scanning?'Dosya adları listeleniyor…':
      !folder?'':
      !total?'Bu klasörde desteklenen belge yok.':
      !count?'Aramayla eşleşen belge yok.':
      count<total?count+' / '+total+' belge':total+' belge'
  }

  function draw(){
    const {picking,scanning,folder,opening,error:failure}=browser.view
    if(folder!==shown)build(folder)
    // `disabled` odağı düşürür; yinelenen dokunuşu gezgin zaten yok sayar.
    pick.setAttribute('aria-disabled',String(picking))
    holder.setAttribute('aria-busy',String(scanning||opening!==undefined))
    filters.hidden=!folder?.items.length
    limit.hidden=!folder?.truncated
    error.textContent=failure
    for(const [id,{button}] of rows){
      button.setAttribute('aria-disabled',String(picking||opening!==undefined))
      button.setAttribute('aria-busy',String(opening===id))
    }
    filter()
  }

  root.replaceChildren(holder)
  draw()
  drawIcons()
  return ()=>{
    browser.dispose()
    // Dosya adları sayfada kalmaz.
    list.replaceChildren()
    rows.clear()
    holder.remove()
  }
}
