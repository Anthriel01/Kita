import {buildSync} from 'esbuild'
import {mkdirSync,copyFileSync,readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

import {decoders,cmaps} from './reader-assets.ts'
export {readerAssets} from './reader-assets.ts'
let built=false
export function buildReader(){
  if(built)return
  mkdirSync('dist/reader',{recursive:true})
  buildSync({entryPoints:['app/reader.ts'],bundle:true,minify:true,format:'esm',platform:'browser',
    target:'es2022',outfile:'dist/reader/reader.js',legalComments:'inline'})
  // Kitaplık, klasör, alıntı, yedekleme, sayfa düzeni, katalog, okuma süresi, sözcük, küçük resim, dipnot, sesli okuma ve yazı ayarı stilleri ayrı dosyalarda yazılır, pakete tek stil olarak girer.
  writeFileSync('dist/reader/reader.css',['reader','reader-shelf','reader-folder','reader-quotes','reader-backup','pdf-view','reader-catalog','reader-stats','reader-words','reader-thumbnails','reader-footnotes','reader-narration','reader-typography'].map(f=>readFileSync('app/'+f+'.css','utf8')).join('\n'))
  for(const f of ['pdf','pdf.worker'])copyFileSync('node_modules/pdfjs-dist/legacy/build/'+f+'.min.mjs','dist/reader/'+f+'.js')
  for(const f of cmaps)copyFileSync('node_modules/pdfjs-dist/cmaps/'+f,'dist/reader/'+f)
  for(const f of decoders)copyFileSync('node_modules/pdfjs-dist/wasm/'+f,'dist/reader/'+f)
  built=true
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)buildReader()
