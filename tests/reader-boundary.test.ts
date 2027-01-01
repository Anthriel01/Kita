// Uzun sayfada spoiler sınırı. Yalnızca sentetik DOM taklidi; gerçek yerleşim tarayıcı testinin işidir.
import test from 'node:test'
import assert from 'node:assert/strict'
import {textUpTo,visibleTextEnd} from '../app/reader-boundary.ts'
import {createSearch} from '../app/reader-search.ts'

// ---------------------------------------------------------------- Yerleşim taklidi

type Piece={tag:string}|{data:string,lines:number[]}
const HEIGHT=20
/** Her `parts` öğesi bir metin düğümüdür: [metin, satır sırası]. Aynı düğümde birden çok satır olabilir. */
const node=(...parts:[string,number][]):Piece=>({
  data:parts.map(p=>p[0]).join(''),lines:parts.flatMap(([s,line])=>Array<number>(s.length).fill(line))
})
function layout(pieces:Piece[],{scrolled=0,drawn=true}={}){
  const all=pieces.map(p=>'tag' in p?{nodeType:1,localName:p.tag}:{nodeType:3,...p})
  const texts=all.filter(n=>n.nodeType===3) as {nodeType:3,data:string,lines:number[]}[]
  const log={probes:0,chars:0}
  const offset=(target:unknown,at:number)=>texts.slice(0,texts.indexOf(target as typeof texts[number])).reduce((n,t)=>n+t.data.length,at)
  const lines=texts.flatMap(t=>t.lines)
  const document={
    createTreeWalker(_:unknown,show:number){
      const list=show===4?texts:all
      let i=-1
      return {get currentNode(){return list[i]},nextNode:()=>++i<list.length}
    },
    createRange(){
      let from=0,to=0
      return {
        setStart(n:unknown,at:number){from=offset(n,at)},
        setEnd(n:unknown,at:number){to=offset(n,at)},
        getClientRects(){
          log.probes++;log.chars+=to-from
          return [...new Set(lines.slice(from,to))].map(line=>({bottom:(line+1)*HEIGHT-scrolled}))
        }
      }
    }
  }
  for(const n of all)Object.assign(n,{ownerDocument:document})
  const page={ownerDocument:document,getClientRects:()=>drawn?[{}]:[],textContent:texts.map(t=>t.data).join('')}
  return {page:page as unknown as HTMLElement,log,text:page.textContent}
}
const seen=(l:ReturnType<typeof layout>,bottom:number)=>l.text.slice(0,visibleTextEnd(l.page,bottom))

test('the boundary stops before the first line that is not fully visible',()=>{
  const l=layout([node(['bir ',0],['iki ',1],['GİZLİ ',2],['SON',3])])
  assert.equal(seen(l,40),'bir iki ')
  assert.equal(seen(l,59.9),'bir iki ','yarım satır sızdı')
  assert.equal(seen(l,60),'bir iki GİZLİ ')
  assert.equal(seen(l,19),'')
  assert.equal(seen(l,1000),l.text)
})
test('scrolled-off text stays part of the prefix',()=>{
  const l=layout([node(['geçmiş ',0],['ekranda ',5],['ileride',9])],{scrolled:80})
  assert.equal(seen(l,40),'geçmiş ekranda ')
})
test('nothing after a hidden piece is returned even if it sits higher on screen',()=>{
  // Tablo satırı: ilk hücre aşağı taşar, ikinci hücre yukarıda görünür.
  const l=layout([node(['hücre ',0],['uzun',4]),node(['yan',0])])
  assert.equal(seen(l,40),'hücre ')
})
test('a page that is not laid out and an unusable limit reveal nothing',()=>{
  assert.equal(visibleTextEnd(layout([node(['sır',0])],{drawn:false}).page,1000),0)
  assert.equal(visibleTextEnd(layout([node(['sır',0])]).page,NaN),0)
  assert.equal(visibleTextEnd(layout([]).page,1000),0)
})
test('surrogate pairs are never cut in half',()=>{
  const l=layout([node(['a\uD83D',0],['\uDE00b',1])])
  assert.equal(seen(l,20),'a')
})
test('offsets are UTF-16 over many nodes and the page is measured about once',()=>{
  const pieces=Array.from({length:4000},(_,i)=>node(['satır '+i+' 😀\n',i]))
  const l=layout([...pieces,node(['',0])])
  const end=visibleTextEnd(l.page,2500*HEIGHT)
  assert.equal(end,pieces.slice(0,2500).reduce((n,p)=>n+('data' in p?p.data.length:0),0))
  assert(l.log.probes<=Math.ceil(Math.log2(l.text.length))+1,'ölçüm sayısı '+l.log.probes)
  assert(l.log.chars<=l.text.length+l.log.probes,'aynı metin yeniden ölçüldü')
})
test('block breaks are added to the searchable prefix without exceeding the boundary',()=>{
  const l=layout([{tag:'article'},{tag:'p'},node(['Kara',0]),{tag:'p'},{tag:'em'},node(['Orman',1])])
  assert.equal(textUpTo(l.page,Infinity),'\n\nKara\nOrman')
  assert.equal(textUpTo(l.page,6),'\n\nKara\nOr')
  assert.equal(textUpTo(l.page,0),'')
})

// ---------------------------------------------------------------- Belge araması

class Fake{
  nodes:(Fake|string)[]=[]
  hidden=false
  value=''
  onclick?:()=>void
  onchange?:()=>void
  append(...nodes:(Fake|string)[]){this.nodes.push(...nodes)}
  replaceChildren(...nodes:(Fake|string)[]){this.nodes=nodes}
  get childElementCount():number{return this.nodes.filter(n=>n instanceof Fake).length}
  get textContent():string{return this.nodes.map(n=>typeof n==='string'?n:n.textContent).join('')}
  set textContent(s:string){this.nodes=s?[s]:[]}
}
type Options={pages:string[],limit?:number,prefix?:string,noText?:boolean,term?:string,wait?:(i:number)=>Promise<void>|undefined}
function setup(options:Options){
  const ids=new Map<string,Fake>()
  const id=(name:string)=>ids.get(name)??ids.set(name,new Fake()).get(name)!
  ;(globalThis as any).document={getElementById:id,createElement:()=>new Fake()}
  id('docScope').value='read'
  const state={limit:options.limit??0,prefix:options.prefix,term:options.term??'ostrit',asked:[] as number[],changes:[] as number[]}
  const doc={
    count:options.pages.length,dispose(){},
    async render(i:number){
      const piece={nodeType:3,data:options.pages[i]}
      let done=false
      return {ownerDocument:{createTreeWalker:()=>({currentNode:piece,nextNode:()=>!done&&(done=true)})}} as unknown as HTMLElement
    },
    text:options.noText?undefined:async(i:number)=>{state.asked.push(i);await options.wait?.(i);return options.pages[i]}
  }
  const finder=createSearch({
    source:()=>doc,limit:()=>state.limit,term:()=>state.term,visit:()=>{},
    prefix:()=>state.prefix,scopeChanged:()=>state.changes.push(id('docResults').childElementCount)
  })
  finder.ready()
  const settle=()=>new Promise(resolve=>setTimeout(resolve,5))
  return {
    state,finder,id,settle,
    async search(){id('docScanStart').onclick!();await settle()},
    scope(value:'read'|'all'){id('docScope').value=value;id('docScope').onchange!()},
    rows:()=>id('docResults').nodes.map(n=>(n as Fake).textContent),
    status:()=>id('docScanStatus').textContent
  }
}

test('the current page is searched only up to the prefix and is never requested in full',async()=>{
  const s=setup({pages:['Ostrit geldi','Ostrit gördü Ostrit SIR','Ostrit ileride'],limit:1,prefix:'Ostrit gördü'})
  await s.search()
  assert.deepEqual(s.state.asked,[0])
  assert.deepEqual(s.rows(),['Sayfa 1 · 1 eşleşmeOstrit geldi','Sayfa 2 · 1 eşleşmeOstrit gördü'])
  assert.match(s.status(),/^2 sayfada 2 eşleşme · 1–2\. sayfalarda okuduğun yere kadar tarandı/)
})
test('an empty prefix protects a single page while the toggle still opens all of it',async()=>{
  const s=setup({pages:['Ostrit SIR'],prefix:''})
  assert.equal(s.id('docScan').hidden,false)
  await s.search()
  assert.deepEqual(s.state.asked,[])
  assert.deepEqual(s.rows(),[])
  assert.match(s.status(),/henüz taranacak metin yok/)
  assert.equal(s.finder.isAll(),false)
  s.scope('all')
  assert.equal(s.finder.isAll(),true)
  await s.search()
  assert.deepEqual(s.rows(),['Sayfa 1 · 1 eşleşme · okumadığın kısım olabilirOstrit SIR'])
})
test('single pages without a text reader are searched through their rendering',async()=>{
  const s=setup({pages:['Ostrit ve sonra Yennefer'],prefix:'Ostrit ve',noText:true,term:'yennefer'})
  await s.search()
  assert.deepEqual(s.rows(),[])
  s.scope('all')
  await s.search()
  assert.equal(s.rows().length,1)
})
test('without a prefix the page semantics are unchanged and one page has no document search',async()=>{
  const s=setup({pages:['Ostrit','Ostrit','Ostrit'],limit:1})
  await s.search()
  assert.deepEqual(s.state.asked,[0,1])
  assert.equal(s.rows().length,2)
  assert.match(s.status(),/1–2\. sayfalar tarandı, sonrası taranmadı/)
  assert.equal(setup({pages:['Ostrit']}).id('docScan').hidden,true)
})
test('the scope signal fires after old results are gone',async()=>{
  const s=setup({pages:['Ostrit','Ostrit']})
  await s.search()
  s.scope('all')
  assert.deepEqual(s.state.changes,[0])
})
test('results survive a growing boundary and are cleared by a shrinking one',async()=>{
  const s=setup({pages:['Ostrit','Ostrit gördü'],limit:1,prefix:'Ostrit gör'})
  await s.search()
  s.state.prefix='Ostrit gördü';s.finder.bound()
  assert.equal(s.rows().length,2)
  s.state.prefix='Ostrit';s.finder.bound()
  assert.deepEqual(s.rows(),[])
  assert.equal(s.finder.hasResults(),false)
  await s.search()
  s.state.limit=0;s.finder.bound()
  assert.deepEqual(s.rows(),[])
})
test('a page that arrives after the boundary moved back is not shown, with or without bound',async()=>{
  for(const signal of [true,false]){
    let release=()=>{}
    const s=setup({pages:['Ostrit','Ostrit','Ostrit'],limit:2,prefix:'Ostrit',
      wait:i=>i===1?new Promise<void>(resolve=>{release=resolve}):undefined})
    await s.search()
    assert.equal(s.rows().length,1)
    s.state.limit=0
    if(signal)s.finder.bound()
    release();await s.settle()
    assert.deepEqual(s.rows(),[])
    assert.equal(s.finder.scanning(),false)
    assert.deepEqual(s.state.asked,[0,1])
  }
})
test('a prefix that shrinks while a legacy current page is loading discards it',async()=>{
  let release=()=>{}
  const s=setup({pages:['Ostrit SIR'.repeat(2),'x'],limit:0,
    wait:()=>new Promise<void>(resolve=>{release=resolve})})
  await s.search()
  s.state.prefix=''
  release();await s.settle()
  assert.deepEqual(s.rows(),[])
})
