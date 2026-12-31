import {chromium} from 'playwright-core'
import {makeServer} from '../server.ts'
import {player} from '../player.ts'
import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {once} from 'node:events'
import {strict as assert} from 'node:assert'
import type {Music,Track} from '../app/core.ts'
const music:Music=JSON.parse(readFileSync('assets/music.json','utf8'))
const tracks=Object.values(music).flatMap(g=>g.tracks)
let t:Track|undefined,playing=false,plays=0,repeat='off'
const mock=player(async(cmd,arg)=>{
  if(cmd==='play-uri'){t=tracks.find(x=>x.uri===arg);playing=true;plays++}
  if(cmd==='pause')playing=false
  if(cmd==='play')playing=true
  if(cmd==='repeat')repeat=arg
  return [playing?'playing':'paused',t?.title,t?.artist,'',0,10000,70,'off',repeat].join('\t')
},async()=>{})
mkdirSync('.private',{recursive:true})
const server=makeServer(mock,'.private/test.local.json',async(p,q)=>({answer:q+' · '+p.page,pages:[p.page]}))
server.listen(0,'127.0.0.1')
await once(server,'listening')
const addr=server.address()
if(!addr||typeof addr==='string')throw Error()
const url='http://127.0.0.1:'+addr.port
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  for(const [width,height] of [[1280,820],[375,760],[320,640]]){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?'reduce':'no-preference'})
    const errors:string[]=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
    page.setDefaultTimeout(4000)
    await page.goto(url)
    await page.waitForSelector('#shelf img')
    await page.waitForSelector('#toggle svg')
    await page.screenshot({path:'.private/ui-'+width+'.png',fullPage:true})
    const click=async(id:string)=>page.locator('#'+id).click()
    const ready=()=>page.waitForFunction(()=>document.querySelector('#connection')?.textContent?.includes('Çalıyor'))
    if(width===1280 && process.platform==='win32' && existsSync('.private/1.txt')){
      const playback=page.waitForResponse(r=>r.url().endsWith('/voice'))
      await click('read')
      assert.equal((await playback).status(),200)
      await page.waitForFunction(()=>document.querySelector('#read')?.getAttribute('aria-pressed')==='true')
      await click('read')
      assert.equal(await page.getAttribute('#read','aria-pressed'),'false')
    }
    await click('books')
    assert.equal(await page.locator('#library .row').count(),8)
    await page.locator('#library .row').nth(5).click()
    await ready()
    const before=plays
    await click('forward')
    assert.equal(plays,before)
    assert.equal(await page.inputValue('#page'),'6')
    await page.locator('#page').fill('378')
    await page.locator('#page').press('Enter')
    await ready()
    await page.screenshot({path:'.private/long-'+width+'.png',fullPage:true})
    await click('list')
    await page.screenshot({path:'.private/list-'+width+'.png',fullPage:true,animations:'disabled'})
    await click('swap')
    await page.locator('#rows .row').last().click()
    await ready()
    const selected=await page.textContent('#track')
    await click('prev');await ready()
    await click('next');await ready()
    assert.equal(await page.textContent('#track'),selected)
    await click('toggle')
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Duraklatıldı')
    assert.equal(repeat,'off')
    await click('ask')
    await page.fill('#prompt','Soru')
    await click('send')
    await page.getByText('Soru · 378').waitFor()
    await page.keyboard.press('Escape')
    await click('list')
    await page.locator('#rows .row').first().click()
    await ready()
    assert.equal(await page.inputValue('#page'),'5')
    await click('next')
    await ready()
    await click('prev')
    await ready()
    assert.equal(await page.inputValue('#page'),'5')
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    assert.deepEqual(errors,[])
    console.log(width,'ok')
    await page.close()
  }
} finally {await browser.close();server.close()}
