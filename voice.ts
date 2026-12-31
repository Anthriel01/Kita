import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import type {Place} from './app/core.ts'

// The program is constant. Page text reaches the synthesizer through standard input only.
const speech=String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
$m=New-Object System.IO.MemoryStream
try {
  $voice=$s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1
  if (-not $voice) {throw 'English voice missing'}
  $s.SelectVoice($voice.VoiceInfo.Name)
  $s.SetOutputToWaveStream($m)
  $s.Speak([Console]::In.ReadToEnd())
  $s.SetOutputToNull()
  $bytes=$m.ToArray()
  [Console]::OpenStandardOutput().Write($bytes,0,$bytes.Length)
} finally { $m.Dispose(); $s.Dispose() }
`
export function narrate(place:Place):Promise<Buffer>{
  const line=readFileSync('.private/'+place.book+'.txt','utf8').split(/\r?\n/).find(x=>x.startsWith(place.page+'|'))
  const text=line?.slice(line.indexOf('|')+1).trim()
  if(!text)throw Error('Sayfa metni yok.')
  return new Promise((resolve,reject)=>{
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',speech],{windowsHide:true,timeout:25000})
    const chunks:Buffer[]=[]
    child.stdout.on('data',c=>chunks.push(c))
    child.on('error',reject)
    child.stdin.on('error',reject)
    child.on('close',code=>{
      const data=Buffer.concat(chunks)
      if(code!==0||data.subarray(0,4).toString()!=='RIFF')reject(Error('Ses oluşturulamadı.'))
      else resolve(data)
    })
    child.stdin.end(text,'utf8')
  })
}