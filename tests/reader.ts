// Kıta dosya okuyucusu: sentetik belgelerle Edge regresyonları. Çalıştır: node tests/reader.ts
import {after,before,test} from 'node:test'
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {strToU8,zipSync} from 'fflate'
import {chromium,type Browser,type Page} from 'playwright-core'
import type {Music,Track} from '../app/core.ts'
import {player} from '../player.ts'
import {makeServer} from '../server.ts'

const TIMEOUT=8000
// Belge metinlerinde ve adlarında geçer. Hiçbir ağ isteğinde görünmemeli.
const SECRET='mahremkelime'
const OUTSIDE='outside.invalid'
const PIXEL=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')

// ---------------------------------------------------------------- Sahte müzik ve sunucu

const music:Music=JSON.parse(readFileSync('assets/music.json','utf8'))
const tracks=Object.values(music).flatMap(g=>g.tracks)
let track:Track|undefined,playing=false
let commands:string[]=[]
const mock=player(async(cmd,arg)=>{
  if(cmd!=='now-playing')commands.push(cmd)
  if(cmd==='play-uri'){track=tracks.find(t=>t.uri===arg);playing=true}
  if(cmd==='play')playing=true
  if(cmd==='pause')playing=false
  return [playing?'playing':'paused',track?.title,track?.artist,'',0,10000,70,'off','off'].join('\t')
},async()=>{})

const temporary=mkdtempSync(join(tmpdir(),'kita-reader-'))
// before başarısız olsa da geçici belgeler kalmasın.
process.on('exit',()=>rmSync(temporary,{recursive:true,force:true}))
const server=makeServer(mock,join(temporary,'place.json'))
let browser:Browser|undefined,url=''

before(async()=>{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address=server.address()
  if(!address||typeof address==='string')throw Error('Sunucu adresi yok')
  url='http://127.0.0.1:'+address.port
  const bundle=await fetch(url+'/reader.js')
  assert.equal(bundle.status,200,'app/reader.ts derlenemedi: '+await bundle.text().then(t=>t.slice(0,300)))
  browser=await chromium.launch({channel:'msedge',headless:true})
})
after(async()=>{
  await browser?.close()
  server.close()
  server.closeAllConnections()
})

// ---------------------------------------------------------------- Sentetik belgeler

function save(name:string,data:string|Uint8Array){
  const path=join(temporary,name)
  mkdirSync(dirname(path),{recursive:true})
  writeFileSync(path,data)
  return path
}
type Parts=Record<string,string|Uint8Array>
const pack=(parts:Parts,level:0|6=6)=>zipSync(Object.fromEntries(
  Object.entries(parts).map(([name,data])=>[name,typeof data==='string'?strToU8(data):data])),{level})

/** Her sayfada farklı yerde bir kutu ve ayırt edici metin bulunan geçerli PDF. */
function pdf(count:number){
  const objects=['<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> >>',
    `<< /Type /Pages /Count ${count} /Kids [${Array.from({length:count},(_,i)=>4+i*2+' 0 R').join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for(let n=1;n<=count;n++){
    const content=`${20*n} 40 60 60 re f BT /F1 18 Tf 30 240 Td (${SECRET} yaprak${n}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length+2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  }
  let out='%PDF-1.4\n'
  const offsets=objects.map((body,i)=>{
    const at=out.length
    out+=`${i+1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const start=out.length
  out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')
  return out+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
}

const xhtml=(body:string,head='')=>`<?xml version="1.0" encoding="utf-8"?>${head}<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`
const epubParts=(chapters:string[]):Parts=>({
  mimetype:'application/epub+zip',
  'META-INF/container.xml':'<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'OPS/book.opf':`<package xmlns="http://www.idpf.org/2007/opf"><manifest>${chapters.map((_,i)=>`<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_,i)=>`<itemref idref="c${i}"/>`).join('')}</spine></package>`,
  'OPS/pixel.png':PIXEL,
  ...Object.fromEntries(chapters.map((c,i)=>[`OPS/c${i}.xhtml`,c]))
})
const chapters=(...names:string[])=>names.map(name=>xhtml(`<h1>${name}</h1><p>${SECRET}</p>`))
const relationships=(...items:[id:string,target:string,extra?:string][])=>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([id,target,extra=''])=>`<Relationship Id="${id}" Type="t" Target="${target}" ${extra}/>`).join('')}</Relationships>`
const R='xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const W='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const A='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'

const hostile=`
<h1>Güvenli başlık</h1><p>${SECRET} görünür paragraf</p>
<script>window.pwned=1</script><script src="https://${OUTSIDE}/x.js"></script>
<img src="yok.png" onerror="window.pwned=2"><img src="https://${OUTSIDE}/izle.png" srcset="https://${OUTSIDE}/izle2.png 2x" alt="uzak">
<svg onload="window.pwned=3"><image href="https://${OUTSIDE}/s.svg"></image><script>window.pwned=4</script></svg>
<iframe src="https://${OUTSIDE}/f"></iframe><iframe srcdoc="<script>parent.pwned=5</script>"></iframe>
<object data="https://${OUTSIDE}/o"></object><embed src="https://${OUTSIDE}/e">
<video src="https://${OUTSIDE}/v.mp4" poster="https://${OUTSIDE}/p.png" autoplay></video><audio src="https://${OUTSIDE}/a.mp3" autoplay></audio>
<link rel="stylesheet" href="https://${OUTSIDE}/c.css"><style>@import url(https://${OUTSIDE}/i.css); #docClose,#docNext{display:none!important}</style>
<meta http-equiv="refresh" content="0;url=https://${OUTSIDE}/r"><base href="https://${OUTSIDE}/">
<p style="background:url(https://${OUTSIDE}/b.png);position:fixed;inset:0;z-index:9999">stilli paragraf</p>
<a href="javascript:window.pwned=6">tuzak</a><form action="https://${OUTSIDE}/post"><input name="q" autofocus onfocus="window.pwned=7"></form>
<div id="docNext">sahte kimlik</div><div id="docMarks">sahte kimlik</div><p>son paragraf</p>`

// ---------------------------------------------------------------- Yardımcılar

/** Yeni oturumda sayfa açar. Her test sonunda hata, dış istek ve içerik sızıntısı denetlenir. */
function scenario(name:string,run:(page:Page)=>Promise<void>,viewport={width:900,height:760}){
  test(name,async()=>{
    const context=await browser!.newContext({viewport,reducedMotion:'reduce'})
    context.setDefaultTimeout(TIMEOUT)
    const problems:string[]=[]
    const outside=(address:URL)=>/^(https?|wss?):$/.test(address.protocol)&&address.origin!==url
    // Dışarıya giden her istek ağa çıkmadan kesilir.
    await context.route(outside,route=>{problems.push('dış istek: '+route.request().url());return route.abort()})
    // Test, yerel görsellere bağlı kalmasın.
    await context.route(address=>/^\/(theme|cover)\//.test(address.pathname),route=>route.fulfill({contentType:'image/png',body:PIXEL}))
    context.on('request',request=>{
      const sent=request.url()+(request.postData()??'')
      if(!/^(blob|data):/.test(request.url())&&sent.includes(SECRET))problems.push('belge içeriği gönderildi: '+request.url())
    })
    const page=await context.newPage()
    page.on('pageerror',e=>problems.push('sayfa hatası: '+e.message))
    page.on('dialog',d=>{problems.push('iletişim kutusu: '+d.message());void d.dismiss()})
    playing=false;track=undefined
    try{
      await start(page)
      commands=[]
      await run(page)
      assert.deepEqual(problems,[])
    }catch(e){
      if(problems.length)console.error(name,problems)
      throw e
    }finally{await context.close()}
  })
}
async function start(page:Page){
  await page.goto(url)
  await page.waitForSelector('#toggle svg')
}
const open=(page:Page,path:string)=>page.setInputFiles('#documentFile',path)
/** Belge alanında metin görünene kadar bekler. */
const shows=(page:Page,text:string|RegExp)=>page.locator('#docPage').filter({hasText:text}).waitFor()
const content=(page:Page)=>page.locator('#docPage').innerText()
const at=(page:Page,n:number)=>page.waitForFunction(v=>document.querySelector<HTMLInputElement>('#docNumber')!.value===v,String(n))
const isOpen=(page:Page)=>page.locator('#viewer').evaluate(d=>(d as HTMLDialogElement).open)
async function close(page:Page){
  await page.click('#docClose')
  await page.waitForFunction(()=>!document.querySelector<HTMLDialogElement>('#viewer')!.open)
}
async function options(page:Page){
  if(!await page.locator('#docOptions').isVisible())await page.click('#docPrefs')
  await page.waitForSelector('#docOptions:not([hidden])')
}
async function jump(page:Page,n:number){
  await page.fill('#docNumber',String(n))
  await page.press('#docNumber','Enter')
  await at(page,n)
}
/** Çizimi biten PDF sayfasının görüntüsü; boş tuval sayılmaz. */
async function drawn(page:Page,previous=''){
  const handle=await page.waitForFunction(old=>{
    const canvas=document.querySelector<HTMLCanvasElement>('#docPage canvas')
    if(!canvas?.width||!canvas.height)return false
    const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data
    let low=255,high=0
    for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]){low=Math.min(low,pixels[i]);high=Math.max(high,pixels[i])}
    const image=canvas.toDataURL()
    return high-low>60&&image!==old&&image
  },previous)
  return await handle.jsonValue() as string
}
/** Açılamayan dosya: anlaşılır uyarı verilir. */
async function refused(page:Page,path:string){
  // Önceki dosyanın uyarısı bu dosya için sayılmasın.
  await page.evaluate(()=>{for(const id of ['docNotice','error'])document.getElementById(id)!.textContent=''})
  await open(page,path)
  // Okuyucu hiç açılmadıysa uyarı ana ekrandadır.
  await page.locator('#viewer[open] #docNotice:visible, body:not(:has(#viewer[open])) #error:visible').filter({hasText:/bozuk|eksik|okunam|açılam|gösterilem|desteklen|geçer|güvenli|değil/i}).waitFor()
}
/** Belge alanında kalan etkin ya da dışarı bağlanan işaretleme. */
const danger=(page:Page)=>page.locator('#docPage').evaluate((root,host)=>{
  const found:string[]=[]
  for(const el of root.querySelectorAll('*')){
    const tag=el.localName
    if(/^(script|iframe|object|embed|form|base|meta|link|style)$/.test(tag))found.push(tag)
    for(const {name,value} of el.attributes){
      if(/^on/i.test(name)||/^\s*(javascript|vbscript):/i.test(value))found.push(tag+' '+name)
      // Kullanıcının tıklayacağı bağlantı kalabilir, kendiliğinden yüklenen adres kalamaz.
      if(value.includes(host)&&!(tag==='a'&&name==='href'))found.push(tag+' '+name)
    }
  }
  return found
},OUTSIDE)
async function harmless(page:Page){
  assert.deepEqual(await danger(page),[])
  assert.equal(await page.evaluate(()=>(window as any).pwned),undefined,'belgedeki kod çalıştı')
  assert.equal(new URL(page.url()).origin,url)
  for(const id of ['docNext','docMarks','docClose'])assert.equal(await page.locator(`[id="${id}"]`).count(),1,id+' kimliği belge tarafından çoğaltıldı')
  await close(page)
}

// ---------------------------------------------------------------- Biçimler

scenario('PDF iki sayfa çizilir, gezilir ve metni akışta okunur',async page=>{
  await open(page,save(SECRET+'-iki.pdf',pdf(2)))
  const first=await drawn(page)
  await at(page,1)
  assert.match(await page.textContent('#docCount')??'',/2/)
  assert.match(await page.textContent('#docName')??'',new RegExp(SECRET))
  await page.click('#docNext');await at(page,2)
  const second=await drawn(page,first)
  assert.notEqual(second,first)
  await page.click('#docPrev');await at(page,1)
  await drawn(page,second)
  await jump(page,2)
  await options(page)
  await page.check('#pdfText')
  await shows(page,'yaprak2')
  assert.doesNotMatch(await content(page),/yaprak1/)
  await page.uncheck('#pdfText')
  await drawn(page)
})

scenario('Markdown biçimlenir, tehlikeli etiketler ve dış istekler atılır',async page=>{
  await open(page,save('not.md',`# Bölüm başlığı\n\n**kalın** metin\n\n- madde\n\n![uzak](https://${OUTSIDE}/md.png)\n\n[tuzak](javascript:window.pwned=8)\n\n${hostile}\n`))
  await shows(page,'son paragraf')
  assert.equal(await page.locator('#docPage h1').first().innerText(),'Bölüm başlığı')
  assert.equal(await page.locator('#docPage strong').first().innerText(),'kalın')
  assert.equal(await page.locator('#docPage li').first().innerText(),'madde')
  await harmless(page)
})

scenario('HTML yalnızca zararsız içeriğiyle gösterilir',async page=>{
  await open(page,save('sayfa.html','<!doctype html><html><body onload="window.pwned=9">'+hostile+'</body></html>'))
  await shows(page,'görünür paragraf')
  await shows(page,'son paragraf')
  await harmless(page)
})

scenario('TXT işaretlemeyi yorumlamaz, Türkçe karakterleri korur',async page=>{
  await open(page,save('duz.txt','\ufeffŞu ağaç, İnce ığdır.\r\n<b>etiket</b> & <script>window.pwned=1</script>\r\n'))
  await shows(page,'Şu ağaç, İnce ığdır.')
  assert((await content(page)).includes('<b>etiket</b> & <script>window.pwned=1</script>'))
  assert.equal(await page.locator('#docPage b').count(),0)
  await harmless(page)
})

scenario('CSV tırnak, virgül ve satır sonlarını hücrelerde korur',async page=>{
  await open(page,save('liste.csv','ad,not\r\n"Nehir, Kıyı","iki\nsatır"\r\n"tırnak ""içi""",<img src=x onerror=window.pwned=1>\r\n'))
  await shows(page,'Nehir, Kıyı')
  const cells=(await page.locator('#docPage :is(td,th)').allTextContents()).map(s=>s.trim())
  for(const cell of ['ad','not','Nehir, Kıyı','iki\nsatır','tırnak "içi"','<img src=x onerror=window.pwned=1>'])
    assert(cells.includes(cell),'eksik hücre: '+cell+' / '+JSON.stringify(cells))
  assert.equal(await page.locator('#docPage img').count(),0)
  await harmless(page)
})

scenario('EPUB bölümleri sırayla ve temizlenmiş olarak açılır',async page=>{
  const body=`<h1>Nehir bölümü</h1><p>${SECRET}</p><img src="pixel.png" alt="yerel"/><img src="https://${OUTSIDE}/e.png" alt="uzak"/>
    <script>window.pwned=1</script><p onclick="window.pwned=2" style="background:url(https://${OUTSIDE}/b.png)">son paragraf</p><a href="javascript:window.pwned=3">tuzak</a><div id="docNext">sahte</div>`
  await open(page,save('kitap.epub',pack(epubParts([xhtml(body),...chapters('Orman bölümü')]))))
  await shows(page,'Nehir bölümü')
  await shows(page,'son paragraf')
  await page.waitForFunction(()=>[...document.querySelectorAll<HTMLImageElement>('#docPage img')].some(i=>i.src.startsWith('blob:')&&i.naturalWidth===1))
  assert.deepEqual(await danger(page),[])
  await page.click('#docNext')
  await shows(page,'Orman bölümü')
  await at(page,2)
  assert.doesNotMatch(await content(page),/Nehir bölümü/)
  await harmless(page)
})

scenario('DOCX başlık, biçim, tablo ve sayfa sonunu korur',async page=>{
  const text=(t:string,props='')=>`<w:r>${props}<w:t>${t}</w:t></w:r>`
  await open(page,save('belge.docx',pack({
    'word/document.xml':`<w:document ${W} ${R} ${A}><w:body>
      <w:p><w:pPr><w:pStyle w:val="Baslik"/></w:pPr>${text('Birinci başlık')}</w:p>
      <w:p>${text('koyu','<w:rPr><w:b/></w:rPr>')}${text(' &lt;script&gt;düz&lt;/script&gt;')}<w:r><w:drawing><a:blip r:embed="uzak"/></w:drawing></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p>${text('hücre bir')}</w:p></w:tc><w:tc><w:p>${text('hücre iki')}</w:p></w:tc></w:tr></w:tbl>
      <w:p><w:r><w:br w:type="page"/></w:r></w:p><w:p>${text('İkinci sayfa metni')}</w:p></w:body></w:document>`,
    'word/styles.xml':`<w:styles ${W}><w:style w:styleId="Baslik"><w:name w:val="heading 1"/></w:style></w:styles>`,
    'word/_rels/document.xml.rels':relationships(['uzak',`https://${OUTSIDE}/w.png`,'TargetMode="External"'])
  })))
  await shows(page,'Birinci başlık')
  assert.equal(await page.locator('#docPage h1').innerText(),'Birinci başlık')
  assert.equal(await page.locator('#docPage strong').innerText(),'koyu')
  assert((await content(page)).includes('<script>düz</script>'))
  assert.deepEqual((await page.locator('#docPage td').allInnerTexts()).map(s=>s.trim()),['hücre bir','hücre iki'])
  await page.click('#docNext')
  await shows(page,'İkinci sayfa metni')
  await harmless(page)
})

scenario('XLSX sayfaları, ortak metinleri ve hücre konumlarını okur',async page=>{
  const M='xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  await open(page,save('tablo.xlsx',pack({
    'xl/workbook.xml':`<workbook ${M} ${R}><sheets><sheet name="Yaz" sheetId="1" r:id="r1"/><sheet name="Kış" sheetId="2" r:id="r2"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':relationships(['r1','worksheets/sheet1.xml'],['r2','worksheets/sheet2.xml']),
    'xl/sharedStrings.xml':`<sst ${M}><si><t>çiçek</t></si><si><r><t>par</t></r><r><t>çalı</t></r></si></sst>`,
    'xl/worksheets/sheet1.xml':`<worksheet ${M}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="B2"><v>42.5</v></c></row></sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml':`<worksheet ${M}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>kar tanesi</t></is></c></row></sheetData></worksheet>`
  })))
  await shows(page,'çiçek')
  const rows=await page.locator('#docPage tr').evaluateAll(list=>list.map(r=>[...r.querySelectorAll('td,th')].map(c=>c.textContent)))
  assert.deepEqual(rows.slice(-2),[['çiçek','','parçalı'],['','42.5','']])
  await page.click('#docNext')
  await shows(page,'kar tanesi')
  await harmless(page)
})

scenario('ODT, PPTX ve CBZ arşivleri açılır',async page=>{
  await open(page,save('metin.odt',pack({
    mimetype:'application/vnd.oasis.opendocument.text',
    'content.xml':'<o:document-content xmlns:o="urn:o" xmlns:t="urn:t"><o:body><o:text><t:h t:outline-level="2">Açık belge</t:h><t:p>odt metni</t:p></o:text></o:body></o:document-content>'
  })))
  await shows(page,'odt metni')
  assert.equal(await page.locator('#docPage h2').innerText(),'Açık belge')
  const P='xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
  const slide=(t:string)=>`<p:sld ${P} ${A}><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  await open(page,save('sunum.pptx',pack({
    'ppt/presentation.xml':`<p:presentation ${P} ${R}><p:sldIdLst><p:sldId id="1" r:id="b"/><p:sldId id="2" r:id="a"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels':relationships(['a','slides/slide1.xml'],['b','slides/slide2.xml']),
    'ppt/slides/slide1.xml':slide('kapanış slaytı'),'ppt/slides/slide2.xml':slide('açılış slaytı')
  })))
  await shows(page,'açılış slaytı')
  await page.click('#docNext')
  await shows(page,'kapanış slaytı')
  await open(page,save('cizgi.cbz',pack({'10.png':PIXEL,'2.png':PIXEL,'not.txt':'görsel değil'})))
  await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('#docPage img')?.naturalWidth===1)
  await at(page,1)
  assert.match(await page.textContent('#docCount')??'',/2/)
})

scenario('Hızlı gezinme ve art arda açılan dosyalarda son istek kazanır',async page=>{
  await open(page,save('hizli.pdf',pdf(5)))
  await drawn(page)
  await options(page)
  await page.check('#pdfText')
  await shows(page,'yaprak1')
  await page.evaluate(()=>{for(let i=0;i<3;i++)document.getElementById('docNext')!.click()})
  await shows(page,'yaprak4')
  await at(page,4)
  assert.equal((await content(page)).match(/yaprak/g)?.length,1,'eski sayfanın çizimi de eklendi')
  const last=save('son.txt','son açılan belge')
  await open(page,save('once.pdf',pdf(9)))
  await open(page,last)
  await shows(page,'son açılan belge')
  assert.equal(await page.textContent('#docName'),'son.txt')
  assert.match(await page.textContent('#docCount')??'',/\b1\b/)
  assert.equal(await page.locator('#docPage canvas').count(),0)
})

// ---------------------------------------------------------------- Bozuk dosyalar

scenario('Bozuk ve güvensiz dosyalar uyarı verir, okuyucu kullanılabilir kalır',async page=>{
  await refused(page,save('bozuk.pdf','%PDF-1.4\nbozuk veri'))
  const book=pack(epubParts(chapters('Sağlam bölüm')),0)
  await refused(page,save('yarim.epub',book.slice(0,book.length>>1)))
  // Aynı boyutta değiştirilmiş içerik CRC denetiminden geçmemeli.
  const tampered=Buffer.from(book),where=tampered.indexOf(SECRET)
  assert(where>0)
  tampered.write('kurcalanmis!',where,'latin1')
  await refused(page,save('kurcali.epub',tampered))
  assert.doesNotMatch(await page.locator('#docPage').textContent()??'',/kurcalanmis!/)
  await refused(page,save('varlik.epub',pack(epubParts([xhtml('<p>&amp;x;</p>'.replace('&amp;','&'),`<!DOCTYPE html [<!ENTITY x SYSTEM "https://${OUTSIDE}/x">]>`)]))))
  await refused(page,save('program.exe',Buffer.from([77,90,0,1,2,3,0,255])))
  await open(page,save('saglam.epub',book))
  await shows(page,'Sağlam bölüm')
  assert.equal(await page.locator('#docNotice').isVisible(),false,'eski hata uyarısı kaldı')
  await close(page)
  await open(page,save('saglam.txt','yeniden açıldı'))
  await shows(page,'yeniden açıldı')
})

// ---------------------------------------------------------------- Konum, ayraç, görünüm

scenario('Konum dosyaya göre saklanır, yenilemede korunur ve unutulabilir',async page=>{
  const book=save('konum/roman.epub',pack(epubParts(chapters('Bir','İki','Üç'))))
  const other=save('baska/roman.epub',pack(epubParts(chapters('Bambaşka uzun kapı','Son kapı'))))
  await open(page,book)
  await shows(page,'Bir')
  await jump(page,3)
  await shows(page,'Üç')
  await close(page)
  // Aynı adlı farklı kitap ötekinin konumunu almaz.
  await open(page,other)
  await shows(page,'Bambaşka uzun kapı')
  await at(page,1)
  await close(page)
  await start(page)
  await open(page,book)
  await shows(page,'Üç')
  await at(page,3)
  await options(page)
  await page.click('#docForget')
  if(await isOpen(page))await close(page)
  await start(page)
  await open(page,book)
  await shows(page,'Bir')
  await at(page,1)
})

scenario('PDF konumu ve ayraçlar yenilemeden sonra kalır',async page=>{
  const file=save('ayrac.pdf',pdf(3))
  await open(page,file)
  await drawn(page)
  await jump(page,2)
  await page.click('#docMark')
  await jump(page,3)
  await start(page)
  await open(page,file)
  await at(page,3)
  await drawn(page)
  await page.click('#docMarked')
  const mark=page.locator('#docMarks button').filter({hasText:/2/}).first()
  await mark.waitFor()
  await mark.click()
  await at(page,2)
  await drawn(page)
})

scenario('Yazı boyutu, zemin ve arama çalışır',async page=>{
  const file=save('ara.txt','nehir kıyısı\n\norman yolu\n\nyine nehir')
  await open(page,file)
  await shows(page,'orman yolu')
  const size=()=>page.locator('#docPage').evaluate(root=>{
    const node=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,n=>n.textContent?.includes('orman')?1:2).nextNode()!
    const range=document.createRange()
    range.selectNodeContents(node)
    return Math.max(...[...range.getClientRects()].map(r=>r.height))
  })
  const ground=()=>page.evaluate(()=>['viewer','docScroll','docPage'].map(id=>{
    const s=getComputedStyle(document.getElementById(id)!)
    return [s.backgroundColor,s.color,s.filter].join()
  }).join(';'))
  await options(page)
  const old=await size()
  await page.click('#docPlus')
  await page.waitForFunction(()=>document.querySelector('#docReset')?.textContent?.trim()!=='100%')
  assert(await size()>old,'yazı büyümedi')
  await page.click('#docReset')
  assert.equal(await size(),old)
  const looks=new Set<string>()
  for(const tone of ['cream','day','night']){await page.selectOption('#docTone',tone);looks.add(await ground())}
  assert.equal(looks.size,3,'zeminler aynı görünüyor')
  const night=await ground()
  await start(page)
  await open(page,file)
  await shows(page,'orman yolu')
  assert.equal(await page.inputValue('#docTone'),'night')
  assert.equal(await ground(),night)
  await page.click('#docFind')
  await page.fill('#docQuery','nehir')
  await page.press('#docQuery','Enter')
  await page.waitForFunction(()=>/[12]/.test(document.querySelector('#docMatches')?.textContent??''))
  const hit=await page.textContent('#docMatches')
  await page.fill('#docQuery','bulunmayan')
  await page.press('#docQuery','Enter')
  await page.waitForFunction(old=>document.querySelector('#docMatches')?.textContent!==old,hit)
  assert.doesNotMatch(await page.textContent('#docMatches')??'',/[1-9]/)
  await shows(page,'orman yolu')
})

// ---------------------------------------------------------------- Müzik ve kabuk

scenario('Belge gezintisi çalan müziği ve kitap sayfasını değiştirmez',async page=>{
  await page.click('#toggle')
  await page.waitForFunction(()=>document.querySelector('#connection')?.textContent?.includes('Çalıyor'))
  const book=await page.inputValue('#page'),song=await page.textContent('#track')
  const label=await page.getAttribute('#toggle','aria-label')
  commands=[]
  await open(page,save('muzik.pdf',pdf(12)))
  await drawn(page)
  await page.click('#docNext');await at(page,2)
  await jump(page,8)
  await page.locator('#docScroll').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  await close(page)
  assert.deepEqual(commands,[],'okuyucu müzik komutu gönderdi')
  assert.equal(playing,true)
  assert.equal(await page.inputValue('#page'),book)
  assert.equal(await page.textContent('#track'),song)
  assert.equal(await page.getAttribute('#toggle','aria-label'),label)
})

scenario('Müzik düğmesi belgeyi kapatmadan oynatır ve duraklatır',async page=>{
  await open(page,save('dugme.epub',pack(epubParts(chapters('Bir','İki')))))
  await shows(page,'Bir')
  await jump(page,2)
  assert.deepEqual(commands,[],'dosya açmak müziği başlattı')
  await page.click('#docMusic')
  await page.waitForFunction(()=>document.querySelector('#connection')?.textContent?.includes('Çalıyor'))
  await page.click('#docMusic')
  await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Duraklatıldı')
  assert.equal(playing,false)
  assert.equal(await isOpen(page),true)
  await at(page,2)
})

scenario('Sayfa eşleme isteğe bağlıdır ve duran müziği başlatmaz',async page=>{
  const book=await page.inputValue('#page')
  await open(page,save('esle.pdf',pdf(12)))
  await drawn(page)
  await jump(page,9)
  assert.equal(await page.inputValue('#page'),book)
  await options(page)
  assert.equal(await page.isChecked('#docLink'),false)
  await page.check('#docLink')
  await jump(page,8)
  await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('#page')!.value==='8')
  assert.deepEqual(commands,[])
})

scenario('Dosya seçici düğme ve Ctrl+O ile açılır, Escape belgeyi kapatır',async page=>{
  const file=save('secici.txt','seçilen belge')
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#readerOpen')])
  await chooser.setFiles(file)
  await shows(page,'seçilen belge')
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.querySelector<HTMLDialogElement>('#viewer')!.open)
  await Promise.all([page.waitForEvent('filechooser'),page.keyboard.press('Control+o')])
})

scenario('Dar ekranda denetimler ekrana sığar',async page=>{
  const wide=Array.from({length:30},(_,i)=>'sütun'+i).join(',')
  await open(page,save('genis.csv',wide+'\n'+wide+'\n'))
  await shows(page,'sütun29')
  await options(page)
  const overflow=await page.evaluate(()=>['docOpen','docFind','docPrefs','docClose','docTone','docPrev','docNumber','docNext','docMark','docMarked','docMusic'].filter(id=>{
    const r=document.getElementById(id)!.getBoundingClientRect()
    return !r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1
  }))
  assert.deepEqual(overflow,[])
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
},{width:320,height:640})

scenario('Türkçe arama ve kapatınca kaydırma konumu korunur',async page=>{
  const file=save('ilerleme.txt','İnce IŞIK\n'+'Uzun bir yol.\n'.repeat(150))
  await open(page,file)
  await shows(page,'İnce')
  await page.click('#docFind')
  for(const [term,match] of [['ince','İnce'],['ışık','IŞIK']]){
    await page.fill('#docQuery',term)
    assert.equal(await page.locator('#docPage mark').first().textContent(),match)
  }
  await page.click('#docFind')
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=900})
  await close(page)
  await open(page,file)
  await shows(page,'İnce')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop>850)
})

scenario('Yalnızca yükseklik değişince PDF sayfa girişi silinmez',async page=>{
  await open(page,save('klavye.pdf',pdf(12)))
  await drawn(page)
  await page.fill('#docNumber','10')
  await page.setViewportSize({width:375,height:510})
  await page.waitForTimeout(330)
  assert.equal(await page.inputValue('#docNumber'),'10')
},{width:375,height:750})
