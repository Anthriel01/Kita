import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import type {Track} from './app/core.ts'
const exec=promisify(execFile)
const binary=process.env.SPOTIFAST_PATH || join(process.env.LOCALAPPDATA || '', 'Programs','Spotifast','spotifast.exe')
export async function cli(...args:string[]){
  const {stdout}=await exec(binary,args,{windowsHide:true,timeout:8000,encoding:'utf8'})
  return stdout.trimEnd()
}
export function parseState(output:string){
  const [state,title,artist,,position,duration,,,repeat]=output.split('\t')
  return {state,title,artist,position:Number(position)||0,duration:Number(duration)||0,repeat}
}
const clean=(s:string)=>s?.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
export function player(run=cli, delay=()=>new Promise(r=>setTimeout(r,350))){
  let current:Track|undefined, oldRepeat:string|undefined
  const read=async()=>parseState(await run('now-playing','--raw'))
  const matches=(s:ReturnType<typeof parseState>,t?:Track)=>Boolean(t && clean(s.title)===clean(t.title) && clean(s.artist)?.includes(clean(t.artist.split(',')[0])))
  async function status(){
    const s=await read()
    return {...s,uri:matches(s,current)?current?.uri:null}
  }
  async function pause(){
    const state=await status()
    if(state.uri){
      if(state.state==='playing')await run('pause')
      if(oldRepeat && state.repeat==='track') await run('repeat',oldRepeat)
    }
    oldRepeat=undefined
    return status()
  }
  async function play(t:Track){
    if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(t.uri))throw Error('Parça adresi geçersiz.')
    const before=await status()
    if(!before.uri)oldRepeat=undefined
    if(before.uri!==t.uri)await run('play-uri',t.uri)
    else if(before.state!=='playing')await run('play')
    for(let i=0;i<12;i++){
      await delay()
      const s=await read()
      if(matches(s,t) && s.state==='playing'){
        current=t
        if(s.repeat!=='track'){
          if(['off','context'].includes(before.repeat)) oldRepeat??=before.repeat
          await run('repeat','track')
        }
        return {...s,uri:t.uri}
      }
    }
    throw Error('Spotifast parçayı doğrulamadı. Aygıtı kontrol et veya başka parça seç.')
  }
  return {play,pause,status}
}