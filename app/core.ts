export type Book = {id:number,title:string,file:string,pages:number,start:number,end:number,toc:[number,string,number][]}
export type Track = {title:string,artist:string,uri:string,extra:boolean}
export type Music = Record<string,{name:string,tracks:Track[]}>
export type Scene = {book:number,start:number,end:number,chapter:string,mood:string,track:number}
export type Library = {books:Book[],scenes:Scene[],music:Music}
export type Place = {book:number,page:number}

export function locate(scenes:Scene[], place:Place) {
  return scenes.find(s => s.book===place.book && s.start<=place.page && place.page<=s.end)
}

export function selectTrack(lib:Library, place:Place, choice?:number) {
  const scene = locate(lib.scenes,place)
  if (!scene) throw Error('Bu sayfa hikâye aralığının dışında.')
  const tracks=lib.music[scene.mood].tracks
  const index=choice??scene.track
  if (!Number.isInteger(index)|| !tracks[index]) throw Error('Geçersiz parça.')
  return tracks[index]
}

export function chapterAt(book:Book,page:number) {
  let story='',part=''
  for(const [level,name,start] of book.toc){
    if(start>page) break
    if(level===1 || book.id===1){story=name;part=''}
    else part=name
  }
  return [story,part].filter(Boolean).join(' · ')
}