// Okuma süresi kaydının saat, gün ve depolama mantığı. Sahte saat ve depo; tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LIMITS,OTHER,STATS_KEY,createRecorder,dayKey,duration,parseStats,summarize
} from '../app/stats-store.ts'

const key=(n:number)=>'reader-v1-'+n.toString(16).padStart(64,'0')
const A=key(1),B=key(2),SECOND=1000,MINUTE=60*SECOND

function setup(start=new Date(2027,0,15,12,0,0)){
  const saved=new Map<string,string>()
  const state={mono:5000,wall:start.getTime(),full:false,writes:0}
  const storage={
    getItem:(k:string)=>saved.get(k)??null,
    setItem:(k:string,v:string)=>{
      if(state.full)throw Object.assign(Error('dolu'),{name:'QuotaExceededError'})
      state.writes++;saved.set(k,v)
    },
    removeItem:(k:string)=>{saved.delete(k)}
  }
  const make=()=>createRecorder({storage,mono:()=>state.mono,wall:()=>state.wall})
  const advance=(ms:number)=>{state.mono+=ms;state.wall+=ms}
  return {saved,state,storage,make,advance}
}
/** Okur belge açıkken dokunur, sonra `ms` boyunca yalnızca zamanlayıcı çalışır. */
function run(recorder:ReturnType<typeof createRecorder>,advance:(ms:number)=>void,ms:number,at:string|undefined){
  for(let left=ms;left>0;left-=10*SECOND){advance(Math.min(left,10*SECOND));recorder.sample(at)}
}
const total=(recorder:ReturnType<typeof createRecorder>)=>
  Object.values(recorder.view().days).reduce((sum,day)=>sum+Object.values(day).reduce((a,b)=>a+b,0),0)

test('nothing is collected or written before opting in',()=>{
  const {saved,make,advance}=setup(),recorder=make()
  assert.equal(recorder.enabled(),false)
  recorder.activity(A)
  run(recorder,advance,5*MINUTE,A)
  recorder.sample(undefined)
  assert.equal(recorder.flush(),true)
  assert.equal(saved.size,0)
  assert.equal(total(recorder),0)
  assert.equal(recorder.setEnabled(true),true)
  assert.equal(total(recorder),0,'time before opting in is not added afterwards')
})
test('visible reading is counted once and stops when there is no document',()=>{
  const {make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A)
  run(recorder,advance,MINUTE,A)
  // Aynı anda gelen bildirimler süreyi ikinci kez eklemez.
  recorder.sample(A);recorder.sample(A);recorder.activity(A)
  assert.equal(total(recorder),MINUTE)
  recorder.sample(undefined)
  run(recorder,advance,2*MINUTE,undefined)
  assert.equal(total(recorder),MINUTE)
})
test('time belongs to the document that was open during it',()=>{
  const {make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.sample(A)
  advance(8*SECOND);recorder.sample(B)
  advance(4*SECOND);recorder.sample(undefined)
  assert.deepEqual(recorder.view().days['2027-01-15'],{[A]:8*SECOND,[B]:4*SECOND})
})
test('counting stops three minutes after the last interaction and resumes on the next one',()=>{
  const {make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A)
  run(recorder,advance,10*MINUTE,A)
  assert.equal(total(recorder),LIMITS.idle)
  recorder.activity(A)
  assert.equal(total(recorder),LIMITS.idle,'the idle gap is not back-filled')
  run(recorder,advance,30*SECOND,A)
  assert.equal(total(recorder),LIMITS.idle+30*SECOND)
})
test('opening another document resumes counting, returning to the same one does not',()=>{
  const {make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.sample(A)
  run(recorder,advance,5*MINUTE,A)
  recorder.sample(undefined);recorder.sample(A)
  run(recorder,advance,MINUTE,A)
  assert.equal(total(recorder),LIMITS.idle)
  recorder.sample(undefined);recorder.sample(B)
  run(recorder,advance,MINUTE,B)
  assert.equal(total(recorder),LIMITS.idle+MINUTE)
})
test('a long gap between samples is sleep or suspension and is not counted',()=>{
  const {state,make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A)
  advance(10*SECOND);recorder.sample(A)
  advance(LIMITS.gap+1);recorder.sample(A)
  assert.equal(total(recorder),10*SECOND)
  // Duvar saati tek başına değişirse süre değişmez.
  state.wall+=6*60*MINUTE;recorder.sample(A)
  state.wall-=12*60*MINUTE;recorder.sample(A)
  assert.equal(total(recorder),10*SECOND)
  // Geriye giden tekdüze saat eksi süre üretmez.
  state.mono-=MINUTE;recorder.sample(A)
  assert.equal(total(recorder),10*SECOND)
})
test('time across local midnight is split between the two days',()=>{
  const {make,advance}=setup(new Date(2027,0,31,23,59,55)),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A)
  advance(12*SECOND);recorder.sample(undefined)
  assert.deepEqual(recorder.view().days,{'2027-01-31':{[A]:5*SECOND},'2027-02-01':{[A]:7*SECOND}})
})
test('writes are batched and survive a restart once flushed',()=>{
  const {state,make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A)
  const before=state.writes
  run(recorder,advance,LIMITS.flush-10*SECOND,A)
  assert.equal(state.writes,before)
  run(recorder,advance,10*SECOND,A)
  assert.equal(state.writes,before+1)
  advance(10*SECOND);recorder.sample(undefined)
  assert.equal(state.writes,before+1)
  assert.equal(recorder.flush(),true)
  assert.equal(recorder.flush(),true)
  assert.equal(state.writes,before+2)
  assert.equal(total(make()),LIMITS.flush+10*SECOND)
})
test('two recorders on one store add up without overwriting each other',()=>{
  const {make,advance}=setup(),first=make()
  first.setEnabled(true)
  const second=make()
  first.sample(A);advance(5*SECOND);first.sample(undefined)
  second.sample(B);advance(7*SECOND);second.sample(undefined)
  first.flush();second.flush()
  assert.deepEqual(make().view().days['2027-01-15'],{[A]:5*SECOND,[B]:7*SECOND})
})
test('a full store keeps the pending time, reports it and does not retry on every sample',()=>{
  const {state,make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  state.full=true
  recorder.activity(A)
  run(recorder,advance,LIMITS.flush,A)
  assert.equal(recorder.failed(),true)
  assert.equal(total(recorder),LIMITS.flush)
  state.full=false
  const before=state.writes
  run(recorder,advance,10*SECOND,A)
  assert.equal(state.writes,before)
  assert.equal(recorder.flush(),true)
  assert.equal(recorder.failed(),false)
  assert.equal(total(make()),LIMITS.flush+10*SECOND)
})
test('enabling fails honestly when the choice cannot be saved',()=>{
  const {state,saved,make,advance}=setup(),recorder=make()
  state.full=true
  assert.equal(recorder.setEnabled(true),false)
  assert.equal(recorder.enabled(),false)
  recorder.activity(A);run(recorder,advance,MINUTE,A)
  assert.equal(total(recorder),0)
  assert.equal(saved.size,0)
})
test('disabling keeps the history, stops collection, and holds even if it cannot be saved',()=>{
  const {state,make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A);run(recorder,advance,30*SECOND,A)
  assert.equal(recorder.setEnabled(false),true)
  recorder.activity(A);run(recorder,advance,MINUTE,A)
  assert.equal(total(make()),30*SECOND)
  assert.equal(make().enabled(),false)

  recorder.setEnabled(true)
  state.full=true
  assert.equal(recorder.setEnabled(false),false)
  recorder.reload()
  assert.equal(recorder.enabled(),false)
  recorder.activity(A);run(recorder,advance,MINUTE,A)
  assert.equal(total(recorder),30*SECOND)
})
test('clearing drops stored and pending time, in every recorder, and keeps the choice',()=>{
  const {make,advance}=setup(),first=make()
  first.setEnabled(true)
  first.activity(A);run(first,advance,30*SECOND,A);first.flush()
  const other=make()
  other.activity(A);run(other,advance,20*SECOND,A)
  assert.equal(first.clear(),true)
  assert.equal(total(first),0)
  assert.equal(first.enabled(),true)
  other.flush()
  assert.equal(total(make()),0,'time gathered before the clear does not come back')
  other.sample(A);advance(10*SECOND);other.sample(undefined)
  other.flush()
  assert.equal(total(make()),10*SECOND)
})
test('clearing a full store removes the record and turns collection off',()=>{
  const {state,saved,make,advance}=setup(),recorder=make()
  recorder.setEnabled(true)
  recorder.activity(A);run(recorder,advance,MINUTE,A)
  state.full=true
  assert.equal(recorder.clear(),true)
  assert.equal(saved.has(STATS_KEY),false)
  assert.equal(recorder.enabled(),false)
})
test('turning the switch off elsewhere drops the pending time',()=>{
  const {make,advance}=setup(),first=make()
  first.setEnabled(true)
  first.activity(A);advance(10*SECOND);first.sample(A)
  make().setEnabled(false)
  first.reload()
  assert.equal(first.enabled(),false)
  advance(10*SECOND);first.sample(A)
  assert.equal(total(first),0)
})
test('unreadable or hostile data is a disabled, empty record',()=>{
  const empty={v:1,on:false,cleared:0,days:{}}
  for(const raw of [null,'','{','null','7','[]','{"days":7,"on":"yes"}'])assert.deepEqual(parseStats(raw),empty)
  const parsed=parseStats(JSON.stringify({on:true,cleared:-4,days:{
    '2027-01-15':{[A]:500.6,[B]:-1,'reader-tone':5,[OTHER]:9e12,extra:'x'},
    'not a day':{[A]:5},'2027-01-14':{},'2027-01-13':null
  }}))
  assert.deepEqual(parsed,{v:1,on:true,cleared:0,days:{'2027-01-15':{[A]:501,[OTHER]:86_400_000}}})
})
test('history is bounded by days and by documents per day',()=>{
  const {saved,make,advance}=setup(),old=new Date(2027,0,15)
  const day=(back:number)=>dayKey(new Date(old.getFullYear(),old.getMonth(),old.getDate()-back))
  saved.set(STATS_KEY,JSON.stringify({v:1,on:true,cleared:0,days:{
    [day(LIMITS.days-1)]:{[A]:MINUTE},[day(LIMITS.days)]:{[A]:MINUTE},
    [day(0)]:Object.fromEntries(Array.from({length:LIMITS.books},(_,n)=>[key(100+n),SECOND]))
  }}))
  const recorder=make()
  recorder.activity(B);advance(10*SECOND);recorder.sample(undefined)
  recorder.flush()
  const stored=parseStats(saved.get(STATS_KEY)!).days
  assert.deepEqual(Object.keys(stored).sort(),[day(LIMITS.days-1),day(0)])
  assert.equal(Object.keys(stored[day(0)]).filter(k=>k!==OTHER).length,LIMITS.books)
  assert.equal(stored[day(0)][OTHER],10*SECOND)
})
test('the summary covers today, seven local days, days read and documents',()=>{
  const now=new Date(2027,0,3,9).getTime()
  const summary=summarize({
    '2027-01-03':{[A]:2*MINUTE},
    '2027-01-01':{[A]:MINUTE,[B]:10*MINUTE},
    '2026-12-28':{[B]:59*SECOND},
    '2026-12-27':{[A]:5*MINUTE}
  },now)
  assert.equal(summary.today,2*MINUTE)
  assert.deepEqual(summary.week.map(d=>d.date),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'])
  assert.equal(summary.weekTotal,13*MINUTE+59*SECOND)
  assert.equal(summary.daysRead,3,'a day under one minute is not counted as read')
  assert.deepEqual(summary.books,[{key:B,ms:10*MINUTE+59*SECOND},{key:A,ms:8*MINUTE}])
})
test('durations are written in Turkish without rounding up',()=>{
  assert.equal(duration(0),'0 dk')
  assert.equal(duration(59*SECOND),'1 dk’dan az')
  assert.equal(duration(2*MINUTE-1),'1 dk')
  assert.equal(duration(60*MINUTE),'1 sa')
  assert.equal(duration(125*MINUTE),'2 sa 5 dk')
})
