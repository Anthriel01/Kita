// Dipnot işaretleri ve alt paneli. Yalnızca sentetik belgeler; başsız Edge ağa çıkmaz.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {zipSync,strToU8} from 'fflate'
import {chromium,type Browser,type Page} from 'playwright-core'
import {cleanNote,NOTE_LIMIT} from '../app/footnote-data.ts'

test('note text is trimmed, limited and never splits a surrogate pair',()=>{
  assert.equal(cleanNote('  bir \t iki \n\n\n  üç  '),'bir iki\nüç')
  assert.equal(cleanNote('a'.repeat(NOTE_LIMIT)).length,NOTE_LIMIT)
  const long=cleanNote('a'.repeat(NOTE_LIMIT-1)+'😀'+'b'.repeat(50))
  assert.equal(long,'a'.repeat(NOTE_LIMIT-1)+'…')
})

// ---------------------------------------------------------------- Sentetik belgeler

const OUTSIDE='outside.invalid'
const xhtml=(body:string)=>`<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>${body}</body></html>`
const zip=(files:Record<string,string>)=>Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])))).toString('base64')

const ref=(href:string,label:string,type='epub:type="noteref"')=>`<a ${type} href="${href}">${label}</a>`
const chapter=`<h2>Bölüm</h2><p>Aynı${ref('#fn1','<sup>1</sup>')} öteki${ref('../notes/n.xhtml#n2','[2]','role="doc-noteref"')}`+
  ` uzun${ref('../notes/n.xhtml#long','[3]')} dış${ref(`https://${OUTSIDE}/x#a`,'[4]')} kaçak${ref('../../../x.xhtml#a','[5]')}`+
  ` kayıp${ref('../notes/yok.xhtml#a','[6]')} düz<a href="#fn1">bağ</a> kimliksiz${ref('#yok','[7]')} bölüm${ref('two.xhtml#ch2','[8]')}</p>`+
  `<aside epub:type="footnote" id="fn1"><p>AKIŞTAKİ NOT</p></aside>`
const epub=zip({
  'META-INF/container.xml':'<container><rootfiles><rootfile full-path="EPUB/p.opf"/></rootfiles></container>',
  'EPUB/p.opf':'<package><manifest><item id="a" href="text/one.xhtml" media-type="application/xhtml+xml"/>'+
    '<item id="b" href="text/two.xhtml" media-type="application/xhtml+xml"/><item id="n" href="notes/n.xhtml" media-type="application/xhtml+xml"/>'+
    '</manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
  'EPUB/text/one.xhtml':xhtml(chapter),
  'EPUB/text/two.xhtml':xhtml('<section id="ch2"><h1>İleride</h1><p>OKUNMAMIŞ METİN</p></section>'),
  'EPUB/notes/n.xhtml':xhtml(`<section><p><a id="n2" href="../text/one.xhtml">2</a> İKİNCİ NOT &lt;b&gt;düz&lt;/b&gt; <script>window.pwned=1</script>`+
    `<img src="https://${OUTSIDE}/i.png" onerror="window.pwned=1"/><a role="doc-backlink" href="../text/one.xhtml">↩</a></p>`+
    `<p>BAŞKA NOT</p><aside id="long"><p>${'uzun açıklama '.repeat(600)}</p></aside></section>`),
})

// Numara üst üste satır içi sarmalayıcıdadır; açıklama onu saran paragraftır. Bölüm gibi kapsayıcılar okunmaz.
const wrapped=zip({
  'META-INF/container.xml':'<container><rootfiles><rootfile full-path="p.opf"/></rootfiles></container>',
  'p.opf':'<package><manifest><item id="a" href="one.xhtml" media-type="application/xhtml+xml"/>'+
    '<item id="n" href="n.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>',
  'one.xhtml':xhtml(`<p>Bir${ref('n.xhtml#a','1')} iki${ref('n.xhtml#b','2')} üç${ref('n.xhtml#c','3')} dört${ref('n.xhtml#d','4')}</p>`),
  'n.xhtml':xhtml('<p><sup><a id="a">1</a></sup> Açıklama.</p>'+
    '<section><span><sup><a id="b">2</a></sup></span> OKUNMAMIŞ METİN<p>SONRAKİ PARAGRAF</p></section>'+
    '<div><sup><a id="c">3</a></sup> Kutudaki açıklama.</div>'+
    '<section><a id="d">4</a> OKUNMAMIŞ METİN<p>SONRAKİ PARAGRAF</p></section>'),
})

const W='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const run=(text:string)=>`<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const note=(id:number)=>`<w:r><w:footnoteReference w:id="${id}"/></w:r>`
const docx=zip({
  'word/document.xml':`<w:document ${W}><w:body><w:p>${run('Önce')}${note(5)}${run(' sonra')}${note(9)}</w:p>`+
    `<w:p><w:del>${note(5)}</w:del>${run('Son')}</w:p></w:body></w:document>`,
  'word/footnotes.xml':`<w:footnotes ${W}><w:footnote w:type="separator" w:id="9"><w:p>${run('AYRAÇ')}</w:p></w:footnote>`+
    `<w:footnote w:id="5"><w:p><w:r><w:footnoteRef/></w:r>${run('Belge dipnotu.')}<w:del><w:r><w:delText>SİLİNMİŞ</w:delText></w:r></w:del>`+
    `<w:r><w:instrText>ALAN</w:instrText></w:r></w:p><w:p>${run('İkinci satır.')}</w:p></w:footnote></w:footnotes>`,
})

const link=(href:string,label:string)=>`<a l:href="${href}" type="note">${label}</a>`
const fb2=Buffer.from(`<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">`+
  `<body><title><p>Kitap${link('#n1','*')}</p></title><section><p>Metin${link('#n1','[1]')} dış${link(`https://${OUTSIDE}/#n1`,'[2]')}`+
  ` kayıp${link('#yok','[3]')} ileri${link('#sonra','[4]')}</p></section><section id="sonra"><p>SONRAKİ BÖLÜM</p></section></body>`+
  `<body name="notes"><section id="n1"><title><p>1</p></title><p>FB2 AÇIKLAMASI ${link('#n1','[x]')}</p><poem><stanza><v>dize</v></stanza></poem></section></body></FictionBook>`).toString('base64')

// ---------------------------------------------------------------- Edge

const entry=`import {openArchive} from './app/archives.ts'
import {openFb2} from './app/fb2.ts'
import {createFootnotes} from './app/reader-footnotes.ts'
import {markFootnote} from './app/footnote-data.ts'
window.lucide={createIcons(){}}
const page=document.getElementById('docPage'),panel=document.getElementById('docFootnote'),scroll=document.getElementById('docScroll')
const log=window.log={shows:0,closes:0,clicks:0,keys:0}
const api=createFootnotes({page,panel,show:()=>{log.shows++;panel.hidden=false},close:()=>{log.closes++;panel.hidden=true;api.close()}})
scroll.addEventListener('click',()=>log.clicks++)
scroll.addEventListener('keydown',()=>log.keys++)
window.closeNotes=()=>{panel.hidden=true;api.close()}
window.load=async(name,data)=>{
  window.closeNotes()
  window.source?.dispose()
  const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name)
  const source=window.source=await (name.endsWith('.fb2')?openFb2(file):openArchive(file))
  const article=await source.render(0,300,false)
  page.replaceChildren(article)
  return {html:article.innerHTML,plain:article.textContent,text:await source.text(0)}
}
window.deferred=()=>{
  const waiting=window.waiting=[]
  window.closeNotes()
  page.replaceChildren(...['a','b'].map(name=>{
    const node=document.createElement('span')
    node.id=name
    node.textContent='['+name+']'
    markFootnote(node,node.textContent,()=>new Promise(resolve=>waiting.push(resolve)))
    return node
  }))
  const fake=document.createElement('span')
  fake.id='fake';fake.setAttribute('data-footnote','');fake.textContent='sahte'
  page.append(fake)
}`

type Win=typeof globalThis&{
  load(name:string,data:string):Promise<{html:string,plain:string,text:string}>
  deferred():void
  closeNotes():void
  waiting:((text:string)=>void)[]
  log:{shows:number,closes:number,clicks:number,keys:number}
  source:{dispose():void}
  pwned?:number
}

test('footnotes open as plain text without changing page text or reader behaviour',async t=>{
  let browser:Browser
  try{browser=await chromium.launch({channel:'msedge',headless:true})}
  catch{t.skip('Edge bulunamadı');return}
  t.after(()=>browser.close())
  const bundle=(await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'js'},bundle:true,format:'iife',write:false,logLevel:'silent'})).outputFiles[0].text
  const css=['app/reader.css','app/reader-footnotes.css'].map(f=>readFileSync(f,'utf8')).join('\n')
  const tab:Page=await browser.newPage({viewport:{width:320,height:640},hasTouch:true})
  const stray:string[]=[],errors:string[]=[]
  await tab.context().route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.host==='kita.test'&&url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:
      `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{--bg:#fff;--panel:#eee;--ink:#111;--muted:#555;--gold:#824328;--line:#ccc}body{margin:0}*{box-sizing:border-box}
      #viewer{display:flex;flex-direction:column;height:640px}${css}</style><div id="viewer"><div id="docScroll" tabindex="0"><div id="docPage"></div></div><section id="docFootnote" hidden></section></div><script src="/app.js"></script>`})
    if(url.host==='kita.test'&&url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript; charset=utf-8',body:bundle})
    stray.push(url.href)
    return route.abort()
  })
  tab.on('pageerror',e=>errors.push(e.message))
  await tab.goto('http://kita.test/')

  const load=(name:string,data:string)=>tab.evaluate(([name,data])=>(window as unknown as Win).load(name,data),[name,data])
  const markers=tab.locator('#docPage [data-footnote]')
  const panel=tab.locator('#docFootnote'),text=tab.locator('#footnoteText'),closer=tab.locator('#footnoteClose')
  const log=()=>tab.evaluate(()=>(window as unknown as Win).log)
  const focused=()=>tab.evaluate(()=>document.activeElement?.getAttribute('aria-label')??document.activeElement?.id)
  const noteOf=async(i:number)=>{
    await markers.nth(i).click()
    await tab.waitForFunction(()=>{const p=document.getElementById('footnoteText');return !!p&&p.textContent!=='Açılıyor…'})
    const found=await text.textContent()
    await closer.click()
    return found!
  }

  await t.test('FB2 note marks keep their text and read only named bodies',async()=>{
    const r=await load('a.fb2',fb2)
    assert.equal(r.plain,'Kitap*Metin[1] dış[2] kayıp[3] ileri[4]SONRAKİ BÖLÜM')
    assert.equal(r.text.replace(/\n/g,''),r.plain)
    assert.doesNotMatch(r.html+r.text,/AÇIKLAMASI|data-fb|href|outside/)
    assert.deepEqual(await markers.allTextContents(),['*','[1]'])
    assert.equal(await tab.locator('#docPage sup').count(),5)
    assert.equal(await noteOf(1),'FB2 AÇIKLAMASI [x]\ndize')
    assert.equal(await noteOf(0),'FB2 AÇIKLAMASI [x]\ndize')
  })

  await t.test('EPUB noteref links resolve inside the archive only',async()=>{
    const r=await load('a.epub',epub)
    assert.equal(r.plain,'BölümAynı1 öteki[2] uzun[3] dış[4] kaçak[5] kayıp[6] düzbağ kimliksiz[7] bölüm[8]AKIŞTAKİ NOT')
    assert.equal(r.text.replace(/\n/g,''),r.plain)
    assert.doesNotMatch(r.html,/<a[\s>]|href|İKİNCİ|outside/)
    assert.deepEqual(await markers.allTextContents(),['1','[2]','[3]','[7]','[8]'])
    assert.equal(await noteOf(0),'AKIŞTAKİ NOT')
    assert.equal(await noteOf(1),'2 İKİNCİ NOT <b>düz</b>')
    const long=await noteOf(2)
    assert(long.length<=NOTE_LIMIT+1&&long.endsWith('…'),String(long.length))
    assert.equal(await noteOf(3),'Bu dipnotun açıklaması bulunamadı.')
    assert.equal(await noteOf(4),'Bu dipnotun açıklaması bulunamadı.','a chapter is not a footnote')
    assert.equal(await tab.locator('#docPage').textContent(),r.plain)
    assert.equal(await tab.evaluate(()=>(window as unknown as Win).pwned),undefined)
  })

  await t.test('EPUB notes behind nested inline wrappers read their paragraph, never a whole section',async()=>{
    await load('a.epub',wrapped)
    assert.equal(await noteOf(0),'1 Açıklama.')
    assert.equal(await noteOf(1),'Bu dipnotun açıklaması bulunamadı.')
    assert.equal(await noteOf(2),'3 Kutudaki açıklama.')
    assert.equal(await noteOf(3),'Bu dipnotun açıklaması bulunamadı.')
  })

  await t.test('DOCX footnotes add a visible number without adding page text',async()=>{
    const r=await load('a.docx',docx)
    assert.equal(r.plain,'Önce sonraSon')
    assert.equal(r.text.replace(/\n/g,''),r.plain)
    assert.equal(await markers.count(),2)
    assert.deepEqual(await markers.evaluateAll(nodes=>nodes.map(n=>[n.textContent,n.getAttribute('aria-label'),n.getBoundingClientRect().width>0])),
      [['','Dipnot 1',true],['','Dipnot 2',true]])
    assert.equal(await noteOf(0),'Belge dipnotu.\nİkinci satır.')
    assert.equal(await noteOf(1),'Bu dipnotun açıklaması bulunamadı.','separator entries are not notes')
  })

  await t.test('pointer, touch and keyboard open the panel and return focus',async()=>{
    await load('a.fb2',fb2)
    const marker=markers.nth(1)
    let before=await log()
    await marker.tap()
    assert.equal(await panel.isVisible(),true)
    assert.equal(await focused(),'Dipnotu kapat')
    assert.equal(await marker.getAttribute('aria-expanded'),'true')
    assert.equal(await tab.locator('#footnoteTitle').textContent(),'Dipnot [1]')
    let after=await log()
    assert.equal(after.shows,before.shows+1)
    assert.equal(after.clicks,before.clicks,'reader click handler must not run')
    const size=await closer.boundingBox()
    assert(size!.width>=44&&size!.height>=44)
    assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=320))
    await tab.keyboard.press('Enter')
    assert.equal(await panel.isHidden(),true)
    assert.equal(await focused(),'Dipnot [1]')
    assert.equal(await marker.getAttribute('aria-expanded'),'false')
    assert.equal(await panel.innerHTML(),'')
    for(const key of ['Enter','Space']){
      before=await log()
      await marker.focus()
      await tab.keyboard.press(key)
      assert.equal(await panel.isVisible(),true,key)
      assert.equal(await focused(),'Dipnotu kapat',key)
      after=await log()
      assert.equal(after.keys,before.keys,key+' must not reach the reader')
      assert.equal(after.shows,before.shows+1,key)
      // Dışarıdan kapanış (Escape, geri): odak panelden işarete döner.
      await tab.evaluate(()=>(window as unknown as Win).closeNotes())
      assert.equal(await focused(),'Dipnot [1]',key)
    }
  })

  await t.test('dragging and text selection do not open a note',async()=>{
    await load('a.fb2',fb2)
    const before=await log()
    await tab.evaluate(()=>{
      const marker=document.querySelectorAll('#docPage [data-footnote]')[1]
      marker.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:0,clientY:0}))
      marker.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,clientX:80,clientY:0}))
      getSelection()!.selectAllChildren(marker)
      marker.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}))
      getSelection()!.removeAllRanges()
    })
    const after=await log()
    assert.equal(after.shows,before.shows)
    assert.equal(after.clicks,before.clicks)
  })

  await t.test('late, foreign and closed results are ignored',async()=>{
    await tab.evaluate(()=>(window as unknown as Win).deferred())
    const resolve=(i:number,value:string)=>tab.evaluate(([i,value])=>(window as unknown as Win).waiting[i as number](value as string),[i,value])
    const before=await log()
    await tab.locator('#fake').click()
    assert.equal((await log()).shows,before.shows)
    await tab.locator('#a').click()
    await tab.locator('#b').click()
    await resolve(1,'<img src=x onerror="window.pwned=1">')
    await resolve(0,'ESKİ')
    assert.equal(await text.textContent(),'<img src=x onerror="window.pwned=1">')
    assert.equal(await panel.locator('img').count(),0)
    assert.equal(await tab.locator('#a').getAttribute('aria-expanded'),'false')
    await closer.click()
    await tab.locator('#a').click()
    await closer.click()
    await resolve(2,'KAPANDIKTAN SONRA')
    assert.equal(await panel.innerHTML(),'')
    await tab.locator('#a').click()
    await tab.evaluate(()=>document.getElementById('a')!.remove())
    await resolve(3,'SAYFA DEĞİŞTİ')
    assert.equal(await panel.isHidden(),true)
    assert.equal(await panel.innerHTML(),'')
  })

  await t.test('a disposed document cannot fill the panel',async()=>{
    for(const [name,data] of [['a.fb2',fb2],['a.epub',epub],['a.docx',docx]]){
      await load(name,data)
      await tab.evaluate(()=>(window as unknown as Win).source.dispose())
      assert.equal(await noteOf(name==='a.fb2'?1:0),'Dipnot açılamadı.',name)
    }
  })

  assert.deepEqual(stray,[])
  assert.deepEqual(errors,[])
})
