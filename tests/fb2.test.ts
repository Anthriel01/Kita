// FB2 okuyucu. Ayrıştırmadan önceki reddetmeler Node'da, gerçek XML ve DOM başsız Edge'de denenir.
// Yalnızca sentetik belgeler; Edge sayfası ağa çıkmaz.
import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium,type Browser} from 'playwright-core'
import {openFb2} from '../app/fb2.ts'
import type {DocumentSource,OutlineEntry} from '../app/formats.ts'

const NS='xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"'
const book=(body:string,extra='',encoding='utf-8')=>
  `<?xml version="1.0" encoding="${encoding}"?>\n<FictionBook ${NS}><description><title-info><book-title>Meta-veri</book-title></title-info></description><body>${body}</body>${extra}</FictionBook>`
const file=(data:string|Uint8Array)=>new File([data as BlobPart],'a.fb2')

test('unsafe, oversized and undecodable files are rejected before XML parsing',async()=>{
  const fails=(data:string|Uint8Array,message:RegExp)=>assert.rejects(openFb2(file(data)),message)
  await fails('',/boş/)
  await assert.rejects(openFb2({size:21*1024*1024,arrayBuffer:()=>{throw Error('okunmamalı')}} as unknown as File),/20 MB/)
  await fails('<?xml version="1.0"?><!DOCTYPE FictionBook [<!ENTITY a "aaaa">]><FictionBook>&a;</FictionBook>',/DTD/)
  await fails('<!doctype FictionBook SYSTEM "http://outside.invalid/x.dtd"><FictionBook/>',/DTD/)
  await fails(book('<!ENTITY x SYSTEM "file:///etc/passwd">'),/DTD/)
  await fails(book('<section>'.repeat(70)+'</section>'.repeat(70)),/iç içe/)
  await fails(book('<p/>'.repeat(200001)),/öğe/)
  await fails(book('<!-- kapanmayan'),/bozuk/)
  await fails(book('<p a="1'),/bozuk/)
  await fails(book('<p>x</p>','','x-bilinmeyen'),/kodlama/)
  await fails(new Uint8Array([...Buffer.from('<FictionBook><body><p>'),0xfe,0xfd]),/kodlama/)
  await fails(new Uint8Array([0x50,0x4b,3,4,0,0]),/Sıkıştırılmış/)
})

// ---------------------------------------------------------------- Edge

type Win=typeof globalThis&{openDoc(data:string):Promise<DocumentSource>}
const OUTSIDE='outside.invalid'

/** Tek baytlık kod sayfasına çevirir: tarayıcı çözücüsünün tablosu tersine kurulur. */
function encode(text:string,label:string){
  const table=new Map<string,number>()
  const high=new TextDecoder(label).decode(Uint8Array.from({length:128},(_,i)=>128+i))
  Array.from(high).forEach((c,i)=>table.set(c,128+i))
  return Uint8Array.from(Array.from(text),c=>c.charCodeAt(0)<128?c.charCodeAt(0):table.get(c)??assert.fail('kodlanamadı '+c))
}

const rich=`<title><p>Yazar</p><p>Kitap Adı</p></title>
<epigraph><p>Özdeyiş</p><text-author>Bilge</text-author></epigraph>
<section id="a"><title><p>Birinci <emphasis>Bölüm</emphasis></p><empty-line/><p>İlk gün</p></title>
  <p>Düz <strong>kalın</strong> <emphasis>eğik</emphasis> <strikethrough>çizili</strikethrough> H<sub>2</sub>O x<sup>2</sup> <code>kod</code> <style name="x">biçem</style><a l:href="#n1" type="note">[1]</a> <a l:href="https://${OUTSIDE}/">bağ</a><image l:href="#img"/></p>
  <subtitle>* * *</subtitle><empty-line/>
  <poem><title><p>Şiir</p></title><stanza><v>dize bir</v><v>dize iki</v></stanza><text-author>Ozan</text-author><date>1901</date></poem>
  <cite><p>alıntı</p></cite>
  <table><tr><th colspan="2000">başlık</th></tr><tr><td>hücre</td><td rowspan="x">öteki</td></tr></table>
  <image l:href="https://${OUTSIDE}/i.png"/>
  <script xmlns="http://www.w3.org/1999/xhtml">window.pwned=1</script>
  <p onclick="window.pwned=1" style="x:url(https://${OUTSIDE}/)"><iframe xmlns="http://www.w3.org/1999/xhtml" src="https://${OUTSIDE}/">iç metin</iframe><img xmlns="http://www.w3.org/1999/xhtml" src="data:image/png;base64,AA" onerror="window.pwned=1"/>güvenli<![CDATA[ <script>window.pwned=1</script>]]></p>
</section>
<section><section><title><p>Alt bölüm</p></title><p>iç</p></section></section>
<section><title><p>İkinci Bölüm</p></title><section><title><p>Derin</p></title><p>son</p></section></section>`
const notes=`<body name="notes"><title><p>Notlar</p></title><section id="n1"><title><p>1</p></title><p>GİZLİ DİPNOT</p></section></body><binary id="img" content-type="image/png">iVBORw0KGgo=</binary>`

test('real FB2 documents become safe semantic pages with headings and no network',async t=>{
  let browser:Browser
  try{browser=await chromium.launch({channel:'msedge',headless:true})}
  catch{t.skip('Edge bulunamadı');return}
  t.after(()=>browser.close())
  const bundle=(await build({stdin:{contents:`import {openFb2} from './app/fb2.ts'
    window.openDoc=data=>openFb2(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'a.fb2'))`,
    resolveDir:process.cwd(),loader:'js'},bundle:true,format:'iife',write:false,logLevel:'silent'})).outputFiles[0].text
  const tab=await browser.newPage()
  const stray:string[]=[],errors:string[]=[]
  await tab.context().route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.host==='kita.test'&&url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><script src="/app.js"></script>'})
    if(url.host==='kita.test'&&url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:bundle})
    stray.push(url.href)
    return route.abort()
  })
  tab.on('pageerror',e=>errors.push(e.message))
  await tab.goto('http://kita.test/')

  const read=(data:string|Uint8Array)=>tab.evaluate(async data=>{
    const doc=await (window as unknown as Win).openDoc(data)
    const pages:{html:string,text:string,plain:string,format?:string}[]=[],hits:string[]=[]
    for(let i=0;i<doc.count;i++){
      const page=await doc.render(i,600,false)
      document.body.append(page)
      pages.push({html:page.innerHTML,text:await doc.text!(i),plain:page.textContent!,format:page.dataset.format})
    }
    const entries=await doc.outline!()
    for(const e of entries){
      const found=(await doc.render(e.index,600,true)).querySelectorAll(`[data-kita-heading="${e.anchor}"]`)
      hits.push(found.length===1?found[0].localName:'bulunan '+found.length)
    }
    doc.dispose()
    const closed=await doc.render(0,600,false).then(()=>'açık',(e:Error)=>e.message)
    return {count:doc.count,pages,entries,hits,closed,late:(await doc.outline!()).length,pwned:'pwned' in window}
  },Buffer.from(data).toString('base64'))
  const brief=(entries:OutlineEntry[])=>entries.map(e=>[e.title,e.index,e.level])
  const rejects=async(data:string,message:RegExp)=>{
    const got=await tab.evaluate(async data=>(window as unknown as Win).openDoc(data).then(()=>'açıldı',(e:Error)=>e.message),
      Buffer.from(data).toString('base64'))
    assert.match(got,message,data.slice(0,80))
  }

  await t.test('formatting, outline and text; notes, links, images and active content stay out',async()=>{
    const r=await read(book(rich,notes))
    assert.equal(r.count,1)
    const {html,text,plain,format}=r.pages[0]
    assert.equal(format,'fb2')
    for(const part of ['<h1>Yazar<br>Kitap Adı</h1>','<blockquote><p>Özdeyiş</p><p><cite>Bilge</cite></p></blockquote>',
      '<strong>kalın</strong> <em>eğik</em> <s>çizili</s> H<sub>2</sub>O x<sup>2</sup> <code>kod</code> biçem<sup role="button" tabindex="0" data-footnote="" aria-expanded="false" aria-label="Dipnot [1]">[1]</sup> bağ</p>',
      '<p><strong>* * *</strong></p><br>','<p><strong>Şiir</strong></p>','<p>dize bir<br>dize iki</p>','<p><cite>Ozan</cite></p>',
      '<blockquote><p>alıntı</p></blockquote>','<th colspan="100">başlık</th>','<td>öteki</td>'])
      assert(html.includes(part),part+' yok: '+html)
    assert.doesNotMatch(html,/<(a|img|image|script|iframe|style|object|embed|svg)[\s>]|href|src=|onclick|onerror|style=|data:/)
    assert.match(plain,/güvenli <script>window\.pwned=1<\/script>/,'CDATA düz metin kalır')
    assert.doesNotMatch(plain,/GİZLİ DİPNOT|Notlar|Meta-veri|iVBOR|window\.pwned=1window/)
    assert.equal(r.pwned,false)
    assert.deepEqual(brief(r.entries),[['Birinci Bölüm İlk gün',0,0],['Alt bölüm',0,0],['İkinci Bölüm',0,0],['Derin',0,1]])
    assert.deepEqual(r.hits,['h2','h3','h2','h3'])
    // Arama metni blokları ayırır, satır içi biçimleri bölmez.
    assert.match(text,/Birinci Bölüm\n[\s\S]*İlk gün/)
    assert.match(text,/dize bir\n\s*dize iki/)
    assert.match(text,/H2O/)
    assert.equal(text.replace(/\n/g,''),plain.replace(/\n/g,''))
    assert.match(r.closed,/kapatıldı/)
    assert.equal(r.late,0)
  })
  await t.test('long books split into ordered pages without losing text',async()=>{
    const paragraph=(id:string)=>`<p>${id} ${'sözcük '.repeat(300)}</p>`
    const chapter=(n:number,size:number)=>`<section><title><p>B${n}</p></title>${Array.from({length:size},(_,i)=>paragraph(`m${n}.${i}.`)).join('')}</section>`
    const r=await read(book(chapter(1,2)+chapter(2,1)+chapter(3,25)+'<section><title><p>B4</p></title><p>kısa</p></section>'))
    assert(r.count>=4&&r.count<=8,'sayfa '+r.count)
    const all=r.pages.map(p=>p.text).join('\n')
    assert.deepEqual(all.match(/m\d+\.\d+\./g),[...['m1.0.','m1.1.','m2.0.'],...Array.from({length:25},(_,i)=>`m3.${i}.`)])
    assert(r.pages.every(p=>p.plain.length<=23000))
    assert.deepEqual(r.entries.map(e=>e.title),['B1','B2','B3','B4'])
    for(const e of r.entries)assert(r.pages[e.index].plain.includes(e.title))
    // Yeni bölüm, dolu sayfaya eklenmez.
    assert(r.entries[1].index>r.entries[0].index)
  })
  await t.test('Turkish and Cyrillic encodings',async()=>{
    const turkish='Çığ, İstanbul’da öğle şöleni: ĞÜŞİÖÇ ığüşöç',cyrillic='Ведьмак Геральт из Ривии — съешь ещё'
    const body=(s:string,encoding:string)=>book(`<section><title><p>${s}</p></title><p>${s}</p></section>`,'',encoding)
    const check=async(data:Uint8Array,expected:string)=>{
      const r=await read(data)
      assert.equal(r.entries[0].title,expected)
      assert(r.pages[0].plain.includes(expected))
    }
    await check(encode(body(turkish,'windows-1254'),'windows-1254'),turkish)
    await check(encode(body(turkish,'ISO-8859-9'),'windows-1254'),turkish)
    await check(encode(body(cyrillic,'windows-1251'),'windows-1251'),cyrillic)
    await check(encode(body(cyrillic.replace(' —',''),'KOI8-R'),'koi8-r'),cyrillic.replace(' —',''))
    await check(Buffer.from(body(turkish+cyrillic,'utf-8')),turkish+cyrillic)
    await check(Buffer.from('\ufeff'+body(turkish,'utf-8')),turkish)
    const wide=Buffer.from('\ufeff'+body(cyrillic,'UTF-16'),'utf16le')
    await check(wide,cyrillic)
    await check(Buffer.from(wide).swap16(),cyrillic)
    await check(wide.subarray(2),cyrillic)
    // Decomposed input matches composed search terms.
    await check(Buffer.from(body(turkish.normalize('NFD'),'utf-8')),turkish)
  })
  const bodies=(...list:string[])=>`<FictionBook ${NS}><description/>${list.join('')}</FictionBook>`
  const named=(name:string,text:string)=>`<body name="${name}"><title><p>${name} başlığı</p></title><section><title><p>1</p></title><p>${text}</p></section></body>`
  await t.test('footnote or comment bodies never stand in for a missing main body',async()=>{
    for(const data of [bodies(named('notes','dipnot')),bodies(named('comments','yorum')),
      bodies(named('notes','dipnot'),named('comments','yorum')),bodies('<body><section/></body>',named('notes','dipnot'))])
      await rejects(data,/ana metin yok/)
  })
  await t.test('all unnamed bodies are read in order, named ones are skipped wherever they are',async()=>{
    const main=(n:string)=>`<body><section><title><p>${n}</p></title><p>${n} metni</p></section></body>`
    const r=await read(bodies(named('notes','GİZLİ DİPNOT'),main('Bir'),named('comments','GİZLİ YORUM'),main('İki')))
    const all=r.pages.map(p=>p.plain).join('')
    assert.equal(all,'BirBir metniİkiİki metni')
    assert.deepEqual(r.entries.map(e=>e.title),['Bir','İki'])
  })
  await t.test('broken or foreign documents fail with Turkish messages',async()=>{
    await rejects(book('<section><p>açık</section>'),/bozuk/)
    await rejects(book('<section><p>&nbsp;</p></section>'),/bozuk/)
    await rejects(book('<section><p>yarım'),/bozuk/)
    await rejects('<html><body><p>x</p></body></html>',/FictionBook/)
    await rejects(`<FictionBook ${NS}><description/></FictionBook>`,/metin/)
    await rejects(book('<section><empty-line/><image/></section>'),/metin/)
    await rejects('düz yazı',/bozuk/)
  })
  assert.deepEqual(stray,[])
  assert.deepEqual(errors,[])
})
