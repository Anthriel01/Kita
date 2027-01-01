// Sentetik "iki sayfalık tarama" PDF'i: her yatay sayfanın solunda ve sağında ayrı yazı,
// ilk sayfanın sağ yarısını gösteren bir yer imi. Kişisel veya gerçek kitap içeriği yoktur.
export function spreadPdf(count:number){
  const FIRST=6 // İlk sayfa nesnesinin numarası.
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R >>',
    `<< /Type /Pages /Count ${count} /Kids [${Array.from({length:count},(_,i)=>FIRST+i*2+' 0 R').join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Outlines /First 5 0 R /Last 5 0 R /Count 1 >>',
    `<< /Title (Sag bolum) /Parent 4 0 R /Dest [${FIRST} 0 R /XYZ 470 400 0] >>`
  ]
  const write=(x:number,y:number,size:number,text:string)=>`BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET\n`
  for(let n=1;n<=count;n++){
    let content='0.75 G 40 40 340 420 re S 420 40 340 420 re S\n0 g 70 70 60 60 re f 450 70 60 60 re f\n'
    for(const [x,side] of [[70,'Sol'],[450,'Sag']] as const){
      content+=write(x,420,22,side+' yaprak '+n)
      for(let line=1;line<=9;line++)content+=write(x,420-line*30,13,`${side} sayfa ${n}, satir ${line}: nehir boyunca yol.`)
    }
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 500] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length+2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  }
  let out='%PDF-1.4\n'
  const offsets=objects.map((body,i)=>{
    const at=out.length
    out+=`${i+1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const start=out.length
  out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')
  return out+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
}
