import {existsSync,readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {locate,type Book,type Scene,type Place} from '../app/core.ts'

const books:Book[]=JSON.parse(readFileSync('assets/books.json','utf8'))
const scenes:Scene[]=JSON.parse(readFileSync('assets/scenes.json','utf8'))
const normalize=(value:string)=>value.toLocaleLowerCase('tr').replaceAll('ı','i').replaceAll('ş','s').replaceAll('ç','c').normalize('NFD').replace(/\p{M}/gu,'')
const stop=new Set('nasil neden kimdi hangi burada nasil neden simdi oldu once sonra beni bana hakkinda icin neydi zaman gibi biraz kadar neler tekrar diye nedenini aciklar misin nedir yoksa'.split(' '))

export function evidence(place:Place,question=''){
  const b=books.find(b=>b.id===place.book)
  const current=locate(scenes,place)
  if(!b || !current || !Number.isInteger(place.page)) throw Error('Kitap veya sayfa geçersiz.')
  const index=existsSync('.private/checkpoint.md')?'.private/checkpoint.md':'referans/checkpoint.md'
  const chapter=readFileSync(index,'utf8').split('## '+b.id+' · ')[1].split('\n## ')[0]
  const hints=chapter.split(/\r?\n/).flatMap(line=>{
    const m=line.match(/^\| (\d+)–(\d+) \| (.*?) \| (.*?) \|$/)
    return m && +m[2]<=place.page?[{start:+m[1],end:+m[2],hint:m[4]}]:[]
  })
  const terms=[...new Set((normalize(question).match(/[a-z0-9]{3,}/g)??[]).filter(x=>!stop.has(x)))]
  const pages=readFileSync('.private/'+b.id+'.txt','utf8').split(/\r?\n/).flatMap(line=>{
    const sep=line.indexOf('|'),n=Number(line.slice(0,sep))
    if(sep<1 || n>place.page || n<b.start) return []
    const text=line.slice(sep+1), raw=normalize(text)
    const hint=normalize(hints.find(h=>h.start<=n && h.end>=n)?.hint??'')
    return [{n,text,raw,hint,score:0}]
  })
  for(const term of terms){
    const hits=pages.filter(p=>p.raw.includes(term))
    const weight=Math.log(1+pages.length/(1+hits.length))
    for(const p of pages) p.score+=weight*((p.raw.includes(term)?2:0)+(p.hint.includes(term)?1:0))
  }
  const sorted=pages.sort((a,b)=>b.score-a.score||b.n-a.n)
  const nearby=pages.filter(p=>p.n>=place.page-1)
  const matches=[...new Set([...nearby,...sorted.filter(p=>p.score>0),...pages.filter(p=>p.n>=current.start)])].slice(0,6).sort((a,b)=>a.n-b.n)
  const sources=matches.map(p=>'[PDF '+p.n+'] '+p.text.slice(0,3300)).join('\n')
  return {pages:matches.map(p=>p.n),sources,chapter:current.chapter,title:b.title}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const [, ,book,page,...words]=process.argv
  const place=book?{book:+book,page:+page}:JSON.parse(readFileSync('.private/place.json','utf8'))
  const result=evidence(place,words.join(' '))
  console.log(result.title,result.chapter,'\n'+result.sources)
}