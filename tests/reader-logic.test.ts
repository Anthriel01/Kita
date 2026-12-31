// Okuyucunun arama ve yerel kayıt mantığı. Tarayıcı gerektirmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {findIn,fold,matcher} from '../app/reader-text.ts'
import {cleanNote,packProgress,parseProgress,NOTE_LIMIT,TAG_LIMIT} from '../app/reader-store.ts'

test('Turkish folding keeps lengths and separates dotted from dotless i',()=>{
  const text='İnce IŞIK ılık İz'
  assert.equal(fold(text),'ince ışık ılık iz')
  assert.equal(fold(text).length,text.length)
  assert.equal(findIn(text,matcher('ince')!)?.hit,'İnce')
  assert.equal(findIn(text,matcher('IŞIK')!)?.hit,'IŞIK')
  assert.equal(findIn(text,matcher('ışik')!),undefined)
})
test('document matches cross line breaks, treat regex characters literally and count every hit',()=>{
  const found=findIn('Kara\n  Orman yolu. kara orman! (kim?)',matcher('kara orman')!)
  assert.equal(found?.count,2)
  assert.equal(found?.hit,'Kara Orman')
  assert.equal(findIn('a (kim?) b',matcher('(kim?)')!)?.count,1)
  assert.equal(findIn('kim',matcher('k.m')!),undefined)
  assert.equal(matcher('  \n '),undefined)
  const long=findIn('a'.repeat(100)+' hedef '+'b'.repeat(100),matcher('hedef')!)!
  assert(long.before.startsWith('…')&&long.after.endsWith('…'))
  assert(long.before.length<=41&&long.after.length<=71)
})
test('1.1.0 progress keeps its bookmarks and unreadable data does not throw',()=>{
  assert.deepEqual(parseProgress('{"index":2,"scroll":0.5,"marks":[4,1,4,-1,"x",2.5]}'),{index:2,scroll:0.5,marks:[1,4],notes:{}})
  for(const raw of [null,'','{','null','7','{"marks":{}}'])assert.deepEqual(parseProgress(raw),{index:0,scroll:0,marks:[],notes:{}})
})
test('notes are bounded, never lose their bookmark and context alone is not a note',()=>{
  const context={book:'Kitap',chapter:'Bölüm',mood:'Yol'}
  assert.equal(cleanNote({note:'  ',context}),undefined)
  const note=cleanNote({note:'n'.repeat(900),tag:'e'.repeat(90),track:{title:'Parça',artist:'Kişi',uri:'x'},context,extra:1})!
  assert.equal(note.note!.length,NOTE_LIMIT)
  assert.equal(note.tag!.length,TAG_LIMIT)
  assert.deepEqual(note.track,{title:'Parça',artist:'Kişi'})
  assert.deepEqual(note.context,context)
  assert.deepEqual(parseProgress('{"marks":[],"notes":{"3":{"tag":"Geralt"},"x":{"note":"a"},"5":{}}}').marks,[3])
})
test('forgetting the position keeps notes and only an empty record is removed',()=>{
  const notes={3:{note:'kalsın'}}
  const kept=parseProgress(packProgress(undefined,[3],notes)!)
  assert.deepEqual(kept,{index:0,scroll:0,marks:[3],notes})
  assert.equal(packProgress(undefined,[],{}),undefined)
  // Without notes the record has the 1.1.0 shape.
  assert.equal(packProgress({index:1,scroll:0},[1],{}),'{"index":1,"scroll":0,"marks":[1]}')
})
