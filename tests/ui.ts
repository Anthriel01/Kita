import {chromium} from 'playwright-core'
import {makeServer} from '../server.ts'
import {player} from '../player.ts'
import {readFileSync,mkdirSync,existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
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
// The published setup: no chat extension, covers or local artwork.
const temporary=mkdtempSync(join(tmpdir(),'kita-ui-'))
const published=makeServer(mock,join(temporary,'place.json'))
published.listen(0,'127.0.0.1')
await once(published,'listening')
const publishedAddr=published.address()
if(!publishedAddr||typeof publishedAddr==='string')throw Error()
const publishedUrl='http://127.0.0.1:'+publishedAddr.port
const roman=['I','II','III','IV','V','VI','VII','VIII']
const symbols:Record<string,string>={base:'book-open',witcher:'swords',gothic:'castle',quest:'compass',forest:'trees',noir:'search',coast:'waves',paper:'scroll'}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  for(const [width,height] of [[1280,820],[375,760],[320,640]]){
    const page=await browser.newPage({viewport:{width,height},reducedMotion:width===320?'reduce':'no-preference'})
    const errors:string[]=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
    page.setDefaultTimeout(4000)
    await page.goto(url)
    await page.waitForSelector('#shelf img, #shelf .volume-mark')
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
  {
    // Desktop settings: pace, offset, themes, another track and position sync.
    const page=await browser.newPage({viewport:{width:375,height:760}})
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(4000)
    await page.goto(url)
    await page.waitForSelector('#toggle svg')
    const theme=()=>page.evaluate(()=>document.documentElement.dataset.theme)
    const open=async()=>{await page.click('#options');await page.waitForSelector('#settings:not([hidden])')}
    const save=async()=>{await page.click('#apply');await page.waitForFunction(()=>!document.querySelector<HTMLDialogElement>('#panel')!.open)}
    assert.equal(await theme(),'witcher')
    assert.equal(await page.textContent('#paceText'),'Elle ilerle')
    await open()
    assert.equal(await page.locator('#service').isVisible(),true)
    assert.equal(await page.locator('#remote').isVisible(),false)
    assert.equal(await page.locator('#themes button').count(),8)
    assert.equal(await page.locator('#seconds').isDisabled(),true)
    const looks=new Set<string>()
    for(const key of ['base','witcher','gothic','quest','forest','noir','coast','paper']){
      await page.click('#themes [data-theme='+key+']')
      assert.equal(await theme(),key)
      assert.equal(await page.locator('#themes [aria-current=true]').getAttribute('data-theme'),key)
      looks.add(await page.evaluate(()=>{const c=getComputedStyle(document.body),h=getComputedStyle(document.documentElement);return [c.backgroundColor,c.color,h.backgroundColor,c.fontFamily].join()}))
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    assert(looks.size>=7,'themes look alike: '+looks.size)
    await page.click('#close')
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='witcher')
    await open()
    await page.check('#auto')
    await page.fill('#seconds','29')
    await page.click('#apply')
    assert.equal(await page.evaluate(()=>document.querySelector<HTMLDialogElement>('#panel')!.open),true)
    await page.fill('#seconds','60')
    await page.fill('#offset','10')
    await page.check('#perBook')
    await page.click('#themes [data-theme=noir]')
    await save()
    assert.equal(await page.textContent('#paceText'),'1:00 / sayfa')
    assert.equal(await page.inputValue('#page'),'16')
    await page.reload()
    await page.waitForSelector('#toggle svg')
    assert.equal(await theme(),'noir')
    assert.equal(await page.textContent('#paceText'),'1:00 / sayfa')
    await page.click('#books')
    await page.locator('#library .row').nth(1).click()
    assert.equal(await theme(),'witcher')
    await page.waitForFunction(()=>/kaldı/.test(document.querySelector('#paceText')!.textContent!))
    const first=await page.textContent('#track')
    await page.click('#another')
    await page.waitForFunction(old=>document.querySelector('#track')!.textContent!==old,first)
    const extras=tracks.filter(x=>x.extra).map(x=>x.title)
    for(let i=0;i<8;i++){
      assert(!extras.includes((await page.textContent('#track'))!))
      await page.click('#another')
    }
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent?.includes('Çalıyor'))
    // A page turned by the server is shown and remembered.
    await page.route('**/status',async r=>{
      const s=await (await r.fetch()).json()
      await r.fulfill({json:{...s,place:{...s.place,page:s.place.page+1},remaining:42}})
    })
    const n=Number(await page.inputValue('#page'))
    await page.waitForFunction(v=>document.querySelector<HTMLInputElement>('#page')!.value===v,String(n+1))
    assert.equal(await page.textContent('#paceText'),'0:42 kaldı')
    assert.equal(await page.evaluate(()=>localStorage.getItem('page-2')),String(n+1))
    await page.unroute('**/status')
    // A pace saved while paused survives the next status polls.
    await page.click('#toggle')
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Duraklatıldı')
    await open();await page.fill('#seconds','120');await save()
    for(let i=0;i<2;i++)await page.waitForResponse(r=>r.url().endsWith('/status'))
    await page.waitForTimeout(100)
    assert.equal(await page.textContent('#paceText'),'2:00 / sayfa')
    await open();await page.uncheck('#auto');await save()
    assert.equal(await page.textContent('#paceText'),'Elle ilerle')
    assert.deepEqual(errors,[])
    console.log('settings ok')
    await page.close()
  }
  {
    // Phone link mode: independent timer with a stubbed native plugin, no music app involved.
    const page=await browser.newPage({viewport:{width:375,height:760}})
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(4000)
    await page.clock.install()
    await page.addInitScript(()=>{
      const info=async()=>({id:'test',redirect:'test://',fingerprint:'00',configured:false,installed:false})
      const opened:object[]=[]
      Object.assign(window,{opened,Capacitor:{isNativePlatform:()=>true,Plugins:{Reading:{info,setup:info,forget:info,
        open:async(d:object)=>{opened.push(d);return {manual:true}},status:async()=>({state:'idle'}),pause:async()=>({state:'idle'}),play:async()=>{throw Error('play in link mode')}}}}})
    })
    await page.route('**/library.json',async r=>r.fulfill({response:await page.request.get(url+'/library')}))
    await page.goto(url)
    await page.waitForSelector('#toggle svg')
    assert.equal(await page.locator('#read').isVisible(),false)
    assert.equal(await page.locator('#ask').isVisible(),false)
    await page.click('#source')
    assert.deepEqual(await page.locator('#service option').evaluateAll(o=>o.map(x=>(x as HTMLOptionElement).value)),['spotify','link','youtube','myt'])
    assert.equal(await page.inputValue('#service'),'link')
    assert.equal(await page.locator('#remote').isVisible(),false)
    assert.equal(await page.textContent('#shelf .volume-mark'),'I')
    await page.selectOption('#service','spotify')
    assert.equal(await page.locator('#remote').isVisible(),true)
    await page.selectOption('#service','youtube')
    assert.equal(await page.locator('#remote').isVisible(),false)
    await page.check('#auto');await page.fill('#seconds','30')
    await page.click('#apply')
    await page.waitForFunction(()=>document.querySelector('#provider')?.textContent==='YouTube Music')
    assert.equal(await page.inputValue('#page'),'6')
    await page.clock.runFor(40_000)
    assert.equal(await page.inputValue('#page'),'6')
    await page.click('#timerOnly')
    assert.equal(await page.textContent('#timerOnly'),'Sayacı durdur')
    await page.clock.runFor(20_000)
    await page.click('#timerOnly')
    await page.clock.runFor(60_000)
    assert.equal(await page.inputValue('#page'),'6')
    await page.click('#timerOnly')
    await page.clock.runFor(12_000)
    assert.equal(await page.inputValue('#page'),'7')
    await page.clock.runFor(30_000)
    assert.equal(await page.inputValue('#page'),'8')
    await page.locator('#page').fill('252');await page.locator('#page').press('Enter')
    await page.clock.runFor(32_000)
    assert.equal(await page.inputValue('#page'),'252')
    assert.equal(await page.textContent('#timerOnly'),'Sayacı başlat')
    await page.click('#toggle')
    await page.waitForFunction(()=>(window as unknown as {opened:unknown[]}).opened.length===1)
    assert.deepEqual(errors,[])
    console.log('phone timer ok')
    await page.close()
  }
  {
    // Published desktop: music links from settings, no chat, numerals instead of missing covers, illustrated themes.
    const context=await browser.newContext({viewport:{width:1280,height:820}})
    const page=await context.newPage()
    const errors:string[]=[],posts:string[]=[],requested:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>{const p=new URL(r.url()).pathname;requested.push(p);if(r.method()==='POST')posts.push(p)})
    page.setDefaultTimeout(4000)
    // Nothing may leave this computer, opened links are only recorded.
    await context.route(u=>u.hostname!=='127.0.0.1',r=>r.abort())
    await page.addInitScript(()=>{
      const links:unknown[][]=[]
      Object.assign(window,{links,open:(...a:unknown[])=>{links.push(a);return null}})
    })
    const links=()=>page.evaluate(()=>(window as unknown as {links:string[][]}).links)
    await page.route('**/cover/*',r=>r.fulfill({status:404}))
    await page.route('**/library',async r=>{
      const response=await r.fetch(),data=await response.json()
      assert.equal(data.chat,false)
      await r.fulfill({response,json:{...data,localArt:false}})
    })
    await page.goto(publishedUrl)
    await page.waitForSelector('#toggle svg')
    assert.equal(await page.locator('#ask').isVisible(),false)
    assert.equal(await page.locator('#read').isVisible(),true)
    await page.waitForSelector('#shelf .volume-mark')
    await page.click('#books')
    await page.waitForFunction(()=>document.querySelectorAll('#library .volume-mark').length===8)
    assert.deepEqual(await page.locator('#library .volume-mark').allTextContents(),roman)
    await page.click('#close')

    const choose=async(value:string,label:string)=>{
      await page.click('#source')
      await page.selectOption('#service',value)
      assert.equal(await page.locator('#remote').isVisible(),false)
      await page.click('#apply')
      await page.waitForFunction(v=>document.querySelector('#provider')?.textContent===v,label)
    }
    const shown=async()=>{
      const title=await page.textContent('#track'),artist=await page.textContent('#artist')
      const found=tracks.find(x=>x.title===title&&x.artist===artist)
      assert(found,'unknown track '+title);return found
    }
    assert.equal(await page.textContent('#provider'),'Spotifast')
    await page.click('#source')
    assert.deepEqual(await page.locator('#service option').evaluateAll(o=>o.map(x=>(x as HTMLOptionElement).value)),['desktop','link','youtube'])
    assert.equal(await page.inputValue('#service'),'desktop')
    await page.click('#close')
    await page.click('#toggle')
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Spotifast · Çalıyor')
    assert.equal(playing,true)
    // Leaving Spotifast pauses it, then the page never controls it again.
    await choose('link','Spotify')
    assert.equal(playing,false)
    const count=plays
    posts.length=0
    assert.equal(await page.getAttribute('#toggle','aria-label'),'Spotify ile aç')
    assert.deepEqual(await links(),[])
    await page.click('#toggle')
    let song=await shown()
    assert.deepEqual(await links(),[['https://open.spotify.com/track/'+song.uri.split(':')[2],'_blank','noopener,noreferrer']])
    await page.click('#another')
    const other=await shown()
    assert.notEqual(other.uri,song.uri)
    await page.click('#toggle')
    assert.equal((await links())[1][0],'https://open.spotify.com/track/'+other.uri.split(':')[2])
    const bookmark=page.waitForResponse(r=>r.url().endsWith('/bookmark'))
    await page.click('#next')
    assert.equal((await bookmark).status(),200)
    assert.equal((await links()).length,2)
    await page.reload()
    await page.waitForSelector('#toggle svg')
    assert.equal(await page.textContent('#provider'),'Spotify')
    await choose('youtube','YouTube Music')
    assert.equal(await page.getAttribute('#toggle','aria-label'),'YouTube Music ile aç')
    await page.click('#toggle')
    song=await shown()
    const search=new URL((await links())[0][0])
    assert.equal(search.origin+search.pathname,'https://music.youtube.com/search')
    assert.equal(search.searchParams.get('q'),song.title+' '+song.artist)
    assert.deepEqual([...new Set(posts)],['/bookmark'])
    assert.equal(plays,count);assert.equal(playing,false)
    await choose('desktop','Spotifast')
    await page.click('#toggle')
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Spotifast · Çalıyor')
    // The reload returned to the first song, so it resumes instead of starting over.
    assert.equal(plays,count);assert.equal(playing,true)
    await page.click('#toggle')
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Duraklatıldı')

    await page.click('#options')
    for(const [key,name] of Object.entries(symbols)){
      const button=page.locator('#themes [data-theme='+key+']')
      await button.click()
      assert.equal(await button.locator('svg.lucide-'+name).isVisible(),true,key+' button')
      const image='/theme/'+(key==='witcher'?'keep':key)+'.jpg'
      for(const target of ['.landscape','#themes [data-theme='+key+']']){
        const background=await page.locator(target).evaluate(e=>getComputedStyle(e).backgroundImage)
        assert(background.includes(image),key+' '+target+': '+background)
      }
      assert(await page.evaluate(async src=>{const i=new Image();i.src=src;await i.decode();return i.naturalWidth>=800},image),image)
      // The header shows a single symbol. Without local art Witcher keeps the book.
      const header=page.locator('.brand svg').filter({visible:true})
      await page.waitForFunction(()=>document.querySelectorAll('.brand svg.theme-symbol').length===1)
      assert.equal(await header.count(),1,key+' header')
      assert.match((await header.getAttribute('class'))!,new RegExp('lucide-'+(key==='witcher'?'book-open':name)+'( |$)'))
    }
    await page.click('#close')
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='witcher')
    assert.equal(await page.locator('#motif svg').isVisible(),true)
    assert.equal(await page.locator('.blades img').filter({visible:true}).count(),0)
    assert.equal(await page.locator('i[data-lucide]').count(),0)
    assert.deepEqual(requested.filter(p=>p.startsWith('/theme/')&&!p.endsWith('.jpg')),[])
    // A source that exists only on the phone falls back to Spotifast.
    await page.evaluate(()=>localStorage.setItem('provider','myt'))
    await page.reload()
    await page.waitForSelector('#toggle svg')
    assert.equal(await page.textContent('#provider'),'Spotifast')
    assert.deepEqual(errors,[])
    console.log('published desktop ok')
    await context.close()
  }
  {
    // First Android launch: Spotify link opens through the native plugin, volumes are numerals.
    const context=await browser.newContext({viewport:{width:375,height:760}})
    const page=await context.newPage()
    const errors:string[]=[],requested:string[]=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('request',r=>requested.push(new URL(r.url()).pathname))
    page.setDefaultTimeout(4000)
    await context.route(u=>u.hostname!=='127.0.0.1',r=>r.abort())
    await page.addInitScript(()=>{
      const info=async()=>({id:'test',redirect:'test://',fingerprint:'00',configured:false,installed:false})
      const opened:object[]=[],refuse=async()=>{throw Error('App Remote used in link mode')}
      Object.assign(window,{opened,Capacitor:{isNativePlatform:()=>true,Plugins:{Reading:{info,setup:info,forget:info,
        open:async(d:object)=>{opened.push(d)},status:refuse,pause:refuse,play:refuse}}}})
    })
    await page.route('**/library.json',async r=>r.fulfill({response:await page.request.get(publishedUrl+'/library')}))
    const opened=()=>page.evaluate(()=>(window as unknown as {opened:{provider:string,uri:string,query:string}[]}).opened)
    for(const stored of [null,'desktop']){
      if(stored)await page.evaluate(v=>localStorage.setItem('provider',v),stored)
      await page.goto(publishedUrl)
      await page.waitForSelector('#toggle svg')
      assert.equal(await page.textContent('#provider'),'Spotify')
      assert.equal(await page.getAttribute('#toggle','aria-label'),'Spotify ile aç')
      await page.click('#toggle')
      const [call,...rest]=await opened(),title=await page.textContent('#track'),artist=await page.textContent('#artist')
      assert.deepEqual(rest,[])
      assert.deepEqual(call,{provider:'spotify',uri:tracks.find(x=>x.title===title&&x.artist===artist)?.uri,query:title+' '+artist})
      assert.equal(await page.textContent('#error'),'')
    }
    assert.equal(await page.locator('#ask').isVisible(),false)
    await page.click('#books')
    assert.deepEqual(await page.locator('#library .volume-mark').allTextContents(),roman)
    assert.equal(await page.locator('#library img, #shelf img').count(),0)
    await page.locator('#library .row').nth(7).click()
    assert.equal(await page.textContent('#shelf .volume-mark'),'VIII')
    await page.click('#source')
    await page.selectOption('#service','myt')
    await page.click('#apply')
    await page.waitForFunction(()=>document.querySelector('#provider')?.textContent==='MYT Müzik')
    await page.click('#toggle')
    assert.equal((await opened()).at(-1)?.provider,'myt')
    // Only files packaged in the APK are requested.
    const packaged=/^\/(|style\.css|themes\.css|icons\.js|(main|core|platform|sequence)\.ts|library\.json|theme\/\w+\.jpg|favicon\.ico)$/
    assert.deepEqual(requested.filter(p=>!packaged.test(p)),[])
    assert.deepEqual(errors,[])
    console.log('first Android launch ok')
    // Switching away while App Remote is starting must stop it. A stale paused
    // position must never overwrite a later bookmark saved in link mode.
    await page.evaluate(()=>{
      const w=window as any
      w.stops=0
      Object.assign(w.Capacitor.Plugins.Reading,{
        play:async()=>({state:'starting'}),
        pause:async()=>{w.stops++;return {state:'paused'}},
        status:async()=>{w.checked=true;return {state:'paused',place:{book:1,page:10}}}
      })
    })
    const change=async(source:string)=>{
      await page.click('#source')
      await page.selectOption('#service',source)
      await page.click('#apply')
      await page.waitForFunction(s=>localStorage.getItem('provider')===s,source)
    }
    await change('spotify')
    await page.click('#toggle')
    await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='Bağlanıyor…')
    await change('link')
    assert.equal(await page.evaluate(()=>(window as any).stops),1)
    await page.fill('#page','50');await page.press('#page','Enter')
    await page.evaluate(()=>{(window as any).checked=false})
    await change('spotify')
    await page.waitForFunction(()=>(window as any).checked===true)
    assert.equal(await page.inputValue('#page'),'50')
    assert.equal(await page.textContent('#shelf .volume-mark'),'VIII')
    assert.equal(await page.evaluate(()=>localStorage.getItem('page-8')),'50')
    console.log('source handoff ok')
    await context.close()
  }
} finally {await browser.close();server.close();published.close();rmSync(temporary,{recursive:true,force:true})}
