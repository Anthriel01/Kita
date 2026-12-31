// İçindekiler çıkarımı. Saf mantık Node'da, belge ayrıştırma sentetik dosyalarla başsız Edge'de denenir.
// Edge sayfası ağa çıkmaz: her istek yerelden karşılanır veya reddedilir.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {strToU8,zipSync} from 'fflate'
import {chromium,type Browser} from 'playwright-core'
import {cleanTitle,flatten,lazyOutline,navOutline,ncxOutline,pdfOutline,pdfPoint,
  OUTLINE_LIMIT,TITLE_LIMIT,type Link,type OutlineNode,type PdfOutlineDoc,type XmlNode} from '../app/reader-outline.ts'
import type {DocumentSource,OutlineEntry} from '../app/formats.ts'

const leaf=(title:string,index?:number,items:OutlineNode[]=[]):OutlineNode=>({title,index,items})

test('titles are cleaned and bounded',()=>{
  assert.equal(cleanTitle(' \n Birinci\u202e\u0000  bölüm\t'),'Birinci bölüm')
  assert.equal(cleanTitle(undefined),'')
  const long=cleanTitle('a'.repeat(TITLE_LIMIT-2)+'😀'.repeat(20))
  assert(long.length<=TITLE_LIMIT&&long.endsWith('…'))
  assert.doesNotMatch(long,/[\ud800-\udbff](?![\udc00-\udfff])/)
})
test('flattening keeps hierarchy, lends group labels a real target and invents nothing',()=>{
  assert.deepEqual(flatten([
    leaf('Kısım',undefined,[leaf('Bir',2),leaf('  ',3,[leaf('Alt',4)])]),
    leaf('Hedefsiz',undefined,[leaf('Boş')]),
  ]),[{title:'Kısım',level:0,index:2},{title:'Bir',level:1,index:2},{title:'Alt',level:1,index:4}])
  assert.equal(flatten(Array.from({length:OUTLINE_LIMIT+50},(_,i)=>leaf('b'+i,i))).length,OUTLINE_LIMIT)
})
test('results are read once, page ordered, copied, and empty after failure or dispose',async()=>{
  let calls=0
  const list=lazyOutline(async()=>{calls++;return [{title:'b',index:2,level:0},{title:'a',index:0,level:0},{title:'c',index:2,level:1}]})
  const first=await list.read()
  assert.deepEqual(first.map(e=>e.title),['a','b','c'])
  first[0].title='değişti';first.length=1
  assert.deepEqual((await list.read()).map(e=>e.title),['a','b','c'])
  assert.equal(calls,1)
  list.dispose()
  assert.deepEqual(await list.read(),[])
  assert.deepEqual(await lazyOutline(async()=>{throw Error('bozuk')}).read(),[])
  // A read that never settles must not hang a closed document.
  const stuck=lazyOutline(()=>new Promise<never>(()=>{})),pending=stuck.read()
  stuck.dispose()
  assert.deepEqual(await pending,[])
})
test('PDF destinations give positions only where the file states one',()=>{
  const ref={num:1,gen:0}
  assert.deepEqual(pdfPoint([ref,{name:'XYZ'},10,700,0]),{x:10,y:700})
  assert.deepEqual(pdfPoint([ref,{name:'FitH'},500]),{x:null,y:500})
  assert.deepEqual(pdfPoint([ref,{name:'FitR'},1,2,3,4]),{x:1,y:4})
  assert.equal(pdfPoint([ref,{name:'Fit'}]),undefined)
  assert.equal(pdfPoint([ref,{name:'XYZ'},null,null,null]),undefined)
  assert.equal(pdfPoint([]),undefined)
})
test('PDF bookmarks skip external and broken targets and stop when the document closes',async()=>{
  let looked=0
  const doc:PdfOutlineDoc={
    numPages:3,
    async getOutline(){return [
      {title:'Son',dest:[2,{name:'Fit'}]},
      {title:'Adlı',dest:'n',items:[{title:'Bozuk',dest:'yok'},{title:'Taşan',dest:[9,{name:'Fit'}]}]},
      {title:'Dış',dest:null,url:'https://outside.invalid/'},
      {title:'Kopuk',dest:[{num:99,gen:0},{name:'Fit'}]},
    ]},
    async getDestination(id){looked++;return id==='n'?[{num:5,gen:0},{name:'XYZ'},0,90,0]:null},
    async getPageIndex(ref){if(ref.num!==5)throw Error('yok');return 0},
  }
  const found=await pdfOutline(doc,()=>true)
  assert.deepEqual(found.entries,[{title:'Son',level:0,index:2},{title:'Adlı',level:0,index:0,anchor:'kh-0'}])
  assert.deepEqual([...found.targets],[[0,[{anchor:'kh-0',x:0,y:90}]]])
  looked=0
  assert.deepEqual((await pdfOutline(doc,()=>false)).entries,[])
  assert.equal(looked,0)
})

/** `[ad, öznitelikler, ...çocuk veya metin]` biçiminden XML düğümü. */
type Spec=[string,Record<string,string>,...(Spec|string)[]]
function node([localName,attributes,...rest]:Spec):XmlNode{
  const children=rest.filter((r):r is Spec=>typeof r!=='string').map(node)
  return {localName,children,attributes:Object.entries(attributes).map(([localName,value])=>({localName,value})),
    textContent:rest.map(r=>typeof r==='string'?r:node(r).textContent).join('')}
}
const link:Link=href=>{
  const match=/^c(\d)(?:#(\w+))?$/.exec(href??'')
  return match?{index:Number(match[1]),...match[2]&&{anchor:match[2]}}:undefined
}
test('EPUB navigation uses the contents list only, NCX nests the same way',()=>{
  const li=(label:Spec,...rest:Spec[]):Spec=>['li',{},label,...rest]
  const a=(href:string,text:string):Spec=>['a',{href},text]
  const nav=node(['html',{},['body',{},
    ['nav',{type:'landmarks'},['ol',{},li(a('c0','Kapak'))]],
    ['nav',{type:'toc'},['ol',{},
      li(['span',{},'Kısım'],['ol',{},li(a('c1#x','Bir')),li(a('https://outside.invalid/','Dış'))]),
      li(a('c2','İki'))]],
    ['nav',{type:'page-list'},['ol',{},li(a('c3','1'))]]]])
  assert.deepEqual(navOutline(nav,link),[
    {title:'Kısım',level:0,index:1,anchor:'x'},{title:'Bir',level:1,index:1,anchor:'x'},{title:'İki',level:0,index:2}])
  assert.deepEqual(navOutline(node(['html',{},['nav',{type:'page-list'},['ol',{},li(a('c3','1'))]]]),link),[])
  const point=(title:string,src:string,...rest:Spec[]):Spec=>['navPoint',{},['navLabel',{},['text',{},title]],['content',{src}],...rest]
  assert.deepEqual(ncxOutline(node(['ncx',{},['navMap',{},point('Kısım','c0',point('Bir','c1#y'))]]),link),
    [{title:'Kısım',level:0,index:0},{title:'Bir',level:1,index:1,anchor:'y'}])
})

// ---------------------------------------------------------------- Gerçek ayrıştırıcılar (Edge)

const OUTSIDE='outside.invalid'
type Parts=Record<string,string>
const zip=(parts:Parts)=>zipSync(Object.fromEntries(Object.entries(parts).map(([n,d])=>[n,strToU8(d)])))
const page=(body:string,head='')=>`<?xml version="1.0" encoding="utf-8"?>${head}<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>t</title></head><body>${body}</body></html>`

function epub(extra:{nav?:string,ncx?:string},chapters:string[]){
  const files=chapters.map((c,i)=>[`O/c${i}.xhtml`,c])
  return zip({
    'META-INF/container.xml':'<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/b.opf"/></rootfiles></container>',
    'O/b.opf':`<package xmlns="http://www.idpf.org/2007/opf"><manifest>${chapters.map((_,i)=>`<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}${extra.nav!==undefined?'<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/>':''}${extra.ncx!==undefined?'<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>':''}</manifest><spine toc="ncx">${chapters.map((_,i)=>`<itemref idref="c${i}"/>`).join('')}</spine></package>`,
    ...Object.fromEntries(files),
    ...extra.nav!==undefined&&{'O/nav.xhtml':extra.nav},
    ...extra.ncx!==undefined&&{'O/toc.ncx':extra.ncx},
  })
}
const chapters=[
  page('<h1 id="a">İlk</h1><p>uzun metin</p><a id="b"></a><h2>Orta</h2><p>metin <a id="c">satır içi</a></p><section id="d%"><p>son</p></section>'),
  page('<p>ikinci</p>'),
]
const nav=page(`<nav epub:type="toc"><ol>
  <li><a href="c0.xhtml#a">İlk</a><ol><li><a href="c0.xhtml#b">Orta</a></li><li><a href="c0.xhtml#c">Satır</a></li><li><a href="c0.xhtml#d%25">Son</a></li></ol></li>
  <li><a href="c1.xhtml">İkinci</a></li>
  <li><a href="https://${OUTSIDE}/x">Dış</a></li><li><a href="../../../c1.xhtml">Kaçak</a></li><li><a href="yok.xhtml">Yok</a></li></ol></nav>`,'<!DOCTYPE html>')
const ncx=`<?xml version="1.0"?><!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN" "http://${OUTSIDE}/ncx.dtd"><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint><navLabel><text>NCX bir</text></navLabel><content src="c1.xhtml"/></navPoint></navMap></ncx>`

const W='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const run=(text:string)=>`<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const para=(text:string,style?:string,extra='')=>`<w:p>${style?`<w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>`:''}${run(text)}</w:p>`
const docx=zip({
  'word/styles.xml':`<w:styles ${W}><w:style w:styleId="H1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="H2"><w:name w:val="heading 2"/></w:style></w:styles>`,
  'word/document.xml':`<w:document ${W}><w:body>${para('Giriş','H1')}${para('metin')}
    <w:p><w:pPr><w:pStyle w:val="H2"/></w:pPr>${run('Alt ')}<w:del><w:r><w:delText>silinen</w:delText></w:r></w:del><w:r><w:instrText>PAGEREF x</w:instrText></w:r>${run('başlık')}</w:p>
    ${para('   ','H2')}${para('Sonraki','H1','<w:pageBreakBefore/>')}</w:body></w:document>`,
})
const odt=zip({
  mimetype:'application/vnd.oasis.opendocument.text',
  'content.xml':`<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text>
    <text:list><text:list-item><text:h text:outline-level="1">Numaralı<text:note><text:note-body><text:p>dipnot</text:p></text:note-body></text:note></text:h></text:list-item></text:list>
    <text:p>metin</text:p><text:h text:outline-level="3">Derin</text:h></office:text></office:body></office:document-content>`,
})

/** İki sayfalık PDF: aynı sayfada iki yer imi, adlandırılmış hedef, dış bağlantı ve konumsuz hedef. */
function pdf(){
  const text=(y:number,s:string)=>`BT /F 18 Tf 30 ${y} Td (${s}) Tj ET `
  const stream=(body:string)=>`<< /Length ${body.length} >>\nstream\n${body}\nendstream`
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /Outlines 8 0 R /Dests << /alt [4 0 R /XYZ 0 100 0] >> >>',
    '<< /Type /Pages /Count 2 /Kids [4 0 R 6 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Resources << /Font << /F 3 0 R >> >> /Contents 5 0 R >>',
    // Altbilgi içerik akışında önce gelir; hedef yine görsel sıraya göre bulunmalı.
    stream(text(20,'altbilgi')+text(360,'Ust')+text(200,'ara')+text(80,'Alt')),
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Resources << /Font << /F 3 0 R >> >> /Contents 7 0 R >>',
    stream(text(300,'ikinci')),
    '<< /Type /Outlines /First 9 0 R /Last 11 0 R /Count 3 >>',
    '<< /Title (Ust) /Parent 8 0 R /Next 10 0 R /Dest [4 0 R /XYZ 0 380 0] /First 12 0 R /Last 12 0 R /Count 1 >>',
    `<< /Title (Dis) /Parent 8 0 R /Prev 9 0 R /Next 11 0 R /A << /S /URI /URI (https://${OUTSIDE}/) >> >>`,
    '<< /Title (Ikinci) /Parent 8 0 R /Prev 10 0 R /Dest [6 0 R /Fit] >>',
    '<< /Title (Alt) /Parent 9 0 R /Dest /alt >>',
  ]
  let out='%PDF-1.4\n'
  const offsets=objects.map((body,i)=>{const at=out.length;out+=`${i+1} 0 obj\n${body}\nendobj\n`;return at})
  const start=out.length
  out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')
  return strToU8(out+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`)
}

type Win=typeof globalThis&{openDoc(name:string,data:string):Promise<DocumentSource>}

test('real documents give their own headings with reachable targets and no network',async t=>{
  let browser:Browser
  try{browser=await chromium.launch({channel:'msedge',headless:true})}
  catch{t.skip('Edge bulunamadı');return}
  t.after(()=>browser.close())
  const bundle=(await build({stdin:{contents:`import {readDocument} from './app/formats.ts'
    window.openDoc=(name,data)=>readDocument(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name))`,
    resolveDir:process.cwd(),loader:'js'},bundle:true,format:'iife',write:false,logLevel:'silent'})).outputFiles[0].text
  const tab=await browser.newPage()
  const stray:string[]=[],errors:string[]=[]
  const scripts:Record<string,()=>string>={'/app.js':()=>bundle,
    '/pdf.js':()=>readFileSync('node_modules/pdfjs-dist/legacy/build/pdf.min.mjs','utf8'),
    '/pdf.worker.js':()=>readFileSync('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs','utf8')}
  await tab.context().route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.host==='kita.test'&&url.pathname==='/')return route.fulfill({contentType:'text/html',
      headers:{'Content-Security-Policy':"default-src 'self'; img-src 'self' blob:"},body:'<!doctype html><script src="/app.js"></script>'})
    if(url.host==='kita.test'&&scripts[url.pathname])return route.fulfill({contentType:'text/javascript',body:scripts[url.pathname]()})
    stray.push(url.href)
    return route.abort()
  })
  tab.on('pageerror',e=>errors.push(e.message))
  await tab.goto('http://kita.test/')
  const b64=(data:string|Uint8Array)=>Buffer.from(data).toString('base64')

  /** Belgeyi açar; içindekileri ve her hedefli sayfada bulunan öğeleri döndürür. */
  const read=(name:string,data:string|Uint8Array)=>tab.evaluate(async([name,data])=>{
    const doc=await (window as unknown as Win).openDoc(name,data)
    if(!doc.outline)return {entries:null,hits:[] as string[]}
    const entries=await doc.outline(),hits:string[]=[]
    for(const entry of entries){
      if(!entry.anchor){hits.push('');continue}
      const found=(await doc.render(entry.index,600,false)).querySelectorAll(`[data-kita-heading="${entry.anchor}"]`)
      const el=found[0] as HTMLElement|undefined
      hits.push(found.length===1?el!.localName+':'+el!.textContent:'bulunan '+found.length)
    }
    doc.dispose()
    if((await doc.outline()).length)hits.push('kapatıldıktan sonra sonuç')
    return {entries,hits}
  },[name,b64(data)])
  const brief=(entries:OutlineEntry[]|null)=>entries?.map(e=>[e.title,e.index,e.level])

  await t.test('Markdown and HTML headings',async()=>{
    const md=await read('a.md','# Bir\n\nmetin\n\n## İki *eğik*\n\n#\n\n## İki *eğik*\n')
    assert.deepEqual(brief(md.entries),[['Bir',0,0],['İki eğik',0,1],['İki eğik',0,1]])
    assert.deepEqual(md.hits,['h1:Bir','h2:İki eğik','h2:İki eğik'])
    assert.equal(new Set(md.entries!.map(e=>e.anchor)).size,3)
    const html=await read('a.html',`<h3 data-kita-heading="kh-9">Üç<img src="https://${OUTSIDE}/i.png"></h3><p data-kita-heading="kh-0">sahte</p>`)
    assert.deepEqual(brief(html.entries),[['Üç',0,2]])
    assert.deepEqual(html.hits,['h3:Üç'])
    assert.deepEqual((await read('a.md','düz metin')).entries,[])
  })
  await t.test('plain text and tables have no contents at all',async()=>{
    assert.equal((await read('a.txt','# başlık değil')).entries,null)
    assert.equal((await read('a.csv','a,b\n1,2')).entries,null)
  })
  await t.test('EPUB nav points at elements inside a chapter',async()=>{
    const r=await read('a.epub',epub({nav,ncx},chapters))
    assert.deepEqual(brief(r.entries),[['İlk',0,0],['Orta',0,1],['Satır',0,1],['Son',0,1],['İkinci',1,0]])
    assert.deepEqual(r.hits,['h1:İlk','h2:Orta','span:','div:son',''])
  })
  await t.test('EPUB falls back to NCX, and to nothing rather than made-up chapters',async()=>{
    for(const broken of [undefined,'<html><nav','<html xmlns="http://www.w3.org/1999/xhtml"/>'])
      assert.deepEqual(brief((await read('a.epub',epub({nav:broken,ncx},chapters))).entries),[['NCX bir',1,0]])
    assert.deepEqual((await read('a.epub',epub({},chapters))).entries,[])
    assert.deepEqual((await read('a.epub',epub({ncx:'<ncx'},chapters))).entries,[])
    // Chapters are not opened to build the list.
    assert.equal((await read('a.epub',epub({ncx},['<bozuk','<bozuk']))).entries?.length,1)
  })
  await t.test('DOCX and ODT heading styles',async()=>{
    const word=await read('a.docx',docx)
    assert.deepEqual(brief(word.entries),[['Giriş',0,0],['Alt başlık',0,1],['Sonraki',1,0]])
    assert.deepEqual(word.hits,['h1:Giriş','h2:Alt başlık','h1:Sonraki'])
    const open=await read('a.odt',odt)
    assert.deepEqual(brief(open.entries),[['Numaralı',0,0],['Derin',0,2]])
    assert.deepEqual(open.hits,['h1:Numaralıdipnot','h3:Derin'])
  })
  await t.test('PDF bookmarks, scroll targets and undisturbed rendering',async()=>{
    const r=await tab.evaluate(async data=>{
      const doc=await (window as unknown as Win).openDoc('a.pdf',data)
      const plain=(await doc.render(0,400,false)).localName,before=await doc.text!(0)
      // İçindekiler sürerken başlayan çizim iptal edilmemeli.
      const [entries,drawn]=await Promise.all([doc.outline!(),doc.render(0,400,false)])
      const frame=await doc.render(0,400,false)
      document.body.append(frame)
      const tops=Array.from(frame.querySelectorAll<HTMLElement>('[data-kita-heading]'),
        m=>[m.dataset.kitaHeading,Math.round((m.getBoundingClientRect().top-frame.getBoundingClientRect().top)/frame.getBoundingClientRect().height*100)])
      const words=await doc.render(0,400,true),pre=words.querySelector('pre')!
      const after:Record<string,string>={}
      for(const marker of pre.querySelectorAll<HTMLElement>('[data-kita-heading]'))
        after[marker.dataset.kitaHeading!]=(marker.nextSibling?.textContent??'').trim().split(/\s+/)[0]
      const result={plain,drawn:drawn.localName,entries,tops,after,whole:pre.textContent,before,
        unmarked:(await doc.render(1,400,false)).localName,search:await doc.text!(0)}
      doc.dispose()
      const closing=await (window as unknown as Win).openDoc('a.pdf',data),pending=closing.outline!()
      closing.dispose()
      return {...result,late:await pending}
    },b64(pdf()))
    assert.equal(r.plain,'canvas')
    assert(['canvas','div'].includes(r.drawn))
    assert.deepEqual(brief(r.entries),[['Ust',0,0],['Alt',0,1],['Ikinci',1,0]])
    assert.deepEqual(r.tops,[['kh-0',5],['kh-1',75]])
    assert.deepEqual(r.after,{'kh-0':'Ust','kh-1':'Alt'})
    assert.equal(r.whole,r.before)
    assert.equal(r.search,r.before)
    assert.equal(r.unmarked,'canvas')
    assert.deepEqual(r.late,[])
  })
  assert.deepEqual(stray,[])
  assert.deepEqual(errors,[])
})
