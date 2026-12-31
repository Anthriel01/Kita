import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {once} from 'node:events'
import {locate,selectTrack,type Library} from '../app/core.ts'
import {player} from '../player.ts'
import {makeServer} from '../server.ts'
import {evidence} from '../tools/find.ts'
const asset=(k:string)=>JSON.parse(readFileSync('assets/'+k+'.json','utf8'))
const lib:Library={books:asset('books'),music:asset('music'),scenes:asset('scenes')}
test('one scene per story page, ordered playlist matches all TOC and scene starts',()=>{
  const list=readFileSync('referans/playlist.tsv','utf8').trim().split(/\r?\n/).slice(1)
  assert.equal(list.length,526)
  assert.equal(lib.scenes.length,list.length)
  let pages=0
  for(const b of lib.books){
    for(const [,,page] of b.toc)assert.equal(locate(lib.scenes,{book:b.id,page})?.start,page)
    for(let page=1;page<=b.pages;page++){
      const place={book:b.id,page}
      const entries=lib.scenes.filter(s=>s.book===b.id&&s.start<=page&&s.end>=page)
      if(page<b.start||page>b.end){assert.equal(entries.length,0);continue}
      assert.equal(entries.length,1)
      const t=selectTrack(lib,place)
      assert(!t.extra)
      assert(list[lib.scenes.indexOf(entries[0])].endsWith(t.uri))
      pages++
    }
  }
  assert.equal(pages,2633)
  for(const group of Object.values(lib.music))for(const t of group.tracks)assert.match(t.uri,/^spotify:track:[A-Za-z0-9]{22}$/)
})
test('reading context never passes selected page',{skip:!existsSync('.private/1.txt')},()=>{
  for(const b of lib.books)for(const page of [b.start,b.start+4,b.end]){
    const result=evidence({book:b.id,page},'Geralt Ciri')
    assert(result.pages.includes(page))
    assert(result.pages.length<=6&&result.pages.every(n=>n<=page))
  }
  assert(!evidence({book:1,page:7},'Ostrit').sources.includes('[PDF 8]'))
})
test('transport disables single-track repetition during a scene and leaves unrelated playback alone',async()=>{
  const t=selectTrack(lib,{book:1,page:6})
  let title='',playing=false,repeat='context'
  const calls:string[]=[]
  const p=player(async(cmd,arg)=>{
    if(cmd!=='now-playing')calls.push(cmd)
    if(cmd==='play-uri'){assert.equal(arg,t.uri);title=t.title;playing=true}
    if(cmd==='repeat')repeat=arg
    if(cmd==='play')playing=true
    if(cmd==='pause')playing=false
    return [playing?'playing':'paused',title,t.artist,'',22,3333,10,'off',repeat].join('\t')
  },async()=>{})
  await p.play(t);await p.play(t)
  assert.deepEqual(calls,['play-uri','repeat'])
  await p.pause();assert.equal(repeat,'context')
  await p.play(t);title='Another song'
  await p.pause();assert.equal(playing,true)
})
test('server rejects wrong origin, private files, out-of-range pages and unlisted tracks',async()=>{
  const server=makeServer()
  server.listen(0,'127.0.0.1');await once(server,'listening')
  try{
    const address=server.address()
    assert(address&&typeof address==='object')
    const url='http://127.0.0.1:'+address.port
    const post=(body:object,origin=url)=>fetch(url+'/play',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
    assert.equal((await post({book:1,page:6},'https://example.org')).status,403)
    assert.equal((await post({book:1,page:6,choice:1234})).status,400)
    assert.equal((await post({book:7,page:513})).status,400)
    assert.equal((await fetch(url+'/.private/1.txt')).status,404)
    assert.equal((await fetch(url+'/referans/checkpoint.md')).status,404)
  }finally{server.close()}
})