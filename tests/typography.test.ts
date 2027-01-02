// Yazı ve paragraf ayarları: doğrulama, depolama hataları ve tercih yarışları. Sahte depo ve DOM.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  FONT_KEY,FONT_LIMIT,PREFS_KEY,checkFont,createFontKeeper,parsePrefs,type Face,type FontDb,type FontRecord
} from '../app/typography-store.ts'
import {createTypography} from '../app/reader-typography.ts'

/** İmzası geçerli, içeriği sentetik yazı tipi başlığı. */
function font(tag=0x00010000,size=64){
  const data=new ArrayBuffer(size),view=new DataView(data)
  view.setUint32(0,tag);view.setUint16(4,1);view.setUint32(8,size)
  return data
}
const file=(name='yazi.ttf',data=font(),size=data.byteLength)=>({name,size,arrayBuffer:async()=>data})
const named=(name:string)=>Object.assign(Error(name),{name})
const gate=()=>{let open!:()=>void;const wait=new Promise<void>(resolve=>{open=resolve});return {wait,open}}

function setup(preference:string|null='serif',saved?:FontRecord){
  const values=new Map<string,string>(preference===null?[]:[[FONT_KEY,preference]])
  const state={record:saved,selected:preference==='custom'?'serif':preference??'serif',installed:'',name:'',stored:false,
    message:'',full:false,closed:false,blocked:false,broken:false,loading:undefined as Promise<void>|undefined,
    layouts:0,depth:0,faces:new Set<string>()}
  const db:FontDb={
    async get(){if(state.closed)throw named('InvalidStateError');return state.record},
    async put(record){if(state.closed)throw named('InvalidStateError');if(state.full)throw named('QuotaExceededError');state.record=record},
    async delete(){if(state.closed)throw named('InvalidStateError');state.record=undefined}
  }
  const storage={
    getItem:(key:string)=>values.get(key)??null,
    setItem:(key:string,value:string)=>{if(state.blocked)throw named('SecurityError');values.set(key,value)}
  }
  const inside=()=>assert.equal(state.depth,1,'görünür değişiklik before/after arasında olmalı')
  const keeper=createFontKeeper({
    storage:()=>storage,db,
    async load(_data,family):Promise<Face>{
      await state.loading
      if(state.broken)throw named('SyntaxError')
      state.faces.add(family)
      return {family,dispose:()=>{state.faces.delete(family)}}
    },
    view:{
      selected:()=>state.selected,fallback:()=>'serif',
      install(face){if(state.selected==='custom')inside();state.installed=face?.family??''},
      select(value){inside();state.selected=value},
      state(stored,name){state.stored=stored;state.name=name},
      notify(message){state.message=message},
      before(){state.depth++},after(){state.depth--;state.layouts++}
    }
  })
  return {keeper,state,values}
}

test('paragraph preferences fall back to defaults for hostile data',()=>{
  const clean={align:'default',spacing:'default',indent:'none',hyphen:'off'}
  for(const raw of [null,'','{','null','7','[]','{"align":"center","indent":7}'])assert.deepEqual(parsePrefs(raw),clean)
  assert.deepEqual(parsePrefs('{"align":"justify","spacing":"wide","indent":"small","hyphen":"en","x":1}'),
    {align:'justify',spacing:'wide',indent:'small',hyphen:'en'})
})
test('font extension, size and signature are checked',()=>{
  for(const [name,tag] of [['a.ttf',0x00010000],['a.OTF',0x4f54544f],['a.woff',0x774f4646],['a.woff2',0x774f4632]] as const)
    checkFont(name,font(tag))
  assert.throws(()=>checkFont('a.zip',font()),/TTF/)
  assert.throws(()=>checkFont('a.ttf',new ArrayBuffer(FONT_LIMIT+1)),/10 MB/)
  assert.throws(()=>checkFont('a.ttf',new ArrayBuffer(8)),/bozuk/)
  assert.throws(()=>checkFont('a.ttf',font(0x504b0304)),/bozuk/)
  assert.throws(()=>checkFont('a.ttf',font(0x74746366)),/bozuk/)
  assert.throws(()=>checkFont('a.woff2',font(0x774f4632).slice(0,50)),/bozuk/)
})
test('a chosen font is stored, selected, replaced and removed',async()=>{
  const {keeper,state,values}=setup()
  await keeper.choose(file('bir.ttf'))
  assert.equal(values.get(FONT_KEY),'custom')
  assert.equal(state.selected,'custom')
  assert.equal(state.name,'bir.ttf')
  assert.equal(state.record?.name,'bir.ttf')
  const first=keeper.id()
  await keeper.choose(file('iki.otf',font(0x4f54544f)))
  assert.notEqual(keeper.id(),first)
  assert.deepEqual([...state.faces],['kita-custom-'+keeper.id()])
  assert.equal(state.installed,'kita-custom-'+keeper.id())
  await keeper.remove()
  assert.equal(values.get(FONT_KEY),'serif')
  assert.equal(state.selected,'serif')
  assert.equal(state.record,undefined)
  assert.equal(state.installed,'')
  assert.equal(state.stored,false)
  assert.equal(state.faces.size,0)
  assert.equal(state.layouts,3)
})
test('bad file, full quota and closed storage keep the previous choice',async()=>{
  const {keeper,state,values}=setup()
  await keeper.choose(file('eski.ttf'))
  const id=keeper.id(),record=state.record
  const unchanged=(message:RegExp)=>{
    assert.match(state.message,message)
    assert.equal(keeper.id(),id)
    assert.equal(state.record,record)
    assert.equal(state.selected,'custom')
    assert.equal(values.get(FONT_KEY),'custom')
    assert.deepEqual([...state.faces],['kita-custom-'+id])
    assert.equal(state.layouts,1)
  }
  await keeper.choose(file('bozuk.ttf',new ArrayBuffer(64)));unchanged(/bozuk/)
  await keeper.choose(file('dev.ttf',font(),FONT_LIMIT+1));unchanged(/10 MB/)
  state.broken=true;await keeper.choose(file());unchanged(/açılamadı/);state.broken=false
  state.full=true;await keeper.choose(file());unchanged(/yer yok/);state.full=false
  state.closed=true;await keeper.choose(file());unchanged(/saklanamadı/)
  await keeper.remove();unchanged(/kaldırılamadı/);state.closed=false
  state.blocked=true;await keeper.choose(file());unchanged(/saklanamadı/)
  await keeper.remove();unchanged(/kaldırılamadı/)
})
test('restore applies the stored font only while it is still preferred',async()=>{
  const saved={id:'abc',name:'kayitli.ttf',data:font()}
  const wanted=setup('custom',saved)
  await wanted.keeper.restore()
  assert.equal(wanted.state.selected,'custom')
  assert.equal(wanted.state.layouts,1)
  wanted.keeper.adopt()
  assert.equal(wanted.state.layouts,1,'seçiliyken yeniden çizim istenmez')

  const changed=setup('custom',saved),slow=gate()
  changed.state.loading=slow.wait
  const done=changed.keeper.restore()
  changed.values.set(FONT_KEY,'sans');changed.state.selected='sans'
  slow.open();await done
  assert.equal(changed.state.selected,'sans')
  assert.equal(changed.state.installed,'kita-custom-abc','seçenek listede durur')
  assert.equal(changed.state.layouts,0)
})
test('unreadable stored font or storage leaves the preference alone',async()=>{
  const broken=setup('custom',{id:'x',name:'kayitli.ttf',data:new ArrayBuffer(64)})
  await broken.keeper.restore()
  assert.equal(broken.values.get(FONT_KEY),'custom')
  assert.equal(broken.state.installed,'')
  assert.equal(broken.state.stored,true,'bozuk kayıt kaldırılabilir')
  await broken.keeper.remove()
  assert.equal(broken.values.get(FONT_KEY),'serif')
  assert.equal(broken.state.record,undefined)
  assert.equal(broken.state.layouts,0)

  const closed=setup('custom')
  closed.state.closed=true
  await closed.keeper.restore()
  assert.equal(closed.values.get(FONT_KEY),'custom')
  assert.match(closed.state.message,/depolaması/)
})
test('a later pick wins and a font chosen from the list during loading is kept',async()=>{
  const {keeper,state,values}=setup('custom',{id:'old',name:'eski.ttf',data:font()}),slow=gate()
  state.loading=slow.wait
  const jobs=[keeper.restore(),keeper.choose(file('bir.ttf')),keeper.choose(file('iki.ttf'))]
  slow.open();await Promise.all(jobs)
  assert.equal(state.name,'iki.ttf')
  assert.equal(state.record?.name,'iki.ttf')
  assert.equal(state.selected,'custom')
  assert.equal(state.faces.size,1)

  const other=setup(),wait=gate()
  other.state.loading=wait.wait
  const done=other.keeper.choose(file())
  other.values.set(FONT_KEY,'mono');other.state.selected='mono'
  wait.open();await done
  assert.equal(other.values.get(FONT_KEY),'mono')
  assert.equal(other.state.selected,'mono')
  assert.equal(other.state.record?.name,'yazi.ttf')
  assert.equal(other.state.layouts,0)
})

/** `createTypography` için gereken kadar DOM. Öğeler istendikçe oluşur. */
function fakeElement(){
  const listeners:Record<string,(e:unknown)=>void>={},attributes:Record<string,string>={}
  return {value:'',textContent:'',innerHTML:'',hidden:false,dataset:{} as Record<string,string>,listeners,attributes,
    onchange:undefined as undefined|(()=>void),onclick:undefined as undefined|(()=>void),
    addEventListener:(type:string,handler:(e:unknown)=>void)=>{listeners[type]=handler},
    setAttribute:(name:string,value:string)=>{attributes[name]=value},
    removeAttribute:(name:string)=>{delete attributes[name]}}
}
test('controls apply attributes, relayout once and stay put when storage is closed',async()=>{
  const values=new Map<string,string>(),elements=new Map<string,ReturnType<typeof fakeElement>>()
  const find=(id:string)=>elements.get(id)??elements.set(id,fakeElement()).get(id)!
  let blocked=false,layouts=0
  Object.assign(globalThis,{
    CSS:{supports:()=>true},
    localStorage:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{if(blocked)throw named('QuotaExceededError');values.set(k,v)}},
    indexedDB:{open:()=>{throw named('SecurityError')}}
  })
  const root={...fakeElement(),querySelector:find}
  const dialog={...fakeElement(),querySelector:find,style:{setProperty(){},removeProperty(){}}}
  const select=fakeElement()
  select.value='serif'
  const typography=createTypography({root,dialog,font:select,before:()=>{},after:()=>{layouts++}} as any)
  for(const id of ['typeDetails','typeFile','typeRemove','typeAlign','typeSpacing','typeIndent','typeHyphen','typeReset'])
    assert(root.innerHTML.includes('id="'+id+'"'),id)
  assert(!/<details[^>]*\sopen/.test(root.innerHTML))
  const plain=typography.signature()
  const align=find('#typeAlign'),hyphen=find('#typeHyphen')
  align.value='justify';align.onchange!()
  hyphen.value='en';hyphen.onchange!()
  assert.equal(dialog.dataset.typeAlign,'justify')
  assert.equal(find('#docPage').attributes.lang,'en')
  assert.equal(layouts,2)
  assert.notEqual(typography.signature(),plain)
  typography.sync()
  assert.equal(layouts,2,'değişiklik yoksa yeniden çizim yok')
  blocked=true
  align.value='left';align.onchange!()
  assert.equal(align.value,'justify')
  assert.equal(dialog.dataset.typeAlign,'justify')
  assert.equal(layouts,2)
  blocked=false
  find('#typeReset').onclick!()
  assert.equal(typography.signature(),plain)
  assert.equal('typeAlign' in dialog.dataset,false)
  assert.equal('lang' in find('#docPage').attributes,false)
  assert.equal(values.get(PREFS_KEY),JSON.stringify(parsePrefs(null)))
  let stopped=false
  find('#typeFile').listeners.cancel({stopPropagation:()=>{stopped=true}})
  assert(stopped,'dosya seçicisini kapatmak okuyucu panelini kapatmamalı')
})
test('font styling never targets code, tables or page images',()=>{
  const css=readFileSync(new URL('../app/reader-typography.css',import.meta.url),'utf8')
  for(const line of css.split('\n'))if(/\{(text-align|text-indent|margin-block|-webkit-hyphens:auto)/.test(line)&&line.includes('#docPage')){
    assert(line.includes(':not(.graphic)'),line)
    assert(line.includes('table,pre,code'),line)
  }
})
