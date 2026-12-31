import {readFileSync as read,writeFileSync as write} from 'node:fs'
import assert from 'node:assert/strict'
import {chapterAt,type Book,type Scene,type Music} from '../app/core.ts'
const books:Book[]=JSON.parse(read('assets/books.json','utf8'))
const music:Music=JSON.parse(read('assets/music.json','utf8'))
const scenes:Scene[]=[]
const md=['# Okuma dizini · Witcher','',
'Bu dosya bölüm ve atmosfer bilgilerini içerir. Okura ham dizini gösterme. Önce .private/place.json içindeki book ve page değerlerini veya okurun açıkça verdiği konumu kullan. Sayfa, PDF görüntüleyicideki 1 tabanlı sıradır. İpucu yalnızca arama içindir, aynı aralığın sonunu ele verebilir. Yanıtı yerel PDF metninde doğrula. Okunan sayfadan sonrasını ve sonraki kitapları açıklama. Kaynak olarak kitap ve PDF sayfasını belirt. Kitap veya konum belirsizse sor. Bir ayrıntı doğrulanamıyorsa bunu söyle.',
'', 'Yerel kaynak arama örneği: `node tools/find.ts 1 33 Ostrit`. Son sayı spoiler sınırıdır. Salt konum için arama kelimesini atla.']
const list=['kitap\tbaşlangıç\tbitiş\tatmosfer\tparça\tsanatçı\turi']
const motifs:Record<string,string>=JSON.parse(read('assets/motifs.json','utf8'))
const reserved=new Set(['Emhyr Var Emreis','Geralt Of Rivia','On Thin Ice','Kaer Morhen','The Wolf And The Swallow','Wake Up, Ciri','Nemesis','Child Of The Elder Blood','The Hunt Is Coming','Spikeroog'])
const counts:Record<string,number>={}
for(const book of books){
  const rows=read('referans/'+book.id+'.tsv','utf8').trim().split(/\r?\n/).map(line=>line.split('\t'))
  assert.equal(+rows[0][0],book.start)
  for(const [,,p] of book.toc)assert(rows.some(r=>+r[0]===p),book.title+' '+p)
  md.push('','## '+book.id+' · '+book.title,'','Kaynak: `witcher-books/'+book.file+'`','','| PDF | Bölüm | Atmosfer |','|---|---|---|')
  rows.forEach((row,i)=>{
    const [p,mood]=row, start=Number(p), end=i+1<rows.length?+rows[i+1][0]-1:book.end
    assert(row.length===2 && music[mood] && Number.isInteger(start) && start<=end && end-start<9, row.join(' '))
    const pool=music[mood].tracks.filter(t=>!t.extra)
    const key=book.id+'.'+start
    const custom=motifs[key]
    const general=pool.filter(t=>!reserved.has(t.title))
    const preceding=scenes.at(-1)
    const last=preceding?music[preceding.mood].tracks[preceding.track].uri:''
    let cursor=counts[mood]??0
    if(general[cursor%general.length].uri===last)cursor++
    const chosen=custom?pool.find(t=>t.title===custom):general[cursor%general.length]
    assert(chosen,'Eşleşmeyen tema '+key+' '+custom)
    if(!custom)counts[mood]=cursor+1
    delete motifs[key]
    const track=pool.indexOf(chosen),chapter=chapterAt(book,start)
    assert.equal(chosen,music[mood].tracks[track])
    scenes.push({book:book.id,start,end,chapter,mood,track})
    md.push('| '+start+'–'+end+' | '+chapter+' | '+music[mood].name+' |')
    list.push([book.title,start,end,music[mood].name,chosen.title,chosen.artist,chosen.uri].join('\t'))
  })
}
assert.deepEqual(motifs,{})
write('assets/scenes.json',JSON.stringify(scenes))
write('referans/checkpoint.md',md.join('\n')+'\n')
write('referans/playlist.tsv',list.join('\n')+'\n')
console.log(scenes.length,'sahne',scenes.reduce((sum,s)=>sum+s.end-s.start+1,0),'sayfa')