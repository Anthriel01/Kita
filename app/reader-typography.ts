// «Aa» görünümündeki yazı ve paragraf bölümü. Belge DOM'u ve metni değişmez; yalnızca CSS öznitelikleri.
import {
  CHOICES,PREFS_KEY,createFontKeeper,fontDb,parsePrefs,type Face,type Name,type Prefs
} from './typography-store.ts'

const LABELS:Record<Name,[string,string[]]>={
  align:['Hizalama',['Belgedeki gibi','Sola','İki yana']],
  spacing:['Paragraf aralığı',['Normal','Sık','Ferah']],
  indent:['İlk satır girintisi',['Yok','Küçük','Büyük']],
  hyphen:['Heceleme',['Kapalı','Türkçe metin','İngilizce metin']]
}
const ids:Record<Name,string>={align:'typeAlign',spacing:'typeSpacing',indent:'typeIndent',hyphen:'typeHyphen'}
const names=Object.keys(CHOICES) as Name[]
const select=(name:Name)=>'<label id="'+ids[name]+'Label">'+LABELS[name][0]+'<select id="'+ids[name]+'">'+
  CHOICES[name].map((value,i)=>'<option value="'+value+'">'+LABELS[name][1][i]+'</option>').join('')+'</select></label>'

export function createTypography(api:{
  root:HTMLElement,dialog:HTMLElement,font:HTMLSelectElement,before:()=>void,after:()=>void
}):{signature:()=>string,sync:()=>void}{
  const {root,dialog,font}=api
  root.innerHTML='<details id="typeDetails"><summary>Yazı ve paragraf</summary><div class="type-body">'+
    '<div class="type-font"><label class="type-file"><span id="typeName">Kendi yazı tipin</span>'+
    '<input type="file" id="typeFile" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" aria-describedby="typeHint"></label>'+
    '<button type="button" id="typeRemove" hidden>Yazı tipini kaldır</button></div>'+
    '<small id="typeHint">TTF, OTF, WOFF veya WOFF2 · en fazla 10 MB · yalnız bu cihazda kalır.</small>'+
    '<div class="type-grid">'+names.map(select).join('')+'</div>'+
    '<small>Aralık ve girinti yalnız paragraflı belgelerde uygulanır.</small>'+
    '<button type="button" id="typeReset">Paragraf ayarlarını sıfırla</button>'+
    '<p id="typeStatus" role="status"></p></div></details>'
  const q=<T extends HTMLElement=HTMLElement>(id:string)=>root.querySelector<T>('#'+id)!
  const file=q<HTMLInputElement>('typeFile'),remove=q<HTMLButtonElement>('typeRemove')
  const hyphenates=typeof CSS!=='undefined'&&(CSS.supports('hyphens','auto')||CSS.supports('-webkit-hyphens','auto'))
  q('typeHyphenLabel').hidden=!hyphenates
  const notify=(message:string)=>{q('typeStatus').textContent=message}
  const stored=()=>{try{return parsePrefs(localStorage.getItem(PREFS_KEY))}catch{return}}
  let prefs:Prefs=stored()??parsePrefs(null)
  /** Varsayılan değer öznitelik bırakmaz; okuyucunun kendi görünümü aynen kalır. */
  function apply(){
    for(const name of names){
      q<HTMLSelectElement>(ids[name]).value=prefs[name]
      const key='type'+name[0].toUpperCase()+name.slice(1)
      if(prefs[name]===CHOICES[name][0]||name==='hyphen'&&!hyphenates)delete dialog.dataset[key]
      else dialog.dataset[key]=prefs[name]
    }
    // Heceleme sözlüğü dile göre seçilir; belgenin dili bilinmediği için okur belirtir.
    const page=dialog.querySelector('#docPage')
    if(hyphenates&&prefs.hyphen!=='off')page?.setAttribute('lang',prefs.hyphen)
    else page?.removeAttribute('lang')
  }
  const same=(next:Prefs)=>names.every(name=>next[name]===prefs[name])
  function update(next:Prefs){
    if(same(next)){apply();return}
    try{localStorage.setItem(PREFS_KEY,JSON.stringify(next))}
    catch{apply();notify('Ayar bu cihazda kaydedilemedi. Önceki tercih korundu.');return}
    api.before()
    prefs=next
    apply()
    api.after()
    notify('')
  }
  apply()
  for(const name of names){
    const control=q<HTMLSelectElement>(ids[name])
    control.onchange=()=>update(parsePrefs(JSON.stringify({...prefs,[name]:control.value})))
  }
  q('typeReset').onclick=()=>update(parsePrefs(null))

  let option:HTMLOptionElement|undefined
  const keeper=createFontKeeper({
    storage:()=>localStorage,db:fontDb(),
    async load(data,family):Promise<Face>{
      const face=new FontFace(family,data)
      await face.load()
      document.fonts.add(face)
      return {family,dispose:()=>{document.fonts.delete(face)}}
    },
    view:{
      selected:()=>font.value,
      fallback:()=>font.dataset.default||'serif',
      install(face){
        if(!face){
          option?.remove();option=undefined
          dialog.style.removeProperty('--type-font')
          return
        }
        dialog.style.setProperty('--type-font','"'+face.family+'"')
        if(option)return
        option=font.ownerDocument.createElement('option')
        option.value='custom';option.textContent='Kişisel yazı'
        font.append(option)
      },
      select(value){font.value=value;dialog.dataset.font=value},
      state(has,name){
        remove.hidden=!has
        q('typeName').textContent=name?'Yüklü: '+name:'Kendi yazı tipin'
      },
      notify,before:()=>api.before(),after:()=>api.after()
    }
  })
  file.onchange=()=>{
    const chosen=file.files?.[0]
    // Aynı dosya yeniden seçilebilsin.
    file.value=''
    if(chosen)void keeper.choose(chosen)
  }
  // Dosya seçicisini kapatmak `cancel` yayar; okuyucu penceresine ulaşırsa paneli kapatır.
  file.addEventListener('cancel',e=>e.stopPropagation())
  remove.onclick=()=>void keeper.remove()
  void keeper.restore()

  return {
    signature:()=>[...names.map(name=>prefs[name]),font.value==='custom'?keeper.id():''].join(':'),
    sync(){
      const next=stored()
      if(next&&!same(next)){api.before();prefs=next;apply();api.after()}
      else apply()
      keeper.adopt()
    }
  }
}
