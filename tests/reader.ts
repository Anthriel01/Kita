// Kıta dosya okuyucusu: sentetik belgelerle Edge regresyonları. Çalıştır: node tests/reader.ts
import {after,before,test} from 'node:test'
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,dirname,join} from 'node:path'
import {strToU8,zipSync} from 'fflate'
import {chromium,type Browser,type Page} from 'playwright-core'
import type {Music,Track} from '../app/core.ts'
import {player} from '../player.ts'
import {makeServer} from '../server.ts'
import {spreadPdf} from './fixtures/spread-pdf.ts'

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

/** Her sayfada farklı yerde bir kutu ve ayırt edici metin bulunan geçerli PDF. `line` boşsa sayfada metin olmaz. */
function pdf(count:number,line=(n:number)=>SECRET+' yaprak'+n){
  const objects=['<< /Type /Catalog /Pages 2 0 R /OpenAction << /S /JavaScript /JS (app.alert\\(1\\)) >> >>',
    `<< /Type /Pages /Count ${count} /Kids [${Array.from({length:count},(_,i)=>4+i*2+' 0 R').join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for(let n=1;n<=count;n++){
    const content=`${20*n} 40 60 60 re f`+(line(n)?` BT /F1 18 Tf 30 240 Td (${line(n)}) Tj ET`:'')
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
function scenario(name:string,run:(page:Page)=>Promise<void>,viewport={width:900,height:760},touch=false){
  test(name,async()=>{
    const context=await browser!.newContext({viewport,reducedMotion:'reduce',hasTouch:touch,isMobile:touch})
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
/** Aa: yalnızca görünüm ayarları. */
async function options(page:Page){
  if(!await page.locator('#docOptions').isVisible())await page.click('#docPrefs')
  await page.waitForSelector('#docOptions:not([hidden])')
}
/** Dosya adı: belge işlemleri. */
async function fileMenu(page:Page){
  if(!await page.locator('#docMenu').isVisible())await page.click('#docMenuButton')
  await page.waitForSelector('#docMenu:not([hidden])')
}
/** Tek ayraç düğmesi: işaretleme, not ve liste. */
async function marksPanel(page:Page){
  if(!await page.locator('#docMarks').isVisible())await page.click('#docMark')
  await page.waitForSelector('#docMarks:not([hidden])')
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
  for(const id of ['docNext','docMarks','docClose','docMenu','docOpen'])assert.equal(await page.locator(`[id="${id}"]`).count(),1,id+' kimliği belge tarafından çoğaltıldı')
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
  await fileMenu(page)
  await page.check('#pdfText')
  await shows(page,'yaprak2')
  assert.doesNotMatch(await content(page),/yaprak1/)
  await fileMenu(page)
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
  await fileMenu(page)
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

scenario('Kapatır kapatmaz açılan belge, gecikmiş kapanış olayıyla silinmez',async page=>{
  await open(page,save('onceki.txt','önceki belge'))
  await shows(page,'önceki belge')
  await page.evaluate(()=>{
    // Kapanış olayı sonraki karede gelir; yeni belge ondan önce açılır.
    document.getElementById('docClose')!.click()
    const data=new DataTransfer(),input=document.getElementById('documentFile') as HTMLInputElement
    data.items.add(new File(['sonraki belge'],'sonraki.txt'))
    input.files=data.files
    input.dispatchEvent(new Event('change'))
  })
  await page.evaluate(async()=>{for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve))})
  await shows(page,'sonraki belge')
  assert.equal(await page.textContent('#docName'),'sonraki.txt')
  assert.equal(await isOpen(page),true)
})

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
  await fileMenu(page)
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
  await marksPanel(page)
  await page.click('#docMarks .mark-toggle')
  await jump(page,3)
  await record(page)
  await start(page)
  await open(page,file)
  await at(page,3)
  await drawn(page)
  await marksPanel(page)
  const mark=page.locator('#docMarks .mark-go').filter({hasText:/Sayfa 2/})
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
  await fileMenu(page)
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
  await open(page,save('genis.csv',(wide+'\n').repeat(200)))
  await shows(page,'sütun29')
  const outside=(ids:string[])=>page.evaluate(list=>list.filter(id=>{
    const r=document.getElementById(id)!.getBoundingClientRect()
    return !r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1
  }),ids)
  const fixed=['docMenuButton','docFind','docPrefs','docClose','docPrev','docNumber','docNext','docMark','docMusic']
  assert.deepEqual(await outside(fixed),[])
  await options(page)
  assert.deepEqual(await outside([...fixed,'docTone','docFont']),[])
  await fileMenu(page)
  assert.deepEqual(await outside([...fixed,'docOpen','docForget']),[])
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

// ---------------------------------------------------------------- Belge araması ve sayfa geçmişi

/** Çizim bitince yazılan kaydı okur. */
async function record(page:Page){
  await page.waitForFunction(()=>document.querySelector('#docPage')?.textContent!=='Açılıyor…')
  return page.evaluate(async()=>{
    for(let i=0;i<2;i++)await new Promise(resolve=>requestAnimationFrame(resolve))
    const key=Object.keys(localStorage).find(k=>k.startsWith('reader-v1-'))
    return key?JSON.parse(localStorage.getItem(key)!):null
  })
}
const scrolled=(page:Page)=>page.locator('#docScroll').evaluate(node=>node.scrollTop)
async function search(page:Page,term:string,scope?:'read'|'all'){
  if(!await page.locator('#docFinder').isVisible())await page.click('#docFind')
  await page.fill('#docQuery',term)
  if(scope)await page.selectOption('#docScope',scope)
  await page.click('#docScanStart')
  await page.waitForSelector('#docScanStop',{state:'hidden'})
}
const results=(page:Page)=>page.locator('#docResults button').allInnerTexts().then(list=>list.map(t=>t.split(' ·')[0]))
const result=(page:Page,n:number)=>page.locator('#docResults button').filter({hasText:new RegExp('^Sayfa '+n+' ')}).click()
const status=(page:Page)=>page.textContent('#docScanStatus').then(t=>t??'')
/** Uzun bölümler: kaydırma konumunun geri gelmesi ölçülebilsin. */
const long=(name:string,extra='')=>xhtml(`<h1>${name}</h1><p>${SECRET} ${extra}</p>`+Array.from({length:80},(_,i)=>`<p>${name} satırı ${i}</p>`).join(''))

scenario('PDF araması okunan sayfadan sonrasını istemez, tüm belge yalnızca seçilince taranır',async page=>{
  await page.addInitScript(()=>{
    const send=Worker.prototype.postMessage
    ;(window as any).asked=[]
    Worker.prototype.postMessage=function(this:Worker,message:any,...rest:any[]){
      if(message?.action==='GetTextContent')(window as any).asked.push(message.data.pageIndex)
      return (send as any).call(this,message,...rest)
    } as typeof send
  })
  await start(page)
  await open(page,save('sinir.pdf',pdf(12)))
  await drawn(page)
  await jump(page,3)
  await page.click('#docFind')
  await shows(page,'yaprak3')
  assert.equal(await page.inputValue('#docScope'),'read')
  await page.evaluate(()=>{(window as any).asked=[]})
  await search(page,'YAPRAK')
  assert.deepEqual(await results(page),['Sayfa 1','Sayfa 2','Sayfa 3'])
  assert.deepEqual(await page.evaluate(()=>(window as any).asked),[0,1,2],'sınırdan sonraki sayfanın metni istendi')
  assert.match(await status(page),/1–3\. sayfalar tarandı, sonrası taranmadı/)
  await search(page,'yaprak12')
  assert.deepEqual(await results(page),[])
  assert.match(await status(page),/Eşleşme yok/)
  await search(page,'yaprak12','all')
  assert.deepEqual(await results(page),['Sayfa 12'])
  assert.match(await page.locator('#docResults button').innerText(),/okumadığın bölüm/)
  // Panel yeniden açılınca tüm belge seçimi ve sonuçları kalmaz.
  await page.click('#docFind');await page.click('#docFind')
  assert.equal(await page.inputValue('#docScope'),'read')
  assert.deepEqual(await results(page),[])
  assert.equal((await record(page)).index,2)
})

scenario('Belge araması Türkçedir, sınırdan sonraki bozuk bölüme dokunmaz',async page=>{
  const broken='<?xml version="1.0"?><html><body><p>kapanmamış'
  await open(page,save('turkce.epub',pack(epubParts([
    xhtml(`<h1>Bir</h1><p>İNCE IŞIK ${SECRET}</p>`),xhtml('<p>Kara</p><p>Orman yolu</p>'),broken,xhtml('<p>ince son</p>')
  ]))))
  await shows(page,'Bir')
  await jump(page,2)
  await search(page,'ince')
  assert.deepEqual(await results(page),['Sayfa 1'])
  assert.equal(await page.locator('#docResults mark').innerText(),'İNCE')
  assert.doesNotMatch(await status(page),/okunamadı/)
  await search(page,'ışık')
  assert.deepEqual(await results(page),['Sayfa 1'])
  await search(page,'kara orman')
  assert.deepEqual(await results(page),['Sayfa 2'])
  await search(page,'ince','all')
  assert.deepEqual(await results(page),['Sayfa 1','Sayfa 4'])
  assert.match(await status(page),/tüm belge tarandı · 1 sayfa okunamadı/)
  await at(page,2)
})

scenario('Arama ve geçmiş ziyareti gerçek konumu korur, geri dönüş kaydırmayı yerine getirir',async page=>{
  const file=save('gecmis.epub',pack(epubParts([long('Bir','Ostrit'),long('İki','Ostrit'),long('Üç'),long('Dört','Ostrit')])))
  await open(page,file)
  await shows(page,'Bir satırı')
  assert.equal(await page.locator('#docTrail').isVisible(),false)
  await jump(page,3)
  await shows(page,'Üç satırı');await record(page)
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=700})
  await search(page,'ostrit')
  assert.deepEqual(await results(page),['Sayfa 1','Sayfa 2'])
  await result(page,1)
  await shows(page,'Bir satırı');await at(page,1)
  assert.equal(await page.locator('#docPage mark').innerText(),'Ostrit')
  assert.match(await page.textContent('#docPreview')??'',/kaldığın yer: sayfa 3/)
  assert.equal(await page.locator('#docBack').isVisible(),false)
  assert.equal((await record(page)).index,2)
  // Önizlemede gezinmek de gerçek konumu taşımaz.
  await page.click('#docNext');await at(page,2)
  await page.click('#docNext');await at(page,3);await page.click('#docNext');await at(page,4)
  assert.equal((await record(page)).index,2)
  await page.click('#docHits')
  await result(page,2)
  await at(page,2)
  await page.click('#docBack');await at(page,4)
  assert.equal(await page.locator('#docHome').isVisible(),true)
  await page.click('#docHome');await shows(page,'Üç satırı');await at(page,3)
  await page.waitForFunction(()=>Math.abs(document.getElementById('docScroll')!.scrollTop-700)<3)
  assert.equal(await page.locator('#docHome').isVisible(),false)
  // Geçmişte yalnızca ziyaretten önceki atlama kalır.
  await page.click('#docBack');await at(page,1)
  assert.equal((await record(page)).index,0)
  assert.equal(await page.locator('#docTrail').isVisible(),false)

  // Önizlemede kapatılan belge gerçek konumdan açılır.
  await jump(page,3);await shows(page,'Üç satırı');await record(page)
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=700})
  await search(page,'ostrit')
  await result(page,2);await shows(page,'İki satırı')
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=300})
  await close(page)
  await open(page,file)
  await shows(page,'Üç satırı');await at(page,3)
  await page.waitForFunction(()=>Math.abs(document.getElementById('docScroll')!.scrollTop-700)<3)

  // Buradan devam et: önizleme gerçek konum olur, eski yere dönülebilir.
  await search(page,'ostrit')
  await result(page,1);await shows(page,'Bir satırı')
  await page.click('#docHere')
  assert.equal((await record(page)).index,0)
  assert.equal(await page.locator('#docHere').isVisible(),false)
  await page.click('#docFind')
  assert.deepEqual(await results(page),[],'geri alınan sınırın dışındaki sonuç kaldı')
  await page.click('#docBack');await at(page,3)
  await page.waitForFunction(()=>Math.abs(document.getElementById('docScroll')!.scrollTop-700)<3)
  assert.equal((await record(page)).index,2)
})

scenario('Aynı sayfadaki sonuç, açık aramayla dönüş ve unutma gerçek konumu taşımaz',async page=>{
  const file=save('ayni.epub',pack(epubParts([long('Bir','Ostrit'),long('İki'),long('Üç','Ostrit')])))
  const back=()=>page.waitForFunction(()=>Math.abs(document.getElementById('docScroll')!.scrollTop-900)<3)
  await open(page,file)
  await jump(page,3);await shows(page,'Üç satırı');await record(page)
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=900})
  await page.waitForTimeout(300) // Kaydırma kaydı gecikmeli yazılır.
  const place=await record(page)
  // Yazarken sayfa içi arama ilk eşleşmeye kaydırır; sonuç seçilince önceki yer korunur.
  await search(page,'ostrit')
  await result(page,3)
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop<400)
  await page.waitForTimeout(300)
  assert.equal((await record(page)).index,2)
  assert(Math.abs((await record(page)).scroll-place.scroll)<.01,'sonuca kaydırmak kalınan yeri değiştirdi')
  await page.click('#docHits')
  await page.click('#docHome')
  await back()
  // Önizlemedeyken arama paneli açıkken dönüş de kaydırmayı bozmaz.
  await page.click('#docFind')
  await result(page,1);await at(page,1)
  await page.click('#docHits')
  await page.click('#docHome');await at(page,3)
  await back()
  await page.waitForTimeout(300)
  await back()
  // Önizlemede unutmak gerçek sayfaya döner; arama sınırı ileri gitmez.
  await jump(page,1);await shows(page,'Bir satırı')
  await search(page,'ostrit','all')
  await result(page,3);await at(page,3)
  await fileMenu(page)
  await page.click('#docForget')
  await at(page,1)
  await page.click('#docFind')
  assert.match(await status(page),/^1\. sayfada yalnızca okuduğun/)
  assert.equal(await record(page),null)
})

scenario('Eşlenmiş PDF ziyarette müzik ve kitap sayfası değişmez, devam seçilince eşlenir',async page=>{
  await page.click('#toggle')
  await page.waitForFunction(()=>document.querySelector('#connection')?.textContent?.includes('Çalıyor'))
  await open(page,save('ziyaret.pdf',pdf(12)))
  await drawn(page)
  await jump(page,7)
  await marksPanel(page)
  await page.click('#docMarks .mark-toggle')
  await fileMenu(page)
  await page.check('#docLink')
  await jump(page,9)
  await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('#page')!.value==='9')
  const song=await page.textContent('#track')
  commands=[]
  await marksPanel(page)
  await page.locator('#docMarks .mark-go').click()
  await at(page,7);await drawn(page)
  await page.click('#docNext');await at(page,8)
  await search(page,'yaprak2')
  await result(page,2);await at(page,2)
  assert.equal(await page.inputValue('#page'),'9')
  assert.equal(await page.textContent('#track'),song)
  assert.deepEqual(commands,[])
  assert.equal((await record(page)).index,8)
  await page.click('#docHome');await at(page,9)
  assert.equal(await page.inputValue('#page'),'9')
  await marksPanel(page)
  await page.locator('#docMarks .mark-go').click();await at(page,7)
  await page.click('#docHere')
  await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('#page')!.value==='7')
})

scenario('Büyük belge araması durdurulur, yeni sorgu ve yeni dosya eski taramayı bırakır',async page=>{
  await open(page,save('buyuk.pdf',pdf(250)))
  await drawn(page)
  await page.click('#docFind')
  await page.fill('#docQuery','yaprak')
  await page.selectOption('#docScope','all')
  await page.evaluate(()=>{document.getElementById('docScanStart')!.click();document.getElementById('docScanStop')!.click()})
  assert.match(await status(page),/^Durduruldu · \d+ \/ 250 sayfa tarandı$/)
  await page.waitForTimeout(300)
  assert.deepEqual(await results(page),[])
  assert.match(await status(page),/^Durduruldu/)
  await page.evaluate(()=>{
    document.getElementById('docScanStart')!.click()
    const query=document.querySelector<HTMLInputElement>('#docQuery')!
    query.value='bulunmayan';query.dispatchEvent(new Event('input'))
  })
  await page.waitForTimeout(300)
  assert.deepEqual(await results(page),[])
  assert.equal(await page.locator('#docScanStop').isVisible(),false)
  await page.fill('#docQuery','yaprak')
  await page.click('#docScanStart')
  await open(page,save('kisa.txt','tek sayfalık belge'))
  await shows(page,'tek sayfalık belge')
  await page.click('#docFind')
  await page.waitForTimeout(300)
  assert.deepEqual(await results(page),[],'eski belgenin sonuçları kaldı')
  assert.doesNotMatch(await status(page),/250/)
})

scenario('Sonuç sayısı sınırlanır ve kalan sayfalar taranmadığı söylenir',async page=>{
  await open(page,save('cok.csv','başlık\n'+'ortak\n'.repeat(150*110)))
  await shows(page,'ortak')
  await search(page,'ortak','all')
  assert.equal(await page.locator('#docResults li').count(),100)
  assert.match(await status(page),/ilk 100 sonuç sayfasında durdu \(100 \/ 110 tarandı\)/)
})

scenario('Belge araması açık sayfanın görsellerini bozmaz',async page=>{
  const picture=(n:number)=>xhtml(`<p>${SECRET} sayfa ${n}</p><img src="pixel.png" alt="yerel"/>`)
  await open(page,save('resimli.epub',pack(epubParts(Array.from({length:9},(_,i)=>picture(i+1))))))
  await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('#docPage img')?.naturalWidth===1)
  const source=await page.getAttribute('#docPage img','src')
  await search(page,'sayfa','all')
  assert.equal((await results(page)).length,9)
  assert.equal(await page.getAttribute('#docPage img','src'),source)
  assert(await page.evaluate(async src=>{const i=new Image();i.src=src!;try{await i.decode();return true}catch{return false}},source),'görsel adresi iptal edildi')
})

// ---------------------------------------------------------------- Notlu ayraçlar

const noteText=SECRET+' <img src=x onerror=window.pwned=1> pusu'

scenario('Notlu ayraç saklanır, düzenlenir ve onaysız silinmez',async page=>{
  const file=save('not.epub',pack(epubParts(chapters('Bir','İki','Üç'))))
  await open(page,file)
  await shows(page,'Bir')
  await jump(page,2)
  await marksPanel(page)
  await page.click('#docMarks .mark-new')
  assert.equal(await page.isChecked('#docTrack'),false)
  const track=(await page.textContent('#track'))!
  assert((await page.textContent('#docTrackTitle'))!.includes(track))
  assert.equal(await page.textContent('#docContext'),'')
  await page.fill('#docNote',noteText)
  await page.fill('#docTag','#Geralt')
  await page.check('#docTrack')
  // Yazarken ok tuşları sayfa çevirmez.
  await page.locator('#docNote').press('ArrowLeft')
  await at(page,2)
  await page.click('#docEditSave')
  assert.notEqual(await page.getAttribute('#docMark','data-marked'),null)
  await start(page)
  await open(page,file)
  await shows(page,'İki')
  // Ayraç düğmesi notlu ayracı kaldırmaz ve panelde tek dokunuşla kaldırma sunmaz.
  await page.click('#docMark');await page.click('#docMark')
  assert.deepEqual((await record(page)).marks,[1])
  await marksPanel(page)
  assert.equal(await page.locator('#docMarks .mark-toggle').count(),0)
  await page.click('#docMarks .mark-new')
  assert.equal(await page.inputValue('#docNote'),noteText)
  assert.equal(await page.inputValue('#docTag'),'Geralt')
  assert.equal(await page.isChecked('#docTrack'),true)
  await page.fill('#docNote','vazgeçilecek')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#docEditor').isVisible(),false)
  assert.equal(await isOpen(page),true,'Escape belgeyi de kapattı')
  await jump(page,3)
  await marksPanel(page)
  const entry=page.locator('#docMarks .mark-go')
  const shown=await entry.innerText()
  for(const part of ['Sayfa 2 · Geralt',noteText,track])assert(shown.includes(part),part+' / '+shown)
  assert.equal(await page.locator('#docMarks img').count(),0)
  await entry.click()
  await at(page,2)
  assert.equal((await record(page)).index,2)
  await page.click('#docHome');await at(page,3)
  await marksPanel(page)
  await page.click('#docMarks [aria-label="Sayfa 2 ayracını düzenle"]')
  await page.fill('#docNote','değişti')
  await page.uncheck('#docTrack')
  await page.click('#docEditSave')
  assert.deepEqual((await record(page)).notes,{1:{note:'değişti',tag:'Geralt'}})
  await at(page,3)
  await marksPanel(page)
  await page.click('#docMarks [aria-label="Sayfa 2 ayracını sil"]')
  assert.deepEqual((await record(page)).marks,[1])
  await page.click('#docMarks [aria-label="Silmeyi onayla"]')
  assert.deepEqual((await record(page)).marks,[])
  assert.equal((await record(page)).notes,undefined)
  assert.equal(await page.evaluate(()=>(window as any).pwned),undefined)
})

scenario('Sahne bağlamı yalnızca eşlenmiş PDF notuna eklenir',async page=>{
  await open(page,save('baglam.pdf',pdf(12)))
  await drawn(page)
  await jump(page,8)
  const note=async(text:string)=>{
    await marksPanel(page);await page.click('#docMarks .mark-new')
    await page.fill('#docNote',text);await page.click('#docEditSave')
  }
  await note('eşlemesiz')
  assert.equal((await record(page)).notes[7].context,undefined)
  await fileMenu(page)
  await page.check('#docLink')
  await jump(page,9)
  await note('eşlemeli')
  const context=(await record(page)).notes[8].context
  assert.equal(context.book,await page.textContent('#title'))
  assert(context.chapter&&context.mood)
  await marksPanel(page)
  assert((await page.locator('#docMarks').innerText()).includes(context.book+' · '+context.chapter))
})

scenario('1.1.0 ayraçları korunur, konumu unutmak notları sessizce silmez',async page=>{
  const file=save('eski.epub',pack(epubParts(chapters('Bir','İki','Üç'))))
  await open(page,file)
  await shows(page,'Bir')
  await close(page)
  await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith('reader-v1-'))!
    localStorage.setItem(key,'{"index":2,"scroll":0,"marks":[0,1]}')
  })
  await open(page,file)
  await at(page,3)
  await marksPanel(page)
  assert.equal(await page.locator('#docMarks .mark-go').count(),2)
  await page.click('#docMarks [aria-label="Sayfa 1 ayracını düzenle"]')
  await page.fill('#docNote','saklı not')
  await page.click('#docEditSave')
  await fileMenu(page)
  await page.click('#docForget')
  assert.match(await page.textContent('#docForgetCount')??'',/2 ayraç, 1 notlu/)
  await page.click('#docForgetCancel')
  assert.equal((await record(page)).index,2)
  await page.click('#docForget')
  await page.click('#docForgetPlace')
  await close(page)
  assert.deepEqual(await record(page),{marks:[0,1],notes:{0:{note:'saklı not'}}})
  await open(page,file)
  await at(page,1)
  await fileMenu(page)
  await page.click('#docForget')
  await page.click('#docForgetAll')
  await close(page)
  assert.equal(await record(page),null)
})

// ---------------------------------------------------------------- Yazı düzeni ve dar ekran

scenario('Yazı ailesi, satır aralığı ve metin genişliği uygulanır ve hatırlanır',async page=>{
  const file=save('duzen.txt',('uzun bir satır '.repeat(30)+'\n').repeat(20))
  const measure=()=>page.locator('#docPage').evaluate(node=>{
    const prose=node.querySelector('.prose')!,s=getComputedStyle(prose)
    return {font:s.fontFamily,line:parseFloat(s.lineHeight),width:prose.getBoundingClientRect().width}
  })
  await open(page,file)
  await shows(page,'uzun bir satır')
  const normal=await measure()
  await options(page)
  await page.selectOption('#docFont','sans')
  await page.selectOption('#docLeading','loose')
  await page.selectOption('#docWidth','narrow')
  await shows(page,'uzun bir satır')
  const changed=await measure()
  assert.notEqual(changed.font,normal.font)
  assert(changed.line>normal.line)
  assert(changed.width<normal.width)
  await start(page)
  await open(page,file)
  await shows(page,'uzun bir satır')
  assert.deepEqual(await measure(),changed)
  await options(page)
  await page.selectOption('#docWidth','wide')
  await page.waitForFunction(old=>document.querySelector('#docPage .prose')!.getBoundingClientRect().width>old,normal.width)
},{width:1280,height:800})

scenario('320 pikselde arama, geçmiş, ayraç düzenleyici ve yazı ayarı sığar',async page=>{
  const file=save('dar.epub',pack(epubParts([long('Bir'),long('İki'),long('Üç')])))
  const fits=async(...ids:string[])=>{
    const outside=await page.evaluate(list=>list.filter(id=>{
      const node=document.getElementById(id)!
      node.scrollIntoView({block:'nearest'})
      const r=node.getBoundingClientRect()
      return !r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1
    }),ids)
    assert.deepEqual(outside,[])
    assert(await page.evaluate(()=>['viewer','docMenu','docFinder','docMarks','docEditor','docTrail','docOptions'].every(id=>{
      const node=document.getElementById(id)!
      return node.scrollWidth<=node.clientWidth+1
    })),'yatay taşma')
  }
  const bottom=['docPrev','docNumber','docNext','docMark','docMusic']
  await open(page,file)
  await shows(page,'Bir satırı')
  await jump(page,3)
  await search(page,'satırı')
  await fits('docQuery','docScope','docScanStart','docScanStatus',...bottom)
  await result(page,1);await at(page,1)
  await fits('docHits','docHere','docHome',...bottom)
  await marksPanel(page)
  await page.click('#docMarks .mark-new')
  await fits('docNote','docTag','docTrack','docEditCancel','docEditSave',...bottom)
  await page.fill('#docNote','uzunbirkelime'.repeat(30))
  await page.fill('#docTag','etiket'.repeat(6))
  await page.click('#docEditSave')
  await marksPanel(page)
  await fits(...bottom)
  await options(page)
  await fits('docFont','docLeading','docWidth',...bottom)
  await fileMenu(page)
  await fits('docOpen','docForget',...bottom)
},{width:320,height:640})

// ---------------------------------------------------------------- Sade okuyucu

/** Panellerin dışında görünen kalıcı denetimler. */
const permanent=(page:Page)=>page.locator('#viewer').evaluate(root=>
  [...root.querySelectorAll<HTMLElement>('.folio-top button,.folio-bottom button,.folio-bottom input')]
    .filter(node=>node.getClientRects().length).map(node=>node.id))
/** Görünen denetimlerden adı olmayanlar. */
const unnamed=(page:Page)=>page.locator('#viewer').evaluate(root=>
  [...root.querySelectorAll<HTMLInputElement>('button,input,select,textarea')]
    .filter(node=>node.getClientRects().length)
    .filter(node=>!(node.getAttribute('aria-label')||node.textContent?.trim()||node.labels?.[0]?.textContent?.trim()))
    .map(node=>node.id||node.outerHTML.slice(0,80)))
const openPanels=(page:Page)=>page.evaluate(()=>['docMenu','docOptions','docFinder','docMarks','docEditor'].filter(id=>!document.getElementById(id)!.hidden))
const focused=(page:Page)=>page.evaluate(()=>document.activeElement?.id??'')
const fixed=['docMenuButton','docFind','docPrefs','docClose']

scenario('Kalıcı denetimler belgeye göre azalır ve hepsinin adı vardır',async page=>{
  await open(page,save('cok.pdf',pdf(3)))
  await drawn(page)
  assert.equal(await focused(page),'viewer','açılışta bir düğme seçili görünüyor')
  assert.deepEqual(await permanent(page),[...fixed,'docPrev','docNumber','docNext','docMark','docMusic'])
  assert.equal(await page.locator('#docMarked').count(),0)
  assert.deepEqual(await unnamed(page),[])
  await open(page,save('tek.md','# Tek sayfa\n\nkısa metin'))
  await shows(page,'kısa metin')
  assert.deepEqual(await permanent(page),[...fixed,'docMark','docMusic'])
  assert.equal(await page.getAttribute('#docMenuButton','aria-label'),'Belge menüsü: tek.md')
  assert.equal(await page.locator('#docIcon svg.lucide-file-text').count(),1)
  await open(page,save('resim.png',PIXEL))
  await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('#docPage img')?.naturalWidth===1)
  assert.deepEqual(await permanent(page),['docMenuButton','docPrefs','docClose','docMark','docMusic'])
  assert.equal(await page.locator('#docIcon svg.lucide-image').count(),1)
  await page.keyboard.press('Control+f')
  assert.deepEqual(await openPanels(page),[])
  await refused(page,save('kirik.pdf','%PDF-1.4\nbozuk'))
  assert.deepEqual(await permanent(page),['docMenuButton','docClose','docMusic'])
  await fileMenu(page)
  assert.equal(await page.locator('#docForget').isVisible(),false)
  await Promise.all([page.waitForEvent('filechooser'),page.click('#docOpen')])
  assert.deepEqual(await openPanels(page),[])
})

scenario('Belge menüsü dosya işlemlerini, Aa yalnız görünümü taşır',async page=>{
  await open(page,save('menu.pdf',pdf(3)))
  await drawn(page)
  await fileMenu(page)
  for(const id of ['docOpen','pdfText','docLink','docForget'])assert.equal(await page.locator('#docMenu #'+id).isVisible(),true,id)
  await options(page)
  assert.deepEqual(await openPanels(page),['docOptions'])
  assert.deepEqual(await page.locator('#docOptions').evaluate(node=>[...node.querySelectorAll('button,input,select')].map(n=>n.id)),
    ['docMinus','docReset','docPlus','docTone','docFont','docLeading','docWidth',
      'typeFile','typeRemove','typeAlign','typeSpacing','typeIndent','typeHyphen','typeReset'])
  assert.equal(await page.locator('#docTypography').isVisible(),false,'sayfa görüntüsünde yazı ayarı')
  await fileMenu(page)
  await page.check('#pdfText')
  await shows(page,'yaprak1')
  assert.deepEqual(await openPanels(page),[],'seçimden sonra menü metni örtüyor')
  await open(page,save('menu.txt','düz metin'))
  await shows(page,'düz metin')
  await fileMenu(page)
  assert.equal(await page.locator('#pdfTextLabel').isVisible(),false)
  assert.equal(await page.locator('#docLinkLabel').isVisible(),false)
  assert.equal(await page.locator('#docForget').isVisible(),true)
  assert.deepEqual(await unnamed(page),[])
})

scenario('Paneller tek tek açılır, metne dokunma ve Escape ile kapanır, klavyeyle kullanılır',async page=>{
  await open(page,save('panel.epub',pack(epubParts(chapters('Bir','İki')))))
  await shows(page,'Bir')
  for(const id of ['docMenuButton','docPrefs','docMark']){
    await page.click('#'+id)
    assert.equal((await openPanels(page)).length,1)
    assert.equal(await page.getAttribute('#'+id,'aria-expanded'),'true')
    await page.locator('#docScroll').click({position:{x:5,y:5}})
    assert.deepEqual(await openPanels(page),[])
    assert.equal(await page.getAttribute('#'+id,'aria-expanded'),'false')
    await page.click('#'+id);await page.click('#'+id)
    assert.deepEqual(await openPanels(page),[])
  }
  // Arama metne dokununca açık kalır.
  await page.click('#docFind')
  await page.locator('#docScroll').click({position:{x:5,y:5}})
  assert.deepEqual(await openPanels(page),['docFinder'])
  await page.keyboard.press('Escape')
  assert.deepEqual(await openPanels(page),[])
  // Klavye: açınca ilk denetim odaklanır, Escape düğmeye döndürür.
  for(const [button,first] of [['docMenuButton','docOpen'],['docPrefs','docMinus'],['docMark','']]){
    await page.focus('#'+button)
    await page.keyboard.press('Enter')
    if(first)assert.equal(await focused(page),first)
    else assert(await page.evaluate(()=>document.activeElement?.classList.contains('mark-toggle')))
    await page.keyboard.press('Escape')
    assert.equal(await focused(page),button)
    assert.equal(await isOpen(page),true)
  }
  await page.keyboard.press('Enter');await page.keyboard.press('Enter')
  assert.deepEqual((await record(page)).marks,[0])
  assert(await page.evaluate(()=>document.activeElement?.textContent==='İşareti kaldır'))
  await page.keyboard.press('Enter')
  assert.deepEqual((await record(page)).marks,[])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.waitForFunction(()=>!document.querySelector<HTMLDialogElement>('#viewer')!.open)
})

scenario('Otomatik sayfa açıkken eşleme kutusu gösterilmez, nedeni yazılır',async page=>{
  await page.click('#options')
  await page.check('#auto')
  await page.click('#apply')
  await open(page,save('zamanli.pdf',pdf(2)))
  await drawn(page)
  await fileMenu(page)
  assert.equal(await page.locator('#docLink').isVisible(),false)
  assert.match(await page.textContent('#docLinkTitle')??'',/otomatik sayfayı kapat/)
})

/** Android kabuğunun taklidi: geri, yerel taraf istemediyse sisteme kalır; dosya ACTION_VIEW gibi gelir. */
async function android(page:Page,path:string){
  const bytes=readFileSync(path)
  await page.addInitScript(({data,size,name})=>{
    let waiting=false
    const shell={calls:[] as boolean[],system:0,picking:false,
      back(){if(this.calls.at(-1))window.dispatchEvent(new Event('kita-back'));else this.system++},
      view(){waiting=true;window.dispatchEvent(new Event('kita-document'))}}
    const info=async()=>({}),idle=async()=>({state:'paused'})
    Object.assign(window,{shell,Capacitor:{isNativePlatform:()=>true,Plugins:{
      Reading:{info,setup:info,forget:info,open:info,status:idle,pause:idle,play:idle},
      Documents:{pick:async()=>shell.picking?{id:'2',name,size}:{},pending:async()=>{const sent=waiting;waiting=false;return sent?{id:'1',name,size}:{}},
        read:async()=>({data}),close:async()=>{},
        reading:async({open}:{open:boolean})=>{shell.calls.push(open)}}}}})
  },{data:bytes.toString('base64'),size:bytes.length,name:basename(path)})
  await page.route('**/library.json',async route=>route.fulfill({response:await page.request.get(url+'/library')}))
  await start(page)
}
type Shell={calls:boolean[],system:number,back:()=>void,view:()=>void}
const shell=<T>(page:Page,run:(s:Shell)=>T)=>page.evaluate('('+run+')(window.shell)') as Promise<T>
const claimed=(page:Page,value:boolean)=>page.waitForFunction(v=>(window as unknown as {shell:Shell}).shell.calls.at(-1)===v,value)

scenario('Android geri önce açık paneli, sonra belgeyi kapatır; ana ekranda sisteme kalır',async page=>{
  await android(page,save('android-geri.pdf',pdf(3)))
  const back=()=>shell(page,s=>s.back())
  await back()
  assert.equal(await shell(page,s=>s.system),1,'ana ekranda geri sisteme kalmadı')
  await shell(page,s=>s.view())
  await drawn(page)
  await claimed(page,true)
  await jump(page,2)
  for(const [opener,panel] of [['docMenuButton','docMenu'],['docPrefs','docOptions'],['docFind','docFinder'],['docMark','docMarks']]){
    await page.click('#'+opener)
    await page.waitForSelector('#'+panel+':not([hidden])')
    await back()
    await page.waitForSelector('#'+panel,{state:'hidden'})
    assert.equal(await isOpen(page),true,panel+' açıkken geri belgeyi de kapattı')
    assert.equal(await focused(page),opener)
  }
  // Not taslağı: geri, Vazgeç gibi davranır.
  await marksPanel(page)
  await page.click('.mark-new')
  await page.fill('#docEditor textarea',SECRET+' taslak')
  await back()
  await page.waitForSelector('#docEditor',{state:'hidden'})
  assert.equal(await isOpen(page),true)
  assert.equal(await page.evaluate(()=>Object.values(localStorage).some(v=>v.includes('taslak'))),false)
  await back()
  await page.waitForFunction(()=>!document.querySelector<HTMLDialogElement>('#viewer')!.open)
  await claimed(page,false)
  await back()
  assert.equal(await shell(page,s=>s.system),2,'belge kapandıktan sonra geri sisteme dönmedi')
  // Geriyle kapatmak konumu korur; Kapat düğmesi de geri tuşunu bırakır.
  // Dialog kapanış olayı bir sonraki karede gelir; insan bu kadar hızlı yeniden açamaz.
  await page.waitForFunction(()=>!document.querySelector('#docName')!.textContent)
  await shell(page,s=>s.view())
  await claimed(page,true)
  await at(page,2)
  await close(page)
  await claimed(page,false)
},{width:320,height:700})

// ---------------------------------------------------------------- İçindekiler

/** Yer imli PDF. Başlık yüksekliği PDF koordinatıdır (alt kenardan). */
function bookmarked(pages:[title:string,y:number][][],height=1600){
  const root=4+pages.length*2,items=pages.flatMap((list,page)=>list.map(([title,y])=>({title,y,page})))
  const objects=[`<< /Type /Catalog /Pages 2 0 R /Outlines ${root} 0 R >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>4+i*2+' 0 R').join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  pages.forEach((list,i)=>{
    const content=`BT /F1 18 Tf 30 ${height-40} Td (${SECRET} yaprak${i+1}) Tj ET`+list.map(([title,y])=>` BT /F1 14 Tf 30 ${y-20} Td (${title} satiri) Tj ET`).join('')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length+2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  })
  objects.push(`<< /Type /Outlines /First ${root+1} 0 R /Last ${root+items.length} 0 R /Count ${items.length} >>`,
    ...items.map((item,i)=>`<< /Title (${item.title}) /Parent ${root} 0 R /Dest [${4+item.page*2} 0 R /XYZ 0 ${item.y} 0]`+
      (i?` /Prev ${root+i} 0 R`:'')+(i<items.length-1?` /Next ${root+i+2} 0 R`:'')+' >>'))
  let out='%PDF-1.4\n'
  const offsets=objects.map((body,i)=>{const at=out.length;out+=`${i+1} 0 obj\n${body}\nendobj\n`;return at})
  const start=out.length
  out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')
  return out+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
}
async function contentsPanel(page:Page){
  await fileMenu(page)
  await page.click('#docContentsOpen')
  await page.waitForSelector('#docContents:not([hidden])')
  await page.waitForFunction(()=>document.querySelector('#docContentsStatus')!.textContent!=='Başlıklar okunuyor…')
}
const titles=(page:Page)=>page.locator('#docContentsList button').allInnerTexts().then(list=>list.map(t=>t.split('\n')[0].trim()))
const listed=(page:Page,...names:string[])=>page.waitForFunction(expected=>
  [...document.querySelectorAll('#docContentsList button')].map(b=>b.firstChild!.textContent).join('|')===expected,names.join('|'))
/** Listede bir an bile görünen her başlık. */
const watch=(page:Page)=>page.evaluate(()=>{
  const seen=(window as any).shown=new Set<string>()
  new MutationObserver(()=>{for(const b of document.querySelectorAll('#docContentsList button'))seen.add(b.firstChild!.textContent!)})
    .observe(document.getElementById('docContentsList')!,{childList:true,subtree:true})
})
const everShown=(page:Page)=>page.evaluate(()=>[...(window as any).shown as Set<string>])
const entry=(page:Page,name:string)=>page.locator('#docContentsList button').filter({hasText:name}).click()

scenario('PDF: çizili sayfada aşağıdaki başlık okunmuş sayılmaz, görünen başlık ilk açılışta gelir',async page=>{
  const file=save('yerimi.pdf',bookmarked([[['Gorunen',1590],['Asagidaki',120]],[['Ileride',1590]]]))
  await open(page,file)
  await drawn(page)
  await watch(page)
  await contentsPanel(page)
  await listed(page,'Gorunen')
  assert.deepEqual(await everShown(page),['Gorunen'],'görülmemiş başlık bir an gösterildi')
  assert.equal(await page.locator('#docContentsAll').isVisible(),true)
  await page.click('#docContentsAll')
  await listed(page,'Gorunen','Asagidaki','Ileride')
  assert.equal(await page.locator('#docContentsList button').filter({hasText:'okumadığın bölüm'}).count(),2)
  // Aynı sayfadaki başlığa gitmek göz atmadır.
  await entry(page,'Asagidaki')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop>1000)
  assert.match(await page.textContent('#docPreview')??'',/kaldığın yer: sayfa 1/)
  assert.deepEqual([(await record(page)).index,(await record(page)).scroll],[0,0])
  await contentsPanel(page)
  await listed(page,'Gorunen')
  await page.click('#docHome')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop===0)
  await drawn(page)
  // Okuyarak aşağı inince başlık kendiliğinden açılır.
  await page.click('#docMenuButton')
  await page.keyboard.press('Escape')
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=node.scrollHeight})
  await contentsPanel(page)
  await listed(page,'Gorunen','Asagidaki')
},{width:900,height:760})

scenario('PDF: başlıklar okunmadan başlayan göz atmada gerçek sayfanın başlıkları gizli kalır',async page=>{
  await open(page,save('once-ara.pdf',bookmarked([[['Gorunen',1590],['Asagidaki',120]],[['Ileride',1590]]])))
  await drawn(page)
  await search(page,'yaprak2','all')
  await result(page,2);await at(page,2)
  await watch(page)
  await contentsPanel(page)
  assert.deepEqual(await titles(page),[])
  assert.deepEqual(await everShown(page),[])
  assert.match(await page.textContent('#docContentsStatus')??'',/Okuduğun yere kadar başlık yok/)
  await page.click('#docContentsAll')
  await listed(page,'Gorunen','Asagidaki','Ileride')
  await page.click('#docHome');await at(page,1);await shows(page,'yaprak1')
  // Metin görünümünde sayfa üç satırdır: iki başlık da gerçekten ekranda.
  await contentsPanel(page)
  await listed(page,'Gorunen','Asagidaki')
})

scenario('Başlık görünürlüğü çizim başına bir kez ölçülür',async page=>{
  await open(page,save('cok-baslik.md',Array.from({length:600},(_,i)=>'## Baslik '+i).join('\n\n')))
  await shows(page,'Baslik 599')
  await page.evaluate(()=>{
    const original=Element.prototype.getBoundingClientRect
    ;(window as any).measured=0
    Element.prototype.getBoundingClientRect=function(){
      if(this.hasAttribute('data-kita-heading'))(window as any).measured++
      return original.call(this)
    }
  })
  await contentsPanel(page)
  await page.waitForFunction(()=>document.querySelector('#docContentsList button'))
  const [measured,count]=await page.evaluate(()=>[(window as any).measured as number,document.querySelectorAll('#docContentsList button').length])
  assert(count>0&&count<60,'görünmeyen başlıklar listelendi: '+count)
  assert(measured>=600&&measured<=1200,'ölçüm sayısı: '+measured)
})

scenario('Markdown başlıkları okunan yerle sınırlıdır; gezinme göz atma akışını kullanır',async page=>{
  const filler='Uzun paragraf.\n\n'.repeat(80)
  await open(page,save('basliklar.md',`# Giris\n\n${filler}## Orta\n\n${filler}## Son\n\n${filler}`))
  await shows(page,'Uzun paragraf')
  await record(page)
  await contentsPanel(page)
  assert.deepEqual(await titles(page),['Giris'])
  await page.click('#docContentsAll')
  assert.deepEqual(await titles(page),['Giris','Orta','Son'])
  await entry(page,'Son')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop>2000)
  assert.equal(await page.locator('#docContents').isVisible(),false)
  assert.equal(await page.locator('#docHere').isVisible(),true)
  assert.equal((await record(page)).scroll,0)
  await page.click('#docHome')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop===0)
  await contentsPanel(page);await page.click('#docContentsAll');await entry(page,'Orta')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop>1000)
  await page.click('#docHere')
  assert((await record(page)).scroll>0,'buradan devam konumu yazmadı')
  await contentsPanel(page)
  assert.deepEqual(await titles(page),['Giris','Orta'])
  assert.equal(await page.locator('#docContentsList [aria-current]').innerText(),'Orta')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#docContents').isVisible(),false)
  assert.equal(await focused(page),'docMenuButton')
})

scenario('EPUB içindekiler kalan sayfayı söyler; boş ve desteklenmeyen belge uydurmaz',async page=>{
  const nav=xhtml('<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol><li><a href="c0.xhtml">Birinci</a></li><li><a href="c3.xhtml">Ikinci</a></li></ol></nav>')
  const parts=epubParts(chapters('Bir','Iki','Uc','Dort','Bes'))
  parts['OPS/nav.xhtml']=nav
  parts['OPS/book.opf']=(parts['OPS/book.opf'] as string).replace('<manifest>','<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>')
  await open(page,save('bolumlu.epub',pack(parts)))
  await shows(page,'Bir')
  await jump(page,2)
  await contentsPanel(page)
  assert.deepEqual(await titles(page),['Birinci'])
  assert.equal(await page.textContent('#docContentsProgress'),'Bölümün 2. sayfasındasın · Sonraki başlık 2 sayfa sonra')
  await page.click('#docContentsAll')
  await entry(page,'Ikinci');await at(page,4)
  // Önizlemede ilerleme gerçek konumdan hesaplanır.
  await contentsPanel(page)
  assert.deepEqual(await titles(page),['Birinci'])
  assert.match(await page.textContent('#docContentsProgress')??'',/2\. sayfasındasın/)
  await page.click('#docHere')
  await listed(page,'Birinci','Ikinci')
  assert.equal(await page.textContent('#docContentsProgress'),'Belgenin sonuna 1 sayfa')
  await open(page,save('basliksiz.md','yalnızca metin'))
  await shows(page,'yalnızca metin')
  assert.equal(await page.locator('#docContents').isVisible(),false)
  await contentsPanel(page)
  assert.equal(await page.textContent('#docContentsStatus'),'Bu belgede başlık bulunamadı.')
  assert.equal(await page.textContent('#docContentsProgress'),'')
  await open(page,save('duz-metin.txt','düz'))
  await shows(page,'düz')
  await fileMenu(page)
  assert.equal(await page.locator('#docContentsOpen').isVisible(),false)
})

// ---------------------------------------------------------------- Odaklı okuma

const focusState=(page:Page)=>page.locator('#viewer').evaluate(node=>node.hasAttribute('data-focus'))
const tap=(page:Page)=>page.locator('#docScroll').click({position:{x:6,y:200}})
const layoutOf=(page:Page)=>page.evaluate(()=>{
  const area=document.getElementById('docScroll')!,text=document.querySelectorAll('#docPage p')[30]!
  return {top:area.scrollTop,height:area.clientHeight,text:text.getBoundingClientRect().top}
})

scenario('Tek dokunuş çubukları gizler ve getirir; metin yerinde kalır, konum değişmez',async page=>{
  await open(page,save('odak.epub',pack(epubParts([long('Bir'),long('Iki')]))))
  await shows(page,'Bir satırı')
  await record(page)
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=900})
  await page.waitForTimeout(300)
  const before=await layoutOf(page),saved=await record(page)
  await tap(page)
  assert.equal(await focusState(page),true)
  for(const id of ['docMenuButton','docClose','docNext','docMusic'])assert.equal(await page.locator('#'+id).isVisible(),false,id)
  const during=await layoutOf(page)
  assert(during.height>before.height+80,'metin alanı genişlemedi')
  assert.equal(during.top,before.top)
  assert(Math.abs(during.text-before.text)<1,'metin yerinden oynadı')
  await page.waitForTimeout(300)
  assert.deepEqual(await record(page),saved)
  assert.equal(await focused(page),'docScroll')
  await tap(page)
  assert.equal(await focusState(page),false)
  assert.deepEqual(await layoutOf(page),before)
  // Ok tuşları odakta da sayfa çevirir.
  await tap(page)
  await page.keyboard.press('ArrowRight');await at(page,2)
  assert.equal(await focusState(page),true)
  // Escape önce odaktan, sonra belgeden çıkar.
  await page.keyboard.press('Escape')
  assert.equal(await focusState(page),false)
  assert.equal(await isOpen(page),true)
  await tap(page)
  await open(page,save('yeni.txt','yeni belge'))
  await shows(page,'yeni belge')
  assert.equal(await focusState(page),false,'yeni belge gizli denetimlerle açıldı')
})

scenario('Seçim, sürükleme, uzun basma, panel ve çift tıklama odaklı okumayı açmaz',async page=>{
  await open(page,save('secim.txt','Secilecek uzun bir cumle burada duruyor.\n'.repeat(60)))
  await shows(page,'Secilecek')
  await record(page)
  const box=(await page.locator('#docPage .prose').boundingBox())!
  const press=async(dx:number,hold=0)=>{
    await page.mouse.move(box.x+10,box.y+12);await page.mouse.down()
    if(hold)await page.waitForTimeout(hold)
    if(dx)await page.mouse.move(box.x+10+dx,box.y+12,{steps:5})
    await page.mouse.up()
  }
  await press(220)
  assert.equal(await focusState(page),false,'seçim odağı açtı')
  assert(await page.evaluate(()=>!getSelection()!.isCollapsed))
  await press(0) // Seçimi bırakan dokunuş da geçiş yapmaz.
  assert.equal(await focusState(page),false)
  await press(0,600)
  assert.equal(await focusState(page),false,'uzun basma odağı açtı')
  await page.waitForTimeout(600)
  await page.mouse.dblclick(box.x+20,box.y+12)
  assert.equal(await focusState(page),false,'çift tıklama odağı açık bıraktı')
  assert.equal(await page.evaluate(()=>getSelection()!.toString().trim()),'Secilecek')
  await page.evaluate(()=>getSelection()!.removeAllRanges())
  for(const id of ['docMenuButton','docPrefs','docMark','docFind']){
    await page.click('#'+id)
    await tap(page)
    assert.equal(await focusState(page),false,id+' açıkken dokunuş odağı açtı')
  }
  await page.keyboard.press('Escape')
  // Klavye: Enter açıp kapatır, Sekme denetimleri geri getirir, Ctrl+F paneli görünür açar.
  await page.locator('#docScroll').focus()
  await page.keyboard.press('Enter');assert.equal(await focusState(page),true)
  await page.keyboard.press('Enter');assert.equal(await focusState(page),false)
  await page.keyboard.press('Enter');await page.keyboard.press('Tab')
  assert.equal(await focusState(page),false)
  await page.locator('#docScroll').focus()
  await page.keyboard.press('Enter');await page.keyboard.press('Control+f')
  assert.equal(await focusState(page),false)
  assert.deepEqual(await openPanels(page),['docFinder'])
})

scenario('Göz atarken odaklı okuma geçmiş çubuğunu da gizler ve önizlemeyi korur',async page=>{
  await open(page,save('odak-goz.epub',pack(epubParts([long('Bir','Ostrit'),long('Iki'),long('Uc')]))))
  await shows(page,'Bir satırı')
  await jump(page,3);await shows(page,'Uc satırı')
  await search(page,'ostrit');await result(page,1);await shows(page,'Bir satırı')
  await record(page)
  const before=await layoutOf(page)
  await tap(page)
  assert.equal(await page.locator('#docHome').isVisible(),false)
  assert(Math.abs((await layoutOf(page)).text-before.text)<1)
  await tap(page)
  assert.equal(await page.locator('#docHome').isVisible(),true)
  assert.equal((await record(page)).index,2)
  assert.deepEqual(await layoutOf(page),before)
},{width:320,height:640})

// ---------------------------------------------------------------- Kitaplık

const shelfOpen=(page:Page)=>page.locator('#docShelf').evaluate(d=>(d as HTMLDialogElement).open)
const shelved=(page:Page)=>page.evaluate(()=>JSON.parse(localStorage.getItem('shelf-v1')||'{"books":[]}').books as {key:string,name:string,count:number}[])
async function openShelf(page:Page){
  await page.click('#readerShelf')
  await page.waitForSelector('#docShelf[open]')
}

scenario('Kitaplık yalnız başarıyla açılan belgeyi yazar ve okuma konumuyla yeniden açar',async page=>{
  await openShelf(page)
  assert.equal(await page.locator('#docShelf .shelf-item').count(),0)
  await page.keyboard.press('Escape')
  assert.equal(await shelfOpen(page),false)
  await refused(page,save('rafa-girmez.pdf','%PDF-1.4\nbozuk'))
  await open(page,save('rafta.epub',pack(epubParts(chapters('Bir','Iki','Uc')))))
  await shows(page,'Bir')
  await jump(page,2)
  await close(page)
  const books=await shelved(page)
  assert.deepEqual(books.map(b=>[b.name,b.count]),[['rafta.epub',3]])
  assert.match(books[0].key,/^reader-v1-[0-9a-f]{64}$/)
  await openShelf(page)
  // Kitaplık açıkken ana ekranın ok kısayolu seri sayfasını çevirmez.
  const place=await page.inputValue('#page')
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.inputValue('#page'),place)
  await page.locator('#docShelf .shelf-go').click()
  await shows(page,'Iki');await at(page,2)
  assert.equal(await shelfOpen(page),false)
})

scenario('Açık kitaplıkta dosya seçme, iptal ve bırakılan dosya akışı bozulmaz',async page=>{
  await openShelf(page)
  await Promise.all([page.waitForEvent('filechooser'),page.keyboard.press('Control+o')])
  assert.equal(await shelfOpen(page),true,'iptal edilen seçim kitaplığı kapattı')
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#shelfChoose')])
  await chooser.setFiles(save('secilen.txt','kitaplıktan seçildi'))
  await shows(page,'kitaplıktan seçildi')
  assert.equal(await shelfOpen(page),false)
  await close(page)
  await openShelf(page)
  await page.evaluate(()=>{
    const data=new DataTransfer()
    data.items.add(new File(['bırakılan belge'],'birakilan.txt'))
    document.getElementById('docShelf')!.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}))
  })
  await shows(page,'bırakılan belge')
  assert.equal(await shelfOpen(page),false,'belge kitaplığın arkasında kaldı')
},{width:320,height:640})

scenario('Android geri kitaplık adımını, odaklı okumayı ve belgeyi sırayla kapatır',async page=>{
  await android(page,save('android-raf.txt','android belgesi\n'.repeat(80)))
  const back=()=>shell(page,s=>s.back())
  await openShelf(page)
  await claimed(page,true)
  await page.click('#shelfTabLists')
  await back()
  await page.waitForFunction(()=>!document.querySelector<HTMLDialogElement>('#docShelf')!.open)
  await claimed(page,false)
  // Birlikte aç, açık kitaplığın üstüne gelir.
  await openShelf(page)
  await shell(page,s=>s.view())
  await shows(page,'android belgesi')
  await claimed(page,true)
  assert.equal(await shelfOpen(page),false)
  await tap(page)
  await back()
  assert.equal(await focusState(page),false)
  assert.equal(await isOpen(page),true,'geri odaktan çıkarken belgeyi kapattı')
  await back()
  await claimed(page,false)
  await openShelf(page)
  await claimed(page,true)
  await page.locator('#docShelf .shelf-more').click()
  await back()
  assert.equal(await shelfOpen(page),true,'geri dahili adım yerine kitaplığı kapattı')
  await back()
  await claimed(page,false)
  await back()
  assert.equal(await shell(page,s=>s.system),1)
},{width:320,height:700})

// ---------------------------------------------------------------- Alıntı, vurgu, not merkezi ve yedek

/** Sayfadaki tek metin düğümünde geçen ifadenin `nth`. görünüşünü seçer. */
const pick=(page:Page,text:string,nth=0)=>page.evaluate(([wanted,skip])=>{
  const walker=document.createTreeWalker(document.getElementById('docPage')!,NodeFilter.SHOW_TEXT)
  let left=skip as number
  while(walker.nextNode()){
    const node=walker.currentNode as Text
    for(let at=node.data.indexOf(wanted as string);at>=0;at=node.data.indexOf(wanted as string,at+1)){
      if(left--)continue
      const range=document.createRange()
      range.setStart(node,at);range.setEnd(node,at+(wanted as string).length)
      getSelection()!.removeAllRanges();getSelection()!.addRange(range)
      return
    }
  }
  throw Error('Seçilecek metin yok: '+wanted)
},[text,nth] as const)
/** Yeniden açılışta vurgular metinden bir kare sonra boyanır. */
const repainted=(page:Page)=>page.waitForFunction(()=>[...(CSS as any).highlights].some(([,set]:[string,Set<Range>])=>set.size))
/** Boyalı aralıkların sayfa düz metnindeki başlangıçları. */
const offsets=(page:Page)=>page.evaluate(()=>[...(CSS as any).highlights].flatMap(([,set]:[string,Set<Range>])=>[...set].map(r=>{
  const before=document.createRange()
  before.setStart(document.getElementById('docPage')!,0)
  before.setEnd(r.startContainer,r.startOffset)
  return before.toString().length
})))
async function highlight(page:Page,text:string,control:string){
  await pick(page,text)
  await page.click('#'+control)
  await page.waitForSelector('#docQuotes',{state:'hidden'})
}
/** Ekranda boyalı vurgular: renge göre metinleri. */
const painted=(page:Page)=>page.evaluate(()=>Object.fromEntries([...(CSS as any).highlights]
  .map(([name,set]:[string,Set<Range>])=>[name.replace('kita-quote-',''),[...set].map(r=>r.toString()).sort()])))
const saved=(page:Page)=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('quotes-v1-'))
  .flatMap(k=>JSON.parse(localStorage.getItem(k)!) as {page:number,text:string,color:string,note?:string}[]))
const words=(page:Page)=>saved(page).then(list=>list.map(q=>q.text+':'+q.color).sort())
const passage='Irmak kıyısında Ilgaz bekledi. Ortak cümle burada durdu. Son sözler uzakta kaldı.'
const story=()=>pack(epubParts([
  xhtml(`<h1>Birinci</h1><p>${passage}</p><p>${SECRET}</p>`),
  long('İkinci'),long('Üçüncü')
]))
async function notebook(page:Page){
  if(!await shelfOpen(page))await openShelf(page)
  await page.click('#shelfTabNotes')
}
const records=(page:Page)=>page.locator('#shelfNoteList .record').allInnerTexts()
const entry_=(page:Page,text:string)=>page.locator('#shelfNoteList .record').filter({hasText:text}).click()
async function note(page:Page,text:string){
  await marksPanel(page)
  await page.click('#docMarks .mark-new')
  await page.fill('#docNote',text)
  await page.click('#docEditSave')
}
const preview=(page:Page)=>page.textContent('#docPreview').then(t=>t??'')

scenario('Seçimden vurgu ve alıntı saklanır; arama, yeniden açma ve sayfa notu birbirini bozmaz',async page=>{
  const file=save('vurgu.epub',story())
  await open(page,file)
  await shows(page,'Ortak cümle')
  // Gerçek fare sürüklemesi: seçim araçları açar, odaklı okumayı açmaz.
  const box=await page.evaluate(()=>{
    const node=document.querySelector('#docPage p')!.firstChild!,range=document.createRange()
    range.setStart(node,0);range.setEnd(node,'Irmak kıyısında'.length)
    const r=range.getBoundingClientRect()
    return {left:r.left,right:r.right,y:r.top+r.height/2}
  })
  await page.mouse.move(box.left+1,box.y);await page.mouse.down()
  await page.mouse.move(box.right,box.y,{steps:8});await page.mouse.up()
  await page.waitForSelector('#quoteMark-green')
  assert.equal(await focusState(page),false,'seçim odaklı okumayı açtı')
  await page.click('#quoteMark-green')
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  await highlight(page,'Ortak cümle','quoteSave')
  await note(page,'sayfanın kendi notu')
  assert.deepEqual(await words(page),['Irmak kıyısında:green','Ortak cümle:none'])
  assert.deepEqual(await painted(page),{green:['Irmak kıyısında']})
  // Arama işaretleri vurguyu kaydırmaz; arama açıkken de seçim yapılır.
  await page.click('#docFind')
  await page.fill('#docQuery','kıyısında')
  await page.waitForSelector('#docPage mark')
  assert.deepEqual(await painted(page),{green:['Irmak kıyısında']})
  await highlight(page,'Son sözler','quoteMark-yellow')
  assert.equal(await page.locator('#docFinder').isVisible(),false)
  assert.equal(await page.locator('#docPage mark').count(),0)
  assert.deepEqual(await painted(page),{green:['Irmak kıyısında'],yellow:['Son sözler']})
  await close(page)
  await start(page)
  await open(page,file)
  await shows(page,'Ortak cümle')
  await repainted(page)
  assert.deepEqual(await painted(page),{green:['Irmak kıyısında'],yellow:['Son sözler']})
  await marksPanel(page)
  assert.equal(await page.locator('#docMarks .mark-go').count(),1)
  assert.equal(await page.locator('#docMarks .record').count(),3)
  assert.deepEqual((await record(page)).notes,{0:{note:'sayfanın kendi notu'}})
  // Boyalı metne dokunmak kaydı açar; çubuklar gizlenmez.
  await page.keyboard.press('Escape')
  await page.mouse.click((box.left+box.right)/2,box.y)
  await page.waitForSelector('#quoteEditor')
  assert.equal(await focusState(page),false)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  assert.equal(await isOpen(page),true)
})

scenario('Ayraç panelindeki alıntıya göz atılır, konum değişmez; düzenleme ve onaylı silme çalışır',async page=>{
  await open(page,save('goz.epub',story()))
  await shows(page,'Ortak cümle')
  await highlight(page,'Ortak cümle','quoteMark-yellow')
  await jump(page,3)
  await shows(page,'Üçüncü satırı')
  await marksPanel(page)
  await page.click('#docMarks .record')
  await at(page,1)
  await page.waitForSelector('#quoteEditor')
  assert.match(await preview(page),/kaldığın yer: sayfa 3/)
  assert.equal((await record(page)).index,2)
  await page.check('#quoteColor-pink')
  await page.fill('#quoteNote','yeni not')
  await page.click('#quoteEditSave')
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  assert.deepEqual(await saved(page).then(l=>l.map(q=>[q.color,q.note])),[['pink','yeni not']])
  await marksPanel(page)
  await page.click('#docMarks .record')
  await page.click('#quoteDelete')
  assert.equal((await saved(page)).length,1,'onaysız silindi')
  await page.click('#quoteDeleteConfirm')
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  assert.equal((await saved(page)).length,0)
  await page.click('#docHome')
  await at(page,3)
  assert.equal((await record(page)).index,2)
})

scenario('PDF alıntısı metin görünümünde açılır, dönüşte sayfa görünümü geri gelir',async page=>{
  await open(page,save('alinti.pdf',pdf(3)))
  await drawn(page)
  await jump(page,2)
  await fileMenu(page);await page.check('#pdfText')
  await shows(page,'yaprak2')
  await highlight(page,'yaprak2','quoteMark-blue')
  await fileMenu(page);await page.uncheck('#pdfText')
  await drawn(page)
  await jump(page,3)
  await drawn(page)
  await marksPanel(page)
  await page.click('#docMarks .record')
  await at(page,2)
  await page.waitForSelector('#quoteEditor')
  assert.equal(await page.isChecked('#pdfText'),true)
  assert.deepEqual((await painted(page)).blue,['yaprak2'])
  await page.click('#quoteCancel')
  await page.click('#docHome')
  await at(page,3)
  await drawn(page)
  assert.equal(await page.isChecked('#pdfText'),false)
})

scenario('Not merkezi Türkçe arar, süzer ve yalnız doğru belgede konumu taşımadan göz atar',async page=>{
  const first=save('ilk.epub',story()),second=save('ikinci.txt','Dere boyunca uzun yol. '+SECRET)
  await open(page,first)
  await shows(page,'Ortak cümle')
  await highlight(page,'Irmak kıyısında','quoteMark-yellow')
  await note(page,'İlk bölüm notu')
  await jump(page,3)
  await shows(page,'Üçüncü satırı')
  await close(page)
  await open(page,second)
  await shows(page,'Dere boyunca')
  await highlight(page,'uzun yol','quoteSave')
  await close(page)
  const book=await page.inputValue('#page')
  await notebook(page)
  assert.equal((await records(page)).length,3)
  assert.deepEqual(await page.locator('#shelfNoteList h3').allInnerTexts(),['ikinci.txt','ilk.epub'])
  await page.fill('#shelfNoteQuery','IRMAK KIYISINDA')
  assert.equal((await records(page)).length,1)
  await page.fill('#shelfNoteQuery','bulunmayan')
  assert.match(await page.textContent('#shelfNoteCount')??'',/uyan kayıt yok/)
  await page.fill('#shelfNoteQuery','')
  await page.selectOption('#shelfNoteKind','note')
  assert.deepEqual((await records(page)).map(t=>t.split('\n')[0]),['Sayfa 1 · Ayraç notu'])
  await page.selectOption('#shelfNoteKind','')
  await page.selectOption('#shelfNoteDoc',{label:'ikinci.txt'})
  assert.equal((await records(page)).length,1)
  await page.selectOption('#shelfNoteDoc','')
  // Son açılan ikinci belge; ilkinin dosyası yeniden istenir. Yanlış dosyada kayda atlanmaz.
  await entry_(page,'Irmak')
  await page.waitForSelector('#shelfReselect')
  let [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#shelfReselect')])
  await chooser.setFiles(second)
  await shows(page,'Dere boyunca')
  await page.locator('#docNotice').filter({hasText:'bu kaydın belgesi değil'}).waitFor()
  assert.equal(await preview(page),'')
  assert.equal(await page.locator('#docQuotes').isVisible(),false)
  await close(page)
  await notebook(page)
  await entry_(page,'Irmak')
  ;[chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#shelfReselect')])
  await chooser.setFiles(first)
  await page.waitForSelector('#quoteEditor')
  await at(page,1)
  assert.match(await preview(page),/kaldığın yer: sayfa 3/)
  assert.equal(await page.inputValue('#page'),book)
  assert.deepEqual(commands,[])
  await close(page)
  // Bellekteki dosya doğrudan açılır; ayraç notu da göz atmadır.
  await notebook(page)
  await entry_(page,'İlk bölüm notu')
  await shows(page,'Ortak cümle')
  await at(page,1)
  assert.match(await preview(page),/kaldığın yer: sayfa 3/)
  await close(page)
  await open(page,first)
  await at(page,3)
})

scenario('Raftan kaldırma ve geçmiş temizleme kayıtları korur; isimsiz belge ayırt edilir; tam silme onaylıdır',async page=>{
  const file=save('silinecek-ad.epub',story())
  await open(page,file)
  await shows(page,'Ortak cümle')
  await highlight(page,'Son sözler','quoteMark-pink')
  await note(page,'kalacak not')
  await close(page)
  await openShelf(page)
  assert.match(await page.locator('#docShelf .shelf-item').innerText(),/1 not · 1 alıntı/)
  await page.click('#docShelf .shelf-more')
  await page.click('#shelfRemove')
  await page.click('#shelfConfirm')
  await page.click('#shelfTabNotes')
  assert.equal((await records(page)).length,2)
  assert.match(await page.locator('#shelfNoteList h3').innerText(),/^İsimsiz belge · [0-9a-f]{6}$/)
  assert.equal(await page.evaluate(()=>Object.values(localStorage).join().includes('silinecek-ad')),false)
  await entry_(page,'Son sözler')
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#shelfReselect')])
  await chooser.setFiles(file)
  await page.waitForSelector('#quoteEditor')
  await page.click('#quoteCancel')
  // Konumu unutmak alıntıyı korur.
  await fileMenu(page)
  await page.click('#docForget')
  assert.match(await page.textContent('#docForgetCount')??'',/1 ayraç, 1 notlu · 1 alıntı/)
  await page.click('#docForgetPlace')
  assert.deepEqual(await words(page),['Son sözler:pink'])
  await close(page)
  await openShelf(page)
  await page.click('#shelfClear')
  await page.click('#shelfConfirm')
  assert.deepEqual(await words(page),['Son sözler:pink'])
  await page.keyboard.press('Escape')
  // Yalnız alıntısı olan belgede de onay istenir.
  await open(page,file)
  await shows(page,'Ortak cümle')
  await marksPanel(page)
  await page.click('#docMarks [aria-label="Sayfa 1 ayracını sil"]')
  await page.click('#docMarks [aria-label="Silmeyi onayla"]')
  await fileMenu(page)
  await page.click('#docForget')
  assert.equal(await page.textContent('#docForgetAll'),'Tüm kayıtları da sil')
  assert.equal((await saved(page)).length,1)
  await page.click('#docForgetAll')
  assert.equal((await saved(page)).length,0)
  assert.deepEqual(await painted(page),{})
})

scenario('Yedek kitaplıktan dışa aktarılır, geri yüklenir ve kayıtlar not merkezine döner',async page=>{
  await open(page,save('yedek.epub',story()))
  await shows(page,'Ortak cümle')
  await highlight(page,'Ortak cümle','quoteMark-yellow')
  await note(page,'yedeklenecek not')
  await close(page)
  await openShelf(page)
  await page.click('#shelfBackupOpen')
  await page.waitForSelector('#shelfBackup .kbk-export')
  assert.equal(await page.locator('#shelfBack').isVisible(),false)
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('.kbk-export')])
  const path=join(temporary,'indirilen-yedek.json')
  await download.saveAs(path)
  const backup=JSON.parse(readFileSync(path,'utf8'))
  assert.equal(backup.documents.length,1)
  assert.equal(backup.documents[0].quotes[0].text,'Ortak cümle')
  assert.equal(backup.documents[0].notes[0].note,'yedeklenecek not')
  assert(!readFileSync(path,'utf8').includes('yedek.epub'))
  // Escape yedekleme görünümünden kitaplığa döner.
  await page.keyboard.press('Escape')
  assert.equal(await shelfOpen(page),true)
  assert.equal(await page.locator('#shelfBackup').count(),0)
  await page.evaluate(()=>{for(const k of Object.keys(localStorage))if(/^(reader|quotes)-v1-/.test(k))localStorage.removeItem(k)})
  await page.click('#shelfTabNotes')
  assert.equal((await records(page)).length,0)
  await page.click('#shelfBackupOpen')
  await page.setInputFiles('.kbk-file',path)
  // İçe aktarım sonrası raf eşitlemesi bir şey değiştirse de yedek görünümü ve sonucu yerinde kalır.
  await page.evaluate(()=>{
    localStorage.setItem('shelf-v1',JSON.stringify({books:[{key:'reader-v1-'+'a'.repeat(64),name:'kopyasiz.txt',offline:true}],lists:[]}))
  })
  await page.click('.kbk-confirm')
  await page.locator('.kbk-status').filter({hasText:'İçe aktarıldı'}).waitFor()
  await page.waitForFunction(()=>!localStorage.getItem('shelf-v1')!.includes('"offline":true'))
  assert.equal(await page.locator('#shelfBackup .kbk').count(),1)
  assert.match(await page.textContent('.kbk-status')??'',/İçe aktarıldı/)
  await page.click('.kbk-back')
  assert.equal((await records(page)).length,2)
  assert.deepEqual(await words(page),['Ortak cümle:yellow'])
  // Kapatılıp açılan kitaplıkta eski yedek görünümü kalmaz.
  await page.click('#shelfBackupOpen')
  await page.click('#shelfClose')
  await openShelf(page)
  assert.equal(await page.locator('.kbk').count(),0)
})

scenario('Android geri yedeklemeyi kapatır; nottan yeniden seçilen dosya kayda göz atar',async page=>{
  await android(page,save('android-not.txt','Android için seçilecek cümle burada.\n'+SECRET))
  const back=()=>shell(page,s=>s.back())
  await shell(page,s=>s.view())
  await shows(page,'seçilecek cümle')
  await highlight(page,'seçilecek cümle','quoteMark-green')
  await pick(page,'Android için')
  await page.waitForSelector('#quoteMark-green')
  await back()
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  assert.equal(await isOpen(page),true,'geri alıntı araçlarıyla birlikte belgeyi kapattı')
  await back()
  await claimed(page,false)
  // Yeniden başlatma: dosya bellekte değildir.
  await start(page)
  await notebook(page)
  await claimed(page,true)
  await page.click('#shelfBackupOpen')
  await page.waitForSelector('.kbk')
  await back()
  assert.equal(await shelfOpen(page),true)
  assert.equal(await page.locator('.kbk').count(),0)
  await entry_(page,'seçilecek cümle')
  await page.evaluate(()=>{(window as any).shell.picking=true})
  await page.click('#shelfReselect')
  await page.waitForSelector('#quoteEditor')
  assert.match(await preview(page),/kaldığın yer: sayfa 1/)
},{width:320,height:700})

scenario('320 pikselde alıntı araçları ve not merkezi yatay taşmadan sığar',async page=>{
  await open(page,save('uzunbirbelgeadi'.repeat(8)+'.epub',story()))
  await shows(page,'Ortak cümle')
  const fits=async(root:string,...ids:string[])=>{
    const bad=await page.evaluate(([root,ids])=>{
      const holder=document.querySelector(root as string)!
      const out=(ids as string[]).filter(id=>{
        const node=document.getElementById(id)!
        node.scrollIntoView({block:'nearest'})
        const r=node.getBoundingClientRect()
        return !r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1
      })
      if(holder.scrollWidth>holder.clientWidth+1)out.push('yatay taşma '+root)
      return out
    },[root,ids] as const)
    assert.deepEqual(bad,[])
  }
  await pick(page,'Ortak cümle')
  await page.waitForSelector('#quoteNoteOpen')
  await fits('#docQuotes','quoteMark-yellow','quoteMark-pink','quoteSave','quoteNoteOpen','quoteClose')
  await page.click('#quoteNoteOpen')
  await page.fill('#quoteNote','uzunbirkelime'.repeat(30))
  await fits('#docQuotes','quoteNote','quoteCancel','quoteEditSave')
  await page.click('#quoteEditSave')
  await marksPanel(page)
  await fits('#docMarks','docMark','docMusic')
  await close(page)
  await notebook(page)
  await fits('#shelfBody','shelfNoteQuery','shelfNoteDoc','shelfNoteKind','shelfBackupOpen','shelfTabNotes','shelfClose')
  assert.equal(await page.locator('#docShelf').evaluate(d=>d.scrollWidth<=d.clientWidth),true)
  await page.click('#shelfBackupOpen')
  await page.waitForSelector('.kbk-export')
  assert.equal(await page.locator('#shelfBody').evaluate(d=>d.scrollWidth<=d.clientWidth+1),true)
},{width:320,height:640})

scenario('Metinsiz PDF uyarısı alıntılanmaz; aynı cümle belgedeyse alıntılanır',async page=>{
  const sentence='Bu sayfada seçilebilir metin yok. PDF görünümüne dönebilirsin.'
  await open(page,save('metinsiz.pdf',pdf(2,n=>n===1?'':SECRET+' yaprak')))
  await drawn(page)
  await fileMenu(page);await page.check('#pdfText')
  await shows(page,sentence)
  await pick(page,'seçilebilir metin')
  // Seçim gecikmeli değerlendirilir; araçların gelmemesi için bekleme süresi geçmeli.
  await page.waitForTimeout(500)
  assert.equal(await page.locator('#docQuotes').isVisible(),false)
  assert.equal((await saved(page)).length,0)
  // Aynı belgenin metinli sayfası ve cümleyi gerçekten içeren belge normal çalışır.
  await jump(page,2)
  await shows(page,'yaprak')
  await highlight(page,'yaprak','quoteSave')
  await open(page,save('ayni-cumle.txt',sentence+'\n'+SECRET))
  await shows(page,sentence)
  await highlight(page,'seçilebilir metin','quoteMark-yellow')
  assert.deepEqual(await words(page),['seçilebilir metin:yellow','yaprak:none'])
  assert.deepEqual(await painted(page),{yellow:['seçilebilir metin']})
})

scenario('PDF metninde yinelenen sözcüğün vurgusu doğru yerde kalır; arama ve yeniden açma kaydırmaz',async page=>{
  const file=save('yinelenen.pdf',pdf(1,()=>'kavak sazlik kavak tepe kavak '+SECRET))
  await open(page,file)
  await drawn(page)
  await fileMenu(page);await page.check('#pdfText')
  await shows(page,'sazlik')
  const text=await content(page),second=text.indexOf('kavak',1)
  await pick(page,'kavak',1)
  await page.click('#quoteMark-yellow')
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  assert.deepEqual((await saved(page)).map(q=>(q as unknown as {start:number}).start),[second])
  assert.deepEqual(await offsets(page),[second])
  await page.click('#docFind')
  await page.fill('#docQuery','kavak')
  await page.waitForFunction(()=>document.querySelectorAll('#docPage mark').length===3)
  assert.deepEqual(await offsets(page),[second])
  await page.fill('#docQuery','')
  assert.equal(await page.locator('#docPage mark').count(),0)
  assert.deepEqual(await offsets(page),[second])
  await page.fill('#docQuery','sazlik kavak')
  await page.waitForSelector('#docPage mark')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#docFinder',{state:'hidden'})
  assert.deepEqual(await offsets(page),[second])
  await close(page)
  await open(page,file)
  await drawn(page)
  await fileMenu(page);await page.check('#pdfText')
  await shows(page,'sazlik')
  await repainted(page)
  assert.deepEqual(await offsets(page),[second])
})

// ---------------------------------------------------------------- Uzun sayfada okuma sınırı

/** Numaralı satırlardan oluşan tek parçalık uzun metin; `extra` istenen satırlara sözcük ekler. */
const numbered=(extra:(i:number)=>string=()=>'',count=300)=>
  Array.from({length:count},(_,i)=>('satır '+i+'. '+extra(i)).trimEnd()).join('\n')+'\n'+SECRET
const marked=(words:Record<number,string>)=>numbered(i=>words[i]??'')
/** Verilen metnin alt kenarı ile okuma alanının alt kenarı arasındaki fark. Artı: görünüm altında. */
const below=(page:Page,needle:string)=>page.locator('#docPage').evaluate((root,text)=>{
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  while(walker.nextNode()){
    const at=walker.currentNode.textContent!.indexOf(text)
    if(at<0)continue
    const range=document.createRange()
    range.setStart(walker.currentNode,at)
    range.setEnd(walker.currentNode,at+text.length)
    return range.getBoundingClientRect().bottom-document.getElementById('docScroll')!.getBoundingClientRect().bottom
  }
  return NaN
},needle)
/** Okuma alanında tamamı görünen son numaralı satır. */
async function lastLine(page:Page){
  let last=0
  while(await below(page,'satır '+(last+1)+'.')<=0)last++
  assert(last>3&&last<250,'sınır ölçülemedi: '+last)
  return last
}
const scrollTo=async(page:Page,top:number)=>{
  await page.locator('#docScroll').evaluate((node,y)=>{node.scrollTop=y},top)
  await page.waitForTimeout(300) // Kaydırma kaydı gecikmeli yazılır.
}
const marks=(page:Page)=>page.locator('#docPage mark').count()
const closeFind=async(page:Page)=>{await page.click('#docFind');await page.waitForSelector('#docFinder',{state:'hidden'})}

scenario('Uzun metinde arama ve vurgu ekranda görülen yerde biter, tüm belge yalnızca seçilince',async page=>{
  await open(page,save('uzun.txt',marked({2:'erkenkelime',250:'ilerikelime'})))
  await shows(page,'satır 299.')
  await page.click('#docFind')
  await page.fill('#docQuery','ilerikelime')
  assert.equal(await marks(page),0,'okunmamış eşleşme vurgulandı')
  assert.equal(await page.textContent('#docMatches'),'0')
  await page.press('#docQuery','Enter')
  assert.equal(await scrolled(page),0)
  await search(page,'ilerikelime')
  assert.deepEqual(await results(page),[])
  assert.match(await status(page),/Eşleşme yok.*okuduğun yere kadar/)
  await search(page,'erkenkelime')
  assert.deepEqual(await results(page),['Sayfa 1'])
  await search(page,'ilerikelime','all')
  assert.deepEqual(await results(page),['Sayfa 1'])
  assert.match(await page.locator('#docResults button').innerText(),/okumadığın kısım/)
  // Bilinçli tam aramada açık sayfadaki eşleşmeye de gidilir; kalınan yer ilerlemez.
  await page.fill('#docQuery','ilerikelime')
  await page.waitForFunction(()=>document.getElementById('docScroll')!.scrollTop>500)
  await page.waitForTimeout(300)
  assert.equal((await record(page))?.scroll??0,0)
  // Kapsam geri alınınca vurgu ve görünüm okunan yere döner.
  await page.selectOption('#docScope','read')
  assert.equal(await marks(page),0)
  assert.equal(await scrolled(page),0)
})

scenario('Eşleşme gezintisi okunmamış satırı açmaz; arama kapanınca okunan yer durur',async page=>{
  await open(page,save('gezinti.txt',numbered(i=>i%4?'':'ortak')))
  await shows(page,'satır 299.')
  await scrollTo(page,1500)
  const last=await lastLine(page),place=await record(page)
  await page.click('#docFind')
  await page.fill('#docQuery','ortak')
  const count=await marks(page)
  assert.equal(count,Math.floor(last/4)+1,'vurgu sayısı görülen satırlarla uyuşmuyor')
  for(let i=0;i<=count;i++){
    await page.press('#docQuery','Enter')
    assert(await below(page,'satır '+(last+1)+'.')>0,'gezinti okunmamış satırı açtı')
  }
  // Son eşleşmeye gidilmişken paneli kapatmak da görünümü ilerletmez.
  await page.fill('#docQuery','ortak')
  for(let i=1;i<count;i++)await page.press('#docQuery','Enter')
  await closeFind(page)
  assert(await below(page,'satır '+(last+1)+'.')>0,'panel kapanınca okunmamış satır açıldı')
  await page.waitForTimeout(300)
  assert(Math.abs((await record(page)).scroll-place.scroll)<.002,'arama kalınan yeri değiştirdi')
},{width:320,height:640})

scenario('Aynı sayfada önizleme ve geri dönüp arama sınırı genişletmez; okudukça genişler',async page=>{
  await open(page,save('onizleme.txt',marked({2:'erkenkelime',250:'ilerikelime'})))
  await shows(page,'satır 299.')
  await scrollTo(page,600)
  await search(page,'erkenkelime')
  await result(page,1)
  await page.waitForSelector('#docHome:not([hidden])')
  await scrollTo(page,100000)
  await page.click('#docHits')
  await search(page,'ilerikelime')
  assert.deepEqual(await results(page),[],'önizlemede görülen yer okuma sınırı oldu')
  assert.equal(await marks(page),0)
  await page.click('#docHome')
  await page.waitForFunction(()=>Math.abs(document.getElementById('docScroll')!.scrollTop-600)<3)
  await search(page,'ilerikelime')
  assert.deepEqual(await results(page),[])
  assert.equal(await marks(page),0)
  await closeFind(page)
  await scrollTo(page,100000)
  await search(page,'ilerikelime')
  assert.deepEqual(await results(page),['Sayfa 1'])
  // Geri kaydırınca sınır da geri gelir.
  await closeFind(page)
  await scrollTo(page,0)
  await page.click('#docFind')
  assert.deepEqual(await results(page),[],'sınır dışında kalan sonuç durdu')
})

scenario('Bölümlü belgede önceki bölümler tam, okunan bölüm görülen yere kadar aranır',async page=>{
  const chapter=(name:string,first:string,last:string)=>xhtml(`<p>${SECRET} ${first}</p>`+
    Array.from({length:80},(_,i)=>`<p>${name} satırı ${i}</p>`).join('')+`<p>${last}</p>`)
  await open(page,save('bolum.epub',pack(epubParts([chapter('Bir','birbasi','birsonu'),chapter('İki','ikibasi','ikisonu')]))))
  await shows(page,'Bir satırı')
  await jump(page,2);await shows(page,'İki satırı')
  for(const [term,expected] of [['birsonu',['Sayfa 1']],['ikibasi',['Sayfa 2']],['ikisonu',[]]] as const){
    await search(page,term)
    assert.deepEqual(await results(page),expected,term)
  }
  // Önceki sayfaya gerçekten dönmek okuma yerini, dolayısıyla sınırı geri alır.
  await closeFind(page)
  await jump(page,1);await shows(page,'Bir satırı')
  await search(page,'birsonu')
  assert.deepEqual(await results(page),[])
  await search(page,'birbasi')
  assert.deepEqual(await results(page),['Sayfa 1'])
})

scenario('320 pikselde tek sayfalık Markdown görülen son satıra kadar aranır',async page=>{
  const body=Array.from({length:200},(_,i)=>`satır ${i}. q${i}z`).join('\n\n')
  await open(page,save('dar.md',body+'\n\n'+SECRET))
  await shows(page,'satır 199.')
  await scrollTo(page,900)
  const last=await lastLine(page)
  // Başka bir panel açıkken aramaya geçmek görülen yeri daraltmaz.
  await marksPanel(page)
  await search(page,'q'+last+'z')
  assert.equal(await page.locator('#docScan').isVisible(),true)
  assert.deepEqual(await results(page),['Sayfa 1'],'görülen son satır aranmadı')
  await search(page,'q'+(last+1)+'z')
  assert.deepEqual(await results(page),[],'görünümün altındaki satır arandı')
  assert.equal(await marks(page),0)
  await search(page,'q'+(last+1)+'z','all')
  assert.deepEqual(await results(page),['Sayfa 1'])
},{width:320,height:640})

// ---------------------------------------------------------------- PDF sayfa düzeni

const halves=(page:Page,n:number)=>page.waitForFunction(count=>
  document.querySelectorAll('#docPage canvas').length===count&&document.querySelectorAll('#docPage [data-half]').length===(count>1?count:0),n)
async function layoutMenu(page:Page){
  await fileMenu(page)
  if(!await page.locator('#pdfViewSplit').isVisible())await page.click('#pdfView>summary')
}
const savedViews=(page:Page)=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('pdfview-v1-')))
const boxes=(page:Page)=>page.locator('#docPage canvas').evaluateAll(list=>list.map(c=>{
  const r=c.getBoundingClientRect()
  return {top:r.top,bottom:r.bottom,width:r.width,pixels:(c as HTMLCanvasElement).width}
}))

scenario('Sayfa düzeni iki sayfalık taramayı alt alta böler, hatırlar ve sıfırlar',async page=>{
  const file=save('tarama.pdf',spreadPdf(4))
  await open(page,file)
  await drawn(page)
  await jump(page,2)
  await drawn(page)
  const [whole]=await boxes(page)
  await layoutMenu(page)
  await page.check('#pdfViewSplit')
  await halves(page,2)
  await at(page,2)
  assert.equal(await page.locator('#docMenu').isVisible(),true,'ayar sırasında menü kapandı')
  const [left,right]=await boxes(page)
  assert(right.top>=left.bottom,'yarılar alt alta değil')
  assert(Math.abs(left.width-whole.width)<2,'yarı tam genişlikte değil')
  assert(left.pixels>=whole.pixels*.9,'bölünen sayfa düşük çözünürlükle çizildi')
  await page.fill('#pdfViewLeft','10')
  // Soldan kırpınca kalan yarı aynı genişliğe büyür, yani uzar.
  await page.waitForFunction(old=>(document.querySelector('#docPage canvas')?.getBoundingClientRect().height??0)>old+1,left.bottom-left.top)
  await halves(page,2)
  assert.equal((await savedViews(page)).length,1)
  await start(page)
  await open(page,file)
  await at(page,2)
  await halves(page,2)
  await layoutMenu(page)
  assert.equal(await page.inputValue('#pdfViewLeft'),'10')
  await page.click('#pdfViewReset')
  await halves(page,1)
  assert.deepEqual(await savedViews(page),[])
  assert.equal(await page.locator('#docPage .pdf-view-page').count(),0)
  // Metin görünümünde ve PDF olmayan belgede bölüm görünmez.
  await page.check('#pdfText')
  await shows(page,'Sol yaprak 2')
  await fileMenu(page)
  assert.equal(await page.locator('#pdfView').isVisible(),false)
  await open(page,save('duz-metin.txt','düz metin'))
  await shows(page,'düz metin')
  await fileMenu(page)
  assert.equal(await page.locator('#pdfView').isVisible(),false)
})

scenario('Düzen değişimi göz atmayı, konumu ve müziği bozmaz; unutmak düzeni siler',async page=>{
  await page.click('#toggle')
  await page.waitForFunction(()=>document.querySelector('#connection')?.textContent?.includes('Çalıyor'))
  await open(page,save('goz.pdf',spreadPdf(12)))
  await drawn(page)
  await marksPanel(page)
  await page.click('#docMarks .mark-toggle')
  await fileMenu(page)
  await page.check('#docLink')
  await jump(page,9);await drawn(page)
  await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('#page')!.value==='9')
  const song=await page.textContent('#track')
  commands=[]
  await marksPanel(page)
  await page.locator('#docMarks .mark-go').click()
  await at(page,1);await drawn(page)
  await layoutMenu(page)
  await page.check('#pdfViewSplit')
  await halves(page,2)
  await at(page,1)
  assert.match(await page.textContent('#docPreview')??'',/kaldığın yer: sayfa 9/)
  assert.equal((await record(page)).index,8)
  assert.equal(await page.inputValue('#page'),'9')
  assert.equal(await page.textContent('#track'),song)
  assert.deepEqual(commands,[])
  await page.click('#docHome')
  await at(page,9);await halves(page,2)
  assert.equal(await page.inputValue('#page'),'9')
  await fileMenu(page)
  await page.click('#docForget')
  await page.click('#docForgetPlace')
  await halves(page,1)
  await at(page,9)
  assert.deepEqual(await savedViews(page),[])
})

scenario('Bölünmüş sayfada sağ yarıdaki başlık sağ yarıya işaretlenir',async page=>{
  await open(page,save('yerimi.pdf',spreadPdf(2)))
  await drawn(page)
  await layoutMenu(page)
  await page.check('#pdfViewSplit')
  await halves(page,2)
  await fileMenu(page)
  await page.click('#docContentsOpen')
  await page.locator('#docContentsList button').filter({hasText:'Sag bolum'}).or(page.locator('#docContentsAll:not([hidden])')).first().waitFor()
  await page.locator('#docPage [data-half=right] [data-kita-heading]').waitFor({state:'attached'})
  assert.equal(await page.locator('#docPage [data-half=left] [data-kita-heading]').count(),0)
})

scenario('320 pikselde sayfa düzeni denetimleri sığar ve bölünmüş sayfa taşmaz',async page=>{
  await open(page,save('dar-tarama.pdf',spreadPdf(2)))
  await drawn(page)
  await layoutMenu(page)
  await page.check('#pdfViewSplit')
  await halves(page,2)
  await layoutMenu(page)
  const outside=await page.evaluate(ids=>ids.filter(id=>{
    const node=document.getElementById(id)!
    node.scrollIntoView({block:'nearest'})
    const r=node.getBoundingClientRect()
    return !r.width||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1
  }),['pdfViewSplit','pdfViewLeft','pdfViewRight','pdfViewTop','pdfViewBottom','pdfViewReset','docForget','docClose'])
  assert.deepEqual(outside,[])
  assert(await page.evaluate(()=>['viewer','docMenu','docScroll'].every(id=>{
    const node=document.getElementById(id)!
    return node.scrollWidth<=node.clientWidth+1
  })),'yatay taşma')
  assert.deepEqual(await unnamed(page),[])
},{width:320,height:640})

scenario('Kaydırıcıdan başlayan dikey kaydırma kırpmayı değiştirmez; dokunma, yatay sürükleme ve klavye değiştirir',async page=>{
  await open(page,save('dokunma.pdf',spreadPdf(2)))
  await drawn(page)
  await layoutMenu(page)
  await page.fill('#pdfViewLeft','4')
  await page.waitForSelector('#docPage .pdf-view-crop canvas')
  const saved=()=>page.evaluate(()=>Object.entries(localStorage).find(([k])=>k.startsWith('pdfview-v1-'))?.[1]??'')
  const before=await saved()
  assert.match(before,/"left":4/)
  await page.evaluate(()=>{
    const w=window as any
    w.redraws=0
    new MutationObserver(()=>w.redraws++).observe(document.getElementById('docPage')!,{childList:true})
  })
  const redraws=()=>page.evaluate(()=>(window as any).redraws as number)
  const cdp=await page.context().newCDPSession(page)
  const send=(type:'touchStart'|'touchMove'|'touchEnd'|'touchCancel',points:number[][])=>
    cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y])=>({x,y}))})
  const scrollTop=()=>page.evaluate(()=>document.getElementById('docMenu')!.scrollTop)
  /** Kaydırma ve ivmesi bitene kadar bekler. */
  async function settle(){
    for(let last=-1,top=await scrollTop();top!==last;last=top,top=await scrollTop())await page.waitForTimeout(200)
  }
  async function toEnd(){
    await page.evaluate(()=>{const menu=document.getElementById('docMenu')!;menu.scrollTop=menu.scrollHeight})
    await page.waitForTimeout(200)
  }
  /** `share` noktaları kaydırıcının genişliğine oranlıdır; `path` başlangıca göre piksel kaymalarıdır. */
  async function gesture(id:string,share:number,path:number[][],end:'touchEnd'|'touchCancel'='touchEnd'){
    const box=(await page.locator('#'+id).boundingBox())!
    const x=box.x+box.width*share,y=box.y+box.height/2
    await send('touchStart',[[x,y]])
    let [fromX,fromY]=[0,0]
    for(const [toX,toY] of path){
      for(let i=1;i<=8;i++){
        await send('touchMove',[[x+fromX+(toX-fromX)*i/8,y+fromY+(toY-fromY)*i/8]])
        await page.waitForTimeout(16)
      }
      ;[fromX,fromY]=[toX,toY]
    }
    await send(end,[])
    await settle()
  }
  const untouched=async(id:string,value:string,label:string)=>{
    assert.equal(await page.inputValue('#'+id),value,label+': değer değişti')
    assert.equal(await page.textContent('#'+id+'+span'),'%'+value,label+': sayı değişti')
    assert.equal(await saved(),before,label+': kayıt değişti')
    assert.equal(await redraws(),0,label+': sayfa yeniden çizildi')
  }
  for(const id of ['pdfViewLeft','pdfViewRight','pdfViewTop','pdfViewBottom']){
    await toEnd()
    const end=await scrollTop()
    assert(end>100,'menü kaydırılabilir değil')
    await gesture(id,.7,[[0,240]])
    assert(await scrollTop()<end,id+': dikey kaydırma engellendi')
    await untouched(id,id==='pdfViewLeft'?'4':'0',id+' aşağı sürükleme')
  }
  await toEnd()
  await gesture('pdfViewLeft',.7,[[0,-200]])
  await untouched('pdfViewLeft','4','sonda yukarı sürükleme')
  await toEnd()
  await gesture('pdfViewLeft',.7,[[5,2],[30,220]])
  await untouched('pdfViewLeft','4','titreyip dikey kaydırma')
  await toEnd()
  await gesture('pdfViewLeft',.7,[[0,200],[0,0]])
  await untouched('pdfViewLeft','4','gidip dönen kaydırma')
  await toEnd()
  await gesture('pdfViewLeft',.7,[],'touchCancel')
  await untouched('pdfViewLeft','4','iptal edilen dokunuş')

  const value=async()=>Number(await page.inputValue('#pdfViewLeft'))
  const committed=async(label:string)=>{
    const now=await value()
    assert.match(await saved(),new RegExp('"left":'+now+'[,}]'),label+': kaydedilmedi')
    assert(await redraws()>0,label+': sayfa yeniden çizilmedi')
    await page.evaluate(()=>{(window as any).redraws=0})
  }
  const width=async()=>(await page.locator('#pdfViewLeft').boundingBox())!.width
  await toEnd()
  await gesture('pdfViewLeft',.16,[[await width()*.56,0]])
  assert(await value()>=15,'yatay sürükleme işlemedi')
  await committed('yatay sürükleme')
  await toEnd()
  await gesture('pdfViewLeft',.72,[[-await width()*.3,0],[-await width()*.3,90]])
  assert(await value()<=13,'dikeye sapan yatay sürükleme işlemedi')
  await committed('yatay başlayan sürükleme')
  await toEnd()
  await gesture('pdfViewLeft',.9,[])
  assert(await value()>=20,'dokunma işlemedi')
  await committed('dokunma')
  const tapped=await value()
  await page.press('#pdfViewLeft','ArrowLeft')
  assert.equal(await value(),tapped-1)
  await committed('klavye')
},{width:412,height:880},true)

// ---------------------------------------------------------------- Klasörden aç

type Child={name:string,text?:string,size?:number,children?:Child[]}
type Tree={picks:number,mode:string,walked:number,nested:number,got:string[],read:string[],
  cancel:boolean,holdPick:boolean,holdFile:boolean,release:()=>void}
const RIVER='IRMAK KIYISI '+SECRET+'.txt',LEAF='İnce yaprak '+SECRET+'.md',TABLE='tablo-'+SECRET+'.csv'
const CHOSEN:Child[]=[
  {name:TABLE,text:'a,b'},{name:RIVER,text:'ırmak metni '+SECRET},{name:LEAF,text:'# yaprak'},
  {name:'.gizli-'+SECRET+'.txt'},{name:'program-'+SECRET+'.exe'},
  {name:'alt-'+SECRET,children:[{name:'icerde-'+SECRET+'.txt'}]},{name:'dizin-'+SECRET+'.txt',children:[]}
]
/** Salt okunur klasör seçicisinin taklidi. `read` yalnızca içeriğine dokunulan dosyaları sayar. */
const folder=(page:Page,children:Child[])=>page.evaluate(all=>{
  const gates:(()=>void)[]=[]
  const wait=(on:boolean)=>on?new Promise<void>(ok=>gates.push(ok)):Promise.resolve()
  const log={picks:0,mode:'',walked:0,nested:0,got:[] as string[],read:[] as string[],
    cancel:false,holdPick:false,holdFile:false,release:()=>gates.splice(0).forEach(ok=>ok())}
  const tracked=(child:Child)=>{
    const file=new File([child.text??''],child.name)
    for(const method of ['arrayBuffer','slice','text','stream']){
      const real=(file as any)[method].bind(file)
      Object.defineProperty(file,method,{value:(...args:unknown[])=>{log.read.push(child.name);return real(...args)}})
    }
    if(child.size)Object.defineProperty(file,'size',{value:child.size})
    return file
  }
  const deeper=()=>{log.nested++;throw Error('alt klasöre inildi')}
  const handle=(child:Child)=>child.children?
    {kind:'directory',name:child.name,values:deeper,entries:deeper,keys:deeper,getFileHandle:deeper,getDirectoryHandle:deeper}:
    {kind:'file',name:child.name,getFile:async()=>{log.got.push(child.name);await wait(log.holdFile);return tracked(child)}}
  Object.assign(window,{tree:log,showDirectoryPicker:async(options?:{mode?:string})=>{
    log.picks++;log.mode=options?.mode??''
    await wait(log.holdPick)
    if(log.cancel)throw new DOMException('vazgeçildi','AbortError')
    return {kind:'directory',name:'kok',values:async function*(){for(const child of all){log.walked++;yield handle(child)}}}
  }})
},children)
const tree=<T>(page:Page,run:(t:Tree)=>T)=>page.evaluate('('+run+')(window.tree)') as Promise<T>
const names=(page:Page)=>page.locator('#folderResults li:visible bdi').allTextContents()
const fileRow=(page:Page,name:string)=>page.locator('#folderResults button').filter({hasText:name})
async function folderStep(page:Page){
  if(!await shelfOpen(page))await openShelf(page)
  await page.click('#shelfFolderOpen')
  await page.waitForSelector('#shelfFolder')
}
async function chooseFolder(page:Page,count:number){
  await page.click('#folderPick')
  await page.waitForFunction(n=>document.querySelectorAll('#folderResults li').length===n&&
    document.querySelector('#shelfFolder [aria-busy=true]')===null,count)
}
const stored=(page:Page)=>page.evaluate(()=>JSON.stringify(Object.entries(localStorage).sort()))
/** Kitaplık üst düğmeleri ve klasör adımı görünür alana sığar. */
async function fitsFolder(page:Page,selectors:string[]){
  const bad=await page.evaluate(wanted=>{
    const out=wanted.filter(selector=>{
      const node=document.querySelector(selector)!
      node.scrollIntoView({block:'nearest'})
      const r=node.getBoundingClientRect()
      return r.width<44||r.height<44||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1
    })
    for(const id of ['docShelf','shelfBody']){
      const holder=document.getElementById(id)!
      if(holder.scrollWidth>holder.clientWidth+1)out.push('yatay taşma '+id)
    }
    return out
  },selectors)
  assert.deepEqual(bad,[])
}

for(const viewport of [{width:320,height:640},{width:900,height:760}])
scenario(viewport.width+' pikselde Klasörden aç, Dosya aç’ın yanında ve adımı sığar',async page=>{
  await folder(page,[...CHOSEN,{name:'uzunbirklasorbelgeadi'.repeat(8)+'.epub'}])
  await openShelf(page)
  await fitsFolder(page,['#shelfChoose','#shelfFolderOpen'])
  assert.equal(await page.getByRole('button',{name:'Klasörden aç'}).count(),1)
  const [file,dir]=await Promise.all(['#shelfChoose','#shelfFolderOpen'].map(id=>page.locator(id).boundingBox()))
  assert(Math.abs(file!.y-dir!.y)<2,'düğmeler yan yana değil')
  await folderStep(page)
  assert.equal(await page.textContent('#shelfTitle'),'Klasörden aç')
  await chooseFolder(page,4)
  await fitsFolder(page,['#shelfBack','#shelfClose','#folderPick','#folderQuery','#folderType','#folderResults li:last-child button'])
},viewport)

scenario('Klasör adımı kendiliğinden seçici açmaz; Geri ve Escape klasör düğmesine döner',async page=>{
  await folder(page,CHOSEN)
  await openShelf(page)
  for(const leave of [()=>page.click('#shelfBack'),()=>page.keyboard.press('Escape')]){
    await folderStep(page)
    assert.equal(await focused(page),'folderPick')
    assert.equal(await page.locator('#shelfChoose').isVisible(),false)
    assert.equal(await page.locator('#shelfTabRecent').isVisible(),false)
    assert.equal(await page.locator('#shelfBack').isVisible(),true)
    await leave()
    assert.equal(await shelfOpen(page),true)
    assert.equal(await page.locator('#shelfFolder').count(),0)
    assert.equal(await focused(page),'shelfFolderOpen')
  }
  assert.equal(await tree(page,t=>t.picks),0)
  // Not merkezinde iki açma düğmesi de yer kaplamaz.
  await page.click('#shelfTabNotes')
  assert.equal(await page.locator('#shelfFolderOpen').isVisible(),false)
})

scenario('Klasör yalnız doğrudan içindekileri listeler, Türkçe arar, süzer ve yalnız dokunulanı okur',async page=>{
  await folder(page,CHOSEN)
  await folderStep(page)
  await chooseFolder(page,3)
  assert.deepEqual(await names(page),[RIVER,LEAF,TABLE])
  assert.deepEqual(await tree(page,t=>[t.picks,t.mode,t.nested,t.got,t.read]),[1,'read',0,[],[]])
  for(const [words,found] of [['ırmak kıyısı',[RIVER]],['İNCE',[LEAF]],['irmak',[]],['',[RIVER,LEAF,TABLE]]] as const){
    await page.fill('#folderQuery',words)
    assert.deepEqual(await names(page),found,'arama: '+words)
  }
  await page.selectOption('#folderType','md')
  assert.deepEqual(await names(page),[LEAF])
  await page.selectOption('#folderType','')
  assert.deepEqual(await names(page),[RIVER,LEAF,TABLE])
  assert.deepEqual(await tree(page,t=>[t.got,t.read]),[[],[]])
  assert.equal((await stored(page)).includes(SECRET),false,'listeleme bir şey kaydetti')

  await fileRow(page,RIVER).click()
  await shows(page,'ırmak metni')
  assert.equal(await shelfOpen(page),false)
  assert.deepEqual(await tree(page,t=>t.got),[RIVER])
  assert.deepEqual([...new Set(await tree(page,t=>t.read))],[RIVER])
  assert.deepEqual((await shelved(page)).map(b=>b.name),[RIVER])
  const kept=await stored(page)
  for(const name of [LEAF,TABLE,'gizli','program-','alt-','dizin-','kok'])assert.equal(kept.includes(name),false,'saklandı: '+name)
  // Klasör tutamacı veya listesi için ayrı depo açılmaz. Okuyucunun yazı tipi deposu bulunabilir, boş kalır.
  const databases=(await page.evaluate(()=>indexedDB.databases())).map(d=>d.name).filter(n=>n!=='kita-shelf')
  assert.deepEqual(databases.filter(n=>n!=='kita-typography'),[])
  if(databases.includes('kita-typography'))assert.deepEqual(await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((ok,fail)=>{
      const request=indexedDB.open('kita-typography')
      request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error)
    })
    try{
      const stores=[...db.objectStoreNames]
      const count=await new Promise<number>((ok,fail)=>{
        const request=db.transaction('font').objectStore('font').count()
        request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error)
      })
      return {stores,count}
    }finally{db.close()}
  }),{stores:['font'],count:0})
  await close(page)
  await folderStep(page)
  assert.equal(await page.locator('#folderResults li').count(),0,'klasör listesi saklanmış')
  assert.equal(await tree(page,t=>t.picks),1)
})

scenario('Klasöre bakıp çıkmak ve seçiciden vazgeçmek eski geçmişi değiştirmez',async page=>{
  await open(page,save('eski.epub',pack(epubParts(chapters('Bir','Iki','Uc')))))
  await shows(page,'Bir')
  await jump(page,2)
  await close(page)
  const before=await stored(page)
  await folder(page,CHOSEN)
  await folderStep(page)
  await tree(page,t=>{t.cancel=true})
  await page.click('#folderPick')
  await page.waitForFunction(()=>document.querySelector('#folderPick')!.getAttribute('aria-disabled')==='false')
  assert.equal(await page.textContent('#folderError'),'')
  assert.equal(await page.locator('#folderResults li').count(),0)
  await tree(page,t=>{t.cancel=false})
  await chooseFolder(page,3)
  await tree(page,t=>{t.cancel=true})
  await page.click('#folderPick')
  await page.waitForFunction(()=>document.querySelector('#folderPick')!.getAttribute('aria-disabled')==='false')
  assert.deepEqual(await names(page),[RIVER,LEAF,TABLE],'vazgeçince önceki liste kayboldu')
  await page.fill('#folderQuery','yaprak')
  await page.click('#shelfBack')
  assert.equal(await stored(page),before)
  assert.deepEqual(await tree(page,t=>[t.got,t.read]),[[],[]])
  await page.click('#docShelf .shelf-go')
  await shows(page,'Iki');await at(page,2)
})

scenario('Geri, Escape veya kapatmadan sonra gelen klasör ve dosya açılmaz',async page=>{
  await folder(page,CHOSEN)
  const ways=[()=>page.click('#shelfBack'),()=>page.keyboard.press('Escape'),()=>page.click('#shelfClose')]
  const nothing=async(label:string)=>{
    await tree(page,t=>t.release())
    await page.waitForTimeout(200)
    assert.equal(await isOpen(page),false,label+': belge açıldı')
    assert.equal(await page.locator('#folderResults li').count(),0,label+': eski liste geldi')
    assert.deepEqual(await shelved(page),[],label)
    assert.deepEqual(await tree(page,t=>t.read),[],label+': içerik okundu')
  }
  for(const leave of ways){
    await tree(page,t=>{t.holdPick=true})
    await folderStep(page)
    await page.click('#folderPick')
    await leave()
    await folderStep(page)
    await nothing('geç gelen klasör')
    await tree(page,t=>{t.holdPick=false})

    await tree(page,t=>{t.holdFile=true;t.got=[]})
    await chooseFolder(page,3)
    await fileRow(page,RIVER).click()
    await page.waitForFunction(()=>(window as unknown as {tree:Tree}).tree.got.length===1)
    await leave()
    await folderStep(page)
    await nothing('geç gelen dosya')
    await tree(page,t=>{t.holdFile=false})
    await page.click('#shelfBack')
  }
})

scenario('Kitaplık arkada yeniden eşitlenince klasör adımı yeniden kurulmaz',async page=>{
  await folder(page,CHOSEN)
  await openShelf(page)
  await page.click('#shelfClose')
  await page.evaluate(()=>{
    localStorage.setItem('shelf-v1',JSON.stringify({books:[{key:'reader-v1-'+'a'.repeat(64),name:'kopyasiz.txt',offline:true}],lists:[]}))
  })
  await page.evaluate(async()=>{
    const dialog=document.getElementById('docShelf') as HTMLDialogElement
    document.getElementById('readerShelf')!.click()
    for(let i=0;i<1000&&!dialog.open;i++)await Promise.resolve()
    document.getElementById('shelfFolderOpen')!.click()
    ;(window as any).mounted=document.getElementById('folderPick')
  })
  await page.waitForFunction(()=>!localStorage.getItem('shelf-v1')!.includes('"offline":true'))
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(()=>(window as any).mounted===document.getElementById('folderPick')),true)
  assert.equal(await tree(page,t=>t.picks),0)
})

scenario('Klasör sınırları: 5.000 öğe, 1.000 belge ve 80 MB açma sınırı',async page=>{
  const many=(count:number,extension:string)=>Array.from({length:count},(_,i)=>({name:'belge'+i+'.'+extension}))
  for(const [children,count,walked] of [[many(1200,'txt'),1000,1001],[[...many(5000,'exe'),{name:'sonda.txt'}],0,5001]] as const){
    await folder(page,[...children])
    await folderStep(page)
    await chooseFolder(page,count)
    assert.equal(await page.locator('#folderTruncated').isVisible(),true)
    assert.equal(await tree(page,t=>t.walked),walked)
    assert.deepEqual(await tree(page,t=>[t.got,t.read]),[[],[]])
    await page.click('#shelfBack')
  }
  await folder(page,[{name:'dev.pdf',size:81*1024*1024}])
  await folderStep(page)
  await chooseFolder(page,1)
  assert.equal(await page.locator('#folderTruncated').isVisible(),false)
  await fileRow(page,'dev.pdf').click()
  await page.locator('#folderError').filter({hasText:'80 MB'}).waitFor()
  assert.equal(await isOpen(page),false)
  assert.deepEqual(await tree(page,t=>t.read),[])
  assert.deepEqual(await shelved(page),[])
})

scenario('Klasör seçemeyen tarayıcı bunu söyler ve kendiliğinden dosya seçtirmez',async page=>{
  await page.evaluate(()=>{(window as any).showDirectoryPicker=undefined})
  let choosers=0
  page.on('filechooser',()=>{choosers++})
  await folderStep(page)
  assert.equal(await page.locator('#folderUnsupported').isVisible(),true)
  assert.equal(await page.locator('#folderPick').isVisible(),false)
  assert.equal(await focused(page),'shelfTitle')
  await page.keyboard.press('Escape')
  assert.equal(await shelfOpen(page),true)
  assert.equal(await page.locator('#shelfFolder').count(),0)
  assert.equal(choosers,0)
},{width:320,height:640})

type Native={calls:string[],cancel:boolean,fail:boolean,holdPick:boolean,holdFile:boolean,release:()=>void}
const native=<T>(page:Page,run:(n:Native)=>T)=>page.evaluate('('+run+')(window.native)') as Promise<T>
const called=(page:Page,text:string)=>page.waitForFunction(v=>(window as unknown as {native:Native}).native.calls.includes(v),text)

scenario('Android klasör akışı dosyayı okur, oturumu kapatır; hata, vazgeçme ve Geri güvenlidir',async page=>{
  await android(page,save('android-klasor-disi.txt','başka belge'))
  const name='android-'+SECRET+'.txt',body=Buffer.from('android klasör belgesi '+SECRET)
  await page.evaluate(({name,data,size})=>{
    const gates:(()=>void)[]=[]
    const wait=(on:boolean)=>on?new Promise<void>(ok=>gates.push(ok)):Promise.resolve()
    const log={calls:[] as string[],cancel:false,fail:false,holdPick:false,holdFile:false,release:()=>gates.splice(0).forEach(ok=>ok())}
    let session=0
    Object.assign(window,{native:log})
    Object.assign((window as any).Capacitor.Plugins.Documents,{
      pickFolder:async()=>{
        log.calls.push('pickFolder')
        await wait(log.holdPick)
        if(log.cancel)return {}
        return {session:'s'+ ++session,truncated:false,entries:[
          {id:'1',name,size},{id:'2',name:'buyuk.pdf',size:81*1024*1024},{id:'3',name:'ikinci.md',size:null},{id:'4',name:'.gizli.txt',size:1}]}
      },
      openFolderFile:async(at:{session:string,id:string})=>{
        log.calls.push('openFolderFile '+at.session+' '+at.id)
        await wait(log.holdFile)
        if(log.fail)throw Error('Klasör artık açık değil. Yeniden seç.')
        return {id:'f'+at.session,name,size}
      },
      closeFolder:async(at:{session:string})=>{log.calls.push('closeFolder '+at.session)},
      read:async(at:{id:string})=>{log.calls.push('read '+at.id);return {data}},
      close:async(at:{id:string})=>{log.calls.push('close '+at.id)}
    })
  },{name,data:body.toString('base64'),size:body.length})
  const back=()=>shell(page,s=>s.back())
  const calls=()=>native(page,n=>n.calls.splice(0))
  const leftStep=()=>page.waitForSelector('#shelfFolder',{state:'detached'})

  await folderStep(page)
  await claimed(page,true)
  await back();await leftStep()
  assert.equal(await shelfOpen(page),true)
  assert.deepEqual(await calls(),[])

  await folderStep(page)
  await chooseFolder(page,3)
  await fileRow(page,'buyuk.pdf').click()
  await page.locator('#folderError').filter({hasText:'80 MB'}).waitFor()
  assert.deepEqual(await calls(),['pickFolder'])
  await fileRow(page,name).click()
  await shows(page,'android klasör belgesi')
  await called(page,'closeFolder s1')
  assert.deepEqual(await calls(),['openFolderFile s1 1','read fs1','close fs1','closeFolder s1'])
  assert.equal(await shelfOpen(page),false)
  assert.deepEqual((await shelved(page)).map(b=>b.name),[name])
  await back()
  await claimed(page,false)

  // Vazgeçme: liste ve hata yok, kapatılacak oturum yok.
  await folderStep(page)
  await native(page,n=>{n.cancel=true})
  await page.click('#folderPick')
  await page.waitForFunction(()=>document.querySelector('#folderPick')!.getAttribute('aria-disabled')==='false')
  assert.equal(await page.locator('#folderResults li').count(),0)
  assert.equal(await page.textContent('#folderError'),'')
  assert.deepEqual(await calls(),['pickFolder'])

  // Açma hatası görünür; Geri oturumu kapatır.
  await native(page,n=>{n.cancel=false;n.fail=true})
  await chooseFolder(page,3)
  await fileRow(page,name).click()
  await page.locator('#folderError').filter({hasText:'artık açık değil'}).waitFor()
  assert.equal(await isOpen(page),false)
  await back();await leftStep()
  await called(page,'closeFolder s2')
  assert.deepEqual(await calls(),['pickFolder','openFolderFile s2 1','closeFolder s2'])

  // Dosya hazırlanırken Geri: tutamaç okunmadan kapatılır, belge açılmaz.
  await native(page,n=>{n.fail=false;n.holdFile=true})
  await folderStep(page)
  await chooseFolder(page,3)
  await fileRow(page,name).click()
  await called(page,'openFolderFile s3 1')
  await back();await leftStep()
  await native(page,n=>n.release())
  await called(page,'close fs3')
  assert.deepEqual(await calls(),['pickFolder','openFolderFile s3 1','closeFolder s3','close fs3'])
  assert.equal(await isOpen(page),false)

  // Seçici dönmeden kitaplık kapanırsa gelen oturum hemen bırakılır.
  await native(page,n=>{n.holdFile=false;n.holdPick=true})
  await folderStep(page)
  await page.click('#folderPick')
  await page.click('#shelfClose')
  await native(page,n=>n.release())
  await called(page,'closeFolder s4')
  assert.deepEqual(await calls(),['pickFolder','closeFolder s4'])
  assert.equal(await isOpen(page),false)
},{width:320,height:700})

// ---------------------------------------------------------------- Katalog, kapak, okuma süresi, sözcükler

const bookNames=(page:Page)=>page.locator('#shelfBody .shelf-go bdi').allTextContents()
const heading=(page:Page)=>page.textContent('#shelfTitle')
const local=(page:Page,key:string)=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)??'null'),key)
const bookRow=(page:Page,name:string)=>page.locator('#shelfBody .shelf-item').filter({has:page.locator('bdi',{hasText:name})})
async function toShelf(page:Page,path:string,ready:(page:Page)=>Promise<unknown>){
  await open(page,path)
  await ready(page)
  await close(page)
}
/** Belge seçenekleri → Bilgi ve kapak. */
async function info(page:Page,name:string){
  await bookRow(page,name).locator('.shelf-more').click()
  await page.click('#shelfInfo')
  await page.waitForSelector('#shelfCatalog form')
}
async function saveInfo(page:Page){
  await page.click('.catalog-save')
  await page.waitForSelector('#shelfCatalog',{state:'detached'})
  assert.equal(await page.textContent('#shelfStatus'),'Bilgiler kaydedildi.')
  assert.equal(await heading(page),'Belge seçenekleri')
}
/** Cihazda saklanan kapaklar. */
const covers=(page:Page)=>page.evaluate(async()=>{
  if(!(await indexedDB.databases()).some(d=>d.name==='kita-catalog'))return []
  const db=await new Promise<IDBDatabase>(ok=>{const request=indexedDB.open('kita-catalog');request.onsuccess=()=>ok(request.result)})
  const rows=await new Promise<{key:string,blob:Blob}[]>(ok=>{
    const request=db.transaction('covers').objectStore('covers').getAll()
    request.onsuccess=()=>ok(request.result)
  })
  db.close()
  return Promise.all(rows.map(async({key,blob})=>{
    const bitmap=await createImageBitmap(blob)
    return {key,type:blob.type,width:bitmap.width,height:bitmap.height}
  }))
})
const uncovered=(page:Page)=>page.waitForFunction(async()=>{
  const db=await new Promise<IDBDatabase>(ok=>{const request=indexedDB.open('kita-catalog');request.onsuccess=()=>ok(request.result)})
  const count=await new Promise<number>(ok=>{const request=db.transaction('covers').objectStore('covers').count();request.onsuccess=()=>ok(request.result)})
  db.close()
  return count===0
})
const coverShown=(page:Page,name:string)=>page.waitForFunction(wanted=>{
  const item=[...document.querySelectorAll('#shelfBody .shelf-item')].find(li=>li.querySelector('bdi')?.textContent===wanted)
  const img=item?.querySelector<HTMLImageElement>('.catalog-art.is-loaded img')
  return !!img&&img.naturalWidth>0&&img.getBoundingClientRect().height>0
},name)
/** Tarayıcıda üretilen düz görsel; kapak seçimi için. */
const picture=async(page:Page,width:number,height:number)=>({name:'kapak.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(([w,h])=>{
  const canvas=Object.assign(document.createElement('canvas'),{width:w,height:h}),context=canvas.getContext('2d')!
  context.fillStyle='#31523f';context.fillRect(0,0,w,h)
  context.fillStyle='#e8d9a8';context.fillRect(w/8,h/5,w*3/4,h/12)
  return canvas.toDataURL('image/png').split(',')[1]
},[width,height] as const),'base64')})

scenario('Rafta ad, yazar ve seriyle aranır; ızgara ve seri sırası hatırlanır; bilgi adımı kaydeder ve geri döner',async page=>{
  for(const name of ['Irmak 2.txt','Irmak 1.txt','Ova.txt'])
    await toShelf(page,save(name,name+' '+SECRET),p=>shows(p,name))
  await openShelf(page)
  assert.deepEqual(await bookNames(page),['Ova.txt','Irmak 1.txt','Irmak 2.txt'])

  await info(page,'Irmak 2.txt')
  assert.equal(await page.locator('.catalog-first').isVisible(),false,'sayfasız türde ilk sayfa kapağı önerildi')
  await page.fill('.catalog-author','İlkay Su')
  await page.fill('.catalog-series','Nehir')
  await page.fill('.catalog-sequence','2')
  await saveInfo(page)
  assert.equal(await focused(page),'shelfInfo')
  await page.click('#shelfBack')
  await info(page,'Irmak 1.txt')
  await page.fill('.catalog-series','Nehir')
  await page.fill('.catalog-sequence','1')
  await saveInfo(page)
  await page.click('#shelfBack')
  assert.equal(await bookRow(page,'Irmak 2.txt').locator('.catalog-meta').textContent(),'İlkay Su · Nehir 2')

  // Geçersiz bilgi yazılmaz; Escape yalnızca bilgi adımından çıkar.
  await info(page,'Ova.txt')
  await page.fill('.catalog-sequence','abc')
  await page.click('.catalog-save')
  assert.match(await page.textContent('.catalog-status')??'',/0 ile 9999/)
  await page.fill('.catalog-sequence','3')
  await page.click('.catalog-save')
  assert.match(await page.textContent('.catalog-status')??'',/seri adını/)
  await page.keyboard.press('Escape')
  assert.equal(await heading(page),'Belge seçenekleri')
  await page.click('#shelfBack')
  assert.equal(Object.keys(await local(page,'catalog-v1')).length,2)

  await page.fill('.catalog-search','ilkay')
  assert.deepEqual(await bookNames(page),['Irmak 2.txt'])
  await page.fill('.catalog-search','NEHİR')
  assert.deepEqual(await bookNames(page),['Irmak 1.txt','Irmak 2.txt'])
  await page.fill('.catalog-search','bulunmaz')
  assert.equal(await page.textContent('.catalog-none'),'Eşleşen belge yok.')
  await page.press('.catalog-search','Escape')
  assert.equal(await page.inputValue('.catalog-search'),'')
  assert.equal(await shelfOpen(page),true)
  await page.click('.catalog-order')
  await page.click('.catalog-layout')
  assert.deepEqual(await bookNames(page),['Irmak 1.txt','Irmak 2.txt','Ova.txt'])
  assert.equal(await page.getAttribute('.catalog','data-layout'),'grid')

  await page.fill('.catalog-search','ova')
  await start(page)
  await openShelf(page)
  assert.equal(await page.inputValue('.catalog-search'),'','arama saklandı')
  assert.equal(await page.getAttribute('.catalog','data-layout'),'grid')
  assert.equal(await page.getAttribute('.catalog-order','aria-pressed'),'true')
  assert.deepEqual(await bookNames(page),['Irmak 1.txt','Irmak 2.txt','Ova.txt'])

  await bookRow(page,'Ova.txt').locator('.shelf-star').click()
  await page.click('#shelfTabFavorites')
  assert.deepEqual(await bookNames(page),['Ova.txt'])
  assert.equal(await page.locator('.catalog-search').count(),1)
  await page.click('#shelfTabLists')
  await page.fill('#shelfListName','Okunacak')
  await page.click('#shelfListCreate')
  await page.click('#shelfTabRecent')
  await bookRow(page,'Irmak 1.txt').locator('.shelf-more').click()
  await page.check('.shelf-assign')
  await page.click('#shelfBack')
  await page.click('#shelfTabLists')
  await page.locator('.shelf-list').click()
  assert.equal(await page.locator('.catalog-search').count(),1)
  assert.deepEqual(await bookNames(page),['Irmak 1.txt'])
  assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('shelf-go')),true,'listede odak ilk belgede değil')
  await page.locator('.shelf-unlist').click()
  assert.deepEqual(await bookNames(page),[])
})

scenario('Kapak sentetik PDF’in ilk sayfasından ve seçilen görselden gelir; yenilemede durur, kaldırınca ve temizleyince silinir',async page=>{
  const file=save('kapakli.pdf',pdf(2))
  await toShelf(page,file,drawn)
  await openShelf(page)
  await info(page,'kapakli.pdf')
  await page.click('.catalog-first')
  await page.locator('.catalog-status').filter({hasText:'Kapak hazır'}).waitFor()
  assert.deepEqual(await covers(page),[],'kaydetmeden yazıldı')
  await saveInfo(page)
  const [first]=await covers(page)
  assert.equal(first.type,'image/jpeg')
  assert(first.width>=200&&first.width<=360&&first.height<=540,JSON.stringify(first))
  await page.click('#shelfBack')
  await coverShown(page,'kapakli.pdf')

  await start(page)
  await openShelf(page)
  await coverShown(page,'kapakli.pdf')
  await info(page,'kapakli.pdf')
  assert.equal(await page.locator('.catalog-first').isVisible(),false)
  assert.match(await page.textContent('.catalog-hint')??'',/önce belgeyi aç/)
  // Dosya seçiciden vazgeçmek `cancel` yayar; bilgi adımı kapanmamalı.
  await page.locator('.catalog-file').evaluate(input=>input.dispatchEvent(new Event('cancel',{bubbles:true})))
  assert.equal(await heading(page),'Bilgi ve kapak')
  await page.setInputFiles('.catalog-file',{name:'sahte.png',mimeType:'image/png',buffer:Buffer.from('bu bir görsel değil')})
  await page.locator('.catalog-status').filter({hasText:'JPEG'}).waitFor()
  await page.setInputFiles('.catalog-file',await picture(page,600,900))
  await page.locator('.catalog-status').filter({hasText:'Kapak hazır'}).waitFor()
  await saveInfo(page)
  assert.deepEqual((await covers(page)).map(c=>[c.width,c.height]),[[360,540]])
  // Kaydetmeden çıkılan kaldırma kapağı silmez.
  await page.click('#shelfInfo')
  await page.click('.catalog-remove')
  await page.click('#shelfBack')
  assert.equal((await covers(page)).length,1)

  await page.click('#shelfRemove')
  assert.match(await page.textContent('#shelfBody')??'',/yazar ve seri bilgisi, kapak/)
  await page.click('#shelfConfirm')
  await uncovered(page)
  assert.equal(await local(page,'catalog-v1'),null)

  await page.click('#shelfClose')
  await toShelf(page,file,drawn)
  await openShelf(page)
  await info(page,'kapakli.pdf')
  await page.fill('.catalog-author','Yazar Adı')
  await page.setInputFiles('.catalog-file',await picture(page,60,90))
  await page.locator('.catalog-status').filter({hasText:'Kapak hazır'}).waitFor()
  await saveInfo(page)
  await page.click('#shelfBack')
  await page.click('#shelfClear')
  assert.match(await page.textContent('#shelfBody')??'',/yazar ve seri bilgileri, kapaklar/)
  await page.click('#shelfConfirm')
  await uncovered(page)
  assert.equal(await local(page,'catalog-v1'),null)
})

async function extra(page:Page,entry:'shelfStatsOpen'|'shelfWordsOpen'){
  if(!await shelfOpen(page))await openShelf(page)
  await page.click('#shelfMore')
  await page.click('#'+entry)
}
const counted=async(page:Page)=>{
  // Bir dakikadan az birikmiş süre sayfa gizlenince diske yazılır.
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
  const stats=await local(page,'stats-v1')
  return Object.values((stats?.days??{}) as Record<string,Record<string,number>>)
    .flatMap(day=>Object.values(day)).reduce((a,b)=>a+b,0)/1000
}

scenario('Okuma süresi kapalı başlar; yalnız ekranda okunan gerçek sayfa sayılır, boşta durur ve onayla silinir',async page=>{
  await page.clock.install()
  await start(page)
  const file=save('sure.pdf',pdf(3))
  await open(page,file);await drawn(page)
  await page.clock.runFor(60_000)
  await close(page)
  assert.equal(await local(page,'stats-v1'),null,'açılmadan kayıt yazıldı')

  await extra(page,'shelfStatsOpen')
  assert.equal(await heading(page),'Okuma süresi')
  assert.match(await page.textContent('#statsState')??'',/kapalı/)
  await page.click('#statsToggle')
  assert.equal((await local(page,'stats-v1')).on,true)
  await page.clock.runFor(60_000)
  assert.equal(await counted(page),0,'kitaplık açıkken sayıldı')
  await page.click('#shelfClose')

  await open(page,file);await drawn(page)
  // Dokunulmadan on dakika: yalnız boşta kalma sınırı kadar sayılır.
  await page.clock.runFor(600_000)
  await close(page)
  const idle=await counted(page)
  assert(idle>=170&&idle<=185,'boşta: '+idle)

  await open(page,file);await drawn(page)
  await page.clock.runFor(60_000)
  await options(page)
  await page.clock.runFor(60_000) // Açık panel sayılmaz.
  await page.click('#docPrefs')
  await marksPanel(page)
  await page.click('#docMarks .mark-new')
  await page.click('#docEditSave')
  await jump(page,2);await drawn(page)
  await marksPanel(page)
  await page.click('#docMarks .mark-go')
  await page.waitForFunction(()=>document.querySelector('#docPreview')!.textContent!.includes('kaldığın yer: sayfa 2'))
  await page.clock.runFor(60_000) // Göz atma sayılmaz.
  await page.click('#docHome');await at(page,2);await drawn(page)
  await page.clock.runFor(30_000)
  await close(page)
  await page.clock.runFor(60_000)
  const read=await counted(page)-idle
  assert(read>=85&&read<=110,'okuma: '+read)

  await extra(page,'shelfStatsOpen')
  assert.match(await page.textContent('#statsBooks')??'',/sure\.pdf/)
  assert.match(await page.textContent('#statsToday')??'',/4 dk/)
  await page.click('#statsClear')
  await page.click('#statsCancel')
  assert((await counted(page))>0)
  await page.click('#statsClear')
  await page.click('#statsConfirm')
  assert.equal(await counted(page),0)
  assert.equal((await local(page,'stats-v1')).on,true)
  await page.click('#shelfBack')
  assert.equal(await heading(page),'Diğer')
  await page.click('#shelfBack')
  assert.equal(await heading(page),'Kitaplık')
  assert.equal(await focused(page),'shelfMore')
})

scenario('Seçilen sözcük deftere girer, çalışılır ve düzenlenir; kaynağa göz atmak konumu, müziği ve yedeği değiştirmez',async page=>{
  const file=save('sozluk.epub',story())
  await open(page,file)
  await shows(page,'Ortak cümle')
  await pick(page,'Irmak')
  await page.click('#quoteWord')
  await page.waitForSelector('#docQuotes',{state:'hidden'})
  assert.match(await page.textContent('#docNotice')??'',/deftere eklendi/)
  await pick(page,'Irmak')
  await page.click('#quoteWord')
  await page.locator('#docNotice').filter({hasText:'zaten defterde'}).waitFor()
  const stored=await local(page,'words-v1')
  assert.deepEqual(stored.map((w:{word:string,source:{page:number}})=>[w.word,w.source.page]),[['Irmak',0]])
  for(const other of ['Ilgaz','sozluk.epub',SECRET])assert.equal(JSON.stringify(stored).includes(other),false,'sözcükle saklandı: '+other)
  await jump(page,3)
  await shows(page,'Üçüncü satırı')
  await close(page)
  commands=[]

  await extra(page,'shelfWordsOpen')
  assert.equal(await heading(page),'Sözcükler')
  assert.equal(await page.locator('#wordList>li').count(),1)
  assert.equal((await page.textContent('#shelfWords'))!.includes('Üçüncü'),false)
  await page.click('.kword-edit')
  await page.press('.kword-meaning-input','Escape')
  assert.equal(await heading(page),'Sözcükler','Escape adımı kapattı')
  await page.click('.kword-edit')
  await page.fill('.kword-meaning-input','akarsu')
  await page.click('.kword-save')
  await page.click('#wordAdd')
  await page.fill('#wordNew','vadi')
  await page.fill('#wordNewMeaning','iki yamaç arası')
  await page.click('#wordNewSave')
  await page.click('.kword-learned[aria-label="Öğrendim: Irmak"]')
  const listed=()=>page.locator('#wordList h3').allTextContents()
  await page.click('#wordFilterReview')
  assert.deepEqual(await listed(),['vadi'])
  await page.click('#wordFilterLearned')
  assert.deepEqual(await listed(),['Irmak'])
  await page.click('#wordFilterAll')
  await page.fill('#wordQuery','yamaç')
  assert.deepEqual(await listed(),['vadi'])
  await page.click('.kword-delete')
  await page.click('.kword-keep')
  assert.equal((await local(page,'words-v1')).length,2)
  await page.click('.kword-delete')
  await page.click('.kword-delete-confirm')
  await page.fill('#wordQuery','')
  assert.deepEqual(await listed(),['Irmak'])

  await page.click('.kword-source')
  await at(page,1)
  await page.waitForFunction(()=>document.querySelector('#docPreview')!.textContent!.includes('kaldığın yer: sayfa 3'))
  assert.equal(await shelfOpen(page),false)
  assert.equal((await record(page)).index,2)
  assert.deepEqual(commands,[],'göz atma müziği etkiledi')
  await page.click('#docHome')
  await at(page,3)
  await close(page)

  // Yeni oturumda belge bellekte değildir; yeniden seçim adımı sözcüklere geri döner.
  await start(page)
  await extra(page,'shelfWordsOpen')
  assert.equal(await page.textContent('.kword-meaning'),'akarsu')
  await page.click('.kword-source')
  await page.waitForSelector('#shelfReselect')
  assert.equal(await heading(page),'Belgeyi seç')
  await page.click('#shelfBack')
  assert.equal(await heading(page),'Sözcükler')
  await page.click('.kword-source')
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#shelfReselect')])
  await chooser.setFiles(file)
  await at(page,1)
  await page.waitForFunction(()=>document.querySelector('#docPreview')!.textContent!.includes('kaldığın yer: sayfa 3'))
  assert.equal((await record(page)).index,2)
  await close(page)

  // Yedek; sözcük, okuma süresi ve katalog bilgisini taşımaz.
  await extra(page,'shelfStatsOpen')
  await page.click('#statsToggle')
  await page.click('#shelfBack');await page.click('#shelfBack')
  await info(page,'sozluk.epub')
  await page.fill('.catalog-author','Yedeğe Girmeyen Yazar')
  await saveInfo(page)
  await page.click('#shelfBack')
  await page.click('#shelfBackupOpen')
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('.kbk-export')])
  const path=join(temporary,'sozluk-yedek.json')
  await download.saveAs(path)
  const backup=readFileSync(path,'utf8')
  for(const local of ['akarsu','Irmak','Yedeğe Girmeyen','stats','catalog','words'])assert.equal(backup.includes(local),false,'yedeğe girdi: '+local)
})

scenario('Android geri Diğer, Sözcükler ve Okuma süresi adımlarını sırayla kapatır',async page=>{
  await android(page,save('android-adim.txt','android adım belgesi'))
  const back=()=>shell(page,s=>s.back())
  await openShelf(page)
  await claimed(page,true)
  for(const entry of ['shelfStatsOpen','shelfWordsOpen'] as const){
    await extra(page,entry)
    await back()
    assert.equal(await heading(page),'Diğer')
    await back()
    assert.equal(await heading(page),'Kitaplık')
    assert.equal(await page.locator('#shelfStats,#shelfWords').count(),0)
  }
  await back()
  await claimed(page,false)
},{width:320,height:700})

/** Kitaplık yatay taşmaz; görünen düğme ve alanlar parmakla dokunulacak boyda ve ekranın içindedir. */
async function fitsShelf(page:Page,name:string){
  const bad=await page.evaluate(()=>{
    const out:string[]=[]
    for(const id of ['docShelf','shelfBody']){
      const holder=document.getElementById(id)!
      if(holder.scrollWidth>holder.clientWidth+1)out.push('yatay taşma '+id)
    }
    for(const node of document.querySelectorAll<HTMLElement>('#docShelf :is(button,input:not([type=checkbox]),textarea)')){
      if(!node.offsetParent)continue
      const r=node.getBoundingClientRect()
      if(r.width<44||r.height<44||r.left<0||r.right>innerWidth+1)out.push((node.id||node.className)+' '+Math.round(r.width)+'x'+Math.round(r.height))
    }
    return out
  })
  assert.deepEqual(bad,[],name)
  // Görüntüler yalnız istenince, yok sayılan klasöre yazılır: KITA_SHOTS=1 npm run test:reader
  if(process.env.KITA_SHOTS)await page.screenshot({path:'.private/ui-1.7/'+page.viewportSize()!.width+'-'+name+'.png'})
}

for(const viewport of [{width:320,height:640},{width:900,height:760}])
scenario(viewport.width+' pikselde arama, ızgara, bilgi, okuma süresi ve sözcükler sığar',async page=>{
  const names=['Irmak Günlükleri Birinci Cilt.pdf','Irmak Günlükleri İkinci Cilt.pdf','uzunbirbelgeadi'.repeat(6)+'.txt']
  await toShelf(page,save(names[0],pdf(2,()=>'Irmak Gunlukleri I')),drawn)
  await toShelf(page,save(names[1],pdf(2,()=>'Irmak Gunlukleri II')),drawn)
  await toShelf(page,save(names[2],'kısa metin'),p=>shows(p,'kısa metin'))
  await openShelf(page)
  await info(page,names[0])
  await page.fill('.catalog-author','Deniz Örnek')
  await page.fill('.catalog-series','Irmak Günlükleri')
  await page.fill('.catalog-sequence','1')
  await page.setInputFiles('.catalog-file',await picture(page,600,900))
  await page.locator('.catalog-status').filter({hasText:'Kapak hazır'}).waitFor()
  await fitsShelf(page,'bilgi-ve-kapak')
  await saveInfo(page)
  await page.click('#shelfBack')
  await coverShown(page,names[0])
  await fitsShelf(page,'liste')
  await page.click('.catalog-layout')
  await coverShown(page,names[0])
  await fitsShelf(page,'izgara')
  await page.click('#shelfMore')
  await fitsShelf(page,'diger')
  await page.click('#shelfStatsOpen')
  await page.click('#statsToggle')
  await page.evaluate(()=>{
    const stats=JSON.parse(localStorage.getItem('stats-v1')!),books=JSON.parse(localStorage.getItem('shelf-v1')!).books
    const today=new Date()
    for(let back=0;back<6;back++){
      const d=new Date(today.getFullYear(),today.getMonth(),today.getDate()-back)
      const day=[d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
      stats.days[day]={[books[back%books.length].key]:(back*7+12)*60_000}
    }
    localStorage.setItem('stats-v1',JSON.stringify(stats))
    localStorage.setItem('words-v1',JSON.stringify(['menderes','uzunbirsozcuk'.repeat(5)].map((word,i)=>({
      id:'00000000-0000-4000-8000-00000000000'+i,word,created:i,meaning:i?undefined:'Akarsuyun kıvrılarak çizdiği yol.',
      source:{key:books[i].key,page:0}}))))
  })
  await page.click('#shelfBack')
  await page.click('#shelfStatsOpen')
  await fitsShelf(page,'okuma-suresi')
  await page.click('#shelfBack')
  await page.click('#shelfWordsOpen')
  await fitsShelf(page,'sozcukler')
  await page.click('.kword-edit')
  await fitsShelf(page,'sozcuk-duzenle')
},viewport)

// ---------------------------------------------------------------- FB2, RTF ve sayfa küçük resimleri

const shot=async(page:Page,name:string)=>{
  if(process.env.KITA_SHOTS)await page.screenshot({path:'.private/ui-1.8/'+page.viewportSize()!.width+'-'+name+'.png'})
}
const viewports=[{width:320,height:640},{width:900,height:760}]
const filler=(name:string)=>Array.from({length:60},(_,i)=>`<p>${name} satırı ${i}, uzunca bir cümle.</p>`).join('')
const fb2=`<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description/><body>
<section><title><p>Kaynak Suyu</p></title><p>ortakiz ${SECRET}</p>${filler('Kaynak')}<p>dipteki</p></section>
<section><title><p>Uzak Kıyı</p></title><p>ortakiz sonraki</p>${filler('Kıyı')}</section></body></FictionBook>`

for(const viewport of viewports)
scenario(viewport.width+' pikselde FB2 başlığı ve metni akar; arama okunan yerde biter, küçük resim düğmesi çıkmaz',async page=>{
  await open(page,save('kitap.fb2',fb2))
  await shows(page,'Kaynak satırı 0,')
  assert.equal(await page.locator('#docPage h2').innerText(),'Kaynak Suyu')
  assert.equal(await page.textContent('#docKind'),'FB2')
  assert.match((await page.textContent('#docCount'))!,/\/ 2/)
  await fileMenu(page)
  assert(await page.locator('#docContentsOpen').isVisible())
  assert.equal(await page.locator('#docThumbsOpen').isVisible(),false)
  await page.click('#docMenuButton')
  await search(page,'ORTAKİZ')
  assert.deepEqual(await results(page),['Sayfa 1'])
  await search(page,'dipteki')
  assert.deepEqual(await results(page),[],'ekranda görülmemiş satır arandı')
  await search(page,'ortakiz','all')
  assert.deepEqual(await results(page),['Sayfa 1','Sayfa 2'])
  await shot(page,'fb2-arama')
},viewport)

/** Windows-1254 baytları `\'hh`, tabloda olmayan karakterler `\uN?` olarak yazılır. */
const rtfText=(text:string)=>{
  const turkish:Record<string,string>={'ç':'e7','ğ':'f0','ı':'fd','ö':'f6','ş':'fe','ü':'fc','Ç':'c7','Ğ':'d0','İ':'dd','Ö':'d6','Ş':'de','Ü':'dc'}
  return Array.from(text,c=>c.charCodeAt(0)<128?c:turkish[c]?"\\'"+turkish[c]:'\\u'+c.charCodeAt(0)+'?').join('')
}
const rtf='{\\rtf1\\ansi\\ansicpg1254\\deff0{\\fonttbl{\\f0\\fcharset162 Times New Roman;}}\\f0 '+
  rtfText('Irmak kıyısında Ilgaz bekledi.')+'\\par '+rtfText('Şoför İğne ağacını gördü — ')+SECRET+'\\par}'

for(const viewport of viewports)
scenario(viewport.width+' pikselde RTF Türkçe okunur; seçimden vurgu ve sayfa notu yeniden açılışta durur',async page=>{
  const file=save('metin.rtf',rtf)
  await open(page,file)
  await shows(page,'Irmak kıyısında Ilgaz bekledi.')
  await shows(page,'Şoför İğne ağacını gördü —')
  assert.equal(await page.textContent('#docKind'),'RTF')
  await highlight(page,'İğne ağacını','quoteMark-green')
  await note(page,'Türkçe ağaç notu')
  assert.deepEqual(await words(page),['İğne ağacını:green'])
  await shot(page,'rtf-not')
  await close(page)
  await open(page,file)
  await shows(page,'İğne ağacını')
  await repainted(page)
  assert.deepEqual(await painted(page),{green:['İğne ağacını']})
  await marksPanel(page)
  assert.match((await page.textContent('#docMarks'))!,/Türkçe ağaç notu/)
},viewport)

/** pdf.js işçisinden çizim komutu istenen sayfalar. */
const spyDraws=(page:Page)=>page.addInitScript(()=>{
  const send=Worker.prototype.postMessage
  ;(window as any).drawnPages=[]
  Worker.prototype.postMessage=function(this:Worker,message:any,...rest:any[]){
    if(message?.action==='GetOperatorList')(window as any).drawnPages.push(message.data.pageIndex)
    return (send as any).call(this,message,...rest)
  } as typeof send
})
const drawnPages=(page:Page)=>page.evaluate(()=>(window as any).drawnPages as number[])
async function thumbnails(page:Page,count:number){
  await fileMenu(page)
  await page.click('#docThumbsOpen')
  await page.waitForFunction(n=>document.querySelectorAll('#thumbList canvas').length===n,count)
}
const thumb=(page:Page,n:number)=>page.click('#thumbList [data-page="'+(n-1)+'"]')
const thumbNames=(page:Page)=>page.locator('#thumbList button').evaluateAll(list=>list.map(b=>b.getAttribute('aria-label')))
const sheet=(from:number,to:number,here=0)=>Array.from({length:to-from+1},(_,i)=>'Sayfa '+(from+i)+(from+i===here?', kaldığın yer':''))
const mainPage=(page:Page)=>page.inputValue('#page')

for(const viewport of viewports)
scenario(viewport.width+' pikselde küçük resimler okunan sayfada biter; önizleme konumu ve müziği taşımaz',async page=>{
  await spyDraws(page)
  await start(page)
  const file=save('kucuk.pdf',pdf(20))
  await open(page,file)
  await drawn(page)
  await jump(page,8)
  await drawn(page)
  await fileMenu(page)
  await page.check('#docLink')
  await page.waitForFunction(()=>document.querySelector<HTMLInputElement>('#page')!.value==='8')
  assert.equal((await record(page)).index,7)
  await page.evaluate(()=>{(window as any).drawnPages=[]})
  commands=[]

  await thumbnails(page,2)
  assert.deepEqual(await thumbNames(page),sheet(7,8,8))
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-current')),'page')
  await page.click('#thumbPrev')
  await page.waitForFunction(()=>document.querySelectorAll('#thumbList canvas').length===6)
  assert.deepEqual(await thumbNames(page),sheet(1,6))
  assert((await drawnPages(page)).every(i=>i<8),'okunmamış sayfa çizildi: '+await drawnPages(page))
  const sizes=await page.locator('#thumbList canvas').evaluateAll(list=>list.map(c=>[(c as HTMLCanvasElement).width,(c as HTMLCanvasElement).height]))
  assert(sizes.every(([w,h])=>w>0&&w<=240&&h>0&&h<=320),JSON.stringify(sizes))
  const outside=await page.locator('#docThumbs button:visible').evaluateAll(list=>list.flatMap(b=>{
    const r=b.getBoundingClientRect()
    return r.width<44||r.height<44||r.left<0||r.right>innerWidth+1?[b.textContent+' '+Math.round(r.width)+'x'+Math.round(r.height)]:[]
  }))
  assert.deepEqual(outside,[])
  await shot(page,'kucuk-resimler')

  // Okunmamış sayfa yalnızca açık tercihle; tercih her açılışta sıfırlanır.
  await page.click('#thumbNext')
  await page.click('#thumbAll')
  await page.click('#thumbNext')
  await page.waitForSelector('#thumbList [data-page="12"] canvas')
  await thumb(page,14)
  await at(page,14)
  await drawn(page)
  assert.equal(await page.locator('#docThumbs').isVisible(),false)
  assert.equal(await page.locator('#docThumbs canvas').count(),0)
  assert.match(await preview(page),/kaldığın yer: sayfa 8/)
  assert.equal((await record(page)).index,7)
  await shot(page,'onizleme')

  await thumbnails(page,2)
  assert.equal(await page.getAttribute('#thumbRead','aria-pressed'),'true')
  assert.deepEqual(await thumbNames(page),sheet(7,8,8))
  await thumb(page,7)
  await at(page,7)
  await drawn(page)
  assert.match(await preview(page),/kaldığın yer: sayfa 8/)
  assert.equal((await record(page)).index,7)
  await page.click('#docHome')
  await at(page,8)
  await drawn(page)
  assert.equal(await preview(page),'')

  // Önizlemedeyken kaldığın yerin küçük resmi de eski yere döndürür.
  await thumbnails(page,2)
  await thumb(page,7)
  await at(page,7)
  await drawn(page)
  await thumbnails(page,2)
  await thumb(page,8)
  await at(page,8)
  await drawn(page)
  assert.equal(await preview(page),'')
  assert.equal((await record(page)).index,7)
  assert.equal(await mainPage(page),'8','önizleme kitap sayfasını taşıdı')
  assert.deepEqual(commands,[],'önizleme müziği değiştirdi')

  // Klavye: paneldeki oklar arkadaki sayfayı çevirmez, Escape menü düğmesine döndürür.
  await fileMenu(page)
  await page.focus('#docThumbsOpen')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-page')==='7')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('data-page')),'6')
  await page.focus('#thumbClose')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.inputValue('#docNumber'),'8')
  // Sekmeyle panelden çıkılsa da panel açıkken oklar arkadaki sayfayı çevirmez.
  await page.keyboard.press('Shift+Tab')
  assert.equal(await page.evaluate(()=>document.getElementById('docThumbs')!.contains(document.activeElement)),false,'odak panelden çıkmadı')
  for(const key of ['ArrowLeft','ArrowRight'])await page.keyboard.press(key)
  await page.focus('#docMenuButton')
  for(const key of ['ArrowLeft','ArrowRight','ArrowLeft'])await page.keyboard.press(key)
  assert.equal(await page.inputValue('#docNumber'),'8','açık panelin arkasında sayfa değişti')
  assert.equal(await page.locator('#docThumbs').isVisible(),true)
  assert.equal((await record(page)).index,7)
  await page.keyboard.press('Escape')
  await page.waitForSelector('#docThumbs',{state:'hidden'})
  assert.equal(await isOpen(page),true)
  assert.equal(await focused(page),'docMenuButton')

  // Panel açıkken «Buradan devam et» sınırı daraltır: eski görünümler kalmaz, yenisi yeni yerde biter.
  await thumbnails(page,2)
  await page.click('#thumbPrev')
  await thumb(page,3)
  await at(page,3)
  await drawn(page)
  await thumbnails(page,2)
  await page.click('#docHere')
  assert.equal(await page.locator('#docThumbs').isVisible(),false,'eski küçük resimler açık kaldı')
  assert.equal(await page.locator('#docThumbs *').count(),0)
  assert.equal(await preview(page),'')
  assert.equal((await record(page)).index,2)
  await thumbnails(page,3)
  assert.deepEqual(await thumbNames(page),sheet(1,3,3))
  assert.equal(await page.locator('#thumbNext').isVisible(),false)
  await page.keyboard.press('Escape')

  // Belge değişince panel kapanır ve boşalır.
  await thumbnails(page,3)
  await open(page,save('tek.pdf',pdf(1)))
  await at(page,1)
  await drawn(page)
  assert.equal(await page.locator('#docThumbs').isVisible(),false)
  assert.equal(await page.locator('#docThumbs *').count(),0)
  await fileMenu(page)
  assert.equal(await page.locator('#docThumbsOpen').isVisible(),false)
},viewport)

scenario('Android Geri, odak panel dışındayken de yalnızca küçük resimleri kapatır',async page=>{
  await android(page,save('geri-kucuk.pdf',pdf(3)))
  await shell(page,s=>s.view())
  await drawn(page)
  await claimed(page,true)
  await thumbnails(page,1)
  await page.focus('#docMenuButton')
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.inputValue('#docNumber'),'1')
  await shell(page,s=>s.back())
  await page.waitForSelector('#docThumbs',{state:'hidden'})
  assert.equal(await isOpen(page),true)
})

// ---------------------------------------------------------------- Sesli okuma, dipnot, yazı ve paragraf

const shot19=async(page:Page,name:string)=>{
  if(process.env.KITA_SHOTS)await page.screenshot({path:'.private/ui-1.9/'+page.viewportSize()!.width+'-'+name+'.png'})
}
/** Cihaz sesi taklidi: bir ağ sesi, iki yerel ses. Parça `finishSpeech` çağrılana kadar sürer. */
const fakeSpeech=async(page:Page)=>{
  await page.addInitScript(()=>{
    const log={spoken:[] as {text:string,voice:string}[],cancels:0,current:undefined as any}
    const voice=(name:string,lang:string,localService:boolean)=>({voiceURI:name,name,lang,localService,default:false})
    const voices=[voice('Bulut','tr-TR',false),voice('Yerel Türkçe','tr-TR',true),voice('Local English','en-US',true)]
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{
      constructor(text:string){Object.assign(this,{text})}
    }})
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{paused:false,getVoices:()=>voices,
      speak(u:any){log.spoken.push({text:u.text,voice:u.voice.name});log.current=u},
      cancel(){log.cancels++;log.current=undefined},resume(){},pause(){},addEventListener(){},removeEventListener(){}}})
    Object.assign(window,{speech:log,finishSpeech(){const u=log.current;log.current=undefined;u?.onend?.()}})
  })
  await start(page)
}
type Speech={spoken:{text:string,voice:string}[],cancels:number,current?:unknown}
const speech=(page:Page)=>page.evaluate(()=>{
  const {spoken,cancels,current}=(window as unknown as {speech:Speech}).speech
  return {spoken:spoken.map(s=>s.text).join(' '),voice:spoken.at(-1)?.voice,cancels,playing:!!current}
})
async function narration(page:Page){
  await fileMenu(page)
  await page.click('#docNarrate')
  await page.waitForSelector('#docNarration:not([hidden])')
}
/** Başlatır ve parçaları sonuna kadar yürütür; cihaza verilen bütün metni döndürür. */
async function heard(page:Page){
  await page.evaluate(()=>{(window as unknown as {speech:Speech}).speech.spoken.length=0})
  await page.click('#narrToggle')
  await page.evaluate(async()=>{
    const host=window as any
    for(let i=0;i<500&&host.speech.current;i++){
      host.finishSpeech()
      await new Promise(resolve=>setTimeout(resolve))
    }
  })
  return (await speech(page)).spoken
}
/** Okuma alanında tamamı görünen numaralı satırların ilki ve sonu. */
const screenful=(page:Page)=>page.locator('#docPage').evaluate(root=>{
  const view=document.getElementById('docScroll')!.getBoundingClientRect(),node=(root.querySelector('code')??root.querySelector('pre'))!.firstChild!
  const text=node.textContent!,range=document.createRange(),seen:number[]=[]
  for(const match of text.matchAll(/satır (\d+)\./g)){
    const end=text.indexOf('\n',match.index)
    range.setStart(node,match.index);range.setEnd(node,end<0?text.length:end)
    const rects=Array.from(range.getClientRects())
    if(rects.length&&rects.every(r=>r.top>=view.top&&r.bottom<=view.bottom))seen.push(Number(match[1]))
  }
  return {first:seen[0],last:seen.at(-1)!}
})
const numbers=(text:string)=>Array.from(text.matchAll(/satır (\d+)\./g),m=>Number(m[1]))
const span_=(from:number,to:number)=>Array.from({length:to-from+1},(_,i)=>from+i)
const disabled=(page:Page,id:string)=>page.locator('#'+id).isDisabled()

for(const viewport of viewports)
scenario(viewport.width+' pikselde sesli okuma yalnız ekranda tamamı görünen satırları yerel sese verir',async page=>{
  await fakeSpeech(page)
  await open(page,save('ses.txt',numbered(i=>i%4?'':SECRET)))
  await shows(page,'satır 299.')
  await scrollTo(page,1500)
  const view=await screenful(page),before=await scrolled(page)
  assert(view.first>10&&view.last>view.first+3,'ölçülemedi: '+JSON.stringify(view))
  await narration(page)
  const voices=await page.locator('#narrVoice option').allTextContents()
  assert.equal(voices.length,2,'ağ sesi listelendi: '+voices)
  assert.doesNotMatch(voices.join(),/Bulut/)
  assert.equal((await speech(page)).spoken,'','kendiliğinden okumaya başladı')
  const got=numbers(await heard(page))
  assert.deepEqual(got,span_(view.first,view.last))
  assert.equal((await speech(page)).voice,'Yerel Türkçe')
  assert.equal(await scrolled(page),before,'sesli okuma metni kaydırdı')
  for(const id of ['narrVoice','narrRate','narrToggle','narrStop','narrClose','docMark','docMusic'])
    assert(await page.locator('#'+id).evaluate(n=>{
      n.scrollIntoView({block:'nearest'})
      const r=n.getBoundingClientRect()
      return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1
    }),id+' sığmadı')
  await shot19(page,'sesli-okuma')
},viewport)

scenario('Sesli oku yalnız okunabilir metinde ve gerçek konumda sunulur',async page=>{
  await fakeSpeech(page)
  const hidden=async(label:string)=>{
    await fileMenu(page)
    assert.equal(await page.locator('#docNarrate').isVisible(),false,label)
    await page.keyboard.press('Escape')
  }
  await open(page,save('resim.png',PIXEL))
  await page.waitForFunction(()=>document.querySelector<HTMLImageElement>('#docPage img')?.naturalWidth===1)
  await hidden('görselde')
  await open(page,save('iki.pdf',pdf(2)))
  await drawn(page)
  await hidden('PDF sayfa görünümünde')
  await fileMenu(page)
  await page.check('#pdfText')
  await shows(page,'yaprak1')
  await narration(page)
  const text=await heard(page)
  assert.match(text,/yaprak1/)
  assert.doesNotMatch(text,/yaprak2/)
  // Metinsiz PDF sayfasındaki uyarı belge metni değildir.
  await open(page,save('bos.pdf',pdf(1,()=>'')))
  await drawn(page)
  await fileMenu(page)
  await page.check('#pdfText')
  await shows(page,'seçilebilir metin yok')
  await fileMenu(page)
  assert(await disabled(page,'docNarrate'),'uyarı metni okunabilir sayıldı')
  // Gösterilemeyen görselin yerine konan not okunmaz.
  const parts=epubParts([xhtml('<p>İlk paragraf.</p><p><img src="bozuk.png" alt="uzak"/></p><p>Son paragraf.</p>'),...chapters('Orman')])
  await open(page,save('ses.epub',pack({...parts,'OPS/bozuk.png':'görsel değil'})))
  await shows(page,'Görsel gösterilemedi')
  await narration(page)
  const story=await heard(page)
  assert.match(story,/İlk paragraf\..*Son paragraf\./)
  assert.doesNotMatch(story,/Görsel/)
  // Göz atarken ileri sayfa seslendirilmez.
  await page.keyboard.press('Escape')
  await search(page,'Orman','all')
  await result(page,2);await at(page,2)
  await fileMenu(page)
  assert(await disabled(page,'docNarrate'),'önizlemede sesli okuma açık')
  await page.click('#docHome');await at(page,1)
  await fileMenu(page)
  assert.equal(await disabled(page,'docNarrate'),false)
})

scenario('Sesli okuma dipnot işaretini ve açıklamasını söylemez, komşu sözcükleri birleştirmez',async page=>{
  await fakeSpeech(page)
  const spoken=async(name:string,data:string|Uint8Array,ready:string,expected:string)=>{
    await open(page,save(name,data))
    await shows(page,ready)
    await narration(page)
    assert.equal((await heard(page)).replace(/\s+/g,' '),expected,name)
    await page.keyboard.press('Escape')
  }
  await spoken('isaret.fb2',`<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description/><body>
    <section><p>Kaynak sözü<a l:href="#n1" type="note">[1]</a>burada.</p></section></body>
    <body name="notes"><section id="n1"><p>Gizli açıklama.</p></section></body></FictionBook>`,'burada','Kaynak sözü burada.')
  const chapter=xhtml('<p>Irmak<a xmlns:epub="http://www.idpf.org/2007/ops" epub:type="noteref" href="#n">7</a>kıyısı.</p>'+
    '<aside xmlns:epub="http://www.idpf.org/2007/ops" epub:type="footnote" id="n"><p>Gizli açıklama.</p></aside><p>Son.</p>')
  // EPUB açıklaması sayfada görünür; yalnız seslendirilmez.
  await spoken('isaret.epub',pack(epubParts([chapter])),'Gizli açıklama','Irmak kıyısı. Son.')
  await spoken('isaret.odt',pack({
    mimetype:'application/vnd.oasis.opendocument.text',
    'content.xml':'<o:document-content xmlns:o="urn:o" xmlns:t="urn:t"><o:body><o:text><t:p>Dağ<t:note><t:note-citation>1</t:note-citation><t:note-body><t:p>Gizli açıklama.</t:p></t:note-body></t:note>yolu.</t:p></o:text></o:body></o:document-content>'
  }),'Gizli açıklama','Dağ yolu.')
  const run=(text:string)=>`<w:r><w:t>${text}</w:t></w:r>`
  await spoken('isaret.docx',pack({
    'word/document.xml':`<w:document ${W}><w:body><w:p>${run('önce')}<w:r><w:footnoteReference w:id="5"/></w:r>${run('sonra.')}</w:p></w:body></w:document>`,
    'word/footnotes.xml':`<w:footnotes ${W}><w:footnote w:id="5"><w:p>${run('Gizli açıklama.')}</w:p></w:footnote></w:footnotes>`
  }),'sonra','önce sonra.')
})

scenario('Uyarı cümlesi belgenin kendi metniyse okunur; boş arşiv sayfasının uyarısı okunmaz',async page=>{
  await fakeSpeech(page)
  const sentence='Bu sayfada gösterilebilir içerik yok.'
  await open(page,save('cumle.txt',sentence))
  await shows(page,sentence)
  await narration(page)
  assert.equal(await heard(page),sentence)
  await page.keyboard.press('Escape')
  await open(page,save('bos.epub',pack(epubParts([xhtml('')]))))
  await shows(page,sentence)
  await fileMenu(page)
  assert(await disabled(page,'docNarrate'),'boş sayfa uyarısı okunabilir sayıldı')
})

scenario('Klavyeyle açılan sesli okumada odak Başlat düğmesine gider',async page=>{
  await fakeSpeech(page)
  await open(page,save('klavye.txt','klavyeyle okunacak metin'))
  await shows(page,'klavyeyle')
  await page.focus('#docMenuButton')
  await page.keyboard.press('Enter')
  for(let i=0;i<10&&await focused(page)!=='docNarrate';i++)await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>document.activeElement?.id==='narrToggle')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>!!(window as any).speech.current)
  assert.equal((await speech(page)).spoken,'klavyeyle okunacak metin')
  await page.keyboard.press('Escape')
  await page.waitForSelector('#docNarration',{state:'hidden'})
  assert.equal(await focused(page),'docMenuButton')
})

scenario('Uzun metnin sonunda sesli okuma ekranı üstteki sözcükleri tek tek ölçmeden alır',async page=>{
  await fakeSpeech(page)
  await open(page,save('son.txt',numbered(()=>'',5000)))
  await shows(page,'satır 4999.')
  await scrollTo(page,1e7)
  const view=await screenful(page)
  assert(view.first>4900&&view.last===4999,JSON.stringify(view))
  await page.evaluate(()=>{
    const host=window as any
    host.measured=0
    for(const name of ['getClientRects','getBoundingClientRect'] as const){
      const native=Range.prototype[name] as (this:Range)=>any
      ;(Range.prototype as any)[name]=function(this:Range){host.measured++;return native.call(this)}
    }
  })
  await fileMenu(page)
  const measured=await page.evaluate(()=>(window as any).measured as number)
  assert(measured<500,'menü açılışında '+measured+' ölçüm')
  await page.click('#docNarrate')
  const text=await heard(page)
  assert.deepEqual(numbers(text),span_(view.first,view.last))
  // Ekranın ilk sözcüğü bütündür.
  assert.match(text,new RegExp('^satır '+view.first+'\\.'))
})

scenario('Arama kaydırması sesli okunmaz; kalınan yere dönülür',async page=>{
  await fakeSpeech(page)
  await open(page,save('arama.txt',marked({2:'erkenkelime'})))
  await shows(page,'satır 299.')
  await scrollTo(page,2400)
  const view=await screenful(page),before=await scrolled(page)
  await page.click('#docFind')
  await page.fill('#docQuery','erkenkelime')
  assert(await scrolled(page)<before-500,'arama eşleşmeye kaydırmadı')
  await narration(page)
  assert.equal(await scrolled(page),before)
  const got=numbers(await heard(page))
  assert(got.length&&got[0]===view.first&&got.at(-1)!<=view.last,JSON.stringify([view,got]))
})

scenario('Arama ileri kaydırdıysa sesli okuma kalınan ekranın tamamını verir',async page=>{
  await fakeSpeech(page)
  // İçindekiler düğmesiyle belge menüsü arama panelinden uzundur.
  await open(page,save('ileri.md','# Başlık\n\n```\n'+marked({60:'ilerikelime'})+'\n```\n'))
  await shows(page,'satır 299.')
  await scrollTo(page,2400)
  await page.click('#docFind')
  await scrollTo(page,0)
  const view=await screenful(page)
  await page.fill('#docQuery','ilerikelime')
  assert(await scrolled(page)>500,'arama eşleşmeye kaydırmadı')
  await narration(page)
  assert.equal(await scrolled(page),0)
  assert.deepEqual(numbers(await heard(page)),span_(view.first,view.last))
})

scenario('Geniş tabloda ekran dışındaki sütunlar sesli okunmaz',async page=>{
  await fakeSpeech(page)
  const row=(name:string)=>Array.from({length:12},(_,i)=>name+i+' uzunca hücre metni').join(',')
  await open(page,save('genis.csv',row('sutun')+'\n'+row('deger')+'\n'))
  await shows(page,'sutun11')
  await narration(page)
  const text=await heard(page)
  assert.match(text,/sutun0/)
  assert.doesNotMatch(text,/sutun11|deger11/)
},{width:320,height:640})

scenario('Sesli okuma durdurulunca, panel, sayfa veya belge değişince susar',async page=>{
  await fakeSpeech(page)
  const file=save('dur.epub',pack(epubParts([long('Bir'),long('İki')])))
  await open(page,file)
  await shows(page,'Bir satırı')
  const playing=async()=>{
    await narration(page)
    await page.click('#narrToggle')
    await page.waitForFunction(()=>!!(window as any).speech.current)
  }
  const silent=async(label:string,hiddenPanel=true)=>{
    await page.waitForFunction(()=>!(window as any).speech.current)
    if(hiddenPanel)assert.equal(await page.locator('#docNarration').isVisible(),false,label)
  }
  await playing()
  await page.click('#narrStop')
  await silent('Durdur',false)
  await page.click('#narrClose')
  await silent('Kapat')
  await playing()
  await page.focus('#narrToggle')
  await page.keyboard.press('Escape')
  await silent('Escape')
  assert.equal(await focused(page),'docMenuButton')
  assert.equal(await isOpen(page),true)
  await playing()
  assert.equal(await page.locator('#docNext').isVisible(),true,'alt gezinme kayboldu')
  await page.click('#docNext');await at(page,2)
  await silent('sayfa değişimi')
  await playing()
  await page.click('#docPrefs')
  await silent('başka panel')
  await playing()
  await open(page,save('baska.txt','başka belge'))
  await shows(page,'başka belge')
  await silent('belge değişimi')
  await playing()
  await close(page)
  await silent('kapatma')
})

scenario('Android’de cihaz eklentisi konuşur; Geri önce paneli kapatıp susturur',async page=>{
  await android(page,save('android-ses.txt','Telefonda okunacak '+SECRET+' cümlesi.'))
  await page.addInitScript(()=>{
    const log={spoken:[] as {text:string,voice:string,rate:number}[],stops:0}
    Object.assign(window,{narrationLog:log})
    ;(window as any).Capacitor.Plugins.Narration={
      voices:async()=>({voices:[{id:'tr-yerel',name:'Telefon sesi',lang:'tr-TR'}]}),
      speak:(options:{text:string,voice:string,rate:number})=>{log.spoken.push(options);return new Promise<void>(()=>{})},
      stop:async()=>{log.stops++}}
  })
  await start(page)
  await shell(page,s=>s.view())
  await shows(page,'Telefonda okunacak')
  await claimed(page,true)
  await narration(page)
  await page.click('#narrToggle')
  await page.waitForFunction(()=>(window as any).narrationLog.spoken.length)
  assert.deepEqual(await page.evaluate(()=>(window as any).narrationLog.spoken),
    [{text:'Telefonda okunacak '+SECRET+' cümlesi.',voice:'tr-yerel',rate:1}])
  await shell(page,s=>s.back())
  await page.waitForSelector('#docNarration',{state:'hidden'})
  await page.waitForFunction(()=>(window as any).narrationLog.stops)
  assert.equal(await isOpen(page),true)
},{width:320,height:700})

const noteFb2=`<?xml version="1.0" encoding="utf-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink"><description/><body>
<section><title><p>Dipnotlu</p></title><p>Kaynak sözü<a l:href="#n1" type="note">[1]</a> burada durur.</p>${filler('Kaynak')}</section>
<section><title><p>İkinci</p></title><p>sonraki bölüm</p>${filler('Kıyı')}</section></body>
<body name="notes"><section id="n1"><title><p>1</p></title><p>Dipnot açıklaması ${SECRET}.</p></section></body></FictionBook>`

for(const viewport of viewports)
scenario(viewport.width+' pikselde FB2 dipnotu dokunma ve klavyeyle açılıp kapanır; konum ve odak korunur',async page=>{
  await open(page,save('dipnot.fb2',noteFb2))
  await shows(page,'burada durur')
  const mark=page.locator('#docPage [data-footnote]').first(),panel=page.locator('#docFootnote')
  const before=await record(page)
  assert.equal(await panel.isVisible(),false)
  await mark.click()
  await panel.filter({hasText:'Dipnot açıklaması'}).waitFor()
  assert.equal(await focusState(page),false,'işaret odaklı okumayı açtı')
  assert.equal(await page.locator('#docNext').isVisible(),true,'alt gezinme kayboldu')
  assert(await page.locator('#docFootnote').evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.getBoundingClientRect().right<=innerWidth+1),'yatay taşma')
  await shot19(page,'dipnot')
  await page.click('#footnoteClose')
  await panel.waitFor({state:'hidden'})
  assert.deepEqual(await record(page),before)
  await mark.focus()
  await page.keyboard.press('Enter')
  await panel.waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'hidden'})
  assert.equal(await isOpen(page),true)
  assert(await mark.evaluate(n=>n===document.activeElement),'odak işarete dönmedi')
  // Odaklı okumada da işaret dipnotu açar, odak sürer.
  await tap(page)
  assert.equal(await focusState(page),true)
  await mark.click()
  await panel.waitFor()
  assert.equal(await focusState(page),true)
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'hidden'})
  assert.equal(await focusState(page),true)
  await page.keyboard.press('Escape')
  assert.equal(await focusState(page),false)
  // Tek panel: başka panel ve sayfa değişimi dipnotu kapatır, içeriğini bırakmaz.
  await mark.click();await panel.waitFor()
  await page.click('#docPrefs')
  assert.equal(await panel.isVisible(),false)
  assert.doesNotMatch(await panel.textContent()??'',/Dipnot açıklaması/)
  await mark.click();await panel.waitFor()
  assert.equal(await page.locator('#docOptions').isVisible(),false)
  await page.click('#docNext');await at(page,2)
  assert.equal(await panel.isVisible(),false)
  assert.doesNotMatch(await panel.textContent()??'',/Dipnot açıklaması/)
},viewport)

/** Okuma alanının en üstünde başlayan paragrafın numarası. */
const topLine=(page:Page)=>page.evaluate(()=>{
  const top=document.getElementById('docScroll')!.getBoundingClientRect().top
  const line=[...document.querySelectorAll('#docPage p')].find(p=>p.getBoundingClientRect().top>=top)
  return Number(/satırı (\d+)/.exec(line?.textContent??'')?.[1])
})
const margin=(page:Page)=>page.locator('#docPage p').nth(3).evaluate(p=>parseFloat(getComputedStyle(p).marginBottom))
const family=(page:Page)=>page.locator('#docPage').evaluate(n=>getComputedStyle(n).fontFamily)
async function typePanel(page:Page){
  await options(page)
  if(!await page.locator('#typeSpacing').isVisible())await page.click('#typeDetails summary')
}
const systemFont=join(process.env.WINDIR??'C:/Windows','Fonts','consola.ttf')

for(const viewport of viewports)
scenario(viewport.width+' pikselde paragraf ve kişisel yazı tipi ayarı konumu korur, yalnız düz yazıda görünür',async page=>{
  const file=save('ayar.epub',pack(epubParts([long('Bir'),long('Iki')])))
  await open(page,file)
  await shows(page,'Bir satırı')
  // Açılışın kendi kaydırması bitmeden kaydırılırsa geri alınır.
  await record(page)
  await page.locator('#docScroll').evaluate(node=>{node.scrollTop=node.scrollHeight/2})
  // Kayıt gecikmeli yazılır; başlangıç konumu orta bölgede kaydedilene kadar beklenir.
  await page.waitForFunction(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith('reader-v1-'))
    const at=key?JSON.parse(localStorage.getItem(key)!).scroll:0
    return at>.3&&at<.7
  })
  await typePanel(page)
  const line=await topLine(page),saved=await record(page),normal=await margin(page)
  const near=async(label:string)=>{
    const now=await record(page)
    assert.equal(now.index,saved.index,label)
    assert(Math.abs(now.scroll-saved.scroll)<.03,label+': '+saved.scroll+' → '+now.scroll)
    assert(Math.abs(await topLine(page)-line)<=3,label+': satır '+line+' → '+await topLine(page))
  }
  await page.selectOption('#typeSpacing','wide')
  await shows(page,'Bir satırı')
  await page.waitForFunction(old=>{const p=document.querySelectorAll('#docPage p')[3];return !!p&&parseFloat(getComputedStyle(p).marginBottom)>old},normal)
  await near('ferah aralık')
  assert.equal(await page.locator('#docOptions').isVisible(),true,'ayar sırasında panel kapandı')
  for(const id of ['typeFile','typeAlign','typeSpacing','typeIndent','docNext','docMark'])
    assert(await page.locator('#'+id).evaluate(n=>{
      n.scrollIntoView({block:'nearest'})
      const r=n.getBoundingClientRect()
      return r.width>0&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1
    }),id+' sığmadı')
  await shot19(page,'paragraf')
  await page.selectOption('#typeSpacing','default')
  await page.waitForFunction(old=>{const p=document.querySelectorAll('#docPage p')[3];return !!p&&parseFloat(getComputedStyle(p).marginBottom)===old},normal)
  await near('normal aralık')
  const standard=await family(page)
  await page.setInputFiles('#typeFile',systemFont)
  await page.waitForFunction(()=>document.querySelector<HTMLSelectElement>('#docFont')!.value==='custom')
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('docPage')!).fontFamily.includes('kita-custom'))
  await record(page)
  await near('kişisel yazı')
  await shot19(page,'kisisel-yazi')
  // Yeniden açılışta cihazdaki yazı tipi geri gelir.
  await start(page)
  await open(page,file)
  await shows(page,'Bir satırı')
  await page.waitForFunction(()=>getComputedStyle(document.getElementById('docPage')!).fontFamily.includes('kita-custom'))
  await near('yeniden açılış')
  await typePanel(page)
  await page.click('#typeRemove')
  await page.waitForFunction(()=>document.querySelector<HTMLSelectElement>('#docFont')!.value==='serif')
  assert.equal(await family(page),standard)
  await record(page)
  await near('yazı kaldırma')
  for(const [name,data,ready] of [['kod.js','let a=1','let a=1'],['tablo.csv','a,b\n1,2','1']] as const){
    await open(page,save(name,data))
    await shows(page,ready)
    await options(page)
    assert.equal(await page.locator('#docTypography').isVisible(),false,name)
  }
  await open(page,save('duz.txt','düz yazı'))
  await shows(page,'düz yazı')
  await options(page)
  assert.equal(await page.locator('#docTypography').isVisible(),true)
},viewport)
