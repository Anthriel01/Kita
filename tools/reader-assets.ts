import {readdirSync} from 'node:fs'
export const cmaps=readdirSync('node_modules/pdfjs-dist/cmaps').filter(f=>f.endsWith('.bcmap'))
export const decoders=['openjpeg_nowasm_fallback.js','jbig2_nowasm_fallback.js']
export const readerAssets=['reader.js','reader.css','pdf.js','pdf.worker.js',...decoders,...cmaps]
