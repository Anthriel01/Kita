// RTF okuyucusu. Belgeler sentetiktir; tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {openRtf} from '../app/rtf.ts'

const file=(content:string|Uint8Array<ArrayBuffer>)=>new File([content],'deneme.rtf')
async function read(body:string,head='\\ansi\\ansicpg1254'){
  const source=await openRtf(file('{\\rtf1'+head+' '+body+'}'))
  let text=''
  for(let i=0;i<source.count;i++)text+=await source.text!(i)
  return text
}
const fails=(content:string|Uint8Array<ArrayBuffer>,message:RegExp)=>assert.rejects(openRtf(file(content)),message)

test('Turkish 1254 hex escapes and raw bytes decode',async()=>{
  assert.equal(await read("\\'d0\\'f0\\'de\\'fe\\'dd\\'fd \\'c7\\'e7\\'d6\\'f6\\'dc\\'fc"),'ĞğŞşİı ÇçÖöÜü')
  const raw=Uint8Array.from([...Buffer.from('{\\rtf1\\ansi\\ansicpg1254 '),0xfe,0xfd,0x7d])
  assert.equal(await (await openRtf(file(raw))).text!(0),'şı')
})
test('font charset selects the codepage and plain returns to the default font',async()=>{
  const fonts='{\\fonttbl{\\f0\\fcharset0 Arial;}{\\f1\\fcharset162 Gizli Yazı Tipi;}{\\f2\\fcharset204 Baska;}}'
  assert.equal(await read(fonts+"\\f1 \\'fe\\f2 \\'e0{\\f1 \\'f0}\\'e0\\plain \\'fe",'\\ansi\\ansicpg1252\\deff1'),'ş\u0430ğ\u0430ş')
})
test('double byte characters stay together and unsupported codepages fail only on non-ASCII',async()=>{
  assert.equal(await read("\\'82\\'a0",'\\ansi\\ansicpg932'),'あ')
  assert.equal(await read('duz','\\pc'),'duz')
  await fails("{\\rtf1\\pc \\'81}",/karakter kodlaması/)
})
test('signed unicode values and uc fallbacks follow group scope',async()=>{
  assert.equal(await read("\\u351?a \\u305\\'fdb"),'şa ıb')
  assert.equal(await read('\\u-10179?\\u-8704?'),'😀')
  assert.equal(await read('\\u-1279?'),'\uFB01'.normalize('NFC'))
  assert.equal(await read('{\\uc2\\u351 xy1}\\u351 z2'),'ş1ş2')
  assert.equal(await read('\\uc0\\u351 a'),'şa')
  assert.equal(await read('\\uc3\\u351 \\tab\\{\\bin2 }{son'),'şson')
  // Grup sınırı yedek atlamayı bitirir.
  assert.equal(await read('{\\uc5\\u351 ab}cd'),'şcd')
  assert.equal(await read('a\\u-10179?b'),'a\uFFFDb')
})
test('escapes, paragraphs, lines, tabs, symbols and tables become plain text',async()=>{
  assert.equal(await read('\\\\ \\{x\\}\\par iki\\line uc\\tab dort\\\nbes\r\nalti'),'\\ {x}\niki\nuc\tdort\nbesalti')
  assert.equal(await read('a\\~b\\_c\\-d \\emdash\\ldblquote e\\rdblquote'),'a\u00a0b-cd —“e”')
  assert.equal(await read('a\\cell b\\cell\\row c\\cell\\row'),'a\tb\nc')
  assert.equal(await read('\\b kalin\\b0  {\\i {\\ul ic {ice}}} grup\\par'),'kalin ic ice grup')
})
test('footnotes stay readable in brackets',async()=>{
  assert.equal(await read('metin{\\footnote\\pard\\plain dipnot} devam'),'metin [dipnot] devam')
  assert.equal(await read('a{\\v {\\footnote\\plain gizli}}b'),'ab')
})
test('links, objects, pictures, fonts, metadata, instructions, hidden text and binary data never show',async()=>{
  const body='{\\fonttbl{\\f0 FONTADI;}}{\\colortbl;\\red0;}{\\stylesheet{STIL;}}{\\info{\\title BASLIK}{\\author YAZAR}}'+
    '{\\*\\generator URETICI;}{\\*\\bilinmeyen {IC}}{\\header UST}{\\footer ALT}'+
    '{\\pict\\pngblip 89504e47}{\\object{\\*\\objdata 0105}{\\objresult NESNE}}'+
    '{\\field{\\*\\fldinst HYPERLINK "https://ornek.invalid/x"}{\\fldrslt gorunen}}'+
    '{\\field{\\*\\fldinst INCLUDEPICTURE "\\\\\\\\sunucu\\\\a.png"}{\\fldrslt }}'+
    '{\\v GIZLI\\par} {\\deleted SILINEN}\\v GIZLI2\\v0  son{\\pict\\bin5 }}}{x} kalan'
  assert.equal(await read(body),'gorunen  son kalan')
})
test('unicode alternative of upr is preferred',async()=>{
  assert.equal(await read('{\\upr{eski}{\\*\\ud{yeni \\u351?}}} son'),'yeni ş son')
})
test('broken, foreign, empty and oversized files are rejected in Turkish',async()=>{
  await fails('',/dosya boş/)
  await fails('düz metin',/geçerli bir RTF/)
  await fails('{\\rtf1 {açık}',/eksik veya bozuk/)
  await fails('{\\rtf1 a}fazla',/eksik veya bozuk/)
  await fails("{\\rtf1 \\'zz}",/eksik veya bozuk/)
  await fails('{\\rtf1 \\',/eksik veya bozuk/)
  await fails('{\\rtf1 \\bin99 ab}',/eksik veya bozuk/)
  await fails('{\\rtf1 \\bin-1 ab}',/eksik veya bozuk/)
  await fails('{\\rtf1 \\'+'a'.repeat(40)+'}',/eksik veya bozuk/)
  await fails('{\\rtf1{\\info{\\title yalniz}}\\par}',/okunabilir metin yok/)
  await fails('{\\rtf1 '+'{'.repeat(300)+'a'+'}'.repeat(301),/çok derin/)
  await fails('{\\rtf1 '+'a'.repeat(4000001)+'}',/karakter sınırını/)
  await fails(new Uint8Array(8*1024*1024+1),/8 MB/)
  // Kapanıştan sonraki satır sonu ve NUL dolgusu kabul edilir.
  assert.equal(await (await openRtf(file('{\\rtf1 son}\r\n\0'))).text!(0),'son')
})
test('long text splits into pages without losing content or surrogate pairs',async()=>{
  const line='satır '.repeat(100)
  const many=Array.from({length:300},()=>line).join('\n')
  const source=await openRtf(file('{\\rtf1\\ansi\\ansicpg1254 '+many.replaceAll('ı',"\\'fd").replaceAll('\n','\\par ')+'}'))
  assert(source.count>1)
  const pages=await Promise.all(Array.from({length:source.count},(_,i)=>source.text!(i)))
  assert(pages.every(page=>page.length<=60000))
  assert(pages.slice(0,-1).every(page=>page.endsWith('\n')))
  assert.equal(pages.join(''),many.trimEnd())
  const emoji=await openRtf(file('{\\rtf1 '+'a'.repeat(59999)+'\\u-10179?\\u-8704?son}'))
  assert.equal(await emoji.text!(0),'a'.repeat(59999))
  assert.equal(await emoji.text!(1),'😀son')
})
test('render writes the page as text into article > pre.prose without any network use',async()=>{
  type Fake={localName:string,className:string,textContent:string,children:Fake[],append(child:Fake):void}
  const scope=globalThis as unknown as {document?:unknown,fetch:typeof fetch}
  const original=scope.fetch
  scope.fetch=()=>{throw Error('ağ erişimi')}
  scope.document={createElement(localName:string):Fake{
    return {localName,className:'',textContent:'',children:[],append(child){this.children.push(child)}}
  }}
  try{
    const source=await openRtf(file('{\\rtf1 <img src=x>\\par iki}'))
    const article=await source.render(0,320,true) as unknown as Fake
    assert.equal(article.localName,'article')
    assert.equal(article.children.length,1)
    const [pre]=article.children
    assert.deepEqual([pre.localName,pre.className,pre.children.length],['pre','prose',0])
    assert.equal(pre.textContent,'<img src=x>\niki')
    assert.equal(pre.textContent,await source.text!(0))
    source.dispose()
  }finally{
    scope.fetch=original
    delete scope.document
  }
})
