// PDF sayfa düzeni: ayar doğrulama, kırpma hesabı ve küçük bir sahte DOM ile sözleşme. Tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CROP_MAX,createPdfView,defaultView,isDefaultView,mapMarker,packView,parseView,resolutionFor,sliceRects,viewKey,viewWindow
} from '../app/pdf-view.ts'

const hex='ab'.repeat(32),other='cd'.repeat(32)
const key='reader-v1-'+hex,stored='pdfview-v1-'+hex
const view=(changes:object={})=>({...defaultView(),...changes})
const close=(actual:number,expected:number)=>assert(Math.abs(actual-expected)<1e-9,actual+' != '+expected)

test('settings are stored per document hash only',()=>{
  assert.equal(viewKey(key),stored)
  for(const bad of ['','reader-v1-','reader-v1-'+'g'.repeat(64),key+'0','quotes-v1-'+hex,'kitap.pdf'])assert.equal(viewKey(bad),undefined)
})
test('unreadable or hostile settings fall back safely',()=>{
  for(const raw of [null,'','{','null','7','"x"','[]','{"split":"yes","left":"9","top":null}'])
    assert.deepEqual(parseView(raw),defaultView(),String(raw))
  assert.deepEqual(parseView('{"split":true,"left":-4,"right":999,"top":7.6,"bottom":1e999,"extra":1}'),
    view({split:true,right:CROP_MAX,top:8}))
})
test('only non-default settings are packed and they round trip',()=>{
  assert.equal(packView(defaultView()),undefined)
  assert(isDefaultView(defaultView()))
  const saved=view({split:true,left:3,bottom:12})
  assert(!isDefaultView(saved))
  assert.deepEqual(parseView(packView(saved)!),saved)
})
test('the visible window keeps the aspect ratio of the remaining page',()=>{
  const box=viewWindow(1000,800,view({left:10,right:10,top:5,bottom:15}))
  close(box.width,800);close(box.height,640)
  close(box.canvasWidth,125)
  close(box.shiftX,-10);close(box.shiftY,-5)
})
test('halves cover the cropped area without gap or overlap, left first',()=>{
  const [left,right]=sliceRects(1001,700,view({split:true,left:10,right:5,top:10}))
  assert.equal(left.x,100)
  assert.equal(left.x+left.width,right.x)
  assert.equal(right.x+right.width,951)
  assert(Math.abs(left.width-right.width)<=1)
  for(const rect of [left,right]){assert.equal(rect.y,70);assert.equal(rect.height,630)}
  for(const rect of sliceRects(1,1,view({split:true})))assert(rect.width>=1&&rect.height>=1)
})
test('only landscape pages are split',()=>{
  assert.equal(sliceRects(700,1000,view({split:true})).length,1)
  assert.equal(sliceRects(900,900,view({split:true})).length,1)
  assert.equal(sliceRects(1400,1000,view({split:true})).length,2)
  // Üstten ve alttan kırpmak dikey sayfayı iki yaprağa çevirmez.
  assert.equal(sliceRects(900,1000,view({split:true,top:25,bottom:25})).length,1)
})
test('markers move to the half and height that show them',()=>{
  const split=view({split:true,left:10,right:10,top:10,bottom:10})
  assert.deepEqual(mapMarker(20,50,split,2),{part:0,top:50})
  assert.deepEqual(mapMarker(80,10,split,2),{part:1,top:0})
  assert.deepEqual(mapMarker(50,90,split,2),{part:1,top:99.9})
  assert.equal(mapMarker(2,0,split,2).top,0)
  // Yatay konum bilinmiyorsa okuma sırasındaki ilk yarı.
  assert.equal(mapMarker(NaN,30,split,2).part,0)
  assert.equal(mapMarker(80,30,split,1).part,0)
})
test('render resolution compensates for split and crop within a limit',()=>{
  assert.equal(resolutionFor(defaultView()),1)
  assert.equal(resolutionFor(view({split:true})),2)
  close(resolutionFor(view({left:10,right:10})),1.25)
  assert(resolutionFor(view({split:true,left:25,right:25}))<=4)
})

// --- Sahte DOM: modülün kullandığı kadarı. ---
class Node_{
  tag:string;children:Node_[]=[];parent?:Node_;attributes:Record<string,string>={};dataset:Record<string,string>={}
  style:Record<string,string>={};hidden=false;checked=false;open=false;value='';width=0;height=0;id='';className=''
  textContent='';type='';drawn:number[]=[];broken=false
  onchange?:()=>void;oninput?:()=>void;onclick?:()=>void
  listeners:Record<string,(event?:unknown)=>void>={}
  addEventListener(type:string,listener:(event?:unknown)=>void){this.listeners[type]=listener}
  constructor(tag:string){this.tag=tag}
  get localName(){return this.tag}
  append(...nodes:(Node_|string)[]){
    for(const node of nodes){
      if(typeof node==='string'){this.textContent+=node;continue}
      node.remove();node.parent=this;this.children.push(node)
    }
  }
  insertBefore(node:Node_,before:Node_|null){
    node.remove();node.parent=this
    const at=before?this.children.indexOf(before):-1
    this.children.splice(at<0?this.children.length:at,0,node)
  }
  remove(){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=undefined}
  setAttribute(name:string,value:string){this.attributes[name]=value;if(name==='id')this.id=value}
  getAttribute(name:string){return this.attributes[name]??null}
  focus(){}
  all():Node_[]{return this.children.flatMap(child=>[child,...child.all()])}
  matches(selector:string){
    if(selector[0]==='#')return this.id===selector.slice(1)
    if(selector[0]==='[')return 'kitaHeading' in this.dataset
    return this.tag===selector
  }
  querySelector(selector:string){return this.all().find(node=>node.matches(selector))??null}
  querySelectorAll(selector:string){return this.all().filter(node=>node.matches(selector))}
  getContext(){return canvasFails?null:{drawImage:(_:unknown,...args:number[])=>{this.drawn=args}}}
}
let canvasFails=false
const storage=new Map<string,string>()
let storageFails=false
const fail=()=>{if(storageFails)throw Error('quota')}
Object.assign(globalThis,{
  localStorage:{
    getItem:(k:string)=>{fail();return storage.get(k)??null},
    setItem:(k:string,v:string)=>{fail();storage.set(k,v)},
    removeItem:(k:string)=>{fail();storage.delete(k)}
  }
})
function setup(){
  storage.clear();storageFails=canvasFails=false
  const menu=new Node_('div'),forget=new Node_('button')
  menu.id='docMenu';forget.id='docForget';menu.append(forget)
  Object.assign(globalThis,{lucide:{createIcons(){}},document:{
    createElement:(tag:string)=>new Node_(tag),
    getElementById:(id:string)=>id==='docMenu'?menu:null
  }})
  let changes=0
  const api=createPdfView({changed:()=>changes++})
  const $=(id:string)=>menu.querySelector('#'+id)!
  return {menu,api,$,changes:()=>changes}
}
const canvas=(width:number,height:number)=>{const node=new Node_('canvas');node.width=width;node.height=height;return node}
const apply=(api:ReturnType<typeof createPdfView>,node:Node_)=>api.apply(node as unknown as HTMLElement) as unknown as Node_
const edit=(node:Node_,value:string|boolean)=>{
  if(typeof value==='boolean')node.checked=value;else node.value=value
  node.oninput?.();node.onchange?.()
}

test('the disclosure sits in the document menu before forgetting and starts hidden',()=>{
  const {menu,api,$}=setup()
  assert.deepEqual(menu.children.map(c=>c.id),['pdfView','docForget'])
  assert.equal($('pdfView').tag,'details')
  assert($('pdfView').hidden)
  api.open(key);api.visible(true)
  assert(!$('pdfView').hidden)
  api.visible(false)
  assert($('pdfView').hidden)
})
test('default settings leave the rendered page untouched',()=>{
  const {api}=setup()
  api.open(key)
  const page=canvas(1400,1000)
  assert.equal(apply(api,page),page)
  assert.equal(api.resolution(),1)
  assert.equal(api.signature(),'')
})
test('an edit is saved locally, reported once and restored on reopen',()=>{
  const {api,$,changes}=setup()
  api.open(key)
  edit($('pdfViewLeft'),'8')
  assert.equal(changes(),1)
  assert.deepEqual(parseView(storage.get(stored)!),view({left:8}))
  assert.deepEqual([...storage.keys()],[stored])
  api.close()
  assert.equal($('pdfViewLeft').value,'0')
  api.open('reader-v1-'+other)
  assert.equal($('pdfViewLeft').value,'0')
  api.open(key)
  assert.equal($('pdfViewLeft').value,'8')
  $('pdfViewReset').onclick!()
  assert.equal(changes(),2)
  assert.equal(storage.size,0)
  $('pdfViewReset').onclick!()
  assert.equal(changes(),2,'zaten varsayılanken yeniden çizim istenmez')
})
test('crop clips the same canvas and keeps heading markers once',()=>{
  const {api,$}=setup()
  api.open(key)
  edit($('pdfViewTop'),'20')
  const frame=new Node_('div'),page=canvas(1000,1000),marker=new Node_('span')
  marker.dataset.kitaHeading='a';marker.style.top='60%'
  frame.append(page,marker)
  const out=apply(api,frame)
  const parts=out.children
  assert.equal(parts.length,1)
  assert.deepEqual(parts[0].children,[page,marker])
  assert.equal(page.width,1000)
  assert.equal(parts[0].style.aspectRatio,'1000 / 800')
  assert.equal(marker.style.top,'50%')
})
test('split gives two canvases in left-first order and releases the source',()=>{
  const {api,$}=setup()
  api.open(key)
  edit($('pdfViewSplit'),true)
  const frame=new Node_('div'),page=canvas(1400,1000),marker=new Node_('span')
  page.setAttribute('aria-label','PDF · Sayfa 3')
  marker.dataset.kitaHeading='a';marker.dataset.kitaX='75';marker.style.top='40%'
  frame.append(page,marker)
  const out=apply(api,frame)
  assert.deepEqual(out.children.map(part=>part.dataset.half),['left','right'])
  const slices=out.children.map(part=>part.children[0])
  assert.deepEqual(slices.map(s=>[s.width,s.height,s.drawn[0]]),[[700,1000,0],[700,1000,700]])
  assert.deepEqual(slices.map(s=>s.getAttribute('aria-label')),['PDF · Sayfa 3 · sol yarı','PDF · Sayfa 3 · sağ yarı'])
  assert.equal(out.querySelectorAll('[data-kita-heading]').length,1)
  assert.equal(out.children[1].children[1],marker)
  assert.equal(marker.style.top,'40%')
  assert.equal(page.width,0)
  const portrait=canvas(700,1000)
  assert.equal(apply(api,portrait),portrait)
})
test('a canvas that cannot be copied is shown whole',()=>{
  const {api,$}=setup()
  api.open(key)
  edit($('pdfViewSplit'),true)
  canvasFails=true
  const page=canvas(1400,1000)
  assert.equal(apply(api,page),page)
  assert.equal(page.width,1400)
})
test('storage errors keep the setting for this session and are reported',()=>{
  const {api,$,changes}=setup()
  storageFails=true
  api.open(key)
  assert.equal(api.resolution(),1)
  edit($('pdfViewSplit'),true)
  assert.equal(changes(),1)
  assert.equal(api.resolution(),2)
  assert.match($('pdfViewStatus').textContent,/kaydedilemedi/)
})
test('forget removes the saved setting without asking for a redraw',()=>{
  const {api,$,changes}=setup()
  api.open(key)
  edit($('pdfViewSplit'),true)
  api.forget()
  assert.equal(storage.size,0)
  assert.equal($('pdfViewSplit').checked,false)
  assert.equal(changes(),1)
  const page=canvas(1400,1000)
  assert.equal(apply(api,page),page)
})

/** Kaydırıcıya tarayıcının dokunuşta yaptığını yapar: önce olay, sonra değer. */
function touching(range:Node_){
  const point=(x:number,y:number)=>({changedTouches:[{clientX:x,clientY:y}],targetTouches:[] as object[]})
  const set=(value:string)=>{range.value=value;range.oninput!()}
  return {
    start(value:string){
      range.listeners.touchstart({...point(100,100),targetTouches:[{}]})
      set(value)
    },
    move(x:number,y:number,value?:string){range.listeners.touchmove(point(x,y));if(value)set(value)},
    end(x=100,y=100){range.listeners.touchend(point(x,y));range.onchange!()},
    cancel(){range.listeners.touchcancel()},
    takeOver(){range.listeners.pointercancel()}
  }
}
test('a touch that turns into vertical scrolling never changes the crop',()=>{
  const {api,$,changes}=setup()
  api.open(key)
  edit($('pdfViewLeft'),'4')
  const range=$('pdfViewLeft'),finger=touching(range)
  const unchanged=()=>{
    assert.equal(range.value,'4')
    assert.equal(parseView(storage.get(stored)!).left,4)
    assert.equal(changes(),1)
  }
  // Dikey hareket, sonradan yatay sapsa da.
  finger.start('18');finger.move(103,130);finger.move(190,140,'22');finger.end(190,140);unchanged()
  // Tarayıcının kaydırmayı devralması, hareket olayı gelmese de.
  finger.start('18');finger.takeOver();finger.end();unchanged()
  // Yalnızca parmağın kalktığı yer biliniyorsa.
  finger.start('18');finger.end(100,300);unchanged()
  finger.start('18');finger.cancel();unchanged()
})
test('taps, horizontal drags and changes without touch are saved',()=>{
  const {api,$,changes}=setup()
  api.open(key)
  const range=$('pdfViewLeft'),finger=touching(range)
  const saved=()=>parseView(storage.get(stored)!).left
  finger.start('18');finger.end(103,104)
  assert.deepEqual([saved(),changes()],[18,1])
  finger.start('5');finger.move(130,104,'9');finger.move(160,190,'12')
  assert.equal(changes(),1,'parmak kalkmadan kaydedilmez')
  finger.end(160,190)
  assert.deepEqual([saved(),changes()],[12,2])
  // İptal edilen bir dokunuş sonraki klavye veya erişilebilirlik değişimini yutmaz.
  finger.start('20');finger.takeOver();finger.end()
  edit(range,'13')
  assert.deepEqual([saved(),changes()],[13,3])
})
test('a touch that only stops a coasting menu is ignored',()=>{
  const {menu,api,$,changes}=setup()
  api.open(key)
  menu.listeners.scroll()
  const finger=touching($('pdfViewLeft'))
  finger.start('18');finger.end()
  assert.equal($('pdfViewLeft').value,'0')
  assert.equal(changes(),0)
})
