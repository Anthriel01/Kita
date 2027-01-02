// EPUB, DOCX, ODT, PPTX, XLSX ve CBZ okuyucu. DOM yalnızca createElement/createTextNode ile kurulur.
import {Inflate} from 'fflate'
import {markFootnote,noteText,cleanNote,NOTE_LIMIT} from './footnote-data.ts'
import type {OutlineEntry} from './formats.ts'
import {cleanTitle,lazyOutline,navOutline,ncxOutline,OUTLINE_LIMIT,type Link} from './reader-outline.ts'

const MiB = 1024 * 1024
const MAX_FILE = 80 * MiB, MAX_TOTAL = 512 * MiB, MAX_XML = 16 * MiB, MAX_IMAGE = 32 * MiB
const MAX_PAGE_IMAGES = 96 * MiB, MAX_ENTRIES = 10_000, MAX_PIXELS = 40_000_000
const MAX_NODES = 100_000, MAX_DEPTH = 200, KEPT_RENDERS = 4

class ArchiveError extends Error {}
const fail = (message:string):never => { throw new ArchiveError(message) }
const BROKEN = 'Dosya bozuk veya eksik.'
const turkish = (error:unknown) => error instanceof ArchiveError ? error : new ArchiveError('Dosya okunamadı; bozuk veya desteklenmeyen bir yapıda olabilir.')

// ---------------------------------------------------------------- ZIP

type Entry = {name:string, flags:number, method:number, crc:number, packed:number, size:number, offset:number}
type Zip = {has(name:string):boolean, names:string[], read(name:string, limit:number):Promise<Uint8Array<ArrayBuffer>>}

const crcTable = Uint32Array.from({length:256}, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})
function crc32(data:Uint8Array) {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

async function bytes(file:Blob, from:number, to:number) {
  if (from < 0 || to > file.size || from > to) fail(BROKEN)
  return new Uint8Array(await file.slice(from, to).arrayBuffer())
}
const view = (a:Uint8Array) => new DataView(a.buffer, a.byteOffset, a.byteLength)

function entryName(raw:Uint8Array) {
  try { return new TextDecoder('utf-8', {fatal:true}).decode(raw) }
  catch { return new TextDecoder('windows-1252').decode(raw) }
}

async function openZip(file:File):Promise<Zip> {
  const tailStart = Math.max(0, file.size - 65_557)
  const tail = await bytes(file, tailStart, file.size)
  const t = view(tail)
  let end = tail.length - 22
  while (end >= 0 && !(t.getUint32(end, true) === 0x06054b50 && end + 22 + t.getUint16(end + 20, true) <= tail.length)) end--
  if (end < 0) fail('Geçerli bir ZIP tabanlı kitap dosyası değil.')
  const count = t.getUint16(end + 10, true), cdSize = t.getUint32(end + 12, true), cdOffset = t.getUint32(end + 16, true)
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail('ZIP64 arşivleri desteklenmiyor.')
  if (t.getUint16(end + 4, true) !== 0 || t.getUint16(end + 6, true) !== 0) fail('Parçalı arşivler desteklenmiyor.')
  if (count > MAX_ENTRIES) fail('Arşivde çok fazla dosya var.')
  if (cdSize > 8 * MiB) fail('Arşiv dizini çok büyük.')
  const base = tailStart + end - cdSize - cdOffset // arşivin önüne eklenmiş veri
  if (base < 0) fail(BROKEN)
  const cd = await bytes(file, base + cdOffset, base + cdOffset + cdSize)
  const c = view(cd)
  const entries = new Map<string,Entry>()
  let at = 0, total = 0
  for (let i = 0; i < count; i++) {
    if (at + 46 > cd.length || c.getUint32(at, true) !== 0x02014b50) fail(BROKEN)
    const nameLength = c.getUint16(at + 28, true)
    const next = at + 46 + nameLength + c.getUint16(at + 30, true) + c.getUint16(at + 32, true)
    if (next > cd.length) fail(BROKEN)
    const entry:Entry = {
      name:entryName(cd.subarray(at + 46, at + 46 + nameLength)),
      flags:c.getUint16(at + 8, true), method:c.getUint16(at + 10, true), crc:c.getUint32(at + 16, true),
      packed:c.getUint32(at + 20, true), size:c.getUint32(at + 24, true), offset:base + c.getUint32(at + 42, true),
    }
    at = next
    if (entry.name.endsWith('/')) continue
    total += entry.size
    if (total > MAX_TOTAL) fail('Arşivin açılmış boyutu çok büyük.')
    if (entries.has(entry.name)) fail('Arşivde aynı adlı birden fazla dosya var.')
    entries.set(entry.name, entry)
  }

  return {
    has:name => entries.has(name),
    names:[...entries.keys()],
    async read(name, limit) {
      const e = entries.get(name) ?? fail('Arşivde gerekli bir dosya eksik.')
      if (e.flags & 1) fail('Şifreli arşivler desteklenmiyor.')
      if (e.method !== 0 && e.method !== 8) fail('Desteklenmeyen sıkıştırma yöntemi.')
      if (e.size > limit) fail('Arşivdeki bir dosya izin verilen boyutu aşıyor.')
      const head = await bytes(file, e.offset, e.offset + 30), h = view(head)
      if (h.getUint32(0, true) !== 0x04034b50) fail(BROKEN)
      const start = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true)
      const packed = await bytes(file, start, start + e.packed)
      let out:Uint8Array<ArrayBuffer>
      if (e.method === 0) {
        if (packed.length !== e.size) fail(BROKEN)
        out = packed
      } else {
        // Bildirilen boyuta güvenilmez: gerçek çıktı her parçada sayılır.
        out = new Uint8Array(e.size)
        let written = 0
        const inflate = new Inflate(chunk => {
          if (written + chunk.length > out.length) fail('Arşivdeki bir dosya bildirilenden fazla büyüyor.')
          out.set(chunk, written)
          written += chunk.length
        })
        const step = 16 * 1024
        let i = 0
        do {
          inflate.push(packed.subarray(i, i + step), i + step >= packed.length)
          i += step
        } while (i < packed.length)
        if (written !== e.size) fail(BROKEN)
      }
      if (crc32(out) !== e.crc) fail(BROKEN)
      return out
    },
  }
}

// ---------------------------------------------------------------- XML

const ENTITIES:Record<string,number> = {
  nbsp:160, shy:173, ndash:8211, mdash:8212, lsquo:8216, rsquo:8217, sbquo:8218, ldquo:8220, rdquo:8221, bdquo:8222,
  hellip:8230, copy:169, reg:174, trade:8482, laquo:171, raquo:187, middot:183, bull:8226, deg:176, times:215,
  Ccedil:199, ccedil:231, Ouml:214, ouml:246, Uuml:220, uuml:252, Acirc:194, acirc:226, Icirc:206, icirc:238,
  Ucirc:219, ucirc:251, eacute:233, egrave:232, agrave:224, thinsp:8201, ensp:8194, emsp:8195,
}

async function xml(zip:Zip, name:string):Promise<Element> {
  const data = await zip.read(name, MAX_XML)
  const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8'
  const text = new TextDecoder(encoding).decode(data)
  if (/<!ENTITY/i.test(text)) fail('Güvenli olmayan XML tanımı içeren dosya.')
  const safe = text.replace(/&([A-Za-z]+);/g, (all, key) => Object.hasOwn(ENTITIES, key) ? `&#${ENTITIES[key]};` : all)
  const doc = new DOMParser().parseFromString(safe, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) fail('Dosyadaki XML okunamadı.')
  return doc.documentElement
}

const kids = (node:Element|undefined, name?:string) => node ? Array.from(node.children).filter(c => !name || c.localName === name) : []
const kid = (node:Element|undefined, name:string) => kids(node, name)[0] as Element|undefined
const all = (node:Element, name:string) => Array.from(node.getElementsByTagNameNS('*', name))
const attr = (node:Element|undefined, name:string) => node && Array.from(node.attributes).find(a => a.localName === name)?.value
const relAttr = (node:Element, name:string) => Array.from(node.attributes).find(a => a.localName === name && a.namespaceURI?.includes('relationships'))?.value

/** Arşiv içi göreli yolu çözer; dış adresler ve kök dışına çıkanlar reddedilir. */
function resolve(from:string, href:string|undefined):string|undefined {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return
  let path = href.split(/[?#]/)[0]
  try { path = decodeURIComponent(path) } catch { /* ham adı kullan */ }
  if (!path) return
  const parts = path.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (part === '..') { if (!parts.length) return; parts.pop() }
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

async function relations(zip:Zip, part:string) {
  const cut = part.lastIndexOf('/') + 1
  const path = `${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`
  const map = new Map<string,string>()
  if (!zip.has(path)) return map
  for (const rel of kids(await xml(zip, path), 'Relationship')) {
    if (attr(rel, 'TargetMode') === 'External') continue
    const id = attr(rel, 'Id'), target = resolve(part, attr(rel, 'Target'))
    if (id && target) map.set(id, target)
  }
  return map
}

// ---------------------------------------------------------------- DOM

type Page = {nodes:number, images:{img:HTMLImageElement, path:string}[], marks?:Map<string,string>,
  /** EPUB dipnot bağlantısını yükleyiciye çevirir; arşiv dışı veya geçersizse boş. */
  noteref?(from:string, href:string|undefined):(() => Promise<string>)|undefined,
  /** Belge kapatıldıysa fırlatır. */
  alive?():void}
type Source = {format:string, count:number, fill(index:number, page:Page, article:HTMLElement):Promise<void>|void,
  outline?():Promise<OutlineEntry[]>}

function make<K extends keyof HTMLElementTagNameMap>(page:Page, tag:K, parent?:Node, text?:string):HTMLElementTagNameMap[K] {
  if (++page.nodes > MAX_NODES) fail('Bu sayfa gösterilemeyecek kadar büyük.')
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  parent?.appendChild(node)
  return node
}
function write(parent:Node, text:string) { if (text) parent.appendChild(document.createTextNode(text)) }

function picture(page:Page, parent:Node, path:string|undefined, alt = '') {
  if (!path) return
  const img = make(page, 'img', parent)
  img.alt = alt
  page.images.push({img, path})
}

function span(cell:HTMLTableCellElement, cols:unknown, rows?:unknown) {
  const clamp = (v:unknown) => Math.min(100, Math.max(1, Math.trunc(Number(v)) || 1))
  cell.colSpan = clamp(cols)
  cell.rowSpan = clamp(rows)
}

/** Yalnızca yerel PNG/JPEG/GIF/WebP; tür ve piksel boyutu dosya içeriğinden okunur. */
export function imageType(d:Uint8Array):{type:string, pixels:number}|undefined {
  if (d.length < 30) return
  const v = view(d), tag = (at:number) => String.fromCharCode(...d.subarray(at, at + 4))
  if (v.getUint32(0) === 0x89504e47) return {type:'image/png', pixels:v.getUint32(16) * v.getUint32(20)}
  if (tag(0) === 'GIF8') return {type:'image/gif', pixels:v.getUint16(6, true) * v.getUint16(8, true)}
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    const u24 = (at:number) => d[at] | d[at + 1] << 8 | d[at + 2] << 16
    const kind = tag(12), bits = v.getUint32(21, true)
    const pixels = kind === 'VP8X' ? (u24(24) + 1) * (u24(27) + 1)
      : kind === 'VP8L' ? ((bits & 0x3fff) + 1) * (((bits >>> 14) & 0x3fff) + 1)
      : kind === 'VP8 ' ? (v.getUint16(26, true) & 0x3fff) * (v.getUint16(28, true) & 0x3fff) : Infinity
    return {type:'image/webp', pixels}
  }
  if (d[0] !== 0xff || d[1] !== 0xd8) return
  let at = 2
  while (at + 9 < d.length && d[at] === 0xff) {
    const marker = d[at + 1]
    if (marker === 0xff) { at++; continue }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return {type:'image/jpeg', pixels:v.getUint16(at + 5) * v.getUint16(at + 7)}
    at += marker >= 0xd0 && marker <= 0xd9 || marker === 1 ? 2 : 2 + v.getUint16(at + 2)
  }
}

// ---------------------------------------------------------------- EPUB

const KEEP = new Set<string>(['p','h1','h2','h3','h4','h5','h6','ul','ol','li','blockquote','pre','code','em','strong','b','i','u','s',
  'sub','sup','br','hr','table','thead','tbody','tfoot','tr','td','th','caption','figure','figcaption','dl','dt','dd','small','cite','q',
  'ruby','rt','rp','abbr','span','div'])
const AS_DIV = new Set(['section','article','aside','header','footer','main','nav','center'])
const DROP = new Set(['head','script','style','iframe','frame','frameset','object','embed','applet','video','audio','source','form',
  'input','button','select','textarea','noscript','template','link','meta','base','title','desc','metadata'])

function xhtml(page:Page, node:Node, parent:Node, path:string, depth:number) {
  if (node.nodeType === 3 || node.nodeType === 4) return write(parent, node.nodeValue ?? '')
  if (node.nodeType !== 1) return
  const el = node as Element, name = el.localName.toLowerCase()
  if (DROP.has(name)) return
  // İçindekiler bu kimliği hedefliyorsa çıktıda bir kaydırma noktası bırakılır.
  const id = page.marks && attr(el, 'id'), anchor = id ? page.marks!.get(id) : undefined
  if (anchor) page.marks!.delete(id!)
  const tag = KEEP.has(name) && depth <= MAX_DEPTH ? name : AS_DIV.has(name) && depth <= MAX_DEPTH ? 'div' : undefined
  if (anchor && !tag) mark(page, parent, anchor)
  if (name === 'img') return picture(page, parent, resolve(path, attr(el, 'src')), attr(el, 'alt'))
  if (name === 'image') return picture(page, parent, resolve(path, attr(el, 'href')))
  if (depth > MAX_DEPTH) return write(parent, el.textContent ?? '')
  let target = parent
  // Bağlantı öğesi çıktıya girmez; dipnot işareti yalnızca metnini saran bir `span` olur.
  const label = name === 'a' && isNoteref(el) ? el.textContent?.trim() : ''
  const load = label ? page.noteref?.(path, attr(el, 'href')) : undefined
  if (load) {
    const out = make(page, 'span', parent)
    markFootnote(out, label!, async () => { page.alive?.(); const text = await load(); page.alive?.(); return text })
    target = out
  } else if (tag) {
    const out = make(page, tag as keyof HTMLElementTagNameMap, parent)
    if (tag === 'td' || tag === 'th') span(out as HTMLTableCellElement, attr(el, 'colspan'), attr(el, 'rowspan'))
    const start = Number(attr(el, 'start'))
    if (tag === 'ol' && Number.isInteger(start) && start > 0) (out as HTMLOListElement).start = start
    if (anchor) out.dataset.kitaHeading = anchor
    // Dipnot açıklaması sayfada görünür ama sesli okunmaz.
    if (isNoteBody(el)) out.dataset.footnoteBody = ''
    target = out
  }
  for (const child of el.childNodes) xhtml(page, child, target, path, depth + 1)
}

const OPS = 'http://www.idpf.org/2007/ops'
const token = (value:string|undefined, name:string) => !!value?.split(/\s+/).includes(name)
const semantic = (el:Element, type:string, role:string) =>
  Array.from(el.attributes).some(a => a.localName === 'type' && a.namespaceURI === OPS && token(a.value, type)
    || a.localName === 'role' && token(a.value, role))
const isNoteref = (el:Element) => semantic(el, 'noteref', 'doc-noteref')
const isNoteBody = (el:Element) => ['footnote','footnotes','endnote','endnotes','rearnote','rearnotes']
  .some(type => semantic(el, type, 'doc-' + type))

const INLINE_ANCHOR = /^(a|span|sup|sub|em|strong|b|i|small)$/
/** Paragraf gibi kullanılan, kendi içinde blok taşımayan kutu. Bölüm veya bütün gövde sayılmaz. */
const leafDiv = (el:Element) => el.localName === 'div' &&
  !Array.from(el.getElementsByTagName('*')).some(node => /^(address|article|aside|blockquote|br|div|dl|h[1-6]|ol|p|section|table|ul)$/.test(node.localName))
/** Öğeden sonraki ilk öğeye kadar çıplak metin var mı? */
function loose(el:Element) {
  for (let node = el.nextSibling; node && node.nodeType !== 1; node = node.nextSibling)
    if ((node.nodeType === 3 || node.nodeType === 4) && node.nodeValue?.trim()) return true
  return false
}
/** Hedef kimliğin açıklama metni. Satır içi çapa ise çevreleyen paragraf veya sonraki öğe alınır. */
function epubNote(root:Element, id:string) {
  let el = Array.from(root.getElementsByTagName('*')).find(node => attr(node, 'id') === id)
  if (!el) return ''
  if (INLINE_ANCHOR.test(el.localName)) {
    // Üst üste satır içi sarmalayıcılar geçilir; bilinmeyen üst kapsayıcı bütünüyle okunmaz.
    while (el.parentElement && INLINE_ANCHOR.test(el.parentElement.localName)) el = el.parentElement
    const parent:Element|null = el.parentElement
    if (parent && /^(p|li|aside|dd|dt|td|h[3-6])$/.test(parent.localName)) el = parent
    else if ((el.textContent?.trim().length ?? 0) <= 6) {
      if (parent && leafDiv(parent)) el = parent
      // Açıklama kapsayıcının çıplak metniyse nerede bittiği bilinmez; sonraki paragraf o açıklama değildir.
      else if (loose(el)) return ''
      else el = el.nextElementSibling ?? el
    }
  }
  // Bütün gövde veya bölüm başlığı taşıyan bir öğe dipnot değildir; okunmamış metin gösterilmez.
  if (/^(html|body|h1|h2)$/.test(el.localName) || all(el, 'h1').length || all(el, 'h2').length) return ''
  const skip = (node:Element) => semantic(node, 'backlink', 'doc-backlink')
  const text = noteText(el, skip)
  const definition = el.localName === 'dt' && el.nextElementSibling?.localName === 'dd' ? el.nextElementSibling : undefined
  return definition ? cleanNote(text + '\n' + noteText(definition, skip)) : text
}

/** Çıktıya alınmayan hedef öğe için boş işaret; tablo ve liste içinde kapsayıcı işaretlenir. */
function mark(page:Page, parent:Node, anchor:string) {
  const host = parent as HTMLElement
  if (/^(table|thead|tbody|tfoot|tr|ul|ol|dl)$/.test(host.localName)) host.dataset.kitaHeading ??= anchor
  else make(page, 'span', parent).dataset.kitaHeading = anchor
}

async function epub(zip:Zip):Promise<Source> {
  const root = all(await xml(zip, 'META-INF/container.xml'), 'rootfile')[0]
  const opfPath = attr(root, 'full-path') ?? fail('EPUB paket dosyası bulunamadı.')
  const opf = await xml(zip, opfPath)
  const manifest = new Map(kids(kid(opf, 'manifest'), 'item').map(item => [attr(item, 'id'), resolve(opfPath, attr(item, 'href'))]))
  const spine = kids(kid(opf, 'spine'), 'itemref').map(ref => manifest.get(attr(ref, 'idref'))).filter((p):p is string => !!p && zip.has(p))
  if (!spine.length) fail('EPUB içinde okunacak bölüm yok.')
  let locked = new Set<string|undefined>()
  if (zip.has('META-INF/encryption.xml')) {
    locked = new Set(all(await xml(zip, 'META-INF/encryption.xml'), 'CipherReference').map(r => resolve('', attr(r, 'URI'))))
    if (spine.some(p => locked.has(p))) fail('Bu EPUB DRM korumalı; açılamıyor.')
  }

  // Dipnot hedefi yalnızca paketin kendi XHTML bölümlerinden biri olabilir; ilk dokunuşta okunur.
  const documents = new Set(kids(kid(opf, 'manifest'), 'item')
    .filter(item => /x?html/i.test(attr(item, 'media-type') ?? '')).map(item => resolve(opfPath, attr(item, 'href'))))
  spine.forEach(path => documents.add(path))
  const noteDocs = new Map<string,Promise<Element>>()
  const noteDoc = (path:string) => {
    let doc = noteDocs.get(path)
    if (!doc) {
      noteDocs.set(path, doc = xml(zip, path))
      doc.catch(() => noteDocs.delete(path))
      if (noteDocs.size > 3) noteDocs.delete(noteDocs.keys().next().value!)
    }
    return doc
  }
  const noteref = (from:string, href:string|undefined) => {
    const cut = href?.indexOf('#') ?? -1
    if (cut < 0) return
    let id = href!.slice(cut + 1)
    try { id = decodeURIComponent(id) } catch { /* ham kimliği kullan */ }
    const path = cut === 0 ? from : resolve(from, href)
    if (!id || path === undefined || !documents.has(path) || !zip.has(path) || locked.has(path)) return
    return async () => epubNote(await noteDoc(path), id)
  }

  // İçindekiler yalnızca nav/NCX dosyasından okunur; bölümler bunun için taranmaz.
  const order = new Map<string,number>()
  spine.forEach((path, i) => { if (!order.has(path)) order.set(path, i) })
  const wanted = new Map<number,Map<string,string>>()
  let anchors = 0
  const link = (base:string):Link => href => {
    if (!href) return
    const path = href.startsWith('#') ? base : resolve(base, href)
    const index = path === undefined ? undefined : order.get(path)
    if (index === undefined) return
    const cut = href.indexOf('#')
    let id = cut < 0 ? '' : href.slice(cut + 1)
    try { id = decodeURIComponent(id) } catch { /* ham kimliği kullan */ }
    if (!id) return {index}
    const marks = wanted.get(index) ?? new Map<string,string>()
    wanted.set(index, marks)
    let anchor = marks.get(id)
    if (!anchor) marks.set(id, anchor = 'kh-' + anchors++)
    return {index, anchor}
  }
  const readContents = async () => {
    const items = kids(kid(opf, 'manifest'), 'item')
    const from = async (item:Element|undefined, parse:typeof navOutline) => {
      const path = item && resolve(opfPath, attr(item, 'href'))
      if (!path || !zip.has(path)) return []
      try { return parse(await xml(zip, path), link(path)) } catch { return [] }
    }
    const nav = await from(items.find(item => attr(item, 'properties')?.split(/\s+/).includes('nav')), navOutline)
    if (nav.length) return nav
    const toc = attr(kid(opf, 'spine'), 'toc')
    return from(items.find(item => toc && attr(item, 'id') === toc)
      ?? items.find(item => attr(item, 'media-type') === 'application/x-dtbncx+xml'), ncxOutline)
  }
  let contents:Promise<OutlineEntry[]>|undefined
  const outline = () => contents ??= readContents()

  return {format:'epub', count:spine.length, outline, async fill(index, page, article) {
    await outline()
    page.noteref = noteref
    const marks = wanted.get(index)
    if (marks) page.marks = new Map(marks)
    const doc = await xml(zip, spine[index])
    const start = kid(doc, 'body') ?? doc
    if (start.localName === 'body') for (const child of start.childNodes) xhtml(page, child, article, spine[index], 0)
    else xhtml(page, start, article, spine[index], 0)
    const own = start.localName === 'body' && attr(start, 'id'), top = own ? page.marks?.get(own) : undefined
    if (top) article.dataset.kitaHeading = top
    // Başlığın hemen önündeki boş işaret başlığa taşınır; ilk öğenin boşluğu değişmez.
    for (const empty of article.querySelectorAll<HTMLElement>('span[data-kita-heading]:empty')) {
      const next = empty.nextElementSibling as HTMLElement|null
      if (!next || next !== empty.nextSibling || next.dataset.kitaHeading) continue
      next.dataset.kitaHeading = empty.dataset.kitaHeading!
      empty.remove()
    }
  }}
}

// ---------------------------------------------------------------- DOCX / ODT ortak sayfalama

type Block = {el:Element, chars:number, heading:number, breakBefore:boolean, list?:{key:string, ordered:boolean, number:number}}

function paginate(blocks:Block[]) {
  const pages:Block[][] = [[]]
  let chars = 0
  for (const block of blocks) {
    const current = pages[pages.length - 1]
    if (current.length && (block.breakBefore || (block.heading > 0 && block.heading <= 2 && chars > 1500) || chars > 6000 || current.length >= 200)) {
      pages.push([])
      chars = 0
    }
    pages[pages.length - 1].push(block)
    chars += block.chars
  }
  return pages
}

/** Başlık düğümünün ekrandaki metni; silinen metin, alan kodu ve dipnot gövdesi girmez. */
function headingTitle(draw:(page:Page, parent:HTMLElement) => void) {
  const holder = document.createElement('div')
  try { draw({nodes:0, images:[]}, holder) } catch { return '' }
  for (const note of holder.querySelectorAll('small')) note.remove()
  return cleanTitle(holder.textContent)
}
function headingOutline<T>(pages:T[][], found:(item:T) => {el:Element, level:number}[], anchors:Map<Element,string>,
  draw:(el:Element, page:Page, parent:HTMLElement) => void) {
  const list:OutlineEntry[] = []
  for (const [index, items] of pages.entries()) for (const item of items) for (const {el, level} of found(item)) {
    if (list.length >= OUTLINE_LIMIT) return list
    const title = headingTitle((page, parent) => draw(el, page, parent))
    if (title) list.push({title, index, level:level - 1, anchor:anchors.get(el)!})
  }
  return list
}

// ---------------------------------------------------------------- DOCX

/** Dipnot gövdesinin düz metni; silinmiş metin ve alan kodları girmez. */
function wordText(note:Element) {
  let out = ''
  const walk = (el:Element, depth:number) => {
    const name = el.localName
    if (out.length > NOTE_LIMIT * 2 || depth > MAX_DEPTH || ['pPr','rPr','del','moveFrom','instrText','delText'].includes(name)) return
    if (name === 't') { out += el.textContent ?? ''; return }
    if (name === 'tab') { out += ' '; return }
    if (name === 'br' || name === 'cr' || name === 'p') out += '\n'
    if (name === 'AlternateContent') { for (const child of kids(kid(el, 'Choice') ?? kid(el, 'Fallback'))) walk(child, depth + 1); return }
    for (const child of el.children) walk(child, depth + 1)
  }
  walk(note, 0)
  return cleanNote(out)
}

async function docx(zip:Zip):Promise<Source> {
  const main = 'word/document.xml'
  const body = kid(await xml(zip, main), 'body') ?? fail(BROKEN)
  const rels = await relations(zip, main)
  const val = (el:Element|undefined, name:string) => attr(kid(el, name), 'val')

  const headings = new Map<string,number>()
  if (zip.has('word/styles.xml')) for (const style of kids(await xml(zip, 'word/styles.xml'), 'style')) {
    const name = val(style, 'name') ?? '', match = /^heading (\d)$/i.exec(name)
    const outline = val(kid(style, 'pPr'), 'outlineLvl')
    const level = match ? Number(match[1]) : /^title$/i.test(name) ? 1 : outline !== undefined && Number(outline) < 9 ? Number(outline) + 1 : 0
    if (level) headings.set(attr(style, 'styleId') ?? '', Math.min(6, level))
  }
  const ordered = new Map<string,boolean>()
  if (zip.has('word/numbering.xml')) {
    const numbering = await xml(zip, 'word/numbering.xml')
    const abstracts = new Map(kids(numbering, 'abstractNum').map(a => [attr(a, 'abstractNumId'), a]))
    for (const num of kids(numbering, 'num'))
      for (const level of kids(abstracts.get(val(num, 'abstractNumId')), 'lvl'))
        ordered.set(`${attr(num, 'numId')}:${attr(level, 'ilvl')}`, !['bullet','none'].includes(val(level, 'numFmt') ?? ''))
  }

  // Dipnot numaraları belge sırasıyla verilir; silinmiş başvurular sayılmaz.
  const references = new Map<Element,string>()
  if (zip.has('word/footnotes.xml')) {
    let number = 0
    for (const ref of all(body, 'footnoteReference')) {
      let parent = ref.parentElement
      while (parent && parent.localName !== 'del' && parent.localName !== 'moveFrom') parent = parent.parentElement
      if (!parent) references.set(ref, ['1','true','on'].includes(attr(ref, 'customMarkFollows') ?? '') ? '†' : String(++number))
    }
  }
  let footnotes:Promise<Map<string,Element>>|undefined
  const footnote = async (id:string) => {
    footnotes ??= xml(zip, 'word/footnotes.xml').then(root => new Map(kids(root, 'footnote')
      .filter(note => (attr(note, 'type') ?? 'normal') === 'normal').map(note => [attr(note, 'id') ?? '', note])))
    const note = (await footnotes).get(id)
    return note ? wordText(note) : ''
  }

  const blocks:Block[] = []
  const counters = new Map<string,number>()
  let pendingBreak = false
  const collect = (el:Element, depth:number) => {
    if (el.localName === 'p') {
      const props = kid(el, 'pPr'), numPr = kid(props, 'numPr')
      const outline = val(props, 'outlineLvl')
      const heading = headings.get(val(props, 'pStyle') ?? '') ?? (outline !== undefined && Number(outline) < 6 ? Number(outline) + 1 : 0)
      const breaks = all(el,'br').filter(b=>attr(b,'type')==='page')
      const firstText = all(el,'t').find(t=>t.textContent?.trim())
      const leading = firstText && breaks.some(b=>b.compareDocumentPosition(firstText)&Node.DOCUMENT_POSITION_FOLLOWING)
      const pageBreak = breaks.some(b=>!firstText || (b.compareDocumentPosition(firstText)&Node.DOCUMENT_POSITION_PRECEDING))
      const block:Block = {el, heading, chars:el.textContent?.length ?? 0, breakBefore:pendingBreak || !!leading || !!kid(props, 'pageBreakBefore')}
      const numId = val(numPr, 'numId')
      if (!heading && numId && numId !== '0') {
        const key = `${numId}:${val(numPr, 'ilvl') ?? '0'}`
        counters.set(key, (counters.get(key) ?? 0) + 1)
        block.list = {key, ordered:ordered.get(key) ?? false, number:counters.get(key)!}
      }
      blocks.push(block)
      pendingBreak = pageBreak
    } else if (el.localName === 'tbl') {
      blocks.push({el, heading:0, chars:el.textContent?.length ?? 0, breakBefore:pendingBreak})
      pendingBreak = false
    } else if (el.localName !== 'sectPr' && el.localName !== 'del' && depth < MAX_DEPTH) {
      for (const child of el.children) collect(child, depth + 1)
    }
  }
  for (const child of body.children) collect(child, 0)

  const inline = (page:Page, el:Element, parent:Node, depth:number) => {
    const name = el.localName
    if (['pPr','rPr','del','moveFrom','instrText','delText'].includes(name) || depth > MAX_DEPTH) return
    if (name === 't') return write(parent, el.textContent ?? '')
    if (name === 'tab') return write(parent, '\t')
    if (name === 'footnoteReference') {
      const label = references.get(el), id = attr(el, 'id')
      if (label === undefined || id === undefined) return
      // Öğe boştur: sayfa metni ve kayıtlı vurguların konumları değişmez.
      const out = make(page, 'span', parent)
      out.dataset.footnoteLabel = label
      markFootnote(out, label, async () => { page.alive?.(); const text = await footnote(id); page.alive?.(); return text })
      return
    }
    if (name === 'br' || name === 'cr') { if (attr(el, 'type') !== 'page') make(page, 'br', parent); return }
    if (name === 'blip') return picture(page, parent, rels.get(relAttr(el, 'embed') ?? ''))
    if (name === 'imagedata') return picture(page, parent, rels.get(relAttr(el, 'id') ?? ''))
    if (name === 'AlternateContent') {
      const chosen = kid(el, 'Choice') ?? kid(el, 'Fallback')
      for (const child of kids(chosen)) inline(page, child, parent, depth + 1)
      return
    }
    let target = parent
    if (name === 'r') {
      const props = kid(el, 'rPr')
      const on = (tag:string) => !!kid(props, tag) && !['0','false','none'].includes(val(props, tag) ?? '')
      if (on('b')) target = make(page, 'strong', target)
      if (on('i')) target = make(page, 'em', target)
      if (on('u')) target = make(page, 'u', target)
    } else if (name === 'p' && parent.hasChildNodes()) make(page, 'br', parent) // metin kutusu paragrafları
    for (const child of el.children) inline(page, child, target, depth + 1)
  }
  const paragraph = (page:Page, el:Element, parent:Node) => { for (const child of el.children) inline(page, child, parent, 0) }

  const unwrap = (el:Element, name:string, depth = 0):Element[] => kids(el).flatMap(c =>
    c.localName === name ? [c] : ['sdt','sdtContent','ins','customXml','smartTag'].includes(c.localName) && depth < 20 ? unwrap(c, name, depth + 1) : [])

  const table = (page:Page, el:Element, parent:Node, depth:number) => {
    const out = make(page, 'tbody', make(page, 'table', parent))
    for (const row of unwrap(el, 'tr')) {
      const tr = make(page, 'tr', out)
      for (const cell of unwrap(row, 'tc')) {
        const td = make(page, 'td', tr)
        span(td, val(kid(cell, 'tcPr'), 'gridSpan'))
        for (const child of kids(cell)) {
          if (child.localName === 'p') paragraph(page, child, make(page, 'p', td))
          else if (child.localName === 'tbl' && depth < 10) table(page, child, td, depth + 1)
        }
      }
    }
  }

  const pages = paginate(blocks)
  const anchors = new Map(blocks.filter(b => b.heading > 0).map((b, i) => [b.el, 'kh-' + i]))
  const outline = async () => headingOutline(pages, b => b.heading > 0 ? [{el:b.el, level:b.heading}] : [], anchors,
    (el, page, parent) => paragraph(page, el, parent))
  return {format:'docx', count:pages.length, outline, fill(index, page, article) {
    let list:HTMLElement|undefined, listKey = ''
    for (const block of pages[index]) {
      if (block.list) {
        if (!list || listKey !== block.list.key) {
          list = make(page, block.list.ordered ? 'ol' : 'ul', article)
          if (block.list.ordered) (list as HTMLOListElement).start = block.list.number
          listKey = block.list.key
          list.dataset.level = listKey.split(':')[1]
        }
        paragraph(page, block.el, make(page, 'li', list))
        continue
      }
      list = undefined
      if (block.el.localName === 'tbl') table(page, block.el, article, 0)
      else {
        const out = make(page, block.heading ? `h${block.heading}` as 'h1' : 'p', article)
        const anchor = anchors.get(block.el)
        if (anchor) out.dataset.kitaHeading = anchor
        paragraph(page, block.el, out)
      }
    }
  }}
}

// ---------------------------------------------------------------- ODT

async function odt(zip:Zip):Promise<Source> {
  const root = await xml(zip, 'content.xml')
  const text = kid(kid(root, 'body'), 'text') ?? fail(BROKEN)

  const styles = new Map<string,{bold:boolean, italic:boolean, breakBefore:boolean}>()
  for (const style of kids(kid(root, 'automatic-styles'), 'style')) {
    const t = kid(style, 'text-properties')
    styles.set(attr(style, 'name') ?? '', {bold:attr(t, 'font-weight') === 'bold', italic:attr(t, 'font-style') === 'italic',
      breakBefore:attr(kid(style, 'paragraph-properties'), 'break-before') === 'page'})
  }
  const level = (el:Element) => el.localName === 'h' ? Math.min(6, Math.max(1, Math.trunc(Number(attr(el, 'outline-level'))) || 1)) : 0

  const blocks:Block[] = []
  const collect = (el:Element, depth:number) => {
    if (['p','h','list','table'].includes(el.localName))
      blocks.push({el, heading:level(el), chars:el.textContent?.length ?? 0, breakBefore:!!styles.get(attr(el, 'style-name') ?? '')?.breakBefore})
    else if (el.localName !== 'tracked-changes' && depth < MAX_DEPTH) for (const child of el.children) collect(child, depth + 1)
  }
  for (const child of text.children) collect(child, 0)

  const inline = (page:Page, node:Node, parent:Node, depth:number) => {
    if (node.nodeType === 3 || node.nodeType === 4) return write(parent, node.nodeValue ?? '')
    if (node.nodeType !== 1) return
    const el = node as Element, name = el.localName
    if (['annotation','annotation-end','tracked-changes','note-citation','title','desc'].includes(name) || depth > MAX_DEPTH) return
    if (name === 'line-break') { make(page, 'br', parent); return }
    if (name === 'tab') return write(parent, '\t')
    if (name === 's') return write(parent, ' '.repeat(Math.min(100, Math.max(1, Math.trunc(Number(attr(el, 'c'))) || 1))))
    if (name === 'image') return picture(page, parent, resolve('content.xml', attr(el, 'href')))
    let target = parent
    if (name === 'span') {
      const style = styles.get(attr(el, 'style-name') ?? '')
      if (style?.bold) target = make(page, 'strong', target)
      if (style?.italic) target = make(page, 'em', target)
    } else if (name === 'note') {
      const note = make(page, 'small', parent)
      note.dataset.footnoteBody = ''
      target = note
    }
    else if ((name === 'p' || name === 'h') && parent.hasChildNodes()) make(page, 'br', parent) // dipnot ve metin kutusu
    for (const child of el.childNodes) inline(page, child, target, depth + 1)
  }

  const block = (page:Page, el:Element, parent:Node, depth:number) => {
    if (depth > 30) return write(parent, el.textContent ?? '')
    if (el.localName === 'p' || el.localName === 'h') {
      const out = make(page, level(el) ? `h${level(el)}` as 'h1' : 'p', parent)
      const anchor = anchors.get(el)
      if (anchor) out.dataset.kitaHeading = anchor
      for (const child of el.childNodes) inline(page, child, out, 0)
    } else if (el.localName === 'list') {
      const list = make(page, 'ul', parent)
      for (const item of kids(el)) {
        const li = make(page, 'li', list)
        for (const child of kids(item)) block(page, child, li, depth + 1)
      }
    } else if (el.localName === 'table') {
      const out = make(page, 'tbody', make(page, 'table', parent))
      const rows = (group:Element):Element[] => kids(group).flatMap(c =>
        c.localName === 'table-row' ? [c] : /^table-(header-rows|rows|row-group)$/.test(c.localName) ? rows(c) : [])
      for (const row of rows(el)) {
        const tr = make(page, 'tr', out)
        for (const cell of kids(row, 'table-cell')) {
          const td = make(page, 'td', tr)
          span(td, attr(cell, 'number-columns-spanned'), attr(cell, 'number-rows-spanned'))
          for (const child of kids(cell)) block(page, child, td, depth + 1)
        }
      }
    } else for (const child of kids(el)) block(page, child, parent, depth + 1)
  }

  const pages = paginate(blocks)
  // Numaralı bölüm başlıkları çoğu belgede liste içindedir; çizimdeki sırayla bulunur.
  const headings = (el:Element, depth = 0):Element[] => el.localName === 'h' ? [el]
    : el.localName === 'p' || depth > 30 ? [] : kids(el).flatMap(child => headings(child, depth + 1))
  const anchors = new Map(blocks.flatMap(b => headings(b.el)).map((el, i) => [el, 'kh-' + i]))
  const outline = async () => headingOutline(pages, b => headings(b.el).map(el => ({el, level:level(el)})), anchors,
    (el, page, parent) => { for (const child of el.childNodes) inline(page, child, parent, 0) })
  return {format:'odt', count:pages.length, outline, fill(index, page, article) {
    for (const item of pages[index]) block(page, item.el, article, 0)
  }}
}

// ---------------------------------------------------------------- PPTX

async function pptx(zip:Zip):Promise<Source> {
  const main = 'ppt/presentation.xml'
  const presentation = await xml(zip, main)
  const rels = await relations(zip, main)
  const slides = kids(kid(presentation, 'sldIdLst'), 'sldId').map(s => rels.get(relAttr(s, 'id') ?? '')).filter((p):p is string => !!p && zip.has(p))
  if (!slides.length) fail('Sunumda slayt yok.')

  const paragraph = (page:Page, p:Element, parent:Node) => {
    for (const part of kids(p)) {
      if (part.localName === 'br') make(page, 'br', parent)
      else if (part.localName === 'r' || part.localName === 'fld') write(parent, kid(part, 't')?.textContent ?? '')
    }
  }
  const isTitle = (shape:Element) => ['title','ctrTitle'].includes(attr(all(shape, 'ph')[0], 'type') ?? '')

  return {format:'pptx', count:slides.length, async fill(index, page, article) {
    const path = slides[index]
    const slide = await xml(zip, path), links = await relations(zip, path)
    const shapes:Element[] = []
    const collect = (el:Element, depth:number) => {
      if (['sp','pic','graphicFrame'].includes(el.localName)) shapes.push(el)
      else if (el.localName === 'AlternateContent') for (const c of kids(kid(el, 'Choice') ?? kid(el, 'Fallback'))) collect(c, depth + 1)
      else if (depth < 30) for (const c of el.children) collect(c, depth + 1)
    }
    const tree = kid(kid(slide, 'cSld'), 'spTree')
    if (tree) collect(tree, 0)
    shapes.sort((a, b) => Number(isTitle(b)) - Number(isTitle(a)))

    for (const shape of shapes) {
      if (shape.localName === 'pic') {
        const blip = all(shape, 'blip')[0]
        if (blip) picture(page, article, links.get(relAttr(blip, 'embed') ?? ''), attr(all(shape, 'cNvPr')[0], 'descr'))
      } else if (shape.localName === 'graphicFrame') {
        for (const source of all(shape, 'tbl')) {
          const out = make(page, 'tbody', make(page, 'table', article))
          for (const row of kids(source, 'tr')) {
            const tr = make(page, 'tr', out)
            for (const cell of kids(row, 'tc')) {
              if (attr(cell, 'hMerge') === '1' || attr(cell, 'vMerge') === '1') continue
              const td = make(page, 'td', tr)
              span(td, attr(cell, 'gridSpan'), attr(cell, 'rowSpan'))
              for (const p of kids(kid(cell, 'txBody'), 'p')) paragraph(page, p, make(page, 'p', td))
            }
          }
        }
      } else {
        const title = isTitle(shape)
        for (const p of kids(kid(shape, 'txBody'), 'p')) {
          if (!p.textContent?.trim()) continue
          const out = make(page, title ? 'h2' : 'p', article)
          const depth = attr(kid(p, 'pPr'), 'lvl')
          if (depth) out.dataset.level = String(Math.min(8, Number(depth) || 0))
          paragraph(page, p, out)
        }
      }
    }
  }}
}

// ---------------------------------------------------------------- XLSX

const MAX_ROWS = 2000, MAX_COLS = 100, MAX_CELLS = 40_000

async function xlsx(zip:Zip):Promise<Source> {
  const main = 'xl/workbook.xml'
  const workbook = await xml(zip, main)
  const rels = await relations(zip, main)
  const sheets = kids(kid(workbook, 'sheets'), 'sheet')
    .filter(s => !/hidden/i.test(attr(s, 'state') ?? ''))
    .map(s => ({name:attr(s, 'name') ?? 'Sayfa', path:rels.get(relAttr(s, 'id') ?? '') ?? ''}))
    .filter(s => zip.has(s.path))
  if (!sheets.length) fail('Çalışma kitabında sayfa yok.')
  const epoch = ['1','true'].includes(attr(kid(workbook, 'workbookPr'), 'date1904') ?? '') ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)

  // Ortak metinler ve biçimler ilk sayfa açılırken bir kez okunur.
  let shared:Promise<{strings:string[], formats:string[]}>|undefined
  const load = async () => {
    const runs = (el:Element) => kids(el).map(c =>
      c.localName === 't' ? c.textContent : c.localName === 'r' ? kid(c, 't')?.textContent : '').join('')
    const strings = zip.has('xl/sharedStrings.xml') ? kids(await xml(zip, 'xl/sharedStrings.xml'), 'si').map(runs) : []
    let formats:string[] = []
    if (zip.has('xl/styles.xml')) {
      const styles = await xml(zip, 'xl/styles.xml')
      const custom = new Map(kids(kid(styles, 'numFmts'), 'numFmt').map(f => [Number(attr(f, 'numFmtId')), attr(f, 'formatCode') ?? '']))
      formats = kids(kid(styles, 'cellXfs'), 'xf').map(xf => {
        const id = Number(attr(xf, 'numFmtId')), code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')
        if (id === 9 || id === 10 || code.includes('%')) return 'percent'
        if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) return 'time'
        return (id >= 14 && id <= 17) || id === 22 || /[ydhs]/i.test(code) ? 'date' : ''
      })
    }
    return {strings, formats}
  }

  const value = (cell:Element, data:{strings:string[], formats:string[]}) => {
    const type = attr(cell, 't'), raw = kid(cell, 'v')?.textContent ?? ''
    if (type === 'inlineStr') { const is = kid(cell, 'is'); return is ? all(is, 't').map(t => t.textContent).join('') : '' }
    if (type === 's') return data.strings[Number(raw)] ?? ''
    if (type === 'b') return raw === '1' ? 'DOĞRU' : 'YANLIŞ'
    if (type || raw === '') return raw
    const n = Number(raw), format = data.formats[Number(attr(cell, 's') ?? 0)]
    if (!Number.isFinite(n)) return raw
    if (format === 'percent') return '%' + (n * 100).toLocaleString('tr-TR', {maximumFractionDigits:2})
    if ((format === 'date' || format === 'time') && n >= 0 && n < 2_958_466) {
      const iso = new Date(epoch + Math.round(n * 86_400) * 1000).toISOString()
      const day = iso.slice(0, 10).split('-').reverse().join('.'), time = iso.slice(11, 16)
      return format === 'time' || n < 1 ? time : time === '00:00' ? day : `${day} ${time}`
    }
    return String(Number(n.toPrecision(15)))
  }

  return {format:'xlsx', count:sheets.length, async fill(index, page, article) {
    shared ??= load()
    const data = await shared
    const sheet = await xml(zip, sheets[index].path)
    make(page, 'h2', article, sheets[index].name)
    const rows:string[][] = []
    let width = 0, clipped = false
    for (const row of kids(kid(sheet, 'sheetData'), 'row')) {
      if (rows.length >= MAX_ROWS || rows.length * width >= MAX_CELLS) { clipped = true; break }
      const values:string[] = []
      let next = 0
      for (const cell of kids(row, 'c')) {
        const letters = /^[A-Z]{1,3}/.exec(attr(cell, 'r') ?? '')?.[0]
        const col = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : next
        next = col + 1
        const content = value(cell, data)
        if (!content) continue
        if (col >= MAX_COLS) { clipped = true; continue }
        values[col] = content
      }
      if (!values.length) continue
      width = Math.max(width, values.length)
      rows.push(values)
    }
    if (rows.length) {
      const out = make(page, 'tbody', make(page, 'table', article))
      let cells = 0
      for (const values of rows) {
        if ((cells += width) > MAX_CELLS) { clipped = true; break }
        const tr = make(page, 'tr', out)
        for (let i = 0; i < width; i++) make(page, 'td', tr, values[i] ?? '')
      }
    } else make(page, 'p', article, 'Bu sayfa boş.')
    if (clipped) make(page, 'p', article, 'Tablo çok büyük olduğu için yalnızca bir bölümü gösteriliyor.').className = 'archive-note'
  }}
}

// ---------------------------------------------------------------- CBZ

function cbz(zip:Zip):Source {
  const collator = new Intl.Collator('tr', {numeric:true, sensitivity:'base'})
  const images = zip.names
    .filter(n => /\.(png|jpe?g|webp|gif)$/i.test(n) && !/(^|\/)(\.|__MACOSX\/)/.test(n))
    .sort((a, b) => collator.compare(a, b))
  if (!images.length) fail('Arşivde desteklenen sayfa görseli yok.')
  return {format:'cbz', count:images.length, fill(index, page, article) {
    picture(page, article, images[index], `Sayfa ${index + 1}`)
  }}
}

// ---------------------------------------------------------------- Genel

const BLOCKS = /^(p|h[1-6]|li|tr|td|th|div|br|hr|pre|blockquote|caption|figcaption|dt|dd|table|ul|ol)$/
/** Blok sınırlarına boşluk koyar; ayrı paragraflar aramada tek sözcüğe birleşmez. */
function plain(root:Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  let out = ''
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.nodeType === 3) out += node.nodeValue
    else if (BLOCKS.test((node as Element).localName)) out += '\n'
  }
  return out
}

async function detect(zip:Zip, file:File):Promise<Source> {
  if (zip.has('META-INF/container.xml')) return epub(zip)
  if (zip.has('word/document.xml')) return docx(zip)
  if (zip.has('ppt/presentation.xml')) return pptx(zip)
  if (zip.has('xl/workbook.xml')) return xlsx(zip)
  if (zip.has('content.xml') && zip.has('mimetype')) {
    const type = new TextDecoder().decode(await zip.read('mimetype', 200))
    if (type.startsWith('application/vnd.oasis.opendocument.text')) return odt(zip)
  }
  if (/\.(cbz|zip)$/i.test(file.name)) return cbz(zip)
  return fail('Desteklenmeyen dosya biçimi.')
}

export async function openArchive(file:File):Promise<{count:number,render(index:number):Promise<HTMLElement>,text?(index:number):Promise<string>,outline?():Promise<OutlineEntry[]>,dispose():void}> {
  let zip:Zip, source:Source
  try {
    if (file.size > MAX_FILE) fail('Dosya 80 MiB sınırını aşıyor.')
    zip = await openZip(file)
    source = await detect(zip, file)
  } catch (error) { throw turkish(error) }

  // Son birkaç sayfanın Blob adresleri tutulur; eskileri bırakılır.
  const renders:Set<string>[] = []
  let disposed = false
  const release = (urls:Set<string>) => { for (const url of urls) URL.revokeObjectURL(url); urls.clear() }
  const alive = () => { if (disposed) fail('Belge kapatıldı.') }

  // Arama metni görsel okumaz ve Blob adresi açmaz; ekrandaki sayfanın görselleri korunur.
  const text = async (index:number) => {
    try {
      alive()
      const article = document.createElement('article')
      await source.fill(index, {nodes:0, images:[]}, article)
      return plain(article)
    } catch (error) { throw turkish(error) }
  }

  const contents = source.outline && lazyOutline(source.outline)

  return {
    count:source.count,
    text:source.format === 'cbz' ? undefined : text,
    outline:contents?.read,
    async render(index) {
      const urls = new Set<string>()
      try {
        alive()
        if (!Number.isInteger(index) || index < 0 || index >= source.count) fail('Geçersiz sayfa numarası.')
        const article = document.createElement('article')
        article.dataset.format = source.format
        const page:Page = {nodes:0, images:[], alive}
        await source.fill(index, page, article)

        const loaded = new Map<string,string>()
        let used = 0, problem:unknown
        for (const {img, path} of page.images) {
          alive()
          try {
            let url = loaded.get(path)
            if (!url) {
              const data = await zip.read(path, Math.min(MAX_IMAGE, MAX_PAGE_IMAGES - used))
              used += data.length
              const info = imageType(data) ?? fail('Desteklenmeyen görsel türü.')
              if (!(info.pixels > 0 && info.pixels <= MAX_PIXELS)) fail('Görsel çözünürlüğü çok büyük.')
              alive()
              url = URL.createObjectURL(new Blob([data], {type:info.type}))
              urls.add(url)
              loaded.set(path, url)
            }
            img.src = url
          } catch (error) {
            problem = error
            const note = document.createElement('span')
            note.className = 'archive-note'
            note.textContent = img.alt ? `[Görsel gösterilemedi: ${img.alt}]` : '[Görsel gösterilemedi]'
            img.replaceWith(note)
          }
        }
        alive()
        // Çizgi romanda görsel sayfanın kendisidir; hatayı yutma.
        if (source.format === 'cbz' && problem) throw problem
        if (!article.textContent?.trim() && !article.querySelector('img,table,hr')) {
          const empty = document.createElement('p')
          empty.textContent = 'Bu sayfada gösterilebilir içerik yok.'
          empty.className = 'archive-note'
          article.appendChild(empty)
        }
        renders.push(urls)
        while (renders.length > KEPT_RENDERS) release(renders.shift()!)
        return article
      } catch (error) {
        release(urls)
        throw turkish(error)
      }
    },
    dispose() {
      disposed = true
      contents?.dispose()
      for (const urls of renders.splice(0)) release(urls)
    },
  }
}
